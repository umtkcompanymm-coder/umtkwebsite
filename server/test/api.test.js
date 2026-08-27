// ============================================================
//  Server API tests — Auth / Permission / Properties CRUD
//  Run:  cd server && npm test
//  ⚠️ Uses a dedicated realestate_test database — production data untouched.
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, stopNewestTestServer,
  request, login, serverLogs,
} from './helpers.js';
import { matchesMagic } from '../src/middleware/upload.js';
import { readSheet, xlsxBuffer } from '../src/lib/excel.js';
import { priceToKyat, priceTextFor, DEFAULT_EXCHANGE_RATES } from '../src/lib/exchangeRates.js';
import AdmZip from 'adm-zip';
import { ZipReader, BlobReader, Uint8ArrayWriter } from '@zip.js/zip.js/index-native.js';

let port;
let adminCookie;
let adminCsrf;
let staffCookie;
let staffDeleteCookie;
let nopermCookie;

before(async () => {
  await setupTestDb();
  port = await startTestServer();
  const [a, s, sd, n] = await Promise.all([
    login(port, 'admin', 'admin123'),
    login(port, 'staff', 'staff123'),
    login(port, 'staff_delete', 'staffdel123'),
    login(port, 'noperm', 'noperm123'),
  ]);
  adminCookie = a.cookie;
  adminCsrf = a.csrf; // re_csrf double-submit cookie (login က rotate လုပ်ပြီးသား တန်ဖိုး)
  staffCookie = s.cookie;
  staffDeleteCookie = sd.cookie;
  nopermCookie = n.cookie;
  if (!adminCookie) throw new Error(`admin login failed: ${JSON.stringify(a.body)} — ${serverLogs().err.slice(-300)}`);
  if (!adminCsrf) throw new Error(`admin login did not set CSRF cookie: ${JSON.stringify(a.body)}`);
  if (!staffCookie) throw new Error(`staff login failed: ${JSON.stringify(s.body)}`);
  if (!staffDeleteCookie) throw new Error(`staff_delete login failed: ${JSON.stringify(sd.body)}`);
  if (!nopermCookie) throw new Error(`noperm login failed: ${JSON.stringify(n.body)}`);
});

after(async () => {
  await stopTestServer();
  await dropTestDb().catch(() => {});
});

// ============================================================
// 🔐 Auth — Login / Session
// ============================================================
describe('Auth — Login / Session', () => {
  it('admin login returns httpOnly session cookie + full permissions', () => {
    assert.ok(adminCookie, 'session cookie should be present');
  });

  it('login with wrong password → 401', async () => {
    const r = await login(port, 'admin', 'wrong-password');
    assert.equal(r.status, 401);
    assert.ok(r.body.error);
  });

  it('login with unknown user → 401', async () => {
    const r = await login(port, 'ghost', 'whatever');
    assert.equal(r.status, 401);
  });

  it('login without credentials → 400', async () => {
    const r = await request(port, '/api/auth/login', { method: 'POST', body: {} });
    assert.equal(r.status, 400);
  });

  it('login returns the user object with permissions array', async () => {
    const r = await login(port, 'staff', 'staff123');
    assert.equal(r.status, 200);
    assert.equal(r.body.user.username, 'staff');
    assert.ok(Array.isArray(r.body.user.permissions));
    assert.ok(r.body.user.permissions.includes('properties.view'));
  });

  it('GET /api/auth/me with valid session cookie → 200 + user', async () => {
    const r = await request(port, '/api/auth/me', { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.equal(r.body.user.username, 'admin');
    assert.ok(r.body.user.permissions.includes('properties.delete'));
  });

  it('GET /api/auth/me without token → 200 + user:null (no console 401)', async () => {
    const r = await request(port, '/api/auth/me');
    assert.equal(r.status, 200);
    assert.equal(r.body.user, null);
  });

  it('GET /api/auth/me with garbage cookie → 200 + user:null', async () => {
    const r = await request(port, '/api/auth/me', { cookie: 'not-a-real-token' });
    assert.equal(r.status, 200);
    assert.equal(r.body.user, null);
  });
});

// ============================================================
// 🔐 Permission — requirePerm / admin-only enforcement
// ============================================================
describe('Permission — enforcement', () => {
  it('staff with properties.view can list → 200', async () => {
    const r = await request(port, '/api/properties', { cookie: staffCookie });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body.items));
  });

  it('user without properties.view → 403', async () => {
    const r = await request(port, '/api/properties', { cookie: nopermCookie });
    assert.equal(r.status, 403);
  });

  it('user without token → 401', async () => {
    const r = await request(port, '/api/properties');
    assert.equal(r.status, 401);
  });

  it('staff with properties.create can create → 201', async () => {
    const r = await request(port, '/api/properties', {
      method: 'POST', cookie: staffCookie,
      body: { title: 'Staff-created property', type: 'land', price: 5000000 },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.property.title, 'Staff-created property');
  });

  it('user without properties.create → 403', async () => {
    const r = await request(port, '/api/properties', {
      method: 'POST', cookie: nopermCookie,
      body: { title: 'Should be denied' },
    });
    assert.equal(r.status, 403);
  });

  it('staff with properties.edit can update → 200', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: staffCookie,
      body: { title: 'To edit', type: 'house' },
    });
    const id = created.body.property.id;
    const r = await request(port, `/api/properties/${id}`, {
      method: 'PUT', cookie: staffCookie,
      body: { title: 'Edited by staff', price: 7000000 },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.property.title, 'Edited by staff');
  });

  it('staff granted properties.delete but not admin → 403 (admin-only)', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: staffCookie,
      body: { title: 'Delete attempt', type: 'land' },
    });
    const id = created.body.property.id;
    const r = await request(port, `/api/properties/${id}`, { method: 'DELETE', cookie: staffDeleteCookie });
    assert.equal(r.status, 403, 'admin-only delete must reject staff');
  });

  it('admin can delete → 200', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'Admin delete target', type: 'land' },
    });
    const id = created.body.property.id;
    const r = await request(port, `/api/properties/${id}`, { method: 'DELETE', cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
  });
});

// ============================================================
// 🏠 Properties — CRUD lifecycle
// ============================================================
describe('Properties — CRUD', () => {
  let propId;

  it('create → 201 with auto-generated code', async () => {
    const r = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: {
        title: 'Test House',
        type: 'house',
        price: 150000000,        // သိန်း 1500
        currency: 'MMK',
        township: 'ဗိုလ်တထောင်',
        region: 'ရန်ကုန်',
        bedrooms: 3,
      },
    });
    assert.equal(r.status, 201);
    propId = r.body.property.id;
    assert.ok(propId > 0);
    // auto code: TEST prefix (from seeded settings) + padded id
    assert.match(r.body.property.code, /^TEST-\d{4}$/);
    assert.equal(Number(r.body.property.price), 150000000); // pg NUMERIC → string
    assert.equal(Number(r.body.property.bedrooms), 3);
  });

  it('create without title → 400', async () => {
    const r = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: { type: 'land' },
    });
    assert.equal(r.status, 400);
  });

  it('list includes the created property', async () => {
    const r = await request(port, '/api/properties?per_page=50', { cookie: adminCookie });
    assert.equal(r.status, 200);
    const found = r.body.items.find((p) => p.id === propId);
    assert.ok(found, 'created property should appear in list');
  });

  it('search by q finds the property', async () => {
    const r = await request(port, '/api/properties?q=Test House', { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.ok(r.body.items.some((p) => p.id === propId));
  });

  it('get one → 200 with full detail + history', async () => {
    const r = await request(port, `/api/properties/${propId}`, { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.equal(r.body.property.title, 'Test House');
    assert.ok(Array.isArray(r.body.media));
    assert.ok(Array.isArray(r.body.history));
    assert.ok(Array.isArray(r.body.transactions));
  });

  it('get missing id → 404', async () => {
    const r = await request(port, '/api/properties/999999', { cookie: adminCookie });
    assert.equal(r.status, 404);
  });

  it('update title → 200 + history records the change', async () => {
    const r = await request(port, `/api/properties/${propId}`, {
      method: 'PUT', cookie: adminCookie,
      body: { title: 'Renamed House', price: 200000000 },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.property.title, 'Renamed House');
    assert.equal(Number(r.body.property.price), 200000000); // pg NUMERIC → string

    // history — property_history တွင် title ပြောင်းလဲမှု မှတ်တမ်း ရှိရမည်
    const detail = await request(port, `/api/properties/${propId}`, { cookie: adminCookie });
    const titleChange = detail.body.history.find((h) => h.field === 'title');
    assert.ok(titleChange, 'history should contain a title change record');
    assert.equal(titleChange.new_value, 'Renamed House');
  });

  it('update missing id → 404', async () => {
    const r = await request(port, '/api/properties/999999', {
      method: 'PUT', cookie: adminCookie,
      body: { title: 'x' },
    });
    assert.equal(r.status, 404);
  });

  it('toggle active on → off → on', async () => {
    const off = await request(port, `/api/properties/${propId}/active`, {
      method: 'PATCH', cookie: adminCookie,
      body: { is_active: false },
    });
    assert.equal(off.status, 200);
    assert.equal(off.body.property.is_active, false);

    const on = await request(port, `/api/properties/${propId}/active`, {
      method: 'PATCH', cookie: adminCookie,
      body: { is_active: true },
    });
    assert.equal(on.status, 200);
    assert.equal(on.body.property.is_active, true);
  });

  it('toggle active records history', async () => {
    const r = await request(port, `/api/properties/${propId}/active`, {
      method: 'PATCH', cookie: adminCookie,
      body: { is_active: false },
    });
    assert.equal(r.status, 200);
    const detail = await request(port, `/api/properties/${propId}`, { cookie: adminCookie });
    const activeChange = detail.body.history.find((h) => h.field === 'is_active');
    assert.ok(activeChange, 'history should contain is_active change');
    // cleanup — ပြန်ဖွင့်ထား (နောက် test များအတွက်)
    await request(port, `/api/properties/${propId}/active`, {
      method: 'PATCH', cookie: adminCookie, body: { is_active: true },
    });
  });

  it('delete → 200 then get → 404', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'Delete me', type: 'land' },
    });
    const id = created.body.property.id;
    const del = await request(port, `/api/properties/${id}`, { method: 'DELETE', cookie: adminCookie });
    assert.equal(del.status, 200);
    const after = await request(port, `/api/properties/${id}`, { cookie: adminCookie });
    assert.equal(after.status, 404);
  });

  it('agent auto-registration via property form (new_agent_name)', async () => {
    const r = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'With new agent', type: 'land', new_agent_name: 'ဦးစမ်းစမ်း', new_agent_phone: '09111112222' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.property.agent_name, 'ဦးစမ်းစမ်း');
    assert.equal(r.body.property.agent_phone, '09111112222');

    // agents list တွင် ထည့်ပြီးသား ပေါ်သင့်သည်
    const agents = await request(port, '/api/agents', { cookie: adminCookie });
    assert.equal(agents.status, 200);
    assert.ok(agents.body.items.some((a) => a.name === 'ဦးစမ်းစမ်း'));
  });

  it('public properties endpoint respects is_active=false', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'Hidden from site', type: 'land' },
    });
    const id = created.body.property.id;
    await request(port, `/api/properties/${id}/active`, {
      method: 'PATCH', cookie: adminCookie, body: { is_active: false },
    });
    const pub = await request(port, '/api/public/properties');
    assert.equal(pub.status, 200);
    assert.ok(!pub.body.items.some((p) => p.id === id), 'inactive property must not appear on public site');
  });

  it('public search finds a property by its code (PR-xxxx)', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'Code search test house', type: 'house' },
    });
    const code = created.body.property.code;
    assert.ok(code, 'created property should have a generated code');
    // code တစ်ဝက်စာ (ဥပမာ PR-00) ဖြင့်လည်း ရှာတွေ့ရမည်
    const byCode = await request(port, `/api/public/properties?q=${encodeURIComponent(code)}`);
    assert.equal(byCode.status, 200);
    assert.ok(byCode.body.items.some((p) => p.code === code), `search by full code '${code}' must find it`);
    const partial = code.slice(0, 5);
    const byPartial = await request(port, `/api/public/properties?q=${encodeURIComponent(partial)}`);
    assert.ok(byPartial.body.items.some((p) => p.code === code), `search by partial '${partial}' must find it`);
  });

  // ⭐ ထိပ်တန်း ကြော်ငြာ (featured) — set expiry → public featured list → expired ဖယ် → unfeature
  it('featured: set featured_until → appears on public featured list', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'Featured promotion test', type: 'house' },
    });
    const id = created.body.property.id;

    // မစမ်းမီ featured မဟုတ်
    const before = await request(port, '/api/public/properties/featured');
    assert.ok(!before.body.items.some((p) => p.id === id));

    // +7 ရက် သတ်မှတ်
    const until = new Date(Date.now() + 7 * 864e5).toISOString();
    const feat = await request(port, `/api/properties/${id}/featured`, {
      method: 'PATCH', cookie: adminCookie, body: { featured_until: until },
    });
    assert.equal(feat.status, 200);
    assert.ok(feat.body.property.featured_until, 'featured_until should be set');

    // admin list — computed featured=true + featured filter
    const list = await request(port, `/api/properties?featured=1`, { cookie: adminCookie });
    assert.ok(list.body.items.some((p) => p.id === id && p.featured === true));

    // public featured list တွင် ပေါ်သည်
    const pub = await request(port, '/api/public/properties/featured');
    assert.equal(pub.status, 200);
    assert.ok(pub.body.items.some((p) => p.id === id), 'featured property must appear on public featured list');

    // featured_until ကို null (ဖျက်) → public မှ ပျောက်
    const un = await request(port, `/api/properties/${id}/featured`, {
      method: 'PATCH', cookie: adminCookie, body: { featured_until: null },
    });
    assert.equal(un.status, 200);
    assert.equal(un.body.property.featured_until, null);
    const after = await request(port, '/api/public/properties/featured');
    assert.ok(!after.body.items.some((p) => p.id === id), 'unfeatured property must leave public list');
  });

  it('featured: invalid expiry date → 400 · no permission → 403', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'Featured perm test', type: 'land' },
    });
    const id = created.body.property.id;
    const bad = await request(port, `/api/properties/${id}/featured`, {
      method: 'PATCH', cookie: adminCookie, body: { featured_until: 'not-a-date' },
    });
    assert.equal(bad.status, 400);
    const noPerm = await request(port, `/api/properties/${id}/featured`, {
      method: 'PATCH', cookie: nopermCookie, body: { featured_until: new Date(Date.now() + 864e5).toISOString() },
    });
    assert.equal(noPerm.status, 403);
  });
});

