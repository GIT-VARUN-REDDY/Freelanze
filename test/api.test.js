'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { start, Client, newUser, PROJECT } = require('./helpers');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]).toString('base64');

test('security headers, health checks, JSON errors', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const c = new Client(ctx.base);
  const r = await c.get('/healthz');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.ok(r.headers.get('x-request-id'));
  assert.equal((await c.get('/readyz')).status, 200);
  const nf = await c.get('/api/nope');
  assert.equal(nf.status, 404);
  assert.equal(nf.body.error.code, 'not_found');
  assert.equal((await c.req('DELETE', '/api/projects')).status, 405);
  assert.equal((await c.get('/api/projects?sort=evil')).status, 400);
});

test('auth: register, session, logout, validation', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const c = new Client(ctx.base);
  assert.equal((await c.get('/api/me')).body.user, null);
  const bad = await c.post('/api/auth/register', { name: 'A', email: 'nope', password: 'short' });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.error.fields);
  const ok = await c.register('Ana Lopez', 'Ana@Example.com');
  assert.equal(ok.status, 201);
  assert.equal(ok.body.user.email, 'ana@example.com');
  assert.equal(ok.body.user.pw_hash, undefined, 'never leak hashes');
  assert.match(ok.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
  const me = await c.get('/api/me');
  assert.equal(me.body.user.name, 'Ana Lopez');
  assert.equal(me.body.csrf, ok.body.csrf);
  const dup = await new Client(ctx.base).register('Other', 'ana@example.com');
  assert.equal(dup.status, 409);
  assert.equal((await c.post('/api/auth/logout')).status, 200);
  assert.equal((await c.get('/api/me')).body.user, null);
  // stored token is hashed, never the raw cookie value
  const raw = ok.headers.get('set-cookie').split(';')[0].split('=')[1];
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM sessions WHERE id=?').get(raw).n, 0);
});

test('auth: login, wrong password, lockout after repeated failures', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  await newUser(ctx, 'Ben Ko', 'ben@example.com');
  const c = new Client(ctx.base);
  assert.equal((await c.login('ben@example.com', 'wrong-password-1')).status, 401);
  assert.equal((await c.login('ghost@example.com')).status, 401, 'unknown email gives the same error');
  assert.equal((await c.login('ben@example.com')).status, 200);
  for (let i = 0; i < 5; i++) await c.login('ben@example.com', 'wrong-password-' + i);
  const locked = await c.login('ben@example.com');
  assert.equal(locked.status, 429, 'correct password still refused while locked');
  assert.equal(locked.body.error.code, 'account_locked');
});

test('CSRF, origin and content-type protections', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const c = await newUser(ctx, 'Cy Dee', 'cy@example.com');
  const noToken = await c.post('/api/projects', PROJECT, { headers: { 'X-CSRF-Token': 'wrong' } });
  assert.equal(noToken.status, 403);
  assert.equal(noToken.body.error.code, 'bad_csrf');
  const evil = await c.post('/api/projects', PROJECT, { headers: { Origin: 'https://evil.example' } });
  assert.equal(evil.status, 403);
  assert.equal(evil.body.error.code, 'bad_origin');
  const form = await c.req('POST', '/api/projects', undefined, { rawBody: 'title=x', contentType: 'application/x-www-form-urlencoded' });
  assert.equal(form.status, 415);
  const badJson = await c.req('POST', '/api/projects', undefined, { rawBody: '{nope' });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.body.error.code, 'bad_json');
  assert.equal((await c.post('/api/projects', PROJECT)).status, 201, 'valid request still works');
});

test('protected endpoints require authentication', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const c = new Client(ctx.base);
  for (const [m, u] of [['GET', '/api/me/dashboard'], ['POST', '/api/projects'], ['GET', '/api/threads'], ['POST', '/api/wallet/deposit'], ['GET', '/api/me/export'], ['POST', '/api/milestones/1/fund']]) {
    const r = await c.req(m, u, m === 'GET' ? undefined : {});
    assert.equal(r.status, 401, `${m} ${u}`);
  }
});

