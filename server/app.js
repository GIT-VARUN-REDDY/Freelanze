'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { HttpError } = require('./errors');
const sec = require('./security');
const database = require('./db');
const { load } = require('./config');

const ROUTES = [
  ...require('./routes/auth'),
  ...require('./routes/market'),
  ...require('./routes/money'),
  ...require('./routes/social'),
  ...require('./routes/admin'),
  ...require('./routes/growth'),
];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};
const PAGES = {
  '/': ['Freelanze: hire freelancers and find work', 'Post a project, compare bids and pay per milestone with escrow. Find freelancers for web, design, writing, data and more.'],
  '/projects': ['Browse projects | Freelanze', 'Browse open freelance projects by category, budget and skill, then send a bid.'],
  '/freelancers': ['Find freelancers | Freelanze', 'Search freelancers by skill, country, rating and hourly rate.'],
  '/contests': ['Contests | Freelanze', 'Enter open design, writing and naming contests, or see what clients are asking for.'],
  '/post': ['Post a project | Freelanze', 'Describe your project, set a budget and start receiving bids from freelancers.'],
  '/dashboard': ['Your workspace | Freelanze', 'Your bids, contracts, milestones and wallet in one place.'],
  '/messages': ['Messages | Freelanze', 'Conversations with clients and freelancers.'],
  '/pricing': ['Memberships | Freelanze', 'Freelanze membership plans and how fees and escrow work.'],
  '/settings': ['Settings and privacy | Freelanze', 'Manage your profile, password and personal data.'],
  '/terms': ['Terms & Escrow Rules | Freelanze', 'Freelanze terms of service, milestone escrow rules, disputes and fee disclosures.'],
  '/privacy': ['Privacy Policy | Freelanze', 'How Freelanze handles your account, messages and payment records.'],
  '/verify': ['Verify Email | Freelanze', 'Verify your Freelanze email address.'],
  '/reset-password': ['Reset Password | Freelanze', 'Set a new password for your Freelanze account.'],
  '/admin': ['Admin Dispute Resolution | Freelanze', 'Founder and admin dispute resolution queue.'],
  '/packages': ['Service Packages | Freelanze', 'Browse fixed-price, ready-to-hire freelancer packages backed by escrow.'],
};
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com', "img-src 'self' data:", "connect-src 'self'", "frame-ancestors 'none'",
  "base-uri 'none'", "form-action 'self'", "object-src 'none'",
].join('; ');

function entry(buf, type) {
  const gz = /^(text\/|application\/xml|image\/svg)/.test(type) ? zlib.gzipSync(buf, { level: 9 }) : null;
  return { buf, gz, type, etag: `"${crypto.createHash('sha1').update(buf).digest('base64url')}"` };
}

// Reads public/ into memory. index.html is a template: one pre-rendered copy per page with its own title and description.
function loadStatic(dir) {
  const files = new Map();
  const pages = new Map();
  (function walk(d, rel) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p, `${rel}${e.name}/`); continue; }
      const type = MIME[path.extname(e.name)];
      if (!type) continue;
      const buf = fs.readFileSync(p);
      if (`${rel}${e.name}` === 'index.html') {
        const html = buf.toString('utf8');
        for (const [url, [title, desc]] of Object.entries(PAGES)) {
          pages.set(url, entry(Buffer.from(html.replaceAll('__TITLE__', title).replaceAll('__DESC__', desc)), type));
        }
        pages.set('404', entry(Buffer.from(html.replaceAll('__TITLE__', 'Page not found | Freelanze').replaceAll('__DESC__', 'This page does not exist.')), type));
        continue;
      }
      files.set(`/${rel}${e.name}`, entry(buf, type));
    }
  })(dir, '');
  return { files, pages };
}

function securityHeaders(res, cfg) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.removeHeader('X-Powered-By');
  if (cfg.cookieSecure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (declared > limit) return reject(new HttpError(413, 'payload_too_large', 'Request body is too large'));
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (ch) => {
      if (done) return;
      size += ch.length;
      if (size > limit) {
        done = true;
        chunks.length = 0;
        reject(new HttpError(413, 'payload_too_large', 'Request body is too large'));
        return;
      }
      chunks.push(ch);
    });
    req.on('end', () => { if (!done) resolve(Buffer.concat(chunks)); });
    req.on('error', (e) => { if (!done) reject(e); });
  });
}

