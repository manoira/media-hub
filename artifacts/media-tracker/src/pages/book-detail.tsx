import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "wouter";
import { BookCover, BookCoverWithStatus, bookAuthor, bookHasCover, bookLibraryKey, ownedFormatLabels, readBookResponse, useUpdateBook, type BookSeries, type LibraryBookCard, type OwnedFormat, type ReadingFormat } from "@/components/book-cover";
import { BookCatalogResults } from "@/components/book-search";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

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

function TagEditor({ book, library = [] }: { book: LibraryBookCard; library?: LibraryBookCard[] }) {
  const update = useUpdateBook();
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [rename, setRename] = useState("");
  const [notice, setNotice] = useState("");
  const editClosed = useRef(false);
  const existing = [...new Map(library.flatMap((item) => item.tags).map((tag) => [tagKey(tag), tag.trim()] as const)).values()]
    .sort((a, b) => a.localeCompare(b, "sv"));
  const onThisBook = new Set(book.tags.map(tagKey));
  const term = tagKey(draft);
  const visible = term ? existing.filter((tag) => tagKey(tag).startsWith(term)) : [];

  function save(tags: string[]) {
    setEditing(null);
    update.mutate({ id: book.id, patch: { tags } });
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
    save([...book.tags, canonical]);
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
      save(book.tags.filter((item) => item !== tag));
      return;
    }
    if (tagKey(trimmed) === tagKey(tag)) {
      setEditing(null);
      return;
    }
    const canonical = existing.find((item) => tagKey(item) === tagKey(trimmed)) ?? trimmed;
    if (book.tags.some((item) => item !== tag && tagKey(item) === tagKey(canonical))) {
      setNotice(`${canonical} is already on this book.`);
      setEditing(null);
      return;
    }
    setNotice("");
    save(book.tags.map((item) => item === tag ? canonical : item));
  }

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium">Tags</h2>
      <ul className="flex flex-wrap gap-2">
        {book.tags.map((tag) => <li key={tag}>
          {editing === tag ? <input autoFocus className="w-28 rounded border bg-transparent px-1.5 py-0.5 text-xs outline-none" value={rename} aria-label={`Edit ${tag}`}
            onChange={(event) => setRename(event.target.value)}
            onBlur={() => commitRename(tag)}
            onKeyDown={(event) => {
              if (event.key === "Enter") { event.preventDefault(); commitRename(tag); }
              if (event.key === "Escape") { editClosed.current = true; setEditing(null); }
            }} /> : <button type="button" className="rounded border px-1.5 py-0.5 text-xs hover:bg-muted" disabled={update.isPending} onClick={() => startEdit(tag)}>{tag}</button>}
        </li>)}
      </ul>
      {editing && <p className="text-xs text-muted-foreground">Clear the field to remove the tag.</p>}
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); addTag(draft); }}>
        <Input aria-label="New tag" value={draft} onChange={(event) => { setDraft(event.target.value); setNotice(""); }} placeholder="Add a tag" />
        <Button type="submit" variant="outline" disabled={update.isPending}>Add</Button>
      </form>
      {visible.length > 0 && <div className="space-y-2">
        <p className="text-xs text-muted-foreground">Existing tags</p>
        <ul aria-label="Existing tags" className="flex max-h-32 flex-wrap gap-1 overflow-auto">
          {visible.map((tag) => {
            const added = book.tags.find((item) => tagKey(item) === tagKey(tag));
            return <li key={tagKey(tag)}>
              <button type="button" disabled={update.isPending} aria-label={added ? `Edit ${added}` : `Add ${tag}`}
                onClick={() => added ? startEdit(added) : addTag(tag)}
                className={`rounded border px-1.5 py-0.5 text-xs hover:bg-muted ${added ? "bg-muted" : ""}`}>
                {tag}
              </button>
            </li>;
          })}
        </ul>
      </div>}
      {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
      {update.error && <p role="alert" className="text-sm text-destructive">{update.error.message}</p>}
    </section>
  );
}