test('projects: create, validate, search, filter, paginate, wildcard safety', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const c = await newUser(ctx, 'Dee Fox', 'dee@example.com');
  assert.equal((await c.post('/api/projects', { ...PROJECT, title: 'short' })).status, 400);
  assert.equal((await c.post('/api/projects', { ...PROJECT, max_cents: 100 })).status, 400);
  assert.equal((await c.post('/api/projects', { ...PROJECT, category: 'Hacking' })).status, 400);
  assert.equal((await c.post('/api/projects', { ...PROJECT, min_cents: '500' })).status, 400);
  const a = await c.post('/api/projects', PROJECT);
  assert.equal(a.status, 201);
  await c.post('/api/projects', { ...PROJECT, title: 'Logo design for a coffee roaster', category: 'Design & Creative', skills: ['Branding'], min_cents: 20000, max_cents: 40000 });
  await c.post('/api/projects', { ...PROJECT, title: 'Weekly SEO writing for a SaaS blog', category: 'Writing & Content', pay_type: 'hourly', min_cents: 1800, max_cents: 3000 });
  const anon = new Client(ctx.base);
  assert.equal((await anon.get('/api/projects')).body.total, 3);
  assert.equal((await anon.get('/api/projects?q=coffee')).body.total, 1);
  assert.equal((await anon.get('/api/projects?q=branding')).body.total, 1, 'matches skills');
  assert.equal((await anon.get('/api/projects?category=' + encodeURIComponent('Design & Creative'))).body.total, 1);
  assert.equal((await anon.get('/api/projects?type=hourly')).body.total, 1);
  assert.equal((await anon.get('/api/projects?minBudget=600')).body.total, 1);
  assert.equal((await anon.get('/api/projects?q=%25')).body.total, 0, 'a literal % is not a wildcard');
  assert.equal((await anon.get('/api/projects?q=' + encodeURIComponent("' OR 1=1 --"))).body.total, 0);
  const p1 = await anon.get('/api/projects?limit=2&page=1');
  const p2 = await anon.get('/api/projects?limit=2&page=2');
  assert.equal(p1.body.items.length, 2);
  assert.equal(p2.body.items.length, 1);
  assert.equal(p1.body.items[0].skills.length >= 1, true);
  assert.equal((await anon.get('/api/projects?saved=1')).status, 401);
  assert.equal((await anon.get('/api/projects/' + a.body.project.id)).body.project.title, PROJECT.title);
  assert.equal((await anon.get('/api/projects/99999')).status, 404);
});

test('projects: saving is per user', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const owner = await newUser(ctx, 'Eli Gu', 'eli@example.com');
  const pid = (await owner.post('/api/projects', PROJECT)).body.project.id;
  const fan = await newUser(ctx, 'Fay Ho', 'fay@example.com');
  assert.equal((await fan.put(`/api/projects/${pid}/saved`, { saved: true })).status, 200);
  assert.equal((await fan.get('/api/projects?saved=1')).body.total, 1);
  assert.equal((await owner.get('/api/projects?saved=1')).body.total, 0);
  assert.equal((await fan.get('/api/projects')).body.items[0].saved, true);
  await fan.put(`/api/projects/${pid}/saved`, { saved: false });
  assert.equal((await fan.get('/api/projects?saved=1')).body.total, 0);
  assert.equal((await fan.put('/api/projects/9999/saved', { saved: true })).status, 404);
});

