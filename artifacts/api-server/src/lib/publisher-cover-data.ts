import type { LibraryBook } from "./books-import";
import { canonicalIsbn } from "./open-library-data";

export type CoverPage = { url: string; isbn: string; imageHosts: string[] };
export function publisherRedirect(from: string, location: string): string | null {
  try {
    const original = new URL(from), target = new URL(location, original);
    return target.protocol === "https:" && !target.port && !target.username && !target.password &&
      target.hostname.replace(/^www\./, "") === original.hostname.replace(/^www\./, "") ? target.href : null;
  } catch { return null; }
}
export function publisherCoverPages(book: LibraryBook, extraPublishers: string[] = []): CoverPage[] {
  const publishers = [...extraPublishers, ...book.goodreads.map((row) => row.Publisher ?? "")].join(" ");
  const isbns = [...new Set(book.isbns.map(canonicalIsbn).filter((value): value is string => Boolean(value)))].slice(0, 2);
  const title = book.title.replace(/\s*\([^)]*\)\s*$/, "").split(/\s*:\s*/)[0];
  const slug = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 160);
  if (!slug || !isbns.length) return [];
  if (/norstedts/i.test(publishers)) return isbns.map((isbn) => ({
    url: `https://www.norstedts.se/bok/${isbn}/${slug}`, isbn, imageHosts: ["images.norstedts.se"],
  }));
  if (/piratförlaget|piratforlaget/i.test(publishers) && !/lilla pirat/i.test(publishers)) return isbns.flatMap((isbn) =>
    [`${slug}-inbunden`, `${slug}-pocket`, slug].map((path) => ({
      url: `https://piratforlaget.se/bocker/${path}/`, isbn, imageHosts: ["piratforlaget.se", "www.piratforlaget.se"],
    })));
  return [];
}
const decode = (value: string) => value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
export function coverFromPublisherPage(html: string, page: CoverPage): string | null {
  // The trusted publisher page must explicitly contain the requested edition ISBN.
  if (!new RegExp(`(?<!\\d)${page.isbn}(?!\\d)`).test(html)) return null;
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = new Map([...match[0].matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map((attr) => [attr[1].toLowerCase(), attr[2]]));
    if (!["og:image", "og:image:secure_url"].includes(attributes.get("property") ?? "")) continue;
    try {
      const url = new URL(decode(attributes.get("content") ?? ""));
      if (url.protocol !== "https:" || url.port || url.username || url.password || !page.imageHosts.includes(url.hostname)) continue;
      if (url.hostname.endsWith("piratforlaget.se") && !url.pathname.startsWith("/wp-content/uploads/") && !url.pathname.startsWith("/app/uploads/")) continue;
      return url.href;
    } catch { /* Ignore malformed image metadata. */ }
  }
  return null;
}
