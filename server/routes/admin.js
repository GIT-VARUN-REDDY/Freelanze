'use strict';
const { HttpError } = require('../errors');
const { V } = require('../validate');
const { tx } = require('../db');
const L = require('../lib');

const { prep, now, route } = L;
const MIN_JOB_CENTS = 5000;

function requireAdmin(c) {
  const ok = c.user && (c.user.is_admin || c.cfg.adminEmails.includes(String(c.user.email).toLowerCase()));
  if (!ok) throw new HttpError(403, 'forbidden', 'Admin access required');
}

module.exports = [
  route('GET', '/api/admin/disputes', (c) => {
    requireAdmin(c);
    const rows = prep(c.db, `
      SELECT d.id,d.milestone_id,d.reason,d.status,d.created_at,d.resolved_at,
             m.name AS milestone_name,m.amount_cents,m.status AS milestone_status,m.submission_note,m.submission_url,
             k.id AS contract_id,k.title AS contract_title,
             e.name AS employer_name,f.name AS freelancer_name,o.name AS opened_by_name
      FROM disputes d
      JOIN milestones m ON m.id=d.milestone_id
      JOIN contracts k ON k.id=m.contract_id
      JOIN users e ON e.id=k.employer_id
      JOIN users f ON f.id=k.freelancer_id
      JOIN users o ON o.id=d.opened_by
      ORDER BY CASE WHEN d.status='open' THEN 0 ELSE 1 END, d.id DESC LIMIT 50
    `).all();
    return { items: rows };
  }),

  route('POST', '/api/admin/disputes/:id/resolve', (c) => {
    requireAdmin(c);
    const b = V.obj(c.body);
    const decision = V.oneOf(b, 'decision', ['refund', 'release']);
    const note = V.str(b, 'note', { min: 0, max: 500, optional: true }) || '';
    return tx(c.db, () => {
      const d = prep(c.db, `
        SELECT d.*, m.amount_cents, m.status AS m_status, m.name AS m_name, m.contract_id,
               k.employer_id, k.freelancer_id
        FROM disputes d
        JOIN milestones m ON m.id=d.milestone_id
        JOIN contracts k ON k.id=m.contract_id
        WHERE d.id=?
      `).get(+c.params.id);
      if (!d) throw new HttpError(404, 'not_found', 'Dispute not found');
      if (d.status !== 'open') throw new HttpError(409, 'bad_state', 'This dispute is already resolved');
      if (d.m_status !== 'funded' && d.m_status !== 'review') {
        throw new HttpError(409, 'bad_state', 'Milestone is no longer held in escrow');
      }

      if (decision === 'refund') {
        L.postLedger(c.db, [
          { account: L.escrowAccount(d.milestone_id), amount: -d.amount_cents, kind: 'escrow_out' },
          { account: L.walletAccount(d.employer_id), amount: d.amount_cents, kind: 'escrow_refund' },
        ], `milestone:${d.milestone_id}`);
        prep(c.db, "UPDATE milestones SET status='pending', submission_note='', submission_url='' WHERE id=?").run(d.milestone_id);
        prep(c.db, "UPDATE disputes SET status='refunded', resolved_at=? WHERE id=?").run(now(), d.id);
        const msg = `Admin resolved dispute on "${d.m_name.slice(0, 45)}": refunded to client.${note ? ' ' + note : ''}`;
        L.notify(c.db, d.employer_id, msg, c.cfg, 'Dispute resolved: Refunded');
        L.notify(c.db, d.freelancer_id, msg, c.cfg, 'Dispute resolved: Refunded');
      } else {
        const fee = Math.floor((d.amount_cents * c.cfg.feeBps) / 10000);
        L.postLedger(c.db, [
          { account: L.escrowAccount(d.milestone_id), amount: -d.amount_cents, kind: 'escrow_out' },
          { account: L.walletAccount(d.freelancer_id), amount: d.amount_cents - fee, kind: 'release_credit' },
          { account: 'platform:fees', amount: fee, kind: 'release_fee' },
        ], `milestone:${d.milestone_id}`);
        prep(c.db, "UPDATE milestones SET status='released' WHERE id=?").run(d.milestone_id);
        const open = prep(c.db, "SELECT COUNT(*) n FROM milestones WHERE contract_id=? AND status<>'released'").get(d.contract_id).n;
        if (open === 0) {
          prep(c.db, "UPDATE contracts SET status='completed' WHERE id=?").run(d.contract_id);
          const total = prep(c.db, 'SELECT SUM(amount_cents) n FROM milestones WHERE contract_id=?').get(d.contract_id).n;
          if (total >= MIN_JOB_CENTS) prep(c.db, 'UPDATE users SET jobs_done=jobs_done+1 WHERE id=?').run(d.freelancer_id);
        }
        prep(c.db, "UPDATE disputes SET status='resolved', resolved_at=? WHERE id=?").run(now(), d.id);
        const msg = `Admin resolved dispute on "${d.m_name.slice(0, 45)}": payment released to freelancer.${note ? ' ' + note : ''}`;
        L.notify(c.db, d.employer_id, msg, c.cfg, 'Dispute resolved: Released');
        L.notify(c.db, d.freelancer_id, msg, c.cfg, 'Dispute resolved: Released');
      }
      L.audit(c.db, c.user.id, `admin_dispute_${decision}`, `dispute ${d.id} milestone ${d.milestone_id}`, c.ip);
      return { ok: true, status: decision === 'refund' ? 'refunded' : 'resolved' };
    });
  }),
];
