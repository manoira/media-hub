import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Search, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BookSearch } from "@/components/book-search";

type Status = "want-to-read" | "reading" | "read";
type Book = {
  id: string; title: string; author: string; status: Status;
  isbns: string[]; tags: string[]; sources: string[];
  openLibrary?: { coverUrl: string | null; authors: string[]; publishers: string[]; publishDate: string; pages: number | null; url: string } | null;
};
type Coverage = { total: number; checked: number; matched: number; withCover: number; withoutIsbn: number; failed: number; running: boolean; lastError: string | null };
const coverageKey = ["books-open-library"] as const;
const bookAuthor = (book: Book) => book.author || book.openLibrary?.authors.join(", ") || "";
type ImportSummary = { added: number; updated: number; total: number; ambiguousTitles: number };
const filters = [
  { value: "want-to-read", label: "Want to read" },
  { value: "reading", label: "Currently reading" },
  { value: "read", label: "Read" },
  { value: "all", label: "All" },
] as const;
const statusLabels = { "want-to-read": "Want to read", reading: "Currently reading", read: "Read" };
const PAGE_SIZE = 60;
const libraryKey = ["book-library"] as const;
const localCoverIsbns = new Set([
  "9780060850524", "9780062060624", "9780062315007", "9780143130727", "9780307277671",
  "9780307588371", "9780345339706", "9780356500157", "9780385486804", "9780385534635",
  "9780385547345", "9780441172719", "9780593135204", "9780593321201", "9780804139021",
  "9780812993547", "9781400033416", "9781476753836", "9781501161933",
]);

function BookCover({ book }: { book: Book }) {
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const coverIsbn = book.isbns.find((isbn) => localCoverIsbns.has(isbn));
  const localSrc = coverIsbn ? `${import.meta.env.BASE_URL}books/covers/${coverIsbn}.jpg` : undefined;
  const remoteSrc = book.openLibrary?.coverUrl;
  const src = [remoteSrc, localSrc].find((candidate): candidate is string => Boolean(candidate) && !failedSources.includes(candidate!));
  return <div className="relative flex aspect-[2/3] flex-col items-center justify-center gap-3 overflow-hidden border-b bg-gradient-to-br from-primary/15 via-muted to-background p-4 text-center">
    <BookOpen aria-hidden="true" className="size-6 shrink-0 text-primary" />
    <span className="line-clamp-6 font-serif text-lg leading-tight">{book.title}</span>
    {bookAuthor(book) && <span className="line-clamp-2 text-xs text-muted-foreground">{bookAuthor(book)}</span>}
    {src && <img alt="" className="absolute inset-0 size-full object-cover"
      decoding="async" loading="lazy" onError={() => setFailedSources((current) => [...current, src])} src={src} />}
  </div>;
}

async function readResponse<T>(response: Response): Promise<T> {
  if (response.status === 401) throw new Error("Sign in again to access your book library.");
  if (response.status === 413) throw new Error("Choose CSV files with a combined size below 4 MB.");
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("The book service did not return a valid response. Try again.");
  }
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "The request failed.");
  return body as T;
}

