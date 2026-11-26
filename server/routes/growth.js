'use strict';
const { HttpError } = require('../errors');
const { V, Q, bad } = require('../validate');
const { tx } = require('../db');
const L = require('../lib');

const { prep, now, created, route, escLike } = L;

module.exports = [
  // ---- Service Packages (Productized Gigs) ----
  route('GET', '/api/packages', (c) => {
    const q = c.query;
    const where = ['pk.active=1', 'u.deleted_at IS NULL'];
    const args = [];
    const kw = Q.str(q, 'q');
    if (kw) {
      const like = '%' + escLike(kw) + '%';
      where.push("(pk.title LIKE ? ESCAPE '\\' OR pk.description LIKE ? ESCAPE '\\')");
      args.push(like, like);
    }
    const cat = Q.oneOf(q, 'category', L.CATEGORIES);
    if (cat) { where.push('pk.category=?'); args.push(cat); }
    const rows = prep(c.db, `
      SELECT pk.*, u.name AS owner_name, u.rating, u.review_count, u.jobs_done
      FROM packages pk JOIN users u ON u.id=pk.owner_id
      WHERE ${where.join(' AND ')} ORDER BY pk.id DESC LIMIT 36
    `).all(...args);
    return {
      items: rows.map((r) => ({
        id: r.id, title: r.title, category: r.category, description: r.description,
        price_cents: r.price_cents, delivery_days: r.delivery_days, created_at: r.created_at,
        freelancer: { id: r.owner_id, name: r.owner_name, rating: r.rating, review_count: r.review_count, jobs_done: r.jobs_done },
      })),
    };
  }, { auth: false }),

  route('POST', '/api/packages', (c) => {
    const b = V.obj(c.body);
    const title = V.str(b, 'title', { min: 8, max: 90 });
    const category = V.oneOf(b, 'category', L.CATEGORIES);
    const description = V.str(b, 'description', { min: 20, max: 2000, multiline: true });
    const price = V.int(b, 'price_cents', { min: 500, max: 10000000 });
    const days = V.int(b, 'delivery_days', { min: 1, max: 90 });
    const id = Number(prep(c.db, 'INSERT INTO packages(owner_id,title,category,description,price_cents,delivery_days,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(c.user.id, title, category, description, price, days, now()).lastInsertRowid);
    prep(c.db, 'UPDATE users SET is_freelancer=1 WHERE id=?').run(c.user.id);
    return created({ package: { id, title, category, description, price_cents: price, delivery_days: days } });
  }, { limit: { name: 'package', max: 15, windowMs: 3600e3, by: 'user' } }),

  route('DELETE', '/api/packages/:id', (c) => {
    const pk = prep(c.db, 'SELECT id,owner_id FROM packages WHERE id=?').get(+c.params.id);
    if (!pk || pk.owner_id !== c.user.id) throw new HttpError(404, 'not_found', 'Package not found');
    prep(c.db, 'UPDATE packages SET active=0 WHERE id=?').run(pk.id);
    return { ok: true };
  }),

  route('POST', '/api/packages/:id/hire', (c) => tx(c.db, () => {
    const pk = prep(c.db, 'SELECT * FROM packages WHERE id=? AND active=1').get(+c.params.id);
    if (!pk) throw new HttpError(404, 'not_found', 'Package not found');
    if (pk.owner_id === c.user.id) throw new HttpError(403, 'forbidden', 'You cannot hire your own package');
    const w = L.walletAccount(c.user.id);
    if (L.balance(c.db, w) < pk.price_cents) {
      throw new HttpError(402, 'insufficient_funds', 'Your wallet balance is too low. Deposit funds first.');
    }
    const empUser = prep(c.db, 'SELECT referred_by FROM users WHERE id=?').get(c.user.id);
    const prior = empUser && empUser.referred_by ? prep(c.db, 'SELECT 1 FROM contracts WHERE employer_id=? LIMIT 1').get(c.user.id) : null;
    const feeBps = (empUser && empUser.referred_by && !prior) ? 0 : c.cfg.feeBps;

    const pid = Number(prep(c.db, "INSERT INTO projects(owner_id,title,description,category,pay_type,min_cents,max_cents,deadline,status,created_at) VALUES(?,?,?,?,'fixed',?,?,?,'awarded',?)")
      .run(c.user.id, pk.title, pk.description, pk.category, pk.price_cents, pk.price_cents, `${pk.delivery_days} days`, now()).lastInsertRowid);
    const bidId = Number(prep(c.db, "INSERT INTO bids(project_id,bidder_id,amount_cents,days,proposal,status,created_at) VALUES(?,?,?,?,?,'accepted',?)")
      .run(pid, pk.owner_id, pk.price_cents, pk.delivery_days, 'Quick-Hire package order', now()).lastInsertRowid);
    const cid = Number(prep(c.db, 'INSERT INTO contracts(project_id,bid_id,employer_id,freelancer_id,title,fee_bps,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(pid, bidId, c.user.id, pk.owner_id, pk.title, feeBps, now()).lastInsertRowid);
    const mid = Number(prep(c.db, "INSERT INTO milestones(contract_id,position,name,amount_cents,status) VALUES(?,1,?,?,'funded')")
      .run(cid, pk.title.slice(0, 80), pk.price_cents).lastInsertRowid);

    L.postLedger(c.db, [
      { account: w, amount: -pk.price_cents, kind: 'fund' },
      { account: L.escrowAccount(mid), amount: pk.price_cents, kind: 'escrow_in' },
    ], `milestone:${mid}`);

    L.notify(c.db, pk.owner_id, `New Quick-Hire order: "${pk.title.slice(0, 50)}" (already funded in escrow!)`, c.cfg, 'New Quick-Hire order on Freelanze');
    L.audit(c.db, c.user.id, 'package_hired', `package ${pk.id} contract ${cid}`, c.ip);
    return created({ contract_id: cid, milestone_id: mid });
  }), { limit: { name: 'money', max: 20, windowMs: 60e3, by: 'user' } }),

  // ---- Portfolio Showcase ----
  route('GET', '/api/me/portfolio', (c) => ({
    items: prep(c.db, 'SELECT id,title,summary,url,created_at FROM portfolio_items WHERE user_id=? ORDER BY id DESC LIMIT 10').all(c.user.id),
    packages: prep(c.db, 'SELECT id,title,category,description,price_cents,delivery_days,created_at FROM packages WHERE owner_id=? AND active=1 ORDER BY id DESC LIMIT 10').all(c.user.id),
  })),

  route('POST', '/api/portfolio', (c) => {
    const b = V.obj(c.body);
    const title = V.str(b, 'title', { min: 3, max: 80 });
    const summary = V.str(b, 'summary', { min: 0, max: 400, optional: true, multiline: true }) || '';
    const url = V.str(b, 'url', { min: 0, max: 300, optional: true }) || '';
    if (url && !/^https?:\/\/\S+$/i.test(url)) bad('url', 'Project link must start with http:// or https://');
    const cnt = prep(c.db, 'SELECT COUNT(*) n FROM portfolio_items WHERE user_id=?').get(c.user.id).n;
    if (cnt >= 6) throw new HttpError(409, 'portfolio_limit', 'You can showcase up to 6 portfolio items');
    const id = Number(prep(c.db, 'INSERT INTO portfolio_items(user_id,title,summary,url,created_at) VALUES(?,?,?,?,?)')
      .run(c.user.id, title, summary, url, now()).lastInsertRowid);
    return created({ item: { id, title, summary, url, created_at: now() } });
  }),

  route('DELETE', '/api/portfolio/:id', (c) => {
    const row = prep(c.db, 'SELECT id,user_id FROM portfolio_items WHERE id=?').get(+c.params.id);
    if (!row || row.user_id !== c.user.id) throw new HttpError(404, 'not_found', 'Portfolio item not found');
    prep(c.db, 'DELETE FROM portfolio_items WHERE id=?').run(row.id);
    return { ok: true };
  }),

  // ---- Escrow Invoice / Receipt ----
  route('GET', '/api/milestones/:id/invoice', (c) => {
    const m = prep(c.db, `
      SELECT m.*, k.title AS contract_title, k.employer_id, k.freelancer_id, k.fee_bps AS contract_fee_bps, k.created_at AS contract_at,
             e.name AS employer_name, f.name AS freelancer_name
      FROM milestones m
      JOIN contracts k ON k.id=m.contract_id
      JOIN users e ON e.id=k.employer_id
      JOIN users f ON f.id=k.freelancer_id
      WHERE m.id=?
    `).get(+c.params.id);
    if (!m || (m.employer_id !== c.user.id && m.freelancer_id !== c.user.id)) throw new HttpError(404, 'not_found', 'Invoice not found');
    if (m.status === 'pending') throw new HttpError(409, 'bad_state', 'Invoice is available after the milestone is funded');
    const feeBps = m.contract_fee_bps !== null && m.contract_fee_bps !== undefined ? m.contract_fee_bps : c.cfg.feeBps;
    const feeCents = Math.floor((m.amount_cents * feeBps) / 10000);
    return {
      invoice: {
        number: `FZ-INV-${String(m.id).padStart(5, '0')}`,
        milestone_name: m.name,
        contract_title: m.contract_title,
        status: m.status,
        client_name: m.employer_name,
        freelancer_name: m.freelancer_name,
        gross_cents: m.amount_cents,
        fee_bps: feeBps,
        fee_cents: feeCents,
        net_cents: m.amount_cents - feeCents,
        issued_at: m.contract_at,
      },
    };
  }),
];
