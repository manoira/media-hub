import test from "node:test";
import assert from "node:assert/strict";
import type { LibraryBook } from "./books-import";
import { chooseLibrisHit, librisSignature, parseLibrisHits, parseLibrisRecord, supplementMetadata } from "./libris-data";

const book: LibraryBook = { id: "test", title: "Example Book", author: "Stephen  King", isbns: ["9789100805432"],
  status: "read", tags: ["personal"], goodreads: [], storytel: [], owned: true };
const hits = parseLibrisHits({ xsearch: { records: 1, list: [{ identifier: "http://libris.kb.se/bib/abc123",
  title: "Example Book : stories", creator: "King, Stephen, 1947-", isbn: "9789100805432", publisher: ["Publisher", ""], date: ["2024"], type: "book" }] } });
const fixture = { "@graph": [
  { "@id": "https://libris.kb.se/abc123", mainEntity: { "@id": "https://libris.kb.se/abc123#it" } },
  { "@id": "https://libris.kb.se/abc123#it", instanceOf: { "@id": "work#it" }, hasTitle: [{ mainTitle: "Example Book" }],
    identifiedBy: [{ "@type": "ISBN", value: "9789100805432" }], extent: [{ label: ["634 sidor"] }],
    image: [{ "@id": "https://libris.kb.se/dataset/images/abc.full.jpg" }], summary: [{ label: "A description." }],
    publication: [{ date: ["[2024]"], agent: { label: ["Publisher"] } }] },
  { "@id": "work?lens=card", "@graph": [
    { "@id": "work#it", contribution: [{ "@type": "PrimaryContribution", agent: { "@id": "author#it" } }], subject: [{ "@id": "subject#it" }] },
    { "@id": "author#it", givenName: "Stephen", familyName: "King" }, { "@id": "subject#it", prefLabel: "Stories" },
  ] },
] };
test("Libris search parses array dates and normalizes exact ISBNs", () => {
  assert.equal(hits.length, 1);
  assert.deepEqual(hits[0].dates, ["2024"]);
  assert.equal(chooseLibrisHit(book, hits)?.match, "isbn");
});
test("ISBN associations with conflicting title and author are rejected", () => {
  assert.equal(chooseLibrisHit({ ...book, title: "Another book", author: "Another Author" }, hits), null);
});
test("title-author fallback accepts reordered author names and rejects ambiguous editions", () => {
  assert.equal(chooseLibrisHit({ ...book, isbns: [] }, hits)?.match, "title-author");
  assert.equal(chooseLibrisHit({ ...book, isbns: [] }, [...hits, { ...hits[0], id: "other" }]), null);
  assert.equal(chooseLibrisHit({ ...book, isbns: [], author: "" }, hits), null);
});
test("JSON-LD resolves nested work and author graphs, cover, pages and description", () => {
  const data = parseLibrisRecord(fixture, hits[0], "isbn");
  assert.deepEqual(data.authors, ["Stephen King"]);
  assert.equal(data.pages, 634);
  assert.equal(data.year, 2024);
  assert.equal(data.coverUrl, "https://libris.kb.se/dataset/images/abc.full.jpg");
  assert.equal(data.description, "A description.");
  assert.deepEqual(data.subjects, ["Stories"]);
});
test("work matches do not claim edition-specific page counts", () => {
  assert.equal(parseLibrisRecord(fixture, hits[0], "title-author").pages, null);
});
test("missing record graphs and mismatched edition identifiers fail safely", () => {
  assert.throws(() => parseLibrisRecord({}, hits[0], "isbn"));
  assert.throws(() => parseLibrisRecord(fixture, { ...hits[0], isbns: ["9780060850524"] }, "isbn"));
});
test("supplementation fills missing values and retains existing metadata and user data", () => {
  const before = JSON.stringify(book);
  const extra = parseLibrisRecord(fixture, hits[0], "isbn");
  const primary = { authors: ["Existing Author"], publishers: [], publishDate: "", pages: 99,
    coverUrl: "https://covers.openlibrary.org/b/id/123-M.jpg", url: "https://openlibrary.org/books/OL123M", description: "Existing description" };
  const merged = supplementMetadata(primary, extra)!;
  assert.equal(merged.pages, 99);
  assert.deepEqual(merged.authors, ["Existing Author"]);
  assert.deepEqual(merged.publishers, ["Publisher"]);
  assert.equal(merged.description, "Existing description");
  assert.equal(merged.coverUrl, primary.coverUrl);
  assert.equal(JSON.stringify(book), before);
});
test("cache signatures change with identity edits but not status or ownership", () => {
  assert.equal(librisSignature(book), librisSignature({ ...book, status: "reading", owned: false }));
  assert.notEqual(librisSignature(book), librisSignature({ ...book, title: "Different" }));
});
test("invalid search responses and unsafe record IDs are rejected", () => {
  assert.throws(() => parseLibrisHits({ error: "unavailable" }));
  assert.deepEqual(parseLibrisHits({ xsearch: { records: 0 } }), []);
  assert.deepEqual(parseLibrisHits({ xsearch: { records: 1, list: [{ identifier: "https://example.com/bib/abc", title: "Book" }] } }), []);
});
test("audio records and legacy identifiers resolve to their canonical Libris record", () => {
  const audio = parseLibrisHits({ xsearch: { records: 1, list: [{ identifier: "http://libris.kb.se/bib/123", title: "Example Book", type: "sound", isbn: "9789100805432" }] } });
  assert.equal(audio.length, 1);
  const data = parseLibrisRecord({ "@graph": [{ "@id": "https://libris.kb.se/abc123", "@type": "Record", mainEntity: { "@id": "https://libris.kb.se/abc123#it" } }, ...fixture["@graph"].slice(1)] }, { ...hits[0], id: "123" }, "isbn");
  assert.equal(data.url, "https://libris.kb.se/abc123");
});
