import type { LibraryBook, ReadingStatus, SourceRow } from "./books-import";

function normalize(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("sv-SE").replace(/\s+/g, " ").trim();
}

function uniqueRows(rows: SourceRow[]): SourceRow[] {
  const keyed = rows.map((row) => [
    JSON.stringify(Object.entries(row).sort(([a], [b]) => a.localeCompare(b))), row,
  ] as const);
  return [...new Map(keyed).entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => row);
}

function mergedStatus(books: LibraryBook[]): ReadingStatus {
  if (books.some((book) => book.status === "read")) return "read";
  if (books.some((book) => book.status === "reading")) return "reading";
  return "want-to-read";
}

export function deduplicateVerifiedBooks(input: LibraryBook[]) {
  const books = new Map(input.map((book) => [book.id, structuredClone(book)]));
  const groups = new Map<string, LibraryBook[]>();
  for (const book of books.values()) {
    const title = normalize(book.title);
    const author = normalize(book.author);
    // Both exports of a work must identify its author. Unknown Storytel authors
    // and different titles require a separate review of their edition metadata.
    if (!title || !author || !book.goodreads.length) continue;
    if (book.goodreads.some((row) => normalize(row.Author ?? "") !== author)) continue;
    const key = JSON.stringify([title, author]);
    groups.set(key, [...(groups.get(key) ?? []), book]);
  }

  const merges: Array<{ keepId: string; removedIds: string[] }> = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.id.localeCompare(b.id));
    const keep = group[0];
    keep.status = mergedStatus(group);
    keep.isbns = [...new Set(group.flatMap((book) => book.isbns))];
    keep.tags = [...new Set(group.flatMap((book) => book.tags))];
    keep.goodreads = uniqueRows(group.flatMap((book) => book.goodreads));
    keep.storytel = uniqueRows(group.flatMap((book) => book.storytel));
    const removedIds = group.slice(1).map((book) => book.id);
    for (const id of removedIds) books.delete(id);
    merges.push({ keepId: keep.id, removedIds });
  }
  return { books: [...books.values()], merges };
}
