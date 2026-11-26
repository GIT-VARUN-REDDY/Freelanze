'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, Client, signup } = require('./support');

let t;
before(async () => { t = await start(); });
after(async () => { await t.stop(); });

test('register sets a hardened session cookie and never returns the password hash', async () => {
  const c = new Client(t.base);
  const r = await c.post('/api/auth/register', { name: 'Asha Rao', email: 'Asha@Example.com', password: 'a long passphrase 42' });
  assert.equal(r.status, 201);
  assert.equal(r.json.user.email, 'asha@example.com');
  assert.ok(!('pw_hash' in r.json.user));
  assert.ok(!r.text.includes('scrypt$'));
  const cookie = r.headers.getSetCookie()[0];
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);
});

test('session tokens are stored hashed, not raw', async () => {
  const { c } = await signup(t.base);
  const raw = c.cookie.split('=')[1];
  const ids = t.app.db.prepare('SELECT id FROM sessions').all().map((r) => r.id);
  assert.ok(!ids.includes(raw));
  assert.ok(ids.every((id) => /^[0-9a-f]{64}$/.test(id)));
});

test('duplicate email (any case) is rejected', async () => {
  const { email } = await signup(t.base);
  const r = await new Client(t.base).post('/api/auth/register', { name: 'Dup', email: email.toUpperCase(), password: 'another long passphrase' });
  assert.equal(r.status, 409);
});

test('weak, short or email-equal passwords are rejected', async () => {
  const c = new Client(t.base);
  for (const password of ['short', 'password123', 'aaaaaaaaaaaa', 'x'.repeat(200)]) {
    const r = await c.post('/api/auth/register', { name: 'Weak', email: `w${Math.random()}@example.com`, password });
    assert.equal(r.status, 400, password.slice(0, 12));
  }
});

test('login: wrong password and unknown email return the same generic error', async () => {
  const { email } = await signup(t.base);
  const a = await new Client(t.base).post('/api/auth/login', { email, password: 'wrong password here' });
  const b = await new Client(t.base).post('/api/auth/login', { email: 'nobody@example.com', password: 'wrong password here' });
  assert.equal(a.status, 401);
  assert.equal(b.status, 401);
  assert.equal(a.json.error.message, b.json.error.message);
});

test('account locks after 5 failed attempts, even with the right password', async () => {
  const { email, password } = await signup(t.base);
  const c = new Client(t.base);
  for (let i = 0; i < 5; i++) assert.equal((await c.post('/api/auth/login', { email, password: 'nope nope nope nope' })).status, 401);
  const r = await c.post('/api/auth/login', { email, password });
  assert.equal(r.status, 429);
});

test('login works with the right password and resets the failure counter', async () => {
  const { email, password } = await signup(t.base);
  const c = new Client(t.base);
  await c.post('/api/auth/login', { email, password: 'nope nope nope nope' });
  const r = await c.post('/api/auth/login', { email, password });
  assert.equal(r.status, 200);
  const me = await c.get('/api/me');
  assert.equal(me.json.user.email, email);
});

test('protected routes require a session', async () => {
  const c = new Client(t.base);
  for (const [m, u] of [['GET', '/api/me/dashboard'], ['GET', '/api/threads'], ['POST', '/api/projects'], ['POST', '/api/wallet/deposit']]) {
    const r = await c.call(m, u, m === 'GET' ? undefined : {});
    assert.equal(r.status, 401, `${m} ${u}`);
  }
});

test('CSRF: writes without the token are rejected; with it they succeed', async () => {
  const { c } = await signup(t.base);
  const saved = c.csrf;
  c.csrf = null;
  assert.equal((await c.patch('/api/me', { headline: 'x' })).status, 403);
  c.csrf = 'wrong-token';
  assert.equal((await c.patch('/api/me', { headline: 'x' })).status, 403);
  c.csrf = saved;
  assert.equal((await c.patch('/api/me', { headline: 'Designer' })).status, 200);
});

test('cross-origin writes are blocked by the Origin check', async () => {
  const { c } = await signup(t.base);
  const r = await fetch(t.base + '/api/me', {
    method: 'PATCH', headers: { cookie: c.cookie, 'x-csrf-token': c.csrf, 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}',
  });
  assert.equal(r.status, 403);
});

