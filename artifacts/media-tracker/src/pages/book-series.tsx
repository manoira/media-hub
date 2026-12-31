import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { BookCover, bookAuthor, bookLibraryKey, readBookResponse, type LibraryBookCard } from "@/components/book-cover";
import { booksInSeriesName, librarySeries, seriesOrderForBook } from "@/lib/book-series";
import { cn } from "@/lib/utils";

function seriesCountLabel(count: number) {
  return count === 1 ? "1 book" : `${count} books`;
}

function SeriesSection({ name, seriesId, books }: { name: string; seriesId: string; books: LibraryBookCard[] }) {
  const members = booksInSeriesName(books, name);
  return (
    <Collapsible defaultOpen={false} className="rounded-2xl border border-border/60 bg-card/40 p-4">
      <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 text-left">
        <span className="flex min-w-0 items-center gap-2">
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=closed]:-rotate-90" />
          <h2 id={`series-${seriesId}`} className="truncate text-xl font-semibold tracking-tight">{name}</h2>
        </span>
        <span className="shrink-0 text-sm text-muted-foreground">{seriesCountLabel(members.length)} in total</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className={cn("mt-3 space-y-2")}>
          {members.map((book) => (
            <SeriesBookRow key={book.id} book={book} order={seriesOrderForBook(book, name)} />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

function SeriesBookRow({ book, order }: { book: LibraryBookCard; order: number | null }) {
  return (
    <li>
      <Link href={`/books/${encodeURIComponent(book.id)}`}
        className="flex items-center gap-3 rounded-xl border border-border/50 bg-card/40 p-3 transition-colors hover:border-primary/30 hover:bg-card/70">
        <span className="relative h-16 w-11 shrink-0 overflow-hidden rounded-md bg-muted">
          <BookCover book={book} compact />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{book.title}</span>
          {bookAuthor(book) && <span className="block truncate text-xs text-muted-foreground">{bookAuthor(book)}</span>}
        </span>
        <span className="shrink-0 text-sm font-medium tabular-nums">{order == null ? "—" : `# ${order}`}</span>
      </Link>
    </li>
  );
}

export function BookSeriesPage() {
  const library = useQuery({
    queryKey: bookLibraryKey,
    staleTime: 0, refetchOnWindowFocus: true,
    queryFn: async () => readBookResponse<LibraryBookCard[]>(await fetch("/api/books", { credentials: "include" })),
  });
  const books = library.data ?? [];
  const series = librarySeries(books);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">Series</h1>
        {library.isSuccess && <p className="text-sm text-muted-foreground">{series.length === 1 ? "1 series" : `${series.length} series`}</p>}
      </header>
      {library.isPending && <p role="status" className="text-sm text-muted-foreground">Loading series…</p>}
      {library.error && <div role="alert" className="space-y-2 text-sm text-destructive">
        <p>{library.error.message}</p>
        <Button variant="outline" onClick={() => void library.refetch()}>Try again</Button>
      </div>}
      {library.isSuccess && (series.length === 0
        ? <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No series yet. Link a book to a series from its page.</p>
        : <div className="space-y-5">
          {series.map((entry) => (
            <SeriesSection key={entry.name} name={entry.name} seriesId={entry.id} books={books} />
          ))}
        </div>)}
    </div>
  );
}
