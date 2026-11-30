import type { LibraryBook, ReadingStatus } from "./books-import";

export type CatalogBook = {
  workId: string; title: string; authors: string[]; year: number | null; coverUrl: string | null;
  source?: "libris" | "open-library"; url?: string; isbn?: string;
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
      coverUrl: coverId ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg` : null,
      source: "open-library", url: `https://openlibrary.org/works/${workId}` });
  }
  const total = Number(root.numFound ?? root.num_found);
  return { books, total: Number.isSafeInteger(total) && total >= 0 ? total : books.length };
}

function cleanIsbn(value: string) {
  const clean = value.replace(/[\s-]/g, "").toUpperCase();
  return /^(?:\d{13}|\d{9}[\dX])$/.test(clean) ? clean : "";
}

function librisAuthor(value: string) {
  const withoutYears = value.replace(/,\s*\d{4}\s*-\s*\d{0,4}\s*$/, "").trim();
  const parts = withoutYears.split(",").map((part) => part.trim()).filter(Boolean);
  return parts.length === 2 ? `${parts[1]} ${parts[0]}` : withoutYears;
}

function catalogIsbn(value: unknown) {
  const values = Array.isArray(value) ? value : [value];
  const cleaned = values.filter((item): item is string => typeof item === "string").map(cleanIsbn).filter(Boolean);
  return cleaned.find((isbn) => isbn.length === 13) ?? cleaned[0] ?? "";
}

export function parseLibrisBooks(payload: unknown): { books: CatalogBook[]; total: number } {
  const xsearch = record(record(payload)?.xsearch);
  if (!xsearch) throw new Error("Invalid Libris response.");
  const rawList = xsearch.list;
  const rows = Array.isArray(rawList) ? rawList : rawList ? [rawList] : [];
  const books: CatalogBook[] = [];
  for (const value of rows) {
    const row = record(value);
    const bibId = typeof row?.identifier === "string" ? row.identifier.match(/\/bib\/([A-Za-z0-9]+)$/)?.[1] : null;
    const type = typeof row?.type === "string" ? row.type.toLocaleLowerCase("en") : "book";
    if (!row || !bibId || type !== "book" || typeof row.title !== "string" || !row.title.trim()) continue;
    const creators = Array.isArray(row.creator) ? row.creator : typeof row.creator === "string" ? row.creator.split(/\s+;\s+/) : [];
    const isbn = catalogIsbn(row.isbn);
    const yearMatch = typeof row.date === "string" ? row.date.match(/\b(?:1[5-9]\d{2}|20\d{2})\b/) : null;
    books.push({
      workId: `libris-${bibId}`, title: row.title.trim().slice(0, 1000),
      authors: creators.filter((name): name is string => typeof name === "string" && Boolean(name.trim())).slice(0, 20).map((name) => librisAuthor(name).slice(0, 300)),
      year: yearMatch ? Number(yearMatch[0]) : null,
      coverUrl: isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg` : null,
      source: "libris", url: `https://libris.kb.se/bib/${bibId}`, ...(isbn ? { isbn } : {}),
    });
  }
  const total = Number(xsearch.records);
  return { books, total: Number.isSafeInteger(total) && total >= 0 ? total : books.length };
}

export function sameCatalogBook(a: CatalogBook, b: CatalogBook) {
  if (a.isbn && b.isbn && a.isbn === b.isbn) return true;
  if (normalize(a.title) !== normalize(b.title)) return false;
  if (a.authors.length === 0 || b.authors.length === 0) return true;
  return a.authors.some((author) => b.authors.some((other) => normalize(author) === normalize(other)));
}

export function mergeCatalogResults(
  primary: { books: CatalogBook[]; total: number } | null,
  secondary: { books: CatalogBook[]; total: number } | null,
) {
  if (!primary && !secondary) throw new Error("Book search is unavailable right now. Please try again.");
  const first = primary?.books ?? [];
  const second = (secondary?.books ?? []).filter((book) => !first.some((item) => sameCatalogBook(item, book)));
  return { books: [...first, ...second], total: Math.max(primary?.total ?? 0, secondary?.total ?? 0) };
}

export function findCatalogDuplicate(books: LibraryBook[], candidate: CatalogBook): LibraryBook | undefined {
  return books.find((book) => book.openLibraryWork?.workId === candidate.workId ||
    (candidate.isbn && book.isbns.some((isbn) => cleanIsbn(isbn) === candidate.isbn)) ||
    (normalize(book.title) === normalize(candidate.title) && Boolean(book.author.trim()) &&
      (normalize(book.author) === normalize(candidate.authors.join(", ")) || candidate.authors.some((author) => normalize(author) === normalize(book.author)))));
}

function catalogUrl(source: CatalogBook) {
  if (source.workId.startsWith("libris-") && /^libris-[A-Za-z0-9]+$/.test(source.workId)) {
    return `https://libris.kb.se/bib/${source.workId.slice("libris-".length)}`;
  }
  return `https://openlibrary.org/works/${source.workId}`;
}

export function catalogBookToLibrary(candidate: CatalogBook, status: ReadingStatus): LibraryBook {
  const libris = candidate.source === "libris" && candidate.workId.startsWith("libris-");
  return { id: libris ? candidate.workId : `ol-${candidate.workId}`, title: candidate.title, author: candidate.authors.join(", "), status,
    // Open Library hits describe works, not exact editions. Libris hits are bibliographic records and keep one ISBN.
    isbns: libris && candidate.isbn ? [candidate.isbn] : [], tags: [], goodreads: [], storytel: [], openLibraryWork: candidate };
}

export function catalogMetadata(book: LibraryBook) {
  const source = book.openLibraryWork;
  return source ? { authors: source.authors, coverUrl: source.coverUrl, publishers: [],
    publishDate: source.year ? String(source.year) : "", year: source.year, description: "", pages: null,
    url: catalogUrl(source) } : null;
}
