'use strict';
const { HttpError } = require('../errors');
const crypto = require('node:crypto');
const { V, bad } = require('../validate');
const { tx } = require('../db');
const L = require('../lib');

const { prep, now, route } = L;
const MAX_TXN = 1000000; // $10,000 per deposit or withdrawal in test mode
const MIN_JOB_CENTS = 5000; // contracts below $50 do not add to the public jobs-done count (stops self-dealing to farm it)

// Runs fn (which must be safe to run inside the surrounding transaction) at most once per Idempotency-Key.
function once(c, fn) {
  const key = c.req.headers['idempotency-key'];
  if (key === undefined) return fn();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(key)) throw new HttpError(400, 'bad_idempotency_key', 'Idempotency-Key must be 8-64 letters, numbers, - or _');
  // The body is part of the fingerprint: replaying a key with a different amount must fail, not silently return the old result.
  const fp = `${c.req.method} ${c.path} ${crypto.createHash('sha256').update(JSON.stringify(c.body || {})).digest('hex')}`;
  const row = prep(c.db, 'SELECT fingerprint,status,response FROM idempotency WHERE user_id=? AND key=?').get(c.user.id, key);
  if (row) {
    if (row.fingerprint !== fp) throw new HttpError(409, 'idempotency_conflict', 'This Idempotency-Key was used for a different request');
    return { __status: row.status, data: JSON.parse(row.response) };
  }
  const out = fn();
  prep(c.db, 'INSERT INTO idempotency(user_id,key,fingerprint,status,response,created_at) VALUES(?,?,?,?,?,?)')
    .run(c.user.id, key, fp, 200, JSON.stringify(out), now());
  return out;
}

function requirePayments(c) {
  if (c.cfg.paymentProvider !== 'stub') {
    throw new HttpError(501, 'payments_unavailable', 'Payments are not enabled on this server yet');
  }
}

function loadMilestone(db, id) {
  return prep(db, `SELECT m.*, c.employer_id, c.freelancer_id, c.status AS contract_status, c.title AS contract_title, c.fee_bps AS contract_fee_bps
                   FROM milestones m JOIN contracts c ON c.id=m.contract_id WHERE m.id=?`).get(id);
}

function mine404(m, ok) {
  if (!m || !ok) throw new HttpError(404, 'not_found', 'Milestone not found');
}

