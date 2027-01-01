import test from "node:test";
import assert from "node:assert/strict";
import { catalogBookToLibrary, catalogMetadata, findCatalogDuplicate, mergeCatalogResults, parseCatalogBooks, parseLibrisBooks } from "./book-search-data";
import { importBooks } from "./books-import";

const candidate = { workId: "OL123W", title: "Example Book", authors: ["Example Author"], year: 2020, coverUrl: "https://covers.openlibrary.org/b/id/123-M.jpg", source: "open-library" as const, url: "https://openlibrary.org/works/OL123W" };
test("search parses work IDs, authors, year, safe cover URLs and total", () => {
  const result = parseCatalogBooks({ numFound: 45, docs: [{ key: "/works/OL123W", title: candidate.title,
    author_name: candidate.authors, first_publish_year: 2020, cover_i: 123 }] });
  assert.equal(result.total, 45);
  assert.deepEqual(result.books, [candidate]);
});
test("untrusted IDs, malformed responses and cover IDs are rejected", () => {
  assert.throws(() => parseCatalogBooks({ error: "unavailable" }));
  assert.equal(parseCatalogBooks({ docs: [{ key: "https://example.com", title: "Bad" }] }).books.length, 0);
  assert.equal(parseCatalogBooks({ docs: [{ key: "OL123W", title: "Book", cover_i: "123" }] }).books[0].coverUrl, null);
});
test("books without authors or covers remain addable", () => {
  const result = parseCatalogBooks({ num_found: 1, docs: [{ key: "OL123W", title: "Book" }] });
  assert.deepEqual(result.books[0].authors, []);
  assert.equal(result.books[0].coverUrl, null);
});
test("work-level additions retain chosen status and never invent edition ISBNs", () => {
  for (const status of ["want-to-read", "reading", "read"] as const) {
    const book = catalogBookToLibrary(candidate, status);
    assert.equal(book.status, status);
    assert.deepEqual(book.isbns, []);
    assert.equal(catalogMetadata(book)?.coverUrl, candidate.coverUrl);
    assert.equal(catalogMetadata(book)?.url, "https://openlibrary.org/works/OL123W");
  }
});
test("duplicate checks recognize work IDs and imported title-author matches", () => {
  const saved = catalogBookToLibrary(candidate, "read");
  assert.equal(findCatalogDuplicate([saved], { ...candidate, title: "Alternate title" })?.id, saved.id);
  const imported = { ...saved, id: "gr-123", openLibraryWork: undefined };
  assert.equal(findCatalogDuplicate([imported], { ...candidate, title: "EXAMPLE BOOK" })?.id, imported.id);
  assert.equal(saved.status, "read");
});
test("different and unknown authors do not produce false duplicate matches", () => {
  const imported = { ...catalogBookToLibrary(candidate, "reading"), openLibraryWork: undefined };
  assert.equal(findCatalogDuplicate([imported], { ...candidate, authors: ["Another Author"] }), undefined);
  assert.equal(findCatalogDuplicate([{ ...imported, author: "" }], candidate), undefined);
});
test("subsequent CSV import preserves manually added books and their catalog data", () => {
  const saved = catalogBookToLibrary(candidate, "read");
  const result = importBooks([saved], "Book Id,Title,Author,Exclusive Shelf,Bookshelves,ISBN13\n1,Other Book,Other Author,to-read,,9780060850524");
  assert.deepEqual(result.books.find((book) => book.id === saved.id), saved);
});
test("Goodreads enrichment of a matching manual title preserves its Open Library cover", () => {
  const saved = catalogBookToLibrary(candidate, "want-to-read");
  const result = importBooks([saved], "Book Id,Title,Author,Exclusive Shelf,Bookshelves,ISBN13\n1,Example Book,Example Author,read,,9780060850524");
  assert.equal(result.books.length, 1);
  assert.equal(result.books[0].status, "read");
  assert.deepEqual(result.books[0].openLibraryWork, candidate);
});
test("Libris records become catalog books and stay ahead of Open Library duplicates", () => {
  const parsed = parseLibrisBooks({ xsearch: { records: 2, list: [
    { identifier: "http://libris.kb.se/bib/22160879", title: "Brave new world", creator: "Huxley, Aldous, 1894-1963", isbn: ["9780060850524", "0060850523"], type: "book", date: "2006" },
    { identifier: "http://libris.kb.se/bib/sound1", title: "A reading", creator: "Someone", type: "sound", date: "2001" },
  ] } });
  assert.equal(parsed.total, 2);
  assert.equal(parsed.books.length, 1);
  assert.equal(parsed.books[0].workId, "libris-22160879");
  assert.deepEqual(parsed.books[0].authors, ["Aldous Huxley"]);
  assert.equal(parsed.books[0].isbn, "9780060850524");
  assert.equal(parsed.books[0].coverUrl, null);
  assert.equal(parsed.books[0].url, "https://libris.kb.se/bib/22160879");
  const open = { workId: "OL9W", title: "Brave new world", authors: ["Aldous Huxley"], year: 1932, coverUrl: null, source: "open-library" as const };
  const merged = mergeCatalogResults(parsed, { books: [open, { ...open, workId: "OL8W", title: "Only there", authors: ["Other"] }], total: 40 });
  assert.deepEqual(merged.books.map((book) => book.workId), ["libris-22160879", "OL8W"]);
  assert.equal(merged.total, 40);
  const saved = catalogBookToLibrary(parsed.books[0], "want-to-read");
  assert.deepEqual(saved.isbns, ["9780060850524"]);
  assert.equal(catalogMetadata(saved)?.url, "https://libris.kb.se/bib/22160879");
  assert.equal(findCatalogDuplicate([{ ...saved, openLibraryWork: undefined, isbns: ["978-0-06-085052-4"] }], parsed.books[0])?.id, saved.id);
});

test("a later Goodreads import does not merge a manual book with a different author", () => {
  const saved = catalogBookToLibrary(candidate, "read");
  const result = importBooks([saved], "Book Id,Title,Author,Exclusive Shelf,Bookshelves,ISBN13\n1,Example Book,Another Author,read,,9780060850524");
  assert.equal(result.books.length, 2);
  assert.deepEqual(result.books.find((book) => book.id === saved.id), saved);
});
