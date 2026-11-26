'use strict';
// Seeds demo marketplace content. Idempotent, additive only, and refuses to run in production.
// Demo accounts get an unusable password hash ('!'), so nobody can sign in as them.
const { load } = require('../server/config');
const database = require('../server/db');

function seed(db) {
  if (db.prepare("SELECT COUNT(*) n FROM users WHERE email LIKE '%@demo.freelanze.invalid'").get().n > 0) return false;
  const now = Date.now();
  const user = db.prepare('INSERT INTO users(email,name,pw_hash,headline,country,hourly_rate_cents,is_freelancer,rating,review_count,jobs_done,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
  const skill = db.prepare('INSERT INTO user_skills(user_id,skill) VALUES(?,?)');
  const FL = [
    ['Priya Raman', 'Full-stack engineer, React and Node', 'India', 38, 4.9, 212, 236, ['React', 'Node.js', 'TypeScript', 'AWS']],
    ['Lucas Ferreira', 'Brand and logo designer', 'Portugal', 45, 4.9, 148, 171, ['Logo Design', 'Branding', 'Illustrator']],
    ['Amara Okafor', 'Data scientist, forecasting and NLP', 'Nigeria', 55, 4.8, 97, 104, ['Python', 'scikit-learn', 'LLM', 'SQL']],
    ['Jonas Weber', 'Technical translator, EN to DE', 'Germany', 32, 4.8, 301, 340, ['Translation', 'German', 'Technical Writing']],
    ['Mei Lin', 'Product designer for fintech', 'Singapore', 62, 5.0, 64, 71, ['Figma', 'UI Design', 'Prototyping']],
    ['Diego Alvarez', 'Flutter and iOS developer', 'Argentina', 48, 4.7, 119, 133, ['Flutter', 'SwiftUI', 'Firebase']],
    ['Sofia Marino', 'SEO strategist and content writer', 'Italy', 28, 4.6, 188, 205, ['SEO Writing', 'Google Ads', 'Analytics']],
    ['Kwame Mensah', 'Video editor and motion designer', 'Ghana', 30, 4.8, 132, 156, ['Premiere Pro', 'After Effects', 'Captions']],
    ['Hannah Cole', 'Executive virtual assistant', 'United States', 20, 4.9, 276, 289, ['Scheduling', 'Email Support', 'Google Workspace']],
    ['Arjun Mehta', 'Shopify and e-commerce developer', 'India', 26, 4.6, 164, 198, ['Shopify', 'Liquid', 'Web Performance']],
    ['Elena Petrova', 'Machine learning engineer', 'Serbia', 70, 4.9, 58, 63, ['LLM', 'Python', 'Vector Search', 'FastAPI']],
    ['Tom Gallagher', 'Backend engineer, payments', 'Ireland', 65, 4.8, 83, 92, ['Node.js', 'Stripe', 'Webhooks', 'PostgreSQL']],
  ];
  FL.forEach(([name, headline, country, rate, rating, reviews, jobs, skills], i) => {
    const id = Number(user.run(`freelancer${i + 1}@demo.freelanze.invalid`, name, '!', headline, country, rate * 100, 1, rating, reviews, jobs, now).lastInsertRowid);
    skills.forEach((s) => skill.run(id, s));
  });
  const CL = ['Northwind Freight|United States', 'PulseFit Studios|United Kingdom', 'Ember & Oak|Canada', 'Rostr HR|Australia', 'Lumen Optics|Germany', 'Harbor Grocers|United States', 'Terra Skincare|France', 'Bright Path Ventures|United States'];
  const clients = CL.map((s, i) => {
    const [name, country] = s.split('|');
    return Number(user.run(`client${i + 1}@demo.freelanze.invalid`, name, '!', '', country, null, 0, 4.7, 10, 0, now).lastInsertRowid);
  });
  const proj = db.prepare('INSERT INTO projects(owner_id,title,description,category,pay_type,min_cents,max_cents,deadline,created_at) VALUES(?,?,?,?,?,?,?,?,?)');
  const ps = db.prepare('INSERT INTO project_skills(project_id,skill) VALUES(?,?)');
  const P = [
    [0, 'Build a React dashboard for a logistics startup', 'We need a responsive admin dashboard showing live shipment status, route maps and delivery KPIs. REST API already exists. Looking for clean component architecture and TypeScript.', 'Web & Software', 'fixed', 1500, 3000, ['React', 'TypeScript', 'REST API', 'Charts']],
    [1, 'Flutter app for gym class booking', 'Members browse classes, book a spot, pay by card and get reminders. Admin web panel is out of scope. Design files are ready in Figma.', 'Mobile Apps', 'fixed', 2500, 5000, ['Flutter', 'Firebase', 'Stripe']],
    [2, 'Brand identity and logo set for a coffee roaster', 'Small-batch roaster launching in January. Need a primary logo, secondary mark, colour palette and packaging label template.', 'Design & Creative', 'fixed', 400, 900, ['Logo Design', 'Branding', 'Illustrator']],
    [3, 'Weekly SEO blog posts for a B2B SaaS', 'Four 1,500 word articles a month on HR software topics. Keyword briefs supplied. Must show real subject knowledge, not filler.', 'Writing & Content', 'hourly', 18, 30, ['SEO Writing', 'SaaS', 'Copywriting']],
    [4, 'Google Ads account audit and restructure', 'Spend is about $6k a month and returns are flat. Need an audit, a cleaner campaign structure and a 30 day optimisation plan.', 'Marketing & SEO', 'fixed', 300, 700, ['Google Ads', 'PPC', 'Analytics']],
    [5, 'Train a demand forecasting model on retail sales data', 'Three years of weekly SKU sales across 40 stores. Need a baseline and a gradient boosted model with backtests, plus a notebook we can rerun.', 'Data & AI', 'fixed', 2000, 4500, ['Python', 'scikit-learn', 'Time Series']],
    [6, 'Edit 12 short product videos for social', 'Raw footage is shot. Need vertical cuts with captions, light colour work and music. Brand guide provided. Delivery in two batches.', 'Video & Audio', 'fixed', 600, 1200, ['Premiere Pro', 'After Effects', 'Captions']],
    [7, 'Virtual assistant for inbox and calendar management', 'Twenty hours a week, mornings in US Eastern time. Triage email, schedule calls and prepare simple weekly reports for two founders.', 'Business & Admin', 'hourly', 8, 14, ['Email Support', 'Scheduling', 'Google Workspace']],
    [2, 'Shopify theme customisation and speed optimisation', 'Dawn-based theme with heavy apps. Mobile score is under 40. Need custom sections, image handling and cleanup of unused scripts.', 'Web & Software', 'fixed', 500, 1100, ['Shopify', 'Liquid', 'Web Performance']],
    [5, 'Node.js API integration with Stripe and Razorpay', 'Add subscription billing with both gateways to an existing Express app. Webhooks, retries and proper reconciliation reports are required.', 'Web & Software', 'hourly', 25, 45, ['Node.js', 'Stripe', 'Razorpay', 'Webhooks']],
    [1, 'UI design for a fintech onboarding flow in Figma', 'Mobile first KYC and account opening flow, about 14 screens, with a small component library and a clickable prototype.', 'Design & Creative', 'fixed', 900, 2000, ['Figma', 'UI Design', 'Prototyping']],
    [4, 'Translate product documentation from English to German', 'About 18,000 words of technical documentation for industrial sensors. Glossary available. Native German speaker with engineering background preferred.', 'Writing & Content', 'fixed', 350, 800, ['Translation', 'German', 'Technical Writing']],
    [0, 'Build a RAG chatbot over internal PDFs', 'Support team wants answers grounded in about 2,000 PDF manuals with citations. Needs evaluation set and a simple admin screen to re-index.', 'Data & AI', 'hourly', 40, 70, ['LLM', 'Python', 'Vector Search', 'FastAPI']],
    [3, 'iOS widget and Apple Watch companion for a habit tracker', 'Existing SwiftUI app. Add lock screen widgets, a Watch app with complications and HealthKit sync for step counts.', 'Mobile Apps', 'fixed', 1800, 3500, ['SwiftUI', 'WidgetKit', 'HealthKit']],
  ];
  P.forEach(([ci, title, desc, cat, type, lo, hi, skills], i) => {
    const id = Number(proj.run(clients[ci], title, desc, cat, type, lo * 100, hi * 100, 'Within 2 weeks', now - i * 5 * 3600e3).lastInsertRowid);
    skills.forEach((s) => ps.run(id, s));
  });
  const ct = db.prepare('INSERT INTO contests(title,category,description,prize_cents,ends_at,created_at) VALUES(?,?,?,?,?,?)');
  const day = 86400e3;
  [
    ['Logo for an urban beekeeping brand', 'Design', 'Modern, friendly mark that works small on jars and large on vans.', 350, 5],
    ['Name for a meal-planning app', 'Naming', 'Short, memorable, easy to spell, with a .com or .app available.', 200, 3],
    ['Packaging illustration for oat milk', 'Design', 'Hand-drawn feel, three colours max, readable on a shelf.', 500, 8],
    ['Tagline for an accounting platform', 'Writing', 'Under eight words, confident and plain, no jargon.', 150, 2],
    ['Mobile onboarding screens for a language app', 'Design', 'Four screens, friendly illustration, accessible contrast.', 700, 10],
    ['Product description rewrite for 10 items', 'Writing', 'Outdoor gear catalogue. Keep it specific and skip hype.', 250, 6],
  ].forEach(([t, c, d, prize, days]) => ct.run(t, c, d, prize * 100, now + days * day, now));
  return true;
}

module.exports = { seed };

if (require.main === module) {
  const cfg = load();
  if (cfg.prod) {
    process.stderr.write('Refusing to seed demo data in production.\n');
    process.exit(1);
  }
  const db = database.open(cfg.dbPath);
  database.migrate(db, cfg.migrationsDir);
  process.stdout.write(seed(db) ? 'Seeded demo data.\n' : 'Demo data already present, nothing to do.\n');
  db.close();
}
