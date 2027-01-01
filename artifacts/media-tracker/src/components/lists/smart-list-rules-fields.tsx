import { useMemo } from "react";
import {
  useGetGenres,
  getGetGenresQueryKey,
  type ListRules,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiFilterMenu } from "@/components/media/multi-filter-menu";
import {
  STATUS_OPTIONS,
  LANGUAGE_OPTIONS,
  YEAR_OPTIONS,
  RATING_OPTIONS,
  encodeYearRange,
  decodeYearRange,
  isYearRangeActive,
} from "@/lib/browse-filters";

const YEAR_FILTER_OPTIONS = YEAR_OPTIONS.filter(isYearRangeActive).map(opt => ({
  label: opt.label,
  value: encodeYearRange(opt)!,
}));

const RATING_FILTER_OPTIONS = RATING_OPTIONS.filter(
  (opt): opt is { label: string; value: number } => opt.value !== undefined,
);

const LANGUAGE_FILTER_OPTIONS = LANGUAGE_OPTIONS.filter(
  (opt): opt is { label: string; value: string } => opt.value !== undefined,
);

export type SmartListRulesState = {
  smartMode: "live" | "snapshot";
  mediaType?: "movie" | "tv";
  statuses: string[];
  genres: number[];
  languages: string[];
  minRatings: number[];
  yearRangeKeys: string[];
  tagQuery: string;
  keywordIds: number[];
  countries: string[];
  runtimeBelow: string;
  minUserRatings: number[];
  preview: string | null;
};

export function createSmartListRulesState(initialRules: ListRules = {}): SmartListRulesState {
  return {
    smartMode: "live",
    mediaType: initialRules.mediaType,
    statuses: initialRules.statuses ?? [],
    genres: initialRules.genreIds ?? [],
    languages: initialRules.languages ?? [],
    minRatings: initialRules.minRatings ?? [],
    yearRangeKeys: (initialRules.yearRanges ?? [])
      .map(encodeYearRange)
      .filter((v): v is string => v !== null),
    tagQuery: "",
    keywordIds: initialRules.keywordIds ?? [],
    countries: initialRules.productionCountries ?? [],
    runtimeBelow: initialRules.runtimeBelow ? String(initialRules.runtimeBelow) : "",
    minUserRatings: initialRules.minUserRatings ?? [],
    preview: null,
  };
}

export function buildListRulesFromState(state: SmartListRulesState): ListRules {
  const yearRanges = state.yearRangeKeys
    .map(key => decodeYearRange(key))
    .filter((r): r is NonNullable<typeof r> => r !== null);
  const rules: ListRules = {};
  if (state.mediaType) rules.mediaType = state.mediaType;
  if (state.statuses.length) rules.statuses = state.statuses as ListRules["statuses"];
  if (state.genres.length) rules.genreIds = state.genres;
  if (state.languages.length) rules.languages = state.languages;
  if (state.minRatings.length) rules.minRatings = state.minRatings;
  if (state.countries.length) rules.productionCountries = state.countries;
  if (state.runtimeBelow.trim()) rules.runtimeBelow = Number(state.runtimeBelow);
  if (state.minUserRatings.length) rules.minUserRatings = state.minUserRatings;
  if (yearRanges.length) rules.yearRanges = yearRanges;
  if (state.keywordIds.length) rules.keywordIds = state.keywordIds;
  return Object.keys(rules).length > 0 ? rules : {};
}

interface SmartListRulesFieldsProps {
  value: SmartListRulesState;
  onChange: (next: SmartListRulesState) => void;
  idPrefix?: string;
}

