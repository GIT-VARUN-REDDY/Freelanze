# Operations

## Deploy (container)

```bash
docker build -t freelanze .
docker run -d --name freelanze -p 3000:3000 -v freelanze-data:/data \
  -e NODE_ENV=production -e COOKIE_SECURE=true -e TRUST_PROXY_HOPS=1 -e SITE_URL=https://your.domain \
  freelanze
```

* Put it behind a TLS-terminating reverse proxy (Caddy, nginx, a cloud load balancer). Production refuses to start
  with `COOKIE_SECURE=false`. Set `TRUST_PROXY_HOPS` to the number of proxies in front, otherwise every request
  appears to come from the proxy and per-IP rate limits become one shared bucket. Never set it above the real number.
* `/data` holds the SQLite database and uploaded files. It must be a persistent volume.
* Run **exactly one instance** (see Scaling). Health: `GET /healthz` (process), `GET /readyz` (database reachable).
* Migrations run automatically at boot, inside a transaction each, forward-only. Before a release that adds a
  migration, take a backup.
* The Dockerfile and the CI `docker` job have **not been built or run** in the environment this was developed in
  (no Docker daemon). Build once and check `/healthz` before relying on them.

## Backups and disaster recovery

```bash
npm run backup                  # writes <data>/backups/freelanze-<timestamp>.db, integrity-checked, keeps newest 14
npm run backup -- /mnt/offsite  # or choose a directory
```

Run it on a schedule (cron: `15 * * * * cd /app && node scripts/backup.js /backups`). The backup is a consistent
snapshot taken while the server runs. **Copy backups off the machine**; a backup on the same disk is not a backup.
Back up `UPLOAD_DIR` too (contest files): `rsync -a /data/uploads/ /backups/uploads/`.

Restore (tested with the real script on a seeded database: row counts, ledger sum and `integrity_check` all matched, and the
server booted on the restored file):

1. Stop the app. 2. Keep the damaged file aside (`mv freelanze.db freelanze.db.bad`) and delete any `-wal`/`-shm` files
next to it. 3. Copy the chosen backup to `DB_PATH`. 4. Start the app and check `/readyz`. 5. Verify the ledger:
`SELECT SUM(amount_cents) FROM ledger;` must be `0`.

Targets to decide: RPO equals your backup interval (hourly in the example); RTO is minutes for a restore on the same host.
Neither has been exercised on real infrastructure.

## Scaling and cost

* SQLite with WAL on one node comfortably serves the measured load below on a 2-CPU machine; a small VPS is enough.
* Measured on 2 CPUs with the load generator on the same machine, 20,014 projects, 50 concurrent clients:
  static page 2.5k req/s; project list p50 55 ms (800 req/s); keyword plus category search p50 178 ms (277 req/s);
  meta 6k req/s. The keyword search is a `LIKE '%term%'` scan and is the first thing to replace (SQLite FTS5) as
  data grows.
* Limits to know about: the rate limiter and the meta cache live in process memory, so a second instance would have
  separate counters; SQLite allows one writer at a time. To go beyond one node: move to PostgreSQL (the schema is
  plain SQL; `server/db.js` is the only module that touches the driver and `lib.js`/routes use `prepare`-style calls
  that would need an async adapter), move rate limiting to a shared store, move uploads to object storage.

## Monitoring

* Logs are one JSON object per line on stdout: `ts, level, id, method, path, status, ms, uid`. Every response carries
  `X-Request-Id`; 500 responses return it so a user report can be matched to a log line.
* Alert on: `/readyz` failing, a rise in `status>=500`, `login_failed` bursts in `audit_log`, and the ledger sum not equal to 0.
* No metrics endpoint, tracing or error-reporting service is wired in. Analytics: none are included (no tracking scripts).
  Fonts load from Google Fonts, which reveals visitor IPs to Google; self-host the fonts if that matters to you.

## Routine tasks

* Expired sessions and idempotency keys are purged hourly by the server itself.
* `audit_log` grows without bound; archive or prune rows older than your retention period.
