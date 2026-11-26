'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const sec = require('../server/security');
const { V, Q } = require('../server/validate');
const { load } = require('../server/config');
const database = require('../server/db');
const L = require('../server/lib');
const { HttpError } = require('../server/errors');

const fails = (fn, field) => assert.throws(fn, (e) => e instanceof HttpError && e.status === 400 && (!field || (e.fields && field in e.fields)));

test('password hashing: round trip, wrong password, malformed hash', async () => {
  const h = await sec.hashPassword('correct-horse-battery');
  assert.match(h, /^scrypt\$16384\$8\$1\$/);
  assert.equal(await sec.verifyPassword('correct-horse-battery', h), true);
  assert.equal(await sec.verifyPassword('wrong-horse-battery', h), false);
  assert.equal(await sec.verifyPassword('x', '!'), false);
  assert.equal(await sec.verifyPassword('x', 'scrypt$1$2'), false);
  assert.notEqual(await sec.hashPassword('correct-horse-battery'), h, 'salts must differ');
});

test('rate limiter enforces a sliding window', () => {
  const rl = new sec.RateLimiter();
  assert.equal(rl.take('k', 2, 1000, 0).ok, true);
  assert.equal(rl.take('k', 2, 1000, 100).ok, true);
  const blocked = rl.take('k', 2, 1000, 200);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfter >= 1);
  assert.equal(rl.take('k', 2, 1000, 1001).ok, true, 'window slides');
  assert.equal(rl.take('other', 2, 1000, 200).ok, true, 'keys are independent');
});

test('rate limiter bounds memory', () => {
  const rl = new sec.RateLimiter(10);
  for (let i = 0; i < 100; i++) rl.take('k' + i, 5, 1000, i);
  assert.ok(rl.hits.size <= 10);
});

test('client IP honours trusted proxy hops only', () => {
  const req = { socket: { remoteAddress: '10.0.0.1' }, headers: { 'x-forwarded-for': '6.6.6.6, 1.2.3.4' } };
  assert.equal(sec.clientIp(req, 0), '10.0.0.1', 'spoofable header ignored by default');
  assert.equal(sec.clientIp(req, 1), '1.2.3.4');
  assert.equal(sec.clientIp(req, 2), '6.6.6.6');
  assert.equal(sec.clientIp(req, 5), '10.0.0.1');
});

test('cookie parsing ignores duplicates and junk', () => {
  const c = sec.parseCookies('a=1; b=2; a=3; junk');
  assert.equal(c.a, '1');
  assert.equal(c.b, '2');
  assert.equal(c.junk, undefined);
});

test('validators: strings', () => {
  assert.equal(V.str({ a: '  hi  ' }, 'a'), 'hi');
  fails(() => V.str({}, 'a'), 'a');
  fails(() => V.str({ a: 5 }, 'a'), 'a');
  fails(() => V.str({ a: 'x\u0000y' }, 'a'), 'a');
  fails(() => V.str({ a: 'line1\nline2' }, 'a'), 'a');
  assert.equal(V.str({ a: 'line1\nline2' }, 'a', { multiline: true }), 'line1\nline2');
  fails(() => V.str({ a: 'x'.repeat(201) }, 'a'), 'a');
  assert.equal(V.str({}, 'a', { optional: true }), undefined);
});

test('validators: email and password', () => {
  assert.equal(V.email({ e: ' Ana@Example.COM ' }, 'e'), 'ana@example.com');
  for (const bad of ['nope', 'a@b', 'a b@c.com', '@x.com']) fails(() => V.email({ e: bad }, 'e'), 'e');
  fails(() => V.password({ p: 'short' }, 'p'), 'p');
  fails(() => V.password({ p: 'aaaaaaaaaaaa' }, 'p'), 'p');
  fails(() => V.password({ p: 'password1234' }, 'p'), 'p');
  fails(() => V.password({ p: 'ana@example.com' }, 'p', { email: 'ana@example.com' }), 'p');
  assert.equal(V.password({ p: 'correct-horse-battery' }, 'p'), 'correct-horse-battery');
});

