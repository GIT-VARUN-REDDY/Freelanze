-- 001_init.sql: initial schema (additive only; never edit after release, add a new file instead)

CREATE TABLE users(
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  pw_hash TEXT NOT NULL,
  headline TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  hourly_rate_cents INTEGER CHECK(hourly_rate_cents IS NULL OR hourly_rate_cents BETWEEN 100 AND 1000000),
  is_freelancer INTEGER NOT NULL DEFAULT 0 CHECK(is_freelancer IN (0,1)),
  rating REAL NOT NULL DEFAULT 0 CHECK(rating BETWEEN 0 AND 5),
  review_count INTEGER NOT NULL DEFAULT 0 CHECK(review_count >= 0),
  jobs_done INTEGER NOT NULL DEFAULT 0 CHECK(jobs_done >= 0),
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX idx_users_freelancers ON users(is_freelancer, deleted_at, rating DESC);
CREATE INDEX idx_users_country ON users(country);

CREATE TABLE user_skills(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skill TEXT NOT NULL,
  PRIMARY KEY(user_id, skill)
);

CREATE TABLE sessions(
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  ua TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expiry ON sessions(expires_at);

CREATE TABLE projects(
  id INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 10 AND 90),
  description TEXT NOT NULL CHECK(length(description) BETWEEN 30 AND 4000),
  category TEXT NOT NULL,
  pay_type TEXT NOT NULL CHECK(pay_type IN ('fixed','hourly')),
  min_cents INTEGER NOT NULL CHECK(min_cents > 0),
  max_cents INTEGER NOT NULL CHECK(max_cents >= min_cents),
  deadline TEXT NOT NULL DEFAULT 'Flexible',
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','awarded','closed')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_projects_status_id ON projects(status, id DESC);
CREATE INDEX idx_projects_category ON projects(category, status);
CREATE INDEX idx_projects_owner ON projects(owner_id);

CREATE TABLE project_skills(
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  skill TEXT NOT NULL,
  PRIMARY KEY(project_id, skill)
);

CREATE TABLE bids(
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  bidder_id INTEGER NOT NULL REFERENCES users(id),
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  days INTEGER NOT NULL CHECK(days BETWEEN 1 AND 365),
  proposal TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected','withdrawn')),
  created_at INTEGER NOT NULL,
  UNIQUE(project_id, bidder_id)
);
CREATE INDEX idx_bids_bidder ON bids(bidder_id, created_at);

CREATE TABLE saved_projects(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id, project_id)
);

CREATE TABLE contracts(
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  bid_id INTEGER NOT NULL UNIQUE REFERENCES bids(id),
  employer_id INTEGER NOT NULL REFERENCES users(id),
  freelancer_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed')),
  created_at INTEGER NOT NULL,
  CHECK(employer_id <> freelancer_id)
);
CREATE INDEX idx_contracts_employer ON contracts(employer_id);
CREATE INDEX idx_contracts_freelancer ON contracts(freelancer_id);

CREATE TABLE milestones(
  id INTEGER PRIMARY KEY,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','funded','review','released'))
);
CREATE INDEX idx_milestones_contract ON milestones(contract_id, position);

-- Append-only double-entry ledger. Every transaction (tx_id) sums to zero.
-- Accounts: wallet:<userId>, escrow:<milestoneId>, platform:fees, external:psp
CREATE TABLE ledger(
  id INTEGER PRIMARY KEY,
  tx_id TEXT NOT NULL,
  account TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK(amount_cents <> 0),
  kind TEXT NOT NULL,
  ref TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ledger_account ON ledger(account, kind, created_at);
CREATE INDEX idx_ledger_tx ON ledger(tx_id);
CREATE TRIGGER ledger_no_update BEFORE UPDATE ON ledger BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
CREATE TRIGGER ledger_no_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;

CREATE TABLE idempotency(
  user_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  status INTEGER NOT NULL,
  response TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, key)
);

CREATE TABLE threads(
  id INTEGER PRIMARY KEY,
  subject TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE thread_members(
  thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  last_read_id INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(thread_id, user_id)
);
CREATE INDEX idx_thread_members_user ON thread_members(user_id);
CREATE TABLE messages(
  id INTEGER PRIMARY KEY,
  thread_id INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_messages_thread ON messages(thread_id, id);

CREATE TABLE contests(
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('Design','Writing','Naming')),
  description TEXT NOT NULL,
  prize_cents INTEGER NOT NULL CHECK(prize_cents > 0),
  ends_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  created_at INTEGER NOT NULL
);
CREATE TABLE contest_entries(
  id INTEGER PRIMARY KEY,
  contest_id INTEGER NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL,
  file_key TEXT NOT NULL,
  file_mime TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_entries_contest ON contest_entries(contest_id);
CREATE INDEX idx_entries_user ON contest_entries(user_id, contest_id);

CREATE TABLE notifications(
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0 CHECK(read IN (0,1)),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_notifications_user ON notifications(user_id, read, id DESC);

CREATE TABLE audit_log(
  id INTEGER PRIMARY KEY,
  user_id INTEGER,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_audit_user ON audit_log(user_id, created_at);
