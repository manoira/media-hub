import { Router, type IRouter } from "express";
import { pool } from "@workspace/db";
import { BookImportError, importBooks, type LibraryBook } from "../lib/books-import";
import { openLibraryCoverage, openLibraryMetadata, startOpenLibrarySync } from "../lib/open-library";
import { chooseOpenLibraryMetadata } from "../lib/open-library-data";
import { searchBooks, searchedBook } from "../lib/book-search";
import { catalogBookToLibrary, catalogMetadata, findCatalogDuplicate } from "../lib/book-search-data";

const router: IRouter = Router();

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
    const metadata = await openLibraryMetadata();
    res.json(books.map((book) => {
      const enrichment = chooseOpenLibraryMetadata(book, metadata) ?? catalogMetadata(book);
      return {
      id: book.id, title: book.title, author: book.author, status: book.status,
      isbns: book.isbns, tags: book.tags,
      sources: [book.goodreads.length ? "Goodreads" : null, book.storytel.length ? "Storytel" : null, book.openLibraryWork ? "Open Library" : null].filter(Boolean),
      openLibrary: enrichment,
    };
    }));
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
  if (typeof workId !== "string" || !/^OL\d+W$/.test(workId) || !["want-to-read", "reading", "read"].includes(status)) {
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

export default router;
