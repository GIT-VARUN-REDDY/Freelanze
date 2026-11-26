# Freelanze: final audit

Date: 2026-11-25. Scope: the full-stack app in this repository (zero npm dependencies, Node 22, SQLite).
Every number below comes from a command that was actually run in the build sandbox. Nothing was deployed.

## Verdict: NO-GO for real money. Conditional GO for a staging or demo deployment (test-mode payments).

The ledger core is sound and verified. The blockers are missing product pieces and unverified deployment, not known defects.

## Verification actually performed

| Check | Result |
|---|---|
| `npm run check` (syntax, structure) | passed, 29 JS files, 1 migration |
| `npm test` (node:test) | 99/99 passed, about 10 s |
| Browser E2E (`scripts/e2e.js`, Playwright, Chromium) | 14/14 steps, 0 console/network problems, light and dark, 390 px mobile |
| Money fuzz by the independent auditor | 2,112 randomized, partly concurrent operations: ledger sum 0, no negative wallet, escrow equals milestone states, no double payment |
| Backup and restore rehearsal | counts identical, ledger sum 0, `integrity_check` ok, backup mode 600 |
| Production boot | HSTS and CSP present; stub payments refused; `COOKIE_SECURE=false` refused; second boot idempotent |
| **Not verified** | Docker image build (no daemon here); the GitHub Actions workflow (never run); behaviour behind a real reverse proxy and TLS; any real payment provider |

## Performance (2 CPUs, client and server on the same machine, 20,014 projects, concurrency 50, 6 s per endpoint, 0 errors)

| Endpoint | req/s | p50 | p95 |
|---|---|---|---|
| Static page | 3,203 | 12.9 ms | n/a |
| `/api/meta` | 7,281 | 5.5 ms | n/a |
| `/api/projects` page 1 | 999 | 47.6 ms | 76.3 ms |
| `/api/projects` category + keyword | 293 | 172.5 ms | 206.2 ms |
| `/api/projects` page 500 | 616 | 80.8 ms | n/a |
| `/api/freelancers` | 2,876 | 15.9 ms | n/a |

RSS about 212 MB. The keyword search is a `LIKE` scan; SQLite FTS5 is the first thing to add if it matters. These figures are single-machine and are not a capacity guarantee.

## Issues discovered and fixed

Regression findings during the build (F1 to F7, covered by `test/regression.test.js`): withdrawal minimum edge, lockout race on failed logins, absurd amount limits, message read-state and polling, idempotency fingerprint ignoring the body, self-dealing "jobs done" farming, account deletion leaving data behind.

Independent audit findings, all re-tested in `test/audit-fixes.test.js`:

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | Medium | Deleted accounts used a predictable placeholder email that could be pre-registered to block deletion | Fixed: random placeholder, `@invalid.local` refused at sign-up |
| 2 | Medium | No way to cancel a contract; an unfunded one blocked deletion forever | Fixed: `POST /api/contracts/:id/cancel` (no funded work only). API only, no button in the UI yet |
| 4 | Low | Parallel guesses could beat the lockout | Fixed: lock re-checked after hashing |
| 5 | Low | Rate limiter reset all counters when full; IPv6 /64 rotation | Fixed: evicts oldest keys, IPv6 keyed by /64 |
| 6 | Low | Stale-tab `bad_csrf` on login; account enumeration | CSRF part fixed (Origin still checked). Enumeration remains |
| 7 | Low | Client could permanently miss an incoming message after sending | Fixed |
| 8 | Low | "Lowest rate" sorted unrated people first | Fixed |
| 9 | Low | Names accepted invisible and bidi characters | Fixed for single-line fields |
| 10 | Low | CI would fail (`npm audit` without lockfile); engines too loose; unpinned image | Fixed, but CI is still unrun |
| 12 | Low | Thread buttons had `role=listitem`; `<main>` was `aria-live` | Fixed |

## Remaining risks (not fixed)

1. No real payment provider, no payouts, no KYC. Money is test mode only. **Blocker for real money.**
2. No disputes, refunds or cancellation of funded work. **Blocker for real money.**
3. No email verification or password reset (needs an email provider).
4. Rate limiting and lockout state are in process memory; one instance only. Multiple instances need a shared store.
5. `node:sqlite` is experimental in Node 22. Single writer, single node. Plan a PostgreSQL move before scale.
6. Account enumeration via register (409) and locked-account (429) responses (finding 6, partial).
7. Contract titles, thread subjects, message bodies and milestone names survive account deletion (finding 3). Messages are the other party's record too. Disclose in the privacy policy or blank them.
8. Any signed-in user can message anyone by id (30/min limit) (finding 11).
9. Docker build and CI have never been run. `docs/OPERATIONS.md` covers the manual path.
10. `test/helpers.js` is a **reconstruction**: the original was overwritten by mistake and could not be restored. `test/api.test.js` passes against it, but it is not the original file.
11. Not built: reviews, contest creation and winner selection, time tracking, paid memberships, admin tools. The prototype showed some of these as simulations; the real app does not pretend.
12. No external monitoring, alerting or error tracking is wired up. Logs are JSON to stdout.

## Production readiness score

Test-mode / staging: about 70 / 100. Handling real money: about 35 / 100. These are judgement calls, not measurements.

## Deployment checklist (do not start until approved)

- [ ] Choose a payment provider; implement deposits, payouts, webhooks, signature checks, refunds and disputes
- [ ] Add email verification and password reset
- [ ] Build the Docker image and run the CI workflow; fix what fails
- [ ] Set `NODE_ENV=production`, `SITE_URL`, `TRUST_PROXY_HOPS`, a persistent `DB_PATH` and `UPLOAD_DIR` volume; leave `PAYMENT_PROVIDER` empty until a real one exists
- [ ] TLS at a reverse proxy; confirm `__Host-` cookie and HSTS work end to end
- [ ] Schedule `npm run backup`, copy backups off the host, rehearse a restore on the target
- [ ] Add uptime checks on `/healthz` and `/readyz`, log shipping and alerts
- [ ] Decide on FTS5 for keyword search and move rate limiting to a shared store if running more than one instance
- [ ] Privacy policy and terms matching the deletion behaviour above
- [ ] Re-run `npm test`, `npm run check`, `node scripts/e2e.js` on the release candidate

## Final recommendation

**NO-GO for production with real money.** GO for a private staging or demo deployment in test mode, subject to approval.