// ============================================================
// 🔐 Security — upload magic-byte (file content) verification
// ============================================================
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const HTML_SNIPPET = Buffer.from('<html><script>alert(1)</script></html>');

// field = multipart field name — media routes က 'files' (upload.array) · avatar/logo/import က 'file' (upload.single)
function uploadForm(filename, buffer, mime, extra = {}, field = 'files') {
  const form = new FormData();
  form.append(field, new Blob([buffer], { type: mime }), filename);
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  return form;
}

describe('Security — upload magic-byte verification', () => {
  it('matchesMagic: real PNG → true', () => {
    assert.equal(matchesMagic(PNG_1PX, 'photo'), true);
  });

  it('matchesMagic: HTML-as-PNG → false', () => {
    assert.equal(matchesMagic(HTML_SNIPPET, 'photo'), false);
  });

  it('matchesMagic: MP4 (ftyp, wrong brand) as photo → false', () => {
    // '....ftypmp42' — MP4 signature ရှိသော်လည်း avif/avis/mif1 brand မဟုတ် → photo အဖြစ် ငြင်းရမည်
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(16)]);
    assert.equal(matchesMagic(mp4, 'photo'), false);
  });

  it('matchesMagic: WebP (RIFF+WEBP) → true', () => {
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x1e, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(8)]);
    assert.equal(matchesMagic(webp, 'photo'), true);
  });

  it('matchesMagic: OLE2 (.xls legacy) as document → false (fail fast)', () => {
    const ole2 = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(32)]);
    assert.equal(matchesMagic(ole2, 'document'), false);
  });

  it('API: HTML disguised as PNG upload → 400', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, body: { title: 'Magic byte target', type: 'land' },
    });
    const id = created.body.property.id;
    const r = await request(port, `/api/media/property/${id}`, {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('fake.png', HTML_SNIPPET, 'image/png', { kind: 'photo' }),
    });
    assert.equal(r.status, 400, 'disguised HTML file must be rejected');
    assert.ok(r.body.error, 'response should carry an error message');
  });

  it('API: real PNG upload → 201, then cleanup delete', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, body: { title: 'Magic byte real', type: 'land' },
    });
    const id = created.body.property.id;
    const up = await request(port, `/api/media/property/${id}`, {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('real.png', PNG_1PX, 'image/png', { kind: 'photo' }),
    });
    assert.equal(up.status, 201);
    assert.ok(up.body.media[0].id > 0);
    // cleanup — နောက် test များအတွက် media ဖျက်
    const del = await request(port, `/api/media/property-media/${up.body.media[0].id}`, {
      method: 'DELETE', cookie: adminCookie,
    });
    assert.equal(del.status, 200);
  });

  it('API: cover-pos (focal point) PATCH → saved, then cleanup', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, body: { title: 'Cover pos target', type: 'land' },
    });
    const id = created.body.property.id;
    const up = await request(port, `/api/media/property/${id}`, {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('pos.png', PNG_1PX, 'image/png', { kind: 'photo' }),
    });
    assert.equal(up.status, 201);
    const mediaId = up.body.media[0].id;
    const patch = await request(port, `/api/media/property-media/${mediaId}/cover-pos`, {
      method: 'PATCH', cookie: adminCookie, body: { x: 32, y: 68 },
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.media.cover_pos, '32% 68%');
    // မမှန်သော တန်ဖိုး → 400 (clamp မလုပ်ဘဲ ငြင်းရမည်)
    const bad = await request(port, `/api/media/property-media/${mediaId}/cover-pos`, {
      method: 'PATCH', cookie: adminCookie, body: {},
    });
    assert.equal(bad.status, 400);
    const del = await request(port, `/api/media/property-media/${mediaId}`, {
      method: 'DELETE', cookie: adminCookie,
    });
    assert.equal(del.status, 200);
    await request(port, `/api/properties/${id}`, { method: 'DELETE', cookie: adminCookie });
  });

  it('API: MP4 renamed to .png → 400', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, body: { title: 'Magic byte mp4', type: 'land' },
    });
    const id = created.body.property.id;
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(16)]);
    const r = await request(port, `/api/media/property/${id}`, {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('movie.png', mp4, 'image/png', { kind: 'photo' }),
    });
    assert.equal(r.status, 400, 'MP4 with .png extension must be rejected');
  });

  it('API: .xls (OLE2) import → 400 fail fast', async () => {
    const ole2 = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(64)]);
    const form = new FormData();
    form.append('file', new Blob([ole2], { type: 'application/vnd.ms-excel' }), 'legacy.xls');
    const r = await request(port, '/api/properties/import', {
      method: 'POST', cookie: adminCookie, form,
    });
    assert.equal(r.status, 400, 'legacy .xls must fail fast (unsupported)');
  });
});

