import { integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** Netflix extension run reports. Separate from watchlist and episode progress. */
export const netflixSyncRunsTable = pgTable("netflix_sync_runs", {
  id: uuid("id").primaryKey(),
  profileName: text("profile_name").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  state: text("state").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
  loadedRows: integer("loaded_rows"),
  coverage: text("coverage"),
  error: text("error"),
  entries: jsonb("entries").notNull(),
});
