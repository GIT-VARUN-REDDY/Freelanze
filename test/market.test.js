'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, Client, signup, goodProject } = require('./support');

let t;
before(async () => { t = await start(); });
after(async () => { await t.stop(); });

test('public project list: pagination, filters, sorting and stable shape', async () => {
  const c = new Client(t.base);
  const all = await c.get('/api/projects?limit=50');
  assert.equal(all.status, 200);
  assert.equal(all.json.total, 14);
  const p1 = await c.get('/api/projects?limit=5&page=1');
  const p3 = await c.get('/api/projects?limit=5&page=3');
  assert.equal(p1.json.items.length, 5);
  assert.equal(p3.json.items.length, 4);
  const hourly = await c.get('/api/projects?type=hourly&limit=50');
  assert.ok(hourly.json.items.length > 0 && hourly.json.items.every((p) => p.pay_type === 'hourly'));
  const cat = await c.get('/api/projects?category=' + encodeURIComponent('Data & AI'));
  assert.ok(cat.json.items.every((p) => p.category === 'Data & AI'));
  const high = await c.get('/api/projects?sort=high&limit=3');
  assert.ok(high.json.items[0].max_cents >= high.json.items[1].max_cents);
  const kw = await c.get('/api/projects?q=react');
  assert.ok(kw.json.items.length >= 1);
  const item = all.json.items[0];
  assert.ok(!('owner_id' in item) && item.client.name);
});

test('search treats LIKE wildcards and SQL as plain text', async () => {
  const c = new Client(t.base);
  const pct = await c.get('/api/projects?q=' + encodeURIComponent('%'));
  assert.equal(pct.json.total, 0);
  const sqli = await c.get('/api/projects?q=' + encodeURIComponent("' OR 1=1 --"));
  assert.equal(sqli.status, 200);
  assert.equal(sqli.json.total, 0);
  assert.equal((await c.get('/api/projects?sort=id;DROP TABLE users')).status, 400);
  assert.equal((await c.get('/api/projects?page=-1')).status, 400);
  assert.equal((await c.get('/api/projects?limit=1000')).status, 400);
  assert.ok(t.app.db.prepare('SELECT COUNT(*) n FROM users').get().n > 0);
});

test('create project validates everything server-side', async () => {
  const u = await signup(t.base);
  const bad = [
    goodProject({ title: 'short' }), goodProject({ description: 'too short' }), goodProject({ category: 'Nope' }),
    goodProject({ pay_type: 'free' }), goodProject({ min_cents: 100000, max_cents: 5000 }), goodProject({ min_cents: 5 }),
    goodProject({ skills: Array(20).fill('x') }), goodProject({ deadline: 'whenever' }), goodProject({ title: 'x'.repeat(200) }),
  ];
  for (const b of bad) assert.equal((await u.c.post('/api/projects', b)).status, 400, JSON.stringify(b).slice(0, 80));
  assert.equal((await u.c.post('/api/projects', goodProject())).status, 201);
});

