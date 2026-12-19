-- Stores only SHA-256 hashes of anonymous client UUIDs (zero PII).
CREATE TABLE IF NOT EXISTS visitors (
  id_hash TEXT PRIMARY KEY
);

-- Single-row counter so GET /api/visitors reads 1 row instead of COUNT(*).
CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO counters (name, value) VALUES ('unique_visitors', 0);
