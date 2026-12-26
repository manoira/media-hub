import { pool } from "@workspace/db";
import { logger } from "./logger";
import type { LibraryBook } from "./books-import";
import { catalogMetadata, parseCatalogBooks, parseLibrisBooks, type CatalogBook } from "./book-search-data";
import { openLibraryRequest } from "./open-library-request";
import { chooseOpenLibraryMetadata, type OpenLibraryMetadata } from "./open-library-data";
import { librisSignature, type LibrisMetadata } from "./libris-data";
import {
  confidentCatalogMatch, isOpenLibraryCoverUrl, isSwedishIsbn, libraryIsbns, librisBibId, signedLibrisCoverUrl,
} from "./book-cover-match";

const CACHE_MS = 30 * 24 * 60 * 60_000;
const USER_AGENT = "MediaHub/1.0 (https://media.emmyzettergren.se)";
// Libris signed image URLs return 403 unless the request looks like a browser.
const IMAGE_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_IMAGE_BYTES = 2_000_000;

export type CoverCacheRow = {
  book_id: string;
  status: "matched" | "missing" | "ambiguous" | "error";
  source: string | null;
  content_type: string | null;
  has_image: boolean;
  checked_at: Date;
  retry_after: Date | null;
};

let initialized: Promise<void> | undefined;
let librisQueue: Promise<void> = Promise.resolve();
let nextLibrisRequest = 0;
let fillRunning = false;
let fillAgain = false;

