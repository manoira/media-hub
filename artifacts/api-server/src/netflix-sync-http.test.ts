import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { after, before, describe, it } from "node:test";
import { pool } from "@workspace/db";
import app from "./app";
import { ensureNetflixSyncSchema } from "./lib/netflix-sync";
import { sessionTokenHash } from "./lib/owner-session";

const createdIds: string[] = [];
const sessionHashes: string[] = [];

function listen(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer(app);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((done, fail) => server.close((error) => error ? fail(error) : done())),
      });
    });
  });
}

function cookiePair(response: Response): string {
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith("mh_session="));
  assert.ok(cookie, "session cookie missing");
  return cookie.split(";")[0] ?? "";
}

async function login(url: string): Promise<string> {
  const password = process.env.OWNER_PASSWORD;
  assert.ok(password, "OWNER_PASSWORD is not set");
  const response = await fetch(`${url}/api/session/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-media-hub-request": "1" },
    body: JSON.stringify({ password }),
  });
  assert.equal(response.status, 200);
  const cookie = cookiePair(response);
  sessionHashes.push(sessionTokenHash(decodeURIComponent(cookie.slice("mh_session=".length))));
  return cookie;
}

function sampleRun(id: string, startedAt: string, extras: Record<string, unknown> = {}) {
  return {
    id,
    profileName: "Test profile",
    startedAt,
    finishedAt: startedAt,
    state: "completed",
    entries: [{
      netflixTitle: "Grey's Anatomy",
      action: "saved",
      uncertain: true,
      reason: "Close title match",
      candidate: { title: "Grey's Anatomy", tmdbId: 1416, mediaType: "tv" },
      alternatives: [{ title: "Grey's Anatomy", tmdbId: 1416, mediaType: "tv" }],
    }],
    ...extras,
  };
}

describe("Netflix sync reports", () => {
  before(async () => {
    await ensureNetflixSyncSchema();
  });

  after(async () => {
    for (const id of createdIds) {
      await pool.query("DELETE FROM netflix_sync_runs WHERE id = $1", [id]);
    }
    for (const hash of sessionHashes) {
      await pool.query("DELETE FROM owner_sessions WHERE token_hash = $1", [hash]);
    }
    await pool.end();
  });

  it("requires a session and CSRF header, stores reports, and leaves watch data unchanged", async () => {
    const server = await listen();
    const runId = randomUUID();
    createdIds.push(runId);
    try {
      const watchBefore = await pool.query<{ count: string }>("SELECT count(*)::text AS count FROM watchlist");
      const progressBefore = await pool.query<{ count: string }>("SELECT count(*)::text AS count FROM episode_progress");

      const noCsrf = await fetch(`${server.url}/api/integrations/netflix/sync-runs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sampleRun(runId, "2099-01-20T10:00:00.000Z")),
      });
      assert.equal(noCsrf.status, 403);

      const noSession = await fetch(`${server.url}/api/integrations/netflix/sync-runs`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-media-hub-request": "1" },
        body: JSON.stringify(sampleRun(runId, "2099-01-20T10:00:00.000Z")),
      });
      assert.equal(noSession.status, 401);

      const cookie = await login(server.url);
      const invalid = await fetch(`${server.url}/api/integrations/netflix/sync-runs`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json", "x-media-hub-request": "1" },
        body: JSON.stringify(sampleRun(runId, "2099-01-20T10:00:00.000Z", { state: "running" })),
      });
      assert.equal(invalid.status, 400);

      const saved = await fetch(`${server.url}/api/integrations/netflix/sync-runs`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json", "x-media-hub-request": "1" },
        body: JSON.stringify(sampleRun(runId, "2099-01-20T10:00:00.000Z")),
      });
      assert.equal(saved.status, 200);
      assert.deepEqual(await saved.json(), { ok: true, id: runId });

      const first = await pool.query<{ received_at: Date }>(
        "SELECT received_at FROM netflix_sync_runs WHERE id = $1",
        [runId],
      );
      const firstReceived = first.rows[0]?.received_at;
      assert.ok(firstReceived);

      await new Promise((resolve) => setTimeout(resolve, 20));
      const again = await fetch(`${server.url}/api/integrations/netflix/sync-runs`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json", "x-media-hub-request": "1" },
        body: JSON.stringify(sampleRun(runId, "2099-01-20T10:00:00.000Z", { state: "partial" })),
      });
      assert.equal(again.status, 200);
      assert.deepEqual(await again.json(), { ok: true, id: runId });
      const second = await pool.query<{ received_at: Date; state: string }>(
        "SELECT received_at, state FROM netflix_sync_runs WHERE id = $1",
        [runId],
      );
      assert.equal(second.rows[0]?.state, "partial");
      assert.equal(new Date(second.rows[0]?.received_at ?? 0).toISOString(), new Date(firstReceived).toISOString());

      const watchAfter = await pool.query<{ count: string }>("SELECT count(*)::text AS count FROM watchlist");
      const progressAfter = await pool.query<{ count: string }>("SELECT count(*)::text AS count FROM episode_progress");
      assert.equal(watchAfter.rows[0]?.count, watchBefore.rows[0]?.count);
      assert.equal(progressAfter.rows[0]?.count, progressBefore.rows[0]?.count);
    } finally {
      await server.close();
    }
  });

  it("returns lastRun by startedAt and titleRuns only for the chosen candidate", async () => {
    const server = await listen();
    const olderId = randomUUID();
    const newerId = randomUUID();
    const altOnlyId = randomUUID();
    createdIds.push(olderId, newerId, altOnlyId);
    try {
      const cookie = await login(server.url);
      const headers = { cookie, "content-type": "application/json", "x-media-hub-request": "1" };

      const older = await fetch(`${server.url}/api/integrations/netflix/sync-runs`, {
        method: "POST",
        headers,
        body: JSON.stringify(sampleRun(olderId, "2099-01-10T10:00:00.000Z")),
      });
      assert.equal(older.status, 200);

      const newer = await fetch(`${server.url}/api/integrations/netflix/sync-runs`, {
        method: "POST",
        headers,
        body: JSON.stringify(sampleRun(newerId, "2099-01-21T10:00:00.000Z", {
          entries: [{
            netflixTitle: "Matrix",
            action: "unchanged",
            uncertain: false,
            candidate: { title: "The Matrix", tmdbId: 603, mediaType: "movie" },
          }],
        })),
      });
      assert.equal(newer.status, 200);

      const retryOld = await fetch(`${server.url}/api/integrations/netflix/sync-runs`, {
        method: "POST",
        headers,
        body: JSON.stringify(sampleRun(olderId, "2099-01-10T10:00:00.000Z")),
      });
      assert.equal(retryOld.status, 200);

      const altOnly = await fetch(`${server.url}/api/integrations/netflix/sync-runs`, {
        method: "POST",
        headers,
        body: JSON.stringify(sampleRun(altOnlyId, "2099-01-22T10:00:00.000Z", {
          entries: [{
            netflixTitle: "Grey's Anatomy",
            action: "skipped",
            uncertain: true,
            candidate: { title: "Other show", tmdbId: 999001, mediaType: "tv" },
            alternatives: [{ title: "Grey's Anatomy", tmdbId: 1416, mediaType: "tv" }],
          }],
        })),
      });
      assert.equal(altOnly.status, 200);

      const unauthenticated = await fetch(`${server.url}/api/media/tv/1416/netflix-sync`);
      assert.equal(unauthenticated.status, 401);

      const tv = await fetch(`${server.url}/api/media/tv/1416/netflix-sync`, { headers: { cookie } });
      assert.equal(tv.status, 200);
      const tvBody = await tv.json() as {
        lastRun: { id: string } | null;
        titleRuns: Array<{ id: string; entries: Array<{ candidate?: { tmdbId: number } }> }>;
      };
      assert.equal(tvBody.lastRun?.id, altOnlyId);
      assert.equal(tvBody.titleRuns.some((run) => run.id === olderId), true);
      assert.equal(tvBody.titleRuns.some((run) => run.id === newerId), false);
      assert.equal(tvBody.titleRuns.some((run) => run.id === altOnlyId), false);
      assert.equal(tvBody.titleRuns[0]?.entries[0]?.candidate?.tmdbId, 1416);

      const movie = await fetch(`${server.url}/api/media/movie/603/netflix-sync`, { headers: { cookie } });
      assert.equal(movie.status, 200);
      const movieBody = await movie.json() as { titleRuns: Array<{ id: string }> };
      assert.equal(movieBody.titleRuns.some((run) => run.id === newerId), true);
      assert.equal(movieBody.titleRuns.some((run) => run.id === olderId), false);

      const missing = await fetch(`${server.url}/api/media/tv/424242/netflix-sync`, { headers: { cookie } });
      assert.equal(missing.status, 200);
      const missingBody = await missing.json() as { lastRun: { id: string } | null; titleRuns: unknown[] };
      assert.equal(missingBody.lastRun?.id, altOnlyId);
      assert.deepEqual(missingBody.titleRuns, []);

      const multiId = randomUUID();
      createdIds.push(multiId);
      const multi = await fetch(`${server.url}/api/integrations/netflix/sync-runs`, {
        method: "POST",
        headers,
        body: JSON.stringify(sampleRun(multiId, "2099-01-23T10:00:00.000Z", {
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
        })),
      });
      assert.equal(multi.status, 200);
      const multiTv = await fetch(`${server.url}/api/media/tv/1416/netflix-sync`, { headers: { cookie } });
      const multiBody = await multiTv.json() as {
        titleRuns: Array<{ id: string; entries: Array<{ netflixTitle: string; uncertain: boolean; action: string }> }>;
      };
      const multiRun = multiBody.titleRuns.find((run) => run.id === multiId);
      assert.equal(multiRun?.entries.length, 2);
      assert.equal(multiRun?.entries[1]?.uncertain, true);
      assert.equal(multiRun?.entries[1]?.action, "error");
    } finally {
      await server.close();
    }
  });
});
