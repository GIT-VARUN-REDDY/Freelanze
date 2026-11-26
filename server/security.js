'use strict';
const crypto = require('node:crypto');
const util = require('node:util');

const scrypt = util.promisify(crypto.scrypt);
const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;
const MAXMEM = 64 * 1024 * 1024;

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = await scrypt(pw, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return ['scrypt', N, R, P, salt.toString('base64'), h.toString('base64')].join('$');
}

async function verifyPassword(pw, stored) {
  try {
    const [alg, n, r, p, s, h] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const salt = Buffer.from(s, 'base64');
    const expected = Buffer.from(h, 'base64');
    if (!salt.length || !expected.length) return false;
    const got = await scrypt(pw, salt, expected.length, { N: +n, r: +r, p: +p, maxmem: MAXMEM });
    return got.length === expected.length && crypto.timingSafeEqual(got, expected);
  } catch {
    return false;
  }
}

// Verifying against this keeps login timing similar for unknown emails.
const DUMMY_HASH = ['scrypt', N, R, P, crypto.randomBytes(16).toString('base64'), crypto.randomBytes(KEYLEN).toString('base64')].join('$');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function parseCookies(header) {
  const out = Object.create(null);
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (k && !(k in out)) out[k] = part.slice(i + 1).trim();
  }
  return out;
}

// IPv6 clients can rotate through a whole /64 at no cost, so rate-limit keys use the /64 prefix.
function ipKey(ip) {
  if (!ip || !ip.includes(':') || ip.startsWith('::ffff:')) return ip;
  const parts = ip.split(':');
  if (ip.includes('::')) {
    const [a, b] = ip.split('::');
    const head = a ? a.split(':') : [], tail = b ? b.split(':') : [];
    return head.concat(Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), tail).slice(0, 4).join(':') + '::/64';
  }
  return parts.slice(0, 4).join(':') + '::/64';
}

function clientIp(req, hops) {
  const sock = req.socket.remoteAddress || '';
  if (!hops) return sock;
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  const idx = xff.length - hops;
  return (idx >= 0 ? xff[idx] : sock) || sock;
}

// Sliding-window limiter, in memory (single instance). See docs/OPERATIONS.md for the multi-instance note.
class RateLimiter {
  constructor(maxKeys = 50000) {
    this.hits = new Map();
    this.maxKeys = maxKeys;
  }
  take(key, max, windowMs, nowMs = Date.now()) {
    let arr = this.hits.get(key);
    if (!arr) {
      if (this.hits.size >= this.maxKeys) this.sweep(nowMs, windowMs);
      // Still full: evict the oldest-inserted keys (Map keeps insertion order) rather than resetting everyone's counters.
      if (this.hits.size >= this.maxKeys) {
        let drop = Math.ceil(this.maxKeys / 10);
        for (const k of this.hits.keys()) { this.hits.delete(k); if (--drop <= 0) break; }
      }
      arr = [];
      this.hits.set(key, arr);
    }
    const cutoff = nowMs - windowMs;
    while (arr.length && arr[0] <= cutoff) arr.shift();
    if (arr.length >= max) return { ok: false, retryAfter: Math.max(1, Math.ceil((arr[0] + windowMs - nowMs) / 1000)) };
    arr.push(nowMs);
    return { ok: true, retryAfter: 0 };
  }
  sweep(nowMs = Date.now(), windowMs = 3600e3) {
    for (const [k, arr] of this.hits) {
      if (!arr.length || arr[arr.length - 1] <= nowMs - windowMs) this.hits.delete(k);
    }
  }
}

function cookieName(cfg) {
  return cfg.cookieSecure ? '__Host-fz_sid' : 'fz_sid';
}

function createSession(db, cfg, userId, req, ip) {
  const token = randomToken(32);
  const csrf = randomToken(18);
  const now = Date.now();
  db.prepare('INSERT INTO sessions(id,user_id,csrf,created_at,expires_at,ip,ua) VALUES(?,?,?,?,?,?,?)').run(
    sha256(token), userId, csrf, now, now + cfg.sessionTtlMs, String(ip).slice(0, 64), String(req.headers['user-agent'] || '').slice(0, 200),
  );
  return { token, csrf };
}

function sessionCookie(cfg, token, maxAgeMs) {
  const parts = [`${cookieName(cfg)}=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${Math.floor(maxAgeMs / 1000)}`];
  if (cfg.cookieSecure) parts.push('Secure');
  return parts.join('; ');
}

module.exports = {
  hashPassword, verifyPassword, DUMMY_HASH, sha256, randomToken, safeEqual, parseCookies, clientIp, ipKey,
  RateLimiter, cookieName, createSession, sessionCookie,
};
