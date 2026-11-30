import type { LibraryBook } from "./books-import";
import { canonicalIsbn } from "./open-library-data";

// Bonnier's public publisher pages expose these ISBN-specific cover URLs.
// Restrict fallback requests to identified Bonnier imprints; never guess a title match.
export function publisherCoverUrls(book: LibraryBook, metadataPublishers: string[] = []): string[] {
  const publishers = [...metadataPublishers, ...book.goodreads.map((row) => row.Publisher ?? "")];
  if (!publishers.some((name) => /bonnier|wahlstr[öo]m\s*(?:&|och)\s*widstrand|bokförlaget\s+forum/i.test(name))) return [];
  const isbns = [...new Set(book.isbns.map(canonicalIsbn).filter((isbn): isbn is string => Boolean(isbn)))];
  return isbns.slice(0, 4).map((isbn) => `https://prodbfgeneral.blob.core.windows.net/asset-storage-public/bokbilder/g/${isbn}.jpg`);
}
