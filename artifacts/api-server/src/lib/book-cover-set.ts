import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { pool } from "@workspace/db";
import { initializeCoverCache } from "./book-cover-fill";

export const MAX_COVER_BYTES = 2_000_000;
export const MIN_COVER_BYTES = 32;
const MAX_URL_LENGTH = 2000;
const MAX_REDIRECTS = 3;
const USER_AGENT = "MediaHub/1.0 (https://media.emmyzettergren.se)";

export class CoverSetError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export function sniffCoverImage(image: Buffer): string | null {
  if (image.length >= 3 && image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff) return "image/jpeg";
  if (image.length >= 8 && image[0] === 0x89 && image[1] === 0x50 && image[2] === 0x4e && image[3] === 0x47
    && image[4] === 0x0d && image[5] === 0x0a && image[6] === 0x1a && image[7] === 0x0a) return "image/png";
  if (image.length >= 6 && image.subarray(0, 6).toString("ascii") === "GIF87a") return "image/gif";
  if (image.length >= 6 && image.subarray(0, 6).toString("ascii") === "GIF89a") return "image/gif";
  if (image.length >= 12 && image.subarray(0, 4).toString("ascii") === "RIFF" && image.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  return null;
}

export function validateCoverBytes(image: Buffer, declaredType?: string | null): { contentType: string; image: Buffer } {
  if (!Buffer.isBuffer(image) || image.length < MIN_COVER_BYTES) {
    throw new CoverSetError("Choose a JPEG, PNG, WebP, or GIF image.");
  }
  if (image.length > MAX_COVER_BYTES) {
    throw new CoverSetError("Choose an image smaller than 2 MB.", 413);
  }
  const sniffed = sniffCoverImage(image);
  if (!sniffed) throw new CoverSetError("Choose a JPEG, PNG, WebP, or GIF image.");
  const declared = declaredType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (declared && declared !== "application/octet-stream" && !ALLOWED_TYPES.has(declared) && !declared.startsWith("image/")) {
    throw new CoverSetError("Choose a JPEG, PNG, WebP, or GIF image.");
  }
  return { contentType: sniffed, image };
}

function ipv4FromMapped(ip: string): string {
  return ip.toLowerCase().startsWith("::ffff:") ? ip.slice(7) : ip;
}

export function isBlockedAddress(ip: string): boolean {
  const value = ipv4FromMapped(ip.trim().toLowerCase());
  if (value === "::1" || value === "0.0.0.0" || value === "::") return true;
  if (isIP(value) === 4) {
    const parts = value.split(".").map(Number);
    const [a, b] = parts;
    if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
    if (a === 0 || a === 10 || a === 127 || a === 255) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && b === 0 && parts[2] === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    return false;
  }
  if (isIP(value) === 6) {
    return value === "::1" || value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe80") || value.startsWith("ff");
  }
  return true;
}

function hostnameBlocked(hostname: string): boolean {
  const host = hostname.replace(/\.$/, "").toLowerCase();
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host === "metadata.google.internal") return true;
  if (isIP(host) && isBlockedAddress(host)) return true;
  return false;
}

export function parsePublicImageUrl(value: string): URL {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) throw new CoverSetError("Enter a valid image URL.");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new CoverSetError("Enter a valid image URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new CoverSetError("Use an http or https image URL.");
  if (url.username || url.password) throw new CoverSetError("Enter a valid image URL.");
  if (hostnameBlocked(url.hostname)) throw new CoverSetError("That image URL is not allowed.");
  return url;
}

async function assertPublicHost(url: URL): Promise<void> {
  if (hostnameBlocked(url.hostname)) throw new CoverSetError("That image URL is not allowed.");
  if (isIP(url.hostname)) {
    if (isBlockedAddress(url.hostname)) throw new CoverSetError("That image URL is not allowed.");
    return;
  }
  let records: { address: string }[];
  try {
    records = await lookup(url.hostname, { all: true });
  } catch {
    throw new CoverSetError("The image URL could not be reached.");
  }
  if (!records.length || records.some((record) => isBlockedAddress(record.address))) {
    throw new CoverSetError("That image URL is not allowed.");
  }
}

export async function fetchCoverFromUrl(value: string): Promise<{ contentType: string; image: Buffer }> {
  let current = parsePublicImageUrl(value);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicHost(current);
    let response: Response;
    try {
      response = await fetch(current, {
        redirect: "manual",
        headers: { Accept: "image/jpeg,image/png,image/webp,image/gif,image/*;q=0.8", "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new CoverSetError("The image URL could not be reached.");
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || hop === MAX_REDIRECTS) throw new CoverSetError("The image URL could not be reached.");
      try {
        current = parsePublicImageUrl(new URL(location, current).href);
      } catch (error) {
        if (error instanceof CoverSetError) throw error;
        throw new CoverSetError("The image URL could not be reached.");
      }
      continue;
    }
    if (!response.ok) throw new CoverSetError("The image URL did not return an image.");
    const declaredLength = Number(response.headers.get("content-length") ?? "");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_COVER_BYTES) {
      throw new CoverSetError("Choose an image smaller than 2 MB.", 413);
    }
    const image = Buffer.from(await response.arrayBuffer());
    return validateCoverBytes(image, response.headers.get("content-type"));
  }
  throw new CoverSetError("The image URL could not be reached.");
}

export async function bookExists(bookId: string): Promise<boolean> {
  const table = await pool.query<{ present: boolean }>("SELECT to_regclass('book_library') IS NOT NULL AS present");
  if (!table.rows[0]?.present) return false;
  const found = await pool.query("SELECT 1 FROM book_library WHERE id = $1", [bookId]);
  return (found.rowCount ?? 0) > 0;
}

export async function saveUserCover(
  bookId: string,
  source: "user-url" | "user-upload",
  contentType: string,
  image: Buffer,
): Promise<string> {
  await initializeCoverCache();
  const saved = await pool.query<{ checked_at: Date }>(
    `INSERT INTO book_cover_images (book_id, status, source, content_type, image, checked_at, retry_after)
     VALUES ($1, 'matched', $2, $3, $4, now(), NULL)
     ON CONFLICT (book_id) DO UPDATE SET status = 'matched', source = EXCLUDED.source,
     content_type = EXCLUDED.content_type, image = EXCLUDED.image, checked_at = now(), retry_after = NULL
     RETURNING checked_at`,
    [bookId, source, contentType, image],
  );
  const version = saved.rows[0]?.checked_at ? new Date(saved.rows[0].checked_at).getTime() : Date.now();
  return `/api/books/${encodeURIComponent(bookId)}/cover?v=${version}`;
}