function createApp(overrides = {}) {
  const cfg = overrides.__cfg || load(process.env, overrides);
  const db = database.open(cfg.dbPath);
  database.migrate(db, cfg.migrationsDir);
  fs.mkdirSync(cfg.uploadDir, { recursive: true });
  const { files, pages } = loadStatic(cfg.publicDir);
  const limiter = new sec.RateLimiter();
  const log = (o) => { if (!cfg.quiet) process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), ...o }) + '\n'); };

  const cleanup = () => {
    const t = Date.now();
    db.prepare('DELETE FROM sessions WHERE expires_at<?').run(t);
    db.prepare('DELETE FROM email_tokens WHERE expires_at<?').run(t);
    db.prepare('DELETE FROM idempotency WHERE created_at<?').run(t - 24 * 3600e3);
    limiter.sweep(t);
  };
  cleanup();
  const timer = setInterval(() => { try { cleanup(); } catch (e) { log({ level: 'error', msg: 'cleanup failed', err: e.message }); } }, 3600e3);
  timer.unref();

  function send(res, status, body, headers = {}) {
    res.writeHead(status, { 'Content-Length': Buffer.byteLength(body), ...headers });
    res.end(body);
  }
  function sendJson(res, status, data, extra = {}) {
    send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
  }

  function serveStatic(req, res, pathname) {
    const readOnly = req.method === 'GET' || req.method === 'HEAD';
    let f = pages.get(pathname) || files.get(pathname);
    let status = 200;
    // Unknown page-like URLs (no file extension) get the app shell with a real 404 status so the UI can explain it.
    if (!f && readOnly && !path.extname(pathname) && pages.get('404')) { f = pages.get('404'); status = 404; }
    if (!f || !readOnly) {
      return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    }
    const headers = { 'Content-Type': f.type, ETag: f.etag, 'Cache-Control': status === 404 ? 'no-store' : 'no-cache', Vary: 'Accept-Encoding' };
    if (status === 200 && req.headers['if-none-match'] === f.etag) { res.writeHead(304, headers); return res.end(); }
    const gz = f.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const body = gz ? f.gz : f.buf;
    if (gz) headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = body.length;
    res.writeHead(status, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  function sitemap() {
    const urls = ['/', '/projects', '/freelancers', '/contests', '/pricing'];
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      urls.map((u) => `  <url><loc>${cfg.siteUrl}${u === '/' ? '' : u}</loc></url>`).join('\n') + '\n</urlset>\n';
  }

  function originOk(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
      const o = new URL(origin);
      return o.host === req.headers.host || cfg.allowedOrigins.includes(o.origin);
    } catch { return false; }
  }

  function loadSession(req) {
    const token = sec.parseCookies(req.headers.cookie)[sec.cookieName(cfg)];
    if (!token || token.length > 128) return null;
    return db.prepare(`SELECT s.id AS sid, s.csrf, u.* FROM sessions s JOIN users u ON u.id=s.user_id
                       WHERE s.id=? AND s.expires_at>? AND u.deleted_at IS NULL`).get(sec.sha256(token), Date.now()) || null;
  }

  async function api(req, res, url, ctxLog) {
    const ip = sec.clientIp(req, cfg.trustProxyHops);
    const pathname = url.pathname;
    if (cfg.rateLimit) {
      const r = limiter.take(`ip:${sec.ipKey(ip)}`, 300, 60e3);
      if (!r.ok) throw Object.assign(new HttpError(429, 'rate_limited', 'Too many requests. Slow down and try again shortly.'), { retryAfter: r.retryAfter });
    }
    let route = null;
    let params = null;
    let pathMatched = false;
    for (const r of ROUTES) {
      const m = r.re.exec(pathname);
      if (!m) continue;
      pathMatched = true;
      if (r.method === req.method) { route = r; params = m.groups || {}; break; }
    }
    if (!route) throw pathMatched ? new HttpError(405, 'method_not_allowed', 'Method not allowed') : new HttpError(404, 'not_found', 'Not found');

    const session = loadSession(req);
    const user = session || null;
    if (user) ctxLog.uid = user.id;
    if (route.auth && !user) throw new HttpError(401, 'unauthenticated', 'Please sign in to continue');

    const mutating = req.method !== 'GET' && req.method !== 'HEAD';
    if (mutating) {
      if (!originOk(req)) throw new HttpError(403, 'bad_origin', 'Cross-origin request blocked');
      // Sign-in and sign-up carry no session secret to protect; Origin is still checked. This also avoids stale-tab bad_csrf on login.
      if (session && !(pathname === '/api/auth/login' || pathname === '/api/auth/register') && !sec.safeEqual(req.headers['x-csrf-token'] || '', session.csrf)) {
        throw new HttpError(403, 'bad_csrf', 'Your session check failed. Refresh the page and try again.');
      }
    }
    if (cfg.rateLimit && route.limit) {
      const who = route.limit.by === 'user' && user ? `u${user.id}` : sec.ipKey(ip);
      const r = limiter.take(`${route.limit.name}:${who}`, route.limit.max, route.limit.windowMs);
      if (!r.ok) throw Object.assign(new HttpError(429, 'rate_limited', 'Too many attempts. Please wait and try again.'), { retryAfter: r.retryAfter });
    }

    let body = {};
    if (mutating) {
      const buf = await readBody(req, route.bodyLimit);
      if (buf.length) {
        if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'unsupported_media_type', 'Send JSON with Content-Type: application/json');
        try { body = JSON.parse(buf.toString('utf8')); } catch { throw new HttpError(400, 'bad_json', 'Request body is not valid JSON'); }
      }
    }

    const cookies = [];
    const c = {
      req, res, db, cfg, user, session, ip, params, path: pathname, body,
      query: Object.fromEntries(url.searchParams),
      setCookie: (v) => cookies.push(v),
      deleteUploads: (keys) => keys.forEach((k) => fs.rmSync(path.join(cfg.uploadDir, path.basename(k)), { force: true })),
    };
    const out = await route.handler(c);
    const extra = cookies.length ? { 'Set-Cookie': cookies } : {};
    if (out && out.__raw) return send(res, out.status, out.body, { ...out.headers, ...extra });
    if (out && out.__status) return sendJson(res, out.__status, out.data, extra);
    return sendJson(res, 200, out, extra);
  }

  async function handle(req, res) {
    const started = process.hrtime.bigint();
    const id = crypto.randomBytes(6).toString('hex');
    const ctxLog = { uid: null };
    let pathname = '';
    res.setHeader('X-Request-Id', id);
    securityHeaders(res, cfg);
    res.on('finish', () => {
      log({ level: res.statusCode >= 500 ? 'error' : 'info', id, method: req.method, path: pathname, status: res.statusCode, ms: Number(process.hrtime.bigint() - started) / 1e6 | 0, uid: ctxLog.uid });
    });
    try {
      let url;
      try {
        url = new URL(req.url, 'http://localhost');
        pathname = decodeURIComponent(url.pathname);
      } catch { throw new HttpError(400, 'bad_request', 'Bad request'); }
      if (pathname.startsWith('/api/')) return await api(req, res, url, ctxLog);
      if (pathname === '/healthz') return sendJson(res, 200, { status: 'ok' });
      if (pathname === '/readyz') { db.prepare('SELECT 1').get(); return sendJson(res, 200, { status: 'ready' }); }
      if (pathname === '/sitemap.xml' && cfg.siteUrl) return send(res, 200, sitemap(), { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
      if (pathname === '/robots.txt' && cfg.siteUrl) {
        const base = files.get('/robots.txt');
        return send(res, 200, `${base ? base.buf.toString('utf8').trimEnd() : 'User-agent: *'}\nSitemap: ${cfg.siteUrl}/sitemap.xml\n`, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
      }
      return serveStatic(req, res, pathname);
    } catch (e) {
      if (res.headersSent) { res.destroy(); return; }
      const headers = {};
      if (e.retryAfter) headers['Retry-After'] = String(e.retryAfter);
      if (e instanceof HttpError) {
        if (e.status === 413) headers.Connection = 'close';
        return sendJson(res, e.status, { error: { code: e.code, message: e.message, fields: e.fields } }, headers);
      }
      if (e && /UNIQUE constraint failed/.test(e.message || '')) {
        return sendJson(res, 409, { error: { code: 'conflict', message: 'That already exists' } });
      }
      log({ level: 'error', id, msg: 'unhandled error', err: e && e.message, stack: e && e.stack });
      return sendJson(res, 500, { error: { code: 'internal_error', message: 'Something went wrong on our side', requestId: id } });
    }
  }

  const server = http.createServer({ maxHeaderSize: 16 * 1024 }, (req, res) => { handle(req, res); });
  server.requestTimeout = 30e3;
  server.headersTimeout = 15e3;
  server.keepAliveTimeout = 5e3;
  server.maxRequestsPerSocket = 1000;

  return {
    server, db, cfg,
    close: () => new Promise((resolve) => {
      clearInterval(timer);
      server.close(() => { try { db.close(); } catch { /* already closed */ } resolve(); });
      server.closeIdleConnections();
    }),
  };
}

module.exports = { createApp, PAGES };