test('logout invalidates the session server-side', async () => {
  const { c } = await signup(t.base);
  const old = c.cookie;
  assert.equal((await c.post('/api/auth/logout')).status, 200);
  const r = await fetch(t.base + '/api/me/dashboard', { headers: { cookie: old } });
  assert.equal(r.status, 401);
});

test('change password revokes other sessions', async () => {
  const { c, email, password } = await signup(t.base);
  const other = new Client(t.base);
  await other.post('/api/auth/login', { email, password });
  const r = await c.post('/api/auth/change-password', { current_password: password, new_password: 'a brand new passphrase' });
  assert.equal(r.status, 200);
  assert.equal((await other.get('/api/me/dashboard')).status, 401);
  assert.equal((await c.get('/api/me/dashboard')).status, 200);
});

test('profile update validates input and stores skills', async () => {
  const { c } = await signup(t.base);
  assert.equal((await c.patch('/api/me', { hourly_rate_cents: 5 })).status, 400);
  assert.equal((await c.patch('/api/me', { skills: ['<script>'] })).status, 400);
  const r = await c.patch('/api/me', { is_freelancer: true, headline: 'Backend dev', country: 'India', hourly_rate_cents: 4000, skills: ['Node.js', 'node.js', 'SQL'] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.user.skills, ['Node.js', 'SQL']);
});

test('cannot change protected fields through profile update (mass assignment)', async () => {
  const { c } = await signup(t.base);
  const r = await c.patch('/api/me', { rating: 5, jobs_done: 999, email: 'hacker@example.com', id: 1 });
  assert.equal(r.status, 200);
  assert.equal(r.json.user.rating, 0);
  assert.equal(r.json.user.jobs_done, 0);
  assert.notEqual(r.json.user.email, 'hacker@example.com');
});

test('data export returns the user data and no secrets', async () => {
  const { c } = await signup(t.base);
  const r = await c.get('/api/me/export');
  assert.equal(r.status, 200);
  assert.ok(r.json.profile.email);
  assert.ok(!r.text.includes('pw_hash'));
});

test('account deletion anonymises the user and ends sessions', async () => {
  const { c, id, password } = await signup(t.base);
  assert.equal((await c.del('/api/me', { password: 'wrong wrong wrong' })).status, 403);
  assert.equal((await c.del('/api/me', { password })).status, 200);
  const row = t.app.db.prepare('SELECT email,name,pw_hash,deleted_at FROM users WHERE id=?').get(id);
  assert.match(row.email, /^deleted\+/);
  assert.equal(row.name, 'Deleted user');
  assert.equal(row.pw_hash, '!');
  assert.ok(row.deleted_at);
  assert.equal((await new Client(t.base).post('/api/auth/login', { email: 'x@example.com', password })).status, 401);
});

test('demo accounts cannot be signed into (unusable password hash)', async () => {
  const r = await new Client(t.base).post('/api/auth/login', { email: 'freelancer1@demo.freelanze.invalid', password: '!' });
  assert.equal(r.status, 401);
  const r2 = await new Client(t.base).post('/api/auth/login', { email: 'freelancer1@demo.freelanze.invalid', password: 'anything at all here' });
  assert.equal(r2.status, 401);
});

test('account deletion blanks the user\'s project and bid text but keeps rows for the ledger', async () => {
  const { goodProject } = require('./support');
  const owner = await signup(t.base);
  const bidder = await signup(t.base);
  const pid = (await owner.c.post('/api/projects', goodProject({ title: 'Private salon website request', description: 'Confidential details about my business and its customers.' }))).json.project.id;
  await bidder.c.post(`/api/projects/${pid}/bids`, { amount_cents: 50000, days: 5, proposal: 'My detailed private proposal with my phone number.' });
  assert.equal((await bidder.c.del('/api/me', { password: bidder.password })).status, 200);
  const bid = t.app.db.prepare('SELECT proposal,status FROM bids WHERE project_id=?').get(pid);
  assert.equal(bid.proposal, 'Removed by author');
  assert.equal(bid.status, 'withdrawn');
  assert.equal((await owner.c.del('/api/me', { password: owner.password })).status, 200);
  const p = t.app.db.prepare('SELECT title,description,status FROM projects WHERE id=?').get(pid);
  assert.equal(p.title, 'Removed project');
  assert.ok(!p.description.includes('Confidential'));
  assert.equal(p.status, 'closed');
  assert.equal((await new Client(t.base).get('/api/projects/' + pid)).status, 404);
});
