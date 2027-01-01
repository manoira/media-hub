export type NetflixSyncDisplayEntry = {
  netflixTitle: string;
  action: string;
  uncertain: boolean;
  error?: string;
};

export function summarizeTitleEntries(entries: NetflixSyncDisplayEntry[]) {
  return {
    count: entries.length,
    anyUncertain: entries.some((entry) => entry.uncertain),
    anyError: entries.some((entry) => entry.action === "error" || Boolean(entry.error)),
  };
}
