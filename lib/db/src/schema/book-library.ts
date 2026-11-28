import { integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const bookLibraryTable = pgTable("book_library", {
  id: text("id").primaryKey(),
  document: jsonb("document").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bookLibraryRepairsTable = pgTable("book_library_repairs", {
  key: text("key").primaryKey(),
  snapshot: jsonb("snapshot").notNull(),
  summary: jsonb("summary").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bookOpenLibraryTable = pgTable("book_open_library", {
  isbn: text("isbn").primaryKey(),
  status: text("status").notNull(),
  metadata: jsonb("metadata"),
  attempts: integer("attempts").notNull().default(0),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  retryAfter: timestamp("retry_after", { withTimezone: true }),
});