test('bids: rules, duplicate, owner-only listing, monthly limit', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const owner = await newUser(ctx, 'Gus Im', 'gus@example.com');
  const bidder = await newUser(ctx, 'Hal Jo', 'hal@example.com');
  const pid = (await owner.post('/api/projects', PROJECT)).body.project.id;
  const bid = { amount_cents: 80000, days: 14, proposal: 'I have built three booking systems and can start Monday.' };
  assert.equal((await owner.post(`/api/projects/${pid}/bids`, bid)).status, 403, 'cannot bid on own project');
  assert.equal((await bidder.post(`/api/projects/${pid}/bids`, { ...bid, proposal: 'short' })).status, 400);
  assert.equal((await bidder.post(`/api/projects/${pid}/bids`, { ...bid, amount_cents: 0 })).status, 400);
  assert.equal((await bidder.post(`/api/projects/${pid}/bids`, bid)).status, 201);
  assert.equal((await bidder.post(`/api/projects/${pid}/bids`, bid)).status, 409, 'duplicate bid');
  assert.equal((await bidder.post('/api/projects/9999/bids', bid)).status, 404);
  assert.equal((await bidder.get(`/api/projects/${pid}/bids`)).status, 404, 'bidders cannot read other bids');
  const list = await owner.get(`/api/projects/${pid}/bids`);
  assert.equal(list.body.bids.length, 1);
  assert.equal(list.body.bids[0].bidder.email, undefined, 'bidder email not exposed');
  assert.equal((await owner.get('/api/me/dashboard')).body.projects[0].bid_count, 1);
  assert.equal((await owner.get('/api/projects/' + pid)).body.project.bid_count, 1);
  assert.equal((await owner.get('/api/threads')).status, 200);
  assert.ok((await owner.get('/api/notifications')).body.items.some((n) => /New bid/.test(n.body)));
  // monthly limit: 8 on free plan
  const busy = await newUser(ctx, 'Ivy Kay', 'ivy@example.com');
  let last;
  for (let i = 0; i < 9; i++) {
    const p = (await owner.post('/api/projects', { ...PROJECT, title: 'Project number ' + i + ' for limits' })).body.project.id;
    last = await busy.post(`/api/projects/${p}/bids`, bid);
  }
  assert.equal(last.status, 403);
  assert.equal(last.body.error.code, 'bid_limit');
});

