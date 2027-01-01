import { ReactNode } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { ListViewMode } from "@/hooks/use-list-view-mode";
import { ListDisplayControls } from "@/components/lists/list-display-controls";

export type MediaTypeTab = "all" | "movie" | "tv";

interface SortOption {
  value: string;
  label: string;
}

interface SharedFilterBarProps {
  mediaType?: MediaTypeTab;
  onMediaTypeChange?: (type: MediaTypeTab) => void;
  itemCount: number;
  itemLabel?: string;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  searchPlaceholder?: string;
  searchAriaLabel?: string;
  leading?: ReactNode;
  viewMode?: ListViewMode;
  onViewModeChange?: (mode: ListViewMode) => void;
  sortLabel: string;
  sortOptions: SortOption[];
  currentSort: string;
  onSortChange: (value: string) => void;
  filterPanel: ReactNode;
  filterActive?: boolean;
  trailing?: ReactNode;
  className?: string;
}

export function SharedFilterBar({
  mediaType,
  onMediaTypeChange,
  itemCount,
  itemLabel = "Items",
  searchQuery,
  onSearchChange,
  searchPlaceholder = "Search...",
  searchAriaLabel,
  leading,
  viewMode,
  onViewModeChange,
  sortLabel,
  sortOptions,
  currentSort,
  onSortChange,
  filterPanel,
  filterActive = false,
  trailing,
  className,
}: SharedFilterBarProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-4 rounded-2xl border border-border/60 bg-card/40 p-4",
        className,
      )}
    >
      {mediaType && onMediaTypeChange ? (
        <div className="flex rounded-lg border border-border/40 bg-muted/50 p-1">
          {(["all", "movie", "tv"] as const).map((type) => (
            <Button
              key={type}
              type="button"
              size="sm"
              variant={mediaType === type ? "secondary" : "ghost"}
              className="h-7 px-3 text-xs"
              onClick={() => onMediaTypeChange(type)}
            >
              {type === "all" ? "All" : type === "movie" ? "Movies" : "TV-Series"}
            </Button>
          ))}
        </div>
      ) : null}

      {leading}

      <span className="text-xs font-medium text-muted-foreground" aria-live="polite">
        {itemCount} {itemLabel}
      </span>

      <div className="relative min-w-[220px] flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label={searchAriaLabel}
          className="h-8 border-border/40 bg-muted/30 pl-9 pr-8 text-xs [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
        />
        {searchQuery ? (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            aria-label="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <ListDisplayControls
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
        sortLabel={sortLabel}
        sortOptions={sortOptions}
        currentSort={currentSort}
        onSortChange={onSortChange}
        filterPanel={filterPanel}
        filterActive={filterActive}
        trailing={trailing}
      />
    </div>
  );
}
