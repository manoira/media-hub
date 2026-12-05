/**
 * Local-only TMDB watchlist seeder for visual inspection.
 *
 * Fetches ~40 diverse movies/TV titles and upserts them into DATABASE_URL.
 * Refuses production HostUp, Neon, and NODE_ENV=production.
 *
 * Usage (from repo root, with local API .env pointing at embedded/dev Postgres):
 *   corepack pnpm --filter @workspace/scripts run seed-local-watchlist
 *   corepack pnpm --filter @workspace/scripts run seed-local-watchlist -- --count 40
 */
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";
import { db, pool, watchlistTable } from "@workspace/db";
import { loadApiServerEnv } from "./lib/load-env.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const TMDB_BASE = "https://api.themoviedb.org/3";

const STATUSES = ["want_to_watch", "watching", "waiting", "watched", "unsure"] as const;
type Status = (typeof STATUSES)[number];

type MediaType = "movie" | "tv";

type TmdbListItem = {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  genre_ids?: number[];
  adult?: boolean;
  original_language?: string;
};

type SeedPick = {
  tmdbId: number;
  mediaType: MediaType;
  status: Status;
  source: string;
};

function parseCount(argv: string[]): number {
  const idx = argv.indexOf("--count");
  if (idx >= 0 && argv[idx + 1]) {
    const n = Number(argv[idx + 1]);
    if (Number.isFinite(n) && n > 0 && n <= 100) return Math.floor(n);
  }
  return 40;
}

function assertLocalSafeDatabase(): void {
  if ((process.env.NODE_ENV ?? "").toLowerCase() === "production") {
    throw new Error("Refusing seed: NODE_ENV=production.");
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (load artifacts/api-server/.env).");
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    throw new Error("DATABASE_URL is not a valid URL.");
  }
  if (host.includes("neon.tech") || host.includes("ep-nameless-bread") || host.includes("ep-wandering-morning") || host.includes("ep-misty-boat")) {
    throw new Error(`Refusing seed for Neon/historical host: ${host}`);
  }
  if (host === "136.148.212.54") {
    throw new Error("Refusing seed for HostUp production IP.");
  }
  if (host !== "127.0.0.1" && host !== "localhost") {
    console.warn(`Warning: seeding non-loopback host ${host}. Continue only if this is a dedicated local/dev DB.`);
  }
}

function apiKey(): string {
  const key = process.env.TMDB_API_KEY?.trim();
  if (!key) throw new Error("TMDB_API_KEY is not set.");
  return key;
}

function language(): string {
  // Prefer English titles for seed visuals; override with TMDB_LANGUAGE if needed.
  return process.env.TMDB_LANGUAGE?.trim() || "en-US";
}

async function tmdbJson<T>(pathAndQuery: string): Promise<T> {
  const url = new URL(`${TMDB_BASE}${pathAndQuery}`);
  if (!url.searchParams.has("api_key")) url.searchParams.set("api_key", apiKey());
  if (!url.searchParams.has("language")) url.searchParams.set("language", language());
  const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`TMDB ${res.status} for ${pathAndQuery}`);
  return res.json() as Promise<T>;
}

async function listPage(path: string, page: number): Promise<TmdbListItem[]> {
  const data = await tmdbJson<{ results?: TmdbListItem[] }>(`${path}${path.includes("?") ? "&" : "?"}page=${page}`);
  return data.results ?? [];
}

function titleOf(item: TmdbListItem): string {
  return (item.title ?? item.name ?? item.original_title ?? item.original_name ?? "Unknown").trim() || "Unknown";
}

