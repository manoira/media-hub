import assert from "node:assert/strict";
import test from "node:test";
import {
  NetflixSyncValidationError,
  lastRunFrom,
  parseNetflixSyncRun,
  titleRunsFor,
  type StoredNetflixSyncRun,
} from "./netflix-sync";

const baseRun = {
  id: "11111111-1111-4111-8111-111111111111",
  profileName: "Emmy",
  startedAt: "2026-12-31T18:00:00.000Z",
  finishedAt: "2026-12-31T18:05:00.000Z",
  state: "completed" as const,
  entries: [],
};

function stored(partial: Partial<StoredNetflixSyncRun> & Pick<StoredNetflixSyncRun, "id" | "startedAt" | "receivedAt">): StoredNetflixSyncRun {
  return {
    profileName: "Emmy",
    finishedAt: partial.startedAt,
    state: "completed",
    loadedRows: null,
    coverage: null,
    error: null,
    entries: [],
    ...partial,
  };
}

test("accepts a bounded finished Netflix sync report", () => {
  const parsed = parseNetflixSyncRun({
    ...baseRun,
    loadedRows: 2,
    coverage: "partial list",
    entries: [{
      netflixTitle: "Grey's Anatomy",
      sourceTitle: "Grey's Anatomy",
      action: "saved",
      uncertain: false,
      candidate: { title: "Grey's Anatomy", tmdbId: 1416, mediaType: "tv" },
      alternatives: [{ title: "Grey's Anatomy", tmdbId: 1416, mediaType: "tv" }],
      statusBefore: "want_to_watch",
      statusAfter: "watching",
    }],
  });
  assert.equal(parsed.id, baseRun.id);
  assert.equal(parsed.entries[0]?.candidate?.tmdbId, 1416);
});

test("rejects running state, oversized fields, and too many alternatives", () => {
  assert.throws(() => parseNetflixSyncRun({ ...baseRun, state: "running" }), NetflixSyncValidationError);
  assert.throws(() => parseNetflixSyncRun({ ...baseRun, profileName: "x".repeat(121) }), NetflixSyncValidationError);
  assert.throws(() => parseNetflixSyncRun({
    ...baseRun,
    entries: Array.from({ length: 501 }, (_, index) => ({
      netflixTitle: `Title ${index}`,
      action: "skipped",
      uncertain: false,
    })),
  }), NetflixSyncValidationError);
  assert.throws(() => parseNetflixSyncRun({
    ...baseRun,
    entries: [{
      netflixTitle: "Show",
      action: "skipped",
      uncertain: true,
      alternatives: [
        { title: "A", tmdbId: 1, mediaType: "tv" },
        { title: "B", tmdbId: 2, mediaType: "tv" },
        { title: "C", tmdbId: 3, mediaType: "tv" },
        { title: "D", tmdbId: 4, mediaType: "tv" },
      ],
    }],
  }), NetflixSyncValidationError);
});

test("titleRuns use the chosen candidate, not alternatives, and keep the latest 10", () => {
  const runs: StoredNetflixSyncRun[] = [];
  for (let index = 0; index < 12; index += 1) {
    const day = String(index + 1).padStart(2, "0");
    runs.push(stored({
      id: `11111111-1111-4111-8111-1111111111${day}`,
      startedAt: `2026-12-${day}T10:00:00.000Z`,
      receivedAt: `2026-12-${day}T10:01:00.000Z`,
      entries: [{
        netflixTitle: "Grey's Anatomy",
        action: "saved",
        uncertain: false,
        candidate: { title: "Grey's Anatomy", tmdbId: 1416, mediaType: "tv" },
      }],
    }));
  }
  runs.push(stored({
    id: "22222222-2222-4222-8222-222222222222",
    startedAt: "2026-12-31T12:00:00.000Z",
    receivedAt: "2026-12-31T12:01:00.000Z",
    entries: [{
      netflixTitle: "Something else",
      action: "skipped",
      uncertain: true,
      candidate: { title: "Other", tmdbId: 99, mediaType: "tv" },
      alternatives: [{ title: "Grey's Anatomy", tmdbId: 1416, mediaType: "tv" }],
    }],
  }));
  const matched = titleRunsFor(runs, "tv", 1416);
  assert.equal(matched.length, 10);
  assert.equal(matched[0]?.startedAt, "2026-12-12T10:00:00.000Z");
  assert.equal(matched.some((run) => run.id === "22222222-2222-4222-8222-222222222222"), false);
  assert.equal(titleRunsFor(runs, "movie", 1416).length, 0);
});

test("titleRuns keep every chosen entry when several Netflix season names share one TMDB title", () => {
  const run = stored({
    id: "33333333-3333-4333-8333-333333333333",
    startedAt: "2026-12-20T10:00:00.000Z",
    receivedAt: "2026-12-20T10:01:00.000Z",
    entries: [
      {
        netflixTitle: "Grey's Anatomy: Season 1",
        action: "saved",
        uncertain: false,
        candidate: { title: "Grey's Anatomy", tmdbId: 1416, mediaType: "tv" },
      },
      {
        netflixTitle: "Grey's Anatomy: Season 2",
        action: "error",
        uncertain: true,
        error: "Season match was uncertain",
        candidate: { title: "Grey's Anatomy", tmdbId: 1416, mediaType: "tv" },
      },
    ],
  });
  const matched = titleRunsFor([run], "tv", 1416);
  assert.equal(matched[0]?.entries.length, 2);
  assert.equal(matched[0]?.entries[1]?.uncertain, true);
  assert.equal(matched[0]?.entries[1]?.action, "error");
});

test("lastRun sorts by startedAt, then receivedAt, so a late retry of an old run is not latest", () => {
  const olderStarted = stored({
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    startedAt: "2026-12-01T10:00:00.000Z",
    receivedAt: "2026-12-31T23:00:00.000Z",
  });
  const newerStarted = stored({
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    startedAt: "2026-12-30T10:00:00.000Z",
    receivedAt: "2026-12-30T10:05:00.000Z",
  });
  const sameStartLaterReceipt = stored({
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    startedAt: "2026-12-30T10:00:00.000Z",
    receivedAt: "2026-12-30T11:00:00.000Z",
  });
  const last = lastRunFrom([olderStarted, newerStarted, sameStartLaterReceipt]);
  assert.equal(last?.id, sameStartLaterReceipt.id);
});