// ============================================================
// 📊 Excel — exceljs export / import round-trip
// ============================================================
describe('Excel — export/import round-trip (exceljs)', () => {
  it('export → valid xlsx (PK zip header) that readSheet can parse back', async () => {
    const r = await request(port, '/api/properties/export', { cookie: adminCookie, raw: true });
    assert.equal(r.status, 200);
    const buf = r.body;
    assert.ok(Buffer.isBuffer(buf) && buf.length > 100, 'should return a real file buffer');
    // zip header — xlsx = PK\x03\x04
    assert.equal(buf[0], 0x50);
    assert.equal(buf[1], 0x4b);
    // exceljs ဖြင့် ပြန်ဖတ်နိုင်ရမည် (round-trip)
    const { headerRow, rows } = await readSheet(buf);
    assert.ok(headerRow.includes('title'), 'export headers should include title');
    assert.ok(rows.length >= 1, 'export should contain data rows');
    assert.ok(rows.some((row) => row.title && String(row.title).length > 0));
  });

  it('xlsxBuffer builds an importable file — import/preview sees headers + rows', async () => {
    const xl = await xlsxBuffer({
      sheets: [{
        name: 'Properties',
        rows: [
          { title: 'Round trip house', type: 'house', price: 250000000, township: 'ဗိုလ်တထောင်', region: 'ရန်ကုန်', currency: 'MMK' },
          { title: 'Round trip land', type: 'land', price: 50000000, township: 'မရမ်းကုန်း', region: 'ရန်ကုန်', currency: 'MMK' },
        ],
      }],
    });
    const form = new FormData();
    form.append('file', new Blob([xl], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'import.xlsx');
    const prev = await request(port, '/api/properties/import/preview', { method: 'POST', cookie: adminCookie, form });
    assert.equal(prev.status, 200);
    assert.ok(prev.body.headers.includes('title'));
    assert.equal(prev.body.totalRows, 2);
  });

  it('import round-trip → properties actually created', async () => {
    const xl = await xlsxBuffer({
      sheets: [{
        name: 'Properties',
        rows: [
          { title: 'Round trip house', type: 'house', price: 250000000, township: 'ဗိုလ်တထောင်', region: 'ရန်ကုန်', currency: 'MMK' },
          { title: 'Round trip land', type: 'land', price: 50000000, township: 'မရမ်းကုန်း', region: 'ရန်ကုန်', currency: 'MMK' },
        ],
      }],
    });
    const form = new FormData();
    form.append('file', new Blob([xl], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'import.xlsx');
    const imp = await request(port, '/api/properties/import', { method: 'POST', cookie: adminCookie, form });
    assert.equal(imp.status, 200);
    assert.equal(imp.body.created, 2, 'both rows should be imported');
    assert.equal(imp.body.errors.length, 0);

    // list မှာ ရှာတွေ့ရမည်
    const list = await request(port, '/api/properties?q=Round trip house', { cookie: adminCookie });
    assert.equal(list.status, 200);
    assert.ok(list.body.items.some((p) => p.title === 'Round trip house'), 'imported property should appear in list');
  });

  it('import HTML disguised as .xlsx → 400 (magic-byte)', async () => {
    const form = new FormData();
    form.append('file', new Blob([HTML_SNIPPET], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'evil.xlsx');
    const r = await request(port, '/api/properties/import', { method: 'POST', cookie: adminCookie, form });
    assert.equal(r.status, 400, 'HTML-as-xlsx must be rejected');
  });
});

// ============================================================
// 💾 Backup & Restore — create → download → restore round-trip
//    (ALL data — including activity_logs — စမ်းသပ်ခြင်း)
// ============================================================
describe('Backup & Restore — full round-trip', () => {
  // schema.sql ထဲက ဇယားအားလုံး — backup ထဲ အကုန် ပါရမည် (activity_logs အပါအဝင်)
  const EXPECTED_TABLES = [
    'settings', 'user_groups', 'users', 'activity_logs', 'properties', 'property_media',
    'property_history', 'property_view_log', 'clients', 'client_notes', 'client_media', 'follow_ups',
    'transactions', 'transaction_media', 'inquiries', 'locations', 'announcements',
    'sales_stats', 'agents', 'ads', 'backups', 'wanted_listings',
  ];

  let propId;
  let backupId;
  let backupBuf;

  it('create backup → 201 + row appears in the backup list', async () => {
    const p = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { title: 'Round-trip target', type: 'house', price: 100000000 },
    });
    assert.equal(p.status, 201);
    propId = p.body.property.id;

    const b = await request(port, '/api/backup/create', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { note: 'round-trip test' },
    });
    assert.equal(b.status, 201);
    backupId = b.body.backup.id;
    assert.ok(backupId > 0);

    const list = await request(port, '/api/backup', { cookie: adminCookie });
    assert.equal(list.status, 200);
    assert.ok(list.body.items.some((x) => x.id === backupId), 'backup should appear in the list');
  });

  it('download backup → JSON contains ALL tables incl. activity_logs', async () => {
    const d = await request(port, `/api/backup/${backupId}/download`, { cookie: adminCookie, raw: true });
    assert.equal(d.status, 200);
    backupBuf = d.body;
    assert.ok(Buffer.isBuffer(backupBuf) && backupBuf.length > 1000, 'backup file should be non-trivial');

    const json = JSON.parse(backupBuf.toString('utf8'));
    assert.equal(json.app, 're-app');
    for (const t of EXPECTED_TABLES) {
      assert.ok(Array.isArray(json.data?.[t]), `backup must include table "${t}"`);
    }
    // Log တွေပါ — activity_logs ထဲမှာ round-trip property ၏ create_property မှတ်တမ်း ရှိရမည်
    const log = json.data.activity_logs.find((l) => l.action === 'create_property' && l.entity_id === propId);
    assert.ok(log, 'backup must include the activity log entry for the created property');
    assert.ok(json.data.properties.some((x) => x.id === propId), 'backup must contain the created property');
  });

  it('delete the property, then restore the backup → everything (incl. logs) back', async () => {
    // data loss အခြေအနေ — property ဖျက်လိုက်သည်
    const del = await request(port, `/api/properties/${propId}`, {
      method: 'DELETE', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(del.status, 200);
    const gone = await request(port, `/api/properties/${propId}`, { cookie: adminCookie });
    assert.equal(gone.status, 404, 'property should be gone before restore');

    // backup ဖိုင်ဖြင့် restore
    const r = await request(port, '/api/backup/restore', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      form: uploadForm('backup.json', backupBuf, 'application/json', {}, 'file'),
    });
    assert.equal(r.status, 200, `restore should succeed — ${JSON.stringify(r.body)}`);

    // property ပြန်ရသည်
    const back = await request(port, `/api/properties/${propId}`, { cookie: adminCookie });
    assert.equal(back.status, 200, 'property must exist again after restore');
    assert.equal(back.body.property.title, 'Round-trip target');

    // Log များလည်း restore ဖြစ်ကြောင်း — အသစ်ထပ်ဆောက်သော backup ထဲတွင်
    // မူလ create_property log (restore မတိုင်မီက) ပြန်ရှိရမည်
    const b2 = await request(port, '/api/backup/create', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(b2.status, 201);
    const d2 = await request(port, `/api/backup/${b2.body.backup.id}/download`, { cookie: adminCookie, raw: true });
    const json2 = JSON.parse(d2.body.toString('utf8'));
    assert.ok(
      json2.data.activity_logs.some((l) => l.action === 'create_property' && l.entity_id === propId),
      'activity logs must survive the restore round-trip'
    );
  });

  it('create-download → full ZIP backup (backup.json + manifest + uploads media), not stored on server', async () => {
    // 1) property + real PNG media — uploads/ ထဲ ဖိုင်အစစ် ရှိစေရန်
    const p = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, body: { title: 'ZIP media target', type: 'condo', price: 50000000 },
    });
    const pid = p.body.property.id;
    const up = await request(port, `/api/media/property/${pid}`, {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('zip-media.png', PNG_1PX, 'image/png', { kind: 'photo' }),
    });
    assert.equal(up.status, 201, `media upload should succeed — ${JSON.stringify(up.body)}`);
    const mediaFile = up.body.media?.[0]?.filename;
    assert.ok(mediaFile, 'media response must include the saved filename');

    // 2) full backup — ZIP download (cloud-first, server မသိမ်း)
    const d = await request(port, '/api/backup/create-download', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { note: 'zip test' }, raw: true,
    });
    assert.equal(d.status, 200, `create-download should return 200 — ${JSON.stringify(d.body)}`);
    assert.ok(Buffer.isBuffer(d.body) && d.body.length > 500, 'zip backup should be non-trivial');
    // PK\x03\x04 magic — တကယ့် ZIP ဖိုင်ဖြစ်ရမည်
    assert.equal(d.body[0], 0x50);
    assert.equal(d.body[1], 0x4b);
    assert.equal(d.body[2], 0x03);
    assert.equal(d.body[3], 0x04);

    // 3) ZIP အကြောင်းအရာ — backup.json (ဇယားအကုန်) + manifest + uploads ဖိုင်
    const zip = new AdmZip(d.body);
    const names = zip.getEntries().map((e) => e.entryName);
    assert.ok(names.includes('backup.json'), 'zip must contain backup.json');
    assert.ok(names.includes('manifest.json'), 'zip must contain manifest.json');
    const manifest = JSON.parse(zip.getEntry('manifest.json').getData().toString());
    assert.equal(manifest.type, 'full');
    const backup = JSON.parse(zip.getEntry('backup.json').getData().toString());
    for (const t of EXPECTED_TABLES) {
      assert.ok(Array.isArray(backup.data?.[t]), `zip backup must include table "${t}"`);
    }
    assert.ok(backup.data.properties.some((x) => x.id === pid), 'zip backup must contain the created property');
    assert.ok(names.some((n) => n === `uploads/photo/${mediaFile}`), 'zip must include the uploaded media file');

    // 4) server storage — backups ဇယားထဲ zip row မတိုးရ (server မသိမ်း)
    const list = await request(port, '/api/backup', { cookie: adminCookie });
    assert.ok(!list.body.items.some((x) => x.filename?.endsWith('.zip')), 'full backup must NOT be stored on the server');
  });

  it('create-download → ZIP AES-encrypted with admin password; wrong password rejected; encrypted restore works', async () => {
    // helper — password ဖြင့်/မပါဘဲ backup.json ဖတ်ရန် (မအောင်လျှင် Error ပြန်)
    const zipRead = async (buf, password) => {
      try {
        const reader = new ZipReader(new BlobReader(new Blob([buf])), password ? { password } : {});
        const entries = await reader.getEntries();
        const be = entries.find((e) => e.filename === 'backup.json');
        if (!be) throw new Error('no backup.json');
        const data = await be.getData(new Uint8ArrayWriter());
        await reader.close();
        return Buffer.from(data).toString('utf8');
      } catch (e) { return e; }
    };

    // 1) ZIP password = admin စကားဝှက် (admin123) — endpoint က hash နှင့် စစ်ပြီးမှ သိမ်းသည်
    const wrong = await request(port, '/api/backup/zip-password', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { password: 'wrong-password' },
    });
    assert.equal(wrong.status, 400, 'wrong admin password must be rejected');
    const set = await request(port, '/api/backup/zip-password', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { password: 'admin123' },
    });
    assert.equal(set.status, 200, `zip-password should accept the real admin password — ${JSON.stringify(set.body)}`);

    // 2) encrypted ZIP — password မပါဘဲ မဖတ်ရ · admin password ဖြင့် ဖတ်ရ
    const d = await request(port, '/api/backup/create-download', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { note: 'encrypted zip test' }, raw: true,
    });
    assert.equal(d.status, 200);
    const noPw = await zipRead(d.body, '');
    assert.ok(noPw instanceof Error, 'reading encrypted zip without password must fail');
    const withPw = await zipRead(d.body, 'admin123');
    assert.ok(!(withPw instanceof Error), `reading with admin password must succeed — ${withPw instanceof Error ? withPw.message : ''}`);
    assert.ok(withPw.includes('"app": "re-app"'), 'backup.json must be readable with the admin password');

    // 3) encrypted ZIP restore — property ဖျက်ပြီး ပြန်သွင်း → ပြန်ရ
    const p = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, body: { title: 'Encrypted zip target', type: 'land', price: 60000000 },
    });
    const pid = p.body.property.id;
    const d2 = await request(port, '/api/backup/create-download', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { note: 'enc restore' }, raw: true,
    });
    assert.equal(d2.status, 200);
    await request(port, `/api/properties/${pid}`, {
      method: 'DELETE', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    const r = await request(port, '/api/backup/restore', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      form: uploadForm('backup.zip', d2.body, 'application/zip', {}, 'file'),
    });
    assert.equal(r.status, 200, `encrypted zip restore should succeed — ${JSON.stringify(r.body)}`);
    const back = await request(port, `/api/properties/${pid}`, { cookie: adminCookie });
    assert.equal(back.status, 200, 'property must exist again after encrypted-zip restore');
  });
});