async function collectCandidates(want: number): Promise<SeedPick[]> {
  const buckets: SeedPick[][] = [];
  const seen = new Set<string>();

  const sources: Array<{ mediaType: MediaType; path: string; label: string }> = [
    { mediaType: "movie", path: "/trending/movie/week", label: "trending-movie" },
    { mediaType: "tv", path: "/trending/tv/week", label: "trending-tv" },
    { mediaType: "movie", path: "/movie/popular", label: "popular-movie" },
    { mediaType: "tv", path: "/tv/popular", label: "popular-tv" },
    { mediaType: "movie", path: "/discover/movie?sort_by=vote_average.desc&vote_count.gte=500&with_genres=18", label: "discover-drama" },
    { mediaType: "movie", path: "/discover/movie?sort_by=popularity.desc&with_genres=28", label: "discover-action" },
    { mediaType: "movie", path: "/discover/movie?sort_by=popularity.desc&with_genres=35", label: "discover-comedy" },
    { mediaType: "tv", path: "/discover/tv?sort_by=popularity.desc&with_genres=18", label: "discover-tv-drama" },
    { mediaType: "tv", path: "/discover/tv?sort_by=popularity.desc&with_genres=10765", label: "discover-tv-scifi" },
    { mediaType: "movie", path: "/movie/top_rated", label: "top-rated-movie" },
    { mediaType: "tv", path: "/tv/top_rated", label: "top-rated-tv" },
  ];

  for (const source of sources) {
    const bucket: SeedPick[] = [];
    const results = await listPage(source.path, 1);
    for (const item of results) {
      if (!item?.id) continue;
      const key = `${source.mediaType}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      bucket.push({
        tmdbId: item.id,
        mediaType: source.mediaType,
        status: STATUSES[bucket.length % STATUSES.length]!,
        source: source.label,
      });
    }
    buckets.push(bucket);
    await new Promise((r) => setTimeout(r, 120));
  }

  // Round-robin across sources so movies and TV stay mixed.
  const picks: SeedPick[] = [];
  let statusIdx = 0;
  let added = true;
  while (picks.length < want && added) {
    added = false;
    for (const bucket of buckets) {
      const next = bucket.shift();
      if (!next) continue;
      next.status = STATUSES[statusIdx % STATUSES.length]!;
      statusIdx += 1;
      picks.push(next);
      added = true;
      if (picks.length >= want) break;
    }
  }

  return picks.slice(0, want);
}

async function fetchDetails(mediaType: MediaType, id: number): Promise<TmdbListItem & {
  genres?: Array<{ id: number }>;
  runtime?: number;
  episode_run_time?: number[];
  external_ids?: { imdb_id?: string };
}> {
  return tmdbJson(`/${mediaType}/${id}?append_to_response=external_ids`);
}

async function upsertOne(pick: SeedPick): Promise<"inserted" | "updated" | "skipped"> {
  const details = await fetchDetails(pick.mediaType, pick.tmdbId);
  const title = titleOf(details);
  const genreIds = (details.genres ?? []).map((g) => String(g.id));
  const releaseDate = details.release_date ?? details.first_air_date ?? null;
  const runtime =
    pick.mediaType === "movie"
      ? details.runtime ?? null
      : details.episode_run_time?.[0] ?? null;

  const existing = await db
    .select({ id: watchlistTable.id })
    .from(watchlistTable)
    .where(and(eq(watchlistTable.tmdbId, pick.tmdbId), eq(watchlistTable.mediaType, pick.mediaType)));

  const overview = (details.overview ?? "").trim() || null;
  const values = {
    tmdbId: pick.tmdbId,
    mediaType: pick.mediaType,
    status: pick.status,
    title: title.slice(0, 500),
    posterPath: details.poster_path ?? null,
    backdropPath: details.backdrop_path ?? null,
    releaseDate,
    originalLanguage: details.original_language ?? null,
    adult: details.adult ?? false,
    voteAverage: details.vote_average ?? null,
    overview,
    genreIds,
    keywordIds: [] as number[],
    tags: [`seed:${pick.source}`],
    imdbId: details.external_ids?.imdb_id ?? null,
    runtimeMinutes: runtime,
    metadataFetchedAt: new Date(),
    notes: "local seed (visual inspection)",
  };

  if (existing.length > 0) {
    await db.update(watchlistTable).set(values).where(eq(watchlistTable.id, existing[0]!.id));
    return "updated";
  }

  await db.insert(watchlistTable).values(values);
  return "inserted";
}

async function ensureUtf8ClientEncoding(): Promise<void> {
  // Windows libpq defaults can negotiate WIN1252; force UTF-8 before any inserts.
  process.env.PGCLIENTENCODING = "UTF8";
  pool.on("connect", (client) => {
    void client.query("SET client_encoding TO 'UTF8'");
  });
  await pool.query("SET client_encoding TO 'UTF8'");
}

async function main() {
  await loadApiServerEnv(repoRoot);
  process.env.PGCLIENTENCODING = "UTF8";
  assertLocalSafeDatabase();
  await ensureUtf8ClientEncoding();
  const count = parseCount(process.argv.slice(2));

  console.log(`Collecting ~${count} TMDB titles…`);
  const picks = await collectCandidates(count);
  if (picks.length === 0) throw new Error("No TMDB candidates returned.");

  const summary = { inserted: 0, updated: 0, skipped: 0, failed: 0, items: [] as Array<Record<string, unknown>> };

  for (const pick of picks) {
    try {
      const result = await upsertOne(pick);
      summary[result] += 1;
      summary.items.push({ ...pick, result });
      process.stdout.write(`${result} ${pick.mediaType} ${pick.tmdbId} (${pick.status})\n`);
      await new Promise((r) => setTimeout(r, 150));
    } catch (err) {
      summary.failed += 1;
      const message = err instanceof Error ? err.message : String(err);
      const cause = err && typeof err === "object" && "cause" in err ? String((err as { cause?: unknown }).cause) : "";
      summary.items.push({ ...pick, result: "failed", error: message, cause });
      console.warn(`failed ${pick.mediaType} ${pick.tmdbId}:`, message, cause);
    }
  }

  const dumpDir = path.join(repoRoot, ".local", "seed");
  await mkdir(dumpDir, { recursive: true });
  const dumpPath = path.join(dumpDir, `watchlist-seed-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  await writeFile(dumpPath, JSON.stringify({ seededAt: new Date().toISOString(), count: picks.length, summary }, null, 2));

  const counted = await pool.query<{ count: string }>("SELECT count(*)::text AS count FROM watchlist");
  console.log(JSON.stringify({
    ok: true,
    requested: count,
    processed: picks.length,
    inserted: summary.inserted,
    updated: summary.updated,
    failed: summary.failed,
    watchlistTotal: Number(counted.rows[0]?.count ?? 0),
    dump: path.relative(repoRoot, dumpPath),
  }));
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
