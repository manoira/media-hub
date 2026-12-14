import { useState } from "react";
import { Link } from "wouter";
import type { CustomListSummary } from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EditListDialog } from "@/components/lists/edit-list-dialog";
import { getTmdbImageUrl } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";

function listKindLabel(kind: string, smartMode?: string | null) {
  if (kind === "manual") return "Manual";
  if (smartMode === "live") return "Smart · Live";
  return "Smart · Snapshot";
}

interface ListCollectionCardProps {
  list: CustomListSummary;
  onDelete: () => void;
  className?: string;
}

export function ListCollectionCard({ list, onDelete, className }: ListCollectionCardProps) {
  const [editOpen, setEditOpen] = useState(false);
  const posters = list.previewPosters ?? [];
  const slots = Array.from({ length: 4 }, (_, i) => posters[i] ?? null);

  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-2xl border border-border/60 bg-card/50 transition-colors hover:border-primary/40",
        className,
      )}
    >
      <Link href={`/lists/${list.id}`} className="relative block">
        {/* Wider than video so cards stay shorter in height for a denser overview. */}
        <div className="grid aspect-[5/2] grid-cols-2 gap-0.5 bg-black sm:aspect-[3/1]">
          {slots.map((poster, i) => (
            <div key={i} className="relative overflow-hidden bg-muted">
              {poster ? (
                <img
                  src={getTmdbImageUrl(poster, "poster") ?? undefined}
                  alt=""
                  className="h-full w-full object-cover object-center opacity-80 transition-opacity group-hover:opacity-60"
                  loading="lazy"
                />
              ) : (
                <div className="h-full w-full bg-muted/80" />
              )}
            </div>
          ))}
        </div>

        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />

        <div className="pointer-events-none absolute inset-x-0 bottom-0 space-y-0.5 p-3 sm:p-3.5">
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="text-[9px]">
              {listKindLabel(list.kind, list.smartMode)}
            </Badge>
            <span className="text-[10px] text-muted-foreground">
              Updated {new Date(list.updatedAt).toLocaleDateString()}
            </span>
          </div>
          <h3 className="text-base font-bold tracking-tight text-white transition-colors group-hover:text-primary sm:text-lg">
            {list.name}
          </h3>
          <p className="text-xs text-gray-300 sm:text-sm">
            {list.itemCount} title{list.itemCount === 1 ? "" : "s"}
          </p>
        </div>
      </Link>

      <div className="absolute right-2 top-2 z-10">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="secondary"
              className="h-8 w-8 rounded-full bg-black/40 opacity-100 backdrop-blur-md sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
              aria-label={`Actions for ${list.name}`}
              onClick={(e) => e.stopPropagation()}
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <Link href={`/lists/${list.id}`}>Open list</Link>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer"
              onSelect={() => setEditOpen(true)}
            >
              <Pencil className="mr-2 h-4 w-4" />
              Edit list
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="cursor-pointer text-destructive focus:text-destructive"
              onClick={onDelete}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete list
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <EditListDialog list={list} open={editOpen} onOpenChange={setEditOpen} />
    </div>
  );
}