function TitleEditor({ book }: { book: LibraryBookCard }) {
  const update = useUpdateBook();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(book.title);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    setEditing(false);
    setDraft(book.title);
    setNotice("");
  }, [book.id]);
  useEffect(() => {
    if (!editing) setDraft(book.title);
  }, [book.title, editing]);

  function save() {
    const title = draft.trim().replace(/\s+/g, " ");
    if (!title) {
      setNotice("Enter a title.");
      return;
    }
    setNotice("");
    update.mutate({ id: book.id, patch: { title } }, { onSuccess: () => setEditing(false) });
  }

  if (!editing) {
    return (
      <header className="space-y-2">
        <div className="flex flex-wrap items-start gap-3">
          <h1 className="font-serif text-4xl leading-tight">{book.title}</h1>
          <Button type="button" size="sm" variant="outline" onClick={() => { setDraft(book.title); setNotice(""); setEditing(true); }}>
            Edit title
          </Button>
        </div>
      </header>
    );
  }

  return (
    <form className="space-y-2" aria-label="Edit book title" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <label className="block space-y-1 text-sm font-medium">
        <span>Title</span>
        <Input aria-label="Book title" value={draft} autoFocus
          onChange={(event) => { setDraft(event.target.value); setNotice(""); }} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={update.isPending}>{update.isPending ? "Saving title…" : "Save title"}</Button>
        <Button type="button" size="sm" variant="outline" disabled={update.isPending} onClick={() => { setEditing(false); setDraft(book.title); setNotice(""); }}>Cancel</Button>
      </div>
      {notice && <p role="alert" className="text-sm text-destructive">{notice}</p>}
      {update.error && <p role="alert" className="text-sm text-destructive">{update.error.message}</p>}
    </form>
  );
}

function CoverEditor({ book }: { book: LibraryBookCard }) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File>();
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setUrl("");
    setFile(undefined);
    if (fileInput.current) fileInput.current.value = "";
  }, [book.id]);
  const save = useMutation({
    mutationFn: async (payload: { url: string } | { file: File }) => {
      if ("file" in payload) {
        if (payload.file.size > MAX_COVER_BYTES) throw new Error("Choose an image smaller than 2 MB.");
        if (payload.file.type && !COVER_TYPES.includes(payload.file.type)) throw new Error("Choose a JPEG, PNG, WebP, or GIF image.");
        return readCoverSave(await fetch(`/api/books/${encodeURIComponent(book.id)}/cover`, {
          method: "POST", credentials: "include",
          headers: { "Content-Type": payload.file.type || "application/octet-stream", "x-media-hub-request": "1" },
          body: payload.file,
        }));
      }
      return readCoverSave(await fetch(`/api/books/${encodeURIComponent(book.id)}/cover`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", "x-media-hub-request": "1" },
        body: JSON.stringify({ url: payload.url }),
      }));
    },
    onSuccess: async () => {
      setUrl("");
      setFile(undefined);
      if (fileInput.current) fileInput.current.value = "";
      await queryClient.invalidateQueries({ queryKey: bookLibraryKey });
    },
  });
  const hasCover = bookHasCover(book);

  return (
    <section className="max-w-xl space-y-3 rounded-xl border bg-card p-4" aria-label="Book cover">
      <h2 className="text-sm font-medium">{hasCover ? "Replace cover" : "Add cover"}</h2>
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => {
        event.preventDefault();
        const trimmed = url.trim();
        if (!trimmed) return;
        save.mutate({ url: trimmed });
      }}>
        <Input aria-label="Cover image URL" value={url} placeholder="https:// image URL" onChange={(event) => setUrl(event.target.value)} />
        <Button type="submit" size="sm" variant="outline" disabled={save.isPending || !url.trim()}>
          {save.isPending ? "Saving cover…" : "Use image URL"}
        </Button>
      </form>
      <form className="flex flex-col gap-2 sm:flex-row sm:items-center" onSubmit={(event) => {
        event.preventDefault();
        if (!file) return;
        save.mutate({ file });
      }}>
        <input ref={fileInput} aria-label="Cover image file" type="file" accept="image/jpeg,image/png,image/webp,image/gif"
          className="block w-full text-sm file:mr-2 file:rounded-md file:border file:bg-transparent file:px-2 file:py-1"
          onChange={(event) => setFile(event.target.files?.[0])} />
        <Button type="submit" size="sm" variant="outline" disabled={save.isPending || !file}>
          {save.isPending ? "Saving cover…" : "Upload cover"}
        </Button>
      </form>
      <p className="text-xs text-muted-foreground">JPEG, PNG, WebP, or GIF up to 2 MB.</p>
      {save.error && <p role="alert" className="text-xs text-destructive">{save.error.message}</p>}
    </section>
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