export function SmartListRulesFields({
  value,
  onChange,
  idPrefix = "list",
}: SmartListRulesFieldsProps) {
  const { data: genreData } = useGetGenres({ query: { queryKey: getGetGenresQueryKey() } });

  const activeGenres = useMemo(() => {
    if (value.mediaType === "movie") return genreData?.movieGenres ?? [];
    if (value.mediaType === "tv") return genreData?.tvGenres ?? [];
    const merged = new Map<number, { id: number; name: string }>();
    for (const g of genreData?.movieGenres ?? []) merged.set(g.id, g);
    for (const g of genreData?.tvGenres ?? []) merged.set(g.id, g);
    return Array.from(merged.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [value.mediaType, genreData]);

  const patch = (partial: Partial<SmartListRulesState>) => onChange({ ...value, ...partial });

  async function previewRules() {
    const response = await fetch("/api/v2/rules/preview", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", "x-media-hub-request": "1" },
      body: JSON.stringify({ rules: buildListRulesFromState(value) }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body) {
      patch({ preview: "The preview could not be loaded." });
      return;
    }
    const samples = Array.isArray(body.samples) && body.samples.length > 0
      ? ` Examples: ${body.samples.join(", ")}.`
      : "";
    patch({
      preview: `${body.count} titles match. ${body.missingCountry} are missing a country, ${body.missingRuntime} a runtime, and ${body.missingUserRating} a personal rating.${samples} ${body.logic}`,
    });
  }

  const addTag = () => {
    const trimmed = value.tagQuery.trim();
    if (!trimmed) return;
    const id = parseInt(trimmed, 10);
    if (!Number.isNaN(id) && !value.keywordIds.includes(id)) {
      patch({ keywordIds: [...value.keywordIds, id], tagQuery: "" });
    }
  };

  return (
    <>
      <div className="space-y-2">
        <Label>Update mode</Label>
        <div className="flex w-fit rounded-lg bg-muted p-1">
          <Button
            type="button"
            variant={value.smartMode === "live" ? "default" : "ghost"}
            size="sm"
            onClick={() => patch({ smartMode: "live" })}
          >
            Live
          </Button>
          <Button
            type="button"
            variant={value.smartMode === "snapshot" ? "default" : "ghost"}
            size="sm"
            onClick={() => patch({ smartMode: "snapshot" })}
          >
            Snapshot
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Live lists update automatically. Snapshot lists freeze until you refresh.
        </p>
      </div>

      <div className="space-y-3">
        <Label>Rules</Label>
        <div className="flex w-fit rounded-lg bg-muted p-1">
          <Button
            type="button"
            variant={value.mediaType === "movie" ? "default" : "ghost"}
            size="sm"
            onClick={() => patch({ mediaType: value.mediaType === "movie" ? undefined : "movie" })}
          >
            Movies
          </Button>
          <Button
            type="button"
            variant={value.mediaType === "tv" ? "default" : "ghost"}
            size="sm"
            onClick={() => patch({ mediaType: value.mediaType === "tv" ? undefined : "tv" })}
          >
            TV
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Original language is separate from production country. TMDB rating is separate from your own rating.
          Filters combine with AND. Several choices inside one filter combine with OR. Missing values are left out.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => patch({ mediaType: "movie", languages: ["sv"], statuses: ["watched"] })}
          >
            Swedish watched movies
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => patch({
              mediaType: "movie",
              languages: ["sv"],
              genres: [80],
              statuses: ["want_to_watch", "watching", "unsure", "waiting"],
            })}
          >
            Swedish unseen crime
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => patch({
              mediaType: "movie",
              statuses: ["want_to_watch", "watching", "unsure", "waiting"],
              runtimeBelow: "100",
            })}
          >
            Unseen movies under 100 min
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <MultiFilterMenu
            label="Status"
            options={STATUS_OPTIONS}
            selected={value.statuses}
            onChange={(statuses) => patch({ statuses })}
          />
          <MultiFilterMenu
            label="Genre"
            options={activeGenres.map(g => ({ label: g.name, value: g.id }))}
            selected={value.genres}
            onChange={(genres) => patch({ genres })}
          />
          <MultiFilterMenu
            label="Original language"
            options={LANGUAGE_FILTER_OPTIONS}
            selected={value.languages}
            onChange={(languages) => patch({ languages })}
          />
          <MultiFilterMenu
            label="Production country"
            options={[
              { label: "Sweden", value: "SE" },
              { label: "Denmark", value: "DK" },
              { label: "Norway", value: "NO" },
              { label: "Finland", value: "FI" },
              { label: "United States", value: "US" },
              { label: "United Kingdom", value: "GB" },
            ]}
            selected={value.countries}
            onChange={(countries) => patch({ countries })}
          />
          <MultiFilterMenu
            label="Your rating"
            options={RATING_FILTER_OPTIONS}
            selected={value.minUserRatings}
            onChange={(minUserRatings) => patch({ minUserRatings })}
          />
          <MultiFilterMenu
            label="Year"
            options={YEAR_FILTER_OPTIONS}
            selected={value.yearRangeKeys}
            onChange={(yearRangeKeys) => patch({ yearRangeKeys })}
          />
          <MultiFilterMenu
            label="TMDB rating"
            options={RATING_FILTER_OPTIONS}
            selected={value.minRatings}
            onChange={(minRatings) => patch({ minRatings })}
          />
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-runtime-below`}>Shorter than (minutes)</Label>
            <Input
              id={`${idPrefix}-runtime-below`}
              value={value.runtimeBelow}
              onChange={(event) => patch({ runtimeBelow: event.target.value })}
              inputMode="numeric"
              className="w-40"
            />
          </div>
          <Button type="button" variant="outline" onClick={() => void previewRules()}>
            Preview
          </Button>
        </div>
        {value.preview ? <p className="text-sm text-muted-foreground">{value.preview}</p> : null}

        <div className="space-y-2">
          <Label>TMDB keyword IDs (for tags)</Label>
          <div className="flex gap-2">
            <Input
              value={value.tagQuery}
              onChange={(e) => patch({ tagQuery: e.target.value })}
              placeholder="Keyword ID from tag search"
            />
            <Button type="button" variant="outline" onClick={addTag}>
              Add
            </Button>
          </div>
          {value.keywordIds.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {value.keywordIds.map(id => (
                <Button
                  key={id}
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => patch({ keywordIds: value.keywordIds.filter(k => k !== id) })}
                >
                  {id} ×
                </Button>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
