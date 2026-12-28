-- ============================================================================
-- Council AI — Cloudflare D1 Initial Schema (14 tables, strict user isolation)
-- Zero-cost architecture: Workers + Workers AI + D1 + KV
-- ============================================================================

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  google_sub TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#8B5CF6',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_projects_user_id ON projects(user_id);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#8B5CF6',
  model TEXT NOT NULL,
  system_instructions TEXT NOT NULL,
  temperature REAL NOT NULL DEFAULT 0.4,
  max_tokens INTEGER NOT NULL DEFAULT 420,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_agents_user_id ON agents(user_id);

CREATE TABLE IF NOT EXISTS debates (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  project_id TEXT,
  title TEXT NOT NULL,
  task_prompt TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'auto',
  status TEXT NOT NULL DEFAULT 'pending',
  current_phase TEXT NOT NULL DEFAULT 'understanding',
  max_rounds INTEGER NOT NULL DEFAULT 1,
  current_round INTEGER NOT NULL DEFAULT 0,
  estimated_neurons INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  is_saved INTEGER NOT NULL DEFAULT 0,
  extra_instructions TEXT,
  engine_source TEXT NOT NULL DEFAULT 'cloudflare-workers-ai',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_debates_user_id ON debates(user_id);
CREATE INDEX IF NOT EXISTS idx_debates_created_at ON debates(created_at DESC);

CREATE TABLE IF NOT EXISTS debate_rounds (
  id TEXT PRIMARY KEY,
  debate_id TEXT NOT NULL,
  round_number INTEGER NOT NULL,
  phase TEXT NOT NULL,
  summary TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  FOREIGN KEY (debate_id) REFERENCES debates(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_debate_rounds_debate_id ON debate_rounds(debate_id);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  debate_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  agent_slug TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  agent_role TEXT NOT NULL,
  agent_color TEXT NOT NULL,
  model TEXT NOT NULL,
  phase TEXT NOT NULL,
  round_number INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL,
  reasoning_summary TEXT,
  reply_to_agent TEXT,
  stance TEXT NOT NULL DEFAULT 'info',
  tokens_used INTEGER NOT NULL DEFAULT 0,
  neurons_est INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (debate_id) REFERENCES debates(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_messages_debate_id ON messages(debate_id);

CREATE TABLE IF NOT EXISTS evaluations (
  id TEXT PRIMARY KEY,
  debate_id TEXT NOT NULL,
  target_agent_slug TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  agent_role TEXT NOT NULL,
  accuracy REAL NOT NULL,
  relevance REAL NOT NULL,
  completeness REAL NOT NULL,
  feasibility REAL NOT NULL,
  evidence_quality REAL NOT NULL,
  creativity REAL NOT NULL,
  weighted_total REAL NOT NULL,
  verdict TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (debate_id) REFERENCES debates(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evaluations_debate_id ON evaluations(debate_id);

CREATE TABLE IF NOT EXISTS final_answers (
  id TEXT PRIMARY KEY,
  debate_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  executive_summary TEXT NOT NULL,
  best_solution TEXT NOT NULL,
  implementation_steps TEXT NOT NULL DEFAULT '[]',
  supporting_evidence TEXT NOT NULL DEFAULT '[]',
  disagreements TEXT NOT NULL DEFAULT '[]',
  weaknesses TEXT NOT NULL DEFAULT '[]',
  corrections TEXT NOT NULL DEFAULT '[]',
  limitations TEXT NOT NULL DEFAULT '[]',
  final_recommendation TEXT NOT NULL,
  model_used TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (debate_id) REFERENCES debates(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS answer_versions (
  id TEXT PRIMARY KEY,
  debate_id TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  change_summary TEXT NOT NULL,
  model_used TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (debate_id) REFERENCES debates(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_answer_versions_debate_id ON answer_versions(debate_id);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  debate_id TEXT,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  excerpt TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (debate_id) REFERENCES debates(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_documents_user_id ON documents(user_id);

CREATE TABLE IF NOT EXISTS citations (
  id TEXT PRIMARY KEY,
  debate_id TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT,
  snippet TEXT,
  source_type TEXT NOT NULL DEFAULT 'document',
  verification_status TEXT NOT NULL DEFAULT 'unverified',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (debate_id) REFERENCES debates(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_citations_debate_id ON citations(debate_id);

CREATE TABLE IF NOT EXISTS usage_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  debate_id TEXT,
  agent_slug TEXT,
  model TEXT NOT NULL,
  day_utc TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_neurons INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'success',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_usage_logs_user_day ON usage_logs(user_id, day_utc);
CREATE INDEX IF NOT EXISTS idx_usage_logs_day ON usage_logs(day_utc);

CREATE TABLE IF NOT EXISTS preferences (
  user_id TEXT PRIMARY KEY,
  default_mode TEXT NOT NULL DEFAULT 'auto',
  theme TEXT NOT NULL DEFAULT 'dark',
  prefer_local_ai INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
