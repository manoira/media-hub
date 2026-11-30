import { createHash } from "node:crypto";
import type { LibraryBook } from "./books-import";
import { canonicalIsbn } from "./open-library-data";

type Row = Record<string, unknown>;
export class LibrisDataError extends Error {}
const obj = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
const list = (value: unknown): unknown[] => value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
const text = (value: unknown): string => typeof value === "string" ? value.trim() : "";
const strings = (value: unknown): string[] => list(value).map(text).filter(Boolean);
const norm = (value: string) => value.normalize("NFKC").toLocaleLowerCase("sv-SE").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const titleKey = (value: string) => norm(value.replace(/\s*\([^)]*(?:#\d|edition|utgåva)[^)]*\)\s*$/i, "").split(/\s*:\s*/)[0]);
const authorKey = (value: string) => norm(value.replace(/,?\s*\d{4}\s*-\s*\d{0,4}/g, "")).split(" ").filter(Boolean).sort().join(" ");
export type LibrisMetadata = {
  title: string; authors: string[]; publishers: string[]; publishDate: string; year: number | null;
  pages: number | null; description: string; subjects: string[]; language: string[];
  isbns: string[]; coverUrl: string | null; url: string; match: "isbn" | "title-author";
};
export type LibrisHit = { id: string; title: string; authors: string[]; isbns: string[]; publishers: string[]; dates: string[] };
export function librisSignature(book: LibraryBook) {
  return createHash("sha256").update(JSON.stringify([book.title, book.author, book.isbns])).digest("hex");
}
export function parseLibrisHits(payload: unknown): LibrisHit[] {
  const root = obj(obj(payload).xsearch);
  if (!Number.isFinite(Number(root.records))) throw new Error("Invalid Libris response");
  return list(root.list).flatMap((value) => {
    const row = obj(value);
    const id = text(row.identifier).match(/^https?:\/\/libris\.kb\.se\/bib\/([a-zA-Z0-9]+)$/)?.[1];
    if (!id || !text(row.title)) return [];
    return [{ id, title: text(row.title), authors: strings(row.creator).flatMap((name) => name.split(/\s+;\s+/)),
      isbns: strings(row.isbn).map(canonicalIsbn).filter((isbn): isbn is string => Boolean(isbn)),
      publishers: strings(row.publisher), dates: strings(row.date) }];
  });
}
export function chooseLibrisHit(book: LibraryBook, hits: LibrisHit[]): { hit: LibrisHit; match: LibrisMetadata["match"] } | null {
  const isbns = book.isbns.map(canonicalIsbn).filter(Boolean);
  const sameTitle = (hit: LibrisHit) => titleKey(book.title) === titleKey(hit.title);
  const sameAuthor = (hit: LibrisHit) => Boolean(book.author.trim()) && hit.authors.some((name) => authorKey(name) === authorKey(book.author));
  const exact = hits.filter((hit) => hit.isbns.some((isbn) => isbns.includes(isbn)) && (sameTitle(hit) || sameAuthor(hit)));
  if (exact.length) return { hit: exact[0], match: "isbn" };
  const fallback = hits.filter((hit) => sameTitle(hit) && sameAuthor(hit));
  return fallback.length === 1 ? { hit: fallback[0], match: "title-author" } : null;
}
export function parseLibrisRecord(payload: unknown, hit: LibrisHit, match: LibrisMetadata["match"]): LibrisMetadata {
  const nodes = new Map<string, Row>();
  function collect(value: unknown, depth = 0) {
    if (depth > 8) return;
    const node = obj(value);
    if (text(node["@id"])) nodes.set(text(node["@id"]), node);
    for (const child of list(node["@graph"])) collect(child, depth + 1);
  }
  collect(payload);
  const resolve = (value: unknown) => nodes.get(text(obj(value)["@id"])) ?? obj(value);
  const record = nodes.get(`https://libris.kb.se/${hit.id}`) ?? nodes.get(`http://libris.kb.se/${hit.id}`)
    ?? list(obj(payload)["@graph"]).map(obj).find((node) => node["@type"] === "Record" && node.mainEntity);
  const instance = resolve(record?.mainEntity);
  if (!record || !/^https?:\/\/libris\.kb\.se\/[a-zA-Z0-9]+$/.test(text(record["@id"])) || !text(instance["@id"])) throw new LibrisDataError("Invalid Libris record");
  const work = resolve(instance.instanceOf);
  const labels = (value: unknown) => list(value).flatMap((item) => {
    if (typeof item === "string") return [item];
    const node = resolve(item);
    return strings(node.prefLabel).concat(strings(node.label));
  }).filter(Boolean);
  const title = obj(list(instance.hasTitle)[0]);
  const authors = list(work.contribution).filter((value) => text(obj(value)["@type"]) === "PrimaryContribution").map((value) => {
    const agent = resolve(obj(value).agent);
    return [text(agent.givenName), text(agent.familyName)].filter(Boolean).join(" ") || text(agent.name) || labels(agent)[0] || "";
  }).filter(Boolean);
  const publication = list(instance.publication).map(obj);
  const date = publication.flatMap((value) => strings(value.year).concat(strings(value.date)))[0] ?? hit.dates[0] ?? "";
  const coverUrl = list(instance.image).map((value) => text(obj(value)["@id"]))
    .find((url) => /^https:\/\/libris\.kb\.se\/dataset\/images\/[a-zA-Z0-9._-]+\.(?:jpg|png|webp)$/i.test(url)) ?? null;
  const extent = labels(instance.extent).join(" ");
  const pages = extent.match(/\b(\d{1,5})\s*(?:sidor|s\.|pages)/i)?.[1];
  const isbns = list(instance.identifiedBy).filter((value) => text(obj(value)["@type"]) === "ISBN")
    .map((value) => canonicalIsbn(text(obj(value).value))).filter((isbn): isbn is string => Boolean(isbn));
  if (match === "isbn" && !isbns.some((isbn) => hit.isbns.includes(isbn))) throw new LibrisDataError("Libris edition mismatch");
  return { title: text(title.mainTitle) || hit.title, authors: authors.length ? authors : hit.authors.map((name) => {
      const clean = name.replace(/,?\s*\d{4}\s*-\s*\d{0,4}/g, "");
      const parts = clean.split(",").map((part) => part.trim()); return parts.length === 2 ? `${parts[1]} ${parts[0]}` : clean;
    }), publishers: match === "isbn" ? (publication.flatMap((value) => labels(value.agent)).length ? publication.flatMap((value) => labels(value.agent)) : hit.publishers) : [],
    publishDate: match === "isbn" ? date : "", year: match === "isbn" ? Number(date.match(/\b\d{4}\b/)?.[0]) || null : null,
    pages: match === "isbn" && pages ? Number(pages) : null,
    description: labels(instance.summary).concat(labels(work.summary)).join("\n\n").slice(0, 16000),
    subjects: [...new Set(labels(work.subject))].slice(0, 40),
    language: list(work.language).map((value) => text(obj(value)["@id"]).split("/").pop() ?? "").filter(Boolean),
    isbns: match === "isbn" ? isbns : [], coverUrl, url: text(record["@id"]).replace(/^http:/, "https:"), match };
}
export function supplementMetadata<T extends { coverUrl: string | null; authors: string[]; publishers: string[]; publishDate: string; pages: number | null; url: string }>(primary: T | null, extra: LibrisMetadata | undefined) {
  if (!extra) return primary;
  if (!primary) return extra;
  return { ...extra, ...primary, coverUrl: primary.coverUrl || extra.coverUrl,
    coverUrls: [...new Set([primary.coverUrl, extra.coverUrl].filter((url): url is string => Boolean(url)))],
    authors: primary.authors.length ? primary.authors : extra.authors,
    publishers: primary.publishers.length ? primary.publishers : extra.publishers,
    publishDate: primary.publishDate || extra.publishDate, pages: primary.pages ?? extra.pages,
    description: ("description" in primary && primary.description) || extra.description,
    year: ("year" in primary && primary.year) || extra.year,
    subjects: ("subjects" in primary && Array.isArray(primary.subjects) && primary.subjects.length) ? primary.subjects : extra.subjects,
    librisUrl: extra.url };
}
