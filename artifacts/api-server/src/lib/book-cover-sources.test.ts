import test from "node:test";
import assert from "node:assert/strict";
import type { LibraryBook } from "./books-import";
import { publisherCoverUrls } from "./book-cover-sources";
const book: LibraryBook = { id: "test", title: "Example", author: "Author", status: "read", tags: [],
  isbns: ["9789100805432", "9100805432"], goodreads: [{ Publisher: "Albert Bonniers förlag" }], storytel: [] };
test("Bonnier editions use public publisher covers and collapse ISBN-10/13 pairs", () => {
  assert.deepEqual(publisherCoverUrls(book), ["https://prodbfgeneral.blob.core.windows.net/asset-storage-public/bokbilder/g/9789100805432.jpg"]);
});
test("verified Libris publisher metadata can identify an imprint", () => {
  assert.equal(publisherCoverUrls({ ...book, goodreads: [] }, ["Bokförlaget Forum"]).length, 1);
});
test("unknown publishers and invalid ISBNs do not generate image guesses", () => {
  assert.deepEqual(publisherCoverUrls({ ...book, goodreads: [] }), []);
  assert.deepEqual(publisherCoverUrls({ ...book, isbns: ["9789100805433"] }), []);
});