// ============================================================
// 💾 Backup JSON — activity_logs ပါဝင်မှု (သီးသန့် verify)
//    createBackup သည် data ကို လုပ်ဆောင်ချက်၏ အစတွင် စုသည် — ထို့ကြောင့် ကိုယ့်အကြိမ်ရဲ့
//    create_backup log က ကိုယ့် JSON ထဲ မပါဘဲ နောက်တစ်ကြိမ်ရဲ့ JSON ထဲ ပါသည် (အရင် log များ အားလုံးနှင့်အတူ)
//    → backup #1 ဖန်တီး (log ရေးသည်) → backup #2 ၏ JSON တွင် #1 ၏ create_backup log ပါရမည်
// ============================================================
describe('Backup JSON — activity_logs inclusion', () => {
  it('download backup → JSON must contain activity_logs with the prior backup\'s create_backup entry', async () => {
    // backup #1 — ဒီ ဖန်တီးမှုက create_backup မှတ်တမ်း (log) ရေးသည်
    const b1 = await request(port, '/api/backup/create', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { note: 'activity-log source' },
    });
    assert.equal(b1.status, 201);
    const b1Id = b1.body.backup.id;
    assert.ok(b1Id > 0);

    // backup #2 — ၎င်း၏ JSON ထဲ #1 ၏ create_backup log (အပြင် အခြား log များ) ပါရမည်
    const b2 = await request(port, '/api/backup/create', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { note: 'activity-log verify' },
    });
    assert.equal(b2.status, 201);

    const d = await request(port, `/api/backup/${b2.body.backup.id}/download`, { cookie: adminCookie, raw: true });
    assert.equal(d.status, 200);
    const json = JSON.parse(d.body.toString('utf8'));

    // 1) activity_logs ဆိုသော key ရှိပြီး array ဖြစ်ရမည်
    assert.ok(Array.isArray(json.data?.activity_logs), 'backup JSON must include an activity_logs array');
    // 2) ဗလာ မဖြစ်ရ (အနည်းဆုံး ယခင် backup #1 ၏ log ရှိရမည်)
    assert.ok(json.data.activity_logs.length > 0, 'activity_logs must not be empty');
    // 3) backup #1 ၏ create_backup မှတ်တမ်း အတိအကျ ပါရမည် (action + entity_type + entity_id)
    const own = json.data.activity_logs.find(
      (l) => l.action === 'create_backup' && l.entity_type === 'backup' && l.entity_id === b1Id
    );
    assert.ok(own, `backup JSON must contain the prior create_backup log entry (backup id ${b1Id})`);
    // 4) log ၏ details (meta) တွင် ဖိုင် အမည် ပါရမည်
    assert.ok(own.details && own.details.filename, 'create_backup log entry must carry the backup filename in details');
  });
});

// ☁️ Cloud Backup — test-cloud route must EXIST and validate input (regression:
//    stale server တွင် route မရှိ၍ 404 → client မှာ "ဘာမှမဖြစ်သလို" ဖြစ်ခဲ့သည်)
describe('Cloud Backup — test-cloud route', () => {
  it('POST /api/backup/test-cloud (mega, no creds) → 400 with clear message (NOT 404)', async () => {
    const r = await request(port, '/api/backup/test-cloud', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { service: 'mega' },
    });
    assert.notEqual(r.status, 404, 'route must be registered (404 = stale server / missing import)');
    assert.equal(r.status, 400);
    assert.ok(/email \+ password/i.test(r.body.error), `should ask for MEGA credentials — got: ${JSON.stringify(r.body)}`);
  });

  it('POST /api/backup/test-cloud (unknown service) → 400', async () => {
    const r = await request(port, '/api/backup/test-cloud', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { service: 'dropbox' },
    });
    assert.equal(r.status, 400);
    assert.ok(/service/i.test(r.body.error), 'should reject unknown service');
  });
});

// ============================================================
// 🔐 Security — CSRF double-submit protection
// ============================================================
describe('Security — CSRF double-submit', () => {
  it('login sets both session (re_session) + csrf (re_csrf) cookies', async () => {
    const r = await login(port, 'admin', 'admin123');
    assert.ok(r.cookie, 'session cookie should be set');
    assert.ok(r.csrf, 'csrf cookie should be set');
  });

  it('login rotates the csrf token (no fixation)', async () => {
    const r1 = await login(port, 'admin', 'admin123');
    const r2 = await login(port, 'admin', 'admin123');
    assert.ok(r1.csrf && r2.csrf, 'both logins should return a csrf token');
    assert.notEqual(r1.csrf, r2.csrf, 'csrf token must rotate on every login');
  });

  it('POST with csrf cookie but NO X-CSRF-Token header → 403', async () => {
    const r = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf,
      body: { title: 'CSRF blocked', type: 'land' },
    });
    assert.equal(r.status, 403, 'state-changing request without token must be rejected');
    assert.ok(r.body.error, 'should carry an error message');
  });

  it('POST with matching X-CSRF-Token header → 201', async () => {
    const r = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { title: 'CSRF allowed', type: 'land' },
    });
    assert.equal(r.status, 201);
    assert.ok(r.body.property.id > 0);
  });

  it('POST with WRONG X-CSRF-Token header → 403', async () => {
    const r = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: 'forged-token-abc',
      body: { title: 'CSRF forged', type: 'land' },
    });
    assert.equal(r.status, 403, 'mismatched token must be rejected');
  });

  it('GET (safe method) with csrf cookie — no header needed → 200', async () => {
    const r = await request(port, '/api/properties', { cookie: adminCookie, csrfCookie: adminCsrf });
    assert.equal(r.status, 200);
  });

  it('Bearer token (API client) bypasses CSRF — session cookie is the JWT', async () => {
    // session cookie တန်ဖိုးကိုယ်တိုင်က JWT — Bearer ဖြင့် ပို့လျှင် CSRF check မသက်ဆိုင်
    // (cross-site မှ Bearer header ထည့်၍မရသောကြောင့် — script/test client များအတွက်)
    const r = await request(port, '/api/properties', {
      method: 'POST', token: adminCookie,
      body: { title: 'Bearer bypass', type: 'land' },
    });
    assert.equal(r.status, 201, 'Bearer-authenticated request should skip CSRF');
  });

  it('POST with no csrf cookie at all (first request) → allowed + cookie set', async () => {
    // csrfProtect — re_csrf cookie မရှိသေးသော ပထမဆုံး request ကို ခွင့်ပြုပြီး cookie ထုတ်ပေးသည်
    // (session မရှိသေးသော request ကို CSRF မလုပ်နိုင်) — နောက် request များတွင် check ပြင်းထန်သည်
    const r = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'First request', type: 'land' },
    });
    assert.equal(r.status, 201);
    assert.ok(r.csrf, 'response should set a csrf cookie');
  });
});

// ============================================================
// 🔐 Security — every upload route is magic-byte protected
//    (user avatar · agent avatar · logo · transaction media ·
//     client media · announcements image/video · backup restore)
// ============================================================
describe('Security — all upload routes magic-byte coverage', () => {
  it('POST /api/auth/avatar — HTML disguised as image → 400', async () => {
    const r = await request(port, '/api/auth/avatar', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('fake.png', HTML_SNIPPET, 'image/png', {}, 'file'),
    });
    assert.equal(r.status, 400, 'user avatar must reject non-image content');
  });

  it('POST /api/auth/avatar — real PNG → 200, then cleanup', async () => {
    const up = await request(port, '/api/auth/avatar', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('real.png', PNG_1PX, 'image/png', {}, 'file'),
    });
    assert.equal(up.status, 200);
    assert.match(up.body.user.avatar, /^\/uploads\/photo\//);
    // cleanup — avatar ဖျက် (ဖိုင်ပါ ရှင်း)
    const del = await request(port, '/api/auth/avatar', { method: 'DELETE', cookie: adminCookie });
    assert.equal(del.status, 200);
  });

  it('POST /api/agents/:id/avatar — HTML disguised as image → 400', async () => {
    const created = await request(port, '/api/agents', {
      method: 'POST', cookie: adminCookie, body: { name: 'Magic agent' },
    });
    const id = created.body.agent.id;
    const r = await request(port, `/api/agents/${id}/avatar`, {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('fake.png', HTML_SNIPPET, 'image/png', {}, 'file'),
    });
    assert.equal(r.status, 400, 'agent avatar must reject non-image content');
  });

  it('POST /api/agents/:id/avatar — real PNG → 200, then cleanup', async () => {
    const created = await request(port, '/api/agents', {
      method: 'POST', cookie: adminCookie, body: { name: 'Magic agent 2' },
    });
    const id = created.body.agent.id;
    const up = await request(port, `/api/agents/${id}/avatar`, {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('real.png', PNG_1PX, 'image/png', {}, 'file'),
    });
    assert.equal(up.status, 200);
    assert.match(up.body.agent.avatar, /^\/uploads\/photo\//);
    const del = await request(port, `/api/agents/${id}/avatar`, { method: 'DELETE', cookie: adminCookie });
    assert.equal(del.status, 200);
  });

  it('GET /api/settings (admin) — full payload ရပြီး logo_data/logo_mime မပါ (payload 49KB→2KB)', async () => {
    const r = await request(port, '/api/settings', { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.ok(r.body.settings, 'settings object expected');
    assert.ok('smtp_enabled' in r.body.settings, 'admin full settings must include SMTP fields');
    assert.ok('company_name' in r.body.settings);
    // client က logo_data (base64 47KB+) ကို မသုံး — settings page loading မြန်ရန် GET တွင် မပို့ရ
    assert.ok(!('logo_data' in r.body.settings), 'logo_data must NOT be sent to client');
    assert.ok(!('logo_mime' in r.body.settings), 'logo_mime must NOT be sent to client');
  });

  it('POST /api/settings/logo — HTML disguised as image → 400', async () => {
    const r = await request(port, '/api/settings/logo', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('fake.png', HTML_SNIPPET, 'image/png', {}, 'file'),
    });
    assert.equal(r.status, 400, 'logo must reject non-image content');
  });

  it('POST /api/settings/logo — real PNG → 200 (sharp optimize)', async () => {
    const up = await request(port, '/api/settings/logo', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('real.png', PNG_1PX, 'image/png', {}, 'file'),
    });
    assert.equal(up.status, 200);
    assert.match(up.body.logo, /^\/uploads\/brand\//);
  });

  it('POST /api/media/transaction/:id — HTML disguised as image → 400', async () => {
    // transaction အသစ် ဖန်တီး (property ရှိရန်)
    const prop = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, body: { title: 'Tx media prop', type: 'land' },
    });
    const tx = await request(port, '/api/transactions', {
      method: 'POST', cookie: adminCookie, body: { property_id: prop.body.property.id, kind: 'sale' },
    });
    assert.equal(tx.status, 201);
    const r = await request(port, `/api/media/transaction/${tx.body.transaction.id}`, {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('fake.png', HTML_SNIPPET, 'image/png', { kind: 'photo' }),
    });
    assert.equal(r.status, 400, 'transaction media must reject non-image content');
  });

  it('POST /api/clients/:id/media — HTML disguised as image → 400', async () => {
    const client = await request(port, '/api/clients', {
      method: 'POST', cookie: adminCookie, body: { name: 'Magic client' },
    });
    assert.equal(client.status, 201);
    const r = await request(port, `/api/clients/${client.body.client.id}/media`, {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('fake.png', HTML_SNIPPET, 'image/png', { kind: 'photo' }),
    });
    assert.equal(r.status, 400, 'client media must reject non-image content');
  });

  it('POST /api/announcements/image — HTML disguised as image → 400', async () => {
    const r = await request(port, '/api/announcements/image', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('fake.png', HTML_SNIPPET, 'image/png', {}, 'file'),
    });
    assert.equal(r.status, 400, 'announcement image must reject non-image content');
  });

  it('POST /api/announcements/image — real PNG → 200', async () => {
    const up = await request(port, '/api/announcements/image', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('real.png', PNG_1PX, 'image/png', {}, 'file'),
    });
    assert.equal(up.status, 200);
    assert.match(up.body.image, /^\/uploads\/photo\//);
  });

  it('POST /api/announcements/video — HTML disguised as video → 400', async () => {
    const r = await request(port, '/api/announcements/video', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('fake.mp4', HTML_SNIPPET, 'video/mp4', {}, 'file'),
    });
    assert.equal(r.status, 400, 'announcement video must reject non-video content');
  });

  it('POST /api/backup/restore — invalid content → 400 (JSON parse guard)', async () => {
    // backup file သည် .json (text) — magic-byte စစ်မှာမဟုတ်သော်လည်း JSON parse fail → 400
    const r = await request(port, '/api/backup/restore', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('backup.json', HTML_SNIPPET, 'application/json', {}, 'file'),
    });
    assert.equal(r.status, 400, 'non-JSON backup must be rejected');
  });
});

