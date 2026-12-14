import { useState } from "react";
import { BookmarkPlus, EyeOff, Loader2, ChevronDown } from "lucide-react";
import {
  useAddToWatchlist,
  useUpdateWatchlistItem,
  useRemoveFromWatchlist,
  getGetWatchStatusQueryKey,
  getGetWatchlistQueryKey,
  getGetStatsSummaryQueryKey,
  WatchlistInputStatus,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useWatchlistIndex } from "@/hooks/use-watchlist-index";
import {
  WATCHLIST_STATUS_BY_VALUE,
  WATCHLIST_STATUS_OPTIONS,
  QUICK_ADD_DEFAULT_HOVER,
} from "@/lib/watchlist-status";

interface QuickAddButtonProps {
  mediaType: "movie" | "tv";
  tmdbId: number;
  className?: string;
  statusOnly?: boolean;
  /** Larger, higher-contrast trigger for dense overview cards. */
  dense?: boolean;
}

export function QuickAddButton({ mediaType, tmdbId, className, statusOnly = false, dense = false }: QuickAddButtonProps) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const { getEntry } = useWatchlistIndex();
  const entry = getEntry(mediaType, tmdbId);

  const addToWatchlist = useAddToWatchlist();
  const updateWatchlistItem = useUpdateWatchlistItem();
  const removeFromWatchlist = useRemoveFromWatchlist();
  const isPending = addToWatchlist.isPending || updateWatchlistItem.isPending || removeFromWatchlist.isPending;

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: getGetWatchStatusQueryKey(mediaType, tmdbId) });
    queryClient.invalidateQueries({ queryKey: getGetWatchlistQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetStatsSummaryQueryKey() });
  };

  const handleSelect = (newStatus: WatchlistInputStatus | null) => {
    setOpen(false);
    if (!newStatus) {
      if (entry) {
        removeFromWatchlist.mutate({ id: entry.id }, { onSuccess: invalidate });
      }
      return;
    }
    if (entry) {
      updateWatchlistItem.mutate(
        { id: entry.id, data: { status: newStatus } },
        { onSuccess: invalidate },
      );
    } else {
      addToWatchlist.mutate(
        { data: { tmdbId, mediaType, status: newStatus } },
        { onSuccess: invalidate },
      );
    }
  };

  const currentStatus = entry?.status;
  const activeConfig = currentStatus ? WATCHLIST_STATUS_BY_VALUE[currentStatus] : null;
  const Icon = activeConfig?.icon ?? BookmarkPlus;
  const iconColor = activeConfig?.color ?? "text-white";
  const hoverClass = activeConfig?.quickAddHoverClass ?? QUICK_ADD_DEFAULT_HOVER;
  const triggerLabel = statusOnly ? "Change status" : "Add to list";

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={!statusOnly}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={triggerLabel}
          aria-label={triggerLabel}
          onClick={statusOnly ? undefined : (e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          onPointerDown={(e) => e.stopPropagation()}
          disabled={isPending}
          className={cn(
            "flex items-center font-semibold transition-all",
            dense
              ? "h-9 min-w-9 gap-0.5 rounded-md border border-white/35 bg-black/90 px-1.5 shadow-md backdrop-blur-sm"
              : "gap-0.5 rounded-lg border border-white/10 bg-black/70 px-2 py-1.5 text-xs backdrop-blur-sm",
            hoverClass,
            className,
          )}
        >
          {isPending ? (
            <Loader2 className={cn("animate-spin text-white", dense ? "h-[18px] w-[18px]" : "h-3.5 w-3.5")} />
          ) : (
            <Icon className={cn(dense ? "h-[18px] w-[18px]" : "h-3.5 w-3.5", iconColor, dense && "drop-shadow")} />
          )}
          <ChevronDown className={cn(dense ? "h-3.5 w-3.5 text-white/90" : "ml-0.5 h-2.5 w-2.5 text-white/60")} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side="top"
        className="z-50 min-w-0 w-auto p-1.5"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <TooltipProvider delayDuration={200}>
          <div className="flex items-center gap-0.5" role="group" aria-label="Watch status">
            {WATCHLIST_STATUS_OPTIONS.map((opt) => {
              const OptionIcon = opt.icon;
              const selected = currentStatus === opt.value;
              return (
                <Tooltip key={opt.value}>
                  <TooltipTrigger asChild>
                    <DropdownMenuItem
                      onSelect={() => handleSelect(opt.value)}
                      onPointerDown={(e) => e.stopPropagation()}
                      title={opt.label}
                      aria-label={opt.label}
                      aria-checked={selected}
                      role="menuitemradio"
                      className={cn(
                        "h-8 w-8 cursor-pointer justify-center rounded-md p-0",
                        selected && "bg-muted ring-1 ring-border",
                      )}
                    >
                      <OptionIcon className={cn("h-4 w-4", opt.color)} aria-hidden="true" />
                      <span className="sr-only">{opt.label}</span>
                    </DropdownMenuItem>
                  </TooltipTrigger>
                  <TooltipContent side="top">{opt.label}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </TooltipProvider>
        {currentStatus && !statusOnly && (
          <>
            <DropdownMenuSeparator className="my-1" />
            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuItem
                    onSelect={() => handleSelect(null)}
                    onPointerDown={(e) => e.stopPropagation()}
                    title="Remove from list"
                    aria-label="Remove from list"
                    className="h-8 cursor-pointer justify-center rounded-md p-0 text-destructive focus:text-destructive"
                  >
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                    <span className="sr-only">Remove from list</span>
                  </DropdownMenuItem>
                </TooltipTrigger>
                <TooltipContent side="bottom">Remove from list</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
