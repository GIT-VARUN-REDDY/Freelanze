'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { start, Client, signup } = require('./support');
const { RateLimiter, hashPassword, verifyPassword, parseCookies, clientIp } = require('../server/security');
const { load } = require('../server/config');

test('security headers are present on pages, API responses and errors', async () => {
  const t = await start();
  try {
    for (const url of ['/', '/api/meta', '/api/nope', '/missing.txt']) {
      const r = await fetch(t.base + url);
      assert.match(r.headers.get('content-security-policy'), /default-src 'self'/, url);
      assert.match(r.headers.get('content-security-policy'), /script-src 'self'(;|$)/, url);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff', url);
      assert.equal(r.headers.get('x-frame-options'), 'DENY', url);
      assert.ok(r.headers.get('x-request-id'), url);
      assert.equal(r.headers.get('x-powered-by'), null, url);
      await r.arrayBuffer();
    }
    const api = await fetch(t.base + '/api/meta');
    assert.equal(api.headers.get('cache-control'), 'no-store');
  } finally { await t.stop(); }
});

test('rate limits: registration, login and global per-IP', async () => {
  const t = await start({ rateLimit: true });
  try {
    const c = new Client(t.base);
    const codes = [];
    for (let i = 0; i < 7; i++) codes.push((await c.post('/api/auth/register', { name: 'Rate Test', email: `rl${i}@example.com`, password: 'a long passphrase 42' })).status);
    assert.deepEqual(codes.slice(0, 5), [201, 201, 201, 201, 201]);
    assert.equal(codes[5], 429);
    const r = await new Client(t.base).post('/api/auth/register', { name: 'Rate Test', email: 'rl9@example.com', password: 'a long passphrase 42' });
    assert.equal(r.status, 429);
    assert.ok(Number(r.headers.get('retry-after')) >= 1);
    const logins = [];
    const l = new Client(t.base);
    for (let i = 0; i < 12; i++) logins.push((await l.post('/api/auth/login', { email: `nobody${i}@example.com`, password: 'wrong wrong wrong' })).status);
    assert.ok(logins.includes(429));
  } finally { await t.stop(); }
});

test('request body limits, content-type and JSON errors', async () => {
  const t = await start();
  try {
    const big = await fetch(t.base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(100000) }) });
    assert.equal(big.status, 413);
    const form = await fetch(t.base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'email=a' });
    assert.equal(form.status, 415);
    const broken = await fetch(t.base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' });
    assert.equal(broken.status, 400);
    const arr = await fetch(t.base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '[]' });
    assert.equal(arr.status, 400);
    const wrongType = await new Client(t.base).post('/api/auth/login', { email: { $ne: 1 }, password: 'abc' });
    assert.equal(wrongType.status, 400);
    assert.equal((await fetch(t.base + '/api/meta', { method: 'DELETE' })).status, 405);
    assert.equal((await fetch(t.base + '/api/unknown')).status, 404);
  } finally { await t.stop(); }
});

test('errors never leak stack traces or SQL', async () => {
  const t = await start();
  try {
    const u = await signup(t.base);
    for (const [m, url, body] of [['POST', '/api/projects', { title: 1 }], ['GET', '/api/projects/abc'], ['GET', '/api/projects/99999999999999'], ['POST', '/api/threads', { user_id: 'x', body: 'y' }]]) {
      const r = await u.c.call(m, url, body);
      assert.ok(r.status >= 400 && r.status < 500, `${m} ${url} -> ${r.status}`);
      assert.ok(!/at .*\.js|SELECT|sqlite|node:/i.test(r.text), r.text);
    }
  } finally { await t.stop(); }
});

test('static serving: no path traversal, SPA routes served, health endpoints', async () => {
  const t = await start();
  try {
    for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/server/app.js', '/data/freelanze.db', '/%00']) {
      const r = await fetch(t.base + p);
      assert.notEqual(r.status, 200, p);
      assert.ok(!(await r.text()).includes('"name": "freelanze"'), p);
    }
    for (const p of ['/', '/projects', '/freelancers', '/pricing']) assert.equal((await fetch(t.base + p)).status, 200, p);
    assert.equal((await fetch(t.base + '/projects/../../etc/passwd')).status, 404);
    assert.equal((await fetch(t.base + '/healthz')).status, 200);
    assert.equal((await fetch(t.base + '/readyz')).status, 200);
    const etag = (await fetch(t.base + '/')).headers.get('etag');
    assert.equal((await fetch(t.base + '/', { headers: { 'if-none-match': etag } })).status, 304);
  } finally { await t.stop(); }
});

test('passwords: scrypt hash verifies, wrong password and corrupt hashes fail', async () => {
  const h = await hashPassword('correct horse battery');
  assert.match(h, /^scrypt\$16384\$8\$1\$/);
  assert.equal(await verifyPassword('correct horse battery', h), true);
  assert.equal(await verifyPassword('wrong', h), false);
  assert.equal(await verifyPassword('x', '!'), false);
  assert.equal(await verifyPassword('x', 'garbage'), false);
  assert.notEqual(h, await hashPassword('correct horse battery')); // unique salt
});

test('rate limiter window slides and reports retry-after', () => {
  const rl = new RateLimiter();
  assert.ok(rl.take('k', 2, 1000, 0).ok);
  assert.ok(rl.take('k', 2, 1000, 100).ok);
  const r = rl.take('k', 2, 1000, 200);
  assert.equal(r.ok, false);
  assert.equal(r.retryAfter, 1);
  assert.ok(rl.take('k', 2, 1000, 1101).ok);
});

test('cookie parsing and client IP trust', () => {
  assert.deepEqual({ ...parseCookies('a=1; b=2; a=3') }, { a: '1', b: '2' });
  const req = (xff) => ({ socket: { remoteAddress: '10.0.0.1' }, headers: { 'x-forwarded-for': xff } });
  assert.equal(clientIp(req('1.1.1.1'), 0), '10.0.0.1'); // XFF ignored unless a proxy is configured
  assert.equal(clientIp(req('6.6.6.6, 1.1.1.1'), 1), '1.1.1.1'); // client-supplied prefix is ignored
});

test('production config refuses insecure settings', () => {
  assert.throws(() => load({ NODE_ENV: 'production', COOKIE_SECURE: 'false' }), /COOKIE_SECURE/);
  assert.throws(() => load({ PLATFORM_FEE_BPS: '99999' }), /PLATFORM_FEE_BPS/);
  assert.throws(() => load({ PAYMENT_PROVIDER: 'magic' }), /Unknown PAYMENT_PROVIDER/);
  assert.equal(load({ NODE_ENV: 'production' }).cookieSecure, true);
});

test('production cookies use the __Host- prefix and Secure flag', async () => {
  const t = await start({ cookieSecure: true });
  try {
    const r = await new Client(t.base).post('/api/auth/register', { name: 'Prod User', email: 'prod@example.com', password: 'a long passphrase 42' });
    const c = r.headers.getSetCookie()[0];
    assert.match(c, /^__Host-fz_sid=/);
    assert.match(c, /Secure/);
    assert.match((await fetch(t.base + '/')).headers.get('strict-transport-security'), /max-age=/);
  } finally { await t.stop(); }
});
