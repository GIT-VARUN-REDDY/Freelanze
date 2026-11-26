-- 003_trust_and_contests.sql: milestone deliverables, disputes, and contest ownership/winners (additive only)

ALTER TABLE milestones ADD COLUMN submission_note TEXT NOT NULL DEFAULT '';
ALTER TABLE milestones ADD COLUMN submission_url TEXT NOT NULL DEFAULT '';

CREATE TABLE disputes(
  id INTEGER PRIMARY KEY,
  milestone_id INTEGER NOT NULL UNIQUE REFERENCES milestones(id) ON DELETE CASCADE,
  opened_by INTEGER NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 10 AND 1000),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','refunded','resolved')),
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX idx_disputes_milestone ON disputes(milestone_id, status);

ALTER TABLE contests ADD COLUMN owner_id INTEGER REFERENCES users(id);
ALTER TABLE contests ADD COLUMN winner_entry_id INTEGER;
