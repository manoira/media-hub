import { canonicalIsbn } from "./open-library-data";
import type { CatalogBook } from "./book-search-data";
import type { LibraryBook } from "./books-import";

export function normalizedBookText(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("sv-SE").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function bookTitleKey(value: string): string {
  return normalizedBookText(value.replace(/\s*\([^)]*(?:#\d|edition|utgåva)[^)]*\)\s*$/i, "").replace(/\s*:\s*.*$/, ""));
}

export function isSwedishIsbn(value: string): boolean {
  const canonical = canonicalIsbn(value);
  const digits = (canonical ?? value).replace(/[\s-]/g, "");
  return digits.startsWith("97891") || digits.startsWith("97991") || /^91\d{8}[\dX]$/i.test(digits);
}

export function libraryIsbns(book: LibraryBook): string[] {
  return [...new Set(book.isbns.map(canonicalIsbn).filter((isbn): isbn is string => Boolean(isbn)))];
}

export function authorsMatch(bookAuthor: string, candidateAuthors: string[]): boolean {
  const wanted = normalizedBookText(bookAuthor);
  if (!wanted) return candidateAuthors.length === 0;
  return candidateAuthors.some((author) => normalizedBookText(author) === wanted);
}

export function titlesMatch(bookTitle: string, candidateTitle: string): boolean {
  const left = bookTitleKey(bookTitle);
  const right = bookTitleKey(candidateTitle);
  return Boolean(left) && left === right;
}

export function confidentCatalogMatch(book: LibraryBook, candidates: CatalogBook[]): CatalogBook | "ambiguous" | null {
  const matches = candidates.filter((candidate) => titlesMatch(book.title, candidate.title) && authorsMatch(book.author, candidate.authors));
  if (matches.length === 0) return null;
  const unique = [...new Map(matches.map((candidate) => [candidate.workId, candidate])).values()];
  if (unique.length !== 1) return "ambiguous";
  return unique[0];
}

export function librisImageId(value: string): string | null {
  return value.match(/\/dataset\/images\/([a-z0-9]+)\.(?:128|256|full)\.jpg/i)?.[1] ?? null;
}

export function signedLibrisCoverUrl(html: string): string | null {
  const match = html.match(/https:\/\/libris\.kb\.se\/dataset\/images\/[a-z0-9]+\.256\.jpg\?[^"'\\\s>]+/i);
  return match ? match[0].replace(/&amp;/g, "&") : null;
}

export function librisBibId(value: string | null | undefined): string | null {
  return value?.match(/libris\.kb\.se\/(?:bib\/)?([A-Za-z0-9]+)/)?.[1] ?? null;
}

export function isOpenLibraryCoverUrl(value: string | null | undefined): boolean {
  return Boolean(value && /^https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-[SML]\.jpg$/.test(value));
}

export function isInventedOpenLibraryIsbnCoverUrl(value: string | null | undefined): boolean {
  return Boolean(value && /^https?:\/\/covers\.openlibrary\.org\/b\/isbn\//i.test(value));
}

export function isUnsignedLibrisCoverUrl(value: string | null | undefined): boolean {
  return Boolean(value && /^https:\/\/libris\.kb\.se\/dataset\/images\//i.test(value));
}

export function isClientCoverUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  if (isInventedOpenLibraryIsbnCoverUrl(value) || isUnsignedLibrisCoverUrl(value)) return false;
  return true;
}