// ============================================================
// 🔐 Security — multer error handling
//    (fileFilter reject · LIMIT_FILE_SIZE — နှစ်မျိုးလုံး 400 ပြန်ရမည်)
// ============================================================
describe('Security — multer error handling', () => {
  it('fileFilter: .html (dangerous ext) → 400', async () => {
    const r = await request(port, '/api/announcements/image', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('evil.html', HTML_SNIPPET, 'text/html', {}, 'file'),
    });
    assert.equal(r.status, 400, 'dangerous extension must be rejected by fileFilter');
    assert.match(String(r.body.error), /ခွင့်|မရှိ|reject/i);
  });

  it('fileFilter: photo kind with .txt extension → 400', async () => {
    const r = await request(port, '/api/media/property/1', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('photo.txt', PNG_1PX, 'image/png', { kind: 'photo' }),
    });
    // property 1 မရှိသော်လည်း fileFilter က handler မရောက်ခင် ငြင်းသည်
    assert.equal(r.status, 400, 'photo kind with non-image ext must be rejected');
  });

  it('fileFilter: video mimetype with .txt extension → 400', async () => {
    // video mimetype + non-video ext — guessKind → 'video' → VIDEO_EXT မှာ .txt မပါ → fileFilter က ငြင်းသည်
    const r = await request(port, '/api/announcements/video', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('clip.txt', PNG_1PX, 'video/mp4', {}, 'file'),
    });
    assert.equal(r.status, 400, 'video mimetype with non-video ext must be rejected');
  });

  it('fileFilter: avatar with .svg → 400 (photo-ext check, stored XSS risk)', async () => {
    const r = await request(port, '/api/auth/avatar', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('logo.svg', HTML_SNIPPET, 'image/svg+xml', {}, 'file'),
    });
    assert.equal(r.status, 400, 'svg must be rejected (photo extension check)');
  });

  it('LIMIT_FILE_SIZE → 400 "File too large" (small-limit server)', async () => {
    // MAX_UPLOAD_MB=0.001 (~1KB) ဖြင့် သီးခြား server — ပင်မ server ကို မထိ
    const smallPort = await startTestServer({ MAX_UPLOAD_MB: '0.001' });
    try {
      const lg = await login(smallPort, 'admin', 'admin123');
      assert.ok(lg.cookie, 'small-limit server login should work');
      // 1KB limit ထက် ကြီးသော ဖိုင် (64KB) တင်သည်
      const big = Buffer.alloc(64 * 1024, 0x41);
      const r = await request(smallPort, '/api/announcements/image', {
        method: 'POST', cookie: lg.cookie,
        form: uploadForm('big.png', big, 'image/png', {}, 'file'),
      });
      assert.equal(r.status, 400, 'oversized upload must hit LIMIT_FILE_SIZE');
      assert.match(String(r.body.error), /large|too|ကြီး/i);
    } finally {
      await stopNewestTestServer();
    }
  });
});

