import { pool } from "@workspace/db";

export const NETFLIX_SYNC_STATES = ["completed", "partial", "failed", "paused", "interrupted"] as const;
export const NETFLIX_SYNC_ACTIONS = ["saved", "unchanged", "skipped", "error"] as const;
export const NETFLIX_MEDIA_TYPES = ["tv", "movie"] as const;

export const NETFLIX_SYNC_LIMITS = {
  maxEntries: 500,
  maxAlternatives: 3,
  profileName: 120,
  netflixTitle: 500,
  candidateTitle: 500,
  sourceTitle: 1000,
  reason: 1000,
  error: 1000,
  coverage: 1000,
  status: 120,
  requestBytes: 3 * 1024 * 1024,
} as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export type NetflixSyncState = (typeof NETFLIX_SYNC_STATES)[number];
export type NetflixSyncAction = (typeof NETFLIX_SYNC_ACTIONS)[number];
export type NetflixMediaType = (typeof NETFLIX_MEDIA_TYPES)[number];

export type NetflixCandidate = {
  title: string;
  tmdbId: number;
  mediaType: NetflixMediaType;
};

export type NetflixSyncEntry = {
  netflixTitle: string;
  sourceTitle?: string;
  action: NetflixSyncAction;
  uncertain: boolean;
  reason?: string;
  error?: string;
  candidate?: NetflixCandidate | null;
  alternatives?: NetflixCandidate[];
  statusBefore?: string | null;
  statusAfter?: string | null;
};

export type NetflixSyncRunInput = {
  id: string;
  profileName: string;
  startedAt: string;
  finishedAt: string | null;
  state: NetflixSyncState;
  loadedRows?: number;
  coverage?: string;
  error?: string;
  entries: NetflixSyncEntry[];
};

export type StoredNetflixSyncRun = {
  id: string;
  profileName: string;
  startedAt: string;
  finishedAt: string | null;
  state: NetflixSyncState;
  receivedAt: string;
  loadedRows: number | null;
  coverage: string | null;
  error: string | null;
  entries: NetflixSyncEntry[];
};

export type NetflixTitleRun = {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  state: NetflixSyncState;
  receivedAt: string;
  profileName: string;
  entries: NetflixSyncEntry[];
};

export type NetflixTitleSyncResponse = {
  lastRun: {
    id: string;
    startedAt: string;
    finishedAt: string | null;
    state: NetflixSyncState;
    receivedAt: string;
    profileName: string;
    error?: string;
  } | null;
  titleRuns: NetflixTitleRun[];
};

export class NetflixSyncValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NetflixSyncValidationError";
  }
}

let schemaReady: Promise<void> | undefined;

