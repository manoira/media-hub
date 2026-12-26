import { ReactNode, useState } from "react";
import { ArrowDownUp, Filter, Grid2X2, LayoutGrid, LayoutList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { ListViewMode } from "@/hooks/use-list-view-mode";

interface SortOption {
  value: string;
  label: string;
}

interface ListDisplayControlsProps {
  viewMode?: ListViewMode;
  onViewModeChange?: (mode: ListViewMode) => void;
  sortLabel: string;
  sortOptions: SortOption[];
  currentSort: string;
  onSortChange: (value: string) => void;
  filterPanel: ReactNode;
  filterActive?: boolean;
  trailing?: ReactNode;
}

export function ListDisplayControls({
  viewMode,
  onViewModeChange,
  sortLabel,
  sortOptions,
  currentSort,
  onSortChange,
  filterPanel,
  filterActive = false,
  trailing,
}: ListDisplayControlsProps) {
  const [filterOpen, setFilterOpen] = useState(false);

  return (
    <div className="ml-auto flex items-center gap-2">
      {viewMode && onViewModeChange ? (
        <div className="flex rounded-lg border border-border/40 bg-muted/50 p-1">
          <Button
            type="button"
            size="icon"
            variant={viewMode === "list" ? "secondary" : "ghost"}
            className="h-7 w-7"
            onClick={() => onViewModeChange("list")}
            aria-label="List view"
            aria-pressed={viewMode === "list"}
          >
            <LayoutList className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant={viewMode === "grid" ? "secondary" : "ghost"}
            className="h-7 w-7"
            onClick={() => onViewModeChange("grid")}
            aria-label="Grid view"
            aria-pressed={viewMode === "grid"}
          >
            <Grid2X2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant={viewMode === "dense" ? "secondary" : "ghost"}
            className="h-7 w-7"
            onClick={() => onViewModeChange("dense")}
            aria-label="Dense overview"
            aria-pressed={viewMode === "dense"}
            title="Dense overview"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : null}

      <Popover open={filterOpen} onOpenChange={setFilterOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn("h-8 gap-2 text-xs", filterActive && "border-primary")}
          >
            <Filter className="h-3.5 w-3.5 text-primary" />
            Filter
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 space-y-4">
          {filterPanel}
        </PopoverContent>
      </Popover>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Sort: ${sortLabel}`}>
            <ArrowDownUp className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {sortOptions.map((opt) => (
            <DropdownMenuItem
              key={opt.value}
              className={cn("cursor-pointer", currentSort === opt.value && "bg-muted")}
              onClick={() => onSortChange(opt.value)}
            >
              {opt.label}
              {currentSort === opt.value ? (
                <span className="ml-auto text-[10px] text-muted-foreground">✓</span>
              ) : null}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      {trailing}
    </div>
  );
}
