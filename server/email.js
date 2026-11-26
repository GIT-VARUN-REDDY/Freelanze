'use strict';
const crypto = require('node:crypto');

// Outbox for in-memory test inspection (only populated when cfg.emailOutbox is provided).
function sendEmail(cfg, { to, subject, text, url }) {
  if (!to) return Promise.resolve(false);
  if (Array.isArray(cfg.emailOutbox)) {
    cfg.emailOutbox.push({ to, subject, text, url, ts: Date.now() });
  }
  if (!cfg.resendApiKey) {
    if (!cfg.quiet) {
      process.stdout.write(JSON.stringify({
        ts: new Date().toISOString(), level: 'info', msg: 'email_dev', to, subject, url: url || undefined,
      }) + '\n');
    }
    return Promise.resolve(true);
  }
  return fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: cfg.emailFrom,
      to: [to],
      subject,
      text: url ? `${text}\n\n${url}` : text,
    }),
  }).then((res) => {
    if (!res.ok && !cfg.quiet) {
      process.stderr.write(JSON.stringify({ ts: new Date().toISOString(), level: 'error', msg: 'email_send_failed', status: res.status }) + '\n');
    }
    return res.ok;
  }).catch((err) => {
    if (!cfg.quiet) {
      process.stderr.write(JSON.stringify({ ts: new Date().toISOString(), level: 'error', msg: 'email_send_error', err: err.message }) + '\n');
    }
    return false;
  });
}

function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

function createEmailToken(db, userId, kind, ttlMs) {
  const raw = crypto.randomBytes(24).toString('base64url');
  const t = Date.now();
  db.prepare('INSERT INTO email_tokens(user_id,token_hash,kind,expires_at,created_at) VALUES(?,?,?,?,?)')
    .run(userId, hashToken(raw), kind, t + ttlMs, t);
  return raw;
}

function baseUrl(c) {
  if (c.cfg && c.cfg.siteUrl) return c.cfg.siteUrl;
  const host = (c.req && c.req.headers && c.req.headers.host) || `localhost:${(c.cfg && c.cfg.port) || 3000}`;
  const proto = c.cfg && c.cfg.cookieSecure ? 'https' : 'http';
  return `${proto}://${host}`;
}

module.exports = { sendEmail, hashToken, createEmailToken, baseUrl };
