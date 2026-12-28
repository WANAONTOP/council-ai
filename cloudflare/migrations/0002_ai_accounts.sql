-- Migration 0002: Multi-Account AI provider reminders (no secrets or cookies stored)
CREATE TABLE IF NOT EXISTS ai_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  account_email TEXT NOT NULL DEFAULT '',
  assigned_role TEXT NOT NULL DEFAULT 'analyst',
  is_enabled INTEGER NOT NULL DEFAULT 1,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, provider),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_ai_accounts_user_id ON ai_accounts(user_id);
