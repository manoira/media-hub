-- Netflix sync run reports. Idempotent. Does not change watchlist or episode_progress.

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
);

CREATE INDEX IF NOT EXISTS netflix_sync_runs_started_received_idx
  ON netflix_sync_runs (started_at DESC, received_at DESC);
