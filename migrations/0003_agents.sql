CREATE TABLE agents (
  -- Stored in state_by of the ideas the agent changes, where 'owner' stands for the owner.
  name TEXT PRIMARY KEY COLLATE NOCASE CHECK (name <> 'owner'),
  token_hash TEXT NOT NULL UNIQUE
) STRICT;
