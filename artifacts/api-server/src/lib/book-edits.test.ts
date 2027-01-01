import test from "node:test";
import assert from "node:assert/strict";
import { applyBookEdits, BookEditError, savedSeries, seriesAuthors } from "./book-edits";
import type { LibraryBook } from "./books-import";

function book(id: string, title: string): LibraryBook {
  return { id, title, author: "Author", status: "want-to-read", isbns: [], tags: ["Mystery"], goodreads: [], storytel: [] };
}

test("a book title can be renamed and empty titles are rejected", () => {
  const [updated] = applyBookEdits([book("a", "One")], "a", { title: "  New   Title  " });
  assert.equal(updated.title, "New Title");
  assert.throws(() => applyBookEdits([book("a", "One")], "a", { title: "" }), BookEditError);
  assert.throws(() => applyBookEdits([book("a", "One")], "a", { title: "   " }), /Enter a title/);
  assert.throws(() => applyBookEdits([book("a", "One")], "a", { title: "x".repeat(301) }), /300 characters/);
});

test("book details can fill empty description, year, and bibliographic fields", () => {
  const [updated] = applyBookEdits([book("a", "One")], "a", {
    author: "  New   Author  ",
    isbns: ["9780451526342", "0451526341"],
    details: {
      description: "A saved description.",
      year: 1945,
      subtitle: "A Fairy Story",
      editionTitle: "Animal Farm",
      authors: ["George Orwell"],
      publishers: ["Secker and Warburg"],
      publishDate: "1945",
      pages: 112,
      subjects: ["Fiction"],
      sources: ["Goodreads"],
      url: "https://openlibrary.org/works/OL1168007W",
      librisUrl: "https://libris.kb.se/bib/20007988",
    },
  });
  assert.equal(updated.author, "New Author");
  assert.deepEqual(updated.isbns, ["9780451526342", "0451526341"]);
  assert.equal(updated.details?.description, "A saved description.");
  assert.equal(updated.details?.year, 1945);
  assert.equal(updated.details?.pages, 112);
  assert.deepEqual(updated.details?.publishers, ["Secker and Warburg"]);
  const [cleared] = applyBookEdits([updated], "a", { details: { description: "", year: null, pages: null } });
  assert.equal(cleared.details?.description, "");
  assert.equal(cleared.details?.year, null);
  assert.equal(cleared.details?.subtitle, "A Fairy Story");
  assert.throws(() => applyBookEdits([book("a", "One")], "a", { isbns: ["not-an-isbn"] }), /valid ISBN/);
  assert.throws(() => applyBookEdits([book("a", "One")], "a", { details: { year: 3000 } }), /first published year/);
});

test("several owned formats can be saved and mark the book as owned", () => {
  const [updated] = applyBookEdits([book("a", "One")], "a", { ownedFormats: ["pocket", "hardcover", "pocket"] });
  assert.equal(updated.owned, true);
  assert.deepEqual(updated.ownedFormats, ["hardcover", "pocket"]);
  const [cleared] = applyBookEdits([updated], "a", { owned: false });
  assert.equal(cleared.owned, false);
  assert.deepEqual(cleared.ownedFormats, []);
});

test("status, ownership and formats stay independent", () => {
  const [updated] = applyBookEdits([book("a", "One")], "a", { status: "read", owned: true, formats: ["audio", "physical", "audio"] });
  assert.equal(updated.status, "read");
  assert.equal(updated.owned, true);
  assert.deepEqual(updated.formats, ["physical", "audio"]);
});

test("tags can be added, renamed and removed as one saved list", () => {
  const [updated] = applyBookEdits([book("a", "One")], "a", { tags: [" Mystery ", "Classic", "Mystery"] });
  assert.deepEqual(updated.tags, ["Mystery", "Classic"]);
  const [sameSpelling] = applyBookEdits([book("a", "One")], "a", { tags: ["Mystery", "mystery"] });
  assert.deepEqual(sameSpelling.tags, ["Mystery"]);
  assert.throws(() => applyBookEdits([book("a", "One")], "a", { tags: [""] }), BookEditError);
});

function libraryAfter(books: LibraryBook[], changed: LibraryBook[]) {
  return books.map((item) => changed.find((updated) => updated.id === item.id) ?? item);
}

test("series links are saved on every selected book and removed from the others", () => {
  const books = [book("a", "One"), book("b", "Two"), book("c", "Three")];
  const first = applyBookEdits(books, "a", {
    series: { name: "Hercule Poirot", memberIds: ["a", "b"] },
  });
  assert.equal(first.length, 2);
  const series = savedSeries(first[0])[0];
  assert.equal(series?.name, "Hercule Poirot");
  assert.equal(series?.id, savedSeries(first[1])[0]?.id);
  const second = applyBookEdits(libraryAfter(books, first), "a", { series: { id: series?.id, name: "Hercule Poirot", memberIds: ["a"] } });
  const removed = second.find((item) => item.id === "b");
  assert.equal(removed?.series, undefined);
  assert.equal(savedSeries(second.find((item) => item.id === "a")!)[0]?.id, series?.id);
});

