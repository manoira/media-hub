import { parseCatalogBooks, type CatalogBook } from "./book-search-data";
import { openLibraryRequest } from "./open-library-request";

const TTL = 10 * 60_000;
const searches = new Map<string, { expires: number; data: ReturnType<typeof parseCatalogBooks> }>();
const candidates = new Map<string, { expires: number; book: CatalogBook }>();

export async function searchBooks(term: string, page: number) {
  const cacheKey = JSON.stringify([term.toLocaleLowerCase(), page]);
  const cached = searches.get(cacheKey);
  if (cached && cached.expires > Date.now()) {
    for (const book of cached.data.books) candidates.set(book.workId, { expires: Date.now() + TTL, book });
    return cached.data;
  }
  const url = new URL("https://openlibrary.org/search.json");
  url.searchParams.set("q", term);
  url.searchParams.set("fields", "key,title,author_name,first_publish_year,cover_i");
  url.searchParams.set("limit", "12");
  url.searchParams.set("page", String(page));
  url.searchParams.set("lang", "sv");
  const data = parseCatalogBooks(await openLibraryRequest(url));
  searches.set(cacheKey, { expires: Date.now() + TTL, data });
  for (const book of data.books) candidates.set(book.workId, { expires: Date.now() + TTL, book });
  while (searches.size > 50) searches.delete(searches.keys().next().value!);
  while (candidates.size > 600) candidates.delete(candidates.keys().next().value!);
  return data;
}

export function searchedBook(workId: string): CatalogBook | null {
  const cached = candidates.get(workId);
  return cached && cached.expires > Date.now() ? cached.book : null;
}
