'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { start, Client, signup, goodProject } = require('./support');

let t;
before(async () => { t = await start({ paymentProvider: 'stub' }); });
after(async () => { await t.stop(); });

test('withdraw bid and close project', async () => {
  const { c: emp } = await signup(t.base, 'emp1');
  const { c: fl } = await signup(t.base, 'fl1');
  const pr = await emp.post('/api/projects', goodProject({ title: 'Project to close after bid withdrawal' }));
  assert.equal(pr.status, 201);
  const pid = pr.json.project.id;

  const bid = await fl.post(`/api/projects/${pid}/bids`, {
    amount_cents: 40000, days: 5, proposal: 'I can deliver this cleanly and quickly with full tests.',
  });
  assert.equal(bid.status, 201);

  const w = await fl.post(`/api/bids/${bid.json.bid.id}/withdraw`, {});
  assert.equal(w.status, 200);
  const w2 = await fl.post(`/api/bids/${bid.json.bid.id}/withdraw`, {});
  assert.equal(w2.status, 409);

  const cl = await emp.post(`/api/projects/${pid}/close`, {});
  assert.equal(cl.status, 200);
  const get = await emp.get(`/api/projects/${pid}`);
  assert.equal(get.status, 404);
});

test('completed contract review updates freelancer profile and wallet ledger', async () => {
  const { c: emp } = await signup(t.base, 'emp2');
  const { c: fl, id: flId } = await signup(t.base, 'fl2');
  await fl.patch('/api/me', { is_freelancer: true, headline: 'Full-stack engineer', skills: ['Node.js', 'SQLite'] });

  const dep = await emp.post('/api/wallet/deposit', { amount_cents: 50000 });
  assert.equal(dep.status, 200);

  const pr = await emp.post('/api/projects', goodProject({ title: 'Build a reviewed milestone project' }));
  assert.equal(pr.status, 201);
  const pid = pr.json.project.id;
  const bid = await fl.post(`/api/projects/${pid}/bids`, {
    amount_cents: 15000, days: 4, proposal: 'Experienced Node.js developer ready to start immediately.',
  });
  assert.equal(bid.status, 201);
  const acc = await emp.post(`/api/bids/${bid.json.bid.id}/accept`, {
    milestones: [{ name: 'Full delivery', amount_cents: 15000 }],
  });
  assert.equal(acc.status, 201);
  const cid = acc.json.contract.id;

  const dash = await emp.get('/api/me/dashboard');
  assert.equal(dash.status, 200, JSON.stringify(dash.json));
  const mid = dash.json.contracts[0].milestones[0].id;
  assert.equal((await emp.post(`/api/milestones/${mid}/fund`, {})).status, 200);
  assert.equal((await fl.post(`/api/milestones/${mid}/submit`, {})).status, 200);
  assert.equal((await emp.post(`/api/milestones/${mid}/release`, {})).status, 200);

  const rev = await emp.post(`/api/contracts/${cid}/review`, { rating: 5, comment: 'Fantastic work and smooth communication.' });
  assert.equal(rev.status, 201);
  const dup = await emp.post(`/api/contracts/${cid}/review`, { rating: 4, comment: 'Duplicate' });
  assert.equal(dup.status, 409);

  const prof = await new Client(t.base).get(`/api/freelancers/${flId}`);
  assert.equal(prof.status, 200);
  assert.equal(prof.json.freelancer.rating, 5);
  assert.equal(prof.json.freelancer.review_count, 1);
  assert.equal(prof.json.reviews.length, 1);

  const txns = await fl.get('/api/wallet/transactions');
  assert.equal(txns.status, 200);
  assert.ok(txns.json.items.some((x) => x.kind === 'release_credit'));
});

test('contest detail endpoint returns contest and my_entries', async () => {
  const c = new Client(t.base);
  const list = await c.get('/api/contests');
  assert.equal(list.status, 200);
  if (list.json.items.length) {
    const d = await c.get(`/api/contests/${list.json.items[0].id}`);
    assert.equal(d.status, 200);
    assert.ok(Array.isArray(d.json.my_entries));
  }
});

