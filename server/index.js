'use strict';
const { createApp } = require('./app');

const app = createApp();
const { cfg } = app;

app.server.listen(cfg.port, cfg.host, () => {
  process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level: 'info', msg: 'listening', port: cfg.port, env: cfg.prod ? 'production' : 'development', payments: cfg.paymentProvider || 'off' }) + '\n');
});

let stopping = false;
async function stop(signal) {
  if (stopping) return;
  stopping = true;
  process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level: 'info', msg: 'shutting down', signal }) + '\n');
  const force = setTimeout(() => process.exit(1), 10e3);
  force.unref();
  await app.close();
  process.exit(0);
}
process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGINT'));
process.on('unhandledRejection', (e) => {
  process.stderr.write(JSON.stringify({ level: 'error', msg: 'unhandledRejection', err: String(e && e.stack || e) }) + '\n');
});
process.on('uncaughtException', (e) => {
  process.stderr.write(JSON.stringify({ level: 'error', msg: 'uncaughtException', err: String(e && e.stack || e) }) + '\n');
  process.exit(1);
});