export function BooksPage({ view }: { view: "tracking" | "lists" }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Status | "all">("all");
  const [page, setPage] = useState(1);
  const [showImport, setShowImport] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [goodreadsFile, setGoodreadsFile] = useState<File>();
  const [storytelFile, setStorytelFile] = useState<File>();
  const queryClient = useQueryClient();
  const coverage = useQuery({
    queryKey: coverageKey, staleTime: 0,
    queryFn: async () => readResponse<Coverage>(await fetch("/api/books/open-library", { credentials: "include" })),
    refetchInterval: (query) => query.state.data?.running ? 5000 : false,
  });
  const library = useQuery({
    queryKey: libraryKey,
    staleTime: 0, refetchOnWindowFocus: true,
    refetchInterval: coverage.data?.running ? 15000 : false,
    queryFn: async () => readResponse<Book[]>(await fetch("/api/books", { credentials: "include" })),
  });
  useEffect(() => {
    if (coverage.data?.running === false) void queryClient.invalidateQueries({ queryKey: libraryKey });
  }, [coverage.data?.running, queryClient]);
  const syncMutation = useMutation({
    mutationFn: async () => readResponse(await fetch("/api/books/open-library", {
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
      return readResponse<ImportSummary>(await fetch("/api/books/import", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", "x-media-hub-request": "1" },
        body: JSON.stringify({ goodreadsCsv, storytelCsv }),
      }));
    },
    onSuccess: async () => {
      setPage(1);
      await queryClient.invalidateQueries({ queryKey: libraryKey });
      await queryClient.invalidateQueries({ queryKey: coverageKey });
    },
  });
  const books = library.data ?? [];
  const term = query.trim().toLocaleLowerCase();
  const filtered = books.filter((book) =>
    (filter === "all" || book.status === filter) &&
    [book.title, bookAuthor(book), ...book.tags].join(" ").toLocaleLowerCase().includes(term),
  ).sort((a, b) => a.title.localeCompare(b.title, "sv"));
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">{view === "lists" ? "My lists" : "Books"}</h1>
        <div className="flex flex-wrap gap-2">
        <Button aria-expanded={showSearch} onClick={() => setShowSearch(!showSearch)}>
          <Search className="mr-2 size-4" aria-hidden="true" />Add book
        </Button>
        <Button variant="outline" aria-expanded={showImport} onClick={() => setShowImport(!showImport)}>
          <Upload className="mr-2 size-4" aria-hidden="true" />Import books
        </Button>
        </div>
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
          <div className="space-y-2 rounded-xl border bg-card p-4 text-sm">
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
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div aria-label="Reading status" role="group" className="flex flex-wrap gap-2">
              {filters.map(({ value, label }) => (
                <Button key={value} size="sm" variant={filter === value ? "default" : "outline"}
                  aria-pressed={filter === value} onClick={() => { setFilter(value); setPage(1); }}>
                  {label}
                </Button>
              ))}
            </div>
            <div className="relative w-full sm:max-w-xs">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search books" className="pl-9" placeholder="Search title, author or tag"
                type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
            </div>
          </div>
          {library.isPending && <p role="status" className="text-sm text-muted-foreground">Loading books…</p>}
          {library.error && <div role="alert" className="space-y-2 text-sm text-destructive">
            <p>{library.error.message}</p><Button variant="outline" onClick={() => void library.refetch()}>Try again</Button>
          </div>}
          {library.isSuccess && <>
            <p className="text-sm text-muted-foreground" aria-live="polite">{filtered.length} books</p>
            {filtered.length === 0 ? <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              {books.length ? "No books match your filters." : "Import your Goodreads and Storytel files to add your books."}
            </p> : <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {visible.map((book) => <li key={book.id} className="min-w-0 overflow-hidden rounded-xl border bg-card">
                <BookCover book={book} />
                <div className="space-y-2 p-3 sm:p-4">
                  <h2 className="break-words text-sm font-semibold leading-snug">{book.title}</h2>
                  {bookAuthor(book) && <p className="text-xs text-muted-foreground">{bookAuthor(book)}</p>}
                  {book.openLibrary && <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer">Book details</summary>
                    <p className="mt-2">{[book.openLibrary.publishers.join(", "), book.openLibrary.publishDate,
                      book.openLibrary.pages ? `${book.openLibrary.pages} pages` : ""].filter(Boolean).join(" · ")}</p>
                    <a className="underline" href={book.openLibrary.url} target="_blank" rel="noopener noreferrer">Open Library</a>
                  </details>}
                  <p className="text-xs font-medium text-primary">{statusLabels[book.status]}</p>
                  {book.tags.length > 0 && <details className="text-xs text-muted-foreground">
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