test('full escrow flow: accept, deposit, fund, submit, release, ledger integrity', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const emp = await newUser(ctx, 'Jo Lee', 'jo@example.com');
  const fre = await newUser(ctx, 'Kai Mo', 'kai@example.com');
  const other = await newUser(ctx, 'Lu Ng', 'lu@example.com');
  const pid = (await emp.post('/api/projects', PROJECT)).body.project.id;
  const bidId = (await fre.post(`/api/projects/${pid}/bids`, { amount_cents: 100000, days: 10, proposal: 'Detailed proposal for this booking site build.' })).body.bid.id;
  const lateBidder = await newUser(ctx, 'Ma Ox', 'ma@example.com');
  const lateBid = (await lateBidder.post(`/api/projects/${pid}/bids`, { amount_cents: 90000, days: 10, proposal: 'Another detailed proposal for this site.' })).body.bid.id;

  assert.equal((await other.post(`/api/bids/${bidId}/accept`, {})).status, 404, 'non-owner cannot accept');
  assert.equal((await emp.post(`/api/bids/${bidId}/accept`, { milestones: [{ name: 'Everything', amount_cents: 5 }] })).status, 400);
  assert.equal((await emp.post(`/api/bids/${bidId}/accept`, { milestones: [{ name: 'Only half', amount_cents: 50000 }] })).status, 400, 'must sum to bid');
  const acc = await emp.post(`/api/bids/${bidId}/accept`, {});
  assert.equal(acc.status, 201);
  assert.equal((await emp.post(`/api/bids/${bidId}/accept`, {})).status, 409);
  assert.equal((await emp.post(`/api/bids/${lateBid}/accept`, {})).status, 409, 'project already awarded');
  assert.equal((await lateBidder.post(`/api/projects/${pid}/bids`, { amount_cents: 1000, days: 1, proposal: 'x'.repeat(30) })).status, 409);

  const dash = (await emp.get('/api/me/dashboard')).body;
  const contract = dash.contracts[0];
  assert.equal(contract.role, 'employer');
  assert.deepEqual(contract.milestones.map((m) => m.amount_cents), [50000, 50000]);
  const [m1, m2] = contract.milestones;

  assert.equal((await emp.post(`/api/milestones/${m1.id}/fund`, {})).status, 402, 'no money yet');
  assert.equal((await emp.post('/api/wallet/deposit', { amount_cents: 150000 })).body.balance_cents, 150000);
  assert.equal((await fre.post(`/api/milestones/${m1.id}/fund`, {})).status, 404, 'freelancer cannot fund');
  assert.equal((await other.post(`/api/milestones/${m1.id}/fund`, {})).status, 404, 'stranger cannot fund');
  assert.equal((await emp.post(`/api/milestones/${m1.id}/release`, {})).status, 409, 'cannot release unfunded');
  assert.equal((await emp.post(`/api/milestones/${m1.id}/fund`, {})).body.balance_cents, 100000);
  assert.equal((await emp.post(`/api/milestones/${m1.id}/fund`, {})).status, 409, 'cannot fund twice');
  assert.equal((await emp.get('/api/me/dashboard')).body.escrow_cents, 50000);

  assert.equal((await emp.post(`/api/milestones/${m1.id}/submit`, {})).status, 404, 'employer cannot submit');
  assert.equal((await fre.post(`/api/milestones/${m1.id}/release`, {})).status, 404, 'freelancer cannot release');
  assert.equal((await fre.post(`/api/milestones/${m1.id}/submit`, {})).status, 200);
  assert.equal((await fre.post(`/api/milestones/${m1.id}/submit`, {})).status, 409);
  const rel = await emp.post(`/api/milestones/${m1.id}/release`, {});
  assert.equal(rel.status, 200);
  assert.equal(rel.body.fee_cents, 2500, '5% fee');
  assert.equal((await emp.post(`/api/milestones/${m1.id}/release`, {})).status, 409, 'no double release');

  assert.equal((await emp.post(`/api/milestones/${m2.id}/fund`, {})).status, 200);
  assert.equal((await emp.post(`/api/milestones/${m2.id}/release`, {})).status, 200);

  const fd = (await fre.get('/api/me/dashboard')).body;
  assert.equal(fd.balance_cents, 95000);
  assert.equal(fd.earned_cents, 95000);
  assert.equal(fd.contracts[0].status, 'completed');
  assert.equal(fd.earnings[11].cents, 95000, 'current month bar');
  assert.equal((await fre.get('/api/me')).body.user.jobs_done, 1);
  assert.equal((await emp.get('/api/me/dashboard')).body.escrow_cents, 0);

  const sum = (acct) => ctx.db.prepare('SELECT COALESCE(SUM(amount_cents),0) n FROM ledger WHERE account=?').get(acct).n;
  assert.equal(ctx.db.prepare('SELECT SUM(amount_cents) n FROM ledger').get().n, 0, 'ledger balances to zero');
  assert.equal(sum('platform:fees'), 5000);
  assert.equal(sum('escrow:' + m1.id) + sum('escrow:' + m2.id), 0, 'escrow empty after release');
  assert.equal(sum('external:psp'), -(150000 - 0), 'external funds = deposits');
  const unbalanced = ctx.db.prepare('SELECT tx_id FROM ledger GROUP BY tx_id HAVING SUM(amount_cents)<>0').all();
  assert.equal(unbalanced.length, 0, 'every transaction balances');

  assert.equal((await fre.post('/api/wallet/withdraw', { amount_cents: 95001 })).status, 402);
  assert.equal((await fre.post('/api/wallet/withdraw', { amount_cents: 95000 })).body.balance_cents, 0);
});

test('hourly bid acceptance creates a one-week milestone by default', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const emp = await newUser(ctx, 'Nia Ox', 'nia@example.com');
  const fre = await newUser(ctx, 'Oz Pe', 'oz@example.com');
  const pid = (await emp.post('/api/projects', { ...PROJECT, pay_type: 'hourly', min_cents: 2000, max_cents: 4000 })).body.project.id;
  const bid = (await fre.post(`/api/projects/${pid}/bids`, { amount_cents: 3000, days: 30, proposal: 'Available twenty hours weekly starting now.' })).body.bid.id;
  await emp.post(`/api/bids/${bid}/accept`, {});
  assert.deepEqual((await emp.get('/api/me/dashboard')).body.contracts[0].milestones.map((m) => m.amount_cents), [120000]);
});

