import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Result = {
  workId: string; title: string; authors: string[]; year: number | null; coverUrl: string | null;
  source?: "libris" | "open-library"; url?: string; inLibrary: boolean;
};
type Status = "want-to-read" | "reading" | "read";
type Added = { added: boolean; id: string; title: string };

async function response<T>(res: Response): Promise<T> {
  if (res.status === 401) throw new Error("Sign in again to access your book library.");
  if (!res.headers.get("content-type")?.includes("application/json")) throw new Error("Book search did not respond. Please try again.");
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? "The request failed. Please try again.");
  return body;
}

function sourceLabel(book: Result) {
  return book.source === "open-library" ? "Open Library" : "Libris";
}

function sourceUrl(book: Result) {
  if (book.url) return book.url;
  return book.workId.startsWith("libris-")
    ? `https://libris.kb.se/bib/${book.workId.slice("libris-".length)}`
    : `https://openlibrary.org/works/${book.workId}`;
}

export function BookCatalogResults({ term, delay = 0, onAdded }: { term: string; delay?: number; onAdded?: (saved: Added, book: Result) => void }) {
  const [submitted, setSubmitted] = useState(delay === 0 ? term.trim() : "");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<Status>("want-to-read");
  const client = useQueryClient();
  const resultsRef = useRef<HTMLDivElement>(null);
  function goToSearchPage(next: number) {
    setPage(next);
    resultsRef.current?.scrollIntoView({ block: "start" });
  }
  useEffect(() => {
    const next = term.trim();
    const update = () => { setSubmitted(next); setPage(1); };
    if (delay === 0) { update(); return; }
    const handle = setTimeout(update, delay);
    return () => clearTimeout(handle);
  }, [term, delay]);
  const search = useQuery({
    queryKey: ["book-search", submitted, page], enabled: submitted.length >= 2, retry: false, staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => response<{ books: Result[]; total: number }>(await fetch(
      `/api/books/search?q=${encodeURIComponent(submitted)}&page=${page}`, { credentials: "include", signal })),
  });
  const add = useMutation({
    mutationFn: async (book: Result) => response<Added>(await fetch("/api/books", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json", "x-media-hub-request": "1" },
      body: JSON.stringify({ workId: book.workId, status }),
    })),
    onSuccess: async (saved, book) => {
      onAdded?.(saved, book);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["book-library"] }),
        client.invalidateQueries({ queryKey: ["books-open-library"] }),
        client.invalidateQueries({ queryKey: ["book-search"] }),
      ]);
    },
  });
  const pageCount = Math.min(100, Math.max(1, Math.ceil((search.data?.total ?? 0) / 12)));
  if (submitted.length < 2) return null;
  return <div ref={resultsRef} className="scroll-mt-24 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-sm font-medium">New books</h2>
      <label className="flex items-center gap-2 text-sm">
        Add as
        <select className="rounded-md border bg-background px-3 py-2" value={status}
          disabled={add.isPending} onChange={(event) => setStatus(event.target.value as Status)}>
          <option value="want-to-read">Want to read</option>
          <option value="reading">Reading</option>
          <option value="read">Read</option>
        </select>
      </label>
    </div>
    <p className="text-xs text-muted-foreground">Libris is searched first. Open Library adds books that are not already in the Libris results.</p>
    {search.isFetching && <p role="status" className="text-sm">Searching Libris and Open Library...</p>}
    {search.error && <p role="alert" className="text-sm text-destructive">{search.error.message}</p>}
    {add.error && <p role="alert" className="text-sm text-destructive">{add.error.message}</p>}
    {add.data && <p role="status" className="text-sm">{add.data.title}: {add.data.added ? "added to your library." : "already in your library. Its reading status was kept."}</p>}
    {search.data && <>
      <p className="text-sm text-muted-foreground">{search.data.total} results for “{submitted}”</p>
      {search.data.books.length === 0 && <p className="text-sm">No books found. Try a different title, author or ISBN.</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {search.data.books.map((book) => <li key={book.workId} className="flex gap-3 rounded-lg border p-3">
          <div className="relative flex h-28 w-[4.5rem] shrink-0 items-center justify-center overflow-hidden rounded bg-muted">
            <BookOpen className="size-6 text-muted-foreground" aria-hidden="true" />
            {book.coverUrl && <img className="absolute inset-0 size-full object-cover" src={book.coverUrl} alt=""
              loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} />}
          </div>
          <div className="min-w-0 space-y-1">
            <h3 className="break-words text-sm font-semibold">{book.title}</h3>
            <p className="text-xs text-muted-foreground">{book.authors.join(", ") || "Unknown author"}{book.year ? ` · ${book.year}` : ""}</p>
            <a className="block text-xs text-muted-foreground underline" href={sourceUrl(book)} target="_blank" rel="noopener noreferrer">{sourceLabel(book)}</a>
            <Button type="button" size="sm" variant="outline" disabled={book.inLibrary || add.isPending || search.isFetching}
              aria-label={book.inLibrary ? `${book.title} is already in your library` : `Add ${book.title}`}
              onClick={() => add.mutate(book)}>
              {!book.inLibrary && <Plus className="mr-1 size-3" aria-hidden="true" />}
              {book.inLibrary ? "In library" : add.isPending && add.variables.workId === book.workId ? "Adding..." : "Add book"}
            </Button>
          </div>
        </li>)}
      </ul>
      {pageCount > 1 && <nav aria-label="Search result pages" className="flex items-center justify-center gap-3">
        <Button type="button" variant="outline" size="sm" disabled={page === 1 || search.isFetching || add.isPending} onClick={() => goToSearchPage(page - 1)}>Previous</Button>
        <span className="text-sm">{page} / {pageCount}</span>
        <Button type="button" variant="outline" size="sm" disabled={page === pageCount || search.isFetching || add.isPending} onClick={() => goToSearchPage(page + 1)}>Next</Button>
      </nav>}
    </>}
  </div>;
}

export function BookSearch() {
  const [term, setTerm] = useState("");
  const trimmed = term.trim();
  return <section aria-label="Add books" className="space-y-4 rounded-xl border bg-card p-5">
    <h2 className="font-semibold">Find and add books</h2>
    <form className="flex flex-wrap gap-2" onSubmit={(event) => event.preventDefault()}>
      <Input className="min-w-48 flex-1" aria-label="Search for a new book" placeholder="Title, author or ISBN"
        maxLength={200} value={term} onChange={(event) => setTerm(event.target.value)} autoComplete="off" />
    </form>
    {trimmed.length > 0 && trimmed.length < 2 && (
      <p className="text-sm text-muted-foreground">Keep typing — results appear from 2 characters.</p>
    )}
    {trimmed.length >= 2 && <BookCatalogResults term={trimmed} delay={300} />}
  </section>;
}
