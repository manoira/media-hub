import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { Search, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { BookCatalogResults, BookSearch } from "@/components/book-search";
import { BookFilterPanel } from "@/components/books/book-filter-panel";
import { ListDisplayControls } from "@/components/lists/list-display-controls";
import { BookCover, BookCoverWithStatus, bookAuthor, bookLibraryKey, ownedFormatLabels, readingStatusLabels, readBookResponse, useRemoveBook, type LibraryBookCard, type OwnedFormat, type ReadingFormat, type ReadingStatus } from "@/components/book-cover";
import { useListViewMode } from "@/hooks/use-list-view-mode";
import {
  BOOK_SORT_OPTIONS,
  authorBooksHref,
  bookHasAuthor,
  decodeBookYearRange,
  defaultBookFilters,
  encodeBookYearRange,
  filterLibraryBooks,
  hasActiveBookFilters,
  libraryTagOptions,
  sortLibraryBooks,
  type BookCoverFilter,
  type BookFilterState,
  type BookShelfFilter,
  type BookSortBy,
} from "@/lib/book-filters";
import { bookSeriesCaption } from "@/lib/book-series";
import { cn } from "@/lib/utils";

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

function BookListRow({
  book,
  shelf,
  removePending,
  onRemove,
  onOpen,
}: {
  book: LibraryBookCard;
  shelf: boolean;
  removePending: boolean;
  onRemove: () => void;
  onOpen: () => void;
}) {
  return (
    <div className="group relative flex items-center gap-4 rounded-xl border border-border/50 bg-card/40 p-3 transition-colors hover:border-primary/30 hover:bg-card/70">
      <Link href={`/books/${encodeURIComponent(book.id)}`} aria-label={`Details for ${book.title}`}
        className="relative h-16 w-11 shrink-0 overflow-hidden rounded-md bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onOpen}>
        <BookCover book={book} compact />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/books/${encodeURIComponent(book.id)}`} className="truncate font-semibold hover:text-primary" onClick={onOpen}>
            {book.title}
          </Link>
          <Badge className="text-[10px]">{readingStatusLabels[book.status]}</Badge>
          {book.owned ? <span className="text-[10px] font-medium text-amber-500">On shelf</span> : null}
        </div>
        {bookAuthor(book) && <Link href={authorBooksHref(bookAuthor(book))} className="truncate text-xs text-muted-foreground hover:text-foreground hover:underline" onClick={(event) => event.stopPropagation()}>{bookAuthor(book)}</Link>}
        {shelf && (book.ownedFormats ?? []).length > 0 && <p className="text-xs font-medium">{(book.ownedFormats ?? []).map((format) => ownedFormatLabels[format]).join(", ")}</p>}
        {shelf && book.tags.length > 0 && <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">Tags ({book.tags.length})</summary>
          <ul className="mt-2 flex flex-wrap gap-1">{book.tags.map((tag) => <li key={tag} className="break-all rounded border px-1.5 py-0.5">{tag}</li>)}</ul>
        </details>}
        {bookSeriesCaption(book) && <p className="truncate text-[10px] text-muted-foreground/60">{bookSeriesCaption(book)}</p>}
      </div>
      <button type="button" aria-label={`Remove ${book.title} from saved books`} disabled={removePending}
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-black/75 text-white opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
        onClick={onRemove}>
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}

function BookGridCard({
  book,
  dense,
  shelf,
  removePending,
  onRemove,
  onOpen,
}: {
  book: LibraryBookCard;
  dense: boolean;
  shelf: boolean;
  removePending: boolean;
  onRemove: () => void;
  onOpen: () => void;
}) {
  return (
    <li className={cn(
      "group min-w-0 overflow-hidden bg-card transition-all duration-300",
      dense
        ? "rounded-md border border-border/30 shadow-sm group-hover:border-primary/40"
        : "rounded-xl border shadow-lg group-hover:shadow-xl",
    )}>
      <BookCoverWithStatus book={book} showOwnership removePending={removePending} onRemove={onRemove} statusOnHover dense={dense}>
        <Link href={`/books/${encodeURIComponent(book.id)}`} aria-label={`Details for ${book.title}`}
          className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onOpen}>
          <BookCover book={book} compact={dense} hoverScale={!dense} />
        </Link>
      </BookCoverWithStatus>
      {!dense && <div className="space-y-2 p-3 sm:p-4">
        <h2 className="break-words text-sm font-semibold leading-snug transition-colors group-hover:text-primary">{book.title}</h2>
        {bookAuthor(book) && <Link href={authorBooksHref(bookAuthor(book))} className="text-xs text-muted-foreground hover:text-foreground hover:underline">{bookAuthor(book)}</Link>}
        {shelf && (book.ownedFormats ?? []).length > 0 && <p className="text-xs font-medium">{(book.ownedFormats ?? []).map((format) => ownedFormatLabels[format]).join(", ")}</p>}
        {shelf && book.tags.length > 0 && <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">Tags ({book.tags.length})</summary>
          <ul className="mt-2 flex flex-wrap gap-1">{book.tags.map((tag) => <li key={tag} className="break-all rounded border px-1.5 py-0.5">{tag}</li>)}</ul>
        </details>}
        {bookSeriesCaption(book) && <p className="truncate text-[10px] leading-snug text-muted-foreground/60">{bookSeriesCaption(book)}</p>}
      </div>}
    </li>
  );
}

export function BooksPage({ view }: { view: "tracking" | "lists" | "shelf" }) {
  const [query, setQuery] = useState("");
  const [shelfFormats, setShelfFormats] = useState<OwnedFormat[]>([]);
  const [bookFilters, setBookFilters] = useState<BookFilterState>(defaultBookFilters);
  const [sortBy, setSortBy] = useState<BookSortBy>("title");
  const [page, setPage] = useState(1);
  const [showImport, setShowImport] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [goodreadsFile, setGoodreadsFile] = useState<File>();
  const [storytelFile, setStorytelFile] = useState<File>();
  const [, setLocation] = useLocation();
  const search = useSearch();
  const authorFilter = new URLSearchParams(search).get("author")?.trim() ?? "";
  const queryClient = useQueryClient();
  const removeBook = useRemoveBook();
  const { viewMode, setViewMode } = useListViewMode();
  const library = useQuery({
    queryKey: bookLibraryKey,
    staleTime: 0, refetchOnWindowFocus: true,
    queryFn: async () => readBookResponse<LibraryBookCard[]>(await fetch("/api/books", { credentials: "include" })),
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
    },
  });
  const books = library.data ?? [];
  const tagOptions = useMemo(() => libraryTagOptions(books), [books]);
  const selectedYearKeys = bookFilters.yearRanges
    .map(encodeBookYearRange)
    .filter((value): value is string => value !== null);
  const statusPill: ReadingStatus | "all" = bookFilters.statuses.length === 1 ? bookFilters.statuses[0] : "all";
  const activeFilters: BookFilterState = {
    ...bookFilters,
    ownedFormats: view === "shelf"
      ? [...new Set([...shelfFormats, ...bookFilters.ownedFormats])]
      : bookFilters.ownedFormats,
  };
  const filtered = sortLibraryBooks(
    filterLibraryBooks(books, activeFilters).filter((book) => {
      if (view === "shelf" && !book.owned) return false;
      if (authorFilter && !bookHasAuthor(book, authorFilter)) return false;
      return matchesBookSearch(book, query);
    }),
    sortBy,
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const filtersActive = hasActiveBookFilters(activeFilters);
  const currentSort = BOOK_SORT_OPTIONS.find((opt) => opt.value === sortBy) ?? BOOK_SORT_OPTIONS[0];
  useEffect(() => {
    setPage(1);
  }, [authorFilter]);

  function patchFilters(patch: Partial<BookFilterState>) {
    setBookFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  }

  function openBook(id: string) {
    setLocation(`/books/${encodeURIComponent(id)}`);
  }

  function goToBookPage(next: number) {
    setPage(next);
    window.scrollTo(0, 0);
  }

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
          {view === "tracking" && <div aria-label="Reading status" role="group" className="flex flex-wrap gap-2">
            {filters.map(({ value, label }) => (
              <Button key={value} size="sm" variant={(value === "all" ? bookFilters.statuses.length === 0 : statusPill === value && bookFilters.statuses.length === 1) ? "default" : "outline"}
                aria-pressed={value === "all" ? bookFilters.statuses.length === 0 : statusPill === value && bookFilters.statuses.length === 1}
                onClick={() => { patchFilters({ statuses: value === "all" ? [] : [value] }); }}>
                {label}
              </Button>
            ))}
          </div>}
          <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-border/60 bg-card/40 p-4">
            <span className="text-xs font-medium text-muted-foreground" aria-live="polite">{filtered.length} books</span>
            {authorFilter && <button type="button" className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs" onClick={() => setLocation(view === "shelf" ? "/books/shelf" : "/books")}>
              {authorFilter}
              <X aria-hidden="true" className="size-3" />
              <span className="sr-only">Clear author filter</span>
            </button>}
            <div className="relative min-w-[220px] flex-1">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search books" className="h-8 border-border/40 bg-muted/30 pl-9 pr-8 text-xs" placeholder="Search"
                type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
              {query ? (
                <button type="button" onClick={() => { setQuery(""); setPage(1); }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Clear search">
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            <ListDisplayControls
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              sortLabel={currentSort.label}
              sortOptions={BOOK_SORT_OPTIONS}
              currentSort={sortBy}
              onSortChange={(value) => { setSortBy(value as BookSortBy); setPage(1); }}
              filterActive={filtersActive}
              filterPanel={
                <BookFilterPanel
                  showShelf={view === "tracking"}
                  showOwnedFormats
                  selectedStatuses={bookFilters.statuses}
                  onStatusesChange={(statuses) => patchFilters({ statuses })}
                  selectedYearKeys={selectedYearKeys}
                  onYearKeysChange={(keys) => patchFilters({
                    yearRanges: keys.map(decodeBookYearRange).filter((range): range is NonNullable<typeof range> => range !== null),
                  })}
                  tagOptions={tagOptions}
                  selectedTags={bookFilters.tags}
                  onTagsChange={(tags) => patchFilters({ tags })}
                  selectedFormats={bookFilters.formats}
                  onFormatsChange={(formats: ReadingFormat[]) => patchFilters({ formats })}
                  selectedCovers={bookFilters.covers}
                  onCoversChange={(covers: BookCoverFilter[]) => patchFilters({ covers })}
                  selectedShelf={bookFilters.shelf}
                  onShelfChange={(shelf: BookShelfFilter[]) => patchFilters({ shelf })}
                  ownedFormatOptions={shelfFormatFilters}
                  selectedOwnedFormats={bookFilters.ownedFormats}
                  onOwnedFormatsChange={(ownedFormats) => patchFilters({ ownedFormats })}
                />
              }
            />
          </div>
          {library.isPending && <p role="status" className="text-sm text-muted-foreground">Loading books…</p>}
          {library.error && <div role="alert" className="space-y-2 text-sm text-destructive">
            <p>{library.error.message}</p><Button variant="outline" onClick={() => void library.refetch()}>Try again</Button>
          </div>}
          {removeBook.error && <p role="alert" className="text-sm text-destructive">{removeBook.error.message}</p>}
          {library.isSuccess && <>
            {filtered.length === 0 ? <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              {view === "shelf" && books.every((book) => !book.owned) ? "Your shelf is empty. Mark a book as owned on its page to add it here." : books.length ? "No books match your filters." : "Import your Goodreads and Storytel files to add your books."}
            </p> : viewMode === "list" && !authorFilter ? (
              <div className="flex flex-col gap-2">
                {visible.map((book) => (
                  <BookListRow key={book.id} book={book} shelf={view === "shelf"}
                    removePending={removeBook.isPending && removeBook.variables === book.id}
                    onRemove={() => removeBook.mutate(book.id)}
                    onOpen={() => openBook(book.id)} />
                ))}
              </div>
            ) : (
              <ul className={!authorFilter && viewMode === "dense"
                ? "grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 xl:grid-cols-12"
                : "grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"}>
                {visible.map((book) => (
                  <BookGridCard key={book.id} book={book} dense={!authorFilter && viewMode === "dense"} shelf={view === "shelf"}
                    removePending={removeBook.isPending && removeBook.variables === book.id}
                    onRemove={() => removeBook.mutate(book.id)}
                    onOpen={() => openBook(book.id)} />
                ))}
              </ul>
            )}
            {pageCount > 1 && <nav aria-label="Book pages" className="flex items-center justify-center gap-4">
              <Button variant="outline" disabled={currentPage === 1} onClick={() => goToBookPage(currentPage - 1)}>Previous</Button>
              <span className="text-sm">{currentPage} / {pageCount}</span>
              <Button variant="outline" disabled={currentPage === pageCount} onClick={() => goToBookPage(currentPage + 1)}>Next</Button>
            </nav>}
          </>}
          {query.trim().length >= 2 && <BookCatalogResults term={query} delay={400} />}
        </section>
      )}
    </div>
  );
}
