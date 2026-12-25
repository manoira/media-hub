import { pool } from "@workspace/db";
import { logger } from "./logger";
import type { LibraryBook } from "./books-import";
import { catalogMetadata } from "./book-search-data";
import { openLibraryRequest } from "./open-library-request";
import { canonicalIsbn, chooseOpenLibraryMetadata, parseOpenLibraryBatch, type OpenLibraryMetadata } from "./open-library-data";
import { cachedCoverUrl, coverCacheRows, startCoverFill } from "./book-cover-fill";
import { isOpenLibraryCoverUrl } from "./book-cover-match";

type CacheRow = {
  isbn: string;
  status: "matched" | "missing" | "error";
  metadata: OpenLibraryMetadata | null;
  attempts: number;
  checked_at: Date;
  retry_after: Date | null;
};
const BATCH_SIZE = 40;
const CACHE_MS = 30 * 24 * 60 * 60_000;
let initialized: Promise<void> | undefined;
let running = false;
let lastError: string | null = null;

export function initializeOpenLibrary(): Promise<void> {
  if (!initialized) initialized = (async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(735281, 3)");
      await client.query(`CREATE TABLE IF NOT EXISTS book_open_library (
        isbn text PRIMARY KEY,
        status text NOT NULL,
        metadata jsonb,
        attempts integer NOT NULL DEFAULT 0,
        checked_at timestamptz NOT NULL DEFAULT now(),
        retry_after timestamptz
      )`);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  })().catch((error) => { initialized = undefined; throw error; });
  return initialized;
}

async function catalog(): Promise<LibraryBook[]> {
  const table = await pool.query<{ present: boolean }>("SELECT to_regclass('book_library') IS NOT NULL AS present");
  if (!table.rows[0]?.present) return [];
  const result = await pool.query<{ document: LibraryBook }>("SELECT document FROM book_library ORDER BY id");
  return result.rows.map((row) => row.document);
}

async function cachedRows(): Promise<Map<string, CacheRow>> {
  await initializeOpenLibrary();
  const result = await pool.query<CacheRow>("SELECT * FROM book_open_library");
  return new Map(result.rows.map((row) => [row.isbn, row]));
}

export async function openLibraryMetadata(): Promise<Map<string, OpenLibraryMetadata>> {
  const rows = await cachedRows();
  const result = new Map<string, OpenLibraryMetadata>();
  for (const row of rows.values()) if (row.metadata) result.set(row.isbn, row.metadata);
  return result;
}

export async function openLibraryCoverage() {
  const [books, rows, covers] = await Promise.all([catalog(), cachedRows(), coverCacheRows()]);
  const metadata = new Map<string, OpenLibraryMetadata>();
  for (const row of rows.values()) if (row.metadata) metadata.set(row.isbn, row.metadata);
  let checked = 0;
  let matched = 0;
  let withCover = 0;
  let withoutIsbn = 0;
  let failed = 0;
  for (const book of books) {
    const isbns = [...new Set(book.isbns.map(canonicalIsbn).filter((isbn): isbn is string => Boolean(isbn)))];
    const match = chooseOpenLibraryMetadata(book, metadata) ?? catalogMetadata(book);
    if (match) matched++;
    if (isOpenLibraryCoverUrl(match?.coverUrl) || cachedCoverUrl(book.id, covers.get(book.id))) withCover++;
    if (!isbns.length) { withoutIsbn++; continue; }
    if (isbns.every((isbn) => rows.has(isbn) && rows.get(isbn)?.status !== "error")) checked++;
    if (isbns.some((isbn) => rows.get(isbn)?.status === "error")) failed++;
  }
  return { total: books.length, checked, matched, withCover, withoutIsbn, failed, running, lastError };
}

function needsLookup(row: CacheRow | undefined): boolean {
  if (!row) return true;
  if (row.status === "error") return !row.retry_after || new Date(row.retry_after).getTime() <= Date.now();
  return Date.now() - new Date(row.checked_at).getTime() > CACHE_MS;
}

async function synchronize(): Promise<void> {
  await initializeOpenLibrary();
  const client = await pool.connect();
  let locked = false;
  try {
    const lock = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock(735281, 2) AS locked");
    locked = lock.rows[0]?.locked ?? false;
    if (!locked) return;
    const [books, rows] = await Promise.all([catalog(), cachedRows()]);
    const allIsbns = books.flatMap((book) => book.isbns.map(canonicalIsbn)).filter((isbn): isbn is string => Boolean(isbn));
    const pending = [...new Set(allIsbns)].filter((isbn) => needsLookup(rows.get(isbn)));
    for (let offset = 0; offset < pending.length; offset += BATCH_SIZE) {
      const batch = pending.slice(offset, offset + BATCH_SIZE);
      const url = new URL("https://openlibrary.org/api/books");
      url.searchParams.set("bibkeys", batch.map((isbn) => `ISBN:${isbn}`).join(","));
      url.searchParams.set("jscmd", "data");
      url.searchParams.set("format", "json");
      let matches: Map<string, OpenLibraryMetadata>;
      try {
        matches = parseOpenLibraryBatch(await openLibraryRequest(url), batch);
      } catch {
        lastError = "Open Library could not be reached. Saved results remain available; retry after 15 minutes.";
        for (const isbn of batch) await client.query(`INSERT INTO book_open_library (isbn, status, attempts, retry_after)
          VALUES ($1, 'error', 1, now() + interval '15 minutes')
          ON CONFLICT (isbn) DO UPDATE SET status = 'error', attempts = book_open_library.attempts + 1,
          retry_after = now() + interval '15 minutes'`, [isbn]);
        break;
      }
      for (const isbn of batch) {
        const metadata = matches.get(isbn) ?? null;
        await client.query(`INSERT INTO book_open_library (isbn, status, metadata, checked_at)
          VALUES ($1, $2, $3::jsonb, now())
          ON CONFLICT (isbn) DO UPDATE SET status = EXCLUDED.status, metadata = EXCLUDED.metadata,
          attempts = 0, checked_at = now(), retry_after = NULL`,
        [isbn, metadata ? "matched" : "missing", metadata ? JSON.stringify(metadata) : null]);
      }
      // Group requests and stay below Open Library's default one-request/second limit.
      if (offset + BATCH_SIZE < pending.length) await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  } finally {
    try { if (locked) await client.query("SELECT pg_advisory_unlock(735281, 2)"); }
    finally { client.release(); }
  }
}

export function startOpenLibrarySync(): boolean {
  if (running) return false;
  running = true;
  lastError = null;
  void synchronize().catch(() => {
    lastError = "Book metadata could not be saved. Try again.";
    logger.warn("Open Library synchronization failed");
  }).finally(() => { running = false; startCoverFill(); });
  return true;
}
