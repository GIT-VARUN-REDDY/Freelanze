'use strict';
// Consistent online backup of the SQLite database using VACUUM INTO (safe while the server runs).
// Usage: npm run backup [-- <output-dir>]   Keeps the newest BACKUP_KEEP (default 14) files.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { load } = require('../server/config');

const cfg = load();
const dir = path.resolve(process.argv[2] || process.env.BACKUP_DIR || path.join(path.dirname(cfg.dbPath), 'backups'));
const keep = Math.max(1, parseInt(process.env.BACKUP_KEEP || '14', 10));
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = path.join(dir, `freelanze-${stamp}.db`);
const db = new DatabaseSync(cfg.dbPath);
db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
db.close();
fs.chmodSync(out, 0o600);

const check = new DatabaseSync(out);
const ok = check.prepare('PRAGMA integrity_check').get().integrity_check;
check.close();
if (ok !== 'ok') {
  fs.rmSync(out, { force: true });
  process.stderr.write(`Backup failed integrity check: ${ok}\n`);
  process.exit(1);
}
const old = fs.readdirSync(dir).filter((f) => /^freelanze-.*\.db$/.test(f)).sort().reverse().slice(keep);
for (const f of old) fs.rmSync(path.join(dir, f));
process.stdout.write(`Backup written and verified: ${out}\n`);
