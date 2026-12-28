-- Migration 0003: Linked Google identities (multi-account switching without storing passwords/cookies)
CREATE TABLE IF NOT EXISTS linked_google_accounts (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  google_sub TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  avatar_url TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(owner_user_id, google_sub),
  FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_linked_google_owner ON linked_google_accounts(owner_user_id);
