import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { logger } from "./logger";
import type { LibraryBook } from "./books-import";
import { canonicalIsbn } from "./open-library-data";
import { chooseLibrisHit, LibrisDataError, librisSignature, parseLibrisHits, parseLibrisRecord, type LibrisMetadata } from "./libris-data";
import { startCoverFill } from "./book-cover-fill";

type CacheRow = { book_id: string; signature: string; status: string; metadata: LibrisMetadata | null; checked_at: Date };
let initialized: Promise<void> | undefined;
let running = false;
let lastError: string | null = null;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<void> = Promise.resolve();
let nextRequest = 0;
function initialize() {
  return initialized ??= pool.query(`CREATE TABLE IF NOT EXISTS book_libris (
    book_id text PRIMARY KEY, signature text NOT NULL, status text NOT NULL,
    metadata jsonb, checked_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS book_metadata_jobs (
      key text PRIMARY KEY, token text NOT NULL, expires_at timestamptz NOT NULL);`).then(() => undefined)
    .catch((error) => { initialized = undefined; throw error; });
}
async function librisRequest(url: URL) {
  const task = queue.then(async () => {
    if (nextRequest > Date.now()) await new Promise((resolve) => setTimeout(resolve, nextRequest - Date.now()));
    nextRequest = Date.now() + 1100;
    const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "MediaHub/1.0 (https://media.emmyzettergren.se)" }, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`Libris HTTP ${response.status}`);
    return response.json() as Promise<unknown>;
  });
  queue = task.then(() => undefined, () => undefined);
  return task;
}
async function books(): Promise<LibraryBook[]> {
  const exists = await pool.query("SELECT to_regclass('book_library') IS NOT NULL AS present");
  return exists.rows[0]?.present ? (await pool.query<{ document: LibraryBook }>("SELECT document FROM book_library ORDER BY id")).rows.map((row) => row.document) : [];
}
async function rows() {
  await initialize();
  return new Map((await pool.query<CacheRow>("SELECT * FROM book_libris")).rows.map((row) => [row.book_id, row]));
}
export async function librisMetadata(): Promise<Map<string, LibrisMetadata>> {
  const [library, cache] = await Promise.all([books(), rows()]);
  return new Map(library.flatMap((book) => {
    const row = cache.get(book.id);
    return row?.metadata && row.signature === librisSignature(book) ? [[book.id, row.metadata] as const] : [];
  }));
}
export async function librisCoverage() {
  const [library, cache] = await Promise.all([books(), rows()]);
  let checked = 0, matched = 0, withCover = 0, failed = 0;
  for (const book of library) {
    const row = cache.get(book.id);
    if (!row || row.signature !== librisSignature(book)) continue;
    if (row.status === "error") failed++; else checked++;
    if (row.metadata) matched++;
    if (row.metadata?.coverUrl) withCover++;
  }
  const lease = await pool.query("SELECT 1 FROM book_metadata_jobs WHERE key = 'libris' AND expires_at > now()");
  return { total: library.length, checked, matched, withCover, failed, running: running || Boolean(lease.rowCount), lastError };
}
async function lookup(book: LibraryBook): Promise<LibrisMetadata | null> {
  const query = async (term: string) => {
    const url = new URL("https://libris.kb.se/xsearch");
    url.searchParams.set("query", term); url.searchParams.set("format", "json"); url.searchParams.set("n", "40");
    return parseLibrisHits(await librisRequest(url));
  };
  const isbns = [...new Set(book.isbns.map(canonicalIsbn).filter((value): value is string => Boolean(value)))];
  let match = isbns.length ? chooseLibrisHit(book, await query(isbns.map((isbn) => `isbn:${isbn}`).join(" OR "))) : null;
  if (!match && book.author.trim()) {
    const safe = (value: string) => value.replace(/["\\]/g, " ").slice(0, 200);
    const title = book.title.replace(/\s*\([^)]*(?:#\d|edition|utgåva)[^)]*\)\s*$/i, "");
    match = chooseLibrisHit(book, await query(`tit:"${safe(title)}" AND forf:"${safe(book.author)}"`));
  }
  if (!match) return null;
  return parseLibrisRecord(await librisRequest(new URL(`https://libris.kb.se/${match.hit.id}/data.jsonld`)), match.hit, match.match);
}
const refreshing = new Map<string, Promise<LibrisMetadata | null>>();
export function refreshLibrisBook(book: LibraryBook): Promise<LibrisMetadata | null> {
  const existing = refreshing.get(book.id);
  if (existing) return existing;
  const task = (async () => {
    await initialize();
    const metadata = await lookup(book);
    await pool.query(`INSERT INTO book_libris (book_id, signature, status, metadata) VALUES ($1, $2, $3, $4::jsonb)
      ON CONFLICT (book_id) DO UPDATE SET signature = EXCLUDED.signature, status = EXCLUDED.status,
      metadata = EXCLUDED.metadata, checked_at = now()`,
    [book.id, librisSignature(book), metadata ? "matched" : "missing", metadata ? JSON.stringify(metadata) : null]);
    startCoverFill();
    return metadata;
  })().finally(() => { refreshing.delete(book.id); });
  refreshing.set(book.id, task);
  return task;
}
async function synchronize() {
  await initialize();
  const token = randomUUID();
  const lease = await pool.query(`INSERT INTO book_metadata_jobs (key, token, expires_at)
    VALUES ('libris', $1, now() + interval '5 minutes') ON CONFLICT (key) DO UPDATE
    SET token = EXCLUDED.token, expires_at = EXCLUDED.expires_at WHERE book_metadata_jobs.expires_at < now() RETURNING key`, [token]);
  if (!lease.rowCount) return;
  let hadError = false;
  try {
    const [library, cache] = await Promise.all([books(), rows()]);
    logger.info({ total: library.length }, "Libris library supplementation started");
    for (const book of library) {
      const signature = librisSignature(book), previous = cache.get(book.id);
      const age = previous ? Date.now() - new Date(previous.checked_at).getTime() : Infinity;
      if (previous?.signature === signature && age < (previous.status === "error" ? 15 * 60_000 : 30 * 86400_000)) continue;
      const renewed = await pool.query("UPDATE book_metadata_jobs SET expires_at = now() + interval '5 minutes' WHERE key = 'libris' AND token = $1 RETURNING key", [token]);
      if (!renewed.rowCount) return;
      try {
        const metadata = await lookup(book);
        await pool.query(`INSERT INTO book_libris (book_id, signature, status, metadata) VALUES ($1, $2, $3, $4::jsonb)
          ON CONFLICT (book_id) DO UPDATE SET signature = EXCLUDED.signature, status = EXCLUDED.status, metadata = EXCLUDED.metadata, checked_at = now()`,
        [book.id, signature, metadata ? "matched" : "missing", metadata ? JSON.stringify(metadata) : null]);
      } catch (error) {
        await pool.query(`INSERT INTO book_libris (book_id, signature, status) VALUES ($1, $2, 'error') ON CONFLICT (book_id)
          DO UPDATE SET status = 'error', checked_at = now()`, [book.id, signature]);
        lastError = "Libris is temporarily unavailable. Saved data is kept; another attempt starts in 15 minutes.";
        hadError = true;
        if (error instanceof LibrisDataError) continue;
        break;
      }
    }
    logger.info({ paused: hadError }, "Libris library supplementation finished");
  } finally {
    await pool.query("DELETE FROM book_metadata_jobs WHERE key = 'libris' AND token = $1", [token]);
    if (hadError) retryTimer = setTimeout(() => startLibrisSync(), 15 * 60_000).unref();
  }
}
export function startLibrisSync(): boolean {
  if (running) return false;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = undefined; }
  running = true; lastError = null;
  void synchronize().catch(() => {
    lastError = "Libris data could not be saved. Try again.";
    logger.warn("Libris supplementation failed");
  }).finally(() => { running = false; startCoverFill(); });
  return true;
}
