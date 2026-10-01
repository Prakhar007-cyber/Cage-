-- 001_init.sql: the whole Cage schema. Postgres is both the system of record and the job queue.

CREATE TABLE problems (
  id              BIGSERIAL PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE,
  title           TEXT NOT NULL,
  statement       TEXT NOT NULL DEFAULT '',
  time_limit_ms   INTEGER NOT NULL CHECK (time_limit_ms BETWEEN 100 AND 20000),
  memory_limit_mb INTEGER NOT NULL CHECK (memory_limit_mb BETWEEN 16 AND 1024),
  output_limit_kb INTEGER NOT NULL DEFAULT 1024 CHECK (output_limit_kb BETWEEN 1 AND 16384),
  -- checker: {"mode":"exact"|"tokens"|"float"|"custom", "epsilon"?, "language"?, "source"?}
  checker         JSONB NOT NULL DEFAULT '{"mode":"tokens"}',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE testcases (
  problem_id      BIGINT NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  ord             INTEGER NOT NULL,
  input           TEXT NOT NULL,
  expected_output TEXT NOT NULL,
  PRIMARY KEY (problem_id, ord)
);

CREATE TABLE contests (
  id         BIGSERIAL PRIMARY KEY,
  title      TEXT NOT NULL,
  starts_at  TIMESTAMPTZ NOT NULL,
  ends_at    TIMESTAMPTZ NOT NULL,
  CHECK (ends_at > starts_at)
);

CREATE TABLE contest_problems (
  contest_id BIGINT NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  problem_id BIGINT NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  PRIMARY KEY (contest_id, problem_id),
  UNIQUE (contest_id, label)
);

CREATE TABLE submissions (
  id               BIGSERIAL PRIMARY KEY,
  user_id          TEXT NOT NULL,
  problem_id       BIGINT NOT NULL REFERENCES problems(id),
  contest_id       BIGINT REFERENCES contests(id),
  language         TEXT NOT NULL,
  source           TEXT NOT NULL,
  idempotency_key  TEXT,
  status           TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','dead')),
  verdict          TEXT,
  time_ms          INTEGER,
  memory_kb        INTEGER,
  compile_output   TEXT,
  meta             JSONB NOT NULL DEFAULT '{}',
  -- incremented by the single fenced "finalize" statement; chaos tests assert it is exactly 1
  verdict_writes   INTEGER NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at      TIMESTAMPTZ,
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX submissions_contest_idx ON submissions (contest_id, created_at);

CREATE TABLE submission_results (
  submission_id BIGINT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  ord           INTEGER NOT NULL,
  verdict       TEXT NOT NULL,
  cpu_ms        INTEGER NOT NULL,
  wall_ms       INTEGER NOT NULL,
  memory_kb     INTEGER NOT NULL,
  exit_code     INTEGER,
  signal        INTEGER,
  reruns        INTEGER NOT NULL DEFAULT 0,
  detail        JSONB NOT NULL DEFAULT '{}',
  PRIMARY KEY (submission_id, ord)
);

-- The queue. One task per submission. Workers claim with FOR UPDATE SKIP LOCKED and hold a lease.
-- `attempts` doubles as a fencing token: a worker may only finish a task whose attempts value it claimed.
CREATE TABLE tasks (
  id            BIGSERIAL PRIMARY KEY,
  submission_id BIGINT NOT NULL UNIQUE REFERENCES submissions(id) ON DELETE CASCADE,
  state         TEXT NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','done','dead')),
  attempts      INTEGER NOT NULL DEFAULT 0,
  worker_id     TEXT,
  lease_until   TIMESTAMPTZ,
  available_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at    TIMESTAMPTZ,
  finished_at   TIMESTAMPTZ
);
CREATE INDEX tasks_claim_idx ON tasks (available_at, id) WHERE state = 'queued';
CREATE INDEX tasks_lease_idx ON tasks (lease_until) WHERE state = 'running';

-- Per-machine time-limit multiplier written by `cage calibrate`.
CREATE TABLE calibration (
  host        TEXT PRIMARY KEY,
  multiplier  DOUBLE PRECISION NOT NULL,
  noise_cv    DOUBLE PRECISION NOT NULL,
  raw         JSONB NOT NULL,
  measured_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Durable counters shared by all processes (janitor kills, stale completions rejected, ...).
CREATE TABLE counters (
  name  TEXT PRIMARY KEY,
  value BIGINT NOT NULL DEFAULT 0
);