test('validators: integers, enums, skills', () => {
  assert.equal(V.int({ n: 5 }, 'n', { min: 1, max: 10 }), 5);
  for (const bad of ['5', 5.5, NaN, null, 11, 0]) fails(() => V.int({ n: bad }, 'n', { min: 1, max: 10 }), 'n');
  fails(() => V.oneOf({ x: 'c' }, 'x', ['a', 'b']), 'x');
  assert.deepEqual(V.skills({ s: ['React', 'react', ' Node.js '] }, 's'), ['React', 'Node.js']);
  fails(() => V.skills({ s: ['<script>'] }, 's'), 's');
  fails(() => V.skills({ s: Array(11).fill('a') }, 's'), 's');
  fails(() => V.obj([]));
  fails(() => V.obj(null));
});

test('query helpers reject malformed input', () => {
  assert.equal(Q.int({}, 'p', { def: 1 }), 1);
  assert.equal(Q.int({ p: '3' }, 'p', { def: 1 }), 3);
  fails(() => Q.int({ p: '-1' }, 'p', {}), 'p');
  fails(() => Q.int({ p: '1e3' }, 'p', {}), 'p');
  fails(() => Q.oneOf({ s: 'evil; DROP TABLE' }, 's', ['new']), 's');
});

test('config: production refuses unsafe settings', () => {
  assert.throws(() => load({ NODE_ENV: 'production', COOKIE_SECURE: 'false' }), /COOKIE_SECURE/);
  assert.throws(() => load({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'stub' }), /stub/);
  assert.throws(() => load({ PAYMENT_PROVIDER: 'nope' }), /Unknown PAYMENT_PROVIDER/);
  assert.throws(() => load({ PLATFORM_FEE_BPS: '9999' }), /PLATFORM_FEE_BPS/);
  const cfg = load({ NODE_ENV: 'production' });
  assert.equal(cfg.cookieSecure, true);
  assert.equal(cfg.paymentProvider, '');
});

function freshDb() {
  const db = database.open(':memory:');
  database.migrate(db, path.join(__dirname, '..', 'server', 'migrations'));
  return db;
}

test('migrations are idempotent', () => {
  const db = freshDb();
  database.migrate(db, path.join(__dirname, '..', 'server', 'migrations'));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM schema_migrations').get().n, 5);
});

test('ledger: unbalanced posts rejected, rows immutable', () => {
  const db = freshDb();
  assert.throws(() => L.postLedger(db, [{ account: 'a', amount: 5, kind: 'x' }]), /unbalanced/);
  L.postLedger(db, [{ account: 'a', amount: 5, kind: 'x' }, { account: 'b', amount: -5, kind: 'y' }]);
  assert.equal(L.balance(db, 'a'), 5);
  assert.throws(() => db.prepare('UPDATE ledger SET amount_cents=99').run(), /append-only/);
  assert.throws(() => db.prepare('DELETE FROM ledger').run(), /append-only/);
});

test('schema constraints reject bad data', () => {
  const db = freshDb();
  db.prepare("INSERT INTO users(email,name,pw_hash,created_at) VALUES('a@b.co','A','x',1)").run();
  assert.throws(() => db.prepare("INSERT INTO users(email,name,pw_hash,created_at) VALUES('A@B.CO','A','x',1)").run(), /UNIQUE/, 'email unique, case-insensitive');
  assert.throws(() => db.prepare("INSERT INTO projects(owner_id,title,description,category,pay_type,min_cents,max_cents,created_at) VALUES(1,'short','d','c','fixed',5,1,1)").run());
  assert.throws(() => db.prepare("INSERT INTO ledger(tx_id,account,amount_cents,kind,created_at) VALUES('t','a',0,'k',1)").run(), /CHECK/);
  assert.throws(() => db.prepare("INSERT INTO sessions(id,user_id,csrf,created_at,expires_at) VALUES('s',999,'c',1,2)").run(), /FOREIGN KEY/);
});
