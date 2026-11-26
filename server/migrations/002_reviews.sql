-- 002_reviews.sql: contract reviews for freelancers and clients (additive only)

CREATE TABLE reviews(
  id INTEGER PRIMARY KEY,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  reviewer_id INTEGER NOT NULL REFERENCES users(id),
  reviewee_id INTEGER NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL DEFAULT '' CHECK(length(comment) <= 1000),
  created_at INTEGER NOT NULL,
  UNIQUE(contract_id, reviewer_id)
);
CREATE INDEX idx_reviews_reviewee ON reviews(reviewee_id, created_at DESC);
