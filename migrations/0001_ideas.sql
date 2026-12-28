CREATE TABLE ideas (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  project TEXT NOT NULL DEFAULT '',
  -- The name in the form that is compared. SQLite lowers only A to Z, so the Worker fills it.
  project_key TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'in_progress', 'done', 'dropped')),
  note TEXT NOT NULL DEFAULT '',
  state_by TEXT,
  state_at INTEGER,
  revision INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  seq INTEGER NOT NULL UNIQUE
) STRICT;

CREATE INDEX ideas_project_key ON ideas (project_key);

CREATE TABLE applied_changes (
  id TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  created INTEGER NOT NULL
) STRICT;
