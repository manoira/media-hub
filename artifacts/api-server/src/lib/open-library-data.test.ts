import test from "node:test";
import assert from "node:assert/strict";
import { canonicalIsbn, chooseOpenLibraryMetadata, parseOpenLibraryBatch } from "./open-library-data";
import type { LibraryBook } from "./books-import";

const isbn = "9780060850524";
const edition = { key: "/books/OL40234251M", title: "Brave New World", authors: [{ name: "Aldous Huxley" }],
  identifiers: { isbn_10: ["0060850523"] }, cover: { medium: "http://covers.openlibrary.org/b/id/12992919-M.jpg" },
  number_of_pages: 288, publishers: [{ name: "Harper" }], publish_date: "2006" };
const book = { id: "test", title: "Brave New World", author: "Aldous Huxley", isbns: [isbn],
  status: "read", tags: [], goodreads: [], storytel: [] } as LibraryBook;
const payload = (row: unknown) => ({ [`ISBN:${isbn}`]: row });

test("ISBN checksums and equivalent ISBN-10/13 normalize to one key", () => {
  assert.equal(canonicalIsbn("0-06-085052-3"), isbn);
  assert.equal(canonicalIsbn(isbn), isbn);
  assert.equal(canonicalIsbn("9780060850525"), null);
  assert.equal(canonicalIsbn("0060850524"), null);
  assert.equal(canonicalIsbn("not-an-isbn"), null);
});
test("batch metadata validates the edition and upgrades cover URLs to HTTPS", () => {
  const metadata = parseOpenLibraryBatch(payload(edition), [isbn]).get(isbn)!;
  assert.equal(metadata.coverUrl, "https://covers.openlibrary.org/b/id/12992919-M.jpg");
  assert.equal(metadata.url, "https://openlibrary.org/books/OL40234251M");
  assert.equal(metadata.pages, 288);
  assert.deepEqual(metadata.authors, ["Aldous Huxley"]);
});
test("mismatched ISBNs and invalid editions do not enrich a book", () => {
  assert.equal(parseOpenLibraryBatch(payload({ ...edition, identifiers: { isbn_13: ["9780062060624"] } }), [isbn]).size, 0);
  assert.equal(parseOpenLibraryBatch(payload({ ...edition, key: "https://example.com" }), [isbn]).size, 0);
});
test("untrusted cover URLs are ignored", () => {
  assert.equal(parseOpenLibraryBatch(payload({ ...edition, cover: { medium: "https://example.com/cover.jpg" } }), [isbn]).get(isbn)?.coverUrl, null);
});
test("provider error payloads are failures rather than negative cache results", () => {
  assert.throws(() => parseOpenLibraryBatch({ error: "rate limited" }, [isbn]));
  assert.throws(() => parseOpenLibraryBatch([], [isbn]));
  assert.equal(parseOpenLibraryBatch({}, [isbn]).size, 0);
});
test("conflicting authors reject a source ISBN association", () => {
  const cache = parseOpenLibraryBatch(payload(edition), [isbn]);
  assert.equal(chooseOpenLibraryMetadata({ ...book, author: "Another Author" }, cache), null);
  assert.equal(chooseOpenLibraryMetadata(book, cache)?.isbn, isbn);
});
test("books without imported authors also require a matching title", () => {
  const cache = parseOpenLibraryBatch(payload(edition), [isbn]);
  assert.equal(chooseOpenLibraryMetadata({ ...book, author: "" }, cache)?.isbn, isbn);
  assert.equal(chooseOpenLibraryMetadata({ ...book, author: "", title: "Different book" }, cache), null);
});
test("enrichment leaves imported status, tags and source records unchanged", () => {
  const before = JSON.stringify(book);
  chooseOpenLibraryMetadata(book, parseOpenLibraryBatch(payload(edition), [isbn]));
  assert.equal(JSON.stringify(book), before);
});
