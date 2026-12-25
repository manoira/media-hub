import { MultiFilterMenu } from "@/components/media/multi-filter-menu";
import { Separator } from "@/components/ui/separator";
import type { OwnedFormat, ReadingFormat, ReadingStatus } from "@/components/book-cover";
import {
  BOOK_COVER_OPTIONS,
  BOOK_FORMAT_OPTIONS,
  BOOK_SHELF_OPTIONS,
  BOOK_STATUS_OPTIONS,
  BOOK_YEAR_OPTIONS,
  type BookCoverFilter,
  type BookShelfFilter,
} from "@/lib/book-filters";

interface FilterOption<T extends string | number> {
  label: string;
  value: T;
}

interface BookFilterPanelProps {
  showStatus?: boolean;
  showShelf?: boolean;
  showOwnedFormats?: boolean;
  selectedStatuses: ReadingStatus[];
  onStatusesChange: (statuses: ReadingStatus[]) => void;
  selectedYearKeys: string[];
  onYearKeysChange: (keys: string[]) => void;
  tagOptions: FilterOption<string>[];
  selectedTags: string[];
  onTagsChange: (tags: string[]) => void;
  selectedFormats: ReadingFormat[];
  onFormatsChange: (formats: ReadingFormat[]) => void;
  selectedCovers: BookCoverFilter[];
  onCoversChange: (covers: BookCoverFilter[]) => void;
  selectedShelf: BookShelfFilter[];
  onShelfChange: (shelf: BookShelfFilter[]) => void;
  ownedFormatOptions?: FilterOption<OwnedFormat>[];
  selectedOwnedFormats?: OwnedFormat[];
  onOwnedFormatsChange?: (formats: OwnedFormat[]) => void;
}

export function BookFilterPanel({
  showStatus = true,
  showShelf = true,
  showOwnedFormats = false,
  selectedStatuses,
  onStatusesChange,
  selectedYearKeys,
  onYearKeysChange,
  tagOptions,
  selectedTags,
  onTagsChange,
  selectedFormats,
  onFormatsChange,
  selectedCovers,
  onCoversChange,
  selectedShelf,
  onShelfChange,
  ownedFormatOptions = [],
  selectedOwnedFormats = [],
  onOwnedFormatsChange,
}: BookFilterPanelProps) {
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">Filters combine with AND. Several choices inside one filter combine with OR.</p>
      <Separator />
      <div className="flex flex-wrap gap-2">
        {showStatus ? (
          <MultiFilterMenu
            label="Status"
            options={BOOK_STATUS_OPTIONS}
            selected={selectedStatuses}
            onChange={onStatusesChange}
          />
        ) : null}
        <MultiFilterMenu
          label="Year"
          options={BOOK_YEAR_OPTIONS}
          selected={selectedYearKeys}
          onChange={onYearKeysChange}
        />
        <MultiFilterMenu
          label="Tag"
          options={tagOptions}
          selected={selectedTags}
          onChange={onTagsChange}
        />
        <MultiFilterMenu
          label="Format"
          options={BOOK_FORMAT_OPTIONS}
          selected={selectedFormats}
          onChange={onFormatsChange}
        />
        <MultiFilterMenu
          label="Cover"
          options={BOOK_COVER_OPTIONS}
          selected={selectedCovers}
          onChange={onCoversChange}
        />
        {showShelf ? (
          <MultiFilterMenu
            label="Shelf"
            options={BOOK_SHELF_OPTIONS}
            selected={selectedShelf}
            onChange={onShelfChange}
          />
        ) : null}
        {showOwnedFormats && onOwnedFormatsChange ? (
          <MultiFilterMenu
            label="Owned format"
            options={ownedFormatOptions}
            selected={selectedOwnedFormats}
            onChange={onOwnedFormatsChange}
          />
        ) : null}
      </div>
    </div>
  );
}
