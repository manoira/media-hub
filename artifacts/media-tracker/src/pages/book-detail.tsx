import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "wouter";
import { BookCover, BookCoverWithStatus, bookAuthor, bookHasCover, bookLibraryKey, ownedFormatLabels, readBookResponse, useUpdateBook, type BookDetailsPatch, type BookPatch, type BookSeries, type LibraryBookCard, type OwnedFormat, type ReadingFormat } from "@/components/book-cover";
import { authorBooksHref } from "@/lib/book-filters";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const MAX_COVER_BYTES = 2_000_000;
const COVER_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

async function readCoverSave(response: Response): Promise<{ coverUrl: string }> {
  if (response.status === 413) throw new Error("Choose an image smaller than 2 MB.");
  return readBookResponse<{ coverUrl: string }>(response);
}

const formats: { value: ReadingFormat; label: string }[] = [
  { value: "physical", label: "Fysiskt" },
  { value: "digital", label: "Digitalt" },
  { value: "audio", label: "Lyssnat" },
];

function joined(values: string[] | undefined) {
  return values?.filter(Boolean).join(", ") ?? "";
}

function tagKey(value: string) {
  return value.trim().toLocaleLowerCase("sv");
}

function TagEditor({ tags, library = [], onChange }: { tags: string[]; library?: LibraryBookCard[]; onChange: (tags: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [rename, setRename] = useState("");
  const [notice, setNotice] = useState("");
  const editClosed = useRef(false);
  const existing = [...new Map(library.flatMap((item) => item.tags).map((tag) => [tagKey(tag), tag.trim()] as const)).values()]
    .sort((a, b) => a.localeCompare(b, "sv"));
  const onThisBook = new Set(tags.map(tagKey));
  const term = tagKey(draft);
  const visible = term ? existing.filter((tag) => tagKey(tag).startsWith(term)) : [];

  function save(next: string[]) {
    setEditing(null);
    onChange(next);
  }

  function addTag(raw: string) {
    const trimmed = raw.trim().replace(/\s+/g, " ");
    if (!trimmed) return;
    const canonical = existing.find((tag) => tagKey(tag) === tagKey(trimmed)) ?? trimmed;
    if (onThisBook.has(tagKey(canonical))) {
      setDraft("");
      setNotice(`${canonical} is already on this book.`);
      return;
    }
    setNotice("");
    setDraft("");
    save([...tags, canonical]);
  }

  function startEdit(tag: string) {
    editClosed.current = false;
    setEditing(tag);
    setRename(tag);
    setNotice("");
  }

  function commitRename(tag: string) {
    if (editClosed.current || editing !== tag) return;
    editClosed.current = true;
    const trimmed = rename.trim().replace(/\s+/g, " ");
    if (!trimmed) {
      setNotice("");
      save(tags.filter((item) => item !== tag));
      return;
    }
    if (tagKey(trimmed) === tagKey(tag)) {
      setEditing(null);
      return;
    }
    const canonical = existing.find((item) => tagKey(item) === tagKey(trimmed)) ?? trimmed;
    if (tags.some((item) => item !== tag && tagKey(item) === tagKey(canonical))) {
      setNotice(`${canonical} is already on this book.`);
      setEditing(null);
      return;
    }
    setNotice("");
    save(tags.map((item) => item === tag ? canonical : item));
  }

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium">Tags</h2>
      <ul className="flex flex-wrap gap-2">
        {tags.map((tag) => <li key={tag}>
          {editing === tag ? <input autoFocus className="w-28 rounded border bg-transparent px-1.5 py-0.5 text-xs outline-none" value={rename} aria-label={`Edit ${tag}`}
            onChange={(event) => setRename(event.target.value)}
            onBlur={() => commitRename(tag)}
            onKeyDown={(event) => {
              if (event.key === "Enter") { event.preventDefault(); commitRename(tag); }
              if (event.key === "Escape") { editClosed.current = true; setEditing(null); }
            }} /> : <button type="button" className="rounded border px-1.5 py-0.5 text-xs hover:bg-muted" onClick={() => startEdit(tag)}>{tag}</button>}
        </li>)}
      </ul>
      {editing && <p className="text-xs text-muted-foreground">Clear the field to remove the tag.</p>}
      <div className="flex gap-2">
        <Input aria-label="New tag" value={draft} onChange={(event) => { setDraft(event.target.value); setNotice(""); }}
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addTag(draft); } }}
          placeholder="Add a tag" />
        <Button type="button" variant="outline" onClick={() => addTag(draft)}>Add</Button>
      </div>
      {visible.length > 0 && <div className="space-y-2">
        <p className="text-xs text-muted-foreground">Existing tags</p>
        <ul aria-label="Existing tags" className="flex max-h-32 flex-wrap gap-1 overflow-auto">
          {visible.map((tag) => {
            const added = tags.find((item) => tagKey(item) === tagKey(tag));
            return <li key={tagKey(tag)}>
              <button type="button" aria-label={added ? `Edit ${added}` : `Add ${tag}`}
                onClick={() => added ? startEdit(added) : addTag(tag)}
                className={`rounded border px-1.5 py-0.5 text-xs hover:bg-muted ${added ? "bg-muted" : ""}`}>
                {tag}
              </button>
            </li>;
          })}
        </ul>
      </div>}
      {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
    </section>
  );
}

