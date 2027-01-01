import { bookAuthor, bookHasCover, type LibraryBookCard, type OwnedFormat, type ReadingFormat, type ReadingStatus } from "@/components/book-cover";
import { YEAR_OPTIONS, isYearRangeActive, type YearRange } from "@/lib/browse-filters";

export type BookSortBy = "title" | "author" | "year" | "status";
export type BookCoverFilter = "has-cover" | "missing-cover";
export type BookShelfFilter = "owned" | "not-owned";

export const BOOK_SORT_OPTIONS: { value: BookSortBy; label: string }[] = [
  { value: "title", label: "Name" },
  { value: "author", label: "Author" },
  { value: "year", label: "Year" },
  { value: "status", label: "Status" },
];

export const BOOK_STATUS_OPTIONS: { value: ReadingStatus; label: string }[] = [
  { value: "want-to-read", label: "Want to read" },
  { value: "reading", label: "Reading" },
  { value: "read", label: "Read" },
];

export const BOOK_FORMAT_OPTIONS: { value: ReadingFormat; label: string }[] = [
  { value: "physical", label: "Fysiskt" },
  { value: "digital", label: "Digitalt" },
  { value: "audio", label: "Lyssnat" },
];

export const BOOK_COVER_OPTIONS: { value: BookCoverFilter; label: string }[] = [
  { value: "has-cover", label: "Has cover" },
  { value: "missing-cover", label: "Missing cover" },
];

export const BOOK_SHELF_OPTIONS: { value: BookShelfFilter; label: string }[] = [
  { value: "owned", label: "On shelf" },
  { value: "not-owned", label: "Not on shelf" },
];

export const BOOK_YEAR_OPTIONS = YEAR_OPTIONS.filter(isYearRangeActive).map((opt) => ({
  label: opt.label,
  value: encodeBookYearRange(opt)!,
}));

export type BookFilterState = {
  statuses: ReadingStatus[];
  yearRanges: YearRange[];
  tags: string[];
  formats: ReadingFormat[];
  covers: BookCoverFilter[];
  shelf: BookShelfFilter[];
  ownedFormats: OwnedFormat[];
};

export function defaultBookFilters(): BookFilterState {
  return {
    statuses: [],
    yearRanges: [],
    tags: [],
    formats: [],
    covers: [],
    shelf: [],
    ownedFormats: [],
  };
}

export function encodeBookYearRange(range: YearRange): string | null {
  if (range.min === undefined && range.max === undefined) return null;
  if (range.min !== undefined && range.max !== undefined) {
    if (range.min === range.max) return String(range.min);
    return `${range.min}-${range.max}`;
  }
  if (range.max !== undefined) return `-${range.max}`;
  if (range.min !== undefined) return `${range.min}-`;
  return null;
}

export function decodeBookYearRange(encoded: string): YearRange | null {
  return YEAR_OPTIONS.find((opt) => encodeBookYearRange(opt) === encoded) ?? null;
}

export function bookYear(book: LibraryBookCard): number | null {
  if (typeof book.openLibrary?.year === "number") return book.openLibrary.year;
  const match = book.openLibrary?.publishDate?.match(/\b(?:1[5-9]\d{2}|20\d{2})\b/);
  return match ? Number(match[0]) : null;
}

function matchesYearRange(year: number, range: YearRange): boolean {
  if (range.min !== undefined && year < range.min) return false;
  if (range.max !== undefined && year > range.max) return false;
  return true;
}

function tagKey(value: string) {
  return value.trim().toLocaleLowerCase("sv");
}

export function hasActiveBookFilters(state: BookFilterState): boolean {
  return (
    state.statuses.length > 0 ||
    state.yearRanges.length > 0 ||
    state.tags.length > 0 ||
    state.formats.length > 0 ||
    state.covers.length > 0 ||
    state.shelf.length > 0 ||
    state.ownedFormats.length > 0
  );
}

export function filterLibraryBooks(books: LibraryBookCard[], state: BookFilterState): LibraryBookCard[] {
  return books.filter((book) => {
    if (state.statuses.length > 0 && !state.statuses.includes(book.status)) return false;

    if (state.yearRanges.length > 0) {
      const year = bookYear(book);
      if (year === null || !state.yearRanges.some((range) => matchesYearRange(year, range))) return false;
    }

    if (state.tags.length > 0) {
      const bookTags = new Set(book.tags.map(tagKey));
      if (!state.tags.some((tag) => bookTags.has(tagKey(tag)))) return false;
    }

    if (state.formats.length > 0) {
      const formats = book.formats ?? [];
      if (!state.formats.some((format) => formats.includes(format))) return false;
    }

    if (state.covers.length > 0) {
      const hasCover = bookHasCover(book);
      const matchesCover = state.covers.some((cover) => (cover === "has-cover" ? hasCover : !hasCover));
      if (!matchesCover) return false;
    }

    if (state.shelf.length > 0) {
      const owned = book.owned === true;
      const matchesShelf = state.shelf.some((value) => (value === "owned" ? owned : !owned));
      if (!matchesShelf) return false;
    }

    if (state.ownedFormats.length > 0) {
      const ownedFormats = book.ownedFormats ?? [];
      if (!state.ownedFormats.some((format) => ownedFormats.includes(format))) return false;
    }

    return true;
  });
}

const STATUS_ORDER: Record<ReadingStatus, number> = {
  reading: 0,
  "want-to-read": 1,
  read: 2,
};

export function sortLibraryBooks(books: LibraryBookCard[], sortBy: BookSortBy): LibraryBookCard[] {
  const sorted = [...books];
  switch (sortBy) {
    case "author":
      sorted.sort((a, b) => {
        const author = bookAuthor(a).localeCompare(bookAuthor(b), "sv");
        return author !== 0 ? author : a.title.localeCompare(b.title, "sv");
      });
      break;
    case "year":
      sorted.sort((a, b) => {
        const yearA = bookYear(a);
        const yearB = bookYear(b);
        if (yearA === null && yearB === null) return a.title.localeCompare(b.title, "sv");
        if (yearA === null) return 1;
        if (yearB === null) return -1;
        return yearB - yearA || a.title.localeCompare(b.title, "sv");
      });
      break;
    case "status":
      sorted.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.title.localeCompare(b.title, "sv"));
      break;
    case "title":
    default:
      sorted.sort((a, b) => a.title.localeCompare(b.title, "sv"));
      break;
  }
  return sorted;
}

export function authorKey(author: string) {
  return author.trim().replace(/\s+/g, " ").toLocaleLowerCase("sv");
}

export function authorBooksHref(author: string) {
  return `/books?${new URLSearchParams({ author: author.trim() })}`;
}

export function bookHasAuthor(book: LibraryBookCard, author: string) {
  const key = authorKey(author);
  if (!key) return false;
  if (authorKey(bookAuthor(book)) === key) return true;
  return (book.seriesAuthors ?? []).some((name) => authorKey(name) === key);
}

export function libraryTagOptions(books: LibraryBookCard[]): { value: string; label: string }[] {
  const tags = new Map<string, string>();
  for (const book of books) {
    for (const tag of book.tags) {
      const key = tagKey(tag);
      if (key && !tags.has(key)) tags.set(key, tag.trim());
    }
  }
  return [...tags.values()]
    .sort((a, b) => a.localeCompare(b, "sv"))
    .map((tag) => ({ value: tag, label: tag }));
}