test('payments: disabled by default, limits, idempotency', async (t) => {
  const off = await start({ paymentProvider: '' });
  t.after(() => off.close());
  const u0 = await newUser(off, 'Pat Qi', 'pat@example.com');
  const r0 = await u0.post('/api/wallet/deposit', { amount_cents: 1000 });
  assert.equal(r0.status, 501);
  assert.equal(r0.body.error.code, 'payments_unavailable');

  const ctx = await start();
  t.after(() => ctx.close());
  const u = await newUser(ctx, 'Quin Ra', 'quin@example.com');
  assert.equal((await u.post('/api/wallet/deposit', { amount_cents: 99 })).status, 400);
  assert.equal((await u.post('/api/wallet/deposit', { amount_cents: 1000001 })).status, 400);
  assert.equal((await u.post('/api/wallet/deposit', { amount_cents: 10.5 })).status, 400);
  assert.equal((await u.post('/api/wallet/deposit', { amount_cents: -500 })).status, 400);
  const key = { headers: { 'Idempotency-Key': 'abc12345-key' } };
  const a = await u.post('/api/wallet/deposit', { amount_cents: 5000 }, key);
  const b = await u.post('/api/wallet/deposit', { amount_cents: 5000 }, key);
  assert.equal(a.body.balance_cents, 5000);
  assert.equal(b.body.balance_cents, 5000, 'replay returns the first result, no second deposit');
  assert.equal((await u.get('/api/me/dashboard')).body.balance_cents, 5000);
  assert.equal((await u.post('/api/wallet/withdraw', { amount_cents: 1000 }, key)).status, 409, 'key reuse on another route');
  assert.equal((await u.post('/api/wallet/deposit', { amount_cents: 1000 }, { headers: { 'Idempotency-Key': 'x' } })).status, 400);
});

test('messaging: threads are private to their two members', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const a = await newUser(ctx, 'Rae Su', 'rae@example.com');
  const b = await newUser(ctx, 'Sol Te', 'sol@example.com');
  const spy = await newUser(ctx, 'Tom Un', 'tom@example.com');
  assert.equal((await a.post('/api/threads', { user_id: a.id, body: 'hi me' })).status, 400);
  assert.equal((await a.post('/api/threads', { user_id: 9999, body: 'hi' })).status, 404);
  const t1 = await a.post('/api/threads', { user_id: b.id, subject: 'Salon site', body: 'Hello Sol' });
  assert.equal(t1.status, 201);
  const tid = t1.body.thread_id;
  const again = await a.post('/api/threads', { user_id: b.id, body: 'Second message' });
  assert.equal(again.body.thread_id, tid, 'reuses the same conversation');
  assert.equal((await b.get('/api/me')).body.unread_messages, 2);
  const msgs = await b.get(`/api/threads/${tid}/messages`);
  assert.equal(msgs.body.messages.length, 2);
  assert.equal(msgs.body.messages[0].mine, false);
  assert.equal((await b.get('/api/me')).body.unread_messages, 0, 'reading marks as read');
  assert.equal((await b.post(`/api/threads/${tid}/messages`, { body: 'Hi Rae' })).status, 201);
  assert.equal((await b.get(`/api/threads/${tid}/messages?after=${msgs.body.messages[1].id}`)).body.messages.length, 0);
  assert.equal((await a.get(`/api/threads/${tid}/messages?after=${msgs.body.messages[1].id}`)).body.messages.length, 1);
  assert.equal((await spy.get(`/api/threads/${tid}/messages`)).status, 404);
  assert.equal((await spy.post(`/api/threads/${tid}/messages`, { body: 'let me in' })).status, 404);
  assert.equal((await spy.get('/api/threads')).body.threads.length, 0);
  assert.equal((await a.post(`/api/threads/${tid}/messages`, { body: '' })).status, 400);
  assert.equal((await a.post(`/api/threads/${tid}/messages`, { body: 'x'.repeat(2001) })).status, 400);
  const list = (await a.get('/api/threads')).body.threads;
  assert.equal(list.length, 1);
  assert.equal(list[0].other.name, 'Sol Te');
});