function bookSeries(book: { series?: BookSeries | BookSeries[] | null }) {
  const value = book.series;
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.filter((item) => item.id && item.name).sort((a, b) => a.name.localeCompare(b.name, "sv"));
}

function sameAuthor(a: string, b: string) {
  return a.trim().toLocaleLowerCase("sv") === b.trim().toLocaleLowerCase("sv");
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

function SeriesBookPicker({ book, library, selected, onSelected, actions }: { book: LibraryBookCard; library: LibraryBookCard[]; selected: string[]; onSelected: (ids: string[]) => void; actions?: ReactNode }) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLocaleLowerCase("sv");
  const choices = library.filter((item) => {
    if (item.id === book.id) return false;
    if (!selected.includes(item.id) && !sameAuthor(item.author, book.author)) return false;
    return !term || `${item.title} ${bookAuthor(item)}`.toLocaleLowerCase("sv").includes(term);
  }).sort((a, b) => a.title.localeCompare(b.title, "sv"));
  return (
    <>
      <Input aria-label="Find a book to add to the series" placeholder="Find a book" value={query} onChange={(event) => setQuery(event.target.value)} />
      <ul className="max-h-48 space-y-1 overflow-auto rounded-md border p-2 text-sm">
        {choices.map((item) => <li key={item.id}>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={selected.includes(item.id)} onChange={(event) => onSelected(event.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id))} />
            <span>{item.title}</span>
          </label>
        </li>)}
      </ul>
      {actions}
      {query.trim().length >= 2 && <BookCatalogResults term={query} delay={400} onAdded={(saved, result) => {
        if (result.authors.some((author) => sameAuthor(author, book.author))) onSelected([...new Set([...selected, saved.id])]);
      }} />}
    </>
  );
}

