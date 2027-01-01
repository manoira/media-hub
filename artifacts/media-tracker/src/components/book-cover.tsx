import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookmarkCheck, BookmarkPlus, BookOpen, ChevronDown, Eye, Loader2, Star, X, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type ReadingStatus = "want-to-read" | "reading" | "read";
export type ReadingFormat = "physical" | "digital" | "audio";
export type OwnedFormat = "hardcover" | "trade" | "pocket";
export type BookSeries = { id: string; name: string; order?: number | null };

export type BookDetails = {
  coverUrl: string | null;
  coverUrls?: string[];
  librisUrl?: string;
  authors: string[];
  publishers: string[];
  publishDate: string;
  year?: number | null;
  pages: number | null;
  description?: string;
  url: string;
  title?: string;
  subtitle?: string;
  subjects?: string[];
  isbn?: string;
};

export type BookDetailsPatch = {
  subtitle?: string;
  editionTitle?: string;
  authors?: string[];
  publishers?: string[];
  publishDate?: string;
  year?: number | string | null;
  pages?: number | string | null;
  description?: string;
  subjects?: string[];
  sources?: string[];
  url?: string;
  librisUrl?: string;
};

export type LibraryBookCard = {
  id: string;
  coverUrls?: string[];
  title: string;
  author: string;
  status: ReadingStatus;
  isbns: string[];
  tags: string[];
  owned?: boolean;
  ownedFormats?: OwnedFormat[];
  formats?: ReadingFormat[];
  series?: BookSeries[] | BookSeries | null;
  seriesAuthors?: string[];
  sources: string[];
  openLibrary?: BookDetails | null;
};

export type BookPatch = {
  title?: string;
  author?: string;
  isbns?: string[];
  details?: BookDetailsPatch;
  status?: ReadingStatus;
  tags?: string[];
  owned?: boolean;
  ownedFormats?: OwnedFormat[];
  formats?: ReadingFormat[];
  series?: { id?: string; name: string; memberIds: string[]; order?: number | string | null } | { id: string } | null | Array<{ id?: string; name: string; memberIds: string[]; order?: number | string | null } | { id: string } | null>;
};

export const ownedFormatLabels: Record<OwnedFormat, string> = {
  hardcover: "Inbunden",
  trade: "Storpocket",
  pocket: "Pocket",
};

export const readingStatusLabels = {
  "want-to-read": "Want to read",
  reading: "Reading",
  read: "Read",
} as const;

const readingStatusStyles: Record<ReadingStatus, { badgeClass: string; barClass: string; color: string; hoverClass: string; icon: LucideIcon }> = {
  "want-to-read": {
    badgeClass: "bg-amber-500 text-white border-0 shadow-md",
    barClass: "bg-amber-500",
    color: "text-amber-500",
    hoverClass: "hover:scale-105 hover:border-amber-400/60 hover:shadow-md hover:bg-black/90",
    icon: BookmarkPlus,
  },
  reading: {
    badgeClass: "bg-blue-500 text-white border-0 shadow-md",
    barClass: "bg-blue-500",
    color: "text-blue-500",
    hoverClass: "hover:scale-105 hover:border-blue-400/60 hover:shadow-md hover:bg-black/90",
    icon: Eye,
  },
  read: {
    badgeClass: "bg-green-500 text-white border-0 shadow-md",
    barClass: "bg-green-500",
    color: "text-green-500",
    hoverClass: "hover:scale-105 hover:border-green-400/60 hover:shadow-md hover:bg-black/90",
    icon: BookmarkCheck,
  },
};

const localCoverIsbns = new Set([
  "9780060850524", "9780062060624", "9780062315007", "9780143130727", "9780307277671",
  "9780307588371", "9780345339706", "9780356500157", "9780385486804", "9780385534635",
  "9780385547345", "9780441172719", "9780593135204", "9780593321201", "9780804139021",
  "9780812993547", "9781400033416", "9781476753836", "9781501161933",
]);

export const bookLibraryKey = ["book-library"] as const;

export function bookAuthor(book: LibraryBookCard) {
  return book.author || book.openLibrary?.authors.join(", ") || "";
}

export function bookHasCover(book: LibraryBookCard) {
  if (book.coverUrls?.length || book.openLibrary?.coverUrl) return true;
  return book.isbns.some((isbn) => localCoverIsbns.has(isbn));
}

