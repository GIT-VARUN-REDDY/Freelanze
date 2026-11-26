'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, signup, goodProject } = require('./support');

let t;
before(async () => { t = await start(); });
after(async () => { await t.stop(); });

const ledgerSum = () => t.app.db.prepare('SELECT COALESCE(SUM(amount_cents),0) s FROM ledger').get().s;
const balanceOf = (uid) => t.app.db.prepare('SELECT COALESCE(SUM(amount_cents),0) b FROM ledger WHERE account=?').get(`wallet:${uid}`).b;

// Employer posts, freelancer bids, employer accepts: returns contract with 2 milestones of 25000 each.
async function contract(amount = 50000) {
  const employer = await signup(t.base, 'Employer');
  const freelancer = await signup(t.base, 'Freelancer');
  const p = await employer.c.post('/api/projects', goodProject());
  const pid = p.json.project.id;
  const bid = await freelancer.c.post(`/api/projects/${pid}/bids`, { amount_cents: amount, days: 7, proposal: 'I have built many booking sites and can start today.' });
  assert.equal(bid.status, 201);
  const acc = await employer.c.post(`/api/bids/${bid.json.bid.id}/accept`, {});
  assert.equal(acc.status, 201);
  const dash = await employer.c.get('/api/me/dashboard');
  const ms = dash.json.contracts[0].milestones;
  return { employer, freelancer, pid, ms, bidId: bid.json.bid.id };
}

test('payments are off by default (501) and the stub is refused in production config', async () => {
  const off = await start({ paymentProvider: '' });
  try {
    const u = await signup(off.base);
    assert.equal((await u.c.post('/api/wallet/deposit', { amount_cents: 1000 })).status, 501);
  } finally { await off.stop(); }
  const { load } = require('../server/config');
  assert.throws(() => load({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'stub', COOKIE_SECURE: 'true' }), /refused in production/);
});

test('deposit and withdraw move the wallet balance and reject bad amounts', async () => {
  const u = await signup(t.base);
  assert.equal((await u.c.post('/api/wallet/deposit', { amount_cents: 50000 })).json.balance_cents, 50000);
  assert.equal((await u.c.post('/api/wallet/withdraw', { amount_cents: 20000 })).json.balance_cents, 30000);
  assert.equal((await u.c.post('/api/wallet/withdraw', { amount_cents: 30001 })).status, 402);
  for (const amount_cents of [0, -5, 1.5, '100', null, 99, 1000001, Number.MAX_SAFE_INTEGER]) {
    assert.equal((await u.c.post('/api/wallet/deposit', { amount_cents })).status, 400, String(amount_cents));
  }
  assert.equal(balanceOf(u.id), 30000);
});

test('ledger always balances to zero and cannot be edited or deleted', async () => {
  const k = await contract();
  await k.employer.c.post('/api/wallet/deposit', { amount_cents: 100000 });
  await k.employer.c.post(`/api/milestones/${k.ms[0].id}/fund`);
  await k.employer.c.post(`/api/milestones/${k.ms[0].id}/release`);
  assert.equal(ledgerSum(), 0);
  assert.throws(() => t.app.db.prepare('UPDATE ledger SET amount_cents=1').run(), /append-only/);
  assert.throws(() => t.app.db.prepare('DELETE FROM ledger').run(), /append-only/);
});

test('full escrow lifecycle: fund, submit, release with platform fee', async () => {
  const k = await contract(50000);
  const [m1, m2] = k.ms;
  assert.equal(m1.amount_cents + m2.amount_cents, 50000);
  assert.equal((await k.employer.c.post(`/api/milestones/${m1.id}/fund`)).status, 402); // no money yet
  await k.employer.c.post('/api/wallet/deposit', { amount_cents: 60000 });
  const f = await k.employer.c.post(`/api/milestones/${m1.id}/fund`);
  assert.equal(f.status, 200);
  assert.equal(f.json.balance_cents, 60000 - m1.amount_cents);
  assert.equal((await k.employer.c.post(`/api/milestones/${m1.id}/fund`)).status, 409); // not twice
  assert.equal((await k.freelancer.c.post(`/api/milestones/${m1.id}/submit`)).status, 200);
  const rel = await k.employer.c.post(`/api/milestones/${m1.id}/release`);
  assert.equal(rel.status, 200);
  const fee = Math.floor(m1.amount_cents * 500 / 10000);
  assert.equal(rel.json.fee_cents, fee);
  assert.equal(balanceOf(k.freelancer.id), m1.amount_cents - fee);
  assert.equal((await k.employer.c.post(`/api/milestones/${m1.id}/release`)).status, 409); // no double pay
  assert.equal(balanceOf(k.freelancer.id), m1.amount_cents - fee);
  await k.employer.c.post(`/api/milestones/${m2.id}/fund`);
  await k.employer.c.post(`/api/milestones/${m2.id}/release`);
  const c = t.app.db.prepare('SELECT status FROM contracts WHERE project_id=?').get(k.pid);
  assert.equal(c.status, 'completed');
  assert.equal(t.app.db.prepare('SELECT jobs_done FROM users WHERE id=?').get(k.freelancer.id).jobs_done, 1);
  assert.equal(ledgerSum(), 0);
});

