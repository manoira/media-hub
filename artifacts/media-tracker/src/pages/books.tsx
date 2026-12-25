import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Search, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BookCatalogResults, BookSearch } from "@/components/book-search";
import { BookCover, BookCoverWithStatus, bookAuthor, bookLibraryKey, ownedFormatLabels, readBookResponse, useRemoveBook, type LibraryBookCard, type OwnedFormat, type ReadingStatus } from "@/components/book-cover";
type Coverage = { total: number; checked: number; matched: number; withCover: number; withoutIsbn: number; failed: number; running: boolean; lastError: string | null };
const coverageKey = ["books-open-library"] as const;
const librisKey = ["books-libris"] as const;
type ImportSummary = { added: number; updated: number; total: number; ambiguousTitles: number };
const filters = [
  { value: "want-to-read", label: "Want to read" },
  { value: "reading", label: "Reading" },
  { value: "read", label: "Read" },
  { value: "all", label: "All" },
] as const;
const PAGE_SIZE = 60;
const shelfFormatFilters: { value: OwnedFormat; label: string }[] = [
  { value: "hardcover", label: "Inbunden" },
  { value: "pocket", label: "Pocket" },
  { value: "trade", label: "Storpocket" },
];

function matchesBookSearch(book: LibraryBookCard, query: string) {
  const terms = query.trim().toLocaleLowerCase("sv").split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const text = [
    book.title,
    bookAuthor(book),
    ...book.tags,
    ...(book.ownedFormats ?? []).map((format) => ownedFormatLabels[format]),
  ].join(" ").toLocaleLowerCase("sv");
  return terms.every((term) => text.includes(term));
}

