import { randomUUID } from "node:crypto";
import type { BookDetails, BookSeries, LibraryBook, OwnedFormat, ReadingFormat, ReadingStatus } from "./books-import";

export type BookSeriesEdit = { id?: string; name: string; memberIds: string[]; order?: number | string | null } | { id: string } | null;

export type BookEdit = {
  title?: string;
  author?: string;
  isbns?: string[];
  details?: BookDetails;
  status?: ReadingStatus;
  tags?: string[];
  owned?: boolean;
  ownedFormats?: OwnedFormat[];
  formats?: ReadingFormat[];
  series?: BookSeriesEdit | BookSeriesEdit[];
};

const TITLE_MAX = 300;
const AUTHOR_MAX = 500;
const TEXT_MAX = 300;
const DESCRIPTION_MAX = 16000;
const URL_MAX = 500;
const LIST_MAX = 80;
const LIST_ITEM_MAX = 300;
const ISBN_MAX = 10;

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

function cleanAuthor(value: unknown): string {
  if (typeof value !== "string") throw new BookEditError("Author must be text.");
  const author = value.trim().replace(/\s+/g, " ");
  if (author.length > AUTHOR_MAX) throw new BookEditError("An author can have at most 500 characters.");
  return author;
}

function cleanIsbn(value: string): string {
  const clean = value.replace(/[\s-]/g, "").toUpperCase();
  return /^(?:\d{13}|\d{9}[\dX])$/.test(clean) ? clean : "";
}

function cleanIsbns(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new BookEditError("ISBN must be text.");
  if (value.length > ISBN_MAX) throw new BookEditError("A book can have at most 10 ISBNs.");
  const isbns: string[] = [];
  for (const raw of value) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const isbn = cleanIsbn(trimmed);
    if (!isbn) throw new BookEditError("Enter a valid ISBN.");
    if (!isbns.includes(isbn)) isbns.push(isbn);
  }
  return isbns;
}

function cleanText(value: unknown, label: string, max = TEXT_MAX): string {
  if (typeof value !== "string") throw new BookEditError(`${label} must be text.`);
  const text = value.trim().replace(/\s+/g, " ");
  if (text.length > max) throw new BookEditError(`${label} can have at most ${max} characters.`);
  return text;
}

function cleanDescription(value: unknown): string {
  if (typeof value !== "string") throw new BookEditError("Description must be text.");
  const text = value.replace(/\r\n/g, "\n").trim();
  if (text.length > DESCRIPTION_MAX) throw new BookEditError("A description can have at most 16000 characters.");
  return text;
}

function cleanUrl(value: unknown, label: string): string {
  if (typeof value !== "string") throw new BookEditError(`${label} must be text.`);
  const url = value.trim();
  if (!url) return "";
  if (url.length > URL_MAX) throw new BookEditError(`${label} can have at most ${URL_MAX} characters.`);
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("protocol");
  } catch {
    throw new BookEditError(`Enter a valid ${label.toLocaleLowerCase("en")} URL.`);
  }
  return url;
}

function cleanYear(value: unknown): number | null {
  if (value === null || value === "") return null;
  const year = typeof value === "number" ? value : typeof value === "string" && /^\d{1,4}$/.test(value.trim()) ? Number(value.trim()) : NaN;
  if (!Number.isInteger(year) || year < 1 || year > 2100) throw new BookEditError("Enter a first published year from 1 to 2100.");
  return year;
}

function cleanPages(value: unknown): number | null {
  if (value === null || value === "") return null;
  const pages = typeof value === "number" ? value : typeof value === "string" && /^\d{1,5}$/.test(value.trim()) ? Number(value.trim()) : NaN;
  if (!Number.isInteger(pages) || pages < 1 || pages > 20000) throw new BookEditError("Enter a page count from 1 to 20000.");
  return pages;
}

function cleanList(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new BookEditError(`${label} must be text.`);
  if (value.length > LIST_MAX) throw new BookEditError(`A book can have at most ${LIST_MAX} ${label.toLocaleLowerCase("en")}.`);
  const seen = new Set<string>();
  const items: string[] = [];
  for (const raw of value) {
    const item = raw.trim().replace(/\s+/g, " ");
    if (!item) continue;
    if (item.length > LIST_ITEM_MAX) throw new BookEditError(`Each ${label.toLocaleLowerCase("en").replace(/s$/, "")} can have at most ${LIST_ITEM_MAX} characters.`);
    const key = item.toLocaleLowerCase("sv-SE");
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }
  return items;
}

