import { Link } from "wouter";
import { Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn, getTmdbImageUrl } from "@/lib/utils";
import { MediaItem, WatchlistItem, Genre } from "@workspace/api-client-react";
import { TvProgressBar } from "./tv-progress-bar";
import { WatchStatusBadge } from "./watch-status-badge";
import { QuickAddButton } from "./quick-add-button";
import { WATCHLIST_STATUS_BY_VALUE } from "@/lib/watchlist-status";

interface MediaCardProps {
  item: MediaItem | WatchlistItem;
  genres?: { movieGenres: Genre[]; tvGenres: Genre[] };
  className?: string;
  showStatus?: boolean;
  showProgress?: boolean;
  variant?: "default" | "tracking" | "dense";
}

export function MediaCard({
  item,
  genres,
  className,
  showStatus = true,
  showProgress = false,
  variant = "default",
}: MediaCardProps) {
  const isWatchlistItem = "status" in item;
  const status = isWatchlistItem ? item.status : null;
  const userRating = isWatchlistItem ? item.userRating : null;
  const tmdbRating = item.voteAverage;

  const imageUrl = getTmdbImageUrl(item.posterPath, "poster") ?? getTmdbImageUrl(item.backdropPath, "backdrop");
  const statusConfig = status ? WATCHLIST_STATUS_BY_VALUE[status] : null;
  const detailHref = `/media/${item.mediaType}/${item.tmdbId}`;

  const isTracking = variant === "tracking";
  const isDense = variant === "dense";

  return (
    <div className={cn("group relative flex flex-col", isDense ? "gap-1" : "gap-2", className)}>
      <div
        className={cn(
          "overflow-hidden bg-muted transition-all duration-300",
          isDense
            ? "rounded-md border border-border/30 shadow-sm group-hover:border-primary/40"
            : isTracking
              ? "rounded-2xl border border-border/40 shadow-lg group-hover:shadow-xl"
              : "rounded-lg shadow-sm group-hover:shadow-md group-hover:scale-[1.02]",
        )}
      >
        {isDense && isWatchlistItem && statusConfig && showStatus && (
          <div className={cn("h-1 w-full", statusConfig.barClass)} title={statusConfig.label}>
            <span className="sr-only">{statusConfig.label}</span>
          </div>
        )}
        <div className="relative aspect-[2/3]">
        <Link href={detailHref} className="absolute inset-0 z-0 block" title={item.title}>
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={item.title}
              className={cn(
                "h-full w-full object-cover transition-transform duration-300",
                !isDense && "group-hover:scale-105",
              )}
              loading="lazy"
            />
          ) : (
            <div
              className={cn(
                "flex h-full w-full items-center justify-center bg-card text-center text-muted-foreground",
                isDense ? "p-1 text-[10px] leading-tight" : "p-4",
              )}
            >
              {item.title}
            </div>
          )}
        </Link>

        {isWatchlistItem && statusConfig && showStatus && !isDense && (
          <Badge
            className={cn(
              "pointer-events-none absolute left-3 top-3 z-10 text-[11px] uppercase tracking-wide shadow-lg",
              statusConfig.badgeClass,
            )}
          >
            {statusConfig.label}
          </Badge>
        )}
        {!isWatchlistItem && showStatus && !isDense && (
          <WatchStatusBadge mediaType={item.mediaType as "movie" | "tv"} tmdbId={item.tmdbId} />
        )}

        {!isDense && (
          <div className="pointer-events-none absolute right-3 top-3 z-10 flex flex-col items-end gap-1">
            {tmdbRating != null && (
              <div className="flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-xs font-medium text-white backdrop-blur-sm">
                <Star className="h-3 w-3 fill-primary/80 text-primary" />
                <span>{tmdbRating.toFixed(1)}</span>
              </div>
            )}
            {userRating != null && (
              <div className="flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-xs font-medium text-amber-400 backdrop-blur-sm">
                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                <span>{userRating.toFixed(1)}</span>
              </div>
            )}
            {tmdbRating == null && userRating == null && (
              <div className="flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-xs font-medium text-white backdrop-blur-sm">
                <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" />
                <span>NR</span>
              </div>
            )}
          </div>
        )}

        {isDense ? (
          <div className="absolute bottom-1.5 right-1.5 z-20 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
            <QuickAddButton
              mediaType={item.mediaType as "movie" | "tv"}
              tmdbId={item.tmdbId}
              statusOnly={isWatchlistItem}
              dense
            />
          </div>
        ) : isTracking && isWatchlistItem ? (
          <div className="absolute bottom-3 right-3 z-20 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:has-[button:focus-visible]:opacity-100 [@media(hover:hover)]:has-[[data-state=open]]:opacity-100">
            <QuickAddButton mediaType={item.mediaType} tmdbId={item.tmdbId} statusOnly />
          </div>
        ) : (
          <>
            <div className="absolute bottom-2 right-2 z-20">
              <QuickAddButton mediaType={item.mediaType as "movie" | "tv"} tmdbId={item.tmdbId} />
            </div>

            {item.overview && (
              <div className="pointer-events-none absolute inset-0 z-[1] flex flex-col justify-end bg-gradient-to-t from-black/80 via-transparent to-transparent p-3 opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                <div className="line-clamp-3 pr-12 text-sm font-medium text-white">{item.overview}</div>
              </div>
            )}
          </>
        )}
        </div>
      </div>

      {!isDense && (
        <Link href={detailHref} className="block px-1">
          <h3
            className={cn(
              "leading-tight line-clamp-1 transition-colors group-hover:text-primary",
              isTracking ? "text-sm font-bold" : "text-sm font-semibold",
            )}
          >
            {item.title}
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {item.releaseDate ? new Date(item.releaseDate).getFullYear() : "TBA"} •{" "}
            {item.mediaType === "movie" ? "Movie" : "TV"}
          </p>
          {showProgress && item.mediaType === "tv" && <TvProgressBar tmdbId={item.tmdbId} />}
        </Link>
      )}
    </div>
  );
}
