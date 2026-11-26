'use strict';
// Helper layer for test/api.test.js. RECONSTRUCTED from how that file uses it: the original helpers.js was
// overwritten by mistake while adding test/support.js, and no copy was available to restore.
// Contract inferred from api.test.js: start() is unseeded; results are {status, headers, body};
// clients have register()/login() and accept {headers, rawBody, contentType} options.
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('../server/app');

const PASSWORD = 'correct-horse-battery';

async function start(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-api-'));
  const uploadDir = path.join(dir, 'uploads');
  const app = createApp({ dbPath: ':memory:', uploadDir, quiet: true, paymentProvider: 'stub', rateLimit: false, ...over });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  return {
    app, db: app.db, uploadDir, base: `http://127.0.0.1:${app.server.address().port}`,
    close: async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

class Client {
  constructor(base) { this.base = base; this.cookie = ''; this.csrf = null; this.id = null; }
  async req(method, url, body, opts = {}) {
    const headers = {};
    if (this.cookie) headers.cookie = this.cookie;
    if (this.csrf && method !== 'GET' && method !== 'HEAD') headers['x-csrf-token'] = this.csrf;
    let payload;
    if (opts.rawBody !== undefined) {
      payload = opts.rawBody;
      headers['content-type'] = opts.contentType || 'application/json';
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      headers['content-type'] = 'application/json';
    }
    for (const [k, v] of Object.entries(opts.headers || {})) headers[k.toLowerCase()] = v;
    const res = await fetch(this.base + url, { method, headers, body: payload });
    for (const s of res.headers.getSetCookie()) this.cookie = /Max-Age=0/i.test(s) ? '' : s.split(';')[0];
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    if (json && typeof json.csrf === 'string') this.csrf = json.csrf;
    if (json && json.user && json.user.id) this.id = json.user.id;
    return { status: res.status, headers: res.headers, body: json, text };
  }
  get(u, o) { return this.req('GET', u, undefined, o); }
  post(u, b, o) { return this.req('POST', u, b === undefined ? {} : b, o); }
  put(u, b, o) { return this.req('PUT', u, b, o); }
  patch(u, b, o) { return this.req('PATCH', u, b, o); }
  del(u, b, o) { return this.req('DELETE', u, b, o); }
  register(name, email, password = PASSWORD) { return this.post('/api/auth/register', { name, email, password }); }
  login(email, password = PASSWORD) { return this.post('/api/auth/login', { email, password }); }
}

async function newUser(ctx, name, email) {
  const c = new Client(ctx.base);
  const r = await c.register(name, email);
  if (r.status !== 201) throw new Error(`newUser failed (${r.status}): ${r.text}`);
  return c;
}

const PROJECT = {
  title: 'Build a booking website for my salon',
  description: 'We need a simple booking website with a calendar, payments and email reminders.',
  category: 'Web & Software', pay_type: 'fixed', min_cents: 50000, max_cents: 120000, deadline: 'Within 1 week', skills: ['React'],
};

module.exports = { start, Client, newUser, PROJECT, PASSWORD };
