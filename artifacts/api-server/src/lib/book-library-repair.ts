import { pool } from "@workspace/db";
import { deduplicateVerifiedBooks } from "./book-deduplication";
import type { LibraryBook } from "./books-import";

const REPAIR_KEY = "same-title-and-author-v1";

export async function repairBookLibrary() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(735281, 1)");
    const table = await client.query<{ present: boolean }>("SELECT to_regclass('book_library') IS NOT NULL AS present");
    if (!table.rows[0]?.present) {
      await client.query("COMMIT");
      return { applied: false };
    }
    await client.query(`CREATE TABLE IF NOT EXISTS book_library_repairs (
      key text PRIMARY KEY,
      snapshot jsonb NOT NULL,
      summary jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    const completed = await client.query("SELECT key FROM book_library_repairs WHERE key = $1", [REPAIR_KEY]);
    if (completed.rowCount) {
      await client.query("COMMIT");
      return { applied: false };
    }

    const current = await client.query<{ id: string; document: LibraryBook }>("SELECT id, document FROM book_library ORDER BY id FOR UPDATE");
    const repaired = deduplicateVerifiedBooks(current.rows.map(({ document }) => document));
    const removedIds = repaired.merges.flatMap((merge) => merge.removedIds);
    const summary = { before: current.rows.length, after: repaired.books.length, merged: removedIds.length };
    // The original catalog and changes commit together, making this repair recoverable.
    await client.query("INSERT INTO book_library_repairs (key, snapshot, summary) VALUES ($1, $2::jsonb, $3::jsonb)",
      [REPAIR_KEY, JSON.stringify(current.rows), JSON.stringify(summary)]);
    const changedIds = new Set(repaired.merges.map((merge) => merge.keepId));
    for (const book of repaired.books) {
      if (!changedIds.has(book.id)) continue;
      await client.query("UPDATE book_library SET document = $2::jsonb, updated_at = now() WHERE id = $1",
        [book.id, JSON.stringify(book)]);
    }
    if (removedIds.length) await client.query("DELETE FROM book_library WHERE id = ANY($1::text[])", [removedIds]);
    await client.query("COMMIT");
    return { applied: true, ...summary };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