export function BooksPage({ view }: { view: "tracking" | "lists" | "shelf" }) {
  const [query, setQuery] = useState("");
  const [shelfFormats, setShelfFormats] = useState<OwnedFormat[]>([]);
  const [filter, setFilter] = useState<ReadingStatus | "all">("all");
  const [page, setPage] = useState(1);
  const [showImport, setShowImport] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [goodreadsFile, setGoodreadsFile] = useState<File>();
  const [storytelFile, setStorytelFile] = useState<File>();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const removeBook = useRemoveBook();
  const coverage = useQuery({
    queryKey: coverageKey, staleTime: 0,
    queryFn: async () => readBookResponse<Coverage>(await fetch("/api/books/open-library", { credentials: "include" })),
    refetchInterval: (query) => query.state.data?.running ? 5000 : false,
  });
  const libris = useQuery({
    queryKey: librisKey, staleTime: 0,
    queryFn: async () => readBookResponse<Coverage>(await fetch("/api/books/libris", { credentials: "include" })),
    refetchInterval: (query) => query.state.data?.running ? 5000 : false,
  });
  const librisSync = useMutation({
    mutationFn: async () => readBookResponse(await fetch("/api/books/libris", {
      method: "POST", credentials: "include", headers: { "x-media-hub-request": "1" },
    })),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: librisKey }); },
  });
  const library = useQuery({
    queryKey: bookLibraryKey,
    staleTime: 0, refetchOnWindowFocus: true,
    refetchInterval: coverage.data?.running || libris.data?.running ? 15000 : false,
    queryFn: async () => readBookResponse<LibraryBookCard[]>(await fetch("/api/books", { credentials: "include" })),
  });
  useEffect(() => {
    if (coverage.data?.running === false) void queryClient.invalidateQueries({ queryKey: bookLibraryKey });
  }, [coverage.data?.running, queryClient]);
  useEffect(() => {
    if (libris.data?.running === false) void queryClient.invalidateQueries({ queryKey: bookLibraryKey });
  }, [libris.data?.running, queryClient]);
  const syncMutation = useMutation({
    mutationFn: async () => readBookResponse(await fetch("/api/books/open-library", {
      method: "POST", credentials: "include", headers: { "x-media-hub-request": "1" },
    })),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: coverageKey }); },
  });
  const importMutation = useMutation({
    mutationFn: async () => {
      if (!goodreadsFile && !storytelFile) throw new Error("Choose at least one CSV file.");
      if ((goodreadsFile?.size ?? 0) + (storytelFile?.size ?? 0) > 4 * 1024 * 1024) {
        throw new Error("Choose CSV files with a combined size below 4 MB.");
      }
      const [goodreadsCsv, storytelCsv] = await Promise.all([goodreadsFile?.text(), storytelFile?.text()]);
      return readBookResponse<ImportSummary>(await fetch("/api/books/import", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", "x-media-hub-request": "1" },
        body: JSON.stringify({ goodreadsCsv, storytelCsv }),
      }));
    },
    onSuccess: async () => {
      setPage(1);
      await queryClient.invalidateQueries({ queryKey: bookLibraryKey });
      await queryClient.invalidateQueries({ queryKey: coverageKey });
      await queryClient.invalidateQueries({ queryKey: librisKey });
    },
  });
  const books = library.data ?? [];
  const filtered = books.filter((book) => {
    if (view === "shelf" && !book.owned) return false;
    if (view === "shelf" && shelfFormats.length > 0 && !shelfFormats.some((format) => (book.ownedFormats ?? []).includes(format))) return false;
    if (view !== "shelf" && filter !== "all" && book.status !== filter) return false;
    return matchesBookSearch(book, query);
  }).sort((a, b) => a.title.localeCompare(b.title, "sv"));
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">{view === "lists" ? "My lists" : view === "shelf" ? "Book Shelf" : "Books"}</h1>
        {view === "shelf" ? (
          <div role="group" aria-label="Format jag äger" className="flex flex-wrap gap-2">
            {shelfFormatFilters.map(({ value, label }) => {
              const selected = shelfFormats.includes(value);
              return (
                <button key={value} type="button" aria-pressed={selected}
                  className={`inline-flex min-h-9 items-center rounded-md border px-4 text-sm font-medium ${selected ? "border-amber-500 bg-amber-500 text-black" : "border-white bg-black text-white"}`}
                  onClick={() => { setShelfFormats((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value]); setPage(1); }}>
                  {label}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button aria-expanded={showSearch} onClick={() => setShowSearch(!showSearch)}>
              <Search className="mr-2 size-4" aria-hidden="true" />Add book
            </Button>
            <Button variant="outline" aria-expanded={showImport} onClick={() => setShowImport(!showImport)}>
              <Upload className="mr-2 size-4" aria-hidden="true" />Import books
            </Button>
          </div>
        )}
      </header>
      {showSearch && <BookSearch />}
      {showImport && (
        <form className="space-y-4 rounded-xl border bg-card p-5" onSubmit={(event) => {
          event.preventDefault();
          importMutation.mutate();
        }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-2 text-sm font-medium">
              <span>Goodreads CSV</span>
              <Input type="file" accept=".csv,text/csv" disabled={importMutation.isPending}
                onChange={(event) => { setGoodreadsFile(event.target.files?.[0]); importMutation.reset(); }} />
            </label>
            <label className="space-y-2 text-sm font-medium">
              <span>Storytel CSV</span>
              <Input type="file" accept=".csv,text/csv" disabled={importMutation.isPending}
                onChange={(event) => { setStorytelFile(event.target.files?.[0]); importMutation.reset(); }} />
            </label>
          </div>
          <p className="text-sm text-muted-foreground">
            Goodreads sets reading status. Storytel-only books use Currently reading. Other shelves become tags.
          </p>
          <Button type="submit" disabled={importMutation.isPending || (!goodreadsFile && !storytelFile)}>
            {importMutation.isPending ? "Importing…" : "Import selected files"}
          </Button>
          {importMutation.error && <p role="alert" className="text-sm text-destructive">{importMutation.error.message}</p>}
          {importMutation.data && <p role="status" className="text-sm">
            Imported. {importMutation.data.added} added, {importMutation.data.updated} updated. {importMutation.data.total} books in total.
            {importMutation.data.ambiguousTitles > 0 && " Books with ambiguous title matches were kept separately."}
          </p>}
        </form>
      )}
      {view === "lists" ? (
        <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
          No manual lists yet. Imported shelves are saved as tags on your books in Tracking.
        </p>
      ) : (
        <section aria-label="Book library" className="space-y-5">
          {view === "tracking" && <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-medium">Libris</p>
              <Button size="sm" variant="outline" disabled={librisSync.isPending || libris.data?.running}
                onClick={() => librisSync.mutate()}>{libris.data?.running ? "Supplementing books..." : "Supplement from Libris"}</Button>
            </div>
            {libris.data && <p className="text-muted-foreground" aria-live="polite">
              {libris.data.checked} / {libris.data.total} books checked. {libris.data.matched} matched;
              {" "}{libris.data.withCover} records include a Libris cover.
              {libris.data.failed > 0 && ` ${libris.data.failed} books need another attempt.`}
            </p>}
            <p className="text-xs text-muted-foreground">Missing information is filled from verified Libris records. Existing reading status, tags and personal edits are kept.</p>
            {(libris.error || librisSync.error || libris.data?.lastError) && <p role="alert" className="text-destructive">
              {libris.error?.message || librisSync.error?.message || libris.data?.lastError}
            </p>}
          </div>}
          {view === "tracking" && <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-medium">Open Library</p>
              <Button size="sm" variant="outline" disabled={syncMutation.isPending || coverage.data?.running}
                onClick={() => syncMutation.mutate()}>{coverage.data?.running ? "Fetching metadata..." : "Fetch book metadata"}</Button>
            </div>
            {coverage.data && <p aria-live="polite" className="text-muted-foreground">
              {coverage.data.checked} / {coverage.data.total - coverage.data.withoutIsbn} books with ISBN checked.
              {" "}{coverage.data.matched} matched; {coverage.data.withCover} have an Open Library cover
              {coverage.data.total > 0 && ` (${Math.round(100 * coverage.data.withCover / coverage.data.total)}% of your library)`}.
              {coverage.data.withoutIsbn > 0 && ` ${coverage.data.withoutIsbn} books have no valid ISBN.`}
              {coverage.data.failed > 0 && ` ${coverage.data.failed} books need another attempt.`}
            </p>}
            {(coverage.error || syncMutation.error || coverage.data?.lastError) && <p role="alert" className="text-destructive">
              {coverage.error?.message || syncMutation.error?.message || coverage.data?.lastError}
            </p>}
          </div>}
          <div className="flex flex-wrap items-center justify-between gap-4">
            {view === "tracking" && <div aria-label="Reading status" role="group" className="flex flex-wrap gap-2">
              {filters.map(({ value, label }) => (
                <Button key={value} size="sm" variant={filter === value ? "default" : "outline"}
                  aria-pressed={filter === value} onClick={() => { setFilter(value); setPage(1); }}>
                  {label}
                </Button>
              ))}
            </div>}
            <div className="relative w-full sm:max-w-md">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search books" className="pl-9" placeholder="Search"
                type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
            </div>
          </div>
          {query.trim().length >= 2 && <BookCatalogResults term={query} delay={400} />}
          {library.isPending && <p role="status" className="text-sm text-muted-foreground">Loading books…</p>}
          {library.error && <div role="alert" className="space-y-2 text-sm text-destructive">
            <p>{library.error.message}</p><Button variant="outline" onClick={() => void library.refetch()}>Try again</Button>
          </div>}
          {removeBook.error && <p role="alert" className="text-sm text-destructive">{removeBook.error.message}</p>}
          {library.isSuccess && <>
            <p className="text-sm text-muted-foreground" aria-live="polite">{filtered.length} books</p>
            {filtered.length === 0 ? <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              {view === "shelf" && books.every((book) => !book.owned) ? "Your shelf is empty. Mark a book as owned on its page to add it here." : books.length ? "No books match your filters." : "Import your Goodreads and Storytel files to add your books."}
            </p> : <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {visible.map((book) => <li key={book.id} className="min-w-0 overflow-hidden rounded-xl border bg-card">
                <BookCoverWithStatus book={book} showOwnership removePending={removeBook.isPending && removeBook.variables === book.id}
                  onRemove={() => removeBook.mutate(book.id)}>
                  <Link href={`/books/${encodeURIComponent(book.id)}`} aria-label={`Details for ${book.title}`}
                    className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setLocation(`/books/${encodeURIComponent(book.id)}`)}>
                    <BookCover book={book} />
                  </Link>
                </BookCoverWithStatus>
                <div className="space-y-2 p-3 sm:p-4">
                  <h2 className="break-words text-sm font-semibold leading-snug">{book.title}</h2>
                  {bookAuthor(book) && <p className="text-xs text-muted-foreground">{bookAuthor(book)}</p>}
                  {view === "shelf" && (book.ownedFormats ?? []).length > 0 && <p className="text-xs font-medium">{(book.ownedFormats ?? []).map((format) => ownedFormatLabels[format]).join(", ")}</p>}
                  {view === "shelf" && book.tags.length > 0 && <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer">Tags ({book.tags.length})</summary>
                    <ul className="mt-2 flex flex-wrap gap-1">{book.tags.map((tag) => <li key={tag} className="break-all rounded border px-1.5 py-0.5">{tag}</li>)}</ul>
                  </details>}
                </div>
              </li>)}
            </ul>}
            {pageCount > 1 && <nav aria-label="Book pages" className="flex items-center justify-center gap-4">
              <Button variant="outline" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</Button>
              <span className="text-sm">{currentPage} / {pageCount}</span>
              <Button variant="outline" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Next</Button>
            </nav>}
          </>}
        </section>
      )}
    </div>
  );
}
