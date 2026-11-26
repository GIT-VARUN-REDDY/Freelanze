'use strict';
const crypto = require('node:crypto');

const CATEGORIES = [
  'Web & Software', 'Mobile Apps', 'Design & Creative', 'Writing & Content',
  'Marketing & SEO', 'Data & AI', 'Video & Audio', 'Business & Admin',
];
const DEADLINES = ['Within 3 days', 'Within 1 week', 'Within 2 weeks', 'Within 1 month', 'Flexible'];
const CONTEST_CATEGORIES = ['Design', 'Writing', 'Naming'];

const stmtCache = new WeakMap();
function prep(db, sql) {
  let m = stmtCache.get(db);
  if (!m) {
    m = new Map();
    stmtCache.set(db, m);
  }
  if (m.size > 500) m.clear();
  let s = m.get(sql);
  if (!s) {
    s = db.prepare(sql);
    m.set(sql, s);
  }
  return s;
}

const now = () => Date.now();
const created = (data) => ({ __status: 201, data });
const escLike = (s) => s.replace(/[\\%_]/g, '\\$&');
const ph = (n) => Array(n).fill('?').join(',');

function route(method, path, handler, opts = {}) {
  const re = new RegExp('^' + path.replace(/:([a-z]+)/g, '(?<$1>\\d{1,12})') + '$');
  return { method, path, re, handler, auth: opts.auth !== false, limit: opts.limit, bodyLimit: opts.bodyLimit || 32 * 1024 };
}

const emailSvc = require('./email');

function notify(db, userId, body, cfg, subject) {
  const msg = String(body).slice(0, 200);
  prep(db, 'INSERT INTO notifications(user_id,body,created_at) VALUES(?,?,?)').run(userId, msg, now());
  if (cfg) {
    const u = prep(db, 'SELECT email FROM users WHERE id=? AND deleted_at IS NULL').get(userId);
    if (u && u.email) {
      emailSvc.sendEmail(cfg, {
        to: u.email,
        subject: subject || 'Freelanze notification',
        text: msg,
      });
    }
  }
}

function audit(db, userId, action, detail, ip) {
  prep(db, 'INSERT INTO audit_log(user_id,action,detail,ip,created_at) VALUES(?,?,?,?,?)').run(
    userId ?? null, action, String(detail || '').slice(0, 300), String(ip || '').slice(0, 64), now(),
  );
}

function skillsOf(db, userId) {
  return prep(db, 'SELECT skill FROM user_skills WHERE user_id=? ORDER BY skill').all(userId).map((r) => r.skill);
}

function userPublic(db, u) {
  return {
    id: u.id, name: u.name, headline: u.headline, country: u.country,
    hourly_rate_cents: u.hourly_rate_cents, rating: u.rating, review_count: u.review_count,
    jobs_done: u.jobs_done, skills: skillsOf(db, u.id),
  };
}

function userPrivate(db, u) {
  let code = u.referral_code;
  if (!code) {
    code = crypto.createHash('sha1').update(`ref:${u.id}:${u.created_at}`).digest('base64url').slice(0, 8);
    prep(db, 'UPDATE users SET referral_code=? WHERE id=? AND referral_code IS NULL').run(code, u.id);
  }
  const prior = u.referred_by ? prep(db, 'SELECT 1 FROM contracts WHERE employer_id=? LIMIT 1').get(u.id) : null;
  return {
    ...userPublic(db, u),
    email: u.email,
    is_freelancer: !!u.is_freelancer,
    email_verified: !!u.email_verified,
    is_admin: !!u.is_admin,
    referral_code: code,
    has_referral_discount: !!(u.referred_by && !prior),
    created_at: u.created_at,
  };
}

const walletAccount = (uid) => `wallet:${uid}`;
const escrowAccount = (mid) => `escrow:${mid}`;

function balance(db, account) {
  return prep(db, 'SELECT COALESCE(SUM(amount_cents),0) AS b FROM ledger WHERE account=?').get(account).b;
}

// Posts one balanced transaction. entries: [{account, amount, kind}] (amount in cents, signed).
function postLedger(db, entries, ref) {
  const live = entries.filter((e) => e.amount !== 0);
  if (live.reduce((a, e) => a + e.amount, 0) !== 0) throw new Error('unbalanced ledger transaction');
  const txId = crypto.randomUUID();
  const ins = prep(db, 'INSERT INTO ledger(tx_id,account,amount_cents,kind,ref,created_at) VALUES(?,?,?,?,?,?)');
  for (const e of live) ins.run(txId, e.account, e.amount, e.kind, ref || null, now());
  return txId;
}

module.exports = {
  CATEGORIES, DEADLINES, CONTEST_CATEGORIES, prep, now, created, escLike, ph, route, notify, audit,
  skillsOf, userPublic, userPrivate, walletAccount, escrowAccount, balance, postLedger,
};
