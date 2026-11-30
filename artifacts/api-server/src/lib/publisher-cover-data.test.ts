import test from "node:test";
import assert from "node:assert/strict";
import type { LibraryBook } from "./books-import";
import { coverFromPublisherPage, publisherCoverPages, publisherRedirect } from "./publisher-cover-data";
const book: LibraryBook = { id: "test", title: "Kaninens år (Series, #2)", author: "Author", isbns: ["9789164209245"],
  status: "read", tags: [], goodreads: [{ Publisher: "Piratförlaget" }], storytel: [] };
test("Pirat title slugs remove series suffixes and accents but retain exact ISBNs", () => {
  const pages = publisherCoverPages(book);
  assert.equal(pages[0].url, "https://piratforlaget.se/bocker/kaninens-ar-inbunden/");
  assert.equal(pages[0].isbn, book.isbns[0]);
});
test("Norstedts uses the ISBN route with a title slug", () => {
  assert.equal(publisherCoverPages({ ...book, title: "Män som hatar kvinnor", isbns: ["9789113069166"], goodreads: [] }, ["Norstedts"])[0].url,
    "https://www.norstedts.se/bok/9789113069166/man-som-hatar-kvinnor");
});
test("unverified publishers and invalid identifiers do not trigger requests", () => {
  assert.deepEqual(publisherCoverPages({ ...book, goodreads: [] }), []);
  assert.deepEqual(publisherCoverPages({ ...book, isbns: ["9789164209246"] }), []);
});
test("publisher page requires requested ISBN and an approved public image host", () => {
  const page = publisherCoverPages(book)[0];
  const image = "https://piratforlaget.se/wp-content/uploads/2025/06/KaninensAr_Framsida.jpg";
  const html = `<meta content="${image}" property="og:image"> ISBN ${page.isbn}`;
  assert.equal(coverFromPublisherPage(html, page), image);
  assert.equal(coverFromPublisherPage(html.replace(page.isbn, "9780060850524"), page), null);
  assert.equal(coverFromPublisherPage(html.replace(image, "https://example.com/image.jpg"), page), null);
  assert.equal(coverFromPublisherPage(html.replace(image, "http://piratforlaget.se/wp-content/uploads/image.jpg"), page), null);
});
test("untrusted local publisher paths cannot be used as covers", () => {
  const page = publisherCoverPages(book)[0];
  assert.equal(coverFromPublisherPage(`<meta property="og:image" content="https://piratforlaget.se/admin"> ${page.isbn}`, page), null);
});
test("publisher canonical redirects stay on HTTPS within the same publisher", () => {
  assert.equal(publisherRedirect("https://www.norstedts.se/bok/123/title", "/bok/123/canonical-title"), "https://www.norstedts.se/bok/123/canonical-title");
  assert.equal(publisherRedirect("https://www.norstedts.se/bok/123/title", "https://norstedts.se/bok/123/title"), "https://norstedts.se/bok/123/title");
  for (const address of ["http://www.norstedts.se/", "https://example.com/", "https://www.norstedts.se:8443/", "https://user@www.norstedts.se/"]) {
    assert.equal(publisherRedirect("https://www.norstedts.se/bok/123/title", address), null);
  }
});