test('stored HTML is returned as inert text, never interpreted by the API', async () => {
  const u = await signup(t.base);
  const r = await u.c.post('/api/projects', goodProject({ title: '<img src=x onerror=alert(1)> landing page', description: '<script>alert(1)</script> We need a landing page built quickly.' }));
  assert.equal(r.status, 201);
  assert.equal(r.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});

test('bids: validation, one per project, no self-bids, monthly limit, owner-only listing', async () => {
  const owner = await signup(t.base);
  const bidder = await signup(t.base);
  const pid = (await owner.c.post('/api/projects', goodProject())).json.project.id;
  const good = { amount_cents: 90000, days: 10, proposal: 'I can deliver this in ten days with tests.' };
  assert.equal((await owner.c.post(`/api/projects/${pid}/bids`, good)).status, 403);
  assert.equal((await bidder.c.post(`/api/projects/${pid}/bids`, { ...good, amount_cents: 0 })).status, 400);
  assert.equal((await bidder.c.post(`/api/projects/${pid}/bids`, { ...good, proposal: 'short' })).status, 400);
  assert.equal((await bidder.c.post(`/api/projects/${pid}/bids`, { ...good, days: 9999 })).status, 400);
  assert.equal((await bidder.c.post(`/api/projects/${pid}/bids`, good)).status, 201);
  assert.equal((await bidder.c.post(`/api/projects/${pid}/bids`, good)).status, 409);
  assert.equal((await bidder.c.get(`/api/projects/${pid}/bids`)).status, 404); // not the owner
  const list = await owner.c.get(`/api/projects/${pid}/bids`);
  assert.equal(list.json.bids.length, 1);
  assert.ok(!('email' in list.json.bids[0].bidder));
  assert.equal((await bidder.c.post('/api/projects/999999/bids', good)).status, 404);
  // monthly cap (8 on the free plan)
  const heavy = await signup(t.base);
  let last;
  for (let i = 0; i < 9; i++) {
    const p = (await owner.c.post('/api/projects', goodProject({ title: `Project number ${i} for bidding` }))).json.project.id;
    last = await heavy.c.post(`/api/projects/${p}/bids`, good);
  }
  assert.equal(last.status, 403);
  assert.equal(last.json.error.code, 'bid_limit');
});

test('accepting a bid: owner-only, awards project, rejects other bids, milestones must sum to bid', async () => {
  const owner = await signup(t.base);
  const a = await signup(t.base);
  const b = await signup(t.base);
  const pid = (await owner.c.post('/api/projects', goodProject())).json.project.id;
  const bidA = (await a.c.post(`/api/projects/${pid}/bids`, { amount_cents: 80000, days: 5, proposal: 'Proposal from bidder A, ready to start.' })).json.bid.id;
  const bidB = (await b.c.post(`/api/projects/${pid}/bids`, { amount_cents: 70000, days: 5, proposal: 'Proposal from bidder B, ready to start.' })).json.bid.id;
  assert.equal((await a.c.post(`/api/bids/${bidA}/accept`, {})).status, 404); // not owner
  assert.equal((await owner.c.post(`/api/bids/${bidA}/accept`, { milestones: [{ name: 'All of it', amount_cents: 1000 }] })).status, 400);
  assert.equal((await owner.c.post(`/api/bids/${bidA}/accept`, { milestones: [{ name: 'Half', amount_cents: 30000 }, { name: 'Rest', amount_cents: 50000 }] })).status, 201);
  assert.equal((await owner.c.post(`/api/bids/${bidB}/accept`, {})).status, 409); // already awarded
  const st = t.app.db.prepare('SELECT status FROM bids WHERE id=?').get(bidB).status;
  assert.equal(st, 'rejected');
  assert.equal((await b.c.post(`/api/projects/${pid}/bids`, { amount_cents: 1000, days: 1, proposal: 'Trying again after award please.' })).status, 409);
});

test('saved projects toggle and filter per user', async () => {
  const u = await signup(t.base);
  assert.equal((await u.c.put('/api/projects/1/saved', { saved: true })).status, 200);
  const only = await u.c.get('/api/projects?saved=1');
  assert.equal(only.json.total, 1);
  assert.equal(only.json.items[0].saved, true);
  assert.equal((await new Client(t.base).get('/api/projects?saved=1')).status, 401);
  assert.equal((await u.c.put('/api/projects/1/saved', { saved: 'yes' })).status, 400);
  await u.c.put('/api/projects/1/saved', { saved: false });
  assert.equal((await u.c.get('/api/projects?saved=1')).json.total, 0);
});

test('freelancer search never leaks emails or password hashes', async () => {
  const c = new Client(t.base);
  const r = await c.get('/api/freelancers?limit=50');
  assert.equal(r.json.total, 12);
  assert.ok(!r.text.includes('@demo'));
  assert.ok(!r.text.includes('pw_hash'));
  const top = await c.get('/api/freelancers?minRating=4.9&maxRate=50');
  assert.ok(top.json.items.every((f) => f.rating >= 4.9 && f.hourly_rate_cents <= 5000));
  assert.equal((await c.get('/api/freelancers?minRating=abc')).status, 400);
});

test('messaging: only members can read or write a thread; unread counts work', async () => {
  const a = await signup(t.base, 'Alice');
  const b = await signup(t.base, 'Bob');
  const eve = await signup(t.base, 'Eve');
  const th = await a.c.post('/api/threads', { user_id: b.id, subject: 'Salon site', body: 'Hi Bob, are you free?' });
  assert.equal(th.status, 201);
  const tid = th.json.thread_id;
  assert.equal((await b.c.get('/api/me')).json.unread_messages, 1);
  assert.equal((await eve.c.get(`/api/threads/${tid}/messages`)).status, 404);
  assert.equal((await eve.c.post(`/api/threads/${tid}/messages`, { body: 'I can see this?' })).status, 404);
  const msgs = await b.c.get(`/api/threads/${tid}/messages`);
  assert.equal(msgs.json.messages.length, 1);
  assert.equal(msgs.json.messages[0].mine, false);
  assert.equal((await b.c.get('/api/me')).json.unread_messages, 0);
  assert.equal((await b.c.post(`/api/threads/${tid}/messages`, { body: 'Yes, tomorrow.' })).status, 201);
  assert.equal((await b.c.post(`/api/threads/${tid}/messages`, { body: '' })).status, 400);
  assert.equal((await b.c.post(`/api/threads/${tid}/messages`, { body: 'x'.repeat(2001) })).status, 400);
  const again = await a.c.post('/api/threads', { user_id: b.id, body: 'Second message' });
  assert.equal(again.json.thread_id, tid); // reuses the same conversation
  assert.equal((await a.c.post('/api/threads', { user_id: a.id, body: 'me' })).status, 400);
  assert.equal((await a.c.post('/api/threads', { user_id: 99999, body: 'ghost' })).status, 404);
});

test('contest entries: magic-byte check, size cap, 3 per contest, owner-only download', async () => {
  const u = await signup(t.base);
  const other = await signup(t.base);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  const entry = (data, name = 'logo.png') => u.c.post('/api/contests/1/entries', { title: 'My logo', file: { name, data: data.toString('base64') } });
  assert.equal((await entry(Buffer.from('<?php echo 1; ?> not an image at all'), 'evil.png')).status, 400);
  assert.equal((await entry(Buffer.from('<svg onload=alert(1)></svg>'), 'x.svg')).status, 400);
  assert.equal((await entry(Buffer.concat([png.subarray(0, 8), Buffer.alloc(2 * 1024 * 1024)]))).status, 400); // over the 1.5 MB cap: clear field error
  assert.equal((await entry(Buffer.concat([png.subarray(0, 8), Buffer.alloc(4 * 1024 * 1024)]))).status, 413); // absurd body: rejected before parsing
  const ok = await entry(png, '../../etc/passwd.png');
  assert.equal(ok.status, 201);
  assert.ok(!ok.json.entry.file_name.includes('/'));
  const id = ok.json.entry.id;
  const dl = await u.c.get(`/api/entries/${id}/file`);
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-type'), 'image/png');
  assert.match(dl.headers.get('content-disposition'), /^attachment/);
  assert.equal((await other.c.get(`/api/entries/${id}/file`)).status, 404);
  await entry(png); await entry(png);
  assert.equal((await entry(png)).status, 409);
  assert.equal((await u.c.post('/api/contests/999/entries', { title: 'xx', file: { name: 'a.png', data: png.toString('base64') } })).status, 404);
});

test('notifications list and mark-all-read', async () => {
  const u = await signup(t.base);
  assert.equal((await u.c.get('/api/me')).json.unread_notifications, 1);
  await u.c.post('/api/notifications/read');
  assert.equal((await u.c.get('/api/me')).json.unread_notifications, 0);
  assert.ok((await u.c.get('/api/notifications')).json.items.length >= 1);
});
