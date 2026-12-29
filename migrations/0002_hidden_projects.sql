-- A row means that agents cannot see the project's ideas. It stays when the last idea leaves.
CREATE TABLE hidden_projects (
  -- Empty for the ideas without a project.
  project_key TEXT PRIMARY KEY,
  project TEXT NOT NULL
) STRICT;
