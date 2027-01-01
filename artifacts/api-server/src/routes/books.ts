import { Router, type IRouter } from "express";
import { pool } from "@workspace/db";
import { applyBookEdits, BookEditError, savedFormats, savedOwnedFormats, savedSeries, seriesAuthors, type BookEdit } from "../lib/book-edits";
import { BookImportError, importBooks, type LibraryBook } from "../lib/books-import";
import { openLibraryCoverage, openLibraryMetadata, startOpenLibrarySync } from "../lib/open-library";
import { chooseOpenLibraryMetadata, type OpenLibraryMetadata } from "../lib/open-library-data";
import { searchBooks, searchedBook } from "../lib/book-search";
import { catalogBookToLibrary, catalogMetadata, findCatalogDuplicate } from "../lib/book-search-data";
import { librisCoverage, librisMetadata, refreshLibrisBook, startLibrisSync } from "../lib/libris";
import { supplementMetadata, type LibrisMetadata } from "../lib/libris-data";
import { publisherCoverUrls } from "../lib/book-cover-sources";
import { discoverPublisherCover } from "../lib/publisher-cover";
import { cachedCoverUrl, coverCacheRows, readCachedCover, type CoverCacheRow } from "../lib/book-cover-fill";
import { bookExists, CoverSetError, fetchCoverFromUrl, saveUserCover, validateCoverBytes } from "../lib/book-cover-set";
import { isClientCoverUrl } from "../lib/book-cover-match";

const router: IRouter = Router();

function yearFrom(value: string | undefined): number | null {
  const match = value?.match(/\b(?:1[5-9]\d{2}|20\d{2})\b/);
  return match ? Number(match[0]) : null;
}

function catalogSources(book: LibraryBook, hasLibris: boolean) {
  return [book.goodreads.length ? "Goodreads" : null, book.storytel.length ? "Storytel" : null, book.openLibraryWork ? "Open Library" : null, hasLibris ? "Libris" : null].filter((value): value is string => Boolean(value));
}

function publicBook(
  book: LibraryBook,
  metadata: Map<string, OpenLibraryMetadata>,
  libris: Map<string, LibrisMetadata>,
  covers: Map<string, CoverCacheRow>,
) {
  const enrichment = supplementMetadata(chooseOpenLibraryMetadata(book, metadata) ?? catalogMetadata(book), libris.get(book.id));
  const cached = cachedCoverUrl(book.id, covers.get(book.id));
  const saved = book.details;
  const base = enrichment ? {
    ...enrichment,
    coverUrl: cached || (isClientCoverUrl(enrichment.coverUrl) ? enrichment.coverUrl : null),
    year: "year" in enrichment && typeof enrichment.year === "number" ? enrichment.year : yearFrom(enrichment.publishDate),
    description: "description" in enrichment && typeof enrichment.description === "string" ? enrichment.description : "",
  } : cached || saved ? { authors: [], publishers: [], publishDate: "", pages: null, url: "", coverUrl: cached, description: "", year: null as number | null } : null;
  const openLibrary = base ? {
    ...base,
    subtitle: saved && "subtitle" in saved ? saved.subtitle ?? "" : "subtitle" in base ? base.subtitle : "",
    title: saved && "editionTitle" in saved ? saved.editionTitle || undefined : "title" in base ? base.title : undefined,
    authors: saved && "authors" in saved ? saved.authors ?? [] : base.authors,
    publishers: saved && "publishers" in saved ? saved.publishers ?? [] : base.publishers,
    publishDate: saved && "publishDate" in saved ? saved.publishDate ?? "" : base.publishDate,
    year: saved && "year" in saved ? saved.year ?? null : "year" in base && typeof base.year === "number" ? base.year : yearFrom(base.publishDate),
    pages: saved && "pages" in saved ? saved.pages ?? null : base.pages,
    description: saved && "description" in saved ? saved.description ?? "" : "description" in base && typeof base.description === "string" ? base.description : "",
    subjects: saved && "subjects" in saved ? saved.subjects ?? [] : "subjects" in base && Array.isArray(base.subjects) ? base.subjects : [],
    url: saved && "url" in saved ? saved.url ?? "" : base.url,
    librisUrl: saved && "librisUrl" in saved ? saved.librisUrl || undefined : "librisUrl" in base ? base.librisUrl : undefined,
  } : null;
  return {
    id: book.id, title: book.title, author: book.author, status: book.status,
    coverUrls: [...new Set([
      cached,
      ...publisherCoverUrls(book, openLibrary?.publishers ?? enrichment?.publishers ?? []),
      ...(enrichment && "coverUrls" in enrichment && Array.isArray(enrichment.coverUrls) ? enrichment.coverUrls : []),
      enrichment?.coverUrl,
    ].filter((url): url is string => typeof url === "string" && isClientCoverUrl(url)))],
    isbns: book.isbns, tags: book.tags, owned: book.owned === true, ownedFormats: savedOwnedFormats(book), formats: savedFormats(book), series: savedSeries(book),
    seriesAuthors: seriesAuthors(book),
    sources: saved && "sources" in saved ? saved.sources ?? [] : catalogSources(book, libris.has(book.id)),
    openLibrary,
  };
}

