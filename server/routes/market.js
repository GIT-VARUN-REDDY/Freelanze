'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { HttpError } = require('../errors');
const { V, Q, bad } = require('../validate');
const { tx } = require('../db');
const L = require('../lib');

const { prep, now, created, route, ph, escLike } = L;

const PROJECT_SELECT = `
  SELECT p.id,p.title,p.description,p.category,p.pay_type,p.min_cents,p.max_cents,p.deadline,p.status,p.created_at,
         u.id AS owner_id,u.name AS owner_name,u.country AS owner_country,u.rating AS owner_rating,
         (SELECT COUNT(*) FROM bids b WHERE b.project_id=p.id AND b.status<>'withdrawn') AS bid_count,
         (SELECT CAST(AVG(b.amount_cents) AS INTEGER) FROM bids b WHERE b.project_id=p.id AND b.status<>'withdrawn') AS avg_cents,
         EXISTS(SELECT 1 FROM ledger l WHERE l.account='wallet:'||u.id AND l.kind='fund') AS verified,
         EXISTS(SELECT 1 FROM saved_projects s WHERE s.user_id=? AND s.project_id=p.id) AS saved
  FROM projects p JOIN users u ON u.id=p.owner_id`;

function shapeProjects(db, rows) {
  const skills = {};
  if (rows.length) {
    const ids = rows.map((r) => r.id);
    for (const s of prep(db, `SELECT project_id,skill FROM project_skills WHERE project_id IN (${ph(ids.length)}) ORDER BY skill`).all(...ids)) {
      (skills[s.project_id] ||= []).push(s.skill);
    }
  }
  return rows.map((r) => ({
    id: r.id, title: r.title, description: r.description, category: r.category, pay_type: r.pay_type,
    min_cents: r.min_cents, max_cents: r.max_cents, deadline: r.deadline, status: r.status, created_at: r.created_at,
    bid_count: r.bid_count, avg_bid_cents: r.avg_cents || 0, saved: !!r.saved, skills: skills[r.id] || [],
    client: { id: r.owner_id, name: r.owner_name, country: r.owner_country, rating: r.owner_rating, payment_verified: !!r.verified },
  }));
}

const META_TTL_MS = 10e3;
const metaCache = new WeakMap();

const PROJECT_SORT = {
  new: 'p.id DESC',
  high: 'p.max_cents DESC, p.id DESC',
  few: 'bid_count ASC, p.id DESC',
};
const FREELANCER_SORT = {
  rating: 'u.rating DESC, u.review_count DESC, u.id',
  jobs: 'u.jobs_done DESC, u.id',
  low: 'u.hourly_rate_cents IS NULL, u.hourly_rate_cents ASC, u.id',
};

