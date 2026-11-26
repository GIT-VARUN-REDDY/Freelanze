'use strict';
// Regression tests for defects found by the independent audit (see docs/AUDIT.md, findings F1-F7).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, Client, signup, goodProject } = require('./support');

let t;
before(async () => { t = await start(); });
after(async () => { await t.stop(); });

const bal = (uid) => t.app.db.prepare('SELECT COALESCE(SUM(amount_cents),0) b FROM ledger WHERE account=?').get(`wallet:${uid}`).b;

// Employer posts, freelancer bids `amount`, employer accepts (milestones optional), returns ids.
async function deal({ amount, pay_type = 'fixed', milestones, min = 100, max = 1000000 }) {
  const emp = await signup(t.base, 'Employer');
  const fre = await signup(t.base, 'Freelancer');
  const p = await emp.c.post('/api/projects', goodProject({ pay_type, min_cents: min, max_cents: max }));
  assert.equal(p.status, 201, p.text);
  const pid = p.json.project.id;
  const b = await fre.c.post(`/api/projects/${pid}/bids`, { amount_cents: amount, days: 5, proposal: 'A proposal that is long enough to pass validation.' });
  assert.equal(b.status, 201, b.text);
  const acc = await emp.c.post(`/api/bids/${b.json.bid.id}/accept`, milestones ? { milestones } : {});
  return { emp, fre, pid, bidId: b.json.bid.id, acc };
}
async function payOut(d) { // fund and release every milestone
  const dash = await d.emp.c.get('/api/me/dashboard');
  const ms = dash.json.contracts.find((c) => c.role === 'employer').milestones;
  const total = ms.reduce((a, m) => a + m.amount_cents, 0);
  if (total >= 100) await d.emp.c.post('/api/wallet/deposit', { amount_cents: Math.min(Math.max(total, 100), 1000000) });
  for (const m of ms) {
    assert.equal((await d.emp.c.post(`/api/milestones/${m.id}/fund`)).status, 200);
    assert.equal((await d.emp.c.post(`/api/milestones/${m.id}/release`)).status, 200);
  }
}

test('F1: a small wallet balance can be withdrawn in full and no longer blocks account deletion', async () => {
  const d = await deal({ amount: 100, milestones: [{ name: 'only', amount_cents: 100 }] });
  await payOut(d);
  assert.equal(bal(d.fre.id), 95);
  assert.equal((await d.fre.c.post('/api/wallet/withdraw', { amount_cents: 50 })).status, 400); // under the minimum and not the full balance
  const w = await d.fre.c.post('/api/wallet/withdraw', { amount_cents: 95 });
  assert.equal(w.status, 200, w.text);
  assert.equal(bal(d.fre.id), 0);
  assert.equal((await d.fre.c.del('/api/me', { password: d.fre.password })).status, 200);
});

test('F2: parallel wrong-password logins still trigger the lockout', async () => {
  const u = await signup(t.base);
  const rs = await Promise.all(Array.from({ length: 12 }, () => new Client(t.base).post('/api/auth/login', { email: u.email, password: 'wrong wrong wrong' })));
  assert.ok(rs.every((r) => r.status === 401 || r.status === 429));
  const row = t.app.db.prepare('SELECT locked_until FROM users WHERE id=?').get(u.id);
  assert.ok(row.locked_until > Date.now(), 'account should be locked');
  assert.equal((await new Client(t.base).post('/api/auth/login', { email: u.email, password: u.password })).status, 429);
});

test('F3: default milestones work for tiny fixed bids, large fixed bids and expensive hourly bids', async () => {
  assert.equal((await deal({ amount: 150 })).acc.status, 201);
  assert.equal((await deal({ amount: 100 })).acc.status, 201);
  const big = await deal({ amount: 30000000, min: 100, max: 50000000 });
  assert.equal(big.acc.status, 201, big.acc.text);
  const hourly = await deal({ amount: 300000, pay_type: 'hourly', min: 100, max: 500000 }); // $3,000/hour
  assert.equal(hourly.acc.status, 201, hourly.acc.text);
  // absurd hourly rates are rejected up front with a clear message
  const emp = await signup(t.base);
  const r = await emp.c.post('/api/projects', goodProject({ pay_type: 'hourly', min_cents: 100, max_cents: 5000000 }));
  assert.equal(r.status, 400);
});

