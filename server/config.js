'use strict';
const path = require('node:path');

const bool = (v, d) => (v === undefined || v === '' ? d : ['1', 'true', 'yes'].includes(String(v).toLowerCase()));
const int = (v, d) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};

function load(env = process.env, overrides = {}) {
  const root = path.resolve(__dirname, '..');
  const prod = env.NODE_ENV === 'production';
  const cfg = {
    prod,
    port: int(env.PORT, 3000),
    host: env.HOST || '0.0.0.0',
    dbPath: env.DB_PATH || path.join(root, 'data', 'freelanze.db'),
    uploadDir: env.UPLOAD_DIR || path.join(root, 'data', 'uploads'),
    publicDir: path.join(root, 'public'),
    migrationsDir: path.join(__dirname, 'migrations'),
    sessionTtlMs: int(env.SESSION_TTL_HOURS, 168) * 3600e3,
    cookieSecure: bool(env.COOKIE_SECURE, prod),
    trustProxyHops: int(env.TRUST_PROXY_HOPS, 0),
    allowedOrigins: (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
    feeBps: int(env.PLATFORM_FEE_BPS, 500),
    paymentProvider: env.PAYMENT_PROVIDER || '',
    allowStubInProd: bool(env.ALLOW_STUB_PAYMENTS, false),
    rateLimit: bool(env.RATE_LIMIT, true),
    quiet: bool(env.QUIET_LOGS, false),
    siteUrl: (env.SITE_URL || '').replace(/\/+$/, ''),
    resendApiKey: env.RESEND_API_KEY || '',
    emailFrom: env.EMAIL_FROM || 'Freelanze <onboarding@resend.dev>',
    adminEmails: (env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    freeBidsPerMonth: 8,
    ...overrides,
  };
  if (cfg.feeBps < 0 || cfg.feeBps > 3000) throw new Error('PLATFORM_FEE_BPS must be between 0 and 3000');
  if (!['', 'stub'].includes(cfg.paymentProvider)) throw new Error('Unknown PAYMENT_PROVIDER: ' + cfg.paymentProvider);
  if (cfg.prod) {
    if (!cfg.cookieSecure) throw new Error('COOKIE_SECURE must be true in production');
    if (cfg.paymentProvider === 'stub' && !cfg.allowStubInProd) {
      throw new Error('PAYMENT_PROVIDER=stub moves no real money and is refused in production (set ALLOW_STUB_PAYMENTS=1 to override)');
    }
  }
  return cfg;
}

module.exports = { load };
