/** Legacy Neon host fragments — always refuse for restore/import tooling. */
const NEON_HOST_MARKS = [
  "neon.tech",
  "ep-wandering-morning",
  "ep-nameless-bread",
  "ep-misty-boat",
] as const;

/** HostUp VPS public IP — treat as production when it appears in DATABASE_URL. */
const HOSTUP_PRODUCTION_HOST_MARK = "136.148.212.54";

export const EMPTY_RESTORE_DATABASE = "mediahub_restore_empty";

function databaseName(url: string | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).pathname.replace(/^\//, "");
  } catch {
    return "";
  }
}

function isNeonHost(host: string): boolean {
  const lower = host.toLowerCase();
  return NEON_HOST_MARKS.some((mark) => lower.includes(mark));
}

function isProductionHost(host: string): boolean {
  return host === HOSTUP_PRODUCTION_HOST_MARK || isNeonHost(host);
}

export function emptyRestoreTargetDecision(databaseUrl: string | undefined): { allowed: boolean; reason: string } {
  const host = databaseHost(databaseUrl);
  const database = databaseName(databaseUrl);
  if (!host || !database) {
    return { allowed: false, reason: "Empty restore is refused until the target URL has a host and database." };
  }
  if (isNeonHost(host)) {
    return { allowed: false, reason: "Empty restore is refused for Neon hosts (historical; use HostUp/generic Postgres)." };
  }
  if (isProductionHost(host)) {
    return { allowed: false, reason: "Empty restore is refused for the production HostUp host." };
  }
  if (database !== EMPTY_RESTORE_DATABASE) {
    return {
      allowed: false,
      reason: "Empty restore allows only a database named mediahub_restore_empty on a non-production, non-Neon host.",
    };
  }
  return { allowed: true, reason: "Target is mediahub_restore_empty on a non-production, non-Neon host." };
}

export function testCopyReadDecision(databaseUrl: string | undefined): { allowed: boolean; reason: string } {
  const host = databaseHost(databaseUrl);
  const database = databaseName(databaseUrl);
  if (!host || !database) {
    return { allowed: false, reason: "Test-copy reads are refused until the URL has a host and database." };
  }
  if (isNeonHost(host)) {
    return { allowed: false, reason: "Test-copy reads are refused for Neon hosts (historical)." };
  }
  if (isProductionHost(host)) {
    return { allowed: false, reason: "Test-copy reads are refused for the production HostUp host." };
  }
  if (database === EMPTY_RESTORE_DATABASE) {
    return { allowed: false, reason: "Test-copy reads refuse the empty-restore database name." };
  }
  return { allowed: true, reason: "Source is a non-production, non-Neon database suitable for schema reads." };
}

export function fileRestoreDecision(env: {
  nodeEnv?: string;
  databaseUrl?: string;
}): { allowed: boolean; reason: string } {
  if ((env.nodeEnv ?? "").toLowerCase() === "production") {
    return { allowed: false, reason: "File restore is refused when NODE_ENV is production." };
  }
  const host = databaseHost(env.databaseUrl);
  if (!host) {
    return { allowed: false, reason: "File restore is refused until DATABASE_URL has a readable host." };
  }
  if (isNeonHost(host)) {
    return { allowed: false, reason: "File restore is refused for Neon hosts (historical)." };
  }
  if (host === HOSTUP_PRODUCTION_HOST_MARK) {
    return { allowed: false, reason: "File restore is refused for the production HostUp host." };
  }
  return { allowed: true, reason: "File restore is a manual script against a non-production host." };
}

function databaseHost(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}
