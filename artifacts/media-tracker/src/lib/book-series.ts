import type { BookSeries, LibraryBookCard } from "@/components/book-cover";

export function bookSeries(book: { series?: BookSeries | BookSeries[] | null }) {
  const value = book.series;
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.filter((item) => item.id && item.name).sort((a, b) => a.name.localeCompare(b.name, "sv"));
}

export function seriesNameKey(name: string) {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("sv");
}

export function librarySeries(library: LibraryBookCard[]) {
  const byId = new Map<string, BookSeries>();
  for (const book of library) {
    for (const entry of bookSeries(book)) byId.set(entry.id, entry);
  }
  const byName = new Map<string, BookSeries>();
  for (const entry of [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "sv") || a.id.localeCompare(b.id))) {
    const key = seriesNameKey(entry.name);
    if (!byName.has(key)) byName.set(key, entry);
  }
  return [...byName.values()];
}

export function booksInSeriesName(library: LibraryBookCard[], name: string) {
  const key = seriesNameKey(name);
  return library.filter((item) => bookSeries(item).some((series) => seriesNameKey(series.name) === key)).sort((a, b) => {
    const orderA = seriesOrderForBook(a, name);
    const orderB = seriesOrderForBook(b, name);
    if (orderA != null && orderB != null && orderA !== orderB) return orderA - orderB;
    if (orderA != null && orderB == null) return -1;
    if (orderA == null && orderB != null) return 1;
    return a.title.localeCompare(b.title, "sv");
  });
}

export function seriesOrderForBook(book: LibraryBookCard, name: string) {
  const key = seriesNameKey(name);
  return bookSeries(book).find((series) => seriesNameKey(series.name) === key)?.order ?? null;
}

export function bookSeriesCaption(book: LibraryBookCard) {
  const seen = new Set<string>();
  return bookSeries(book).flatMap((entry) => {
    const key = seriesNameKey(entry.name);
    if (seen.has(key)) return [];
    seen.add(key);
    return [entry.order == null ? entry.name : `${entry.name} # ${entry.order}`];
  }).join(", ");
}