async function withBookLibrary<T>(run: (client: Pick<typeof pool, "query">) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(735281, 1)");
    await client.query(`CREATE TABLE IF NOT EXISTS book_library (
      id text PRIMARY KEY,
      document jsonb NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

router.get("/books", async (_req, res) => {
  try {
    const books = await withBookLibrary(async (client) => {
      const result = await client.query<{ document: LibraryBook }>("SELECT document FROM book_library ORDER BY id");
      return result.rows.map(({ document }) => document);
    });
    // Source records can contain private notes and account IDs. Send only card data.
    res.set("Cache-Control", "private, no-store");
    const [metadata, libris, covers] = await Promise.all([
      openLibraryMetadata(), librisMetadata(), coverCacheRows().catch(() => new Map<string, CoverCacheRow>()),
    ]);
    res.json(books.map((book) => publicBook(book, metadata, libris, covers)));
  } catch {
    res.status(500).json({ error: "The book library could not be loaded." });
  }
});

router.get("/books/search", async (req, res) => {
  const term = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  if (term.length < 2 || term.length > 200 || !Number.isInteger(page) || page < 1 || page > 100) {
    res.status(400).json({ error: "Enter 2–200 characters and a valid result page." }); return;
  }
  res.set("Cache-Control", "private, no-store");
  try {
    const data = await searchBooks(term, page);
    const library = await withBookLibrary(async (client) => (await client.query<{ document: LibraryBook }>("SELECT document FROM book_library")).rows.map((row) => row.document));
    res.json({ ...data, books: data.books.map((book) => ({ ...book, inLibrary: Boolean(findCatalogDuplicate(library, book)) })) });
  } catch {
    res.status(502).json({ error: "Book search is unavailable right now. Please try again." });
  }
});

router.post("/books", async (req, res) => {
  const { workId, status } = req.body ?? {};
  if (typeof workId !== "string" || !/^(?:OL\d+W|libris-[A-Za-z0-9]+)$/.test(workId) || !["want-to-read", "reading", "read"].includes(status)) {
    res.status(400).json({ error: "Choose a search result and a reading status." }); return;
  }
  const candidate = searchedBook(workId);
  if (!candidate) { res.status(409).json({ error: "This search result expired. Search again before adding the book." }); return; }
  try {
    const result = await withBookLibrary(async (client) => {
      const books = (await client.query<{ document: LibraryBook }>("SELECT document FROM book_library")).rows.map((row) => row.document);
      const duplicate = findCatalogDuplicate(books, candidate);
      if (duplicate) return { added: false, id: duplicate.id, title: duplicate.title };
      const book = catalogBookToLibrary(candidate, status);
      await client.query("INSERT INTO book_library (id, document) VALUES ($1, $2::jsonb)", [book.id, JSON.stringify(book)]);
      return { added: true, id: book.id, title: book.title };
    });
    res.set("Cache-Control", "private, no-store");
    res.status(result.added ? 201 : 200).json(result);
  } catch { res.status(500).json({ error: "The book could not be saved. Please try again." }); }
});

router.delete("/books/:bookId", async (req, res) => {
  const bookId = String(req.params.bookId ?? "");
  if (!bookId || bookId.length > 200) {
    res.status(400).json({ error: "Choose a book to remove." });
    return;
  }
  try {
    const removed = await withBookLibrary(async (client) => {
      const result = await client.query("DELETE FROM book_library WHERE id = $1", [bookId]);
      return result.rowCount ?? 0;
    });
    if (!removed) {
      res.status(404).json({ error: "This book is not in your library." });
      return;
    }
    res.set("Cache-Control", "private, no-store");
    res.json({ removed: true, id: bookId });
  } catch {
    res.status(500).json({ error: "The book could not be removed. Please try again." });
  }
});

router.patch("/books/:bookId", async (req, res) => {
  const bookId = String(req.params.bookId ?? "");
  const body = req.body;
  if (!bookId || bookId.length > 200 || !body || typeof body !== "object" || Array.isArray(body)) {
    res.status(400).json({ error: "Choose a change to save." });
    return;
  }
  const edit: BookEdit = {};
  if ("title" in body) edit.title = body.title;
  if ("author" in body) edit.author = body.author;
  if ("isbns" in body) edit.isbns = body.isbns;
  if ("details" in body) edit.details = body.details;
  if ("status" in body) edit.status = body.status;
  if ("tags" in body) edit.tags = body.tags;
  if ("owned" in body) edit.owned = body.owned;
  if ("ownedFormats" in body) edit.ownedFormats = body.ownedFormats;
  if ("formats" in body) edit.formats = body.formats;
  if ("series" in body) edit.series = body.series;
  try {
    const changed = await withBookLibrary(async (client) => {
      const current = (await client.query<{ document: LibraryBook }>("SELECT document FROM book_library")).rows.map((row) => row.document);
      const updated = applyBookEdits(current, bookId, edit);
      for (const book of updated) {
        await client.query("UPDATE book_library SET document = $2::jsonb, updated_at = now() WHERE id = $1", [book.id, JSON.stringify(book)]);
      }
      return updated;
    });
    const [metadata, libris, covers] = await Promise.all([
      openLibraryMetadata(), librisMetadata(), coverCacheRows().catch(() => new Map<string, CoverCacheRow>()),
    ]);
    res.set("Cache-Control", "private, no-store");
    res.json({ books: changed.map((book) => publicBook(book, metadata, libris, covers)) });
  } catch (error) {
    if (error instanceof BookEditError) res.status(400).json({ error: error.message });
    else res.status(500).json({ error: "The book could not be saved. Please try again." });
  }
});

router.post("/books/import", async (req, res) => {
  const { goodreadsCsv, storytelCsv } = req.body ?? {};
  if ((goodreadsCsv !== undefined && typeof goodreadsCsv !== "string") ||
      (storytelCsv !== undefined && typeof storytelCsv !== "string")) {
    res.status(400).json({ error: "CSV contents must be text." });
    return;
  }
  try {
    const summary = await withBookLibrary(async (client) => {
      const current = await client.query<{ id: string; document: LibraryBook }>("SELECT id, document FROM book_library FOR UPDATE");
      const imported = importBooks(current.rows.map(({ document }) => document), goodreadsCsv, storytelCsv);
      for (const book of imported.books) {
        await client.query(`INSERT INTO book_library (id, document) VALUES ($1, $2::jsonb)
          ON CONFLICT (id) DO UPDATE SET document = EXCLUDED.document, updated_at = now()
          WHERE book_library.document IS DISTINCT FROM EXCLUDED.document`, [book.id, JSON.stringify(book)]);
      }
      const retainedIds = new Set(imported.books.map((book) => book.id));
      const mergedIds = current.rows.filter(({ id }) => !retainedIds.has(id)).map(({ id }) => id);
      if (mergedIds.length) await client.query("DELETE FROM book_library WHERE id = ANY($1::text[])", [mergedIds]);
      return imported.summary;
    });
    res.set("Cache-Control", "private, no-store");
    res.json(summary);
    startOpenLibrarySync();
    startLibrisSync();
  } catch (error) {
    if (error instanceof BookImportError) res.status(400).json({ error: error.message });
    else res.status(500).json({ error: "The import could not be saved. No books were changed." });
  }
});

router.get("/books/open-library", async (_req, res) => {
  try {
    res.set("Cache-Control", "private, no-store");
    res.json(await openLibraryCoverage());
  } catch {
    res.status(500).json({ error: "Open Library coverage could not be loaded." });
  }
});

router.post("/books/open-library", (_req, res) => {
  const started = startOpenLibrarySync();
  res.status(202).json({ started });
});

router.get("/books/:bookId/cover", async (req, res) => {
  try {
    const cover = await readCachedCover(String(req.params.bookId ?? ""));
    if (!cover) { res.status(404).json({ error: "No cached cover is available for this book." }); return; }
    res.set("Cache-Control", "private, max-age=86400");
    res.set("Content-Type", cover.contentType);
    res.send(cover.image);
  } catch {
    res.status(500).json({ error: "The book cover could not be loaded." });
  }
});

router.post("/books/:bookId/cover", async (req, res) => {
  const bookId = String(req.params.bookId ?? "");
  if (!bookId || bookId.length > 200) {
    res.status(400).json({ error: "Choose a book to update." });
    return;
  }
  try {
    if (!(await bookExists(bookId))) {
      res.status(404).json({ error: "This book is not in your library." });
      return;
    }
    let saved: { contentType: string; image: Buffer };
    let source: "user-url" | "user-upload";
    if (Buffer.isBuffer(req.body)) {
      saved = validateCoverBytes(req.body, req.get("content-type"));
      source = "user-upload";
    } else if (req.body && typeof req.body === "object" && typeof (req.body as { url?: unknown }).url === "string") {
      saved = await fetchCoverFromUrl((req.body as { url: string }).url);
      source = "user-url";
    } else {
      res.status(400).json({ error: "Paste an image URL or upload a JPEG, PNG, WebP, or GIF image." });
      return;
    }
    const coverUrl = await saveUserCover(bookId, source, saved.contentType, saved.image);
    res.set("Cache-Control", "private, no-store");
    res.json({ coverUrl });
  } catch (error) {
    if (error instanceof CoverSetError) res.status(error.status).json({ error: error.message });
    else res.status(500).json({ error: "The book cover could not be saved. Please try again." });
  }
});

router.get("/books/:bookId/publisher-cover", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    const found = await pool.query<{ document: LibraryBook }>("SELECT document FROM book_library WHERE id = $1", [String(req.params.bookId)]);
    const book = found.rows[0]?.document;
    if (!book) { res.status(404).json({ error: "This book is not in your library." }); return; }
    const extra = await pool.query<{ metadata: LibrisMetadata | null }>("SELECT metadata FROM book_libris WHERE book_id = $1", [book.id]);
    res.json({ url: await discoverPublisherCover(book, extra.rows[0]?.metadata?.publishers ?? []) });
  } catch { res.status(502).json({ error: "Publisher cover lookup is unavailable." }); }
});

router.post("/books/:bookId/libris", async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  try {
    const found = await pool.query<{ document: LibraryBook }>("SELECT document FROM book_library WHERE id = $1", [String(req.params.bookId)]);
    const book = found.rows[0]?.document;
    if (!book) { res.status(404).json({ error: "This book is not in your library." }); return; }
    const data = await refreshLibrisBook(book);
    res.json({ matched: Boolean(data), hasCover: Boolean(data?.coverUrl) });
  } catch { res.status(502).json({ error: "Libris could not complete this lookup. Please try again." }); }
});

router.get("/books/libris", async (_req, res) => {
  res.set("Cache-Control", "private, no-store");
  try { res.json(await librisCoverage()); }
  catch { res.status(500).json({ error: "Libris progress could not be loaded." }); }
});
router.post("/books/libris", (_req, res) => {
  res.status(202).json({ started: startLibrisSync() });
});

export default router;
