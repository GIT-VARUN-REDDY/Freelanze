'use strict';
const crypto = require('node:crypto');
const { HttpError } = require('../errors');
const { V } = require('../validate');
const sec = require('../security');
const { tx } = require('../db');
const L = require('../lib');
const emailSvc = require('../email');

const { prep, now, created, route } = L;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60e3;

function startSession(c, userId) {
  const { token, csrf } = sec.createSession(c.db, c.cfg, userId, c.req, c.ip);
  c.setCookie(sec.sessionCookie(c.cfg, token, c.cfg.sessionTtlMs));
  return csrf;
}

const getUser = (db, id) => prep(db, 'SELECT * FROM users WHERE id=? AND deleted_at IS NULL').get(id);

module.exports = [
  route('POST', '/api/auth/register', async (c) => {
    const b = V.obj(c.body);
    const name = V.str(b, 'name', { min: 2, max: 60 });
    const email = V.email(b, 'email');
    if (email.endsWith('@invalid.local')) throw new HttpError(400, 'validation_error', 'Check the highlighted fields', { email: 'Use a real email address' });
    const pw = V.password(b, 'password', { email });
    const refCode = V.str(b, 'ref', { min: 0, max: 32, optional: true }) || '';
    const refUser = refCode ? prep(c.db, 'SELECT id FROM users WHERE referral_code=? AND deleted_at IS NULL').get(refCode) : null;
    if (prep(c.db, 'SELECT 1 FROM users WHERE email=?').get(email)) {
      throw new HttpError(409, 'email_taken', 'An account with this email already exists', { email: 'Already registered' });
    }
    const hash = await sec.hashPassword(pw);
    const isAdmin = c.cfg.adminEmails.includes(email.toLowerCase()) ? 1 : 0;
    const refToken = crypto.randomBytes(6).toString('base64url').slice(0, 8);
    const id = Number(prep(c.db, 'INSERT INTO users(email,name,pw_hash,is_admin,referral_code,referred_by,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(email, name, hash, isAdmin, refToken, refUser ? refUser.id : null, now()).lastInsertRowid);
    L.audit(c.db, id, 'register', '', c.ip);
    L.notify(c.db, id, 'Welcome to Freelanze. Complete your profile to win more work.');
    const vToken = emailSvc.createEmailToken(c.db, id, 'verify', 24 * 3600e3);
    emailSvc.sendEmail(c.cfg, {
      to: email,
      subject: 'Verify your Freelanze email',
      text: `Hi ${name}, verify your email address to activate your Freelanze account:`,
      url: `${emailSvc.baseUrl(c)}/verify?token=${vToken}`,
    });
    const csrf = startSession(c, id);
    return created({ user: L.userPrivate(c.db, getUser(c.db, id)), csrf });
  }, { auth: false, limit: { name: 'register', max: 5, windowMs: 3600e3, by: 'ip' } }),

  route('POST', '/api/auth/verify-email', (c) => {
    const token = V.str(V.obj(c.body), 'token', { min: 10, max: 200 });
    const h = emailSvc.hashToken(token);
    return tx(c.db, () => {
      const row = prep(c.db, "SELECT * FROM email_tokens WHERE token_hash=? AND kind='verify'").get(h);
      if (!row || row.used_at || row.expires_at < now()) {
        throw new HttpError(400, 'invalid_token', 'This verification link is invalid or has expired');
      }
      prep(c.db, 'UPDATE users SET email_verified=1 WHERE id=?').run(row.user_id);
      prep(c.db, 'UPDATE email_tokens SET used_at=? WHERE id=?').run(now(), row.id);
      L.audit(c.db, row.user_id, 'email_verified', '', c.ip);
      return { ok: true };
    });
  }, { auth: false, limit: { name: 'verify', max: 20, windowMs: 3600e3, by: 'ip' } }),

  route('POST', '/api/auth/resend-verification', (c) => {
    if (c.user.email_verified) return { ok: true };
    const vToken = emailSvc.createEmailToken(c.db, c.user.id, 'verify', 24 * 3600e3);
    emailSvc.sendEmail(c.cfg, {
      to: c.user.email,
      subject: 'Verify your Freelanze email',
      text: `Hi ${c.user.name}, verify your email address:`,
      url: `${emailSvc.baseUrl(c)}/verify?token=${vToken}`,
    });
    return { ok: true };
  }, { limit: { name: 'resend_verify', max: 5, windowMs: 3600e3, by: 'user' } }),

  route('POST', '/api/auth/forgot-password', (c) => {
    const email = V.email(V.obj(c.body), 'email');
    const u = prep(c.db, 'SELECT id,name,email FROM users WHERE email=? AND deleted_at IS NULL').get(email);
    if (u) {
      const rToken = emailSvc.createEmailToken(c.db, u.id, 'reset', 3600e3);
      emailSvc.sendEmail(c.cfg, {
        to: u.email,
        subject: 'Reset your Freelanze password',
        text: `Hi ${u.name}, use this link within 1 hour to reset your password:`,
        url: `${emailSvc.baseUrl(c)}/reset-password?token=${rToken}`,
      });
      L.audit(c.db, u.id, 'password_reset_requested', '', c.ip);
    }
    return { ok: true, message: 'If an account exists for that email, a reset link has been sent.' };
  }, { auth: false, limit: { name: 'forgot', max: 5, windowMs: 3600e3, by: 'ip' } }),

  route('POST', '/api/auth/reset-password', async (c) => {
    const b = V.obj(c.body);
    const token = V.str(b, 'token', { min: 10, max: 200 });
    const h = emailSvc.hashToken(token);
    const row = prep(c.db, "SELECT * FROM email_tokens WHERE token_hash=? AND kind='reset'").get(h);
    if (!row || row.used_at || row.expires_at < now()) {
      throw new HttpError(400, 'invalid_token', 'This password reset link is invalid or has expired');
    }
    const u = prep(c.db, 'SELECT email FROM users WHERE id=? AND deleted_at IS NULL').get(row.user_id);
    if (!u) throw new HttpError(400, 'invalid_token', 'This password reset link is invalid or has expired');
    const pw = V.password(b, 'new_password', { email: u.email });
    const pwHash = await sec.hashPassword(pw);
    tx(c.db, () => {
      prep(c.db, 'UPDATE users SET pw_hash=?, failed_logins=0, locked_until=0 WHERE id=?').run(pwHash, row.user_id);
      prep(c.db, 'UPDATE email_tokens SET used_at=? WHERE id=?').run(now(), row.id);
      prep(c.db, 'DELETE FROM sessions WHERE user_id=?').run(row.user_id);
      L.audit(c.db, row.user_id, 'password_reset_completed', '', c.ip);
    });
    return { ok: true };
  }, { auth: false, limit: { name: 'reset', max: 10, windowMs: 3600e3, by: 'ip' } }),

  route('POST', '/api/auth/login', async (c) => {
    const b = V.obj(c.body);
    const email = V.email(b, 'email');
    const pw = V.str(b, 'password', { min: 1, max: 128, trim: false });
    const u = prep(c.db, 'SELECT * FROM users WHERE email=? AND deleted_at IS NULL').get(email);
    if (u && u.locked_until > now()) {
      throw new HttpError(429, 'account_locked', 'Too many failed attempts. Try again in a few minutes.');
    }
    const ok = await sec.verifyPassword(pw, u ? u.pw_hash : sec.DUMMY_HASH);
    // Re-read the lock after the slow hash: parallel guesses must not slip past a lock set while this one was hashing.
    const fresh = u && prep(c.db, 'SELECT locked_until FROM users WHERE id=?').get(u.id);
    if (fresh && fresh.locked_until > now()) throw new HttpError(429, 'account_locked', 'Too many failed attempts. Try again in a few minutes.');
    if (!u || !ok) {
      if (u) {
        // Increment inside SQL: parallel guesses each see the latest count instead of all reading the same stale value across the await above.
        const row = prep(c.db, 'UPDATE users SET failed_logins=failed_logins+1 WHERE id=? RETURNING failed_logins').get(u.id);
        if (row && row.failed_logins >= MAX_FAILS) prep(c.db, 'UPDATE users SET failed_logins=0, locked_until=? WHERE id=?').run(now() + LOCK_MS, u.id);
      }
      L.audit(c.db, u && u.id, 'login_failed', '', c.ip);
      throw new HttpError(401, 'invalid_credentials', 'Incorrect email or password');
    }
    prep(c.db, 'UPDATE users SET failed_logins=0, locked_until=0 WHERE id=?').run(u.id);
    L.audit(c.db, u.id, 'login', '', c.ip);
    const csrf = startSession(c, u.id);
    return { user: L.userPrivate(c.db, u), csrf };
  }, { auth: false, limit: { name: 'login', max: 10, windowMs: 60e3, by: 'ip' } }),

  route('POST', '/api/auth/logout', (c) => {
    if (c.session) prep(c.db, 'DELETE FROM sessions WHERE id=?').run(c.session.sid);
    c.setCookie(sec.sessionCookie(c.cfg, '', 0));
    return { ok: true };
  }, { auth: false }),

  route('GET', '/api/me', (c) => {
    if (!c.user) return { user: null, csrf: null, unread_notifications: 0, unread_messages: 0 };
    const un = prep(c.db, 'SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read=0').get(c.user.id).n;
    const um = prep(c.db, `SELECT COUNT(*) n FROM messages m JOIN thread_members tm ON tm.thread_id=m.thread_id AND tm.user_id=?
                           WHERE m.sender_id<>? AND m.id>tm.last_read_id`).get(c.user.id, c.user.id).n;
    return { user: L.userPrivate(c.db, c.user), csrf: c.session.csrf, unread_notifications: un, unread_messages: um };
  }, { auth: false }),

  route('PATCH', '/api/me', (c) => {
    const b = V.obj(c.body);
    const f = {
      name: V.str(b, 'name', { min: 2, max: 60, optional: true }),
      headline: V.str(b, 'headline', { min: 0, max: 120, optional: true }),
      country: V.str(b, 'country', { min: 0, max: 56, optional: true }),
      hourly_rate_cents: V.int(b, 'hourly_rate_cents', { min: 100, max: 1000000, optional: true, nullable: true }),
      is_freelancer: V.bool(b, 'is_freelancer', { optional: true }),
    };
    const skills = V.skills(b, 'skills', { max: 10 });
    tx(c.db, () => {
      for (const [k, v] of Object.entries(f)) {
        if (v === undefined) continue;
        // Column names come from the fixed object above, never from user input.
        prep(c.db, `UPDATE users SET ${k}=? WHERE id=?`).run(typeof v === 'boolean' ? +v : v, c.user.id);
      }
      if (skills) {
        prep(c.db, 'DELETE FROM user_skills WHERE user_id=?').run(c.user.id);
        for (const s of skills) prep(c.db, 'INSERT INTO user_skills(user_id,skill) VALUES(?,?)').run(c.user.id, s);
      }
    });
    return { user: L.userPrivate(c.db, getUser(c.db, c.user.id)) };
  }),

  route('POST', '/api/auth/change-password', async (c) => {
    const b = V.obj(c.body);
    const current = V.str(b, 'current_password', { min: 1, max: 128, trim: false });
    const next = V.password(b, 'new_password', { email: c.user.email });
    if (!(await sec.verifyPassword(current, c.user.pw_hash))) {
      throw new HttpError(403, 'invalid_credentials', 'Current password is incorrect', { current_password: 'Incorrect' });
    }
    const hash = await sec.hashPassword(next);
    tx(c.db, () => {
      prep(c.db, 'UPDATE users SET pw_hash=? WHERE id=?').run(hash, c.user.id);
      prep(c.db, 'DELETE FROM sessions WHERE user_id=? AND id<>?').run(c.user.id, c.session.sid);
    });
    L.audit(c.db, c.user.id, 'password_changed', '', c.ip);
    return { ok: true };
  }, { limit: { name: 'pw', max: 5, windowMs: 3600e3, by: 'user' } }),

  // Privacy: export everything we hold about the signed-in user.
  route('GET', '/api/me/export', (c) => {
    const id = c.user.id;
    const all = (sql, ...a) => prep(c.db, sql).all(...a);
    return {
      exported_at: new Date().toISOString(),
      profile: L.userPrivate(c.db, c.user),
      projects: all('SELECT id,title,description,category,pay_type,min_cents,max_cents,status,created_at FROM projects WHERE owner_id=?', id),
      bids: all('SELECT id,project_id,amount_cents,days,proposal,status,created_at FROM bids WHERE bidder_id=?', id),
      contracts: all('SELECT id,project_id,employer_id,freelancer_id,title,status,created_at FROM contracts WHERE employer_id=? OR freelancer_id=?', id, id),
      ledger: all('SELECT tx_id,account,amount_cents,kind,created_at FROM ledger WHERE account=?', L.walletAccount(id)),
      messages: all('SELECT m.id,m.thread_id,m.sender_id,m.body,m.created_at FROM messages m JOIN thread_members tm ON tm.thread_id=m.thread_id WHERE tm.user_id=?', id),
      contest_entries: all('SELECT id,contest_id,title,notes,file_name,created_at FROM contest_entries WHERE user_id=?', id),
      saved_projects: all('SELECT sp.project_id,p.title FROM saved_projects sp JOIN projects p ON p.id=sp.project_id WHERE sp.user_id=?', id),
      milestones: all('SELECT m.id,m.contract_id,m.name,m.amount_cents,m.status FROM milestones m JOIN contracts c ON c.id=m.contract_id WHERE c.employer_id=? OR c.freelancer_id=?', id, id),
      audit_log: all('SELECT action,detail,ip,created_at FROM audit_log WHERE user_id=? ORDER BY id', id),
      notifications: all('SELECT body,read,created_at FROM notifications WHERE user_id=?', id),
    };
  }, { limit: { name: 'export', max: 5, windowMs: 3600e3, by: 'user' } }),

  // Privacy: delete (anonymise) the account. Financial history stays in the ledger under an anonymous id.
  route('DELETE', '/api/me', async (c) => {
    const b = V.obj(c.body);
    const pw = V.str(b, 'password', { min: 1, max: 128, trim: false });
    if (!(await sec.verifyPassword(pw, c.user.pw_hash))) {
      throw new HttpError(403, 'invalid_credentials', 'Password is incorrect', { password: 'Incorrect' });
    }
    const id = c.user.id;
    const fileKeys = [];
    tx(c.db, () => {
      if (L.balance(c.db, L.walletAccount(id)) !== 0) throw new HttpError(409, 'balance_not_empty', 'Withdraw your wallet balance before deleting your account');
      if (prep(c.db, "SELECT 1 FROM contracts WHERE (employer_id=? OR freelancer_id=?) AND status='active'").get(id, id)) {
        throw new HttpError(409, 'active_contracts', 'Finish or complete your active contracts before deleting your account');
      }
      // Pending bids on the user's open projects can no longer be accepted, so reject them rather than leave them dangling.
      prep(c.db, "UPDATE bids SET status='rejected' WHERE status='pending' AND project_id IN (SELECT id FROM projects WHERE owner_id=? AND status='open')").run(id);
      // Blank the user's free text. Rows stay so contracts and the ledger keep their references.
      prep(c.db, "UPDATE projects SET status=CASE WHEN status='open' THEN 'closed' ELSE status END, title='Removed project', description='This content was removed by its author.' WHERE owner_id=?").run(id);
      prep(c.db, 'DELETE FROM project_skills WHERE project_id IN (SELECT id FROM projects WHERE owner_id=?)').run(id);
      prep(c.db, "UPDATE bids SET status=CASE WHEN status='pending' THEN 'withdrawn' ELSE status END, proposal='Removed by author' WHERE bidder_id=?").run(id);
      for (const e of prep(c.db, 'SELECT file_key FROM contest_entries WHERE user_id=?').all(id)) fileKeys.push(e.file_key);
      prep(c.db, 'DELETE FROM contest_entries WHERE user_id=?').run(id);
      prep(c.db, 'DELETE FROM user_skills WHERE user_id=?').run(id);
      prep(c.db, 'DELETE FROM saved_projects WHERE user_id=?').run(id);
      prep(c.db, 'DELETE FROM notifications WHERE user_id=?').run(id);
      prep(c.db, 'DELETE FROM sessions WHERE user_id=?').run(id);
      prep(c.db, `UPDATE users SET email=?, name='Deleted user', headline='', country='', hourly_rate_cents=NULL,
                  is_freelancer=0, pw_hash='!', deleted_at=? WHERE id=?`).run(`deleted+${crypto.randomBytes(12).toString('hex')}@invalid.local`, now(), id);
      L.audit(c.db, id, 'account_deleted', '', c.ip);
      prep(c.db, "UPDATE audit_log SET ip='' WHERE user_id=?").run(id); // personal data: keep the event, drop the address
    });
    c.deleteUploads(fileKeys);
    c.setCookie(sec.sessionCookie(c.cfg, '', 0));
    return { ok: true };
  }, { limit: { name: 'delete', max: 3, windowMs: 3600e3, by: 'user' } }),
];