// ============================================================
// 📊 Sales Stats — import (xlsx → created rows) round-trip
//    (properties import နှင့် တူညီသော pattern — readSheet + exceljs)
// ============================================================
describe('Sales Stats — import round-trip (exceljs)', () => {
  const ssRows = [
    { year: 2025, month: 6, region: 'ရန်ကုန်', township: 'ဗဟန်း', count: 5, currency: 'MMK', amount_unit: 'lakh', amount: 500 },
    { year: 2025, month: 7, region: 'မန္တလေး', township: 'ချမ်းမြသာစည်', count: 3, currency: 'MMK', amount_unit: 'kyat', amount: 150000000 },
  ];

  function ssForm(xl) {
    const form = new FormData();
    form.append('file', new Blob([xl], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'sales.xlsx');
    return form;
  }

  it('template → valid xlsx (PK zip) that readSheet can parse', async () => {
    const r = await request(port, '/api/sales-stats/template', { cookie: adminCookie, raw: true });
    assert.equal(r.status, 200);
    const buf = r.body;
    assert.equal(buf[0], 0x50);
    assert.equal(buf[1], 0x4b);
    const { headerRow, rows } = await readSheet(buf);
    assert.ok(headerRow.includes('year'));
    assert.ok(rows.length >= 1, 'template should contain an example row');
  });

  it('import/preview → headers + totalRows from xlsxBuffer file', async () => {
    const xl = await xlsxBuffer({ sheets: [{ name: 'စာရင်းများ', rows: ssRows }] });
    const prev = await request(port, '/api/sales-stats/import/preview', {
      method: 'POST', cookie: adminCookie, form: ssForm(xl),
    });
    assert.equal(prev.status, 200);
    assert.ok(prev.body.headers.includes('year'));
    assert.ok(prev.body.headers.includes('region'));
    assert.equal(prev.body.totalRows, 2);
  });

  it('import → rows created, upsert on re-import (updated not duplicated)', async () => {
    const xl = await xlsxBuffer({ sheets: [{ name: 'စာရင်းများ', rows: ssRows }] });
    const imp = await request(port, '/api/sales-stats/import', {
      method: 'POST', cookie: adminCookie, form: ssForm(xl),
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.body.created, 2);
    assert.equal(imp.body.updated, 0);
    assert.equal(imp.body.errors.length, 0);

    // list ထဲတွင် ရှိရမည် — ဖန်တီးထားသော rows အတည်ပြု
    const list = await request(port, '/api/sales-stats?year=2025', { cookie: adminCookie });
    assert.equal(list.status, 200);
    const row = list.body.items.find((x) => x.region === 'ရန်ကုန်' && x.month === 6);
    assert.ok(row, 'imported sales stat should appear in list');
    // MMK + lakh → သိန်း × 100,000 = ကျပ်
    assert.equal(Number(row.amount), 500 * 100000);
    assert.equal(row.count, 5);
    // ဒုတိယ row — MMK + kyat → ပြောင်းစရာမလို (တန်ဖိုးအတိုင်း)
    const row2 = list.body.items.find((x) => x.region === 'မန္တလေး' && x.month === 7);
    assert.ok(row2, 'second imported row should appear in list');
    assert.equal(Number(row2.amount), 150000000);

    // upsert — တူညီသော (year, month, region, township) ပြန်တင်လျှင် updated
    const imp2 = await request(port, '/api/sales-stats/import', {
      method: 'POST', cookie: adminCookie, form: ssForm(xl),
    });
    assert.equal(imp2.status, 200);
    assert.equal(imp2.body.created, 0);
    assert.equal(imp2.body.updated, 2, 're-import should update existing rows');
  });

  it('import with invalid row (bad month) → row error reported, valid rows still created', async () => {
    const xl = await xlsxBuffer({
      sheets: [{
        name: 'စာရင်းများ',
        rows: [
          { year: 2025, month: 13, region: 'ပဲခူး', township: '', count: 1 }, // month 13 — invalid
          { year: 2025, month: 8, region: 'ပဲခူး', township: 'ပဲခူး', count: 2 },
        ],
      }],
    });
    const imp = await request(port, '/api/sales-stats/import', {
      method: 'POST', cookie: adminCookie, form: ssForm(xl),
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.body.created, 1);
    assert.equal(imp.body.errors.length, 1);
    assert.ok(imp.body.errors[0].row >= 2);
    assert.match(String(imp.body.errors[0].message), /လ/i);
    // မှန်ကန်သော row တကယ် ထည့်ပြီးသား ဖြစ်ကြောင်း အတည်ပြု
    const list = await request(port, '/api/sales-stats?year=2025', { cookie: adminCookie });
    assert.ok(list.body.items.some((x) => x.region === 'ပဲခူး' && x.township === 'ပဲခူး' && x.month === 8),
      'valid row should be created despite the invalid one');
  });

  it('import HTML disguised as .xlsx → 400 (magic-byte)', async () => {
    const form = new FormData();
    form.append('file', new Blob([HTML_SNIPPET], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'evil.xlsx');
    const r = await request(port, '/api/sales-stats/import', {
      method: 'POST', cookie: adminCookie, form,
    });
    assert.equal(r.status, 400, 'HTML-as-xlsx must be rejected');
  });

  it('import with mapping JSON (custom column names) → rows created', async () => {
    // auto-detect မရနိုင်သော ကော်လံနာမည်များ (YR/MN/RG…) — mapping ပေးမှသာ ဖတ်နိုင်
    const xl = await xlsxBuffer({
      sheets: [{
        name: 'စာရင်းများ',
        rows: [
          { YR: 2026, MN: 3, RG: 'စစ်ကိုင်း', TWN: 'မြင်းမူ', CNT: 7, CUR: 'MMK', UNIT: 'lakh', AMT: 100 },
          { YR: 2026, MN: 4, RG: 'စစ်ကိုင်း', TWN: 'ရွှေဘို', CNT: 2, CUR: 'MMK', UNIT: 'kyat', AMT: 80000000 },
        ],
      }],
    });
    const form = new FormData();
    form.append('file', new Blob([xl], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'mapped.xlsx');
    form.append('mapping', JSON.stringify({
      year: 'YR', month: 'MN', region: 'RG', township: 'TWN',
      count: 'CNT', currency: 'CUR', amount_unit: 'UNIT', amount: 'AMT',
    }));
    const imp = await request(port, '/api/sales-stats/import', {
      method: 'POST', cookie: adminCookie, form,
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.body.created, 2, 'mapped columns should import correctly');
    assert.equal(imp.body.errors.length, 0);

    const list = await request(port, '/api/sales-stats?year=2026', { cookie: adminCookie });
    const row = list.body.items.find((x) => x.township === 'မြင်းမူ' && x.month === 3);
    assert.ok(row, 'mapped import row should appear in list');
    assert.equal(row.region, 'စစ်ကိုင်း');
    assert.equal(row.count, 7);
    // MMK + lakh → ×100,000
    assert.equal(Number(row.amount), 100 * 100000);
    // ဒုတိယ row — MMK + kyat → ပြောင်းစရာမလို (mapping အောက်မှာပါ conversion နှစ်ဖက်လုံး)
    const row2 = list.body.items.find((x) => x.township === 'ရွှေဘို' && x.month === 4);
    assert.ok(row2, 'second mapped row should appear in list');
    assert.equal(Number(row2.amount), 80000000);
  });

  it('same file WITHOUT mapping → 0 rows (proves mapping is required)', async () => {
    // custom columns (YR/MN/RG…) က auto-detect aliases ထဲမှာ မပါ — mapping မပါလျှင်
    // လိုအပ်သော field (year စသည်) ဗလာ → validation error → rows မဖန်တီးရ
    const xl = await xlsxBuffer({
      sheets: [{
        name: 'စာရင်းများ',
        rows: [{ YR: 2027, MN: 1, RG: 'မွန်', CNT: 3 }],
      }],
    });
    const imp = await request(port, '/api/sales-stats/import', {
      method: 'POST', cookie: adminCookie, form: ssForm(xl),
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.body.created, 0, 'custom columns without mapping must not create rows');
    assert.equal(imp.body.errors.length, 1, 'unmapped custom columns should produce validation errors');
  });

  it('import with partial mapping (required region unmapped) → row error', async () => {
    // mapping တွင် region မပါ — region ဗလာ → validation error
    const xl = await xlsxBuffer({
      sheets: [{
        name: 'စာရင်းများ',
        rows: [{ YR: 2026, MN: 5, RG: 'ရန်ကုန်', CNT: 4 }],
      }],
    });
    const form = new FormData();
    form.append('file', new Blob([xl], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'partial.xlsx');
    form.append('mapping', JSON.stringify({ year: 'YR', month: 'MN', count: 'CNT' })); // region မြေပုံမဆွဲ
    const imp = await request(port, '/api/sales-stats/import', {
      method: 'POST', cookie: adminCookie, form,
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.body.created, 0);
    assert.equal(imp.body.errors.length, 1);
    assert.match(String(imp.body.errors[0].message), /တိုင်း|ပြည်နယ်/i,
      'unmapped required field should produce a validation error');
  });
});

// ============================================================
// 👁 Views — unique visitor ရေတွက်ခြင်း (bot ဖယ် · IP ၂၄ နာရီ ၁ ကြိမ်)
// ============================================================
describe('Views — unique visitor counting', () => {
  let propId;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const NORMAL_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
  // view counting က fire-and-forget (async) — DB ထဲ ကျရောက်ရန် ခဏ စောင့်သည်
  const pub = (ip, agent) => request(port, `/api/public/properties/${propId}`, {
    headers: { 'user-agent': agent, 'x-forwarded-for': ip },
  });

  before(async () => {
    const r = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, body: { title: 'View count test', type: 'land', purpose: 'sale' },
    });
    assert.ok(r.body.property?.id, 'test property should be created');
    propId = r.body.property.id;
  });

  // view count က fire-and-forget — response က pre-increment တန်ဖိုး ပြသည်။
  // ဒါကြောင့် count request ပြီး စောင့်၍ သီးခြား read request ဖြင့် တန်ဖိုး ဖတ်သည်
  // (read request က same IP → ၂၄ နာရီအတွင်း ထပ်မရေတွက် — တန်ဖိုးပဲ ပြန်)
  const readViews = async (ip) => (await pub(ip, NORMAL_UA)).body.property.views;

  it('bot User-Agent ကို မရေတွက် — normal UA ကတော့ ရေတွက်', async () => {
    const v0 = (await pub('203.0.113.90', 'Googlebot/2.1 (+http://www.google.com/bot.html)')).body.property.views;
    await sleep(350);
    await pub('203.0.113.90', NORMAL_UA); // normal UA — ရေတွက်မည်
    await sleep(400);
    assert.equal(await readViews('203.0.113.90'), v0 + 1, 'bot must not count; normal UA +1');
  });

  it('တူညီ IP — ၂၄ နာရီအတွင်း ၁ ကြိမ်သာ', async () => {
    const a = await readViews('198.51.100.7');
    await pub('198.51.100.7', NORMAL_UA); // ပထမအကြိမ် — ရေတွက်
    await sleep(400);
    const b = await readViews('198.51.100.7');
    assert.equal(b, a + 1, 'first visit from IP should count');
    await pub('198.51.100.7', NORMAL_UA); // ဒုတိယအကြိမ် — ၂၄ နာရီအတွင်း → မရေတွက်
    await sleep(400);
    const c = await readViews('198.51.100.7');
    assert.equal(c, a + 1, 'same IP within 24h must NOT count again');
  });

  it('မတူညီ IP — တစ်ခုချင်းစီ ရေတွက်', async () => {
    const a = await readViews('192.0.2.44');
    await pub('192.0.2.44', NORMAL_UA);
    await pub('192.0.2.45', NORMAL_UA);
    await sleep(400);
    assert.equal(await readViews('192.0.2.44'), a + 2, 'two different IPs → +2 total');
  });

  it('Admin panel detail GET — views မတိုး (website visitor မဟုတ်)', async () => {
    const before = (await request(port, `/api/properties/${propId}`, { cookie: adminCookie })).body.property.views;
    await request(port, `/api/properties/${propId}`, { cookie: adminCookie });
    await sleep(350);
    const after = (await request(port, `/api/properties/${propId}`, { cookie: adminCookie })).body.property.views;
    assert.equal(after, before, 'admin detail GET must not increment views');
  });

  it('GET /:id/view-history — returns daily view counts', async () => {
    const res = await request(port, `/api/properties/${propId}/view-history`, { cookie: adminCookie });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.items), 'items must be array');
    assert.ok(res.body.days > 0, 'days must be positive');
    // ရှိပြီးသား view ရှိရင် items ထဲမှာ ပါနေရမယ်
    if (res.body.items.length > 0) {
      assert.ok(res.body.items[0].date, 'item must have date');
      assert.ok(typeof res.body.items[0].views === 'number', 'item must have numeric views');
    }
  });
});

// ============================================================
// 📚 Public Knowledge — category filter (?category=) + per-category cache
// ============================================================
describe('Public Knowledge — category filter', () => {
  it('?category= filters articles and keeps cache keyed per category', async () => {
    // ကဏ္ဍ နှစ်မျိုး ဖြင့် ဆောင်းပါး ဖန်တီး (admin API)
    const mk = (title, category) => request(port, '/api/knowledge', {
      method: 'POST', cookie: adminCookie,
      body: { title, category, body: `Body of ${title}` },
    });
    const a = await mk('Category filter buy test', 'buy');
    const b = await mk('Category filter rent test', 'rent');
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);

    // filter မပါ → အကုန်ပြ (စာရင်းထဲ နှစ်ခုလုံး ရှိရမည်)
    const all = await request(port, '/api/public/knowledge');
    assert.equal(all.status, 200);
    assert.ok(all.body.items.some((x) => x.title === 'Category filter buy test'));
    assert.ok(all.body.items.some((x) => x.title === 'Category filter rent test'));

    // ?category=buy → buy သာ (rent မပါ)
    const buys = await request(port, '/api/public/knowledge?category=buy');
    assert.equal(buys.status, 200);
    assert.ok(buys.body.items.some((x) => x.title === 'Category filter buy test'));
    assert.ok(!buys.body.items.some((x) => x.title === 'Category filter rent test'), 'rent article must not leak into buy filter');
    assert.ok(buys.body.items.every((x) => x.category === 'buy'), 'every returned article must be in buy category');

    // ?category=rent → rent သာ (buy မပါ) — cache က originalUrl အတိုင်း key ခွဲထားလို့
    // ယခင် buy request က rent ရလဒ်ကို မထိခိုက်ရ
    const rents = await request(port, '/api/public/knowledge?category=rent');
    assert.equal(rents.status, 200);
    assert.ok(rents.body.items.some((x) => x.title === 'Category filter rent test'));
    assert.ok(!rents.body.items.some((x) => x.title === 'Category filter buy test'), 'buy article must not leak into rent filter');
    assert.ok(rents.body.items.every((x) => x.category === 'rent'), 'every returned article must be in rent category');

    // မရှိသော ကဏ္ဍ → ဗလာ list (400/error မဟုတ်)
    const none = await request(port, '/api/public/knowledge?category=nonexistent');
    assert.equal(none.status, 200);
    assert.ok(Array.isArray(none.body.items));
    assert.equal(none.body.items.length, 0);

    // ရှင်းလင်းရေး — test ဆောင်းပါးများ ဖျက်
    const list = await request(port, '/api/knowledge', { cookie: adminCookie });
    for (const x of list.body.items) {
      if (x.title === 'Category filter buy test' || x.title === 'Category filter rent test') {
        await request(port, `/api/knowledge/${x.id}`, { method: 'DELETE', cookie: adminCookie });
      }
    }
  });
});

// ============================================================
// 💱 Exchange rates — website ဈေးစစ်ထုတ်မှုအတွက် foreign currency → MMK ပြောင်း
// ============================================================
describe('Exchange rates — foreign price conversion', () => {
  it('priceToKyat: foreign currency → kyat with configured rate, MMK stays as-is', async () => {
    const usd = await priceToKyat(1000, 'USD');
    assert.equal(usd, 1000 * DEFAULT_EXCHANGE_RATES.USD);
    const cny = await priceToKyat(2500000, 'CNY');
    assert.equal(cny, 2500000 * DEFAULT_EXCHANGE_RATES.CNY);
    const mmk = await priceToKyat(450000000, 'MMK');
    assert.equal(mmk, 450000000);
    assert.equal(await priceToKyat(null, 'USD'), null);
    assert.equal(await priceToKyat(100, 'XXX'), null, 'unknown currency without rate → null');
  });

  it('priceTextFor: MMK → သိန်း, foreign → symbol + value', () => {
    assert.ok(priceTextFor(450000000, 'MMK').includes('4,500 သိန်း'));
    assert.equal(priceTextFor(120000, 'USD'), '$120,000');
    assert.equal(priceTextFor(2500000, 'CNY'), 'CN¥2,500,000');
    assert.equal(priceTextFor(50000, 'THB'), '฿50,000');
  });
});

// ============================================================
// 🛒 Wanted Listings — public POST → admin list/patch (match) → delete
// ============================================================
describe('Wanted Listings — buyer posts, agent matches', () => {
  it('public POST /api/public/wanted → 201 + auto-created client linked', async () => {
    const r = await request(port, '/api/public/wanted', {
      method: 'POST',
      body: { name: 'Wanted Test Buyer', phone: '09999999999', property_type: 'condo', purpose: 'sale',
              region: 'Yangon', township: 'Bahan', budget_min: 300000000, budget_max: 500000000, currency: 'MMK', notes: '2 bedroom wanted' },
    });
    assert.equal(r.status, 201);
    assert.ok(r.body.wanted.id > 0);
    assert.equal(r.body.wanted.status, 'new');
    assert.equal(r.body.wanted.currency, 'MMK');
    assert.ok(r.body.wanted.client_id > 0, 'buyer should be auto-linked to a CRM client');
  });

  it('public POST without name → 400', async () => {
    const r = await request(port, '/api/public/wanted', { method: 'POST', body: { phone: '09999999999' } });
    assert.equal(r.status, 400);
  });

  it('public POST without phone/email → 400', async () => {
    const r = await request(port, '/api/public/wanted', { method: 'POST', body: { name: 'No contact' } });
    assert.equal(r.status, 400);
  });

  it('admin list shows it; new-count counts status=new', async () => {
    const l = await request(port, '/api/admin/wanted', { cookie: adminCookie });
    assert.equal(l.status, 200);
    const w = l.body.items.find((x) => x.name === 'Wanted Test Buyer');
    assert.ok(w, 'wanted listing should appear in admin list');
    assert.equal(w.budget_min, '300000000');

    const nc = await request(port, '/api/admin/wanted/new-count', { cookie: adminCookie });
    assert.equal(nc.status, 200);
    assert.ok(nc.body.count >= 1, 'new-count should include the fresh listing');
  });

  it('user without wanted.manage → 403', async () => {
    const r = await request(port, '/api/admin/wanted', { cookie: nopermCookie });
    assert.equal(r.status, 403);
    const d = await request(port, '/api/admin/wanted/new-count', { cookie: nopermCookie });
    assert.equal(d.status, 403);
  });

  it('agent matches a property → status=matched + joined title/code in list', async () => {
    // ကိုက်ညီမည့် စာရင်း ဖန်တီး
    const p = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'Wanted-match condo', type: 'condo', price: 400000000 },
    });
    assert.equal(p.status, 201);
    const propId = p.body.property.id;

    const l = await request(port, '/api/admin/wanted', { cookie: adminCookie });
    const w = l.body.items.find((x) => x.name === 'Wanted Test Buyer');

    // status only — notes မထည့်ဘဲ ထားလျှင် ရှိပြီးသား notes မပျက်ရ
    const patch = await request(port, `/api/admin/wanted/${w.id}`, {
      method: 'PATCH', cookie: adminCookie,
      body: { status: 'contacted' },
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.wanted.status, 'contacted');
    assert.equal(patch.body.wanted.notes, '2 bedroom wanted', 'notes must survive a status-only patch');

    // match — status → matched
    const m = await request(port, `/api/admin/wanted/${w.id}`, {
      method: 'PATCH', cookie: adminCookie,
      body: { status: 'matched', matched_property_id: propId, notes: 'shown the condo' },
    });
    assert.equal(m.status, 200);
    assert.equal(m.body.wanted.status, 'matched');
    assert.equal(m.body.wanted.matched_property_id, propId);

    const l2 = await request(port, '/api/admin/wanted', { cookie: adminCookie });
    const w2 = l2.body.items.find((x) => x.id === w.id);
    assert.ok(w2.matched_property_code, 'list should join matched property code');
    assert.ok(w2.matched_property_title === 'Wanted-match condo', 'list should join matched property title');

    // ရှင်းလင်းရေး — test data ဖျက်
    await request(port, `/api/admin/wanted/${w.id}`, { method: 'DELETE', cookie: adminCookie });
    await request(port, `/api/properties/${propId}`, { method: 'DELETE', cookie: adminCookie });
  });

  it('delete wanted → 200 and gone from list', async () => {
    const c = await request(port, '/api/public/wanted', {
      method: 'POST', body: { name: 'Wanted Delete Me', phone: '09888888888' },
    });
    const id = c.body.wanted.id;
    const d = await request(port, `/api/admin/wanted/${id}`, { method: 'DELETE', cookie: adminCookie });
    assert.equal(d.status, 200);
    const l = await request(port, '/api/admin/wanted', { cookie: adminCookie });
    assert.ok(!l.body.items.some((x) => x.id === id), 'deleted wanted should be gone');
  });
});

// ============================================================
// 🏪 Public Marketplace — Agent အကောင့် (register/portal/isolation/quota)
// ============================================================
describe('Public Marketplace — Agent accounts', () => {
  const agentBody = (over = {}) => ({
    full_name: 'Alice Agent', email: 'alice@test.com', phone: '09123456789',
    password: 'alicepass123', agency_name: 'Alice Properties', ...over,
  });

  it('register → 201 role=agent, auto-login, unlimited listing_limit', async () => {
    const r = await request(port, '/api/auth/register', { method: 'POST', body: agentBody() });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.role, 'agent');
    assert.equal(r.body.user.agency_name, 'Alice Properties');
    assert.equal(r.body.user.listing_limit, 999999);
    assert.ok(r.cookie, 'register should auto-login (session cookie)');
    assert.ok(r.csrf, 'register should set CSRF cookie');
  });

  it('register duplicate email → 409', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST', body: agentBody({ full_name: 'Alice 2', phone: '09111111111' }),
    });
    assert.equal(r.status, 409);
  });

  it('register invalid email / short password → 400', async () => {
    const bad1 = await request(port, '/api/auth/register', { method: 'POST', body: agentBody({ email: 'not-an-email' }) });
    assert.equal(bad1.status, 400);
    const bad2 = await request(port, '/api/auth/register', { method: 'POST', body: agentBody({ password: 'short' }) });
    assert.equal(bad2.status, 400);
  });

  it('login by email works for agent', async () => {
    const r = await login(port, 'alice@test.com', 'alicepass123');
    assert.ok(r.cookie);
    assert.equal(r.body.user.role, 'agent');
  });

  it('agent portal requires agent role (staff → 403)', async () => {
    const r = await request(port, '/api/agent/me', { cookie: staffCookie });
    assert.equal(r.status, 403);
  });

  it('agent creates own listing → auto-publish to public site', async () => {
    const alice = await login(port, 'alice@test.com', 'alicepass123');
    const c = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: alice.cookie, csrfCookie: alice.csrf, csrfHeader: alice.csrf,
      body: { title: 'Alice Test House', type: 'house', purpose: 'sale', price: 250000000, currency: 'MMK', township: 'Bahan', region: 'Yangon' },
    });
    assert.equal(c.status, 201);
    assert.equal(c.body.property.owner_user_id, alice.body.user.id);
    assert.equal(c.body.property.is_active, true, 'auto-publish');
    assert.match(c.body.property.code, /^TEST-\d{4}$/);
    const pub = await request(port, '/api/public/properties');
    assert.ok(pub.body.items.some((p) => p.id === c.body.property.id), 'agent listing should be publicly visible');
  });

  it('tenant isolation — other agent cannot edit/delete own listing', async () => {
    const alice = await login(port, 'alice@test.com', 'alicepass123');
    const bobReg = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Bob Agent', email: 'bob@test.com', phone: '09876543210', password: 'bobpass123', agency_name: 'Bob Realty' },
    });
    assert.equal(bobReg.status, 201);
    const bob = await login(port, 'bob@test.com', 'bobpass123');
    const mine = await request(port, '/api/agent/properties', { cookie: alice.cookie });
    const pid = mine.body.items[0].id;
    const put = await request(port, `/api/agent/properties/${pid}`, {
      method: 'PUT', cookie: bob.cookie, csrfCookie: bob.csrf, csrfHeader: bob.csrf, body: { title: 'hacked' },
    });
    assert.equal(put.status, 404, 'other agent should not see/edit foreign listing');
    const del = await request(port, `/api/agent/properties/${pid}`, {
      method: 'DELETE', cookie: bob.cookie, csrfCookie: bob.csrf, csrfHeader: bob.csrf,
    });
    assert.equal(del.status, 404);
    const bobList = await request(port, '/api/agent/properties', { cookie: bob.cookie });
    assert.equal(bobList.body.total, 0);
  });

  it('free posting — unlimited listings (no quota)', async () => {
    const alice = await login(port, 'alice@test.com', 'alicepass123');
    // Alice already has 1 → add 5 more (ယခင် free-tier limit 5 ကို ကျော်လွန်၍လည်း ရသည်)
    for (let i = 0; i < 5; i++) {
      const c = await request(port, '/api/agent/properties', {
        method: 'POST', cookie: alice.cookie, csrfCookie: alice.csrf, csrfHeader: alice.csrf,
        body: { title: `Alice Free Listing ${i + 2}`, type: 'land', purpose: 'sale', price: 100000000, currency: 'MMK' },
      });
      assert.equal(c.status, 201, `listing ${i + 2} should post (free/unlimited)`);
    }
  });

  it('public agent profile shows active listings', async () => {
    const alice = await login(port, 'alice@test.com', 'alicepass123');
    const prof = await request(port, `/api/public/agents/${alice.body.user.id}`);
    assert.equal(prof.status, 200);
    assert.equal(prof.body.agent.full_name, 'Alice Agent');
    assert.ok(prof.body.listings.length >= 6, 'profile should list all agent active listings (unlimited)');
    const dir = await request(port, '/api/public/agents');
    assert.ok(dir.body.items.some((a) => a.id === alice.body.user.id), 'directory should include agent');
  });

  it('toggle active hides from public; delete removes own listing', async () => {
    const alice = await login(port, 'alice@test.com', 'alicepass123');
    const mine = await request(port, '/api/agent/properties', { cookie: alice.cookie });
    const pid = mine.body.items[0].id;
    const off = await request(port, `/api/agent/properties/${pid}/active`, {
      method: 'PATCH', cookie: alice.cookie, csrfCookie: alice.csrf, csrfHeader: alice.csrf, body: { is_active: false },
    });
    assert.equal(off.body.property.is_active, false);
    const pub = await request(port, '/api/public/properties');
    assert.ok(!pub.body.items.some((p) => p.id === pid), 'inactive listing should hide from public');
    const del = await request(port, `/api/agent/properties/${pid}`, {
      method: 'DELETE', cookie: alice.cookie, csrfCookie: alice.csrf, csrfHeader: alice.csrf,
    });
    assert.equal(del.status, 200);
    const after = await request(port, '/api/agent/properties', { cookie: alice.cookie });
    assert.ok(!after.body.items.some((p) => p.id === pid), 'deleted listing should be gone');
  });
});