// ---- contest upload handling -------------------------------------------------
const MAX_HOURLY_CENTS = 500000; // $5,000 per hour. Keeps hourly milestones (rate x 40 h) inside the milestone cap.
const MAX_FILE_BYTES = 1.5 * 1024 * 1024;
// Request cap is above the file cap so a modestly oversized file gets a clear field error; huge bodies still get 413.
const MAX_BODY_BYTES = 3 * 1024 * 1024;
function sniff(buf) {
  if (buf.length > 12 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (buf.length > 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}
const cleanFileName = (n) => String(n).split(/[\\/]/).pop().replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 80) || 'file';

module.exports = [
  route('GET', '/api/meta', (c) => {
    // Counts scan whole tables and every page load asks for them, so cache briefly (stale by at most 10 seconds).
    let m = metaCache.get(c.db);
    if (!m || Date.now() - m.at > META_TTL_MS) {
      const counts = Object.fromEntries(prep(c.db, "SELECT category,COUNT(*) n FROM projects WHERE status='open' GROUP BY category").all().map((r) => [r.category, r.n]));
      const one = (sql) => prep(c.db, sql).get().n;
      m = {
        at: Date.now(),
        categories: L.CATEGORIES.map((name) => ({ name, open: counts[name] || 0 })),
        countries: prep(c.db, "SELECT DISTINCT country FROM users WHERE is_freelancer=1 AND deleted_at IS NULL AND country<>'' ORDER BY country").all().map((r) => r.country),
        stats: {
          projects: one("SELECT COUNT(*) n FROM projects WHERE status='open'"),
          freelancers: one('SELECT COUNT(*) n FROM users WHERE is_freelancer=1 AND deleted_at IS NULL'),
          bids: one('SELECT COUNT(*) n FROM bids'),
          contests: one("SELECT COUNT(*) n FROM contests WHERE status='open' AND ends_at>" + now()),
        },
      };
      metaCache.set(c.db, m);
    }
    return {
      categories: m.categories, countries: m.countries, stats: m.stats,
      payments: { mode: c.cfg.paymentProvider || 'off' },
      fee_bps: c.cfg.feeBps,
      free_bids_per_month: c.cfg.freeBidsPerMonth,
    };
  }, { auth: false }),

  route('GET', '/api/projects', (c) => {
    const q = c.query;
    const page = Q.int(q, 'page', { def: 1, min: 1, max: 1000 });
    const limit = Q.int(q, 'limit', { def: 8, min: 1, max: 50 });
    const where = ["p.status='open'"];
    const args = [];
    const kw = Q.str(q, 'q');
    if (kw) {
      const ftsTokens = kw.match(/[A-Za-z0-9]{2,}/g);
      if (ftsTokens && ftsTokens.length && /^[A-Za-z0-9\s]+$/.test(kw)) {
        const matchQ = ftsTokens.map((t) => `"${t}"*`).join(' AND ');
        where.push("(p.id IN (SELECT rowid FROM projects_fts WHERE projects_fts MATCH ?) OR EXISTS(SELECT 1 FROM project_skills ps WHERE ps.project_id=p.id AND ps.skill LIKE ? ESCAPE '\\'))");
        args.push(matchQ, '%' + escLike(kw) + '%');
      } else {
        const like = '%' + escLike(kw) + '%';
        where.push("(p.title LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\' OR EXISTS(SELECT 1 FROM project_skills ps WHERE ps.project_id=p.id AND ps.skill LIKE ? ESCAPE '\\'))");
        args.push(like, like, like);
      }
    }
    const cat = Q.oneOf(q, 'category', L.CATEGORIES);
    if (cat) { where.push('p.category=?'); args.push(cat); }
    const type = Q.oneOf(q, 'type', ['fixed', 'hourly']);
    if (type) { where.push('p.pay_type=?'); args.push(type); }
    const minBudget = Q.int(q, 'minBudget', { def: 0, max: 1e6 });
    if (minBudget) { where.push("p.pay_type='fixed' AND p.max_cents>=?"); args.push(minBudget * 100); }
    if (q.saved === '1') {
      if (!c.user) throw new HttpError(401, 'unauthenticated', 'Sign in to see saved projects');
      where.push('EXISTS(SELECT 1 FROM saved_projects s2 WHERE s2.user_id=? AND s2.project_id=p.id)');
      args.push(c.user.id);
    }
    const sortKey = Q.oneOf(q, 'sort', Object.keys(PROJECT_SORT)) || 'new';
    const whereSql = where.join(' AND ');
    const total = prep(c.db, `SELECT COUNT(*) n FROM projects p WHERE ${whereSql}`).get(...args).n;
    const rows = prep(c.db, `${PROJECT_SELECT} WHERE ${whereSql} ORDER BY ${PROJECT_SORT[sortKey]} LIMIT ? OFFSET ?`)
      .all(c.user ? c.user.id : 0, ...args, limit, (page - 1) * limit);
    return { items: shapeProjects(c.db, rows), total, page, limit };
  }, { auth: false }),

  route('GET', '/api/projects/:id', (c) => {
    const row = prep(c.db, `${PROJECT_SELECT} WHERE p.id=?`).get(c.user ? c.user.id : 0, +c.params.id);
    if (!row || row.status === 'closed') throw new HttpError(404, 'not_found', 'Project not found');
    return { project: shapeProjects(c.db, [row])[0] };
  }, { auth: false }),

  route('POST', '/api/projects', (c) => {
    const b = V.obj(c.body);
    const title = V.str(b, 'title', { min: 10, max: 90 });
    const description = V.str(b, 'description', { min: 30, max: 4000, multiline: true });
    const category = V.oneOf(b, 'category', L.CATEGORIES);
    const payType = V.oneOf(b, 'pay_type', ['fixed', 'hourly']);
    const deadline = V.oneOf(b, 'deadline', L.DEADLINES);
    const hi = payType === 'hourly' ? MAX_HOURLY_CENTS : 100000000;
    const min = V.int(b, 'min_cents', { min: 100, max: hi });
    const max = V.int(b, 'max_cents', { min: 100, max: hi });
    if (max < min) bad('max_cents', 'Maximum must be at least the minimum');
    const skills = V.skills(b, 'skills', { max: 8 }) || [];
    const id = tx(c.db, () => {
      const pid = Number(prep(c.db, 'INSERT INTO projects(owner_id,title,description,category,pay_type,min_cents,max_cents,deadline,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(c.user.id, title, description, category, payType, min, max, deadline, now()).lastInsertRowid);
      for (const s of skills) prep(c.db, 'INSERT INTO project_skills(project_id,skill) VALUES(?,?)').run(pid, s);
      return pid;
    });
    if (skills.length) {
      const lower = skills.map((s) => s.toLowerCase());
      const matches = prep(c.db, `SELECT DISTINCT u.id FROM users u JOIN user_skills us ON us.user_id=u.id
                                  WHERE u.is_freelancer=1 AND u.deleted_at IS NULL AND u.id<>? AND LOWER(us.skill) IN (${ph(lower.length)}) LIMIT 25`)
        .all(c.user.id, ...lower);
      for (const m of matches) L.notify(c.db, m.id, `New matching project: "${title.slice(0, 60)}"`, c.cfg, 'Project matching your skills');
    }
    const row = prep(c.db, `${PROJECT_SELECT} WHERE p.id=?`).get(c.user.id, id);
    return created({ project: shapeProjects(c.db, [row])[0] });
  }, { limit: { name: 'project', max: 10, windowMs: 3600e3, by: 'user' } }),

  route('PUT', '/api/projects/:id/saved', (c) => {
    const saved = V.bool(V.obj(c.body), 'saved');
    if (!prep(c.db, "SELECT 1 FROM projects WHERE id=? AND status<>'closed'").get(+c.params.id)) throw new HttpError(404, 'not_found', 'Project not found');
    if (saved) prep(c.db, 'INSERT OR IGNORE INTO saved_projects(user_id,project_id) VALUES(?,?)').run(c.user.id, +c.params.id);
    else prep(c.db, 'DELETE FROM saved_projects WHERE user_id=? AND project_id=?').run(c.user.id, +c.params.id);
    return { saved };
  }),

  route('POST', '/api/projects/:id/bids', (c) => {
    const b = V.obj(c.body);
    const amount = V.int(b, 'amount_cents', { min: 100, max: 100000000 });
    const days = V.int(b, 'days', { min: 1, max: 365 });
    const proposal = V.str(b, 'proposal', { min: 20, max: 3000, multiline: true });
    let customMs = '';
    if (b.milestones !== undefined) {
      if (!Array.isArray(b.milestones) || b.milestones.length < 1 || b.milestones.length > 10) bad('milestones', 'Provide between 1 and 10 milestones');
      const cleaned = b.milestones.map((m) => {
        const mo = V.obj(m);
        return { name: V.str(mo, 'name', { min: 2, max: 80 }), amount_cents: V.int(mo, 'amount_cents', { min: 100, max: 100000000 }) };
      });
      if (cleaned.reduce((a, m) => a + m.amount_cents, 0) !== amount) bad('milestones', 'Proposed milestones must add up to your bid amount');
      customMs = JSON.stringify(cleaned);
    }
    const bid = tx(c.db, () => {
      const p = prep(c.db, 'SELECT id,owner_id,title,status,pay_type FROM projects WHERE id=?').get(+c.params.id);
      if (!p || p.status === 'closed') throw new HttpError(404, 'not_found', 'Project not found');
      if (p.status !== 'open') throw new HttpError(409, 'project_not_open', 'This project is no longer accepting bids');
      if (p.owner_id === c.user.id) throw new HttpError(403, 'forbidden', 'You cannot bid on your own project');
      if (p.pay_type === 'hourly' && amount > MAX_HOURLY_CENTS) bad('amount_cents', 'Hourly rate is too high (max $5,000 per hour)');
      if (customMs && p.pay_type === 'hourly') bad('milestones', 'Custom milestones are for fixed-price projects');
      const d = new Date();
      const monthStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
      const used = prep(c.db, 'SELECT COUNT(*) n FROM bids WHERE bidder_id=? AND created_at>=?').get(c.user.id, monthStart).n;
      if (used >= c.cfg.freeBidsPerMonth) {
        throw new HttpError(403, 'bid_limit', `The Free plan allows ${c.cfg.freeBidsPerMonth} bids per month. Paid memberships are not available yet.`);
      }
      if (prep(c.db, 'SELECT 1 FROM bids WHERE project_id=? AND bidder_id=?').get(p.id, c.user.id)) {
        throw new HttpError(409, 'already_bid', 'You have already bid on this project');
      }
      const id = Number(prep(c.db, 'INSERT INTO bids(project_id,bidder_id,amount_cents,days,proposal,milestones_json,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(p.id, c.user.id, amount, days, proposal, customMs, now()).lastInsertRowid);
      L.notify(c.db, p.owner_id, `New bid on "${p.title.slice(0, 60)}"`, c.cfg, 'New bid received on Freelanze');
      return { id, project_id: p.id, amount_cents: amount, days, status: 'pending' };
    });
    return created({ bid });
  }, { limit: { name: 'bid', max: 20, windowMs: 3600e3, by: 'user' } }),

  route('GET', '/api/projects/:id/bids', (c) => {
    const p = prep(c.db, 'SELECT id,owner_id,pay_type FROM projects WHERE id=?').get(+c.params.id);
    if (!p || p.owner_id !== c.user.id) throw new HttpError(404, 'not_found', 'Project not found');
    const rows = prep(c.db, `SELECT b.id,b.amount_cents,b.days,b.proposal,b.milestones_json,b.status,b.created_at,u.id AS uid,u.name,u.headline,u.country,u.rating,u.review_count,u.jobs_done
                             FROM bids b JOIN users u ON u.id=b.bidder_id WHERE b.project_id=? ORDER BY b.amount_cents ASC, b.id ASC`).all(p.id);
    return {
      pay_type: p.pay_type,
      bids: rows.map((r) => ({
        id: r.id, amount_cents: r.amount_cents, days: r.days, proposal: r.proposal, status: r.status, created_at: r.created_at,
        milestones: r.milestones_json ? JSON.parse(r.milestones_json) : null,
        bidder: { id: r.uid, name: r.name, headline: r.headline, country: r.country, rating: r.rating, review_count: r.review_count, jobs_done: r.jobs_done },
      })),
    };
  }),

  route('POST', '/api/bids/:id/accept', (c) => {
    const b = V.obj(c.body);
    const contract = tx(c.db, () => {
      const bid = prep(c.db, 'SELECT * FROM bids WHERE id=?').get(+c.params.id);
      const p = bid && prep(c.db, 'SELECT * FROM projects WHERE id=?').get(bid.project_id);
      if (!bid || !p || p.owner_id !== c.user.id) throw new HttpError(404, 'not_found', 'Bid not found');
      if (p.status !== 'open' || bid.status !== 'pending') throw new HttpError(409, 'not_acceptable', 'This bid can no longer be accepted');
      let ms = b.milestones;
      if (ms === undefined && bid.milestones_json) {
        try { ms = JSON.parse(bid.milestones_json); } catch { ms = undefined; }
      }
      if (ms === undefined) {
        if (p.pay_type === 'hourly') {
          ms = [{ name: 'First week (up to 40 hours)', amount_cents: bid.amount_cents * 40 }];
        } else if (bid.amount_cents < 200) {
          ms = [{ name: 'Full delivery', amount_cents: bid.amount_cents }]; // too small to split into two milestones of at least $1
        } else {
          const first = Math.floor(bid.amount_cents / 2);
          ms = [{ name: 'Kickoff and first delivery', amount_cents: first }, { name: 'Final delivery', amount_cents: bid.amount_cents - first }];
        }
      }
      if (!Array.isArray(ms) || ms.length < 1 || ms.length > 20) bad('milestones', 'Provide between 1 and 20 milestones');
      const clean = ms.map((m, i) => {
        const mo = V.obj(m);
        return { name: V.str(mo, 'name', { min: 2, max: 80 }), amount_cents: V.int(mo, 'amount_cents', { min: 100, max: 100000000 }), position: i + 1 };
      });
      if (p.pay_type === 'fixed' && clean.reduce((a, m) => a + m.amount_cents, 0) !== bid.amount_cents) {
        bad('milestones', 'Milestones must add up to the accepted bid amount');
      }
      const empUser = prep(c.db, 'SELECT referred_by FROM users WHERE id=?').get(c.user.id);
      const priorContract = empUser && empUser.referred_by ? prep(c.db, 'SELECT 1 FROM contracts WHERE employer_id=? LIMIT 1').get(c.user.id) : null;
      const contractFeeBps = (empUser && empUser.referred_by && !priorContract) ? 0 : c.cfg.feeBps;
      const cid = Number(prep(c.db, 'INSERT INTO contracts(project_id,bid_id,employer_id,freelancer_id,title,fee_bps,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(p.id, bid.id, c.user.id, bid.bidder_id, p.title, contractFeeBps, now()).lastInsertRowid);
      for (const m of clean) prep(c.db, 'INSERT INTO milestones(contract_id,position,name,amount_cents) VALUES(?,?,?,?)').run(cid, m.position, m.name, m.amount_cents);
      prep(c.db, "UPDATE bids SET status='accepted' WHERE id=?").run(bid.id);
      prep(c.db, "UPDATE bids SET status='rejected' WHERE project_id=? AND id<>? AND status='pending'").run(p.id, bid.id);
      prep(c.db, "UPDATE projects SET status='awarded' WHERE id=?").run(p.id);
      L.notify(c.db, bid.bidder_id, `Your bid on "${p.title.slice(0, 60)}" was accepted`);
      L.audit(c.db, c.user.id, 'bid_accepted', `bid ${bid.id}`, c.ip);
      return { id: cid, project_id: p.id, milestones: clean.length };
    });
    return created({ contract });
  }, { limit: { name: 'accept', max: 30, windowMs: 3600e3, by: 'user' } }),

  route('GET', '/api/freelancers', (c) => {
    const q = c.query;
    const page = Q.int(q, 'page', { def: 1, min: 1, max: 1000 });
    const limit = Q.int(q, 'limit', { def: 9, min: 1, max: 50 });
    const where = ['u.is_freelancer=1', 'u.deleted_at IS NULL'];
    const args = [];
    const kw = Q.str(q, 'q');
    if (kw) {
      const like = '%' + escLike(kw) + '%';
      where.push("(u.name LIKE ? ESCAPE '\\' OR u.headline LIKE ? ESCAPE '\\' OR EXISTS(SELECT 1 FROM user_skills us WHERE us.user_id=u.id AND us.skill LIKE ? ESCAPE '\\'))");
      args.push(like, like, like);
    }
    const country = Q.str(q, 'country', 56);
    if (country) { where.push('u.country=?'); args.push(country); }
    const minRating = Q.num(q, 'minRating', { def: 0, max: 5 });
    if (minRating) { where.push('u.rating>=?'); args.push(minRating); }
    const maxRate = Q.int(q, 'maxRate', { def: 0, max: 10000 });
    if (maxRate) { where.push('u.hourly_rate_cents IS NOT NULL AND u.hourly_rate_cents<=?'); args.push(maxRate * 100); }
    const sortKey = Q.oneOf(q, 'sort', Object.keys(FREELANCER_SORT)) || 'rating';
    const whereSql = where.join(' AND ');
    const total = prep(c.db, `SELECT COUNT(*) n FROM users u WHERE ${whereSql}`).get(...args).n;
    const rows = prep(c.db, `SELECT u.* FROM users u WHERE ${whereSql} ORDER BY ${FREELANCER_SORT[sortKey]} LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
    return { items: rows.map((u) => L.userPublic(c.db, u)), total, page, limit };
  }, { auth: false }),

  route('GET', '/api/freelancers/:id', (c) => {
    const u = prep(c.db, 'SELECT * FROM users WHERE id=? AND is_freelancer=1 AND deleted_at IS NULL').get(+c.params.id);
    if (!u) throw new HttpError(404, 'not_found', 'Freelancer not found');
    const reviews = prep(c.db, `SELECT r.id,r.rating,r.comment,r.created_at,u.name AS reviewer_name,k.title AS contract_title
                                FROM reviews r JOIN users u ON u.id=r.reviewer_id JOIN contracts k ON k.id=r.contract_id
                                WHERE r.reviewee_id=? ORDER BY r.id DESC LIMIT 20`).all(u.id);
    const portfolio = prep(c.db, 'SELECT id,title,summary,url,created_at FROM portfolio_items WHERE user_id=? ORDER BY id DESC LIMIT 6').all(u.id);
    const packages = prep(c.db, 'SELECT id,title,category,description,price_cents,delivery_days FROM packages WHERE owner_id=? AND active=1 ORDER BY id DESC LIMIT 6').all(u.id);
    return { freelancer: L.userPublic(c.db, u), reviews, portfolio, packages };
  }, { auth: false }),

  route('POST', '/api/projects/:id/close', (c) => {
    const p = prep(c.db, 'SELECT id,owner_id,status FROM projects WHERE id=?').get(+c.params.id);
    if (!p || p.owner_id !== c.user.id) throw new HttpError(404, 'not_found', 'Project not found');
    if (p.status !== 'open') throw new HttpError(409, 'bad_state', 'Only open projects can be closed');
    prep(c.db, "UPDATE projects SET status='closed' WHERE id=?").run(p.id);
    return { ok: true };
  }),

  route('POST', '/api/bids/:id/withdraw', (c) => {
    const b = prep(c.db, 'SELECT id,bidder_id,status FROM bids WHERE id=?').get(+c.params.id);
    if (!b || b.bidder_id !== c.user.id) throw new HttpError(404, 'not_found', 'Bid not found');
    if (b.status !== 'pending') throw new HttpError(409, 'bad_state', 'Only pending bids can be withdrawn');
    prep(c.db, "UPDATE bids SET status='withdrawn' WHERE id=?").run(b.id);
    return { ok: true };
  }),

  route('GET', '/api/contests', (c) => {
    const cat = Q.oneOf(c.query, 'category', L.CONTEST_CATEGORIES);
    const rows = prep(c.db, `SELECT ct.*, (SELECT COUNT(*) FROM contest_entries e WHERE e.contest_id=ct.id) AS entries
                             FROM contests ct WHERE ct.status='open' AND ct.ends_at>? ${cat ? 'AND ct.category=?' : ''} ORDER BY ct.ends_at ASC`)
      .all(...(cat ? [now(), cat] : [now()]));
    return {
      items: rows.map((r) => ({
        id: r.id, title: r.title, category: r.category, description: r.description, prize_cents: r.prize_cents,
        entries: r.entries, ends_at: r.ends_at, days_left: Math.max(0, Math.ceil((r.ends_at - now()) / 86400e3)),
      })),
    };
  }, { auth: false }),

  route('POST', '/api/contests', (c) => {
    const b = V.obj(c.body);
    const title = V.str(b, 'title', { min: 8, max: 90 });
    const category = V.oneOf(b, 'category', L.CONTEST_CATEGORIES);
    const description = V.str(b, 'description', { min: 20, max: 2000, multiline: true });
    const prize = V.int(b, 'prize_cents', { min: 1000, max: 10000000 });
    const days = V.int(b, 'days', { min: 1, max: 30 });
    const contest = tx(c.db, () => {
      const w = L.walletAccount(c.user.id);
      if (L.balance(c.db, w) < prize) throw new HttpError(402, 'insufficient_funds', 'Your wallet balance is too low to fund this contest prize. Deposit funds first.');
      const endsAt = now() + days * 86400e3;
      const cid = Number(prep(c.db, 'INSERT INTO contests(title,category,description,prize_cents,ends_at,owner_id,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(title, category, description, prize, endsAt, c.user.id, now()).lastInsertRowid);
      L.postLedger(c.db, [
        { account: w, amount: -prize, kind: 'contest_escrow' },
        { account: `contest:${cid}`, amount: prize, kind: 'contest_escrow_in' },
      ], `contest:${cid}`);
      return { id: cid, title, category, prize_cents: prize, ends_at: endsAt, days_left: days, entries: 0 };
    });
    return created({ contest });
  }, { limit: { name: 'contest', max: 10, windowMs: 3600e3, by: 'user' } }),

  route('GET', '/api/contests/:id', (c) => {
    const r = prep(c.db, `SELECT ct.*, (SELECT COUNT(*) FROM contest_entries e WHERE e.contest_id=ct.id) AS entries
                          FROM contests ct WHERE ct.id=? AND ct.status='open'`).get(+c.params.id);
    if (!r) throw new HttpError(404, 'not_found', 'Contest not found');
    const isOwner = !!(c.user && r.owner_id === c.user.id);
    const myEntries = c.user
      ? prep(c.db, 'SELECT id,title,notes,file_name,file_size,created_at FROM contest_entries WHERE contest_id=? AND user_id=? ORDER BY id DESC').all(r.id, c.user.id)
      : [];
    const entriesList = isOwner
      ? prep(c.db, `SELECT e.id,e.title,e.notes,e.file_name,e.file_size,e.created_at,u.name AS author_name
                    FROM contest_entries e JOIN users u ON u.id=e.user_id WHERE e.contest_id=? ORDER BY e.id DESC`).all(r.id)
      : [];
    return {
      contest: {
        id: r.id, title: r.title, category: r.category, description: r.description, prize_cents: r.prize_cents,
        entries: r.entries, ends_at: r.ends_at, days_left: Math.max(0, Math.ceil((r.ends_at - now()) / 86400e3)),
        is_owner: isOwner,
      },
      my_entries: myEntries,
      entries_list: entriesList,
    };
  }, { auth: false }),

  route('POST', '/api/contests/:id/award', (c) => tx(c.db, () => {
    const entryId = V.int(V.obj(c.body), 'entry_id', { min: 1 });
    const ct = prep(c.db, 'SELECT * FROM contests WHERE id=?').get(+c.params.id);
    if (!ct || ct.owner_id !== c.user.id) throw new HttpError(404, 'not_found', 'Contest not found');
    if (ct.status !== 'open') throw new HttpError(409, 'bad_state', 'Contest is already closed');
    const en = prep(c.db, 'SELECT * FROM contest_entries WHERE id=? AND contest_id=?').get(entryId, ct.id);
    if (!en) throw new HttpError(404, 'not_found', 'Entry not found');
    const fee = Math.floor((ct.prize_cents * c.cfg.feeBps) / 10000);
    L.postLedger(c.db, [
      { account: `contest:${ct.id}`, amount: -ct.prize_cents, kind: 'contest_escrow_out' },
      { account: L.walletAccount(en.user_id), amount: ct.prize_cents - fee, kind: 'release_credit' },
      { account: 'platform:fees', amount: fee, kind: 'release_fee' },
    ], `contest:${ct.id}`);
    prep(c.db, "UPDATE contests SET status='closed', winner_entry_id=? WHERE id=?").run(en.id, ct.id);
    L.notify(c.db, en.user_id, `Your entry "${en.title.slice(0, 50)}" won "${ct.title.slice(0, 50)}"!`);
    L.audit(c.db, c.user.id, 'contest_awarded', `contest ${ct.id} entry ${en.id}`, c.ip);
    return { ok: true, winner_entry_id: en.id };
  }), { limit: { name: 'money', max: 20, windowMs: 60e3, by: 'user' } }),

  route('POST', '/api/contests/:id/entries', (c) => {
    const b = V.obj(c.body);
    const title = V.str(b, 'title', { min: 2, max: 80 });
    const notes = V.str(b, 'notes', { min: 0, max: 1000, optional: true, multiline: true }) || '';
    const f = V.obj(b.file);
    const fileName = cleanFileName(V.str(f, 'name', { min: 1, max: 200 }));
    const dataB64 = V.str(f, 'data', { min: 8, max: MAX_BODY_BYTES, trim: false });
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(dataB64)) bad('file', 'File data is not valid');
    const buf = Buffer.from(dataB64, 'base64');
    if (buf.length > MAX_FILE_BYTES) bad('file', 'File is too large (max 1.5 MB)');
    const kind = sniff(buf);
    if (!kind) bad('file', 'Only PNG, JPEG, WebP or PDF files are accepted');
    const contest = prep(c.db, "SELECT * FROM contests WHERE id=? AND status='open' AND ends_at>?").get(+c.params.id, now());
    if (!contest) throw new HttpError(404, 'not_found', 'Contest not found or closed');
    const mine = prep(c.db, 'SELECT COUNT(*) n FROM contest_entries WHERE contest_id=? AND user_id=?').get(contest.id, c.user.id).n;
    if (mine >= 3) throw new HttpError(409, 'entry_limit', 'You can submit up to 3 entries per contest');
    const key = `${crypto.randomUUID()}.${kind.ext}`;
    fs.mkdirSync(c.cfg.uploadDir, { recursive: true });
    fs.writeFileSync(path.join(c.cfg.uploadDir, key), buf, { flag: 'wx', mode: 0o600 });
    let id;
    try {
      id = Number(prep(c.db, 'INSERT INTO contest_entries(contest_id,user_id,title,notes,file_name,file_key,file_mime,file_size,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(contest.id, c.user.id, title, notes, fileName, key, kind.mime, buf.length, now()).lastInsertRowid);
    } catch (e) {
      fs.rmSync(path.join(c.cfg.uploadDir, key), { force: true });
      throw e;
    }
    return created({ entry: { id, contest_id: contest.id, title, file_name: fileName, size: buf.length } });
  }, { bodyLimit: MAX_BODY_BYTES + 4096, limit: { name: 'entry', max: 10, windowMs: 3600e3, by: 'user' } }),

  route('GET', '/api/entries/:id/file', (c) => {
    const e = prep(c.db, 'SELECT ce.*, ct.owner_id AS contest_owner_id FROM contest_entries ce JOIN contests ct ON ct.id=ce.contest_id WHERE ce.id=?').get(+c.params.id);
    if (!e || (e.user_id !== c.user.id && e.contest_owner_id !== c.user.id)) throw new HttpError(404, 'not_found', 'File not found');
    let body;
    try {
      body = fs.readFileSync(path.join(c.cfg.uploadDir, path.basename(e.file_key)));
    } catch {
      throw new HttpError(404, 'not_found', 'File not found');
    }
    const safeName = encodeURIComponent(e.file_name).replace(/['()*]/g, escape);
    return {
      __raw: true, status: 200, body, headers: {
        'Content-Type': e.file_mime, 'Content-Disposition': `attachment; filename*=UTF-8''${safeName}`, 'Cache-Control': 'private, no-store',
      }
    };
  }),
];
