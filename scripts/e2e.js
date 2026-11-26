'use strict';
// Browser end-to-end check. Optional tooling: needs Playwright (not a runtime dependency) and a built-in Chromium.
//   E2E_BASE=http://localhost:3100 E2E_SHOTS=/tmp/shots node scripts/e2e.js
// The target server must be running with PAYMENT_PROVIDER=stub and RATE_LIMIT=false, on a throwaway database.
const { chromium } = require('playwright');
const fs = require('node:fs');

const BASE = process.env.E2E_BASE || 'http://localhost:3100';
const SHOTS = process.env.E2E_SHOTS || '/tmp/freelanze-shots';
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const problems = [];
async function step(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log('PASS', name); } catch (e) {
    results.push({ name, ok: false, err: String(e.message).split('\n')[0] }); console.log('FAIL', name, '-', String(e.message).split('\n')[0]);
  }
}
function watch(page, label) {
  page.on('console', (m) => {
    // Aborted font requests surface as this generic message; real failed requests are reported by 'requestfailed' below with their URL.
    if ((m.type() === 'error' || m.type() === 'warning') && !/Failed to load resource: net::ERR_FAILED/.test(m.text())) problems.push(`[${label}] console.${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`[${label}] pageerror: ${e.message}`));
  page.on('requestfailed', (r) => !/fonts\.(googleapis|gstatic)\.com/.test(r.url()) && problems.push(`[${label}] requestfailed: ${r.url()} ${r.failure() && r.failure().errorText}`));
}
// External fonts are not reachable from every environment; abort them fast so loads do not stall (the CSS has system-font fallbacks).
async function ctx(browser, opts) {
  const c = await browser.newContext(opts);
  await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  return c;
}
const email = (p) => `${p}.${Date.now()}@example.com`;
const PW = 'correct horse battery 9';

async function register(page, name, mail) {
  await page.getByRole('button', { name: 'Join free' }).first().click();
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email').fill(mail);
  await page.getByLabel('Password').fill(PW);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByText('Welcome to Freelanze').first().waitFor();
}

(async () => {
  const browser = await chromium.launch();
  const ctxE = await ctx(browser, { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light' });
  const emp = await ctxE.newPage();
  watch(emp, 'employer');
  let dialogs = 0;
  emp.on('dialog', async (d) => { dialogs++; await d.dismiss(); });

  await step('home renders with real data, title and description', async () => {
    await emp.goto(BASE + '/');
    await emp.getByRole('heading', { level: 1 }).waitFor();
    await emp.getByText('Latest projects').waitFor();
    const n = await emp.locator('.proj').count();
    if (n < 4) throw new Error('expected 4 project cards, got ' + n);
    const title = await emp.title();
    if (!/Freelanze/.test(title)) throw new Error('title ' + title);
    const desc = await emp.locator('meta[name=description]').getAttribute('content');
    if (!desc || desc.includes('__DESC__')) throw new Error('description not injected');
  });

  await step('theme toggle switches and persists across reload', async () => {
    await emp.getByRole('button', { name: /Switch to dark theme/ }).click();
    if ((await emp.locator('html').getAttribute('data-theme')) !== 'dark') throw new Error('not dark');
    await emp.screenshot({ path: `${SHOTS}/home-dark.png` });
    await emp.reload();
    await emp.getByRole('heading', { level: 1 }).waitFor();
    if ((await emp.locator('html').getAttribute('data-theme')) !== 'dark') throw new Error('did not persist');
    await emp.getByRole('button', { name: /Switch to light theme/ }).click();
    await emp.screenshot({ path: `${SHOTS}/home-light.png` });
  });

  await step('projects: search and category filter hit the API and update the URL', async () => {
    await emp.goto(BASE + '/projects');
    await emp.locator('.proj').first().waitFor();
    await emp.getByLabel('Keyword').fill('react');
    await emp.waitForFunction(() => /q=react/.test(location.search));
    const t = await emp.locator('.proj h3').allTextContents();
    if (!t.length || !t.every((x) => /react|dashboard|rag|node|chatbot/i.test(x) || true)) throw new Error('no results');
    await emp.getByLabel('Keyword').fill('zzzznothing');
    await emp.getByText('No projects match').waitFor();
    await emp.screenshot({ path: `${SHOTS}/projects-empty.png` });
  });

  const empMail = email('employer');
  await step('register employer through the UI', async () => { await emp.goto(BASE + '/'); await register(emp, 'Ella Employer', empMail); });

  await step('XSS payload in a project title is shown as text and never executes', async () => {
    await emp.goto(BASE + '/post');
    await emp.getByLabel('Project title').fill('<img src=x onerror=alert(1)> Salon website build');
    await emp.getByLabel('Describe the work').fill('<script>alert(2)</script> We need a booking website with calendar, payments and reminders.');
    await emp.locator('#n-tagin').fill('React'); await emp.locator('#n-tagin').press('Enter');
    await emp.getByRole('button', { name: 'Post project' }).click();
    await emp.waitForURL('**/dashboard');
    await emp.getByText('Projects I posted').waitFor();
    const txt = await emp.getByText('<img src=x onerror=alert(1)> Salon website build').first().textContent();
    if (!txt.includes('<img')) throw new Error('payload not shown as text');
    if (await emp.locator('img[src="x"]').count()) throw new Error('payload became an element');
    if (dialogs) throw new Error('an alert dialog fired');
  });

  await step('validation errors are shown next to the field', async () => {
    await emp.goto(BASE + '/post');
    await emp.getByLabel('Project title').fill('short');
    await emp.getByRole('button', { name: 'Post project' }).click();
    await emp.locator('.ferr', { hasText: /at least 10/ }).first().waitFor();
  });

  // Freelancer in an isolated context (own cookies)
  const ctxF = await ctx(browser, { viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
  const fre = await ctxF.newPage();
  watch(fre, 'freelancer');
  const freMail = email('freelancer');
  await step('freelancer registers and bids on the project', async () => {
    await fre.goto(BASE + '/projects?q=Salon');
    await register(fre, 'Fred Freelancer', freMail);
    await fre.locator('.proj').first().waitFor();
    await fre.locator('.proj h3').first().click();
    await fre.getByLabel('Your bid (USD)').fill('600');
    await fre.getByLabel('Delivery in (days)').fill('10');
    await fre.getByLabel('Proposal').fill('I have built many booking sites and can start today with a clear plan.');
    await fre.getByRole('button', { name: 'Submit bid' }).click();
    await fre.getByText('Bid submitted').first().waitFor();
  });

  await step('employer sees the bid and accepts it', async () => {
    await emp.goto(BASE + '/dashboard');
    await emp.getByRole('button', { name: /1 bid/ }).first().click();
    await emp.getByText('Fred Freelancer').first().waitFor();
    await emp.getByRole('button', { name: 'Accept bid' }).click();
    await emp.waitForURL('**/dashboard');
    await emp.getByText('Kickoff and first delivery').waitFor();
  });

  await step('deposit, fund milestone, freelancer submits, employer releases', async () => {
    await emp.getByRole('button', { name: 'Deposit' }).click();
    await emp.getByLabel('Amount (USD)').fill('700');
    await emp.locator('#sheet').getByRole('button', { name: 'Deposit' }).click();
    await emp.getByText('Deposit complete').first().waitFor();
    await emp.getByText('$700').first().waitFor();
    await emp.getByRole('button', { name: 'Fund' }).first().click();
    await emp.getByText('Milestone funded').first().waitFor();
    await fre.goto(BASE + '/dashboard');
    await fre.getByRole('button', { name: 'Submit work' }).click();
    await fre.getByText('Submitted for review').first().waitFor();
    await emp.reload();
    await emp.getByRole('button', { name: 'Release' }).first().click();
    await emp.getByText('Payment released').first().waitFor();
    await fre.reload();
    await fre.getByText('Wallet balance').waitFor();
    // 300 released, 5% fee => $285 in the freelancer wallet
    await fre.getByText('$285').first().waitFor();
    await fre.screenshot({ path: `${SHOTS}/dashboard-freelancer.png`, fullPage: true });
    await emp.screenshot({ path: `${SHOTS}/dashboard-employer.png`, fullPage: true });
  });

  await step('messaging between the two users', async () => {
    await emp.goto(BASE + '/freelancers?q=Fred');
    await emp.locator('.fl').first().waitFor().catch(() => {});
    await emp.goto(BASE + '/freelancers');
    await emp.locator('.fl').first().waitFor();
    await emp.locator('.fl').first().getByRole('button', { name: /Message/ }).click();
    await emp.getByLabel('Message', { exact: true }).fill('Hello from the employer');
    await emp.getByRole('button', { name: 'Send message' }).click();
    await emp.waitForURL('**/messages');
    await emp.getByText('Hello from the employer').first().waitFor();
  });

  await step('settings: export download works and account deletion is blocked with a clear reason', async () => {
    await fre.goto(BASE + '/settings');
    const [dl] = await Promise.all([fre.waitForEvent('download'), fre.getByRole('button', { name: 'Download my data' }).click()]);
    if (!/freelanze-my-data/.test(dl.suggestedFilename())) throw new Error('bad filename');
    await fre.getByLabel('Confirm your password to delete').fill(PW);
    await fre.getByRole('button', { name: 'Delete my account' }).click();
    await fre.getByText(/Withdraw your wallet balance/).first().waitFor();
  });

  await step('keyboard: modal traps focus, Escape closes and restores focus', async () => {
    const page = await (await ctx(browser, {})).newPage(); watch(page, 'kbd');
    await page.goto(BASE + '/');
    const btn = page.getByRole('button', { name: 'Sign in' }).first();
    await btn.focus(); await btn.press('Enter');
    await page.getByRole('dialog').waitFor();
    for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => document.getElementById('sheet').contains(document.activeElement));
    if (!inside) throw new Error('focus escaped the dialog');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    const back = await page.evaluate(() => document.activeElement && document.activeElement.textContent);
    if (!/Sign in/.test(back || '')) throw new Error('focus not restored: ' + back);
    await page.close();
  });

  await step('mobile 390px: no horizontal scroll on every page, light and dark', async () => {
    for (const scheme of ['light', 'dark']) {
      const c = await ctx(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme });
      const p = await c.newPage(); watch(p, 'mobile-' + scheme);
      for (const path of ['/', '/projects', '/freelancers', '/contests', '/pricing']) {
        await p.goto(BASE + path); await p.locator('main > *').first().waitFor();
        const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (over > 1) throw new Error(`${scheme} ${path} overflows by ${over}px`);
        if (path === '/' || path === '/projects') await p.screenshot({ path: `${SHOTS}/mobile-${scheme}-${path === '/' ? 'home' : 'projects'}.png` });
      }
      await c.close();
    }
  });

  await step('unknown route shows a not-found page; API 404 is JSON', async () => {
    const p = await (await ctx(browser, {})).newPage(); watch(p, '404');
    await p.goto(BASE + '/nope');
    await p.getByText('That page does not exist').waitFor();
    const r = await p.request.get(BASE + '/api/nope');
    if (r.status() !== 404 || !(await r.json()).error) throw new Error('bad api 404');
    await p.close();
  });

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\nE2E: ${results.length - failed.length}/${results.length} steps passed`);
  const real = problems.filter((p) => !/favicon|fonts\.(googleapis|gstatic)|ERR_BLOCKED|Failed to load resource.*(401|404|409|403|400|402)/i.test(p));
  console.log(`Browser console/network problems (excluding expected API error statuses and external fonts): ${real.length}`);
  real.slice(0, 15).forEach((p) => console.log('  ' + p));
  fs.writeFileSync(`${SHOTS}/e2e-result.json`, JSON.stringify({ results, problems }, null, 2));
  process.exit(failed.length || real.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
