'use strict';
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('../server/app');
const { seed } = require('../scripts/seed');

async function start(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fz-'));
  const app = createApp({ dbPath: ':memory:', uploadDir: path.join(dir, 'up'), quiet: true, paymentProvider: 'stub', rateLimit: false, ...over });
  if (over.seed !== false) seed(app.db);
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  return { app, base, dir, stop: async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

// Minimal cookie-jar client that sends the CSRF token on writes, like the real front end.
class Client {
  constructor(base) { this.base = base; this.cookie = ''; this.csrf = null; }
  async call(method, url, body, headers = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (this.csrf && method !== 'GET') h['x-csrf-token'] = this.csrf;
    let payload;
    if (body !== undefined) { h['content-type'] = 'application/json'; payload = typeof body === 'string' ? body : JSON.stringify(body); }
    const res = await fetch(this.base + url, { method, headers: h, body: payload });
    const set = res.headers.getSetCookie();
    for (const s of set) {
      const pair = s.split(';')[0];
      if (/Max-Age=0/i.test(s)) this.cookie = ''; else this.cookie = pair;
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    if (json && json.csrf) this.csrf = json.csrf;
    return { status: res.status, headers: res.headers, json, text };
  }
  get(u, h) { return this.call('GET', u, undefined, h); }
  post(u, b, h) { return this.call('POST', u, b === undefined ? {} : b, h); }
  put(u, b) { return this.call('PUT', u, b); }
  patch(u, b) { return this.call('PATCH', u, b); }
  del(u, b) { return this.call('DELETE', u, b); }
}

let n = 0;
async function signup(base, name = 'Test User') {
  const c = new Client(base);
  n += 1;
  const email = `user${n}.${Date.now()}@example.com`;
  const r = await c.post('/api/auth/register', { name, email, password: 'correct horse battery' });
  if (r.status !== 201) throw new Error('signup failed: ' + r.text);
  return { c, email, id: r.json.user.id, password: 'correct horse battery' };
}

const goodProject = (o = {}) => ({
  title: 'Build a booking website for my salon', description: 'We need a simple booking website with a calendar, payments and email reminders.',
  category: 'Web & Software', pay_type: 'fixed', min_cents: 50000, max_cents: 120000, deadline: 'Within 1 week', skills: ['React'], ...o,
});

module.exports = { start, Client, signup, goodProject };
