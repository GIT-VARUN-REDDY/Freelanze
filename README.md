# Freelanze

A freelance marketplace: post projects, bid, hire, pay per milestone through escrow, message, and enter contests.
Node 22, SQLite, vanilla JavaScript. **No npm dependencies.**

> Status: a working application, **not yet cleared for handling real money**. See `docs/AUDIT.md` for the verdict
> and what is missing (real payment provider, email verification and password reset, disputes, reviews).

## Run it

```bash
cp .env.example .env        # edit if needed
npm run seed                # optional: demo projects, freelancers and contests (refused in production)
PAYMENT_PROVIDER=stub npm start   # stub = test-mode wallet, no real money
# open http://localhost:3000
```

Requires Node 22.9 or newer (uses built-in `node:sqlite`, which Node still labels experimental).

## Commands

| Command | What it does |
|---|---|
| `npm start` / `npm run dev` | Start the server (dev restarts on change) |
| `npm test` | 99 API, security, unit and regression tests (`node:test`), about 10 seconds |
| `npm run check` | Static checks: syntax, no `innerHTML`/inline scripts, no secrets, additive-only migrations |
| `npm run backup` | Verified online backup of the database |
| `node scripts/bench.js` | Load test and query plans on a generated dataset |
| `node scripts/e2e.js` | Browser end-to-end run (needs Playwright, optional) |

## Layout

```
server/          app.js (HTTP, security, routing), routes/, validate.js, security.js, db.js, migrations/
public/          index.html, app.js (UI), styles.css, theme.js
scripts/         seed, backup, check, bench, e2e
test/            api, auth, market, money, security, unit tests
docs/            OPERATIONS.md, SECURITY.md, AUDIT.md, prototype-original.html (the original single-file mock)
PROGRESS.md      what was found, decided and done
```

## How money works

Amounts are integer cents in an append-only double-entry ledger (database triggers reject UPDATE and DELETE; every
transaction sums to zero). A client funds a milestone from their wallet into `escrow:<id>`, the freelancer submits,
the client releases, the platform fee (default 5%) is booked to `platform:fees`, and the rest goes to the
freelancer's wallet. Balances are always computed from the ledger. Deposits and withdrawals need a payment provider;
only a no-money `stub` exists today.

## Configuration

All settings are environment variables, listed with comments in `.env.example`. There are no secrets to manage:
sessions are random tokens stored hashed in the database.
