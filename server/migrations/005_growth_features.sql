-- 005_growth_features.sql: referrals, service packages, portfolio, custom bid milestones, and FTS5 search (additive only)

ALTER TABLE users ADD COLUMN referral_code TEXT;
ALTER TABLE users ADD COLUMN referred_by INTEGER REFERENCES users(id);
CREATE UNIQUE INDEX idx_users_referral_code ON users(referral_code) WHERE referral_code IS NOT NULL;

ALTER TABLE contracts ADD COLUMN fee_bps INTEGER;
ALTER TABLE bids ADD COLUMN milestones_json TEXT NOT NULL DEFAULT '';

CREATE TABLE packages(
  id INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 8 AND 90),
  category TEXT NOT NULL,
  description TEXT NOT NULL CHECK(length(description) BETWEEN 20 AND 2000),
  price_cents INTEGER NOT NULL CHECK(price_cents BETWEEN 500 AND 10000000),
  delivery_days INTEGER NOT NULL CHECK(delivery_days BETWEEN 1 AND 90),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_packages_owner ON packages(owner_id, active);

CREATE TABLE portfolio_items(
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 80),
  summary TEXT NOT NULL DEFAULT '' CHECK(length(summary) <= 400),
  url TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_portfolio_user ON portfolio_items(user_id, id DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS projects_fts USING fts5(title, description, content='projects', content_rowid='id');
INSERT INTO projects_fts(rowid, title, description) SELECT id, title, description FROM projects;
CREATE TRIGGER projects_fts_ai AFTER INSERT ON projects BEGIN
  INSERT INTO projects_fts(rowid, title, description) VALUES (new.id, new.title, new.description);
END;
CREATE TRIGGER projects_fts_ad AFTER DELETE ON projects BEGIN
  INSERT INTO projects_fts(projects_fts, rowid, title, description) VALUES('delete', old.id, old.title, old.description);
END;
CREATE TRIGGER projects_fts_au AFTER UPDATE OF title, description ON projects BEGIN
  INSERT INTO projects_fts(projects_fts, rowid, title, description) VALUES('delete', old.id, old.title, old.description);
  INSERT INTO projects_fts(rowid, title, description) VALUES (new.id, new.title, new.description);
END;
