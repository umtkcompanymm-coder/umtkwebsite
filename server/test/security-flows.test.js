// ============================================================
//  🔐 Security flows — unauthenticated access + API 404 contract
//  Run:  cd server && node --test test/security-flows.test.js
//  ⚠️ Dedicated test DB (realestate_test_<pid>) — production data untouched.
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setupTestDb, dropTestDb, startTestServer, stopTestServer, request } from './helpers.js';

let port;

before(async () => {
  await setupTestDb();
  port = await startTestServer();
});

after(async () => {
  await stopTestServer();
  await dropTestDb().catch(() => {});
});

describe('Security flows — unauthenticated API access', () => {
  for (const [method, path] of [
    ['GET', '/api/admin/users'],
    ['GET', '/api/system/health'],
    ['GET', '/api/reports/export-data'],
    ['POST', '/api/ai/integrity/repair'],
  ]) {
    it(`${method} ${path} → 401/403 (no session)`, async () => {
      const r = await request(port, path, { method });
      assert.ok([401, 403].includes(r.status), `expected 401/403, got ${r.status}`);
    });
  }
});

describe('Security flows — unknown API paths return JSON 404', () => {
  it('unknown /api/* path → 404 with a JSON body (no SPA HTML fallback)', async () => {
    const r = await request(port, '/api/unknown-route-xyz');
    assert.equal(r.status, 404);
    assert.equal(typeof r.body, 'object');
    assert.ok(r.body.error, 'JSON error body expected');
  });

  it('late-registered API routes still resolve (JSON 404 must be the LAST /api handler)', async () => {
    // regression guard: the catch-all was once mounted in the middle of the route list,
    // which made /api/public, /api/ai, /api/plots … all return 404.
    for (const p of ['/api/public/settings', '/api/testimonials', '/api/translations']) {
      const r = await request(port, p);
      assert.notEqual(r.status, 404, `${p} must not be shadowed by the JSON-404 catch-all`);
    }
  });

  it('unknown /api/* path does not leak the SPA index.html', async () => {
    const r = await request(port, '/api/does-not-exist/deep/path', { raw: true });
    assert.equal(r.status, 404);
    const text = Buffer.isBuffer(r.body) ? r.body.toString('utf8') : String(r.body || '');
    assert.ok(!/<!doctype html>/i.test(text), 'HTML fallback must not be served for /api');
  });
});
