-- 002_analysis.sql — per-problem input generator + reference solution, and the analyses queue.
--
-- generator: {"language","source","maxN"}. Contract: reads "n maxv seed" on stdin and prints ONE
--            valid input of size n whose values lie within [-maxv, maxv] (maxv 0 = full range).
--            Because the generator always produces valid inputs, the counterexample finder can
--            shrink by asking for smaller n / maxv instead of mutating text (which breaks formats).
-- reference: {"language","source"} — a trusted correct solution (hidden, like testcases).
ALTER TABLE problems ADD COLUMN generator JSONB;
ALTER TABLE problems ADD COLUMN reference JSONB;

-- Analyses are low-priority background jobs with the same lease + fencing design as `tasks`;
-- workers only claim them when no judging task is waiting.
CREATE TABLE analyses (
  id            BIGSERIAL PRIMARY KEY,
  submission_id BIGINT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('complexity', 'counterexample')),
  state         TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','done','failed')),
  attempts      INTEGER NOT NULL DEFAULT 0,
  worker_id     TEXT,
  lease_until   TIMESTAMPTZ,
  result        JSONB,
  error         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at    TIMESTAMPTZ,
  finished_at   TIMESTAMPTZ,
  -- One analysis of each kind per submission: asking twice returns the same job.
  UNIQUE (submission_id, kind)
);
CREATE INDEX analyses_queued ON analyses (id) WHERE state = 'queued';
CREATE INDEX analyses_running ON analyses (lease_until) WHERE state = 'running';