function SeriesEditor({ book, library }: { book: LibraryBookCard; library: LibraryBookCard[] }) {
  const update = useUpdateBook();
  const series = bookSeries(book);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editSelected, setEditSelected] = useState<string[]>([]);
  useEffect(() => {
    setName("");
    setSelected([]);
    setEditingId(null);
  }, [book.id]);
  const membersOf = (id: string) => library.filter((item) => bookSeries(item).some((entry) => entry.id === id));

  return (
    <section className="space-y-8">
      {series.map((entry) => <div key={entry.id} className="space-y-3">
        <h2 className="text-sm font-medium">Serie: {entry.name}</h2>
        <SeriesCovers books={membersOf(entry.id)} />
        {editingId === entry.id ? <form className="space-y-3" onSubmit={(event) => {
          event.preventDefault();
          update.mutate({ id: book.id, patch: { series: { id: entry.id, name: editName, memberIds: [book.id, ...editSelected] } } }, { onSuccess: () => setEditingId(null) });
        }}>
          <label className="block space-y-1 text-sm font-medium">
            <span>Serienamn</span>
            <Input value={editName} onChange={(event) => setEditName(event.target.value)} />
          </label>
          <SeriesBookPicker book={book} library={library} selected={editSelected} onSelected={setEditSelected} actions={<div className="flex flex-wrap gap-2">
            <Button type="submit" variant="outline" disabled={update.isPending || !editName.trim()}>Save series</Button>
            <Button type="button" variant="outline" disabled={update.isPending} onClick={() => setEditingId(null)}>Cancel</Button>
          </div>} />
        </form> : <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={update.isPending} onClick={() => {
            setEditingId(entry.id);
            setEditName(entry.name);
            setEditSelected(membersOf(entry.id).filter((item) => item.id !== book.id).map((item) => item.id));
          }}>Edit</Button>
          <Button type="button" variant="outline" disabled={update.isPending} onClick={() => update.mutate({ id: book.id, patch: { series: { id: entry.id } } })}>Remove from series</Button>
        </div>}
      </div>)}
      <form className="space-y-3" onSubmit={(event) => {
        event.preventDefault();
        update.mutate({ id: book.id, patch: { series: { name, memberIds: [book.id, ...selected] } } }, { onSuccess: () => { setName(""); setSelected([]); } });
      }}>
        <label className="block space-y-1 text-sm font-medium">
          <span>Koppla till en serie</span>
          <Input aria-label="Serienamn" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <SeriesBookPicker book={book} library={library} selected={selected} onSelected={setSelected} actions={
          <Button type="submit" variant="outline" disabled={update.isPending || !name.trim()}>Save series</Button>
        } />
      </form>
      {update.error && <p role="alert" className="text-sm text-destructive">{update.error.message}</p>}
    </section>
  );
}