test('stored text is returned as data and never interpreted (XSS payloads are inert strings)', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const u = await newUser(ctx, '<img src=x onerror=alert(1)>', 'xss@example.com');
  const title = '<script>alert(1)</script> project title';
  const r = await u.post('/api/projects', { ...PROJECT, title });
  assert.equal(r.body.project.title, title);
  assert.match(r.headers.get('content-type'), /^application\/json/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});

test('contest entries: real upload validation, ownership, limits', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  ctx.db.prepare("INSERT INTO contests(title,category,description,prize_cents,ends_at,created_at) VALUES('Logo for bees','Design','d',35000,?,?)").run(Date.now() + 5 * 86400e3, Date.now());
  ctx.db.prepare("INSERT INTO contests(title,category,description,prize_cents,ends_at,created_at) VALUES('Old one','Design','d',100,?,?)").run(Date.now() - 1000, Date.now());
  const u = await newUser(ctx, 'Uma Vo', 'uma@example.com');
  const list = await u.get('/api/contests');
  assert.equal(list.body.items.length, 1, 'ended contests hidden');
  const cid = list.body.items[0].id;
  const entry = (file, title = 'My entry') => u.post(`/api/contests/${cid}/entries`, { title, notes: 'n', file });
  assert.equal((await entry({ name: 'a.png', data: Buffer.from('<script>alert(1)</script> not an image at all').toString('base64') })).status, 400, 'magic bytes enforced');
  assert.equal((await entry({ name: 'a.png', data: 'not base64!!' })).status, 400);
  assert.equal((await entry({ name: 'a.png' })).status, 400);
  assert.equal((await u.post('/api/contests/9999/entries', { title: 'x1', file: { name: 'a.png', data: PNG } })).status, 404);
  const ok = await entry({ name: '../../evil/..\\name.png', data: PNG });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.entry.file_name.includes('/'), false);
  assert.equal(ok.body.entry.file_name.includes('\\'), false);
  const stored = ctx.db.prepare('SELECT file_key FROM contest_entries').get().file_key;
  assert.match(stored, /^[0-9a-f-]{36}\.png$/, 'server-generated file name');
  assert.ok(fs.existsSync(path.join(ctx.uploadDir, stored)));
  assert.equal((await u.get('/api/contests')).body.items[0].entries, 1);
  const dl = await u.get(`/api/entries/${ok.body.entry.id}/file`);
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-type'), 'image/png');
  assert.match(dl.headers.get('content-disposition'), /^attachment/);
  const stranger = await newUser(ctx, 'Wes Xu', 'wes@example.com');
  assert.equal((await stranger.get(`/api/entries/${ok.body.entry.id}/file`)).status, 404);
  await entry({ name: 'b.png', data: PNG });
  await entry({ name: 'c.png', data: PNG });
  assert.equal((await entry({ name: 'd.png', data: PNG })).status, 409, '3 entries max');
  const big = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(1.6 * 1024 * 1024, 1)]).toString('base64');
  assert.equal((await stranger.post(`/api/contests/${cid}/entries`, { title: 'Big one', file: { name: 'big.png', data: big } })).status, 400, 'oversize file');
});

test('request body size limit', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const u = await newUser(ctx, 'Yan Zo', 'yan@example.com');
  const r = await u.post('/api/projects', { ...PROJECT, description: 'x'.repeat(40000) });
  assert.equal(r.status, 413);
});

