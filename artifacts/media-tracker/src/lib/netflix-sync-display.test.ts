import assert from "node:assert/strict";
import test from "node:test";
import { summarizeTitleEntries } from "./netflix-sync-display";

test("a later uncertain or error season entry is visible in the title summary", () => {
  const firstOnly = summarizeTitleEntries([
    { netflixTitle: "Grey's Anatomy: Season 1", action: "saved", uncertain: false },
  ]);
  const allEntries = summarizeTitleEntries([
    { netflixTitle: "Grey's Anatomy: Season 1", action: "saved", uncertain: false },
    { netflixTitle: "Grey's Anatomy: Season 2", action: "saved", uncertain: true },
    { netflixTitle: "Grey's Anatomy: Season 3", action: "error", uncertain: false, error: "No confident TMDB match" },
  ]);
  assert.equal(firstOnly.anyUncertain, false);
  assert.equal(firstOnly.anyError, false);
  assert.equal(allEntries.count, 3);
  assert.equal(allEntries.anyUncertain, true);
  assert.equal(allEntries.anyError, true);
});

test("a single certain entry needs no extra warning", () => {
  const summary = summarizeTitleEntries([
    { netflixTitle: "The Matrix", action: "unchanged", uncertain: false },
  ]);
  assert.equal(summary.count, 1);
  assert.equal(summary.anyUncertain, false);
  assert.equal(summary.anyError, false);
});