export function BookDetailPage() {
  const { bookId } = useParams<{ bookId: string }>();
  const [, setLocation] = useLocation();
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [bookId]);
  const owned = useUpdateBook();
  const formatsUpdate = useUpdateBook();
  const library = useQuery({
    queryKey: bookLibraryKey,
    staleTime: 0,
    queryFn: async () => readBookResponse<LibraryBookCard[]>(await fetch("/api/books", { credentials: "include" })),
  });
  const book = library.data?.find((item) => item.id === bookId);
  const queryClient = useQueryClient();
  const requested = useRef<string | null>(null);
  const refresh = useMutation({
    mutationFn: async (id: string) => readBookResponse<{ matched: boolean; hasCover: boolean }>(await fetch(`/api/books/${encodeURIComponent(id)}/libris`, {
      method: "POST", credentials: "include", headers: { "x-media-hub-request": "1" },
    })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: bookLibraryKey });
      await queryClient.invalidateQueries({ queryKey: ["books-libris"] });
    },
  });
  useEffect(() => {
    if (book && !book.sources.includes("Libris") && requested.current !== book.id) {
      requested.current = book.id;
      refresh.mutate(book.id);
    }
  }, [book?.id, book?.sources.includes("Libris")]);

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
      <section className="space-y-2 rounded-xl border bg-card p-4 text-sm" aria-label="Libris metadata">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="font-medium">Libris</span>
          <Button size="sm" variant="outline" disabled={refresh.isPending} onClick={() => refresh.mutate(book.id)}>
            {refresh.isPending ? "Hämtar från Libris..." : "Hämta uppgifter från Libris"}
          </Button>
        </div>
        <p role="status">{refresh.isPending ? "Söker efter den här boken och hämtar dess uppgifter och omslag." :
          refresh.data ? (refresh.data.matched ? "Libris-träff hittad. Bokuppgifterna har uppdaterats." : "Ingen säker matchning hittades i Libris. Befintliga uppgifter behålls.") :
          book.sources.includes("Libris") ? "Den här boken har kompletterats från Libris." : "Den här boken saknar komplettering från Libris."}</p>
        {refresh.error && <p role="alert" className="text-destructive">{refresh.error.message}</p>}
      </section>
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
            <TitleEditor book={book} />
            {libraryAuthor && <p className="text-xl">by {libraryAuthor}</p>}
            {details?.year && <p className="text-sm text-muted-foreground">First published in {details.year}</p>}
          </div>
          {details?.description && <Description text={details.description} />}
        </div>
      </div>
      <CoverEditor book={book} />
      <section id="details" className="scroll-mt-24 space-y-2">
        <h2 className="font-serif text-2xl">Book details</h2>
        <dl>
          {details?.subtitle && <DetailRow label="Subtitle">{details.subtitle}</DetailRow>}
          {editionTitle && <DetailRow label="Edition">{editionTitle}</DetailRow>}
          {authorLine && <DetailRow label="Authors">{authorLine}</DetailRow>}
          {bookSeries(book).length > 0 && <DetailRow label="Series">{bookSeries(book).map((entry) => entry.name).join(", ")}</DetailRow>}
          {publishers && <DetailRow label="Publisher">{publishers}</DetailRow>}
          {(published || details?.year) && <DetailRow label="Published">{published || details?.year}</DetailRow>}
          {details?.pages && <DetailRow label="Pages">{details.pages}</DetailRow>}
          {book.isbns.length > 0 && <DetailRow label="ISBN">{book.isbns.join(", ")}</DetailRow>}
          {subjects.length > 0 && <DetailRow label="Subjects"><span>{subjects.join(", ")}</span></DetailRow>}
          {book.sources.length > 0 && <DetailRow label="Sources">{book.sources.join(", ")}</DetailRow>}
          {details?.url && <DetailRow label="Catalog record"><a className="underline" href={details.url} target="_blank" rel="noopener noreferrer">{details.url.replace(/^https?:\/\//, "")}</a></DetailRow>}
          {details?.librisUrl && details.librisUrl !== details.url && <DetailRow label="Libris"><a className="underline" href={details.librisUrl} target="_blank" rel="noopener noreferrer">Libris record</a></DetailRow>}
        </dl>
      </section>
      <section className="space-y-8 border-t pt-8">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={book.owned === true} disabled={owned.isPending}
            onChange={(event) => owned.mutate({ id: book.id, patch: { owned: event.target.checked } })} />
          Äger
        </label>
        <fieldset className="space-y-2" disabled={owned.isPending}>
          <legend className="text-sm font-medium">Format jag äger</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            {(Object.keys(ownedFormatLabels) as OwnedFormat[]).map((format) => <label key={format} className="flex items-center gap-2">
              <input type="checkbox" checked={(book.ownedFormats ?? []).includes(format)}
                onChange={(event) => {
                  const current = book.ownedFormats ?? [];
                  const ownedFormats = event.target.checked ? [...current, format] : current.filter((item) => item !== format);
                  owned.mutate({ id: book.id, patch: ownedFormats.length > 0 ? { ownedFormats, owned: true } : { ownedFormats } });
                }} />
              {ownedFormatLabels[format]}
            </label>)}
          </div>
        </fieldset>
        {owned.error && <p role="alert" className="text-sm text-destructive">{owned.error.message}</p>}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Läsformat</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            {formats.map((format) => <label key={format.value} className="flex items-center gap-2">
              <input type="checkbox" checked={(book.formats ?? []).includes(format.value)} disabled={formatsUpdate.isPending}
                onChange={(event) => {
                  const current = book.formats ?? [];
                  formatsUpdate.mutate({
                    id: book.id,
                    patch: { formats: event.target.checked ? [...current, format.value] : current.filter((item) => item !== format.value) },
                  });
                }} />
              {format.label}
            </label>)}
          </div>
          {formatsUpdate.error && <p role="alert" className="text-sm text-destructive">{formatsUpdate.error.message}</p>}
        </fieldset>
        <TagEditor book={book} library={library.data ?? []} />
        <SeriesEditor book={book} library={library.data ?? []} />
      </section>
    </article>
  );
}