function splitList(value: string) {
  return value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
}

function splitIsbns(value: string) {
  return value.split(/\r?\n|,/).map((item) => item.trim()).filter(Boolean);
}

function joinedLines(values: string[] | undefined) {
  return values?.filter(Boolean).join("\n") ?? "";
}

function bookSeries(book: { series?: BookSeries | BookSeries[] | null }) {
  const value = book.series;
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.filter((item) => item.id && item.name).sort((a, b) => a.name.localeCompare(b.name, "sv"));
}

function seriesOrderText(order: number | null | undefined) {
  return order == null ? "" : String(order);
}

function normalizedSeriesOrder(value: string) {
  return value.trim().replace(",", ".");
}

function validSeriesOrder(value: string) {
  const order = normalizedSeriesOrder(value);
  if (!order) return true;
  if (!/^\d+(?:\.\d{1,2})?$/.test(order)) return false;
  const number = Number(order);
  return Number.isFinite(number) && number >= 0 && number <= 9999;
}

function seriesLabel(entry: BookSeries) {
  return entry.order == null ? entry.name : `${entry.name} # ${entry.order}`;
}

function seriesNameKey(name: string) {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("sv");
}

function librarySeries(library: LibraryBookCard[]) {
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

function findLibrarySeries(library: LibraryBookCard[], name: string) {
  const key = seriesNameKey(name);
  if (!key) return null;
  return librarySeries(library).find((entry) => seriesNameKey(entry.name) === key) ?? null;
}

function seriesNameTaken(library: LibraryBookCard[], name: string, seriesId?: string) {
  const key = seriesNameKey(name);
  return librarySeries(library).some((entry) => seriesNameKey(entry.name) === key && entry.id !== seriesId);
}

function seriesMemberIds(library: LibraryBookCard[], seriesId: string) {
  return library.filter((item) => bookSeries(item).some((series) => series.id === seriesId)).map((item) => item.id);
}

function booksInSeriesName(library: LibraryBookCard[], name: string) {
  const key = seriesNameKey(name);
  return library.filter((item) => bookSeries(item).some((series) => seriesNameKey(series.name) === key)).sort((a, b) => {
    const orderA = bookSeries(a).find((series) => seriesNameKey(series.name) === key)?.order;
    const orderB = bookSeries(b).find((series) => seriesNameKey(series.name) === key)?.order;
    if (orderA != null && orderB != null && orderA !== orderB) return orderA - orderB;
    if (orderA != null && orderB == null) return -1;
    if (orderA == null && orderB != null) return 1;
    return a.title.localeCompare(b.title, "sv");
  });
}

function uniqueBookSeries(book: LibraryBookCard) {
  const seen = new Set<string>();
  return bookSeries(book).filter((entry) => {
    const key = seriesNameKey(entry.name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

type EditDraft = {
  title: string;
  author: string;
  description: string;
  year: string;
  subtitle: string;
  editionTitle: string;
  authors: string;
  publishers: string;
  publishDate: string;
  pages: string;
  isbns: string;
  subjects: string;
  sources: string;
  url: string;
  librisUrl: string;
  coverUrl: string;
  owned: boolean;
  ownedFormats: OwnedFormat[];
  formats: ReadingFormat[];
  tags: string[];
};

type SeriesDraft = {
  key: string;
  id?: string;
  name: string;
  order: string;
  memberIds: string[];
  removed?: boolean;
};

function seriesDraftsFromBook(book: LibraryBookCard, library: LibraryBookCard[]): SeriesDraft[] {
  return bookSeries(book).map((entry) => ({
    key: entry.id,
    id: entry.id,
    name: entry.name,
    order: seriesOrderText(entry.order),
    memberIds: library.filter((item) => bookSeries(item).some((series) => series.id === entry.id)).map((item) => item.id),
  }));
}

function draftFromBook(book: LibraryBookCard): EditDraft {
  const details = book.openLibrary;
  return {
    title: book.title,
    author: book.author,
    description: details?.description ?? "",
    year: details?.year ? String(details.year) : "",
    subtitle: details?.subtitle ?? "",
    editionTitle: details?.title ?? "",
    authors: joinedLines(details?.authors),
    publishers: joinedLines(details?.publishers),
    publishDate: details?.publishDate ?? "",
    pages: details?.pages ? String(details.pages) : "",
    isbns: book.isbns.join("\n"),
    subjects: joinedLines(details?.subjects),
    sources: joinedLines(book.sources),
    url: details?.url ?? "",
    librisUrl: details?.librisUrl ?? "",
    coverUrl: "",
    owned: book.owned === true,
    ownedFormats: [...(book.ownedFormats ?? [])],
    formats: [...(book.formats ?? [])],
    tags: [...book.tags],
  };
}

function EditBookDialog({ book, library, open, onOpenChange }: { book: LibraryBookCard; library: LibraryBookCard[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const queryClient = useQueryClient();
  const update = useUpdateBook();
  const [draft, setDraft] = useState(() => draftFromBook(book));
  const [seriesDrafts, setSeriesDrafts] = useState(() => seriesDraftsFromBook(book, library));
  const [newSeriesName, setNewSeriesName] = useState("");
  const [newSeriesOrder, setNewSeriesOrder] = useState("");
  const [newSeriesMembers, setNewSeriesMembers] = useState<string[]>([]);
  const [file, setFile] = useState<File>();
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      setDraft(draftFromBook(book));
      setSeriesDrafts(seriesDraftsFromBook(book, library));
      setNewSeriesName("");
      setNewSeriesOrder("");
      setNewSeriesMembers([]);
      setFile(undefined);
      setNotice("");
      if (fileInput.current) fileInput.current.value = "";
    }
    wasOpen.current = open;
  }, [book, library, open]);

  useEffect(() => {
    if (!open) return;
    const linked = (seriesId: string | undefined, id: string) => Boolean(seriesId) && library.some((item) => item.id === id && bookSeries(item).some((series) => series.id === seriesId));
    const keepNew = (id: string) => {
      if (id === book.id) return true;
      const item = library.find((entry) => entry.id === id);
      return !item || writtenBy(item, draft.author);
    };
    setSeriesDrafts((current) => current.map((entry) => ({
      ...entry,
      memberIds: entry.memberIds.filter((id) => linked(entry.id, id) || keepNew(id)),
    })));
    setNewSeriesMembers((current) => current.filter(keepNew));
  }, [book, draft.author, library, open]);

  function setField<K extends keyof EditDraft>(key: K, value: EditDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setNotice("");
  }

  async function saveCover() {
    if (file) {
      if (file.size > MAX_COVER_BYTES) throw new Error("Choose an image smaller than 2 MB.");
      if (file.type && !COVER_TYPES.includes(file.type)) throw new Error("Choose a JPEG, PNG, WebP, or GIF image.");
      return readCoverSave(await fetch(`/api/books/${encodeURIComponent(book.id)}/cover`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": file.type || "application/octet-stream", "x-media-hub-request": "1" },
        body: file,
      }));
    }
    const trimmed = draft.coverUrl.trim();
    if (!trimmed) return;
    return readCoverSave(await fetch(`/api/books/${encodeURIComponent(book.id)}/cover`, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json", "x-media-hub-request": "1" },
      body: JSON.stringify({ url: trimmed }),
    }));
  }

  function pendingSeries() {
    const pending = [...seriesDrafts];
    if ((newSeriesName.trim() || newSeriesOrder.trim()) && seriesDrafts.every((entry) => entry.removed)) {
      const existing = findLibrarySeries(library, newSeriesName);
      pending.push({
        key: "new-pending",
        id: existing?.id,
        name: newSeriesName.trim(),
        order: newSeriesOrder.trim(),
        memberIds: [...new Set([book.id, ...newSeriesMembers, ...(existing ? seriesMemberIds(library, existing.id) : [])])],
      });
    }
    return pending;
  }

  function validateSeries() {
    const seen = new Set<string>();
    for (const entry of pendingSeries().filter((item) => !item.removed)) {
      const name = entry.name.trim();
      if (!name || name.length > 80) throw new Error("Enter a series name of 1–80 characters.");
      if (!validSeriesOrder(entry.order)) throw new Error("Enter a series number from 0 to 9999.");
      const key = seriesNameKey(name);
      if (seen.has(key)) throw new Error("A series with that name already exists.");
      seen.add(key);
      const currentName = entry.id ? bookSeries(book).find((series) => series.id === entry.id)?.name : undefined;
      const keepingOwnName = Boolean(currentName && seriesNameKey(currentName) === key);
      const joiningExisting = findLibrarySeries(library, name)?.id === entry.id;
      if (!joiningExisting && !keepingOwnName && seriesNameTaken(library, name, entry.id)) {
        throw new Error("A series with that name already exists.");
      }
    }
  }

  function seriesMembers(ids: string[], seriesId?: string) {
    return [...new Set([book.id, ...ids])].filter((id) => {
      if (id === book.id) return true;
      if (seriesId && library.some((item) => item.id === id && bookSeries(item).some((series) => series.id === seriesId))) return true;
      return library.some((entry) => entry.id === id);
    });
  }

  function seriesPatches() {
    const current = seriesDraftsFromBook(book, library);
    const pending = pendingSeries();
    const patches: Array<Exclude<BookPatch["series"], readonly unknown[] | null | undefined>> = [];
    for (const entry of pending.filter((item) => item.removed && item.id)) {
      patches.push({ id: entry.id! });
    }
    for (const entry of pending.filter((item) => !item.removed)) {
      const name = entry.name.trim();
      const order = normalizedSeriesOrder(entry.order);
      const existing = entry.id ? null : findLibrarySeries(library, name);
      const seriesId = entry.id ?? existing?.id;
      const joining = Boolean(seriesId) && !bookSeries(book).some((series) => series.id === seriesId);
      const memberIds = seriesMembers([
        ...entry.memberIds,
        ...(joining && seriesId ? seriesMemberIds(library, seriesId) : []),
      ], seriesId);
      const previous = current.find((item) => item.id && item.id === seriesId);
      const sameMembers = previous && previous.memberIds.slice().sort().join("\n") === memberIds.slice().sort().join("\n");
      if (previous && previous.name === name && normalizedSeriesOrder(previous.order) === order && sameMembers) continue;
      patches.push(seriesId ? { id: seriesId, name, memberIds, order } : { name, memberIds, order });
    }
    return patches;
  }

  async function save() {
    const title = draft.title.trim().replace(/\s+/g, " ");
    if (!title) {
      setNotice("Enter a title.");
      return;
    }
    const details: BookDetailsPatch = {
      description: draft.description,
      year: draft.year.trim() || null,
      subtitle: draft.subtitle,
      editionTitle: draft.editionTitle,
      authors: splitList(draft.authors),
      publishers: splitList(draft.publishers),
      publishDate: draft.publishDate,
      pages: draft.pages.trim() || null,
      subjects: splitList(draft.subjects),
      sources: splitList(draft.sources),
      url: draft.url,
      librisUrl: draft.librisUrl,
    };
    try {
      validateSeries();
      if (file) {
        if (file.size > MAX_COVER_BYTES) throw new Error("Choose an image smaller than 2 MB.");
        if (file.type && !COVER_TYPES.includes(file.type)) throw new Error("Choose a JPEG, PNG, WebP, or GIF image.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The book could not be saved.");
      return;
    }
    const series = seriesPatches();
    setSaving(true);
    setNotice("");
    try {
      await update.mutateAsync({
        id: book.id,
        patch: {
          title,
          author: draft.author,
          isbns: splitIsbns(draft.isbns),
          details,
          owned: draft.owned,
          ownedFormats: draft.owned ? draft.ownedFormats : [],
          formats: draft.formats,
          tags: draft.tags,
          ...(series.length ? { series } : {}),
        },
      });
      await saveCover();
      await queryClient.invalidateQueries({ queryKey: bookLibraryKey });
      onOpenChange(false);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The book could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  const busy = saving || update.isPending;
  const fields: { key: "title" | "author" | "description" | "year" | "subtitle" | "editionTitle" | "authors" | "publishers" | "publishDate" | "pages" | "isbns" | "subjects" | "sources" | "url" | "librisUrl"; label: string; kind?: "textarea" | "text" }[] = [
    { key: "title", label: "Title" },
    { key: "author", label: "Author" },
    { key: "description", label: "Description", kind: "textarea" },
    { key: "year", label: "First published in" },
    { key: "subtitle", label: "Subtitle" },
    { key: "editionTitle", label: "Edition" },
    { key: "authors", label: "Authors", kind: "textarea" },
    { key: "publishers", label: "Publisher", kind: "textarea" },
    { key: "publishDate", label: "Published" },
    { key: "pages", label: "Pages" },
    { key: "isbns", label: "ISBN", kind: "textarea" },
    { key: "subjects", label: "Subjects", kind: "textarea" },
    { key: "sources", label: "Sources", kind: "textarea" },
    { key: "url", label: "Catalog record" },
    { key: "librisUrl", label: "Libris" },
  ];

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col overflow-hidden" aria-describedby="edit-book-help">
        <DialogHeader>
          <DialogTitle>Edit Book</DialogTitle>
          <DialogDescription id="edit-book-help">Change the title, description, first published year, cover, and book details. Empty fields can be filled in. Use one line for each author, publisher, ISBN, subject, or source.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col gap-4" aria-label="Edit book" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            {fields.map((field) => (
              <label key={field.key} className="block space-y-1 text-sm font-medium">
                <span>{field.label}</span>
                {field.kind === "textarea" ? (
                  <Textarea aria-label={field.label} value={draft[field.key]} onChange={(event) => setField(field.key, event.target.value)} />
                ) : (
                  <Input aria-label={field.label} value={draft[field.key]} onChange={(event) => setField(field.key, event.target.value)} />
                )}
              </label>
            ))}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.owned} aria-label="Äger"
                onChange={(event) => setDraft((current) => ({ ...current, owned: event.target.checked, ownedFormats: event.target.checked ? current.ownedFormats : [] }))} />
              Äger
            </label>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Format jag äger</legend>
              <div className="flex flex-wrap gap-4 text-sm">
                {(Object.keys(ownedFormatLabels) as OwnedFormat[]).map((format) => (
                  <label key={format} className="flex items-center gap-2">
                    <input type="checkbox" checked={draft.ownedFormats.includes(format)}
                      onChange={(event) => setDraft((current) => {
                        const ownedFormats = event.target.checked ? [...current.ownedFormats, format] : current.ownedFormats.filter((item) => item !== format);
                        return { ...current, ownedFormats, owned: ownedFormats.length > 0 ? true : current.owned };
                      })} />
                    {ownedFormatLabels[format]}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Läsformat</legend>
              <div className="flex flex-wrap gap-4 text-sm">
                {formats.map((format) => (
                  <label key={format.value} className="flex items-center gap-2">
                    <input type="checkbox" checked={draft.formats.includes(format.value)}
                      onChange={(event) => setDraft((current) => ({
                        ...current,
                        formats: event.target.checked ? [...current.formats, format.value] : current.formats.filter((item) => item !== format.value),
                      }))} />
                    {format.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <TagEditor tags={draft.tags} library={library} onChange={(tags) => setField("tags", tags)} />
            <SeriesEditor
              book={book}
              author={draft.author}
              library={library}
              drafts={seriesDrafts}
              onChange={setSeriesDrafts}
              newName={newSeriesName}
              newOrder={newSeriesOrder}
              newMembers={newSeriesMembers}
              onNewName={setNewSeriesName}
              onNewOrder={setNewSeriesOrder}
              onNewMembers={setNewSeriesMembers}
            />
            <fieldset className="space-y-3 rounded-xl border p-3">
              <legend className="px-1 text-sm font-medium">{bookHasCover(book) ? "Replace cover" : "Add cover"}</legend>
              <label className="block space-y-1 text-sm font-medium">
                <span>Cover image URL</span>
                <Input aria-label="Cover image URL" value={draft.coverUrl} placeholder="https:// image URL" onChange={(event) => setField("coverUrl", event.target.value)} />
              </label>
              <label className="block space-y-1 text-sm font-medium">
                <span>Cover image file</span>
                <input ref={fileInput} aria-label="Cover image file" type="file" accept="image/jpeg,image/png,image/webp,image/gif"
                  className="block w-full text-sm file:mr-2 file:rounded-md file:border file:bg-transparent file:px-2 file:py-1"
                  onChange={(event) => setFile(event.target.files?.[0])} />
              </label>
              <p className="text-xs text-muted-foreground">JPEG, PNG, WebP, or GIF up to 2 MB. Leave both empty to keep the current cover.</p>
            </fieldset>
            {notice && <p role="alert" className="text-sm text-destructive">{notice}</p>}
            {update.error && !notice && <p role="alert" className="text-sm text-destructive">{update.error.message}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? "Saving book…" : "Save book"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Description({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 420;
  return (
    <div className="max-w-prose space-y-2">
      <p className={`text-[15px] leading-7 ${long && !open ? "line-clamp-5" : ""}`}>{text}</p>
      {long && <button type="button" className="text-sm font-medium text-primary underline" onClick={() => setOpen((current) => !current)}>{open ? "Show less" : "Read more"}</button>}
    </div>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-border/70 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-8">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  );
}

function sameAuthor(a: string, b: string) {
  return a.trim().toLocaleLowerCase("sv") === b.trim().toLocaleLowerCase("sv");
}

function writtenBy(book: LibraryBookCard, author: string) {
  return (book.seriesAuthors ?? [book.author]).some((name) => sameAuthor(name, author));
}

function SeriesCovers({ books }: { books: LibraryBookCard[] }) {
  const [, setLocation] = useLocation();
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(5.4rem,1fr))] gap-2">
      {books.map((item) => <li key={item.id}>
        <Link href={`/books/${encodeURIComponent(item.id)}`} aria-label={item.title} title={item.title}
          className="block overflow-hidden rounded-sm border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setLocation(`/books/${encodeURIComponent(item.id)}`)}>
          <BookCover book={item} compact />
        </Link>
      </li>)}
    </ul>
  );
}

function SeriesNameField({
  value, onChange, library, onEnter,
}: {
  value: string;
  onChange: (value: string) => void;
  library: LibraryBookCard[];
  onEnter?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const term = seriesNameKey(value);
  const suggestions = librarySeries(library)
    .filter((entry) => !term || seriesNameKey(entry.name).startsWith(term))
    .filter((entry) => seriesNameKey(entry.name) !== term);
  const show = open && suggestions.length > 0;

  function pick(name: string) {
    onChange(name);
    setOpen(false);
  }

  return (
    <div>
      <Input
        aria-label="Serienamn"
        aria-autocomplete="list"
        aria-expanded={show}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && show) {
            event.preventDefault();
            setActive((current) => (current + 1) % suggestions.length);
            return;
          }
          if (event.key === "ArrowUp" && show) {
            event.preventDefault();
            setActive((current) => (current - 1 + suggestions.length) % suggestions.length);
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            if (show && suggestions[active]) pick(suggestions[active].name);
            else onEnter?.();
            return;
          }
          if (event.key === "Escape" && show) {
            event.preventDefault();
            setOpen(false);
          }
        }}
      />
      {show && (
        <ul role="listbox" aria-label="Befintliga serienamn" className="mt-1 max-h-40 overflow-auto rounded-md border bg-background p-1 text-sm">
          {suggestions.map((entry, index) => (
            <li key={entry.id}>
              <button
                type="button"
                role="option"
                aria-selected={index === active}
                className={`block w-full rounded px-2 py-1.5 text-left hover:bg-muted ${index === active ? "bg-muted" : ""}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(entry.name)}
              >
                {entry.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SeriesBookPicker({ book, author, library, selected, onSelected, actions }: { book: LibraryBookCard; author: string; library: LibraryBookCard[]; selected: string[]; onSelected: (ids: string[]) => void; actions?: ReactNode }) {
  const choices = library.filter((item) => {
    if (item.id === book.id) return false;
    return selected.includes(item.id) || writtenBy(item, author) || sameAuthor(bookAuthor(item), author);
  }).sort((a, b) => a.title.localeCompare(b.title, "sv"));
  return (
    <>
      <ul className="max-h-48 space-y-1 overflow-auto rounded-md border p-2 text-sm">
        {choices.map((item) => <li key={item.id}>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={selected.includes(item.id)} onChange={(event) => onSelected(event.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id))} />
            <span>{item.title}</span>
          </label>
        </li>)}
      </ul>
      {actions}
    </>
  );
}

function SeriesEditor({
  book, author, library, drafts, onChange, newName, newOrder, newMembers, onNewName, onNewOrder, onNewMembers,
}: {
  book: LibraryBookCard;
  author: string;
  library: LibraryBookCard[];
  drafts: SeriesDraft[];
  onChange: (drafts: SeriesDraft[]) => void;
  newName: string;
  newOrder: string;
  newMembers: string[];
  onNewName: (value: string) => void;
  onNewOrder: (value: string) => void;
  onNewMembers: (ids: string[]) => void;
}) {
  const visible = drafts.filter((entry) => !entry.removed);

  function updateDraft(key: string, patch: Partial<SeriesDraft>) {
    onChange(drafts.map((item) => item.key === key ? { ...item, ...patch } : item));
  }

  function addSeries() {
    if (!newName.trim()) return;
    const existing = findLibrarySeries(library, newName);
    onChange([...drafts, {
      key: existing?.id ?? `new-${Date.now()}`,
      id: existing?.id,
      name: newName.trim(),
      order: newOrder.trim(),
      memberIds: [...new Set([book.id, ...newMembers, ...(existing ? seriesMemberIds(library, existing.id) : [])])],
    }]);
    onNewName("");
    onNewOrder("");
    onNewMembers([]);
  }

  return (
    <section className="space-y-6">
      <h2 className="text-sm font-medium">Serie</h2>
      {visible.map((entry) => <div key={entry.key} className="space-y-3 rounded-xl border p-3">
        <label className="block space-y-1 text-sm font-medium">
          <span>Serienamn</span>
          <SeriesNameField
            value={entry.name}
            library={library}
            onChange={(name) => updateDraft(entry.key, { name })}
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>Nummer i serien</span>
          <Input aria-label="Nummer i serien" inputMode="decimal" value={entry.order} onChange={(event) => updateDraft(entry.key, { order: event.target.value })}
            onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
        </label>
        <SeriesBookPicker book={book} author={author} library={library} selected={entry.memberIds.filter((id) => id !== book.id)}
          onSelected={(ids) => updateDraft(entry.key, { memberIds: [book.id, ...ids] })} />
        <Button type="button" variant="outline" onClick={() => updateDraft(entry.key, { removed: true })}>Remove from series</Button>
      </div>)}
      {visible.length === 0 && <div className="space-y-3">
        <label className="block space-y-1 text-sm font-medium">
          <span>Koppla till en serie</span>
          <SeriesNameField
            value={newName}
            library={library}
            onChange={onNewName}
            onEnter={addSeries}
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>Nummer i serien</span>
          <Input aria-label="Nummer i serien" inputMode="decimal" value={newOrder} onChange={(event) => onNewOrder(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
        </label>
        <SeriesBookPicker book={book} author={author} library={library} selected={newMembers} onSelected={onNewMembers} actions={
          <Button type="button" variant="outline" disabled={!newName.trim()} onClick={addSeries}>Add series</Button>
        } />
      </div>}
    </section>
  );
}

export function BookDetailPage() {
  const { bookId } = useParams<{ bookId: string }>();
  const [, setLocation] = useLocation();
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [bookId]);
  const [editing, setEditing] = useState(false);
  const library = useQuery({
    queryKey: bookLibraryKey,
    staleTime: 0,
    queryFn: async () => readBookResponse<LibraryBookCard[]>(await fetch("/api/books", { credentials: "include" })),
  });
  const book = library.data?.find((item) => item.id === bookId);

  if (library.isPending) {
    return <p role="status" className="text-sm text-muted-foreground">Loading book…</p>;
  }
  if (library.error) {
    return (
      <div role="alert" className="space-y-3">
        <p className="text-sm text-destructive">{library.error.message}</p>
        <Button variant="outline" onClick={() => void library.refetch()}>Try again</Button>
      </div>
    );
  }
  if (!book) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">This book is not in your library.</p>
        <Link href="/books" className="text-sm font-medium text-primary underline">Back to books</Link>
      </div>
    );
  }

  const details = book.openLibrary;
  const editionTitle = details?.title && details.title !== book.title ? details.title : "";
  const detailAuthors = joined(details?.authors);
  const libraryAuthor = bookAuthor(book);
  const authorLine = detailAuthors && detailAuthors !== libraryAuthor ? detailAuthors : "";
  const published = details?.publishDate && details.publishDate !== String(details.year ?? "") ? details.publishDate : "";

  const subjects = details?.subjects ?? [];
  const publishers = joined(details?.publishers);

  return (
    <article className="space-y-10">
      <nav className="text-sm text-muted-foreground">
        <Link href="/books" className="hover:text-foreground" onClick={() => setLocation("/books")}>Books</Link>
        <span aria-hidden="true"> / </span>
        <span className="text-foreground">{book.title}</span>
      </nav>
      <div className="grid items-start gap-8 md:grid-cols-[11.2rem_minmax(0,1fr)]">
        <div className="mx-auto w-full max-w-[11.2rem]">
          <BookCoverWithStatus book={book}>
            <div className="overflow-hidden border bg-card shadow-md">
              <BookCover book={book} />
            </div>
          </BookCoverWithStatus>
        </div>
        <div className="min-w-0 space-y-5">
          <div className="space-y-2">
            <header className="space-y-2">
              <h1 className="font-serif text-4xl leading-tight">{book.title}</h1>
            </header>
            {libraryAuthor && <p className="text-xl">by <Link href={authorBooksHref(libraryAuthor)} className="hover:underline">{libraryAuthor}</Link></p>}
            {details?.year && <p className="text-sm text-muted-foreground">First published in {details.year}</p>}
          </div>
          {details?.description && <Description text={details.description} />}
        </div>
      </div>
      <EditBookDialog book={book} library={library.data ?? []} open={editing} onOpenChange={setEditing} />
      <section id="details" className="scroll-mt-24 space-y-2">
        <h2 className="font-serif text-2xl">Book details</h2>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-4 min-h-4 px-1.5 text-[10px] leading-none"
          onClick={() => setEditing(true)}
        >
          Edit Book
        </Button>
        <dl>
          {details?.subtitle && <DetailRow label="Subtitle">{details.subtitle}</DetailRow>}
          {editionTitle && <DetailRow label="Edition">{editionTitle}</DetailRow>}
          {authorLine && <DetailRow label="Authors">{(details?.authors ?? []).filter(Boolean).map((name, index) => <span key={`${name}-${index}`}>{index > 0 ? ", " : ""}<Link href={authorBooksHref(name)} className="hover:underline">{name}</Link></span>)}</DetailRow>}
          <DetailRow label="Serie">{bookSeries(book).length > 0 ? bookSeries(book).map(seriesLabel).join(", ") : "—"}</DetailRow>
          {publishers && <DetailRow label="Publisher">{publishers}</DetailRow>}
          {(published || details?.year) && <DetailRow label="Published">{published || details?.year}</DetailRow>}
          {details?.pages && <DetailRow label="Pages">{details.pages}</DetailRow>}
          {book.isbns.length > 0 && <DetailRow label="ISBN">{book.isbns.join(", ")}</DetailRow>}
          {subjects.length > 0 && <DetailRow label="Subjects"><span>{subjects.join(", ")}</span></DetailRow>}
          {book.sources.length > 0 && <DetailRow label="Sources">{book.sources.join(", ")}</DetailRow>}
          {details?.url && <DetailRow label="Catalog record"><a className="underline" href={details.url} target="_blank" rel="noopener noreferrer">{details.url.replace(/^https?:\/\//, "")}</a></DetailRow>}
          {details?.librisUrl && details.librisUrl !== details.url && <DetailRow label="Libris"><a className="underline" href={details.librisUrl} target="_blank" rel="noopener noreferrer">Libris record</a></DetailRow>}
          <DetailRow label="Äger">{book.owned === true ? "Ja" : "Nej"}</DetailRow>
          {(book.ownedFormats ?? []).length > 0 && <DetailRow label="Format jag äger">{(book.ownedFormats ?? []).map((format) => ownedFormatLabels[format]).join(", ")}</DetailRow>}
          {(book.formats ?? []).length > 0 && <DetailRow label="Läsformat">{formats.filter((format) => (book.formats ?? []).includes(format.value)).map((format) => format.label).join(", ")}</DetailRow>}
          {book.tags.length > 0 && <DetailRow label="Tags">{book.tags.join(", ")}</DetailRow>}
        </dl>
      </section>
      {uniqueBookSeries(book).length > 0 && <section className="space-y-8">
        {uniqueBookSeries(book).map((entry) => <div key={seriesNameKey(entry.name)} className="space-y-3">
          <h2 className="text-sm font-medium">Serie: {entry.name}</h2>
          <SeriesCovers books={booksInSeriesName(library.data ?? [], entry.name)} />
        </div>)}
      </section>}
    </article>
  );
}
