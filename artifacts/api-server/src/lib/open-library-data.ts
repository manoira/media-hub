import type { LibraryBook } from "./books-import";

export type OpenLibraryMetadata = {
  isbn: string;
  editionId: string;
  url: string;
  title: string;
  subtitle: string;
  authors: string[];
  publishers: string[];
  publishDate: string;
  year: number | null;
  pages: number | null;
  description: string;
  subjects: string[];
  coverUrl: string | null;
};

// Canonical ISBN-13 keys let paperback ISBN-10/13 pairs share one cached lookup.
export function canonicalIsbn(value: string): string | null {
  const clean = value.replace(/[\s-]/g, "").toUpperCase();
  let base: string;
  if (/^\d{9}[\dX]$/.test(clean)) {
    const sum = [...clean].reduce((total, char, i) => total + (char === "X" ? 10 : Number(char)) * (10 - i), 0);
    if (sum % 11 !== 0) return null;
    base = "978" + clean.slice(0, 9);
  } else if (/^97[89]\d{10}$/.test(clean)) base = clean.slice(0, 12);
  else return null;
  const sum = [...base].reduce((total, char, i) => total + Number(char) * (i % 2 ? 3 : 1), 0);
  const result = base + ((10 - sum % 10) % 10);
  return clean.length === 13 && result !== clean ? null : result;
}

type JsonObject = Record<string, unknown>;
function object(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
function names(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => text(object(item)?.name)).filter(Boolean))].slice(0, 30);
}
function descriptionOf(row: JsonObject): string {
  const excerpts = Array.isArray(row.excerpts) ? row.excerpts : [];
  const excerpt = excerpts.map((item) => text(object(item)?.text)).find(Boolean) ?? "";
  const notes = text(row.notes) || text(object(row.notes)?.value);
  return (excerpt || notes).replace(/\s+/g, " ").trim().slice(0, 2000);
}
function yearOf(value: string): number | null {
  const match = value.match(/\b(?:1[5-9]\d{2}|20\d{2})\b/);
  return match ? Number(match[0]) : null;
}

export function parseOpenLibraryBatch(payload: unknown, requested: string[]): Map<string, OpenLibraryMetadata> {
  const root = object(payload);
  if (!root || "error" in root) throw new Error("Open Library returned an invalid response.");
  const result = new Map<string, OpenLibraryMetadata>();
  for (const isbn of requested) {
    const row = object(root[`ISBN:${isbn}`]);
    if (!row) continue;
    const identifiers = object(row.identifiers);
    const returnedIsbns = [identifiers?.isbn_10, identifiers?.isbn_13]
      .flatMap((items) => Array.isArray(items) ? items : [])
      .filter((item): item is string => typeof item === "string");
    if (!returnedIsbns.some((value) => canonicalIsbn(value) === isbn)) continue;
    const editionId = text(row.key).match(/^\/books\/(OL\d+M)$/)?.[1];
    const title = text(row.title);
    if (!editionId || !title) continue;
    const cover = object(row.cover);
    const coverUrl = [cover?.medium, cover?.large, cover?.small]
      .map(text).find((url) => /^https?:\/\/covers\.openlibrary\.org\/b\/id\/\d+-[SML]\.jpg$/.test(url));
    result.set(isbn, {
      isbn, editionId, url: `https://openlibrary.org/books/${editionId}`,
      title, subtitle: text(row.subtitle), authors: names(row.authors), publishers: names(row.publishers),
      publishDate: text(row.publish_date),
      year: yearOf(text(row.publish_date)),
      description: descriptionOf(row),
      pages: Number.isInteger(row.number_of_pages) && Number(row.number_of_pages) > 0 ? Number(row.number_of_pages) : null,
      subjects: names(row.subjects),
      coverUrl: coverUrl ? coverUrl.replace(/^http:/, "https:") : null,
    });
  }
  return result;
}

function normalized(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("sv-SE").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
function titleKey(value: string): string {
  return normalized(value.replace(/\s*\([^)]*(?:#\d|edition|utgåva)[^)]*\)\s*$/i, ""));
}

export function chooseOpenLibraryMetadata(book: LibraryBook, cache: Map<string, OpenLibraryMetadata>): OpenLibraryMetadata | null {
  const matches = book.isbns.flatMap((isbn) => {
    const key = canonicalIsbn(isbn);
    const metadata = key ? cache.get(key) : undefined;
    if (!metadata) return [];
    if (book.author.trim()) {
      if (!metadata.authors.some((author) => normalized(author) === normalized(book.author))) return [];
    } else {
      const bookTitle = titleKey(book.title);
      if (bookTitle !== titleKey(metadata.title) && bookTitle !== titleKey(`${metadata.title}: ${metadata.subtitle}`)) return [];
    }
    return [metadata];
  });
  return matches.find((metadata) => metadata.coverUrl) ?? matches[0] ?? null;
}
