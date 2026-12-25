import test from "node:test";
import assert from "node:assert/strict";
import { confidentCatalogMatch, isClientCoverUrl, isOpenLibraryCoverUrl, isSwedishIsbn, librisBibId, signedLibrisCoverUrl } from "./book-cover-match";
import type { CatalogBook } from "./book-search-data";
import type { LibraryBook } from "./books-import";

const book = { id: "gr-1", title: "Brinn mig en sol", author: "Christoffer Carlsson", isbns: [],
  status: "read", tags: [], goodreads: [], storytel: [] } as LibraryBook;

function candidate(workId: string, title: string, authors: string[]): CatalogBook {
  return { workId, title, authors, year: 2021, coverUrl: null, source: "libris" };
}

test("Swedish ISBN prefixes are recognized after canonicalization", () => {
  assert.equal(isSwedishIsbn("9789100183028"), true);
  assert.equal(isSwedishIsbn("9100183024"), true);
  assert.equal(isSwedishIsbn("9780307588371"), false);
});

test("Open Library cover URLs must be real cover-id links", () => {
  assert.equal(isOpenLibraryCoverUrl("https://covers.openlibrary.org/b/id/11568078-M.jpg"), true);
  assert.equal(isOpenLibraryCoverUrl("https://covers.openlibrary.org/b/isbn/9780307588371-M.jpg"), false);
});

test("confident title and author matches are accepted and ambiguous sets are rejected", () => {
  const matched = confidentCatalogMatch(book, [candidate("libris-1", "Brinn mig en sol : en roman om ett brott", ["Christoffer Carlsson"])]);
  assert.equal(matched && matched !== "ambiguous" ? matched.workId : matched, "libris-1");
  assert.equal(confidentCatalogMatch(book, [
    candidate("libris-1", "Brinn mig en sol", ["Christoffer Carlsson"]),
    candidate("libris-2", "Brinn mig en sol", ["Christoffer Carlsson"]),
  ]), "ambiguous");
  assert.equal(confidentCatalogMatch(book, [candidate("libris-3", "Another book", ["Christoffer Carlsson"])]), null);
});

test("signed Libris cover URLs can be read from bib HTML without keeping them", () => {
  const html = '<img src="https://libris.kb.se/dataset/images/abc123.256.jpg?key=temp&amp;expires=1">';
  assert.equal(signedLibrisCoverUrl(html), "https://libris.kb.se/dataset/images/abc123.256.jpg?key=temp&expires=1");
  assert.equal(librisBibId("https://libris.kb.se/bib/22160879"), "22160879");
  assert.equal(librisBibId("https://libris.kb.se/abc123"), "abc123");
});

test("client cover lists keep working URLs and drop invented or unsigned sources", () => {
  assert.equal(isClientCoverUrl("https://covers.openlibrary.org/b/id/11568078-M.jpg"), true);
  assert.equal(isClientCoverUrl("/api/books/gr-1/cover"), true);
  assert.equal(isClientCoverUrl("https://covers.openlibrary.org/b/isbn/9780307588371-M.jpg"), false);
  assert.equal(isClientCoverUrl("https://libris.kb.se/dataset/images/abc.full.jpg"), false);
});
