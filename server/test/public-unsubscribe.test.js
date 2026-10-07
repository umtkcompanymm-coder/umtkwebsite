// ============================================================
// 🔐 M-3 — Alert unsubscribe must not be a plain GET mutation
//
//  · GET  /api/public/alerts/unsubscribe?token=… → confirmation HTML **only**
//    (no DB mutation — email scanners/prefetchers opening the link are harmless)
//  · POST /api/public/alerts/unsubscribe (form-urlencoded) → the actual change,
//    guarded by a 60-second **one-time** CSRF token embedded in the page
//  · replaying the CSRF token → 403 · unknown/expired subscription link → 404 page
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer,
  request, testDbUrl,
} from './helpers.js';

let port;
let dbc;

async function insertAlert(email, token) {
  const r = await dbc.query(
    `INSERT INTO property_alerts (email, token, active) VALUES ($1, $2, true) RETURNING id`,
    [email, token]
  );
  return r.rows[0].id;
}

async function alertRow(id) {
  const r = await dbc.query(`SELECT active, token FROM property_alerts WHERE id = $1`, [id]);
  return r.rows[0];
}

before(async () => {
  await setupTestDb();
  port = await startTestServer();
  dbc = new pg.Client({ connectionString: testDbUrl() });
  await dbc.connect();
});

after(async () => {
  await dbc.end().catch(() => {});
  await stopTestServer();
  await dropTestDb().catch(() => {});
});

describe('M-3 — alert unsubscribe is POST-only (GET renders confirmation)', () => {
  it('GET ?token → 200 HTML confirmation form, subscription untouched', async () => {
    const id = await insertAlert('m3-get@example.com', 'tok1111111111111111111111111111');
    const res = await fetch(`http://127.0.0.1:${port}/api/public/alerts/unsubscribe?token=tok1111111111111111111111111111`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/html/);
    const html = await res.text();
    assert.match(html, /<form method="POST"/, 'must render a POST form');
    assert.match(html, /name="token" value="tok1111111111111111111111111111"/);
    assert.match(html, /name="xcsrf" value="[0-9a-f]{48}"/, 'one-time CSRF token embedded');
    const row = await alertRow(id);
    assert.equal(row.active, true, 'GET must NOT unsubscribe');
  });

  it('GET with unknown/used token → 404 HTML (no form, no mutation)', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/public/alerts/unsubscribe?token=nonexistent0000000000000000000`);
    assert.equal(res.status, 404);
    const html = await res.text();
    assert.match(html, /text\/html|ရှာမတွ့|သွားပါပြီ|ရှာမတွ|/u);
    assert.doesNotMatch(html, /<form method="POST"/, 'error page must not offer a form');
  });

  it('POST without valid one-time CSRF → 403, subscription untouched', async () => {
    const id = await insertAlert('m3-nocsrf@example.com', 'tok2222222222222222222222222222');
    const r = await request(port, '/api/public/alerts/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      form: 'token=tok2222222222222222222222222222&xcsrf=deadbeef',
    });
    assert.equal(r.status, 403);
    const row = await alertRow(id);
    assert.equal(row.active, true);
  });

  it('POST with token + one-time CSRF → 200 done page, row deactivated, token cleared', async () => {
    const id = await insertAlert('m3-post@example.com', 'tok3333333333333333333333333333');
    const page = await fetch(`http://127.0.0.1:${port}/api/public/alerts/unsubscribe?token=tok3333333333333333333333333333`);
    const html = await page.text();
    const csrf = html.match(/name="xcsrf" value="([0-9a-f]{48})"/)?.[1];
    assert.ok(csrf, 'csrf token present on confirmation page');

    const r = await request(port, '/api/public/alerts/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      form: `token=tok3333333333333333333333333333&xcsrf=${csrf}`,
    });
    assert.equal(r.status, 200);
    assert.match(String(r.body), /ဖြုတ်ပြီးပါပြီ/, 'done page shown');

    const row = await alertRow(id);
    assert.equal(row.active, false, 'subscription deactivated');
    assert.equal(row.token, '', 'token cleared — link is single-use');
  });

  it('replaying the same one-time CSRF token → 403 (replay blocked)', async () => {
    const id = await insertAlert('m3-replay@example.com', 'tok4444444444444444444444444444');
    const page = await fetch(`http://127.0.0.1:${port}/api/public/alerts/unsubscribe?token=tok4444444444444444444444444444`);
    const csrf = (await page.text()).match(/name="xcsrf" value="([0-9a-f]{48})"/)?.[1];
    assert.ok(csrf);

    const first = await request(port, '/api/public/alerts/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      form: `token=tok4444444444444444444444444444&xcsrf=${csrf}`,
    });
    assert.equal(first.status, 200);

    // second subscription, same replayed csrf → must fail
    const id2 = await insertAlert('m3-replay2@example.com', 'tok4444444444444444444444444445');
    const second = await request(port, '/api/public/alerts/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      form: `token=tok4444444444444444444444444445&xcsrf=${csrf}`,
    });
    assert.equal(second.status, 403, 'one-time token cannot be reused');
    const row2 = await alertRow(id2);
    assert.equal(row2.active, true, 'replayed POST must not unsubscribe');
    assert.equal((await alertRow(id)).active, false);
  });

  it('browser-like client WITH re_csrf cookie → still works (csrf exemption correct)', async () => {
    // email client မဟုတ်သော (cookie-jar ရှိသော) browser — re_csrf cookie ရှိပြီးသား ဆိုပါစို့။
    // csrfProtect က double-submit check လုပ်မည် — form POST တွင် X-CSRF-Token header မထည့်နိုင်သဖြင့်
    // ဤ endpoint သည် exemption ဖြင့် ကျော်ရမည် (M-3 fix မထည့်ရင် ဤ test 403 ဖြစ်မည်)
    const id = await insertAlert('m3-cookie@example.com', 'tok6666666666666666666666666666');
    const page = await fetch(`http://127.0.0.1:${port}/api/public/alerts/unsubscribe?token=tok6666666666666666666666666666`, {
      headers: { Cookie: 're_csrf=browsercookie0123456789abcdef' },
    });
    const html = await page.text();
    const csrf = html.match(/name="xcsrf" value="([0-9a-f]{48})"/)?.[1];
    assert.ok(csrf, 'confirmation page rendered even with cookie present');
    const r = await request(port, '/api/public/alerts/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: 're_csrf=browsercookie0123456789abcdef' },
      form: `token=tok6666666666666666666666666666&xcsrf=${csrf}`,
      // ✗ X-CSRF-Token header မပါ — cookie-jar browser form က ထည့်၍ မရ
    });
    assert.equal(r.status, 200, 'one-time token must be sufficient without the double-submit header');
    assert.equal((await alertRow(id)).active, false);
  });

  it('after unsubscribing, reopening the email link → 404 page (single-use link)', async () => {
    const id = await insertAlert('m3-single@example.com', 'tok5555555555555555555555555555');
    const page = await fetch(`http://127.0.0.1:${port}/api/public/alerts/unsubscribe?token=tok5555555555555555555555555555`);
    const csrf = (await page.text()).match(/name="xcsrf" value="([0-9a-f]{48})"/)?.[1];
    await request(port, '/api/public/alerts/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      form: `token=tok5555555555555555555555555555&xcsrf=${csrf}`,
    });
    const reopen = await fetch(`http://127.0.0.1:${port}/api/public/alerts/unsubscribe?token=tok5555555555555555555555555555`);
    assert.equal(reopen.status, 404);
    assert.equal((await alertRow(id)).active, false);
  });
});
