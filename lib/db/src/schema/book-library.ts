import { customType, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() { return "bytea"; },
});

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

export const bookLibrisTable = pgTable("book_libris", {
  bookId: text("book_id").primaryKey(),
  signature: text("signature").notNull(),
  status: text("status").notNull(),
  metadata: jsonb("metadata"),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});
export const bookMetadataJobsTable = pgTable("book_metadata_jobs", {
  key: text("key").primaryKey(), token: text("token").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const bookCoverCacheTable = pgTable("book_cover_cache", {
  key: text("key").primaryKey(), url: text("url"),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bookCoverImagesTable = pgTable("book_cover_images", {
  bookId: text("book_id").primaryKey(),
  status: text("status").notNull(),
  source: text("source"),
  contentType: text("content_type"),
  image: bytea("image"),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
  retryAfter: timestamp("retry_after", { withTimezone: true }),
});