test('authorization: only the employer funds/releases and only the freelancer submits', async () => {
  const k = await contract();
  const stranger = await signup(t.base);
  const id = k.ms[0].id;
  await k.employer.c.post('/api/wallet/deposit', { amount_cents: 60000 });
  for (const who of [stranger, k.freelancer]) {
    assert.equal((await who.c.post(`/api/milestones/${id}/fund`)).status, 404);
    assert.equal((await who.c.post(`/api/milestones/${id}/release`)).status, 404);
  }
  await k.employer.c.post(`/api/milestones/${id}/fund`);
  for (const who of [stranger, k.employer]) assert.equal((await who.c.post(`/api/milestones/${id}/submit`)).status, 404);
  // the freelancer cannot pay themselves
  assert.equal((await k.freelancer.c.post(`/api/milestones/${id}/release`)).status, 404);
  assert.equal(balanceOf(k.freelancer.id), 0);
});

test('a freelancer cannot release before funding and an unfunded milestone cannot be submitted', async () => {
  const k = await contract();
  const id = k.ms[0].id;
  assert.equal((await k.employer.c.post(`/api/milestones/${id}/release`)).status, 409);
  assert.equal((await k.freelancer.c.post(`/api/milestones/${id}/submit`)).status, 409);
});

test('concurrent double release pays exactly once', async () => {
  const k = await contract();
  const id = k.ms[0].id;
  await k.employer.c.post('/api/wallet/deposit', { amount_cents: 60000 });
  await k.employer.c.post(`/api/milestones/${id}/fund`);
  const rs = await Promise.all(Array.from({ length: 8 }, () => k.employer.c.post(`/api/milestones/${id}/release`)));
  assert.equal(rs.filter((r) => r.status === 200).length, 1);
  const fee = Math.floor(k.ms[0].amount_cents * 500 / 10000);
  assert.equal(balanceOf(k.freelancer.id), k.ms[0].amount_cents - fee);
});

test('concurrent withdrawals cannot overdraw the wallet', async () => {
  const u = await signup(t.base);
  await u.c.post('/api/wallet/deposit', { amount_cents: 10000 });
  const rs = await Promise.all(Array.from({ length: 8 }, () => u.c.post('/api/wallet/withdraw', { amount_cents: 4000 })));
  assert.equal(rs.filter((r) => r.status === 200).length, 2);
  assert.equal(balanceOf(u.id), 2000);
});

test('Idempotency-Key makes a retried deposit apply once', async () => {
  const u = await signup(t.base);
  const h = { 'idempotency-key': 'key-abcdef-123456' };
  const a = await u.c.post('/api/wallet/deposit', { amount_cents: 5000 }, h);
  const b = await u.c.post('/api/wallet/deposit', { amount_cents: 5000 }, h);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(balanceOf(u.id), 5000);
  assert.equal((await u.c.post('/api/wallet/withdraw', { amount_cents: 100 }, h)).status, 409); // same key, different request
  assert.equal((await u.c.post('/api/wallet/deposit', { amount_cents: 5000 }, { 'idempotency-key': 'bad key!' })).status, 400);
});

test('a client cannot read or change another user\'s dashboard numbers', async () => {
  const a = await signup(t.base);
  const b = await signup(t.base);
  await a.c.post('/api/wallet/deposit', { amount_cents: 7000 });
  const d = await b.c.get('/api/me/dashboard');
  assert.equal(d.json.balance_cents, 0);
  assert.equal((await a.c.get('/api/me/dashboard')).json.balance_cents, 7000);
});

test('account deletion is blocked while wallet has money or contracts are active', async () => {
  const k = await contract();
  assert.equal((await k.freelancer.c.del('/api/me', { password: k.freelancer.password })).status, 409); // active contract
  const u = await signup(t.base);
  await u.c.post('/api/wallet/deposit', { amount_cents: 1000 });
  assert.equal((await u.c.del('/api/me', { password: u.password })).status, 409); // balance
});