function cleanDetails(value: unknown, current: BookDetails | undefined): BookDetails {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new BookEditError("Book details must be an object.");
  const input = value as Record<string, unknown>;
  const next: BookDetails = { ...current };
  if ("subtitle" in input) next.subtitle = cleanText(input.subtitle, "Subtitle");
  if ("editionTitle" in input) next.editionTitle = cleanText(input.editionTitle, "Edition");
  if ("authors" in input) next.authors = cleanList(input.authors, "Authors");
  if ("publishers" in input) next.publishers = cleanList(input.publishers, "Publishers");
  if ("publishDate" in input) next.publishDate = cleanText(input.publishDate, "Published");
  if ("year" in input) next.year = cleanYear(input.year);
  if ("pages" in input) next.pages = cleanPages(input.pages);
  if ("description" in input) next.description = cleanDescription(input.description);
  if ("subjects" in input) next.subjects = cleanList(input.subjects, "Subjects");
  if ("sources" in input) next.sources = cleanList(input.sources, "Sources");
  if ("url" in input) next.url = cleanUrl(input.url, "Catalog record");
  if ("librisUrl" in input) next.librisUrl = cleanUrl(input.librisUrl, "Libris");
  return next;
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

export function seriesAuthors(book: LibraryBook): string[] {
  return [book.author, ...(book.details?.authors ?? []), ...(book.openLibraryWork?.authors ?? [])].filter((name) => name.trim());
}

function writtenBy(book: LibraryBook, author: string) {
  return seriesAuthors(book).some((name) => sameAuthor(name, author));
}

function sameSeriesName(a: string, b: string) {
  return a.trim().toLocaleLowerCase("sv-SE") === b.trim().toLocaleLowerCase("sv-SE");
}

function normalizedSeriesOrderText(value: string) {
  return value.trim().replace(",", ".");
}

function storedSeriesOrder(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 9999) return value;
  if (typeof value === "string" && /^\d+(?:[.,]\d{1,2})?$/.test(value.trim())) {
    const order = Number(normalizedSeriesOrderText(value));
    if (Number.isFinite(order) && order >= 0 && order <= 9999) return order;
  }
  return undefined;
}

function cleanSeriesOrder(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const order = storedSeriesOrder(value);
  if (order === undefined) throw new BookEditError("Enter a series number from 0 to 9999.");
  return order;
}

function seriesEntry(id: string, name: string, order?: number | null): BookSeries {
  return order == null ? { id, name } : { id, name, order };
}

export function readSeries(book: LibraryBook): BookSeries[] {
  const value = book.series;
  const list = Array.isArray(value) ? value : value ? [value] : [];
  const seen = new Set<string>();
  const series: BookSeries[] = [];
  for (const item of list) {
    if (!item || typeof item.id !== "string" || !item.id || typeof item.name !== "string" || !item.name.trim() || seen.has(item.id)) continue;
    seen.add(item.id);
    const order = storedSeriesOrder(item.order);
    series.push(seriesEntry(item.id, item.name.trim(), order));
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

function assignSeries(books: Map<string, LibraryBook>, changed: Set<string>, current: LibraryBook, series: { id?: string; name: string; memberIds: string[]; order?: number | string | null }) {
  const name = typeof series.name === "string" ? series.name.trim() : "";
  if (!name || name.length > 80) throw new BookEditError("Enter a series name of 1–80 characters.");
  const currentOrder = "order" in series ? cleanSeriesOrder(series.order) : undefined;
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
    if (!already && !writtenBy(member, current.author)) throw new BookEditError("Choose books by the same author.");
    if (!already && readSeries(member).length >= 20) throw new BookEditError("A book can belong to at most 20 series.");
  }
  for (const book of books.values()) {
    const source = books.get(book.id) ?? book;
    if (memberIds.includes(book.id)) {
      const previous = readSeries(source).find((item) => item.id === id);
      const order = book.id === current.id
        ? (currentOrder === undefined ? previous?.order : currentOrder)
        : previous?.order;
      books.set(book.id, upsertSeries(source, seriesEntry(id, name, order)));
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
  if (edit.author !== undefined) {
    working = { ...next.get(bookId)!, author: cleanAuthor(edit.author) };
    save(working);
  }
  if (edit.isbns !== undefined) {
    working = { ...next.get(bookId)!, isbns: cleanIsbns(edit.isbns) };
    save(working);
  }
  if (edit.details !== undefined) {
    const currentBook = next.get(bookId)!;
    working = { ...currentBook, details: cleanDetails(edit.details, currentBook.details) };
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
    const operations = Array.isArray(edit.series) ? edit.series : [edit.series];
    if (operations.length > 40) throw new BookEditError("A book can belong to at most 20 series.");
    for (const series of operations) {
      const currentBook = next.get(bookId)!;
      if (series === null) save(withSeries(currentBook, []));
      else if (!("memberIds" in series)) {
        if (!series.id) throw new BookEditError("Choose a series from this book.");
        save(removeSeries(currentBook, series.id));
      }
      else assignSeries(next, changed, currentBook, series);
    }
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
