import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, ChevronDown, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { summarizeTitleEntries } from "@/lib/netflix-sync-display";

type Candidate = {
  title: string;
  tmdbId: number;
  mediaType: "tv" | "movie";
};

type SyncEntry = {
  netflixTitle: string;
  sourceTitle?: string;
  action: "saved" | "unchanged" | "skipped" | "error";
  uncertain: boolean;
  reason?: string;
  error?: string;
  candidate?: Candidate | null;
  alternatives?: Candidate[];
  statusBefore?: string | null;
  statusAfter?: string | null;
};

type LastRun = {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  state: string;
  receivedAt: string;
  profileName: string;
  error?: string;
};

type TitleRun = LastRun & { entries: SyncEntry[] };

type SyncResponse = {
  lastRun: LastRun | null;
  titleRuns: TitleRun[];
};

const STATE_LABELS: Record<string, string> = {
  completed: "Completed",
  partial: "Partial",
  failed: "Failed",
  paused: "Paused",
  interrupted: "Interrupted",
};

const ACTION_LABELS: Record<string, string> = {
  saved: "Saved",
  unchanged: "Unchanged",
  skipped: "Skipped",
  error: "Error",
};

function formatTime(value: string | null | undefined): string {
  if (!value) return "Not finished";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

async function readSync(mediaType: "movie" | "tv", tmdbId: number): Promise<SyncResponse> {
  const response = await fetch(`/api/media/${mediaType}/${tmdbId}/netflix-sync`, { credentials: "include" });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === "object" && "error" in body ? String(body.error) : `Request failed (${response.status}).`;
    const error = new Error(message) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return body as SyncResponse;
}

function TitleEntryDetails({ entry }: { entry: SyncEntry }) {
  return (
    <div className="space-y-2 rounded-lg border border-border/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{ACTION_LABELS[entry.action] ?? entry.action}</Badge>
        <span className="text-sm">Netflix title: {entry.netflixTitle}</span>
      </div>
      {entry.uncertain && (
        <p className="text-sm text-amber-400 inline-flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          This match is uncertain. Check the chosen title before treating it as synced.
        </p>
      )}
      {entry.candidate && (
        <p className="text-sm">
          Chosen TMDB title:{" "}
          <Link href={`/media/${entry.candidate.mediaType}/${entry.candidate.tmdbId}`} className="text-primary hover:underline">
            {entry.candidate.title} ({entry.candidate.mediaType} {entry.candidate.tmdbId})
          </Link>
        </p>
      )}
      {entry.reason && <p className="text-sm">Reason: {entry.reason}</p>}
      {entry.error && <p className="text-sm text-destructive">Title error: {entry.error}</p>}
      {(entry.statusBefore != null || entry.statusAfter != null) && (
        <p className="text-sm text-muted-foreground">
          Reported status {entry.statusBefore ?? "none"} → {entry.statusAfter ?? "none"}
        </p>
      )}
      {entry.alternatives && entry.alternatives.length > 0 && (
        <div className="text-sm">
          <p className="text-muted-foreground mb-1">Alternatives</p>
          <ul className="list-disc pl-5 space-y-1">
            {entry.alternatives.map((alternative) => (
              <li key={`${alternative.mediaType}-${alternative.tmdbId}-${alternative.title}`}>
                <Link href={`/media/${alternative.mediaType}/${alternative.tmdbId}`} className="text-primary hover:underline">
                  {alternative.title} ({alternative.mediaType} {alternative.tmdbId})
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function NetflixSyncPanel({ mediaType, tmdbId }: { mediaType: "movie" | "tv"; tmdbId: number }) {
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [entriesOpen, setEntriesOpen] = useState(true);

  const sync = useQuery({
    queryKey: ["netflix-sync", mediaType, tmdbId],
    queryFn: () => readSync(mediaType, tmdbId),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
    retry: false,
  });

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setSigningIn(true);
    setLoginError("");
    try {
      const response = await fetch("/api/session/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "x-media-hub-request": "1" },
        body: JSON.stringify({ password }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(body && typeof body === "object" && "error" in body ? String(body.error) : "Sign-in failed.");
      }
      setPassword("");
      await sync.refetch();
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "Sign-in failed.");
    } finally {
      setSigningIn(false);
    }
  }

  const status = (sync.error as (Error & { status?: number }) | null)?.status;
  const latestTitleRun = sync.data?.titleRuns[0] ?? null;
  const titleEntries = latestTitleRun?.entries ?? [];
  const summary = summarizeTitleEntries(titleEntries);
  const processedInLastRun = Boolean(
    sync.data?.lastRun && latestTitleRun && latestTitleRun.id === sync.data.lastRun.id,
  );

  return (
    <section className="rounded-xl border border-border/50 bg-card/30 p-6 space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Netflix sync status</h2>
        <p className="text-sm text-muted-foreground mt-1">
          This is a report from the Netflix sync. It is separate from watch history and does not mark episodes watched.
        </p>
      </div>

      {sync.isLoading && (
        <p className="text-sm text-muted-foreground inline-flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading Netflix sync status…
        </p>
      )}

      {sync.isError && status === 401 && (
        <form className="space-y-3" onSubmit={signIn}>
          <p className="text-sm">Sign in to see Netflix sync status for this title.</p>
          <Input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Owner password"
            autoComplete="current-password"
          />
          <Button type="submit" disabled={signingIn || password.length === 0}>
            {signingIn ? "Signing in…" : "Sign in"}
          </Button>
          {loginError && <p className="text-sm text-destructive">{loginError}</p>}
        </form>
      )}

      {sync.isError && status !== 401 && (
        <p className="text-sm text-destructive">{sync.error instanceof Error ? sync.error.message : "Netflix sync status could not be loaded."}</p>
      )}

      {sync.data && !sync.data.lastRun && (
        <p className="text-sm text-muted-foreground">
          No Netflix sync report has been received yet. After the extension finishes a run, the latest report will appear here.
        </p>
      )}

      {sync.data?.lastRun && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground">Latest Netflix sync</h3>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{STATE_LABELS[sync.data.lastRun.state] ?? sync.data.lastRun.state}</Badge>
            <span className="text-sm">{sync.data.lastRun.profileName}</span>
          </div>
          <p className="text-sm text-muted-foreground">
            Started {formatTime(sync.data.lastRun.startedAt)}
            {sync.data.lastRun.finishedAt ? ` · finished ${formatTime(sync.data.lastRun.finishedAt)}` : ""}
            {` · received ${formatTime(sync.data.lastRun.receivedAt)}`}
          </p>
          {sync.data.lastRun.error && (
            <p className="text-sm text-destructive">Sync error: {sync.data.lastRun.error}</p>
          )}
        </div>
      )}

      {sync.data?.lastRun && !latestTitleRun && (
        <p className="text-sm text-muted-foreground">
          This title was not processed in a stored Netflix sync report.
        </p>
      )}

      {latestTitleRun && titleEntries.length > 0 && (
        <div className="space-y-3 border-t border-border/50 pt-4">
          <h3 className="text-sm font-medium text-muted-foreground">This title</h3>
          {!processedInLastRun && (
            <p className="text-sm text-muted-foreground">
              The latest Netflix sync did not process this title. Showing the latest report that did.
            </p>
          )}
          {summary.count > 1 && (
            <p className="text-sm text-muted-foreground">
              {summary.count} Netflix titles in this run matched this TMDB title.
            </p>
          )}
          {summary.anyUncertain && (
            <p className="text-sm text-amber-400 inline-flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              At least one Netflix title for this TMDB match is uncertain.
            </p>
          )}
          {summary.anyError && (
            <p className="text-sm text-destructive">At least one Netflix title for this TMDB match reported an error.</p>
          )}
          {summary.count === 1 && titleEntries[0] ? (
            <TitleEntryDetails entry={titleEntries[0]} />
          ) : (
            <Collapsible open={entriesOpen} onOpenChange={setEntriesOpen}>
              <CollapsibleTrigger className="inline-flex items-center gap-2 text-sm text-primary">
                <ChevronDown className={`h-4 w-4 transition-transform ${entriesOpen ? "rotate-180" : ""}`} />
                {entriesOpen ? "Hide" : "Show"} all {summary.count} Netflix titles
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-3 pt-3">
                {titleEntries.map((entry, index) => (
                  <TitleEntryDetails key={`${entry.netflixTitle}-${entry.action}-${index}`} entry={entry} />
                ))}
              </CollapsibleContent>
            </Collapsible>
          )}
          <p className="text-xs text-muted-foreground">
            From the {formatTime(latestTitleRun.startedAt)} run on profile {latestTitleRun.profileName}.
          </p>
        </div>
      )}
    </section>
  );
}