export function ensureNetflixSyncSchema(): Promise<void> {
  schemaReady ??= pool.query(`
    CREATE TABLE IF NOT EXISTS netflix_sync_runs (
      id uuid PRIMARY KEY,
      profile_name text NOT NULL,
      started_at timestamptz NOT NULL,
      finished_at timestamptz,
      state text NOT NULL,
      received_at timestamptz NOT NULL,
      loaded_rows integer,
      coverage text,
      error text,
      entries jsonb NOT NULL
    )
  `).then(() => pool.query(`
    CREATE INDEX IF NOT EXISTS netflix_sync_runs_started_received_idx
      ON netflix_sync_runs (started_at DESC, received_at DESC)
  `)).then(() => undefined).catch((error) => {
    schemaReady = undefined;
    throw error;
  });
  return schemaReady;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedString(value: unknown, field: string, max: number, required: boolean): string | undefined {
  if (value === undefined || value === null) {
    if (required) throw new NetflixSyncValidationError(`${field} is required.`);
    return undefined;
  }
  if (typeof value !== "string") throw new NetflixSyncValidationError(`${field} must be a string.`);
  if (required && value.trim().length === 0) throw new NetflixSyncValidationError(`${field} is required.`);
  if (value.length > max) throw new NetflixSyncValidationError(`${field} is too long.`);
  return value;
}

function parseIso(value: unknown, field: string, allowNull: boolean): string | null {
  if (value === null) {
    if (allowNull) return null;
    throw new NetflixSyncValidationError(`${field} is required.`);
  }
  if (typeof value !== "string" || !ISO_RE.test(value) || Number.isNaN(Date.parse(value))) {
    throw new NetflixSyncValidationError(`${field} must be an ISO timestamp.`);
  }
  return value;
}

function parseCandidate(value: unknown, field: string): NetflixCandidate {
  if (!isRecord(value)) throw new NetflixSyncValidationError(`${field} must be an object.`);
  const title = boundedString(value.title, `${field}.title`, NETFLIX_SYNC_LIMITS.candidateTitle, true);
  if (!title) throw new NetflixSyncValidationError(`${field}.title is required.`);
  if (typeof value.tmdbId !== "number" || !Number.isInteger(value.tmdbId) || value.tmdbId <= 0) {
    throw new NetflixSyncValidationError(`${field}.tmdbId must be a positive integer.`);
  }
  if (value.mediaType !== "tv" && value.mediaType !== "movie") {
    throw new NetflixSyncValidationError(`${field}.mediaType must be tv or movie.`);
  }
  return { title, tmdbId: value.tmdbId, mediaType: value.mediaType };
}

function parseStatus(value: unknown, field: string): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return boundedString(value, field, NETFLIX_SYNC_LIMITS.status, false) ?? null;
}

function parseEntry(value: unknown, index: number): NetflixSyncEntry {
  if (!isRecord(value)) throw new NetflixSyncValidationError(`entries[${index}] must be an object.`);
  const prefix = `entries[${index}]`;
  const netflixTitle = boundedString(value.netflixTitle, `${prefix}.netflixTitle`, NETFLIX_SYNC_LIMITS.netflixTitle, true);
  if (!netflixTitle) throw new NetflixSyncValidationError(`${prefix}.netflixTitle is required.`);
  if (!NETFLIX_SYNC_ACTIONS.includes(value.action as NetflixSyncAction)) {
    throw new NetflixSyncValidationError(`${prefix}.action is invalid.`);
  }
  if (typeof value.uncertain !== "boolean") {
    throw new NetflixSyncValidationError(`${prefix}.uncertain must be a boolean.`);
  }
  const entry: NetflixSyncEntry = {
    netflixTitle,
    action: value.action as NetflixSyncAction,
    uncertain: value.uncertain,
  };
  const sourceTitle = boundedString(value.sourceTitle, `${prefix}.sourceTitle`, NETFLIX_SYNC_LIMITS.sourceTitle, false);
  if (sourceTitle !== undefined) entry.sourceTitle = sourceTitle;
  const reason = boundedString(value.reason, `${prefix}.reason`, NETFLIX_SYNC_LIMITS.reason, false);
  if (reason !== undefined) entry.reason = reason;
  const error = boundedString(value.error, `${prefix}.error`, NETFLIX_SYNC_LIMITS.error, false);
  if (error !== undefined) entry.error = error;
  if (value.candidate === null) entry.candidate = null;
  else if (value.candidate !== undefined) entry.candidate = parseCandidate(value.candidate, `${prefix}.candidate`);
  if (value.alternatives !== undefined) {
    if (!Array.isArray(value.alternatives)) {
      throw new NetflixSyncValidationError(`${prefix}.alternatives must be an array.`);
    }
    if (value.alternatives.length > NETFLIX_SYNC_LIMITS.maxAlternatives) {
      throw new NetflixSyncValidationError(`${prefix}.alternatives has too many items.`);
    }
    entry.alternatives = value.alternatives.map((item, altIndex) => parseCandidate(item, `${prefix}.alternatives[${altIndex}]`));
  }
  const statusBefore = parseStatus(value.statusBefore, `${prefix}.statusBefore`);
  if (statusBefore !== undefined) entry.statusBefore = statusBefore;
  const statusAfter = parseStatus(value.statusAfter, `${prefix}.statusAfter`);
  if (statusAfter !== undefined) entry.statusAfter = statusAfter;
  return entry;
}

