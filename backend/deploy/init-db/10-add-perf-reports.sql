-- Idempotent migration: mobile performance reports uploaded by the web app.
-- Each row is one flushed report (typically ~30s of 5s buckets) plus device metadata.
-- The full client payload lives in JSONB so the admin UI can inspect it without a
-- schema migration for every new metric.
CREATE TABLE IF NOT EXISTS perf_reports (
    id          BIGSERIAL PRIMARY KEY,
    session_id  TEXT NOT NULL,
    app_version TEXT,
    started_at  TIMESTAMPTZ,
    ended_at    TIMESTAMPTZ,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    payload     JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_perf_reports_session
    ON perf_reports (session_id, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_perf_reports_received_at
    ON perf_reports (received_at DESC);
