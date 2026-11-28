import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Result = { workId: string; title: string; authors: string[]; year: number | null; coverUrl: string | null; inLibrary: boolean };
type Status = "want-to-read" | "reading" | "read";
async function response<T>(res: Response): Promise<T> {
  if (res.status === 401) throw new Error("Sign in again to access your book library.");
  if (!res.headers.get("content-type")?.includes("application/json")) throw new Error("Book search did not respond. Please try again.");
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? "The request failed. Please try again.");
  return body;
}

export function BookSearch() {
  const [term, setTerm] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<Status>("want-to-read");
  const client = useQueryClient();
  const search = useQuery({
    queryKey: ["book-search", submitted, page], enabled: submitted.length >= 2, retry: false, staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => response<{ books: Result[]; total: number }>(await fetch(
      `/api/books/search?q=${encodeURIComponent(submitted)}&page=${page}`, { credentials: "include", signal })),
  });
  const add = useMutation({
    mutationFn: async (book: Result) => response<{ added: boolean; title: string }>(await fetch("/api/books", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json", "x-media-hub-request": "1" },
      body: JSON.stringify({ workId: book.workId, status }),
    })),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["book-library"] }),
        client.invalidateQueries({ queryKey: ["books-open-library"] }),
        client.invalidateQueries({ queryKey: ["book-search"] }),
      ]);
    },
  });
  const pageCount = Math.min(100, Math.max(1, Math.ceil((search.data?.total ?? 0) / 12)));
  return <section aria-label="Add books from Open Library" className="space-y-4 rounded-xl border bg-card p-5">
    <h2 className="font-semibold">Find and add books</h2>
    <form className="flex flex-wrap gap-2" onSubmit={(event) => {
      event.preventDefault(); add.reset(); setPage(1);
      if (submitted === term.trim() && page === 1) void search.refetch();
      else setSubmitted(term.trim());
    }}>
      <Input className="min-w-48 flex-1" aria-label="Search Open Library" placeholder="Title, author or ISBN"
        minLength={2} maxLength={200} required value={term} onChange={(event) => setTerm(event.target.value)} />
      <Button type="submit" disabled={term.trim().length < 2 || search.isFetching}>
        <Search className="mr-2 size-4" aria-hidden="true" />{search.isFetching ? "Searching..." : "Search"}
      </Button>
    </form>
    <label className="flex flex-wrap items-center gap-3 text-sm">
      Add as
      <select className="rounded-md border bg-background px-3 py-2" value={status}
        disabled={add.isPending} onChange={(event) => setStatus(event.target.value as Status)}>
        <option value="want-to-read">Want to read</option>
        <option value="reading">Currently reading</option>
        <option value="read">Read</option>
      </select>
    </label>
    <p className="text-xs text-muted-foreground">Search powered by Open Library. Results represent works and may show a cover from another edition.</p>
    {search.isFetching && <p role="status" className="text-sm">Searching Open Library...</p>}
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
            <a className="block text-xs text-muted-foreground underline" href={`https://openlibrary.org/works/${book.workId}`} target="_blank" rel="noopener noreferrer">Open Library</a>
            <Button size="sm" variant="outline" disabled={book.inLibrary || add.isPending || search.isFetching}
              aria-label={book.inLibrary ? `${book.title} is already in your library` : `Add ${book.title}`}
              onClick={() => add.mutate(book)}>
              {!book.inLibrary && <Plus className="mr-1 size-3" aria-hidden="true" />}
              {book.inLibrary ? "In library" : add.isPending && add.variables.workId === book.workId ? "Adding..." : "Add book"}
            </Button>
          </div>
        </li>)}
      </ul>
      {pageCount > 1 && <nav aria-label="Search result pages" className="flex items-center justify-center gap-3">
        <Button variant="outline" size="sm" disabled={page === 1 || search.isFetching || add.isPending} onClick={() => setPage(page - 1)}>Previous</Button>
        <span className="text-sm">{page} / {pageCount}</span>
        <Button variant="outline" size="sm" disabled={page === pageCount || search.isFetching || add.isPending} onClick={() => setPage(page + 1)}>Next</Button>
      </nav>}
    </>}
  </section>;
}