export function useRemoveBook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => readBookResponse<{ removed: true; id: string }>(await fetch(`/api/books/${encodeURIComponent(id)}`, {
      method: "DELETE", credentials: "include", headers: { "x-media-hub-request": "1" },
    })),
    onSuccess: (_result, id) => {
      queryClient.setQueryData<LibraryBookCard[]>(bookLibraryKey, (current) => current?.filter((book) => book.id !== id));
      void queryClient.invalidateQueries({ queryKey: ["book-search"] });
    },
  });
}

export function useUpdateBook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: BookPatch }) => readBookResponse<{ books: LibraryBookCard[] }>(await fetch(`/api/books/${encodeURIComponent(id)}`, {
      method: "PATCH", credentials: "include",
      headers: { "Content-Type": "application/json", "x-media-hub-request": "1" },
      body: JSON.stringify(patch),
    })),
    onSuccess: (result) => {
      queryClient.setQueryData<LibraryBookCard[]>(bookLibraryKey, (current) => {
        if (!current) return current;
        const byId = new Map(result.books.map((book) => [book.id, book]));
        return current.map((book) => byId.get(book.id) ?? book);
      });
    },
  });
}

export function BookStatusMenu({ book }: { book: LibraryBookCard }) {
  const update = useUpdateBook();
  const [open, setOpen] = useState(false);
  const config = readingStatusStyles[book.status];
  const Icon = config.icon;
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" title={`Change status for ${book.title}`} aria-label={`Change status for ${book.title}`}
          disabled={update.isPending} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}
          className={cn("flex items-center gap-0.5 rounded-lg border border-white/10 bg-black/70 px-2 py-1.5 text-xs font-semibold backdrop-blur-sm transition-all", config.hoverClass)}>
          {update.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin text-white" /> : <Icon className={cn("h-3.5 w-3.5", config.color)} />}
          <ChevronDown className="ml-0.5 h-2.5 w-2.5 text-white/60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="z-50 w-44" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}>
        {(Object.keys(readingStatusLabels) as ReadingStatus[]).map((status) => {
          const option = readingStatusStyles[status];
          const OptionIcon = option.icon;
          return (
            <DropdownMenuItem key={status} className={cn("cursor-pointer", book.status === status && "bg-muted")}
              onPointerDown={(event) => event.stopPropagation()}
              onSelect={() => update.mutate({ id: book.id, patch: { status } }, { onError: () => setOpen(true) })}>
              <OptionIcon className={cn("mr-2 h-4 w-4", option.color)} />
              {readingStatusLabels[status]}
              {book.status === status && <span className="ml-auto text-[10px] text-muted-foreground">✓</span>}
            </DropdownMenuItem>
          );
        })}
        {update.error && <p role="alert" className="px-2 py-1.5 text-xs text-destructive">{update.error.message}</p>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function OwnedStar({ book }: { book: LibraryBookCard }) {
  const update = useUpdateBook();
  const owned = book.owned === true;
  return (
    <button type="button" aria-pressed={owned}
      aria-label={owned ? `Remove ${book.title} from Book Shelf` : `Add ${book.title} to Book Shelf`}
      className="absolute right-2 top-2 z-20 rounded-full p-0.5"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (update.isPending) return;
        update.mutate({ id: book.id, patch: { owned: !owned } });
      }}>
      {update.isPending ? <Loader2 aria-hidden="true" className="size-5 animate-spin text-white drop-shadow" /> : (
        <Star aria-hidden="true" strokeWidth={1.75} className={cn("size-5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]", owned ? "fill-amber-500 text-amber-500" : "fill-none text-white")} />
      )}
      {update.error && <span className="sr-only">{update.error.message}</span>}
    </button>
  );
}

function RemoveSavedBookButton({ book, onRemove, pending }: { book: LibraryBookCard; onRemove: () => void; pending?: boolean }) {
  return (
    <button type="button" aria-label={`Remove ${book.title} from saved books`} disabled={pending}
      className="absolute left-2 bottom-2 z-30 flex size-7 items-center justify-center rounded-full bg-black/75 text-white opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!pending) onRemove();
      }}>
      {pending ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <X aria-hidden="true" className="size-4" />}
    </button>
  );
}

