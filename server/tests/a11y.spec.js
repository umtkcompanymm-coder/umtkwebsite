// ═══════════════════════════════════════════════════════════════════════
//  axe-core accessibility regression — the five public pages
//  Run:  cd server && npm run test:a11y        (API server must be up on :3001)
//
//  Guards against silently reintroduced a11y regressions (heading-order,
//  color-contrast, labels, landmarks, …) on the customer-facing site.
//  Every page is expected to be CLEAN — any axe violation fails the run,
//  with the rule id + impact + offending selectors printed for the fix.
// ═══════════════════════════════════════════════════════════════════════
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const PAGES = ['/', '/properties', '/contact', '/login'];

// per-page: a selector that must be present before the scan (async content)
const PAGE_READY = {
  '/': 'h1', // hero H1 — static pre-render, present immediately
  '/properties': 'h1',
  '/contact': '#inq-name',
  '/login': '#login-username',
};

// Auto-discover one real property detail page (needs seeded data — the CI workflow runs npm run seed)
let detailPath = null;

test.beforeAll(async ({ request }) => {
  const res = await request.get('/api/public/properties?limit=1');
  const data = await res.json();
  const id = data?.items?.[0]?.id;
  detailPath = id ? `/properties/${id}` : null;
});

test('API server is reachable', async ({ request }) => {
  const res = await request.get('/api/public/settings');
  expect(res.ok(), 'GET /api/public/settings must succeed — is the API server up on :3001?').toBeTruthy();
});

for (const path of PAGES) {
  test(`a11y — ${path}`, async ({ page }) => {
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 160)); });
    page.on('pageerror', (e) => consoleErrors.push(String(e).slice(0, 160)));

    await page.goto(path, { waitUntil: 'networkidle', timeout: 45_000 });
    await page.waitForSelector(PAGE_READY[path], { timeout: 20_000 });
    await page.waitForTimeout(300); // React state commits settle

    const results = await new AxeBuilder({ page }).analyze();
    const v = results.violations;

    // ❌ readable failure — rule + impact + the exact nodes to fix
    expect(v, formatViolations(path, v, consoleErrors)).toEqual([]);
  });
}

test('a11y — property detail page', async ({ page }) => {
  test.skip(!detailPath, 'no active property found — property detail page skipped (seed data first)');
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => consoleErrors.push(String(e).slice(0, 160)));

  await page.goto(detailPath, { waitUntil: 'networkidle', timeout: 45_000 });
  await page.waitForSelector('h1', { timeout: 20_000 });
  await page.waitForTimeout(300);

  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations, formatViolations(detailPath, results.violations, consoleErrors)).toEqual([]);
});

function formatViolations(url, violations, consoleErrors) {
  if (!violations.length && !consoleErrors.length) return '';
  const lines = [`Accessibility regression on ${url}`];
  if (consoleErrors.length) {
    lines.push(`  console errors (${consoleErrors.length}):`);
    for (const e of consoleErrors.slice(0, 5)) lines.push(`    • ${e}`);
  }
  for (const v of violations) {
    lines.push(`  ❌ ${v.id} (${v.impact}) — ${v.help}`);
    for (const node of v.nodes.slice(0, 5)) {
      lines.push(`     • ${node.target.join(' ')} — ${(node.failureSummary || '').replace(/\n/g, ' ').slice(0, 160)}`);
    }
    if (v.nodes.length > 5) lines.push(`     … +${v.nodes.length - 5} more`);
  }
  return lines.join('\n');
}
