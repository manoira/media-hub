import type { LibraryBook, ReadingStatus } from "./books-import";

export type CatalogBook = {
  workId: string; title: string; authors: string[]; year: number | null; coverUrl: string | null;
};
const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase("sv-SE").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function parseCatalogBooks(payload: unknown): { books: CatalogBook[]; total: number } {
  const root = record(payload);
  if (!root || !Array.isArray(root.docs)) throw new Error("Invalid book search response.");
  const books: CatalogBook[] = [];
  for (const value of root.docs) {
    const row = record(value);
    const workId = typeof row?.key === "string" ? row.key.match(/^(?:\/works\/)?(OL\d+W)$/)?.[1] : null;
    if (!row || !workId || typeof row.title !== "string" || !row.title.trim()) continue;
    const coverId = typeof row.cover_i === "number" && Number.isSafeInteger(row.cover_i) && row.cover_i > 0 ? row.cover_i : null;
    books.push({ workId, title: row.title.trim().slice(0, 1000),
      authors: Array.isArray(row.author_name) ? row.author_name.filter((name): name is string => typeof name === "string" && Boolean(name.trim())).slice(0, 20).map((name) => name.trim().slice(0, 300)) : [],
      year: typeof row.first_publish_year === "number" && Number.isInteger(row.first_publish_year) ? row.first_publish_year : null,
      coverUrl: coverId ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` : null });
  }
  const total = Number(root.numFound ?? root.num_found);
  return { books, total: Number.isSafeInteger(total) && total >= 0 ? total : books.length };
}

export function findCatalogDuplicate(books: LibraryBook[], candidate: CatalogBook): LibraryBook | undefined {
  return books.find((book) => book.openLibraryWork?.workId === candidate.workId ||
    (normalize(book.title) === normalize(candidate.title) && Boolean(book.author.trim()) &&
      (normalize(book.author) === normalize(candidate.authors.join(", ")) || candidate.authors.some((author) => normalize(author) === normalize(book.author)))));
}

export function catalogBookToLibrary(candidate: CatalogBook, status: ReadingStatus): LibraryBook {
  return { id: `ol-${candidate.workId}`, title: candidate.title, author: candidate.authors.join(", "), status,
    // Search results describe works, not exact editions; never attach edition ISBNs to a work-level cover.
    isbns: [], tags: [], goodreads: [], storytel: [], openLibraryWork: candidate };
}

export function catalogMetadata(book: LibraryBook) {
  const source = book.openLibraryWork;
  return source ? { authors: source.authors, coverUrl: source.coverUrl, publishers: [],
    publishDate: source.year ? String(source.year) : "", pages: null, url: `https://openlibrary.org/works/${source.workId}` } : null;
}