export function parseNetflixSyncRun(body: unknown): NetflixSyncRunInput {
  if (!isRecord(body)) throw new NetflixSyncValidationError("Request body must be an object.");
  if (typeof body.id !== "string" || !UUID_RE.test(body.id)) {
    throw new NetflixSyncValidationError("id must be a UUID.");
  }
  const profileName = boundedString(body.profileName, "profileName", NETFLIX_SYNC_LIMITS.profileName, true);
  if (!profileName) throw new NetflixSyncValidationError("profileName is required.");
  const startedAt = parseIso(body.startedAt, "startedAt", false);
  if (!startedAt) throw new NetflixSyncValidationError("startedAt is required.");
  const finishedAt = body.finishedAt === undefined ? null : parseIso(body.finishedAt, "finishedAt", true);
  if (!NETFLIX_SYNC_STATES.includes(body.state as NetflixSyncState)) {
    throw new NetflixSyncValidationError("state is invalid.");
  }
  if (!Array.isArray(body.entries)) throw new NetflixSyncValidationError("entries must be an array.");
  if (body.entries.length > NETFLIX_SYNC_LIMITS.maxEntries) {
    throw new NetflixSyncValidationError("entries has too many items.");
  }
  const parsed: NetflixSyncRunInput = {
    id: body.id.toLowerCase(),
    profileName,
    startedAt,
    finishedAt,
    state: body.state as NetflixSyncState,
    entries: body.entries.map((entry, index) => parseEntry(entry, index)),
  };
  if (body.loadedRows !== undefined) {
    if (typeof body.loadedRows !== "number" || !Number.isInteger(body.loadedRows) || body.loadedRows < 0) {
      throw new NetflixSyncValidationError("loadedRows must be a non-negative integer.");
    }
    parsed.loadedRows = body.loadedRows;
  }
  const coverage = boundedString(body.coverage, "coverage", NETFLIX_SYNC_LIMITS.coverage, false);
  if (coverage !== undefined) parsed.coverage = coverage;
  const error = boundedString(body.error, "error", NETFLIX_SYNC_LIMITS.error, false);
  if (error !== undefined) parsed.error = error;
  return parsed;
}

export function compareRunsByStartedThenReceived(
  left: { startedAt: string; receivedAt: string },
  right: { startedAt: string; receivedAt: string },
): number {
  const started = Date.parse(right.startedAt) - Date.parse(left.startedAt);
  if (started !== 0) return started;
  return Date.parse(right.receivedAt) - Date.parse(left.receivedAt);
}

export function entryMatchesTitle(entry: NetflixSyncEntry, mediaType: NetflixMediaType, tmdbId: number): boolean {
  return entry.candidate?.mediaType === mediaType && entry.candidate.tmdbId === tmdbId;
}

export function titleRunsFor(
  runs: StoredNetflixSyncRun[],
  mediaType: NetflixMediaType,
  tmdbId: number,
  limit = 10,
): NetflixTitleRun[] {
  return [...runs]
    .sort(compareRunsByStartedThenReceived)
    .map((run) => ({
      id: run.id,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      state: run.state,
      receivedAt: run.receivedAt,
      profileName: run.profileName,
      entries: run.entries.filter((entry) => entryMatchesTitle(entry, mediaType, tmdbId)),
    }))
    .filter((run) => run.entries.length > 0)
    .slice(0, limit);
}

export function lastRunFrom(runs: StoredNetflixSyncRun[]): NetflixTitleSyncResponse["lastRun"] {
  const latest = [...runs].sort(compareRunsByStartedThenReceived)[0];
  if (!latest) return null;
  return {
    id: latest.id,
    startedAt: latest.startedAt,
    finishedAt: latest.finishedAt,
    state: latest.state,
    receivedAt: latest.receivedAt,
    profileName: latest.profileName,
    ...(latest.error ? { error: latest.error } : {}),
  };
}