module.exports = [
  route('POST', '/api/wallet/deposit', (c) => {
    requirePayments(c);
    const amount = V.int(V.obj(c.body), 'amount_cents', { min: 100, max: MAX_TXN });
    return tx(c.db, () => once(c, () => {
      L.postLedger(c.db, [
        { account: 'external:psp', amount: -amount, kind: 'deposit_source' },
        { account: L.walletAccount(c.user.id), amount, kind: 'deposit' },
      ]);
      L.audit(c.db, c.user.id, 'deposit', String(amount), c.ip);
      return { balance_cents: L.balance(c.db, L.walletAccount(c.user.id)) };
    }));
  }, { limit: { name: 'money', max: 20, windowMs: 60e3, by: 'user' } }),

  route('POST', '/api/wallet/withdraw', (c) => {
    requirePayments(c);
    const amount = V.int(V.obj(c.body), 'amount_cents', { min: 1, max: MAX_TXN });
    return tx(c.db, () => once(c, () => {
      const w = L.walletAccount(c.user.id);
      const have = L.balance(c.db, w);
      if (have < amount) throw new HttpError(402, 'insufficient_funds', 'That is more than your wallet balance');
      // Fees can leave a balance under the $1 minimum; allow withdrawing it in full so it never gets stuck.
      if (amount < 100 && amount !== have) bad('amount_cents', 'The minimum withdrawal is $1, unless you withdraw your whole balance');
      L.postLedger(c.db, [
        { account: w, amount: -amount, kind: 'withdrawal' },
        { account: 'external:psp', amount, kind: 'withdrawal_sink' },
      ]);
      L.audit(c.db, c.user.id, 'withdraw', String(amount), c.ip);
      return { balance_cents: L.balance(c.db, w) };
    }));
  }, { limit: { name: 'money', max: 20, windowMs: 60e3, by: 'user' } }),

  route('POST', '/api/milestones/:id/fund', (c) => tx(c.db, () => once(c, () => {
    const m = loadMilestone(c.db, +c.params.id);
    mine404(m, m && m.employer_id === c.user.id);
    if (m.status !== 'pending') throw new HttpError(409, 'bad_state', 'This milestone is already funded');
    const w = L.walletAccount(c.user.id);
    if (L.balance(c.db, w) < m.amount_cents) throw new HttpError(402, 'insufficient_funds', 'Your wallet balance is too low. Deposit funds first.');
    L.postLedger(c.db, [
      { account: w, amount: -m.amount_cents, kind: 'fund' },
      { account: L.escrowAccount(m.id), amount: m.amount_cents, kind: 'escrow_in' },
    ], `milestone:${m.id}`);
    prep(c.db, "UPDATE milestones SET status='funded' WHERE id=?").run(m.id);
    L.notify(c.db, m.freelancer_id, `"${m.name.slice(0, 50)}" was funded. You can start work.`, c.cfg, 'Milestone funded on Freelanze');
    return { milestone: { id: m.id, status: 'funded' }, balance_cents: L.balance(c.db, w) };
  })), { limit: { name: 'money', max: 20, windowMs: 60e3, by: 'user' } }),

  route('POST', '/api/milestones/:id/submit', (c) => tx(c.db, () => once(c, () => {
    const m = loadMilestone(c.db, +c.params.id);
    mine404(m, m && m.freelancer_id === c.user.id);
    if (m.status !== 'funded') throw new HttpError(409, 'bad_state', 'Only funded milestones can be submitted');
    const b = c.body && typeof c.body === 'object' ? c.body : {};
    const note = b.note !== undefined ? V.str(b, 'note', { min: 0, max: 1000, optional: true, multiline: true }) || '' : '';
    const url = b.url !== undefined ? V.str(b, 'url', { min: 0, max: 300, optional: true }) || '' : '';
    if (url && !/^https?:\/\/\S+$/i.test(url)) bad('url', 'Deliverable link must start with http:// or https://');
    prep(c.db, "UPDATE milestones SET status='review', submission_note=?, submission_url=? WHERE id=?").run(note, url, m.id);
    L.notify(c.db, m.employer_id, `"${m.name.slice(0, 50)}" was submitted for your review`, c.cfg, 'Milestone submitted for review');
    return { milestone: { id: m.id, status: 'review', submission_note: note, submission_url: url } };
  })), { limit: { name: 'money', max: 20, windowMs: 60e3, by: 'user' } }),

  route('POST', '/api/milestones/:id/dispute', (c) => tx(c.db, () => {
    const m = loadMilestone(c.db, +c.params.id);
    mine404(m, m && (m.employer_id === c.user.id || m.freelancer_id === c.user.id));
    if (m.status !== 'funded' && m.status !== 'review') throw new HttpError(409, 'bad_state', 'Only funded or in-review milestones can be disputed');
    const reason = V.str(V.obj(c.body), 'reason', { min: 10, max: 1000, multiline: true });
    if (prep(c.db, "SELECT 1 FROM disputes WHERE milestone_id=? AND status='open'").get(m.id)) {
      throw new HttpError(409, 'already_disputed', 'A dispute is already open on this milestone');
    }
    prep(c.db, `INSERT INTO disputes(milestone_id,opened_by,reason,status,created_at) VALUES(?,?,?,'open',?)
                ON CONFLICT(milestone_id) DO UPDATE SET opened_by=excluded.opened_by, reason=excluded.reason, status='open', created_at=excluded.created_at, resolved_at=NULL`)
      .run(m.id, c.user.id, reason, now());
    const other = m.employer_id === c.user.id ? m.freelancer_id : m.employer_id;
    L.notify(c.db, other, `A dispute was opened on milestone "${m.name.slice(0, 50)}"`, c.cfg, 'Dispute opened on Freelanze');
    L.audit(c.db, c.user.id, 'dispute_opened', `milestone ${m.id}`, c.ip);
    return { ok: true };
  }), { limit: { name: 'money', max: 20, windowMs: 60e3, by: 'user' } }),

  route('POST', '/api/milestones/:id/refund', (c) => tx(c.db, () => once(c, () => {
    const m = loadMilestone(c.db, +c.params.id);
    mine404(m, m && m.freelancer_id === c.user.id);
    if (m.status !== 'funded' && m.status !== 'review') throw new HttpError(409, 'bad_state', 'Only funded or in-review milestones can be refunded');
    L.postLedger(c.db, [
      { account: L.escrowAccount(m.id), amount: -m.amount_cents, kind: 'escrow_out' },
      { account: L.walletAccount(m.employer_id), amount: m.amount_cents, kind: 'escrow_refund' },
    ], `milestone:${m.id}`);
    prep(c.db, "UPDATE milestones SET status='pending', submission_note='', submission_url='' WHERE id=?").run(m.id);
    prep(c.db, "UPDATE disputes SET status='refunded', resolved_at=? WHERE milestone_id=? AND status='open'").run(now(), m.id);
    L.notify(c.db, m.employer_id, `Escrow refunded for "${m.name.slice(0, 50)}"`);
    L.audit(c.db, c.user.id, 'refund', `milestone ${m.id}`, c.ip);
    return { milestone: { id: m.id, status: 'pending' } };
  })), { limit: { name: 'money', max: 20, windowMs: 60e3, by: 'user' } }),

  route('POST', '/api/milestones/:id/release', (c) => tx(c.db, () => once(c, () => {
    const m = loadMilestone(c.db, +c.params.id);
    mine404(m, m && m.employer_id === c.user.id);
    if (m.status !== 'funded' && m.status !== 'review') throw new HttpError(409, 'bad_state', 'Fund this milestone before releasing it');
    const feeBps = m.contract_fee_bps !== null && m.contract_fee_bps !== undefined ? m.contract_fee_bps : c.cfg.feeBps;
    const fee = Math.floor((m.amount_cents * feeBps) / 10000);
    L.postLedger(c.db, [
      { account: L.escrowAccount(m.id), amount: -m.amount_cents, kind: 'escrow_out' },
      { account: L.walletAccount(m.freelancer_id), amount: m.amount_cents - fee, kind: 'release_credit' },
      { account: 'platform:fees', amount: fee, kind: 'release_fee' },
    ], `milestone:${m.id}`);
    prep(c.db, "UPDATE milestones SET status='released' WHERE id=?").run(m.id);
    prep(c.db, "UPDATE disputes SET status='resolved', resolved_at=? WHERE milestone_id=? AND status='open'").run(now(), m.id);
    const open = prep(c.db, "SELECT COUNT(*) n FROM milestones WHERE contract_id=? AND status<>'released'").get(m.contract_id).n;
    if (open === 0) {
      prep(c.db, "UPDATE contracts SET status='completed' WHERE id=?").run(m.contract_id);
      const total = prep(c.db, 'SELECT SUM(amount_cents) n FROM milestones WHERE contract_id=?').get(m.contract_id).n;
      if (total >= MIN_JOB_CENTS) prep(c.db, 'UPDATE users SET jobs_done=jobs_done+1 WHERE id=?').run(m.freelancer_id);
    }
    L.notify(c.db, m.freelancer_id, `Payment released for "${m.name.slice(0, 50)}"`, c.cfg, 'Milestone payment released');
    L.audit(c.db, c.user.id, 'release', `milestone ${m.id}`, c.ip);
    return { milestone: { id: m.id, status: 'released' }, fee_cents: fee };
  })), { limit: { name: 'money', max: 20, windowMs: 60e3, by: 'user' } }),

  // Cancel a contract nobody has paid into. No ledger rows exist for pending milestones, so nothing money-related changes.
  route('POST', '/api/contracts/:id/cancel', (c) => tx(c.db, () => {
    const k = prep(c.db, 'SELECT * FROM contracts WHERE id=?').get(+c.params.id);
    if (!k || (k.employer_id !== c.user.id && k.freelancer_id !== c.user.id)) throw new HttpError(404, 'not_found', 'Contract not found');
    if (k.status !== 'active') throw new HttpError(409, 'bad_state', 'Only active contracts can be cancelled');
    if (prep(c.db, "SELECT 1 FROM milestones WHERE contract_id=? AND status<>'pending'").get(k.id)) {
      throw new HttpError(409, 'has_funded_milestones', 'This contract already has funded work and cannot be cancelled here');
    }
    prep(c.db, 'DELETE FROM milestones WHERE contract_id=?').run(k.id);
    prep(c.db, 'DELETE FROM contracts WHERE id=?').run(k.id);
    prep(c.db, "UPDATE bids SET status='rejected' WHERE id=?").run(k.bid_id);
    prep(c.db, "UPDATE projects SET status='open' WHERE id=? AND status='awarded'").run(k.project_id);
    const other = k.employer_id === c.user.id ? k.freelancer_id : k.employer_id;
    L.notify(c.db, other, `The contract "${k.title.slice(0, 50)}" was cancelled before any funds were added`);
    L.audit(c.db, c.user.id, 'contract_cancelled', `contract ${k.id}`, c.ip);
    return { ok: true };
  }), { limit: { name: 'money', max: 20, windowMs: 60e3, by: 'user' } }),

  route('GET', '/api/me/dashboard', (c) => {
    const uid = c.user.id;
    const all = (sql, ...a) => prep(c.db, sql).all(...a);
    const escrow = prep(c.db, `SELECT COALESCE(SUM(m.amount_cents),0) AS n FROM milestones m JOIN contracts c ON c.id=m.contract_id
                               WHERE c.employer_id=? AND m.status IN ('funded','review')`).get(uid).n;
    // Last 12 calendar months of released earnings (UTC), oldest first.
    const d = new Date();
    const months = [];
    for (let i = 11; i >= 0; i--) {
      const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
      months.push({ month: `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`, start: x.getTime(), cents: 0 });
    }
    for (const r of all("SELECT amount_cents,created_at FROM ledger WHERE account=? AND kind='release_credit' AND created_at>=?", L.walletAccount(uid), months[0].start)) {
      for (let i = months.length - 1; i >= 0; i--) {
        if (r.created_at >= months[i].start) { months[i].cents += r.amount_cents; break; }
      }
    }
    const contracts = all(`SELECT c.id,c.title,c.status,c.employer_id,c.freelancer_id,e.name AS employer_name,f.name AS freelancer_name,
                                  EXISTS(SELECT 1 FROM reviews rv WHERE rv.contract_id=c.id AND rv.reviewer_id=?) AS reviewed
                           FROM contracts c JOIN users e ON e.id=c.employer_id JOIN users f ON f.id=c.freelancer_id
                           WHERE c.employer_id=? OR c.freelancer_id=? ORDER BY c.id DESC LIMIT 50`, uid, uid, uid);
    const ms = {};
    if (contracts.length) {
      for (const m of all(`SELECT m.id,m.contract_id,m.name,m.amount_cents,m.status,m.submission_note,m.submission_url,
                                  d.status AS dispute_status, d.reason AS dispute_reason, d.opened_by AS dispute_opened_by
                           FROM milestones m LEFT JOIN disputes d ON d.milestone_id=m.id
                           WHERE m.contract_id IN (${L.ph(contracts.length)}) ORDER BY m.contract_id,m.position`, ...contracts.map((x) => x.id))) {
        (ms[m.contract_id] ||= []).push({
          id: m.id, name: m.name, amount_cents: m.amount_cents, status: m.status,
          submission_note: m.submission_note || '', submission_url: m.submission_url || '',
          dispute: m.dispute_status === 'open' ? { status: m.dispute_status, reason: m.dispute_reason, opened_by_me: m.dispute_opened_by === uid } : null,
        });
      }
    }
    return {
      balance_cents: L.balance(c.db, L.walletAccount(uid)),
      escrow_cents: escrow,
      earned_cents: months.reduce((a, m) => a + m.cents, 0),
      earnings: months.map(({ month, cents }) => ({ month, cents })),
      fee_bps: c.cfg.feeBps,
      contracts: contracts.map((x) => {
        const list = ms[x.id] || [];
        return {
          id: x.id, title: x.title, status: x.status, role: x.employer_id === uid ? 'employer' : 'freelancer',
          counterparty: x.employer_id === uid ? x.freelancer_name : x.employer_name,
          counterparty_id: x.employer_id === uid ? x.freelancer_id : x.employer_id,
          reviewed: !!x.reviewed,
          can_cancel: x.status === 'active' && list.every((m) => m.status === 'pending'),
          milestones: list,
        };
      }),
      bids: all(`SELECT b.id,b.amount_cents,b.days,b.status,p.id AS project_id,p.title,p.pay_type FROM bids b JOIN projects p ON p.id=b.project_id
                 WHERE b.bidder_id=? ORDER BY b.id DESC LIMIT 50`, uid),
      projects: all(`SELECT p.id,p.title,p.status,p.pay_type,p.min_cents,p.max_cents,
                     (SELECT COUNT(*) FROM bids b WHERE b.project_id=p.id AND b.status<>'withdrawn') AS bid_count
                     FROM projects p WHERE p.owner_id=? ORDER BY p.id DESC LIMIT 50`, uid),
    };
  }),

  route('POST', '/api/contracts/:id/review', (c) => {
    const b = V.obj(c.body);
    const rating = V.int(b, 'rating', { min: 1, max: 5 });
    const comment = V.str(b, 'comment', { min: 0, max: 1000, optional: true, multiline: true }) || '';
    return L.created(tx(c.db, () => {
      const k = prep(c.db, 'SELECT * FROM contracts WHERE id=?').get(+c.params.id);
      if (!k || (k.employer_id !== c.user.id && k.freelancer_id !== c.user.id)) throw new HttpError(404, 'not_found', 'Contract not found');
      if (k.status !== 'completed') throw new HttpError(409, 'bad_state', 'You can only review a completed contract');
      if (prep(c.db, 'SELECT 1 FROM reviews WHERE contract_id=? AND reviewer_id=?').get(k.id, c.user.id)) {
        throw new HttpError(409, 'already_reviewed', 'You have already reviewed this contract');
      }
      const revieweeId = k.employer_id === c.user.id ? k.freelancer_id : k.employer_id;
      const id = Number(prep(c.db, 'INSERT INTO reviews(contract_id,reviewer_id,reviewee_id,rating,comment,created_at) VALUES(?,?,?,?,?,?)')
        .run(k.id, c.user.id, revieweeId, rating, comment, now()).lastInsertRowid);
      const agg = prep(c.db, 'SELECT COUNT(*) AS cnt, AVG(rating) AS avg FROM reviews WHERE reviewee_id=?').get(revieweeId);
      prep(c.db, 'UPDATE users SET rating=?, review_count=? WHERE id=?').run(Math.round((agg.avg || 0) * 100) / 100, agg.cnt, revieweeId);
      L.notify(c.db, revieweeId, `You received a ${rating}-star review for "${k.title.slice(0, 50)}"`);
      return { review: { id, contract_id: k.id, rating, comment } };
    }));
  }),

  route('GET', '/api/wallet/transactions', (c) => {
    const rows = prep(c.db, 'SELECT id,kind,amount_cents,ref,created_at FROM ledger WHERE account=? ORDER BY id DESC LIMIT 40')
      .all(L.walletAccount(c.user.id));
    return { items: rows };
  }),
];