test('F4: sending a message does not mark the other person\'s unread messages as read, and polling delivers them', async () => {
  const a = await signup(t.base, 'Alice');
  const b = await signup(t.base, 'Bob');
  const th = (await a.c.post('/api/threads', { user_id: b.id, body: 'm1 from Alice' })).json.thread_id;
  const first = await b.c.get(`/api/threads/${th}/messages`);
  const m1 = first.json.messages[0].id;
  await a.c.post(`/api/threads/${th}/messages`, { body: 'm2 from Alice' });
  await b.c.post(`/api/threads/${th}/messages`, { body: 'm3 from Bob' });
  assert.equal((await b.c.get('/api/me')).json.unread_messages, 1, 'm2 is still unread for Bob');
  const polled = await b.c.get(`/api/threads/${th}/messages?after=${m1}`);
  assert.deepEqual(polled.json.messages.map((m) => m.body), ['m2 from Alice']);
});

test('F4: opening a long thread shows the newest 200 messages, not the oldest', async () => {
  const a = await signup(t.base);
  const b = await signup(t.base);
  const th = (await a.c.post('/api/threads', { user_id: b.id, body: 'first' })).json.thread_id;
  const ins = t.app.db.prepare('INSERT INTO messages(thread_id,sender_id,body,created_at) VALUES(?,?,?,?)');
  for (let i = 2; i <= 230; i++) ins.run(th, i % 2 ? a.id : b.id, `message ${i}`, Date.now() + i);
  const r = await b.c.get(`/api/threads/${th}/messages`);
  assert.equal(r.json.messages.length, 200);
  assert.equal(r.json.messages[199].body, 'message 230');
  assert.equal(r.json.messages[0].body, 'message 31');
  assert.equal((await b.c.get('/api/me')).json.unread_messages, 0);
});

test('F5: reusing an Idempotency-Key with a different body is a conflict, not a silent no-op', async () => {
  const u = await signup(t.base);
  const h = { 'idempotency-key': 'regress-key-12345678' };
  assert.equal((await u.c.post('/api/wallet/deposit', { amount_cents: 100 }, h)).status, 200);
  assert.equal((await u.c.post('/api/wallet/deposit', { amount_cents: 100 }, h)).status, 200); // same body: replay
  assert.equal((await u.c.post('/api/wallet/deposit', { amount_cents: 500000 }, h)).status, 409);
  assert.equal(bal(u.id), 100);
});

test('F6: tiny contracts do not inflate the public jobs-done count', async () => {
  const emp = await signup(t.base);
  const fre = await signup(t.base);
  await fre.c.patch('/api/me', { is_freelancer: true });
  for (let i = 0; i < 3; i++) {
    const pid = (await emp.c.post('/api/projects', goodProject({ title: `Tiny job number ${i} for padding`, min_cents: 500, max_cents: 1000 }))).json.project.id;
    const bid = (await fre.c.post(`/api/projects/${pid}/bids`, { amount_cents: 100, days: 1, proposal: 'A proposal that is long enough to pass validation.' })).json.bid.id;
    await emp.c.post(`/api/bids/${bid}/accept`, {});
  }
  const dash = await emp.c.get('/api/me/dashboard');
  await emp.c.post('/api/wallet/deposit', { amount_cents: 1000 });
  for (const c of dash.json.contracts) for (const m of c.milestones) {
    await emp.c.post(`/api/milestones/${m.id}/fund`);
    await emp.c.post(`/api/milestones/${m.id}/release`);
  }
  assert.equal(t.app.db.prepare('SELECT jobs_done FROM users WHERE id=?').get(fre.id).jobs_done, 0);
  const big = await deal({ amount: 5000 }); // $50 contract counts
  await payOut(big);
  assert.equal(t.app.db.prepare('SELECT jobs_done FROM users WHERE id=?').get(big.fre.id).jobs_done, 1);
});

test('F7: deleting an account clears its IP addresses, rejects orphaned bids, and the export is complete', async () => {
  const owner = await signup(t.base);
  const bidder = await signup(t.base);
  const pid = (await owner.c.post('/api/projects', goodProject())).json.project.id;
  await bidder.c.post(`/api/projects/${pid}/bids`, { amount_cents: 60000, days: 5, proposal: 'A proposal that is long enough to pass validation.' });
  await owner.c.put(`/api/projects/${pid}/saved`, { saved: true });
  const exp = await owner.c.get('/api/me/export');
  for (const k of ['saved_projects', 'milestones', 'audit_log']) assert.ok(Array.isArray(exp.json[k]), `export has ${k}`);
  assert.ok(exp.json.saved_projects.length >= 1);
  assert.equal((await owner.c.del('/api/me', { password: owner.password })).status, 200);
  assert.equal(t.app.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE user_id=? AND ip<>''").get(owner.id).n, 0);
  assert.equal(t.app.db.prepare('SELECT status FROM bids WHERE project_id=?').get(pid).status, 'rejected');
});