test('milestone deliverable note/url, dispute, and voluntary refund', async () => {
  const { c: emp } = await signup(t.base, 'emp3');
  const { c: fl } = await signup(t.base, 'fl3');
  await emp.post('/api/wallet/deposit', { amount_cents: 40000 });
  const pr = await emp.post('/api/projects', goodProject({ title: 'Milestone dispute and refund test' }));
  const bid = await fl.post(`/api/projects/${pr.json.project.id}/bids`, {
    amount_cents: 20000, days: 5, proposal: 'Ready to build and deliver with milestone tracking.',
  });
  await emp.post(`/api/bids/${bid.json.bid.id}/accept`, {
    milestones: [{ name: 'Phase 1', amount_cents: 20000 }],
  });
  const dash = await emp.get('/api/me/dashboard');
  const mid = dash.json.contracts[0].milestones[0].id;
  assert.equal((await emp.post(`/api/milestones/${mid}/fund`, {})).status, 200);
  const sub = await fl.post(`/api/milestones/${mid}/submit`, { note: 'Deployed staging build', url: 'https://example.com/demo' });
  assert.equal(sub.status, 200);
  assert.equal(sub.json.milestone.submission_url, 'https://example.com/demo');

  const disp = await emp.post(`/api/milestones/${mid}/dispute`, { reason: 'Staging build is missing requested auth page.' });
  assert.equal(disp.status, 200);

  const ref = await fl.post(`/api/milestones/${mid}/refund`, {});
  assert.equal(ref.status, 200);
  const empDash = await emp.get('/api/me/dashboard');
  assert.equal(empDash.json.balance_cents, 40000);
});

