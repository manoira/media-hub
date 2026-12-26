import test from "node:test";
import assert from "node:assert/strict";
import { deduplicateVerifiedBooks } from "./book-deduplication";
import { importBooks, type LibraryBook } from "./books-import";

function book(id: string, status: LibraryBook["status"]): LibraryBook {
  return {
    id, title: "Moratorium", author: "Monica Rehn", status,
    isbns: [id], tags: [id], storytel: [],
    goodreads: [{ "Book Id": id, Title: "Moratorium", Author: "Monica Rehn" }],
  };
}

test("matching Goodreads titles and authors merge all source data and prefer Read", () => {
  const input = [book("b", "read"), book("a", "want-to-read")];
  input[0].storytel = [{ Titel: "Moratorium", "Bokens ISBN": "9789178934362" }];
  const original = JSON.stringify(input);
  const result = deduplicateVerifiedBooks(input);
  assert.equal(result.books.length, 1);
  assert.equal(result.books[0].id, "a");
  assert.equal(result.books[0].status, "read");
  assert.deepEqual(result.books[0].isbns, ["a", "b"]);
  assert.deepEqual(result.books[0].tags, ["a", "b"]);
  assert.equal(result.books[0].goodreads.length, 2);
  assert.equal(result.books[0].storytel.length, 1);
  assert.deepEqual(result.merges, [{ keepId: "a", removedIds: ["b"] }]);
  assert.equal(JSON.stringify(input), original);
  assert.equal(deduplicateVerifiedBooks(result.books).merges.length, 0);
});

test("different authors, unknown authors, and variant titles remain separate", () => {
  const input = [book("a", "read"), book("b", "read"), book("c", "reading"), book("d", "read")];
  input[1].author = "Another author";
  input[1].goodreads[0].Author = "Another author";
  input[2].author = "";
  input[2].goodreads = [];
  input[3].title += " (Series, #1)";
  assert.equal(deduplicateVerifiedBooks(input).books.length, 4);
});

test("reimporting alternate editions keeps one book and its combined tags", () => {
  const csv = 'Book Id,Title,Author,Exclusive Shelf,Bookshelves,ISBN13\n1,Moratorium,Monica Rehn,read,2025,9789177817352\n2,Moratorium,Monica Rehn,vill-läsa-debuter,vill-läsa-debuter,9789177817369';
  const first = importBooks([], csv);
  assert.equal(first.books.length, 1);
  assert.equal(first.books[0].status, "read");
  assert.equal(first.books[0].tags.length, 2);
  assert.equal(first.books[0].goodreads.length, 2);
  const second = importBooks(first.books, csv);
  assert.equal(second.summary.total, 1);
  assert.equal(second.summary.added, 0);
  assert.equal(second.summary.updated, 0);
});