test("one author can have several series and a book keeps the ones that remain", () => {
  const books = [book("a", "One"), book("b", "Two"), book("c", "Three")];
  const first = applyBookEdits(books, "a", { series: { name: "Zebra", memberIds: ["a", "b"] } });
  const second = applyBookEdits(libraryAfter(books, first), "a", { series: { name: "Alpha", memberIds: ["a", "c"] } });
  const bookA = second.find((item) => item.id === "a")!;
  assert.deepEqual(savedSeries(bookA).map((item) => item.name), ["Alpha", "Zebra"]);
  assert.equal(savedSeries(second.find((item) => item.id === "c")!)[0]?.name, "Alpha");
  const alpha = savedSeries(bookA).find((item) => item.name === "Alpha")!;
  const third = applyBookEdits(libraryAfter(libraryAfter(books, first), second), "a", { series: { id: alpha.id } });
  assert.deepEqual(savedSeries(third.find((item) => item.id === "a")!).map((item) => item.name), ["Zebra"]);
  assert.equal(third.find((item) => item.id === "c"), undefined);
});

test("a series name is unique across the library", () => {
  const other = { ...book("c", "Three"), author: "Someone Else" };
  const first = applyBookEdits([book("a", "One"), other], "a", { series: { name: "Poirot", memberIds: ["a"] } });
  const series = savedSeries(first.find((item) => item.id === "a")!)[0]!;
  assert.throws(
    () => applyBookEdits(libraryAfter([book("a", "One"), other], first), "c", { series: { name: "Poirot", memberIds: ["c"] } }),
    /already exists/,
  );
  const joined = applyBookEdits(libraryAfter([book("a", "One"), other], first), "c", { series: { id: series.id, name: "Poirot", memberIds: ["a", "c"] } });
  assert.equal(savedSeries(joined.find((item) => item.id === "c")!)[0]?.id, series.id);
});

test("a series save uses the author that is saved with it", () => {
  const books = [
    book("a", "One"),
    { ...book("b", "Two"), series: [{ id: "series-old", name: "Poirot" }] },
    { ...book("c", "Three"), author: "Other Author", series: [{ id: "series-new", name: "Poirot" }] },
    { ...book("d", "Four"), author: "Other Author" },
  ];
  assert.throws(
    () => applyBookEdits(books, "a", { author: "Other Author", series: { name: "Poirot", memberIds: ["a"] } }),
    /already exists/,
  );
  const renamed = applyBookEdits(books, "b", { author: "Other Author", series: { id: "series-old", name: "Marple", memberIds: ["b"] } });
  assert.equal(renamed.find((item) => item.id === "b")?.author, "Other Author");
  assert.equal(savedSeries(renamed.find((item) => item.id === "b")!)[0]?.name, "Marple");
  const joined = applyBookEdits(books, "a", { author: "Other Author", series: { name: "Marple", memberIds: ["a", "d"] } });
  assert.equal(savedSeries(joined.find((item) => item.id === "a")!)[0]?.name, "Marple");
  const mixed = applyBookEdits(books, "a", { author: "Other Author", series: { name: "Marple", memberIds: ["a", "b"] } });
  assert.equal(savedSeries(mixed.find((item) => item.id === "b")!)[0]?.name, "Marple");
});

test("an older single series is kept when another series is added", () => {
  const legacy = { ...book("a", "One"), series: { id: "series-old", name: "Old" } };
  const updated = applyBookEdits([legacy, book("b", "Two")], "a", { series: { name: "New", memberIds: ["a"] } });
  assert.deepEqual(savedSeries(updated[0]).map((item) => item.name), ["New", "Old"]);
});

test("a series stores the book's number and keeps the other books' numbers", () => {
  const books = [book("a", "One"), book("b", "Two")];
  const first = applyBookEdits(books, "a", { series: { name: "Hercule Poirot", memberIds: ["a", "b"], order: 1 } });
  const series = savedSeries(first.find((item) => item.id === "a")!)[0]!;
  assert.equal(series.order, 1);
  const numbered = applyBookEdits(libraryAfter(books, first), "b", { series: { id: series.id, name: "Hercule Poirot", memberIds: ["a", "b"], order: "2" } });
  assert.equal(savedSeries(numbered.find((item) => item.id === "a")!)[0]?.order, 1);
  assert.equal(savedSeries(numbered.find((item) => item.id === "b")!)[0]?.order, 2);
  const renamed = applyBookEdits(libraryAfter(libraryAfter(books, first), numbered), "a", { series: { id: series.id, name: "Poirot", memberIds: ["a", "b"] } });
  assert.equal(savedSeries(renamed.find((item) => item.id === "a")!)[0]?.name, "Poirot");
  assert.equal(savedSeries(renamed.find((item) => item.id === "a")!)[0]?.order, 1);
  assert.equal(savedSeries(renamed.find((item) => item.id === "b")!)[0]?.order, 2);
  const cleared = applyBookEdits(libraryAfter(libraryAfter(libraryAfter(books, first), numbered), renamed), "a", { series: { id: series.id, name: "Poirot", memberIds: ["a", "b"], order: "" } });
  assert.equal(savedSeries(cleared.find((item) => item.id === "a")!)[0]?.order, undefined);
  assert.equal(savedSeries(cleared.find((item) => item.id === "b")!)[0]?.order, 2);
  assert.throws(() => applyBookEdits(books, "a", { series: { name: "Poirot", memberIds: ["a"], order: "first" } }), /series number/);
  const comma = applyBookEdits(books, "a", { series: { name: "Poirot", memberIds: ["a"], order: "1,5" } });
  assert.equal(savedSeries(comma[0])[0]?.order, 1.5);
  const dotted = applyBookEdits(books, "a", { series: { name: "Poirot", memberIds: ["a"], order: "1.5" } });
  assert.equal(savedSeries(dotted[0])[0]?.order, 1.5);
});