// ============================================================
// 🚩 Listing reports (scam/spam ကာကွယ်ရေး)
// ============================================================
describe('Listing reports — public 🚩 + admin resolve/takedown', () => {
  let reportPropId = null;

  it('public report → 201 · admin list shows it', async () => {
    // agent alice (marketplace tests မှ) ရှိပြီးသား — သူ့စာရင်း တစ်ခုကို report လုပ်သည်
    const alice = await login(port, 'alice@test.com', 'alicepass123');
    const mine = await request(port, '/api/agent/properties', { cookie: alice.cookie });
    reportPropId = mine.body.items[0].id;
    assert.ok(reportPropId, 'alice should have a listing to report');

    const r = await request(port, `/api/public/properties/${reportPropId}/report`, {
      method: 'POST',
      body: { reason: 'အတုအယောင် / မရှိသော စာရင်း', details: 'ဖုန်းကိုင်လို့ မရပါ', name: 'Khaing', phone: '0912345678' },
    });
    assert.equal(r.status, 201);

    const list = await request(port, '/api/properties/reports?status=open', { cookie: adminCookie });
    assert.equal(list.status, 200);
    assert.ok(list.body.open_count >= 1, 'admin should see open report count');
    const found = list.body.items.find((x) => x.property_id === reportPropId);
    assert.ok(found, 'report should appear in admin list');
    assert.equal(found.reason, 'အတုအယောင် / မရှိသော စာရင်း');
    assert.equal(found.reporter_name, 'Khaing');
  });

  it('report missing reason → 400', async () => {
    const r = await request(port, `/api/public/properties/${reportPropId}/report`, {
      method: 'POST',
      body: { details: 'no reason' },
    });
    assert.equal(r.status, 400);
  });

  it('admin resolve → status resolved', async () => {
    const list = await request(port, '/api/properties/reports?status=open', { cookie: adminCookie });
    const rep = list.body.items.find((x) => x.property_id === reportPropId);
    const r = await request(port, `/api/properties/reports/${rep.id}`, {
      method: 'PATCH', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { status: 'resolved' },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.report.status, 'resolved');
  });

  it('staff without properties.edit permission → 403', async () => {
    const list = await request(port, '/api/properties/reports', { cookie: nopermCookie });
    assert.equal(list.status, 403);
  });

  it('admin takedown deletes the listing and closes report', async () => {
    // report အသစ် တစ်ခု ပြန်ဖွင့်
    await request(port, `/api/public/properties/${reportPropId}/report`, {
      method: 'POST',
      body: { reason: 'Spam / ကြော်ငြာ လွန်း', name: 'Moe' },
    });
    const list = await request(port, '/api/properties/reports?status=open', { cookie: adminCookie });
    const rep = list.body.items.find((x) => x.property_id === reportPropId);
    const r = await request(port, `/api/properties/reports/${rep.id}`, {
      method: 'DELETE', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.property_deleted, true);
    const gone = await request(port, `/api/public/properties/${reportPropId}`);
    assert.equal(gone.status, 404, 'listing should be gone after takedown');
  });
});

// ============================================================
// 💰 Monetization — Agent လစဉ်ကြေးစနစ် (inquiry routing + direct contact)
// ကုမ္ပဏီက ငွေကောက်ခံမည့်အချိန်ကို ရွေးနိုင်: free (အားလုံး) / trial (ရက်အထိ) / paid
// paid ပေးထားသော agent သာ ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင် — မပေးရသေးသူ → Company မှတဆင့်
// ============================================================
describe('Monetization — inquiry routing & direct contact', () => {
  let aliceId = null;
  let alicePropId = null;

  it('free mode (default) — inquiry routed to agent, detail has direct contact', async () => {
    const alice = await login(port, 'alice@test.com', 'alicepass123');
    aliceId = alice.body.user.id;
    const mine = await request(port, '/api/agent/properties', { cookie: alice.cookie });
    alicePropId = mine.body.items[0].id;
    assert.ok(alicePropId, 'alice should have a listing');

    const r = await request(port, '/api/public/inquiries', {
      method: 'POST',
      body: { property_id: alicePropId, name: 'Buyer U', phone: '09987654321', message: 'ဈေး ညှိနိုင်လား?' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.inquiry.routed_to, 'agent', 'free mode → agent routed');

    const inbox = await request(port, '/api/agent/inquiries', { cookie: alice.cookie });
    assert.ok(inbox.body.items.some((i) => i.id === r.body.inquiry.id), 'agent inbox shows inquiry in free mode');

    const pub = await request(port, `/api/public/properties/${alicePropId}`);
    assert.equal(pub.body.property.direct_contact, true, 'free mode → direct contact available');
    assert.equal(pub.body.property.owner.id, aliceId);
    assert.ok(pub.body.property.owner.phone, 'owner phone exposed in free mode');
  });

  it('paid mode — free agent: inquiry routed to company, contact hidden', async () => {
    const s = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { monetization_mode: 'paid' },
    });
    assert.equal(s.status, 200);

    const alice = await login(port, 'alice@test.com', 'alicepass123');
    const r = await request(port, '/api/public/inquiries', {
      method: 'POST',
      body: { property_id: alicePropId, name: 'Buyer V', phone: '09111110000', message: 'test' },
    });
    assert.equal(r.body.inquiry.routed_to, 'company', 'paid mode + free agent → company routed');

    const inbox = await request(port, '/api/agent/inquiries', { cookie: alice.cookie });
    assert.ok(!inbox.body.items.some((i) => i.id === r.body.inquiry.id), 'free agent inbox must NOT show company-routed inquiry');

    const pub = await request(port, `/api/public/properties/${alicePropId}`);
    assert.equal(pub.body.property.direct_contact, false, 'paid mode + free agent → no direct contact');
    assert.equal(pub.body.property.owner.phone, '', 'owner phone hidden for free agent in paid mode');
    assert.equal(pub.body.property.owner.email, '', 'owner email hidden for free agent in paid mode');

    const prof = await request(port, `/api/public/agents/${aliceId}`);
    assert.equal(prof.body.agent.direct_contact, false, 'agent profile hides direct contact in paid mode');
    assert.equal(prof.body.agent.phone, '', 'agent profile phone hidden');

    const dir = await request(port, '/api/public/agents');
    const meInDir = dir.body.items.find((a) => a.id === aliceId);
    assert.ok(meInDir, 'agent should appear in directory');
    assert.equal(meInDir.phone, '', 'directory must hide free agent phone in paid mode');
    assert.equal(meInDir.direct_contact, false, 'directory marks free agent as non-direct');
  });

  it('admin marks agent paid → direct contact restored + inbox works', async () => {
    const u = await request(port, `/api/admin/users/${aliceId}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { plan_tier: 'paid', plan_until: null },
    });
    assert.equal(u.status, 200);

    const alice = await login(port, 'alice@test.com', 'alicepass123');
    const me = await request(port, '/api/agent/me', { cookie: alice.cookie });
    assert.equal(me.body.paid, true);
    assert.equal(me.body.direct_contact, true);
    assert.equal(me.body.monetization.mode, 'paid');

    const pub = await request(port, `/api/public/properties/${alicePropId}`);
    assert.equal(pub.body.property.direct_contact, true, 'paid agent → direct contact restored');
    assert.ok(pub.body.property.owner.phone, 'paid agent phone visible');

    const dir = await request(port, '/api/public/agents');
    const meInDir = dir.body.items.find((a) => a.id === aliceId);
    assert.equal(meInDir.direct_contact, true, 'directory marks paid agent as direct');
    assert.ok(meInDir.phone, 'directory shows paid agent phone');

    const r = await request(port, '/api/public/inquiries', {
      method: 'POST',
      body: { property_id: alicePropId, name: 'Buyer W', phone: '09222220000' },
    });
    assert.equal(r.body.inquiry.routed_to, 'agent', 'paid agent → inquiry to agent');
    const inbox = await request(port, '/api/agent/inquiries', { cookie: alice.cookie });
    assert.ok(inbox.body.items.some((i) => i.id === r.body.inquiry.id), 'paid agent inbox shows inquiry');
  });

  it('trial mode — free until future date, then paid rules apply', async () => {
    const s = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { monetization_mode: 'trial', monetization_free_until: '2999-01-01' },
    });
    assert.equal(s.status, 200);
    const pub = await request(port, `/api/public/properties/${alicePropId}`);
    assert.equal(pub.body.property.direct_contact, true, 'trial period → still direct');
  });

  it('cleanup — restore totally-free mode and free plan', async () => {
    await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { monetization_mode: 'free', monetization_free_until: '' },
    });
    await request(port, `/api/admin/users/${aliceId}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { plan_tier: 'free', plan_until: null },
    });
    const pub = await request(port, `/api/public/properties/${alicePropId}`);
    assert.equal(pub.body.property.direct_contact, true, 'back to free → direct contact everywhere');
  });
});
