import { randomUUID } from "node:crypto";
import type { BookSeries, LibraryBook, OwnedFormat, ReadingFormat, ReadingStatus } from "./books-import";

export type BookEdit = {
  title?: string;
  status?: ReadingStatus;
  tags?: string[];
  owned?: boolean;
  ownedFormats?: OwnedFormat[];
  formats?: ReadingFormat[];
  series?: { id?: string; name: string; memberIds: string[] } | { id: string } | null;
};

const TITLE_MAX = 300;

export class BookEditError extends Error {}

const STATUSES = new Set<ReadingStatus>(["want-to-read", "reading", "read"]);
const FORMATS: ReadingFormat[] = ["physical", "digital", "audio"];
const OWNED_FORMATS: OwnedFormat[] = ["hardcover", "trade", "pocket"];

function cleanTitle(value: unknown): string {
  if (typeof value !== "string") throw new BookEditError("Enter a title.");
  const title = value.trim().replace(/\s+/g, " ");
  if (!title) throw new BookEditError("Enter a title.");
  if (title.length > TITLE_MAX) throw new BookEditError("A title can have at most 300 characters.");
  return title;
}

function cleanTags(value: string[]): string[] {
  if (value.length > 40) throw new BookEditError("A book can have at most 40 tags.");
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of value) {
    const tag = raw.trim();
    if (!tag || tag.length > 40) throw new BookEditError("Each tag needs 1–40 characters.");
    const key = tag.toLocaleLowerCase("sv-SE");
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}

function cleanFormats(value: ReadingFormat[]): ReadingFormat[] {
  if (value.some((format) => !FORMATS.includes(format))) throw new BookEditError("Choose physical, digital, listened, or a combination.");
  return FORMATS.filter((format) => value.includes(format));
}

function cleanOwnedFormats(value: OwnedFormat[]): OwnedFormat[] {
  if (value.some((format) => !OWNED_FORMATS.includes(format))) throw new BookEditError("Choose inbunden, storpocket, pocket, or a combination.");
  return OWNED_FORMATS.filter((format) => value.includes(format));
}

function sameAuthor(a: string, b: string) {
  return a.trim().toLocaleLowerCase("sv-SE") === b.trim().toLocaleLowerCase("sv-SE");
}

function sameSeriesName(a: string, b: string) {
  return a.trim().toLocaleLowerCase("sv-SE") === b.trim().toLocaleLowerCase("sv-SE");
}

export function readSeries(book: LibraryBook): BookSeries[] {
  const value = book.series;
  const list = Array.isArray(value) ? value : value ? [value] : [];
  const seen = new Set<string>();
  const series: BookSeries[] = [];
  for (const item of list) {
    if (!item || typeof item.id !== "string" || !item.id || typeof item.name !== "string" || !item.name.trim() || seen.has(item.id)) continue;
    seen.add(item.id);
    series.push({ id: item.id, name: item.name.trim() });
  }
  return series;
}

function withSeries(book: LibraryBook, series: BookSeries[]): LibraryBook {
  const next = { ...book };
  if (series.length === 0) delete next.series;
  else next.series = series;
  return next;
}

function upsertSeries(book: LibraryBook, entry: BookSeries): LibraryBook {
  return withSeries(book, [...readSeries(book).filter((item) => item.id !== entry.id), entry]);
}

function removeSeries(book: LibraryBook, id: string): LibraryBook {
  return withSeries(book, readSeries(book).filter((item) => item.id !== id));
}

