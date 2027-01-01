import { mergeCatalogResults, parseCatalogBooks, parseLibrisBooks, type CatalogBook } from "./book-search-data";
import { openLibraryRequest } from "./open-library-request";

const TTL = 10 * 60_000;
const PAGE_SIZE = 12;
const searches = new Map<string, { expires: number; data: ReturnType<typeof mergeCatalogResults> }>();
const candidates = new Map<string, { expires: number; book: CatalogBook }>();

function remember(data: ReturnType<typeof mergeCatalogResults>) {
  for (const book of data.books) candidates.set(book.workId, { expires: Date.now() + TTL, book });
  while (candidates.size > 600) candidates.delete(candidates.keys().next().value!);
  return data;
}

async function searchLibris(term: string, page: number) {
  const safe = term.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim();
  const books: CatalogBook[] = [];
  const seen = new Set<string>();
  let total = 0;
  let start = 1;
  for (let attempt = 0; attempt < 4 && books.length < page * PAGE_SIZE; attempt += 1) {
    const url = new URL("https://libris.kb.se/xsearch");
    url.searchParams.set("query", safe);
    url.searchParams.set("format", "json");
    url.searchParams.set("n", "40");
    url.searchParams.set("start", String(start));
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "MediaHub/1.0 (https://media.emmyzettergren.se)" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Libris returned HTTP ${response.status}.`);
    const parsed = parseLibrisBooks(await response.json());
    total = parsed.total;
    for (const book of parsed.books) {
      if (seen.has(book.workId)) continue;
      seen.add(book.workId);
      books.push(book);
    }
    if (start + 40 > total) break;
    start += 40;
  }
  return { books: books.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total };
}

async function searchOpenLibrary(term: string, page: number) {
  const url = new URL("https://openlibrary.org/search.json");
  url.searchParams.set("q", term);
  url.searchParams.set("fields", "key,title,author_name,first_publish_year,cover_i");
  url.searchParams.set("limit", String(PAGE_SIZE));
  url.searchParams.set("page", String(page));
  return parseCatalogBooks(await openLibraryRequest(url));
}

export async function searchBooks(term: string, page: number) {
  const cacheKey = JSON.stringify([term.toLocaleLowerCase("sv-SE"), page]);
  const cached = searches.get(cacheKey);
  if (cached && cached.expires > Date.now()) return remember(cached.data);
  const [libris, openLibrary] = await Promise.allSettled([searchLibris(term, page), searchOpenLibrary(term, page)]);
  const data = remember(mergeCatalogResults(
    libris.status === "fulfilled" ? libris.value : null,
    openLibrary.status === "fulfilled" ? openLibrary.value : null,
  ));
  searches.set(cacheKey, { expires: Date.now() + TTL, data });
  while (searches.size > 50) searches.delete(searches.keys().next().value!);
  return data;
}

export function searchedBook(workId: string): CatalogBook | null {
  const cached = candidates.get(workId);
  return cached && cached.expires > Date.now() ? cached.book : null;
}
