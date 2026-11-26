'use strict';
// Load test against a throwaway server and database. Zero dependencies.
//   node scripts/bench.js [projects=20000] [concurrency=50] [seconds=6]
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createApp } = require('../server/app');
const { seed } = require('./seed');
const { CATEGORIES } = require('../server/lib');

const N = parseInt(process.argv[2] || '20000', 10);
const CONC = parseInt(process.argv[3] || '50', 10);
const SECS = parseInt(process.argv[4] || '6', 10);

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-bench-'));
  const app = createApp({ dbPath: path.join(dir, 'b.db'), uploadDir: path.join(dir, 'up'), quiet: true, rateLimit: false });
  seed(app.db);
  const db = app.db;
  db.exec('BEGIN');
  const owner = db.prepare('SELECT id FROM users WHERE is_freelancer=0 LIMIT 1').get().id;
  const ip = db.prepare('INSERT INTO projects(owner_id,title,description,category,pay_type,min_cents,max_cents,deadline,created_at) VALUES(?,?,?,?,?,?,?,?,?)');
  const ps = db.prepare('INSERT INTO project_skills(project_id,skill) VALUES(?,?)');
  const SK = ['React', 'Node.js', 'Python', 'Figma', 'SEO', 'Flutter', 'SQL', 'Logo Design'];
  for (let i = 0; i < N; i++) {
    const id = Number(ip.run(owner, `Generated project number ${i} for load testing`, 'A generated description that is long enough to pass validation and look like a real listing.', CATEGORIES[i % 8], i % 5 ? 'fixed' : 'hourly', 10000 + (i % 50) * 1000, 60000 + (i % 90) * 1000, 'Flexible', Date.now() - i * 1000).lastInsertRowid);
    ps.run(id, SK[i % 8]); ps.run(id, SK[(i + 3) % 8]);
  }
  db.exec('COMMIT');
  db.exec('ANALYZE');

  const plans = {};
  const explain = (name, sql, ...a) => { plans[name] = db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...a).map((r) => r.detail); };
  explain('project list (newest, open)', "SELECT p.id FROM projects p WHERE p.status='open' ORDER BY p.id DESC LIMIT 8 OFFSET 0");
  explain('project list by category', "SELECT p.id FROM projects p WHERE p.status='open' AND p.category=? ORDER BY p.id DESC LIMIT 8", 'Data & AI');
  explain('bids by project', 'SELECT * FROM bids WHERE project_id=?', 1);
  explain('wallet balance', 'SELECT SUM(amount_cents) FROM ledger WHERE account=?', 'wallet:1');
  explain('unread messages', 'SELECT COUNT(*) FROM messages m JOIN thread_members tm ON tm.thread_id=m.thread_id AND tm.user_id=? WHERE m.sender_id<>? AND m.id>tm.last_read_id', 1, 1);

  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const targets = [
    ['GET /  (static page, gzip)', '/', { 'accept-encoding': 'gzip' }],
    ['GET /api/meta', '/api/meta'],
    ['GET /api/projects (page 1)', '/api/projects?limit=8'],
    ['GET /api/projects (category + keyword)', '/api/projects?category=' + encodeURIComponent('Web & Software') + '&q=React&limit=8'],
    ['GET /api/projects (page 500)', '/api/projects?page=500&limit=8'],
    ['GET /api/freelancers', '/api/freelancers?limit=9'],
  ];
  const rows = [];
  for (const [name, url, headers] of targets) {
    const lat = [];
    let errors = 0;
    const end = Date.now() + SECS * 1000;
    const worker = async () => {
      while (Date.now() < end) {
        const t = process.hrtime.bigint();
        try {
          const r = await fetch(base + url, { headers });
          await r.arrayBuffer();
          if (!r.ok) errors++;
        } catch { errors++; }
        lat.push(Number(process.hrtime.bigint() - t) / 1e6);
      }
    };
    await Promise.all(Array.from({ length: CONC }, worker));
    lat.sort((a, b) => a - b);
    const q = (p) => lat[Math.min(lat.length - 1, Math.floor(lat.length * p))];
    rows.push({ name, rps: Math.round(lat.length / SECS), p50: q(0.5), p95: q(0.95), p99: q(0.99), errors });
  }
  const mem = process.memoryUsage();
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });

  console.log(`\nDataset: ${N + 14} projects. Concurrency ${CONC}, ${SECS}s per endpoint, client and server share one machine (${os.cpus().length} CPUs).\n`);
  console.log('endpoint'.padEnd(42) + 'req/s'.padStart(8) + 'p50 ms'.padStart(9) + 'p95 ms'.padStart(9) + 'p99 ms'.padStart(9) + 'errors'.padStart(8));
  for (const r of rows) console.log(r.name.padEnd(42) + String(r.rps).padStart(8) + r.p50.toFixed(1).padStart(9) + r.p95.toFixed(1).padStart(9) + r.p99.toFixed(1).padStart(9) + String(r.errors).padStart(8));
  console.log(`\nProcess RSS after run: ${(mem.rss / 1048576).toFixed(0)} MB, heap used ${(mem.heapUsed / 1048576).toFixed(0)} MB`);
  console.log('\nQuery plans:');
  for (const [k, v] of Object.entries(plans)) console.log(`  ${k}:\n    ` + v.join('\n    '));
})();