function assignSeries(books: Map<string, LibraryBook>, changed: Set<string>, current: LibraryBook, series: { id?: string; name: string; memberIds: string[] }) {
  const name = typeof series.name === "string" ? series.name.trim() : "";
  if (!name || name.length > 80) throw new BookEditError("Enter a series name of 1–80 characters.");
  if (!Array.isArray(series.memberIds) || series.memberIds.some((id) => typeof id !== "string")) {
    throw new BookEditError("Choose books from your library.");
  }
  const memberIds = [...new Set(series.memberIds)];
  if (!memberIds.includes(current.id)) memberIds.push(current.id);
  if (memberIds.length > 100) throw new BookEditError("A series can include at most 100 books.");
  if (memberIds.some((id) => !books.has(id))) throw new BookEditError("Choose books from your library.");
  const authorSeries = new Map<string, BookSeries>();
  for (const book of books.values()) {
    if (!sameAuthor(book.author, current.author)) continue;
    for (const item of readSeries(book)) authorSeries.set(item.id, item);
  }
  const id = series.id?.trim() || `series-${randomUUID()}`;
  if (series.id && !authorSeries.has(id) && ![...books.values()].some((book) => readSeries(book).some((item) => item.id === id))) {
    throw new BookEditError("Choose a series from this book.");
  }
  if ([...authorSeries.values()].some((item) => item.id !== id && sameSeriesName(item.name, name))) {
    throw new BookEditError("A series with that name already exists for this author.");
  }
  for (const memberId of memberIds) {
    const member = books.get(memberId)!;
    const already = readSeries(member).some((item) => item.id === id);
    if (!already && !sameAuthor(member.author, current.author)) throw new BookEditError("Choose books by the same author.");
    if (!already && readSeries(member).length >= 20) throw new BookEditError("A book can belong to at most 20 series.");
  }
  for (const book of books.values()) {
    const source = books.get(book.id) ?? book;
    if (memberIds.includes(book.id)) {
      books.set(book.id, upsertSeries(source, { id, name }));
      changed.add(book.id);
    } else if (readSeries(source).some((item) => item.id === id)) {
      books.set(book.id, removeSeries(source, id));
      changed.add(book.id);
    }
  }
}

export function applyBookEdits(books: LibraryBook[], bookId: string, edit: BookEdit): LibraryBook[] {
  if (Object.keys(edit).length === 0) throw new BookEditError("Choose a change to save.");
  const found = books.find((book) => book.id === bookId);
  if (!found) throw new BookEditError("This book is not in your library.");
  const next = new Map(books.map((book) => [book.id, book]));
  const changed = new Set<string>();
  const save = (book: LibraryBook) => {
    next.set(book.id, book);
    changed.add(book.id);
  };

  let working = found;
  if (edit.title !== undefined) {
    working = { ...working, title: cleanTitle(edit.title) };
    save(working);
  }
  if (edit.status !== undefined) {
    if (!STATUSES.has(edit.status)) throw new BookEditError("Choose a reading status.");
    working = { ...working, status: edit.status };
    save(working);
  }
  if (edit.tags !== undefined) {
    if (!Array.isArray(edit.tags) || edit.tags.some((tag) => typeof tag !== "string")) throw new BookEditError("Tags must be text.");
    working = { ...next.get(bookId)!, tags: cleanTags(edit.tags) };
    save(working);
  }
  if (edit.owned !== undefined) {
    if (typeof edit.owned !== "boolean") throw new BookEditError("Owned must be yes or no.");
    working = { ...next.get(bookId)!, owned: edit.owned, ...(edit.owned ? {} : { ownedFormats: [] }) };
    save(working);
  }
  if (edit.ownedFormats !== undefined) {
    if (!Array.isArray(edit.ownedFormats)) throw new BookEditError("Choose an owned format.");
    const ownedFormats = cleanOwnedFormats(edit.ownedFormats);
    working = { ...next.get(bookId)!, ownedFormats, ...(ownedFormats.length > 0 ? { owned: true } : {}) };
    save(working);
  }
  if (edit.formats !== undefined) {
    if (!Array.isArray(edit.formats)) throw new BookEditError("Choose a reading format.");
    working = { ...next.get(bookId)!, formats: cleanFormats(edit.formats) };
    save(working);
  }
  if (edit.series !== undefined) {
    const currentBook = next.get(bookId)!;
    if (edit.series === null) save(withSeries(currentBook, []));
    else if (!("memberIds" in edit.series)) {
      if (!edit.series.id) throw new BookEditError("Choose a series from this book.");
      save(removeSeries(currentBook, edit.series.id));
    }
    else assignSeries(next, changed, currentBook, edit.series);
  }
  if (changed.size === 0) save(next.get(bookId)!);
  return [...changed].map((id) => next.get(id)!);
}

export function savedFormats(book: LibraryBook): ReadingFormat[] {
  return FORMATS.filter((format) => book.formats?.includes(format));
}

export function savedOwnedFormats(book: LibraryBook): OwnedFormat[] {
  return OWNED_FORMATS.filter((format) => book.ownedFormats?.includes(format));
}

export function savedSeries(book: LibraryBook): BookSeries[] {
  return readSeries(book).sort((a, b) => a.name.localeCompare(b.name, "sv"));
}