export function initializeCoverCache(): Promise<void> {
  if (!initialized) initialized = (async () => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(735281, 4)");
      await client.query(`CREATE TABLE IF NOT EXISTS book_cover_images (
        book_id text PRIMARY KEY,
        status text NOT NULL,
        source text,
        content_type text,
        image bytea,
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

export async function coverCacheRows(): Promise<Map<string, CoverCacheRow>> {
  await initializeCoverCache();
  const result = await pool.query<CoverCacheRow>(
    "SELECT book_id, status, source, content_type, (image IS NOT NULL) AS has_image, checked_at, retry_after FROM book_cover_images",
  );
  return new Map(result.rows.map((row) => [row.book_id, row]));
}

export function cachedCoverUrl(bookId: string, row: CoverCacheRow | undefined): string | null {
  if (!(row?.status === "matched" && row.has_image)) return null;
  const version = row.checked_at ? new Date(row.checked_at).getTime() : 0;
  return `/api/books/${encodeURIComponent(bookId)}/cover?v=${version}`;
}

function needsLookup(row: CoverCacheRow | undefined): boolean {
  if (!row) return true;
  if (row.status === "matched" && row.has_image) return false;
  if (row.status === "error") return !row.retry_after || new Date(row.retry_after).getTime() <= Date.now();
  if (row.status === "missing" || row.status === "ambiguous") return true;
  return Date.now() - new Date(row.checked_at).getTime() > CACHE_MS;
}

const LOCAL_COVER_ISBNS = new Set([
  "9780060850524", "9780062060624", "9780062315007", "9780143130727", "9780307277671",
  "9780307588371", "9780345339706", "9780356500157", "9780385486804", "9780385534635",
  "9780385547345", "9780441172719", "9780593135204", "9780593321201", "9780804139021",
  "9780812993547", "9781400033416", "9781476753836", "9781501161933",
]);

function existingRemoteCover(book: LibraryBook, metadata: Map<string, OpenLibraryMetadata>): string | null {
  const enrichment = chooseOpenLibraryMetadata(book, metadata) ?? catalogMetadata(book);
  return isOpenLibraryCoverUrl(enrichment?.coverUrl) ? enrichment!.coverUrl : null;
}

function alreadyHasCover(book: LibraryBook, metadata: Map<string, OpenLibraryMetadata>, cache: Map<string, CoverCacheRow>): boolean {
  const cached = cache.get(book.id);
  if (cached?.source === "user-url" || cached?.source === "user-upload") return true;
  if (existingRemoteCover(book, metadata) || cachedCoverUrl(book.id, cached)) return true;
  return libraryIsbns(book).some((isbn) => LOCAL_COVER_ISBNS.has(isbn));
}

async function paceLibris(): Promise<void> {
  const run = librisQueue.then(async () => {
    const delay = nextLibrisRequest - Date.now();
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    nextLibrisRequest = Date.now() + 1100;
  });
  librisQueue = run.then(() => undefined, () => undefined);
  await run;
}

async function librisFetch(url: URL | string, accept: string): Promise<Response> {
  await paceLibris();
  const response = await fetch(url, {
    headers: { Accept: accept, "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Libris returned HTTP ${response.status}.`);
  return response;
}

async function searchLibris(query: string): Promise<CatalogBook[]> {
  const url = new URL("https://libris.kb.se/xsearch");
  url.searchParams.set("query", query.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim());
  url.searchParams.set("format", "json");
  url.searchParams.set("n", "8");
  return parseLibrisBooks(await (await librisFetch(url, "application/json")).json()).books;
}

async function searchOpenLibrary(title: string, author: string): Promise<CatalogBook[]> {
  const url = new URL("https://openlibrary.org/search.json");
  url.searchParams.set("title", title);
  if (author.trim()) url.searchParams.set("author", author);
  url.searchParams.set("fields", "key,title,author_name,first_publish_year,cover_i");
  url.searchParams.set("limit", "5");
  return parseCatalogBooks(await openLibraryRequest(url)).books;
}

async function downloadOpenLibraryCover(coverUrl: string): Promise<{ contentType: string; image: Buffer } | null> {
  if (!isOpenLibraryCoverUrl(coverUrl)) return null;
  const response = await fetch(`${coverUrl}?default=false`, {
    headers: { "User-Agent": USER_AGENT, Accept: "image/*" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) return null;
  const image = Buffer.from(await response.arrayBuffer());
  const contentType = response.headers.get("content-type") ?? "image/jpeg";
  if (!contentType.includes("image") || image.length < 1000 || image.length > MAX_IMAGE_BYTES) return null;
  return { contentType, image };
}

async function downloadLibrisCover(bibId: string): Promise<{ contentType: string; image: Buffer } | null> {
  const html = await (await librisFetch(`https://libris.kb.se/bib/${bibId}`, "text/html")).text();
  const signed = signedLibrisCoverUrl(html);
  if (!signed) return null;
  const response = await fetch(signed, {
    headers: {
      "User-Agent": IMAGE_USER_AGENT,
      Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
      Referer: `https://libris.kb.se/bib/${bibId}`,
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) return null;
  const image = Buffer.from(await response.arrayBuffer());
  const contentType = response.headers.get("content-type") ?? "image/jpeg";
  if (!contentType.includes("image") || image.length < 1000 || image.length > MAX_IMAGE_BYTES) return null;
  return { contentType, image };
}

async function saveCover(bookId: string, status: CoverCacheRow["status"], source: string | null, contentType: string | null, image: Buffer | null) {
  await pool.query(`INSERT INTO book_cover_images (book_id, status, source, content_type, image, checked_at, retry_after)
    VALUES ($1, $2, $3, $4, $5, now(), NULL)
    ON CONFLICT (book_id) DO UPDATE SET status = EXCLUDED.status, source = EXCLUDED.source,
    content_type = EXCLUDED.content_type, image = EXCLUDED.image, checked_at = now(), retry_after = NULL`,
  [bookId, status, source, contentType, image]);
}

async function saveError(bookId: string) {
  await pool.query(`INSERT INTO book_cover_images (book_id, status, checked_at, retry_after)
    VALUES ($1, 'error', now(), now() + interval '15 minutes')
    ON CONFLICT (book_id) DO UPDATE SET status = 'error', checked_at = now(), retry_after = now() + interval '15 minutes'`,
  [bookId]);
}

async function librisCoverForIsbn(isbn: string): Promise<{ contentType: string; image: Buffer } | null> {
  const hits = await searchLibris(`isbn:${isbn}`);
  for (const hit of hits) {
    if (hit.isbn && hit.isbn !== isbn && !hit.isbn.endsWith(isbn.slice(-10))) continue;
    const bibId = hit.workId.startsWith("libris-") ? hit.workId.slice("libris-".length) : "";
    if (!bibId) continue;
    const image = await downloadLibrisCover(bibId);
    if (image) return image;
  }
  return null;
}

async function lookupMissingCover(
  book: LibraryBook,
  metadata: Map<string, OpenLibraryMetadata>,
  libris: Map<string, LibrisMetadata>,
): Promise<"kept" | "matched" | "missing" | "ambiguous"> {
  const isbns = libraryIsbns(book);
  const englishIsbn = isbns.find((isbn) => !isSwedishIsbn(isbn));
  if (englishIsbn) {
    const openLibrary = chooseOpenLibraryMetadata(book, metadata);
    const image = openLibrary?.coverUrl ? await downloadOpenLibraryCover(openLibrary.coverUrl) : null;
    if (image) {
      await saveCover(book.id, "matched", "open-library", image.contentType, image.image);
      return "matched";
    }
  }

  const knownLibris = libris.get(book.id);
  const knownBib = knownLibris?.coverUrl ? librisBibId(knownLibris.url) : null;
  if (knownBib) {
    const image = await downloadLibrisCover(knownBib);
    if (image) {
      await saveCover(book.id, "matched", "libris", image.contentType, image.image);
      return "matched";
    }
  }

  for (const isbn of isbns) {
    const image = await librisCoverForIsbn(isbn);
    if (image) {
      await saveCover(book.id, "matched", "libris", image.contentType, image.image);
      return "matched";
    }
  }

  if (isbns.length && !englishIsbn) {
    const openLibrary = chooseOpenLibraryMetadata(book, metadata);
    const image = openLibrary?.coverUrl ? await downloadOpenLibraryCover(openLibrary.coverUrl) : null;
    if (image) {
      await saveCover(book.id, "matched", "open-library", image.contentType, image.image);
      return "matched";
    }
  }

  const query = `${book.title} ${book.author}`.trim();
  if (query.length >= 2 && book.author.trim()) {
    const librisMatch = confidentCatalogMatch(book, await searchLibris(query));
    if (librisMatch && librisMatch !== "ambiguous") {
      const bibId = librisMatch.workId.slice("libris-".length);
      const image = await downloadLibrisCover(bibId);
      if (image) {
        await saveCover(book.id, "matched", "libris", image.contentType, image.image);
        return "matched";
      }
    }
    const openMatch = confidentCatalogMatch(book, await searchOpenLibrary(book.title, book.author));
    if (openMatch && openMatch !== "ambiguous") {
      const image = openMatch.coverUrl ? await downloadOpenLibraryCover(openMatch.coverUrl) : null;
      if (image) {
        await saveCover(book.id, "matched", "open-library", image.contentType, image.image);
        return "matched";
      }
    }
    if (librisMatch === "ambiguous" || openMatch === "ambiguous") {
      await saveCover(book.id, "ambiguous", null, null, null);
      return "ambiguous";
    }
  }

  await saveCover(book.id, "missing", null, null, null);
  return "missing";
}

export async function fillMissingCovers(
  books: LibraryBook[],
  metadata: Map<string, OpenLibraryMetadata>,
  libris: Map<string, LibrisMetadata> = new Map(),
): Promise<void> {
  await initializeCoverCache();
  const cache = await coverCacheRows();
  for (const book of books) {
    if (alreadyHasCover(book, metadata, cache)) continue;
    if (!needsLookup(cache.get(book.id))) continue;
    try {
      await lookupMissingCover(book, metadata, libris);
    } catch (error) {
      logger.warn({ err: error, bookId: book.id }, "Book cover lookup failed");
      await saveError(book.id);
    }
  }
}

async function catalog(): Promise<LibraryBook[]> {
  const table = await pool.query<{ present: boolean }>("SELECT to_regclass('book_library') IS NOT NULL AS present");
  if (!table.rows[0]?.present) return [];
  const result = await pool.query<{ document: LibraryBook }>("SELECT document FROM book_library ORDER BY id");
  return result.rows.map((row) => row.document);
}

async function openLibraryRows(): Promise<Map<string, OpenLibraryMetadata>> {
  const table = await pool.query<{ present: boolean }>("SELECT to_regclass('book_open_library') IS NOT NULL AS present");
  if (!table.rows[0]?.present) return new Map();
  const result = await pool.query<{ isbn: string; metadata: OpenLibraryMetadata | null }>("SELECT isbn, metadata FROM book_open_library");
  const metadata = new Map<string, OpenLibraryMetadata>();
  for (const row of result.rows) if (row.metadata) metadata.set(row.isbn, row.metadata);
  return metadata;
}

async function librisRows(books: LibraryBook[]): Promise<Map<string, LibrisMetadata>> {
  const table = await pool.query<{ present: boolean }>("SELECT to_regclass('book_libris') IS NOT NULL AS present");
  if (!table.rows[0]?.present) return new Map();
  const result = await pool.query<{ book_id: string; signature: string; metadata: LibrisMetadata | null }>(
    "SELECT book_id, signature, metadata FROM book_libris",
  );
  const cache = new Map(result.rows.map((row) => [row.book_id, row]));
  return new Map(books.flatMap((book) => {
    const row = cache.get(book.id);
    return row?.metadata && row.signature === librisSignature(book) ? [[book.id, row.metadata] as const] : [];
  }));
}

async function runCoverFill(): Promise<void> {
  const books = await catalog();
  if (!books.length) return;
  const [metadata, libris] = await Promise.all([openLibraryRows(), librisRows(books)]);
  await fillMissingCovers(books, metadata, libris);
}

export function startCoverFill(): boolean {
  if (fillRunning) {
    fillAgain = true;
    return false;
  }
  fillRunning = true;
  void (async () => {
    do {
      fillAgain = false;
      await runCoverFill();
    } while (fillAgain);
  })().catch((error) => {
    logger.warn({ err: error }, "Book cover fill failed");
  }).finally(() => { fillRunning = false; });
  return true;
}

export async function readCachedCover(bookId: string): Promise<{ contentType: string; image: Buffer } | null> {
  await initializeCoverCache();
  const result = await pool.query<{ content_type: string | null; image: Buffer | null; status: string }>(
    "SELECT content_type, image, status FROM book_cover_images WHERE book_id = $1",
    [bookId],
  );
  const row = result.rows[0];
  if (!row || row.status !== "matched" || !row.image) return null;
  return { contentType: row.content_type || "image/jpeg", image: row.image };
}
