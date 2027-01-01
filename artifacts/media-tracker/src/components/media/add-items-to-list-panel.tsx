import { useEffect, useMemo, useState } from "react";
import {
  useAddCustomListItem,
  getGetCustomListQueryKey,
  useSearchMedia,
  getSearchMediaQueryKey,
  useGetWatchlist,
  getGetWatchlistQueryKey,
} from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Search, Plus, Loader2, X } from "lucide-react";
import { matchesWatchlistQuery } from "@/lib/watchlist-filters";
import { WATCHLIST_STATUS_BY_VALUE } from "@/lib/watchlist-status";
import { getTmdbImageUrl, cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { useWatchlistIndex } from "@/hooks/use-watchlist-index";

interface AddItemsToListPanelProps {
  listId: number;
  listMembershipKeys: Set<string>;
  /** Drop outer card chrome when embedded in a dialog. */
  embedded?: boolean;
}

type UnifiedCandidate = {
  key: string;
  tmdbId: number;
  mediaType: "movie" | "tv";
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  voteAverage: number | null;
  watchlistId?: number;
  status?: string;
};

function mediaKey(mediaType: string, tmdbId: number) {
  return `${mediaType}:${tmdbId}`;
}

export function AddItemsToListPanel({ listId, listMembershipKeys, embedded = false }: AddItemsToListPanelProps) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const queryClient = useQueryClient();
  const { getEntry } = useWatchlistIndex();

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 400);
    return () => clearTimeout(timer);
  }, [query]);

  const { data: watchlist, isLoading: watchlistLoading } = useGetWatchlist(undefined, {
    query: { queryKey: getGetWatchlistQueryKey() },
  });

  const { data: searchResults, isLoading: searchLoading } = useSearchMedia(
    { query: debouncedQuery },
    {
      query: {
        enabled: debouncedQuery.trim().length > 0,
        queryKey: getSearchMediaQueryKey({ query: debouncedQuery }),
      },
    },
  );

  const addItem = useAddCustomListItem();

  const candidates = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return [] as UnifiedCandidate[];

    const byKey = new Map<string, UnifiedCandidate>();

    for (const item of watchlist ?? []) {
      if (!matchesWatchlistQuery(item.title, trimmed)) continue;
      const key = mediaKey(item.mediaType, item.tmdbId);
      if (listMembershipKeys.has(key)) continue;
      byKey.set(key, {
        key,
        tmdbId: item.tmdbId,
        mediaType: item.mediaType as "movie" | "tv",
        title: item.title,
        posterPath: item.posterPath ?? null,
        releaseDate: item.releaseDate ?? null,
        voteAverage: item.voteAverage ?? null,
        watchlistId: item.id,
        status: item.status,
      });
    }

    for (const item of searchResults?.results ?? []) {
      const key = mediaKey(item.mediaType, item.tmdbId);
      if (listMembershipKeys.has(key)) continue;
      const tracked = getEntry(item.mediaType as "movie" | "tv", item.tmdbId);
      const existing = byKey.get(key);
      if (existing) {
        if (!existing.status && tracked) {
          existing.watchlistId = tracked.id;
          existing.status = tracked.status;
        }
        continue;
      }
      byKey.set(key, {
        key,
        tmdbId: item.tmdbId,
        mediaType: item.mediaType as "movie" | "tv",
        title: item.title,
        posterPath: item.posterPath ?? null,
        releaseDate: item.releaseDate ?? null,
        voteAverage: item.voteAverage ?? null,
        watchlistId: tracked?.id,
        status: tracked?.status,
      });
    }

    return Array.from(byKey.values()).slice(0, 16);
  }, [watchlist, searchResults, query, listMembershipKeys, getEntry]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: getGetCustomListQueryKey(listId) });
  };

  const handleAdd = (item: UnifiedCandidate) => {
    if (item.watchlistId != null) {
      addItem.mutate(
        { id: listId, data: { watchlistId: item.watchlistId } },
        { onSuccess: invalidate },
      );
      return;
    }
    addItem.mutate(
      {
        id: listId,
        data: {
          tmdbId: item.tmdbId,
          mediaType: item.mediaType,
          title: item.title,
          posterPath: item.posterPath,
          releaseDate: item.releaseDate,
          voteAverage: item.voteAverage,
        },
      },
      { onSuccess: invalidate },
    );
  };

  const isLoading =
    (watchlistLoading || searchLoading) && query.trim().length > 0;

  return (
    <div className={cn("space-y-4", !embedded && "rounded-xl border border-border/50 bg-card/30 p-5")}>
      {!embedded ? (
        <div>
          <h2 className="text-lg font-semibold">Add titles</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Search your library and TMDB. Titles you already track show their watch status.
          </p>
        </div>
      ) : null}

      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          type="search"
          placeholder="Search movies & TV..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="pl-8 pr-8"
          autoComplete="off"
          autoFocus={embedded}
        />
        {query ? (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
            aria-label="Clear search"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {isLoading ? <p className="text-sm text-muted-foreground">Searching...</p> : null}

      {!isLoading && query.trim() && candidates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No matches found, or they are already in this list.
        </p>
      ) : null}

      {candidates.length > 0 ? (
        <ul className="max-h-[50vh] overflow-y-auto divide-y divide-border/50 rounded-lg border border-border/50">
          {candidates.map((item) => (
            <UnifiedSearchRow
              key={item.key}
              item={item}
              isAdding={addItem.isPending}
              onAdd={() => handleAdd(item)}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function UnifiedSearchRow({
  item,
  isAdding,
  onAdd,
}: {
  item: UnifiedCandidate;
  isAdding: boolean;
  onAdd: () => void;
}) {
  const posterUrl = getTmdbImageUrl(item.posterPath, "poster");
  const statusConfig = item.status ? WATCHLIST_STATUS_BY_VALUE[item.status as keyof typeof WATCHLIST_STATUS_BY_VALUE] : null;

  return (
    <li className="flex items-center gap-3 bg-background/50 p-3 transition-colors hover:bg-muted/30">
      <Link href={`/media/${item.mediaType}/${item.tmdbId}`} className="shrink-0">
        {posterUrl ? (
          <img
            src={posterUrl}
            alt=""
            className="h-14 w-10 rounded object-cover bg-muted"
            loading="lazy"
          />
        ) : (
          <div className="flex h-14 w-10 items-center justify-center rounded bg-muted p-1 text-center text-[10px] text-muted-foreground">
            {item.title.slice(0, 8)}
          </div>
        )}
      </Link>

      <div className="min-w-0 flex-1">
        <Link
          href={`/media/${item.mediaType}/${item.tmdbId}`}
          className="block truncate text-sm font-medium hover:text-primary"
        >
          {item.title}
        </Link>
        <div className="mt-0.5 flex flex-wrap items-center gap-2">
          {statusConfig ? (
            <Badge variant="outline" className={cn("px-1.5 py-0 text-[10px]", statusConfig.badgeClass)}>
              {statusConfig.label}
            </Badge>
          ) : (
            <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
              Not tracked
            </Badge>
          )}
          <span className="text-xs text-muted-foreground">
            {item.mediaType === "movie" ? "Movie" : "TV"}
            {item.releaseDate ? ` · ${item.releaseDate.slice(0, 4)}` : ""}
          </span>
        </div>
      </div>

      <Button
        size="sm"
        variant="secondary"
        className="shrink-0 gap-1"
        disabled={isAdding}
        onClick={onAdd}
      >
        {isAdding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
        Add
      </Button>
    </li>
  );
}
