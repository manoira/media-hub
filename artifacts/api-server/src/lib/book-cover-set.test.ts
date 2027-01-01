import test from "node:test";
import assert from "node:assert/strict";
import { CoverSetError, isBlockedAddress, parsePublicImageUrl, sniffCoverImage, validateCoverBytes } from "./book-cover-set";

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 40 }, () => 0)]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array.from({ length: 40 }, () => 0)]);
const gif = Buffer.from("GIF89a" + "0".repeat(40));
const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBP"), Buffer.alloc(32)]);

test("cover bytes must be a supported image under the size cap", () => {
  assert.equal(sniffCoverImage(jpeg), "image/jpeg");
  assert.equal(sniffCoverImage(png), "image/png");
  assert.equal(sniffCoverImage(gif), "image/gif");
  assert.equal(sniffCoverImage(webp), "image/webp");
  assert.equal(validateCoverBytes(jpeg).contentType, "image/jpeg");
  assert.throws(() => validateCoverBytes(Buffer.from("<svg></svg>................")), CoverSetError);
  assert.throws(() => validateCoverBytes(Buffer.alloc(2_000_001, 0xff)), (error: unknown) => error instanceof CoverSetError && error.status === 413);
});

test("cover URLs must be public http(s) links", () => {
  assert.equal(parsePublicImageUrl("https://covers.openlibrary.org/b/id/1-M.jpg").hostname, "covers.openlibrary.org");
  assert.throws(() => parsePublicImageUrl("javascript:alert(1)"), CoverSetError);
  assert.throws(() => parsePublicImageUrl("file:///tmp/cover.jpg"), CoverSetError);
  assert.throws(() => parsePublicImageUrl("https://user:pass@example.com/cover.jpg"), CoverSetError);
  assert.throws(() => parsePublicImageUrl("http://localhost/cover.jpg"), CoverSetError);
  assert.throws(() => parsePublicImageUrl("http://127.0.0.1/cover.jpg"), CoverSetError);
  assert.throws(() => parsePublicImageUrl("http://192.168.1.10/cover.jpg"), CoverSetError);
  assert.throws(() => parsePublicImageUrl("not a url"), CoverSetError);
  assert.equal(isBlockedAddress("10.0.0.1"), true);
  assert.equal(isBlockedAddress("8.8.8.8"), false);
});
