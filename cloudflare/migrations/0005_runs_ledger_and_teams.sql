-- Migration 0005: Additive runs, steps, replayable SSE events, atomic usage reservations,
-- one-time OAuth PKCE transactions, and persistent teams/direct chats.
-- Safe rollback: DROP TABLE IF EXISTS teams, oauth_transactions, usage_reservations, run_events, run_steps, debate_runs;
-- Preserves 100% of existing users, sessions, projects, debates, messages, final_answers, and usage_logs.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS debate_runs (
  id TEXT PRIMARY KEY,
  debate_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  parent_run_id TEXT,
  run_kind TEXT NOT NULL DEFAULT 'debate',
  status TEXT NOT NULL DEFAULT 'queued',
  idempotency_key TEXT,
  selected_models_json TEXT NOT NULL DEFAULT '[]',
  chunk_meta_json TEXT,
  error_code TEXT,
  error_message TEXT,
  request_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  FOREIGN KEY (debate_id) REFERENCES debates(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_debate_runs_debate ON debate_runs(debate_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_debate_runs_user ON debate_runs(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_debate_runs_idem ON debate_runs(user_id, debate_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS run_steps (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  debate_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  step_order INTEGER NOT NULL,
  agent_slug TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  agent_role TEXT NOT NULL,
  model TEXT NOT NULL,
  phase TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reservation_id TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_message TEXT,
  request_id TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  measured_neurons INTEGER,
  estimated_neurons INTEGER,
  measurement_type TEXT NOT NULL DEFAULT 'unknown',
  latency_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (run_id) REFERENCES debate_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (debate_id) REFERENCES debates(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_run_steps_run ON run_steps(run_id, step_order ASC);

CREATE TABLE IF NOT EXISTS run_events (
  event_id INTEGER PRIMARY KEY AUTOINCREMENT,
  debate_id TEXT NOT NULL,
  run_id TEXT,
  step_id TEXT,
  user_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (debate_id) REFERENCES debates(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_run_events_debate ON run_events(debate_id, event_id ASC);

CREATE TABLE IF NOT EXISTS usage_reservations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  debate_id TEXT,
  run_id TEXT,
  step_id TEXT,
  day_utc TEXT NOT NULL,
  model TEXT NOT NULL,
  reserved_neurons INTEGER NOT NULL,
  settled_neurons INTEGER,
  measured_neurons INTEGER,
  input_tokens INTEGER,
  output_tokens INTEGER,
  measurement_type TEXT NOT NULL DEFAULT 'unknown',
  status TEXT NOT NULL DEFAULT 'reserved',
  request_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_usage_res_day ON usage_reservations(day_utc, status);
CREATE INDEX IF NOT EXISTS idx_usage_res_user_day ON usage_reservations(user_id, day_utc, status);

CREATE TABLE IF NOT EXISTS oauth_transactions (
  state_hash TEXT PRIMARY KEY,
  pkce_verifier TEXT NOT NULL,
  nonce TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'login',
  owner_user_id TEXT,
  owner_session_id_hash TEXT,
  provider TEXT,
  return_to TEXT NOT NULL DEFAULT '/',
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  chat_type TEXT NOT NULL DEFAULT 'group',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  members_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_teams_user ON teams(user_id, is_pinned DESC, updated_at DESC);