test("one save can write book fields and several series changes together", () => {
  const books = [book("a", "One"), book("b", "Two")];
  const saved = applyBookEdits(books, "a", {
    title: "New Title",
    author: "Author",
    series: [
      { name: "Alpha", memberIds: ["a", "b"], order: "1,5" },
      { name: "Beta", memberIds: ["a"], order: "2" },
    ],
  });
  const bookA = saved.find((item) => item.id === "a")!;
  assert.equal(bookA.title, "New Title");
  assert.deepEqual(savedSeries(bookA).map((item) => item.name), ["Alpha", "Beta"]);
  assert.equal(savedSeries(bookA).find((item) => item.name === "Alpha")?.order, 1.5);
  assert.throws(
    () => applyBookEdits(books, "a", { title: "New Title", author: "Author", isbns: ["nope"], series: [{ name: "Alpha", memberIds: ["a"] }] }),
    /ISBN/,
  );
});

test("a series can include a catalog book whose stored author is a joined multi-author name", () => {
  const catalog: LibraryBook = {
    ...book("b", "Two"),
    author: "Author, Coauthor",
    openLibraryWork: { workId: "OL1W", title: "Two", authors: ["Author", "Coauthor"], year: null, coverUrl: null },
  };
  const saved = applyBookEdits([book("a", "One"), catalog], "a", { series: { name: "Shared", memberIds: ["a", "b"] } });
  assert.equal(savedSeries(saved.find((item) => item.id === "b")!)[0]?.name, "Shared");
  const surnameFirst = { ...book("c", "Three"), author: "Lindgren, Torgny" };
  const surnames = applyBookEdits([{ ...book("a", "One"), author: "Lindgren, Astrid" }, surnameFirst], "a", { series: { name: "Saga", memberIds: ["a", "c"] } });
  assert.equal(savedSeries(surnames.find((item) => item.id === "c")!)[0]?.name, "Saga");
});

test("series authors are the stored author, saved authors, and catalog authors that the same-author check uses", () => {
  const catalog: LibraryBook = {
    ...book("b", "Two"),
    author: "Author, Coauthor",
    details: { authors: ["Editor"] },
    openLibraryWork: { workId: "OL1W", title: "Two", authors: ["Author", "Coauthor"], year: null, coverUrl: null },
  };
  assert.deepEqual(seriesAuthors(catalog), ["Author, Coauthor", "Editor", "Author", "Coauthor"]);
  assert.deepEqual(seriesAuthors({ ...book("c", "Three"), author: "" }), []);
  const plain = { ...book("d", "Four"), author: "Someone Else" };
  assert.ok(!seriesAuthors(plain).includes("Author"));
  const mixedAuthors = applyBookEdits([book("a", "One"), plain], "a", { series: { name: "Saga", memberIds: ["a", "d"] } });
  assert.equal(savedSeries(mixedAuthors.find((item) => item.id === "d")!)[0]?.name, "Saga");
});

test("an already linked series member stays when the author no longer matches", () => {
  const books = [
    { ...book("a", "One"), series: [{ id: "series-keep", name: "Poirot" }] },
    { ...book("b", "Two"), author: "Someone Else", series: [{ id: "series-keep", name: "Poirot" }] },
  ];
  const saved = applyBookEdits(books, "a", { series: { id: "series-keep", name: "Poirot", memberIds: ["a", "b"] } });
  assert.equal(savedSeries(saved.find((item) => item.id === "b")!)[0]?.id, "series-keep");
});

test("an author-only correction keeps an unchanged series", () => {
  const books = [
    { ...book("a", "One"), series: [{ id: "series-keep", name: "Poirot" }] },
    { ...book("c", "Three"), author: "Other Author", series: [{ id: "series-other", name: "Poirot" }] },
  ];
  const [updated] = applyBookEdits(books, "a", { author: "Other Author" });
  assert.equal(updated.author, "Other Author");
  assert.equal(savedSeries(updated)[0]?.name, "Poirot");
  assert.equal(savedSeries(updated)[0]?.id, "series-keep");
});
