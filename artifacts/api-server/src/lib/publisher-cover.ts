import { createHash } from "node:crypto";
import { pool } from "@workspace/db";
import type { LibraryBook } from "./books-import";
import { coverFromPublisherPage, publisherCoverPages, publisherRedirect } from "./publisher-cover-data";

let initialized: Promise<void> | undefined;
let reservation: Promise<void> = Promise.resolve();
let nextRequest = 0;
const pending = new Map<string, Promise<string | null>>();
async function fetchPage(address: string): Promise<string | null> {
  const slot = reservation.then(async () => {
    if (nextRequest > Date.now()) await new Promise((resolve) => setTimeout(resolve, nextRequest - Date.now()));
    nextRequest = Date.now() + 1100;
  });
  reservation = slot.catch(() => undefined);
  await slot;
  let current = address;
  let response: Response | undefined;
  for (let hop = 0; hop < 4; hop++) {
    response = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(15_000),
      headers: { Accept: "text/html", "User-Agent": "MediaHub/1.0 (https://media.emmyzettergren.se)" } });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const next = publisherRedirect(address, response.headers.get("location") ?? "");
    if (!next || next === current) return null;
    current = next;
  }
  if (!response) return null;
  if (response.status === 403 || response.status === 429) throw new Error("Publisher temporarily unavailable");
  if (!response.ok) return null;
  if (!response.headers.get("content-type")?.includes("text/html")) return null;
  const body = await response.text();
  return body.length <= 8_000_000 ? body : null;
}
export function discoverPublisherCover(book: LibraryBook, publishers: string[]): Promise<string | null> {
  const pages = publisherCoverPages(book, publishers);
  if (!pages.length) return Promise.resolve(null);
  const key = createHash("sha256").update(JSON.stringify([2, pages])).digest("hex");
  const existing = pending.get(key);
  if (existing) return existing;
  const task = (async () => {
    await (initialized ??= pool.query(`CREATE TABLE IF NOT EXISTS book_cover_cache (
      key text PRIMARY KEY, url text, checked_at timestamptz NOT NULL DEFAULT now())`).then(() => undefined)
      .catch((error) => { initialized = undefined; throw error; }));
    const cached = await pool.query<{ url: string | null }>(`SELECT url FROM book_cover_cache WHERE key = $1
      AND checked_at > now() - CASE WHEN url IS NULL THEN interval '15 minutes' ELSE interval '30 days' END`, [key]);
    if (cached.rows.length) return cached.rows[0].url;
    let url: string | null = null;
    try {
      for (const page of pages) {
        const html = await fetchPage(page.url);
        url = html ? coverFromPublisherPage(html, page) : null;
        if (url) break;
      }
    } catch { /* Cache a short-lived miss to avoid hammering an unavailable publisher. */ }
    await pool.query(`INSERT INTO book_cover_cache (key, url) VALUES ($1, $2) ON CONFLICT (key)
      DO UPDATE SET url = EXCLUDED.url, checked_at = now()`, [key, url]);
    return url;
  })().finally(() => { pending.delete(key); });
  pending.set(key, task);
  return task;
}
