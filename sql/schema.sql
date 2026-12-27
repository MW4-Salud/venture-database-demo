-- Portable SQL for PostgreSQL and SQLite.
CREATE TABLE IF NOT EXISTS companies (
    domain TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    sector TEXT,
    stage TEXT,
    created_from TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_records (
    record_id TEXT PRIMARY KEY,
    domain TEXT NOT NULL,
    source TEXT NOT NULL,
    name TEXT NOT NULL,
    sector TEXT,
    stage TEXT,
    confidence NUMERIC NOT NULL CHECK (confidence BETWEEN 0 AND 1),
    disposition TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS review_queue (
    record_id TEXT NOT NULL REFERENCES source_records(record_id),
    field_name TEXT NOT NULL,
    current_value TEXT,
    proposed_value TEXT,
    reason TEXT NOT NULL,
    PRIMARY KEY (record_id, field_name)
);

CREATE INDEX IF NOT EXISTS idx_records_domain ON source_records(domain);
CREATE INDEX IF NOT EXISTS idx_companies_stage ON companies(stage);