test('profile, freelancer directory, privacy export and account deletion', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const f = await newUser(ctx, 'Zed Al', 'zed@example.com');
  assert.equal((await f.patch('/api/me', { hourly_rate_cents: 50 })).status, 400);
  assert.equal((await f.patch('/api/me', { skills: ['<b>'] })).status, 400);
  const up = await f.patch('/api/me', { headline: 'Full-stack engineer', country: 'India', hourly_rate_cents: 4000, is_freelancer: true, skills: ['React', 'Node.js'] });
  assert.equal(up.status, 200);
  assert.deepEqual(up.body.user.skills, ['Node.js', 'React']);
  const anon = new Client(ctx.base);
  const dir = await anon.get('/api/freelancers?q=react&country=India&maxRate=50&minRating=0');
  assert.equal(dir.body.total, 1);
  assert.equal(dir.body.items[0].email, undefined, 'no email in public directory');
  assert.equal((await anon.get('/api/freelancers?maxRate=10')).body.total, 0);
  assert.equal((await anon.get('/api/meta')).body.countries[0], 'India');

  const exp = await f.get('/api/me/export');
  assert.equal(exp.status, 200);
  assert.equal(exp.body.profile.email, 'zed@example.com');
  assert.equal(exp.body.profile.pw_hash, undefined);

  assert.equal((await f.del('/api/me', { password: 'wrong-password-xx' })).status, 403);
  const gone = await f.del('/api/me', { password: 'correct-horse-battery' });
  assert.equal(gone.status, 200);
  assert.equal((await f.get('/api/me')).body.user, null, 'session ended');
  assert.equal((await new Client(ctx.base).login('zed@example.com')).status, 401);
  assert.equal((await anon.get('/api/freelancers')).body.total, 0, 'removed from directory');
  const row = ctx.db.prepare('SELECT email,name FROM users WHERE id=?').get(f.id);
  assert.equal(row.name, 'Deleted user');
  assert.match(row.email, /^deleted\+/);
  assert.equal((await new Client(ctx.base).register('Re Use', 'zed@example.com')).status, 201, 'email can be reused after deletion');
});

test('account deletion is blocked while money or contracts are outstanding', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const u = await newUser(ctx, 'Abe Cy', 'abe@example.com');
  await u.post('/api/wallet/deposit', { amount_cents: 5000 });
  const r = await u.del('/api/me', { password: 'correct-horse-battery' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'balance_not_empty');
  assert.equal((await u.get('/api/me')).body.user.email, 'abe@example.com', 'still signed in and intact');
});

test('change password revokes other sessions', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const a = await newUser(ctx, 'Bo Di', 'bo@example.com');
  const second = new Client(ctx.base);
  await second.login('bo@example.com');
  assert.equal((await a.post('/api/auth/change-password', { current_password: 'nope-nope-nope', new_password: 'brand-new-passphrase' })).status, 403);
  assert.equal((await a.post('/api/auth/change-password', { current_password: 'correct-horse-battery', new_password: 'brand-new-passphrase' })).status, 200);
  assert.equal((await second.get('/api/me')).body.user, null, 'other session revoked');
  assert.equal((await a.get('/api/me')).body.user.email, 'bo@example.com', 'current session kept');
  assert.equal((await new Client(ctx.base).login('bo@example.com', 'brand-new-passphrase')).status, 200);
});

test('rate limiting returns 429 with Retry-After', async (t) => {
  const ctx = await start({ rateLimit: true });
  t.after(() => ctx.close());
  const c = new Client(ctx.base);
  let last;
  for (let i = 0; i < 12; i++) last = await c.post('/api/auth/login', { email: 'x@example.com', password: 'whatever-pass' });
  assert.equal(last.status, 429);
  assert.ok(Number(last.headers.get('retry-after')) >= 1);
  let reg;
  for (let i = 0; i < 6; i++) reg = await new Client(ctx.base).post('/api/auth/register', { name: 'R' + i + 'x', email: `r${i}@example.com`, password: 'correct-horse-battery' });
  assert.equal(reg.status, 429, 'registration is limited per IP');
});

test('notifications can be read and cleared', async (t) => {
  const ctx = await start();
  t.after(() => ctx.close());
  const u = await newUser(ctx, 'Cal Ed', 'cal@example.com');
  assert.equal((await u.get('/api/me')).body.unread_notifications, 1, 'welcome note');
  assert.equal((await u.post('/api/notifications/read')).status, 200);
  assert.equal((await u.get('/api/me')).body.unread_notifications, 0);
});