test('create contest, submit entry, and award winner', async () => {
  const { c: emp } = await signup(t.base, 'emp4');
  const { c: fl } = await signup(t.base, 'fl4');
  await emp.post('/api/wallet/deposit', { amount_cents: 30000 });

  const ct = await emp.post('/api/contests', {
    title: 'Design a clean wordmark logo', category: 'Design',
    description: 'Looking for a minimal geometric wordmark for our SaaS.', prize_cents: 10000, days: 5,
  });
  assert.equal(ct.status, 201);
  const cid = ct.json.contest.id;

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]).toString('base64');
  const en = await fl.post(`/api/contests/${cid}/entries`, {
    title: 'Minimal FL Mark', notes: 'Vector SVG + PNG export', file: { name: 'logo.png', data: png },
  });
  assert.equal(en.status, 201);

  const detail = await emp.get(`/api/contests/${cid}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.contest.is_owner, true);
  assert.equal(detail.json.entries_list.length, 1);

  const aw = await emp.post(`/api/contests/${cid}/award`, { entry_id: en.json.entry.id });
  assert.equal(aw.status, 200);
  const flDash = await fl.get('/api/me/dashboard');
  assert.equal(flDash.json.balance_cents, 9500);
});

test('email verification, password reset, and admin dispute resolution', async () => {
  const outbox = [];
  const t2 = await start({ paymentProvider: 'stub', emailOutbox: outbox, adminEmails: ['founder@example.com'] });
  try {
    const admin = new Client(t2.base);
    const admReg = await admin.post('/api/auth/register', {
      name: 'Founder', email: 'founder@example.com', password: 'correct horse battery',
    });
    assert.equal(admReg.status, 201);
    assert.equal(admReg.json.user.is_admin, true);
    assert.equal(admReg.json.user.email_verified, false);

    // Verify email from outbox link
    const vMail = outbox.find((m) => m.to === 'founder@example.com' && m.url && m.url.includes('/verify?token='));
    assert.ok(vMail);
    const vTok = new URL(vMail.url).searchParams.get('token');
    assert.equal((await admin.post('/api/auth/verify-email', { token: vTok })).status, 200);
    assert.equal((await admin.get('/api/me')).json.user.email_verified, true);

    // Password reset flow
    const { c: emp, email: empEmail } = await signup(t2.base, 'emp5');
    assert.equal((await emp.post('/api/auth/forgot-password', { email: empEmail })).status, 200);
    const rMail = outbox.find((m) => m.to === empEmail && m.url && m.url.includes('/reset-password?token='));
    assert.ok(rMail);
    const rTok = new URL(rMail.url).searchParams.get('token');
    assert.equal((await emp.post('/api/auth/reset-password', { token: rTok, new_password: 'new stronger password 9' })).status, 200);
    assert.equal((await emp.post('/api/auth/login', { email: empEmail, password: 'new stronger password 9' })).status, 200);

    // Admin dispute resolution (force refund)
    const { c: fl } = await signup(t2.base, 'fl5');
    await emp.post('/api/wallet/deposit', { amount_cents: 50000 });
    const pr = await emp.post('/api/projects', goodProject({ title: 'Admin dispute resolution project' }));
    const bid = await fl.post(`/api/projects/${pr.json.project.id}/bids`, {
      amount_cents: 25000, days: 5, proposal: 'Ready to deliver with full milestone protection.',
    });
    await emp.post(`/api/bids/${bid.json.bid.id}/accept`, {
      milestones: [{ name: 'Deliverable 1', amount_cents: 25000 }],
    });
    const mid = (await emp.get('/api/me/dashboard')).json.contracts[0].milestones[0].id;
    await emp.post(`/api/milestones/${mid}/fund`, {});
    await emp.post(`/api/milestones/${mid}/dispute`, { reason: 'Freelancer stopped responding to messages.' });

    // Non-admin blocked
    assert.equal((await emp.get('/api/admin/disputes')).status, 403);

    // Admin lists and force-refunds
    const list = await admin.get('/api/admin/disputes');
    assert.equal(list.status, 200);
    assert.equal(list.json.items.length, 1);
    const res = await admin.post(`/api/admin/disputes/${list.json.items[0].id}/resolve`, { decision: 'refund' });
    assert.equal(res.status, 200);
    assert.equal((await emp.get('/api/me/dashboard')).json.balance_cents, 50000);
    assert.ok(outbox.some((m) => m.subject && m.subject.includes('New bid')));
    assert.ok(outbox.some((m) => m.subject && m.subject.includes('Dispute opened')));
  } finally {
    await t2.stop();
  }
});

test('referral 0% fee, custom bid milestones, skill-match alerts, FTS5, packages, portfolio, and invoice', async () => {
  const { c: fl, id: flId } = await signup(t.base, 'fl6');
  await fl.patch('/api/me', { is_freelancer: true, headline: 'Senior React Dev', skills: ['React', 'TypeScript'] });
  const flMe = (await fl.get('/api/me')).json.user;
  assert.ok(flMe.referral_code);

  // Portfolio
  const pt = await fl.post('/api/portfolio', { title: 'SaaS Analytics UI', summary: 'Built with React', url: 'https://example.com/work' });
  assert.equal(pt.status, 201);

  // Service Package
  const pk = await fl.post('/api/packages', {
    title: 'React UI Audit in 3 Days', category: 'Web & Software',
    description: 'Full UI performance and accessibility audit with PR fixes.', price_cents: 25000, delivery_days: 3,
  });
  assert.equal(pk.status, 201);

  // Client registers using freelancer's referral code (gets 0% fee on first contract)
  const emp = new Client(t.base);
  const reg = await emp.post('/api/auth/register', {
    name: 'Referred Client', email: `ref.${Date.now()}@example.com`, password: 'correct horse battery', ref: flMe.referral_code,
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.json.user.has_referral_discount, true);
  await emp.post('/api/wallet/deposit', { amount_cents: 80000 });

  // Quick-Hire package (0% fee applied!)
  const hire = await emp.post(`/api/packages/${pk.json.package.id}/hire`, {});
  assert.equal(hire.status, 201);
  const mid1 = hire.json.milestone_id;
  const rel1 = await emp.post(`/api/milestones/${mid1}/release`, {});
  assert.equal(rel1.status, 200);
  assert.equal(rel1.json.fee_cents, 0);

  // Invoice check
  const inv = await emp.get(`/api/milestones/${mid1}/invoice`);
  assert.equal(inv.status, 200);
  assert.equal(inv.json.invoice.gross_cents, 25000);
  assert.equal(inv.json.invoice.fee_cents, 0);

  // Post project triggers skill-match alert + FTS5 search + custom bid milestones
  const pr = await emp.post('/api/projects', goodProject({ title: 'TypeScript Dashboard Build', skills: ['React'] }));
  assert.equal(pr.status, 201);
  const fts = await new Client(t.base).get('/api/projects?q=TypeScript');
  assert.ok(fts.json.items.some((x) => x.id === pr.json.project.id));

  const bid = await fl.post(`/api/projects/${pr.json.project.id}/bids`, {
    amount_cents: 30000, days: 6, proposal: 'Custom 2-phase delivery plan with full test coverage.',
    milestones: [{ name: 'Design', amount_cents: 10000 }, { name: 'Build', amount_cents: 20000 }],
  });
  assert.equal(bid.status, 201);
  const acc = await emp.post(`/api/bids/${bid.json.bid.id}/accept`, {});
  assert.equal(acc.status, 201);
  assert.equal(acc.json.contract.milestones, 2);

  // Freelancer profile includes portfolio & packages
  const prof = await new Client(t.base).get(`/api/freelancers/${flId}`);
  assert.equal(prof.json.portfolio.length, 1);
  assert.equal(prof.json.packages.length, 1);
});