export function BookCoverWithStatus({ book, children, showOwnership = false, onRemove, removePending = false, statusOnHover = false, dense = false }: {
  book: LibraryBookCard; children: ReactNode; showOwnership?: boolean; onRemove?: () => void; removePending?: boolean; statusOnHover?: boolean; dense?: boolean;
}) {
  const config = readingStatusStyles[book.status];
  return (
    <div className="group">
      {dense && (
        <div className={cn("h-1 w-full", config.barClass)} title={readingStatusLabels[book.status]}>
          <span className="sr-only">{readingStatusLabels[book.status]}</span>
        </div>
      )}
      <div className="relative">
        {children}
        {!dense && (
          <Badge className={cn("pointer-events-none absolute left-2 top-2 z-10 px-1.5 py-0.5 text-[10px] shadow-lg", config.badgeClass)}>
            {readingStatusLabels[book.status]}
          </Badge>
        )}
        {showOwnership && <OwnedStar book={book} />}
        {onRemove && <RemoveSavedBookButton book={book} onRemove={onRemove} pending={removePending} />}
        <div className={cn(
          "absolute bottom-2 right-2 z-20",
          statusOnHover && (dense
            ? "opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
            : "transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:has-[button:focus-visible]:opacity-100 [@media(hover:hover)]:has-[[data-state=open]]:opacity-100"),
        )}>
          <BookStatusMenu book={book} />
        </div>
      </div>
    </div>
  );
}

export function BookCover({ book, compact = false, hoverScale = false }: { book: LibraryBookCard; compact?: boolean; hoverScale?: boolean }) {
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const element = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!element.current) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "200px" });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { setFailedSources([]); }, [book.id, book.coverUrls?.[0], book.openLibrary?.coverUrl]);
  const coverIsbn = book.isbns.find((isbn) => localCoverIsbns.has(isbn));
  const localSrc = coverIsbn ? `${import.meta.env.BASE_URL}books/covers/${coverIsbn}.jpg` : undefined;
  const remoteSources = book.coverUrls?.length ? book.coverUrls : book.openLibrary?.coverUrls ?? [book.openLibrary?.coverUrl];
  const existingSrc = [...remoteSources, localSrc].find((candidate): candidate is string => typeof candidate === "string" && !failedSources.includes(candidate));
  const discovered = useQuery({
    queryKey: ["publisher-cover", book.id, book.isbns.join(","), book.openLibrary?.publishers.join(",")],
    enabled: visible && !existingSrc, retry: false, staleTime: 15 * 60_000,
    queryFn: async ({ signal }) => readBookResponse<{ url: string | null }>(await fetch(`/api/books/${encodeURIComponent(book.id)}/publisher-cover`, { credentials: "include", signal })),
  });
  const discoveredSrc = discovered.data?.url;
  const src = existingSrc ?? (discoveredSrc && !failedSources.includes(discoveredSrc) ? discoveredSrc : undefined);
  return (
    <div ref={element} className={cn("relative flex aspect-[2/3] flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-primary/15 via-muted to-background text-center", compact ? "p-1" : "gap-3 border-b p-4")}>
      {discovered.isFetching && !compact && <span role="status" className="text-xs text-muted-foreground">Söker omslag hos förlaget...</span>}
      {!compact && <BookOpen aria-hidden="true" className="size-6 shrink-0 text-primary" />}
      {(!compact || !src) && <span className={compact ? "line-clamp-4 font-serif text-[9px] leading-tight" : "line-clamp-6 font-serif text-lg leading-tight"}>{book.title}</span>}
      {!compact && bookAuthor(book) && <span className="line-clamp-2 text-xs text-muted-foreground">{bookAuthor(book)}</span>}
      {src && <img alt="" className={cn("absolute inset-0 size-full object-cover", hoverScale && "transition-transform duration-300 group-hover:scale-105")} decoding="async" loading={compact ? "eager" : "lazy"}
        onLoad={(event) => { if (event.currentTarget.naturalWidth <= 1 || event.currentTarget.naturalHeight <= 1) setFailedSources((current) => [...current, src]); }}
        onError={() => setFailedSources((current) => [...current, src])} src={src} />}
    </div>
  );
}

export async function readBookResponse<T>(response: Response): Promise<T> {
  if (response.status === 401) throw new Error("Sign in again to access your book library.");
  if (response.status === 413) throw new Error("Choose CSV files with a combined size below 4 MB.");
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("The book service did not return a valid response. Try again.");
  }
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "The request failed.");
  return body as T;
}
