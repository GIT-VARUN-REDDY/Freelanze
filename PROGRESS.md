# Freelanze: progress log

Last updated: 2026-11-25

## Starting point (inspection findings)

The only existing code was a single-file front-end prototype (`docs/prototype-original.html`, 869 lines). No backend, database, tests, CI or deployment config existed.

| # | Severity | Finding |
|---|----------|---------|
| F1 | Critical | All money logic (wallet, escrow, fees, milestone release) ran in browser memory and could be edited from dev tools. Nothing persisted. |
| F2 | Critical | No real authentication or authorization. "Sign in" only changed a label. |
| F3 | High | 34 `innerHTML` sinks protected only by a hand-written `esc()` helper. Inline `<script>`/`<style>` made a strict CSP impossible. |
| F4 | High | No server-side validation, rate limiting, CSRF protection or security headers (no server existed). |
| F5 | Medium | Simulated behaviour presented as real: auto-replies in chat, fake "Online" badges, invented "bids" counts, fake sample users. |
| F6 | Medium | Hash-only routing and no meta description, canonical, robots or sitemap, so poor SEO. |
| F7 | Medium | Accessibility gaps: modal had no focus management or labelled dialog, clickable cards were not real links/buttons, no skip link. |
| F8 | Medium | Pricing page promised bid limits and fees that nothing enforced. |
| F9 | Low | No tests, CI, Docker, docs, backups, health checks or logging. |

## Decisions

- **Zero npm dependencies.** Node 22 built-ins only: `node:http`, `node:sqlite`, `node:crypto`, `node:test`, `node:zlib`. Smaller supply-chain surface, nothing to patch. Trade-off: `node:sqlite` is flagged experimental in Node 22, so it is isolated behind `server/db.js` and the schema is plain portable SQL for a later move to PostgreSQL.
- **Money as integer cents** in an append-only double-entry ledger (SQL triggers block UPDATE/DELETE). Wallet and escrow balances are derived from it, never stored.
- **Sessions:** opaque random tokens, only the SHA-256 stored in the DB, HttpOnly + SameSite=Lax cookie (`__Host-` prefix and Secure in production), per-session CSRF token, Origin check, JSON-only bodies.
- **Passwords:** scrypt (N=16384, r=8, p=1), per-user salt, account lockout after 5 failures for 15 minutes.
- **Payments:** no real payment provider can be integrated or verified in this environment. Deposits and withdrawals are gated behind `PAYMENT_PROVIDER`. `stub` moves no real money, is refused in production unless explicitly forced, and the UI says "test mode". Default is disabled (HTTP 501).
- **Routing:** moved from hash routes to real paths with server fallback, so each page has its own URL, title and description.
- **Not built (explicitly out of scope, tracked in the audit):** reviews, contest creation and winner selection, hourly time tracking, disputes, paid memberships, email verification and password reset (needs an email provider), admin tools.

## Plan (priority order)

1. [x] Backend: schema, auth, sessions, validation, security headers, rate limiting
2. [x] Backend: marketplace APIs, ledger, escrow, messaging, uploads, account export/delete
3. [x] Tests for all of the above, run for real
4. [x] Front end wired to the API, XSS-safe, a11y and SEO fixes
5. [x] CI, Docker, backup script, docs (Docker build and CI never run: no daemon, no runner here)
6. [x] Independent final audit and GO/NO-GO: see `docs/AUDIT.md`. Verdict NO-GO for real money

## Completed

- [x] Inspection and findings (above)
- [x] Everything in the plan, plus fixes for 10 of the 12 independent audit findings

## Pending

- Real payment provider, disputes/refunds, email verification and password reset
- Run Docker build and CI; external monitoring
- Findings 3 (data surviving deletion), 6 (enumeration) and 11 (user lookup) are open
- Cancel-contract button in the UI (API exists)

## Test and build results (real runs, 2026-11-25)

- `npm run check`: passed (29 JS files, 1 migration)
- `npm test`: 99/99 passed
- `node scripts/e2e.js`: 14/14 steps, 0 browser console/network problems
- Benchmark, backup/restore and production-boot results: `docs/AUDIT.md`
- Disclosure: `test/helpers.js` was overwritten by mistake and reconstructed, not restored
