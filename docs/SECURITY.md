# Security notes

## Controls in place (each is covered by a test unless marked)

| Area | Control |
|---|---|
| Passwords | scrypt (N=16384, r=8, p=1), per-user salt, 10 to 128 characters, common-password and repeated-character rejection; constant-work login for unknown emails |
| Sessions | 256-bit random token, only its SHA-256 stored; HttpOnly, SameSite=Lax cookie; `__Host-` prefix and Secure in production; 7-day expiry; other sessions revoked on password change |
| CSRF | per-session token required on every write, plus Origin check; JSON-only bodies |
| Brute force | 5 failed logins locks the account 15 minutes; per-IP limits on login (10/min), register (5/hour) and a global 300/min; per-user limits on money, bids, posts, messages, uploads |
| Authorization | every object lookup is scoped to the signed-in user (employer/freelancer/member checks); foreign objects return 404, not 403 |
| Injection | all SQL is parameterised; the only interpolated SQL fragments are fixed whitelists (sort keys, column names). `LIKE` wildcards are escaped. Verified with hostile search strings |
| XSS | UI builds the DOM with `textContent` (no `innerHTML`); CSP `script-src 'self'` with no inline scripts; verified in a real browser with `<img onerror>` payloads. `npm run check` fails the build if `innerHTML` appears |
| Headers | CSP, X-Content-Type-Options, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, COOP/CORP, HSTS in production |
| Money | integer cents, append-only double-entry ledger enforced by triggers, state machine on milestones, serialised `BEGIN IMMEDIATE` transactions, `Idempotency-Key` on money endpoints; concurrency tests show double release and overdraw are impossible |
| Uploads | magic-byte check (PNG, JPEG, WebP, PDF only), 1.5 MB cap, server-generated file names, `0600` permissions, owner-only download as `attachment` with `nosniff` |
| Input | strict type and range validation on every field; 32 KB body limit (3 MB on upload); unknown JSON fields ignored, so mass assignment is not possible (tested) |
| Privacy | data export (`GET /api/me/export`), account deletion that blanks personal text and anonymises the profile; no tracking or analytics |
| Config | production refuses `COOKIE_SECURE=false` and the stub payment provider; no secrets in the repo (`npm run check` scans) |
| Supply chain | zero runtime dependencies |

## Known gaps and trade-offs (do not ignore)

1. **No email verification or password reset.** A user who forgets their password is locked out for good, and emails are unverified.
2. **No real payment provider.** Nobody should deposit real money until one is integrated, reconciled against its reports, and legally reviewed (money transmission, KYC, tax). The stub is refused in production.
3. **No dispute process.** Escrow can only be released by the client. A freelancer with a funded milestone has no recourse if the client never releases.
4. **Account lockout can be abused** to lock someone else out for 15 minutes. The per-IP login limit reduces, but does not remove, this.
5. **CSP allows `style-src 'unsafe-inline'`** because the page uses inline `style` attributes. Scripts are strict; styles are not.
6. **In-memory rate limiter**: resets on restart, not shared between instances, and depends on `TRUST_PROXY_HOPS` being correct.
7. **Messages are not end-to-end encrypted** and remain visible to the other party after an account is deleted (shown as "Deleted user"). Contract titles and the ledger are kept for accounting.
8. **No malware scanning** of uploads beyond type sniffing; PDFs can carry active content, so they are served only as downloads.
9. **No admin or moderation tools**, no abuse reporting, no audit log viewer (the table exists).
10. **`node:sqlite` is experimental** in Node 22 and could change between Node releases; pin the Node version.
11. **External fonts** (Google Fonts) leak visitor IPs to a third party.
12. **No penetration test** has been performed; the checks above are the author's own tests plus an independent code review.

## Reporting

Report vulnerabilities privately to the site owner; do not open public issues for them.