function iso(value: Date | string | null): string | null {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function storedFromRow(row: {
  id: string;
  profile_name: string;
  started_at: Date | string;
  finished_at: Date | string | null;
  state: string;
  received_at: Date | string;
  loaded_rows: number | null;
  coverage: string | null;
  error: string | null;
  entries: NetflixSyncEntry[];
}): StoredNetflixSyncRun {
  return {
    id: row.id,
    profileName: row.profile_name,
    startedAt: iso(row.started_at) ?? new Date(0).toISOString(),
    finishedAt: iso(row.finished_at),
    state: row.state as NetflixSyncState,
    receivedAt: iso(row.received_at) ?? new Date(0).toISOString(),
    loadedRows: row.loaded_rows,
    coverage: row.coverage,
    error: row.error,
    entries: Array.isArray(row.entries) ? row.entries : [],
  };
}

export async function upsertNetflixSyncRun(input: NetflixSyncRunInput): Promise<{ id: string; receivedAt: string }> {
  await ensureNetflixSyncSchema();
  const receivedAt = new Date();
  const saved = await pool.query<{ id: string; received_at: Date }>(
    `INSERT INTO netflix_sync_runs (
       id, profile_name, started_at, finished_at, state, received_at, loaded_rows, coverage, error, entries
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
     ON CONFLICT (id) DO UPDATE SET
       profile_name = EXCLUDED.profile_name,
       started_at = EXCLUDED.started_at,
       finished_at = EXCLUDED.finished_at,
       state = EXCLUDED.state,
       loaded_rows = EXCLUDED.loaded_rows,
       coverage = EXCLUDED.coverage,
       error = EXCLUDED.error,
       entries = EXCLUDED.entries
     RETURNING id, received_at`,
    [
      input.id,
      input.profileName,
      input.startedAt,
      input.finishedAt,
      input.state,
      receivedAt.toISOString(),
      input.loadedRows ?? null,
      input.coverage ?? null,
      input.error ?? null,
      JSON.stringify(input.entries),
    ],
  );
  const row = saved.rows[0];
  if (!row) throw new Error("Netflix sync run was not stored.");
  return { id: row.id, receivedAt: iso(row.received_at) ?? receivedAt.toISOString() };
}

export async function readTitleNetflixSync(mediaType: NetflixMediaType, tmdbId: number): Promise<NetflixTitleSyncResponse> {
  await ensureNetflixSyncSchema();
  const latest = await pool.query(
    `SELECT id, profile_name, started_at, finished_at, state, received_at, loaded_rows, coverage, error, entries
     FROM netflix_sync_runs
     ORDER BY started_at DESC, received_at DESC
     LIMIT 1`,
  );
  const title = await pool.query(
    `SELECT id, profile_name, started_at, finished_at, state, received_at, loaded_rows, coverage, error, entries
     FROM netflix_sync_runs
     WHERE EXISTS (
       SELECT 1
       FROM jsonb_array_elements(entries) AS entry
       WHERE entry->'candidate'->>'mediaType' = $1
         AND (entry->'candidate'->>'tmdbId')::int = $2
     )
     ORDER BY started_at DESC, received_at DESC
     LIMIT 10`,
    [mediaType, tmdbId],
  );
  const lastStored = latest.rows[0] ? storedFromRow(latest.rows[0]) : null;
  return {
    lastRun: lastStored ? lastRunFrom([lastStored]) : null,
    titleRuns: title.rows.map((row) => {
      const stored = storedFromRow(row);
      return {
        id: stored.id,
        startedAt: stored.startedAt,
        finishedAt: stored.finishedAt,
        state: stored.state,
        receivedAt: stored.receivedAt,
        profileName: stored.profileName,
        entries: stored.entries.filter((entry) => entryMatchesTitle(entry, mediaType, tmdbId)),
      };
    }),
  };
}
