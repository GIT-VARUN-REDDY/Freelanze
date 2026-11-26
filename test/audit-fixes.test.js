'use strict';
// Regression tests for the independent audit findings (see docs/AUDIT.md).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, signup, goodProject, Client } = require('./support');
const { RateLimiter, ipKey } = require('../server/security');

let t;
before(async () => { t = await start(); });
after(async () => { await t.stop(); });

async function contract() {
  const employer = await signup(t.base, 'Employer');
  const freelancer = await signup(t.base, 'Freelancer');
  const p = await employer.c.post('/api/projects', goodProject());
  const bid = await freelancer.c.post(`/api/projects/${p.json.project.id}/bids`, { amount_cents: 50000, days: 7, proposal: 'I have built many booking sites and can start today.' });
  const acc = await employer.c.post(`/api/bids/${bid.json.bid.id}/accept`, {});
  assert.equal(acc.status, 201);
  return { employer, freelancer, pid: p.json.project.id };
}

test('audit 1: registering a deleted-account placeholder address is refused; placeholders are unpredictable', async () => {
  const c = new Client(t.base);
  const r = await c.post('/api/auth/register', { name: 'Mallory', email: 'deleted+5@invalid.local', password: 'correct horse battery' });
  assert.equal(r.status, 400);
  const u = await signup(t.base, 'Leaver');
  assert.equal((await u.c.del('/api/me', { password: u.password })).status, 200);
  const row = t.app.db.prepare('SELECT email FROM users WHERE id=?').get(u.id);
  assert.match(row.email, /^deleted\+[0-9a-f]{24}@invalid\.local$/);
});

test('audit 2: an unfunded contract can be cancelled by either party and then no longer blocks deletion', async () => {
  const k = await contract();
  const dash = await k.freelancer.c.get('/api/me/dashboard');
  const cid = dash.json.contracts[0].id;
  assert.equal((await k.freelancer.c.del('/api/me', { password: k.freelancer.password })).status, 409);
  const stranger = await signup(t.base, 'Stranger');
  assert.equal((await stranger.c.post(`/api/contracts/${cid}/cancel`)).status, 404);
  assert.equal((await k.freelancer.c.post(`/api/contracts/${cid}/cancel`)).status, 200);
  assert.equal(t.app.db.prepare('SELECT status FROM projects WHERE id=?').get(k.pid).status, 'open');
  assert.equal((await k.freelancer.c.del('/api/me', { password: k.freelancer.password })).status, 200);
});

test('audit 2: a contract with funded work cannot be cancelled', async () => {
  const k = await contract();
  await k.employer.c.post('/api/wallet/deposit', { amount_cents: 60000 });
  const d = await k.employer.c.get('/api/me/dashboard');
  const c0 = d.json.contracts[0];
  assert.equal((await k.employer.c.post(`/api/milestones/${c0.milestones[0].id}/fund`)).status, 200);
  assert.equal((await k.employer.c.post(`/api/contracts/${c0.id}/cancel`)).status, 409);
});

test('audit 4: parallel password guesses cannot slip past the lockout', async () => {
  const u = await signup(t.base, 'Target');
  const guesses = Array.from({ length: 9 }, (_, i) => new Client(t.base).post('/api/auth/login', { email: u.email, password: 'wrong-' + i }));
  guesses.push(new Client(t.base).post('/api/auth/login', { email: u.email, password: u.password }));
  const res = await Promise.all(guesses);
  const lockedAfter = await new Client(t.base).post('/api/auth/login', { email: u.email, password: u.password });
  assert.equal(lockedAfter.status, 429);
  assert.ok(res.filter((r) => r.status === 200).length <= 1);
});

test('audit 5: limiter evicts old keys instead of resetting; IPv6 keys use the /64', () => {
  const rl = new RateLimiter(10);
  for (let i = 0; i < 3; i++) rl.take('victim', 3, 60e3, 1000);
  assert.equal(rl.take('victim', 3, 60e3, 1001).ok, false);
  for (let i = 0; i < 9; i++) rl.take('k' + i, 1, 60e3, 1002);
  assert.equal(rl.take('victim', 3, 60e3, 1003).ok, false, 'a full table must not forgive the oldest abuser silently');
  assert.ok(rl.hits.size <= 10);
  assert.equal(ipKey('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), ipKey('2001:db8:1:2::1'));
  assert.notEqual(ipKey('2001:db8:1:3::1'), ipKey('2001:db8:1:2::1'));
  assert.equal(ipKey('203.0.113.9'), '203.0.113.9');
});

test('audit 6: login and register ignore a stale CSRF token', async () => {
  const u = await signup(t.base, 'Stale');
  const c = new Client(t.base);
  c.cookie = u.c.cookie; c.csrf = 'stale-token';
  assert.equal((await c.post('/api/auth/login', { email: u.email, password: u.password })).status, 200);
  const d = new Client(t.base);
  d.cookie = u.c.cookie; d.csrf = 'stale-token';
  assert.equal((await d.post('/api/auth/change-password', { current_password: u.password, new_password: 'another long passphrase' })).status, 403);
});

test('audit 8: "lowest rate" sorts people without a rate last', async () => {
  const r = await new Client(t.base).get('/api/freelancers?sort=low&limit=50');
  assert.equal(r.status, 200);
  const rates = r.json.items.map((f) => f.hourly_rate_cents ?? f.hourly_rate ?? null);
  const firstNull = rates.findIndex((x) => x == null);
  if (firstNull >= 0) assert.ok(rates.slice(firstNull).every((x) => x == null));
  assert.ok(rates.slice(0, firstNull < 0 ? rates.length : firstNull).every((x, i, a) => i === 0 || a[i - 1] <= x));
});

test('audit 9: invisible and bidirectional control characters are rejected in names', async () => {
  const c = new Client(t.base);
  const r = await c.post('/api/auth/register', { name: 'Ann‮evil', email: 'bidi@example.com', password: 'correct horse battery' });
  assert.equal(r.status, 400);
});
