'use strict';
// Dependency-free static checks. Run: npm run check
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

const root = path.resolve(__dirname, '..');
const problems = [];
const walk = (d, out = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', 'data', '.git'].includes(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
};
const files = walk(root);
const rel = (f) => path.relative(root, f);

// 1. Every JS file parses.
for (const f of files.filter((x) => x.endsWith('.js'))) {
  const r = cp.spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) problems.push(`syntax error in ${rel(f)}: ${r.stderr.split('\n')[0]}`);
}

// 2. Front end: no innerHTML/outerHTML/document.write/eval (XSS surface), no inline handlers or inline scripts.
const FE_BAD = [[/\.(innerHTML|outerHTML)\s*[=+]/, 'innerHTML/outerHTML assignment'], [/document\.write\s*\(/, 'document.write'], [/\beval\s*\(/, 'eval'], [/new Function\s*\(/, 'new Function']];
for (const f of files.filter((x) => x.startsWith(path.join(root, 'public')) && x.endsWith('.js'))) {
  const src = fs.readFileSync(f, 'utf8');
  for (const [re, label] of FE_BAD) if (re.test(src)) problems.push(`${rel(f)} uses ${label}`);
}
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
if (/\son[a-z]+\s*=/.test(html)) problems.push('public/index.html has inline event handlers (blocked by CSP)');
if (/<script(?![^>]*\ssrc=)[^>]*>/.test(html)) problems.push('public/index.html has an inline script (blocked by CSP)');

// 3. Server: SQL built only from constants. Flag template literals that interpolate request data into prepare().
for (const f of files.filter((x) => x.startsWith(path.join(root, 'server')) && x.endsWith('.js'))) {
  const src = fs.readFileSync(f, 'utf8');
  if (/\b(c\.(query|body|params)|req\.(url|headers))[^;\n]*\$\{/.test(src) && /prep\(|prepare\(/.test(src)) {
    // heuristic only: review manually if this fires
    for (const m of src.matchAll(/prep\([^)]*`[^`]*\$\{[^}]*(c\.(query|body|params)|req\.)[^}]*\}/g)) problems.push(`possible SQL interpolation of request data in ${rel(f)}: ${m[0].slice(0, 80)}`);
  }
}

// 4. No secrets committed: obvious key shapes, and .env must not exist in the tree.
const SECRET = /(AKIA[0-9A-Z]{16}|-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----|sk_live_[0-9a-zA-Z]{10,}|xox[abp]-[0-9A-Za-z-]{10,}|ghp_[0-9A-Za-z]{30,})/;
for (const f of files) {
  if (/\.(png|ico|db|sqlite)$/.test(f)) continue;
  if (path.basename(f) === '.env') problems.push(`${rel(f)} must not be committed`);
  if (SECRET.test(fs.readFileSync(f, 'utf8'))) problems.push(`possible secret in ${rel(f)}`);
}

// 5. Migrations: sequential names, no destructive statements (additive only).
const mig = path.join(root, 'server', 'migrations');
const migFiles = fs.readdirSync(mig).filter((f) => f.endsWith('.sql')).sort();
migFiles.forEach((f, i) => {
  if (!f.startsWith(String(i + 1).padStart(3, '0') + '_')) problems.push(`migration ${f} is out of sequence`);
  if (i > 0 && /\b(DROP\s+(TABLE|COLUMN|INDEX)|DELETE\s+FROM|TRUNCATE)\b/i.test(fs.readFileSync(path.join(mig, f), 'utf8'))) problems.push(`migration ${f} contains a destructive statement; get explicit approval`);
});

if (problems.length) {
  console.error('Static checks FAILED:\n - ' + problems.join('\n - '));
  process.exit(1);
}
console.log(`Static checks passed (${files.filter((x) => x.endsWith('.js')).length} JS files, ${migFiles.length} migration(s)).`);
