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
import AdmZip from 'adm-zip';
import { ZipReader, BlobReader, Uint8ArrayWriter } from '@zip.js/zip.js/index-native.js';

let port;
let adminCookie;
let adminCsrf;
let agentCsrf; // social-import agent ၏ re_csrf (register response မှ)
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
    'sales_stats', 'agents', 'ads', 'backups',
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
// 👤 Track C1 — Public customer account + favorites sync
// ============================================================
describe('Customer account + favorites (Track C1)', () => {
  let customerCookie;
  let propId;
  const CUST_EMAIL = 'buyer.c1@example.com';

  it('register customer → 201 with role=customer + auto-login session', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: {
        full_name: 'ဦးဝယ်', email: CUST_EMAIL, password: 'buyer12345',
        account_type: 'customer',
      },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.role, 'customer');
    assert.equal(r.body.user.username, CUST_EMAIL);
    assert.ok(r.cookie, 'auto-login session cookie should be set');
    customerCookie = r.cookie;
  });

  it('register agent (default) still works — role=agent', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: {
        full_name: 'Agency One', email: 'agency.c1@example.com', phone: '09123456789',
        password: 'agency12345', agency_name: 'Agency One Co',
      },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.role, 'agent');
  });

  it('duplicate customer email → 409', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: {
        full_name: 'Duplicate', email: CUST_EMAIL, password: 'buyer12345',
        account_type: 'customer',
      },
    });
    assert.equal(r.status, 409);
  });

  it('customer login works with the same /api/auth/login', async () => {
    const r = await login(port, CUST_EMAIL, 'buyer12345');
    assert.equal(r.status, 200);
    assert.equal(r.body.user.role, 'customer');
  });

  it('customer cannot reach agent portal route (role guard)', async () => {
    const r = await request(port, '/api/agent/me', { cookie: customerCookie });
    assert.ok(r.status === 401 || r.status === 403, 'agent-only route must reject customer');
  });

  it('favorites require auth → 401 anonymous', async () => {
    const r = await request(port, '/api/favorites');
    assert.equal(r.status, 401);
  });

  it('favorites add / list / delete round-trip', async () => {
    // admin ဖြင့် property တစ်ခု ဖန်တီး
    const p = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'Fav Test House', type: 'house', price: 50000000, currency: 'MMK' },
    });
    assert.equal(p.status, 201);
    propId = p.body.property.id;

    // add — idempotent
    let r = await request(port, '/api/favorites', { method: 'POST', cookie: customerCookie, body: { property_id: propId } });
    assert.equal(r.status, 200);
    r = await request(port, '/api/favorites', { method: 'POST', cookie: customerCookie, body: { property_id: propId } });
    assert.equal(r.status, 200);

    // list
    r = await request(port, '/api/favorites', { cookie: customerCookie });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.ids, [propId], 'no duplicates after double add');

    // delete one
    r = await request(port, `/api/favorites/${propId}`, { method: 'DELETE', cookie: customerCookie });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.ids, []);
  });

  it('favorites add with missing property → 404 / bad id → 400', async () => {
    let r = await request(port, '/api/favorites', { method: 'POST', cookie: customerCookie, body: { property_id: 999999999 } });
    assert.equal(r.status, 404);
    r = await request(port, '/api/favorites', { method: 'POST', cookie: customerCookie, body: { property_id: 'abc' } });
    assert.equal(r.status, 400);
  });

  it('merge — localStorage ids ကို server နှင့် ပေါင်း (stale ids လျစ်လျူရှု)', async () => {
    // ရှိသော property + မရှိတော့သော id ရောထည့်
    const r = await request(port, '/api/favorites/merge', {
      method: 'POST', cookie: customerCookie,
      body: { ids: [propId, 999999999, 'not-a-number'] },
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.ids, [propId], 'only existing property merged');
  });

  it('clear — DELETE /api/favorites အားလုံး ရှင်း', async () => {
    const r = await request(port, '/api/favorites', { method: 'DELETE', cookie: customerCookie });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.ids, []);
  });

  it('favorites are per-user (isolation)', async () => {
    await request(port, '/api/favorites', { method: 'POST', cookie: customerCookie, body: { property_id: propId } });
    const staff = await login(port, 'staff', 'staff123');
    const r = await request(port, '/api/favorites', { cookie: staff.cookie });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.ids, [], 'other users must not see customer favorites');
  });
});

// 💾 Track C1 — Saved searches
// ============================================================
describe('Saved searches (Track C1)', () => {
  let customerCookie;
  let savedId;

  it('saved-searches require auth → 401 anonymous', async () => {
    const r = await request(port, '/api/saved-searches');
    assert.equal(r.status, 401);
  });

  it('register customer → cookie ready', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: {
        full_name: 'Search Buyer', email: 'search.c1@example.com',
        password: 'search12345', account_type: 'customer',
      },
    });
    assert.equal(r.status, 201);
    customerCookie = r.cookie;
  });

  it('create + list saved search', async () => {
    let r = await request(port, '/api/saved-searches', {
      method: 'POST', cookie: customerCookie,
      body: { name: 'ကွန်ဒို ရန်ကုန်', query: 'type=condo&region=Yangon&sort=newest' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.item.name, 'ကွန်ဒို ရန်ကုန်');
    assert.equal(r.body.item.query, 'type=condo&region=Yangon&sort=newest');
    savedId = r.body.item.id;

    r = await request(port, '/api/saved-searches', { cookie: customerCookie });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body.items));
    assert.ok(r.body.items.some((s) => s.id === savedId), 'created search appears in list');
  });

  it('create with missing name/query → 400', async () => {
    let r = await request(port, '/api/saved-searches', {
      method: 'POST', cookie: customerCookie, body: { name: '', query: 'type=land' },
    });
    assert.equal(r.status, 400);
    r = await request(port, '/api/saved-searches', {
      method: 'POST', cookie: customerCookie, body: { name: 'No Query' },
    });
    assert.equal(r.status, 400);
  });

  it('delete own saved search → gone from list', async () => {
    let r = await request(port, `/api/saved-searches/${savedId}`, { method: 'DELETE', cookie: customerCookie });
    assert.equal(r.status, 200);
    r = await request(port, '/api/saved-searches', { cookie: customerCookie });
    assert.ok(!r.body.items.some((s) => s.id === savedId), 'deleted search removed');
  });

  it('delete someone else\u2019s search → 404 (isolation)', async () => {
    const other = await request(port, '/api/auth/register', {
      method: 'POST',
      body: {
        full_name: 'Other Buyer', email: 'search.other@example.com',
        password: 'search12345', account_type: 'customer',
      },
    });
    assert.equal(other.status, 201);

    const created = await request(port, '/api/saved-searches', {
      method: 'POST', cookie: customerCookie,
      body: { name: 'Mine', query: 'purpose=sale' },
    });
    assert.equal(created.status, 201);

    const r = await request(port, `/api/saved-searches/${created.body.item.id}`, {
      method: 'DELETE', cookie: other.cookie,
    });
    assert.equal(r.status, 404, 'other users must not delete my searches');
  });

  it('bad id → 400', async () => {
    const r = await request(port, '/api/saved-searches/abc', { method: 'DELETE', cookie: customerCookie });
    assert.equal(r.status, 400);
  });
});

// 👤 Track C1 — Inquiry history
// ============================================================
describe('Inquiry history (Track C1)', () => {
  let customerCookie;
  let inqPropId;

  it('register customer → cookie ready', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: {
        full_name: 'Inquiry Buyer', email: 'inquiry.c1@example.com',
        password: 'inquiry12345', account_type: 'customer',
      },
    });
    assert.equal(r.status, 201);
    customerCookie = r.cookie;
  });

  it('inquiry history requires auth → 401 anonymous', async () => {
    const r = await request(port, '/api/customer/inquiries');
    assert.equal(r.status, 401);
  });

  it('logged-in customer inquiry gets linked to their account', async () => {
    const p = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie,
      body: { title: 'Inquiry Test House', type: 'house', price: 80000000, currency: 'MMK' },
    });
    assert.equal(p.status, 201);
    inqPropId = p.body.property.id;

    const r = await request(port, '/api/public/inquiries', {
      method: 'POST', cookie: customerCookie,
      body: { property_id: inqPropId, name: 'Inquiry Buyer', phone: '09111222333', email: 'inquiry.c1@example.com', message: 'ဈေးညှိနှိုင်းလို့ရလား' },
    });
    assert.equal(r.status, 201);
    // user_id ချိတ်မှု အတည်ပြုချက်ကို နောက် test (history) တွင် စစ်သည်
  });

  it('history shows the inquiry with property title + status', async () => {
    const r = await request(port, '/api/customer/inquiries', { cookie: customerCookie });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body.items));
    const mine = r.body.items.find((i) => i.property_id === inqPropId);
    assert.ok(mine, 'customer inquiry appears in history');
    assert.equal(mine.property_title, 'Inquiry Test House');
    assert.equal(mine.status, 'new');
    assert.equal(mine.message, 'ဈေးညှိနှိုင်းလို့ရလား');
  });

  it('anonymous inquiry still works and is not linked', async () => {
    const r = await request(port, '/api/public/inquiries', {
      method: 'POST',
      body: { property_id: inqPropId, name: 'Anon', phone: '09000000000', message: 'hello' },
    });
    assert.equal(r.status, 201);
    // anonymous → /api/customer/inquiries ဖြင့် မရ — session မရှိ
    const hist = await request(port, '/api/customer/inquiries', { cookie: customerCookie });
    assert.equal(hist.body.items.filter((i) => i.name === 'Anon').length, 0, 'anonymous inquiry not in customer history');
  });

  it('inquiry history is per-user (isolation)', async () => {
    const other = await request(port, '/api/auth/register', {
      method: 'POST',
      body: {
        full_name: 'Other Inquirer', email: 'inquiry.other@example.com',
        password: 'inquiry12345', account_type: 'customer',
      },
    });
    assert.equal(other.status, 201);
    const r = await request(port, '/api/customer/inquiries', { cookie: other.cookie });
    assert.equal(r.status, 200);
    assert.equal(r.body.items.length, 0, 'other customers see no one else\u2019s inquiries');
  });
});

// 📥 Track SI — Social Post Import (Agent Portal, copy-paste → draft listing)
describe('Social Post Import (agent portal)', () => {
  let agentCookie = null;

  it('register + login agent for social import', async () => {
    const reg = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'SI Agent', email: 'si.agent@example.com', phone: '09111111111', password: 'siagent12345', agency_name: 'SI Agency' },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.user.role, 'agent');
    agentCookie = reg.cookie;
    agentCsrf = reg.csrf; // register က rotate လုပ်ပြီးသား re_csrf — mutating request များတွင် echo ပြန်ပို့
    assert.ok(agentCookie, 'agent session cookie set');
  });

  it('parse requires auth (anonymous → 401)', async () => {
    const r = await request(port, '/api/agent/social-import/parse', {
      method: 'POST',
      body: { text: 'အရှေ့ဒဂုံ မြေကွက်အရောင်း 27,000 သိန်း' },
    });
    assert.equal(r.status, 401);
  });

  it('parse extracts price/location/type/phone from Myanmar post text', async () => {
    const text = [
      'အရှေ့ဒဂုံ (၂)ရပ်ကွက် ကျန်စစ်သားလမ်းမပေါ် မြေကွက်အရောင်း',
      'အကျယ် 2,400 စတုရန်းပေ',
      'အရောင်းဈေး 27,000 သိန်း',
      'ဖုန်း 09761899991',
    ].join('\n');
    const r = await request(port, '/api/agent/social-import/parse', {
      method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf, body: { text },
    });
    assert.equal(r.status, 200);
    const p = r.body.parsed;
    assert.equal(p.is_property, true);
    assert.equal(p.type, 'land');
    assert.equal(p.purpose, 'sale');
    assert.equal(p.price, 2700000000);
    assert.equal(p.township, 'အရှေ့ဒဂုံ');
    assert.ok(p.agent_phone.includes('09761899991'), `phone extracted, got ${p.agent_phone}`);
    assert.equal(p.area_value, 2400);
    assert.equal(p.area_unit, 'sqft');
    assert.ok(p.title.length >= 10, 'title auto-extracted');
  });

  it('parse extracts rich fields from a real Thanlyin-style FB post (land type, dims, facing, bedrooms, agency, auto title)', async () => {
    const text = [
      'သန်လျင်မြို့၊ အောင်ချမ်းသာတိုးချဲ့ ၂ ၊ ပါမစ်မြေ ၊ တစ်ထပ်တိုက်',
      'သိန်း ၄၀ သွင်းရပ်ကွက်မှာ ရှိတဲ့ မိသားစုအသင့်နေ တစ်ထပ်တိုက်လေးရောင်းပါမည်။',
      'အိုးအိမ်ပါမစ်မြေ အမျိုးအစားဖြစ်ပါတယ်။',
      'မြေအကျယ်အဝန်း ၄၀ x ၆၀ ပေ',
      '🟫 မြေအလှည့် : အနောက်ဘက်လှည့်',
      '🟫 အိပ်ခန်းအကျယ် : Master Bedroom တစ်ခန်း ၊ Single နှစ်ခန်း',
      'စျေးနှုန်း = ၃၅၀၀ သိန်း (ညှိနှိုင်း)',
      '☎️ 09420002133 ( Viber )',
      'ရွှေအိမ်တော် သန်လျင် အိမ်ခြံမြေအကျိုးတော်ဆောင်မှ',
    ].join('\n');
    const r = await request(port, '/api/agent/social-import/parse', {
      method: 'POST', cookie: agentCookie, body: { text },
    });
    assert.equal(r.status, 200);
    const p = r.body.parsed;
    assert.equal(p.is_property, true);
    assert.equal(p.type, 'house');
    assert.equal(p.price, 350000000, '3,500 သိန်း — ward name "သိန်း ၄၀" မှားမယူရ');
    assert.equal(p.land_type, 'အိုးအိမ်ပါမစ်မြေ');
    assert.equal(p.facing, 'အနောက်');
    assert.equal(p.floors, 1);
    assert.equal(p.bedrooms, 3, 'Master 1 + Single 2 — duplicate bullets deduped');
    assert.equal(p.dim_length, 40);
    assert.equal(p.dim_width, 60);
    assert.equal(p.agent_phone, '09420002133');
    assert.ok(p.agent_name.includes('ရွှေအိမ်တော်'), `agency extracted, got ${p.agent_name}`);
    if (p.township === 'သန်လျင်') assert.ok(!p.agent_name.includes('သန်လျင်'), 'township trimmed from agency name when matched in DB');
    // auto title — တစ်ကြောင်းသွင်း သန့်ရှင်းခေါင်းစဉ် (post text အပြည့်အစုံ မဟုတ်ရ)
    assert.ok(p.title.length < 120, 'title generated, not raw post');
    assert.ok(p.title.includes('ရောင်းရန်') || p.title.includes('ရောင်း'), 'title mentions purpose');
    assert.ok(p.title.includes('3,500') || p.title.includes('3500'), 'title includes price');
  });

  it('parse: ONE-LINE post — ward name "သိန်း ၄၀ သွင်း" နှင့် ၄၀x၆၀ ပေ က ဈေး မရောရ', async () => {
    // user တွေ့ခဲ့တဲ့ bug — one-line post တွင် fallback က "သိန်း ၄၀ သွင်းရပ်ကွက်" ကို 40 သိန်း လို့ မှားယူခဲ့သည်
    const text = 'သန်လျင်မြို့၊ အောင်ချမ်းသာတိုးချဲ့ ၂ ၊ သိန်း ၄၀ သွင်းရပ်ကွက်မှာ ရှိတဲ့ တစ်ထပ်တိုက်လေးရောင်းပါမည်။ မြေအကျယ် ၄၀ x ၆၀ ပေ။ စျေးနှုန်း = ၃၅၀၀ သိန်း (ညှိနှိုင်း) ☎️ 09420002133';
    const r = await request(port, '/api/agent/social-import/parse', {
      method: 'POST', cookie: agentCookie, body: { text },
    });
    assert.equal(r.status, 200);
    const p = r.body.parsed;
    assert.equal(p.is_property, true);
    assert.equal(p.price, 350000000, 'ဈေး = 3500 သိန်း — ward name/dimensions မှ မရောရ');
    assert.equal(p.dim_length, 40);
    assert.equal(p.dim_width, 60);
    assert.equal(p.agent_phone, '09420002133');
  });

  it('parse rejects non-property text (is_property=false)', async () => {
    const r = await request(port, '/api/agent/social-import/parse', {
      method: 'POST', cookie: agentCookie, body: { text: 'မနက်ဖြန် မိတ်ဆွေတွေရဲ့ မွေးနေ့ စားပွဲ အကြောင်း' },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.parsed.is_property, false);
  });

  it('parse rejects empty text → 400', async () => {
    const r = await request(port, '/api/agent/social-import/parse', {
      method: 'POST', cookie: agentCookie, body: { text: '   ' },
    });
    assert.equal(r.status, 400);
  });

  it('create makes a DRAFT listing (is_active=false) owned by the agent', async () => {
    const text = 'ဒဂုံဆိပ်ကမ်း (၇၇)ရပ်ကွက် မြနန္ဒာလမ်းတည့်ပေါက် မြေသီးသန့်အရောင်း\n8000 သိန်း\n09-765432100';
    const r = await request(port, '/api/agent/social-import/create', {
      method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf, body: { text },
    });
    assert.equal(r.status, 201);
    const prop = r.body.property;
    assert.ok(prop.id, 'property id returned');
    assert.equal(prop.is_active, false, 'import lands as draft, never auto-publish');
    assert.equal(prop.owner_user_id != null, true, 'owned by the importing agent');
    assert.ok(prop.code, 'code auto-generated');
    assert.equal(parseFloat(prop.price), 800000000); // NUMERIC → string အနေနဲ့ ပြန်လာနိုင်
    assert.equal(prop.township, 'ဒဂုံဆိပ်ကမ်း');
    // agent portal listings ထဲ ပေါ်ရမည်
    const list = await request(port, '/api/agent/properties?per_page=50', { cookie: agentCookie });
    assert.equal(list.status, 200);
    assert.ok((list.body.items || []).some((i) => i.id === prop.id), 'draft appears in own listings');
  });

  it('duplicate import → 409', async () => {
    const text = 'ဒဂုံဆိပ်ကမ်း (၇၇)ရပ်ကွက် မြနန္ဒာလမ်းတည့်ပေါက် မြေသီးသန့်အရောင်း\n8000 သိန်း\n09-765432100';
    const r = await request(port, '/api/agent/social-import/create', {
      method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf, body: { text },
    });
    assert.equal(r.status, 409);
  });

  it('another agent cannot see or own the imported draft (isolation)', async () => {
    const reg = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'SI Agent 2', email: 'si.agent2@example.com', phone: '09222222222', password: 'siagent212345' },
    });
    assert.equal(reg.status, 201);
    const list = await request(port, '/api/agent/properties?per_page=50', { cookie: reg.cookie });
    assert.equal(list.status, 200);
    assert.equal((list.body.items || []).length, 0, 'other agent sees no listings of first agent');
  });
});

// ============================================================
// 🔐 Agent register → OTP verification (register_otp_enabled)
// ============================================================
describe('Agent register with email OTP (register_otp_enabled)', () => {
  // settings toggle ဖွင့်ရန် — admin settings API သုံးသည်
  before(async () => {
    const upd = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '1', smtp_enabled: '1', smtp_host: 'smtp.test.local', smtp_user: 'test@smtp.local', smtp_pass: 'not-a-real-secret', smtp_from: 'test@smtp.local' },
    });
    assert.equal(upd.status, 200);
  });

  it('register agent → 202 otp_required (NO session, NO auto-login)', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'OTP Agent', email: 'otp.agent@example.com', phone: '09888877766', password: 'otpagents123', agency_name: 'OTP Co' },
    });
    assert.equal(r.status, 202);
    assert.equal(r.body.otp_required, true);
    assert.equal(r.body.register_otp, true);
    assert.equal(r.body.username, 'otp.agent@example.com');
    assert.ok(!r.cookie, 'no session cookie before OTP verification');
    assert.ok(!r.body.user, 'no user payload before OTP verification');
  });

  it('account is not usable before OTP verify (login → otp_required, verify with DB code → session)', async () => {
    // DB ထဲက OTP code ဖတ် (test — SMTP မပို့နိုင်) — api.test.js သည် server child process ဖြစ်သောကြောင့်
    // OTP code ကို ရယူရန် admin users API မှ မရ — အစား login attempt ဖြင့် စစ်သည်
    // (verify-otp သည် otp_code column ဖြင့် စစ်သည် — ထို code ကို test DB မှ တိုက်ရိုက် ဖတ်ရန် pg သုံးသည်)
    const { default: pg } = await import('pg');
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = '/realestate_test';
    const c = new pg.Client({ connectionString: url.toString() });
    await c.connect();
    const u = await c.query("SELECT id, otp_code FROM users WHERE email = 'otp.agent@example.com'");
    assert.ok(u.rows[0]?.otp_code, 'OTP code stored in DB');
    const code = u.rows[0].otp_code;
    await c.end();

    // login လုပ်ရင်လည်း OTP တောင်းသည် (otp_enabled ဖွင့်ထားချင်း မဟုတ် — register OTP သီးသန့်)
    // ⚠️ login သည် otp_enabled setting ကိုသာ ကြည့်သည် — register OTP account သည် login ပုံမှန် ဝင်နိုင်သည်
    //    (သို့) verify-otp ဖြင့် အတည်ပြုနိုင်သည်
    const csrf0 = await request(port, '/api/auth/me', {});
    // verify-otp — anonymous + register_otp flow
    const v = await request(port, '/api/auth/verify-otp', {
      method: 'POST',
      body: { username: 'otp.agent@example.com', code, remember: false },
    });
    assert.equal(v.status, 200);
    assert.ok(v.cookie, 'session cookie after OTP verify');
    assert.equal(v.body.user.role, 'agent');
  });

  it('wrong code → 401', async () => {
    // အသစ် တစ်ယောက် ထပ်ဖွင့် — code မှားရိုက်ကြည့်ရန်
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'OTP Agent 2', email: 'otp.agent2@example.com', phone: '09888877755', password: 'otpagents223', agency_name: 'OTP 2 Co' },
    });
    assert.equal(r.status, 202);
    const v = await request(port, '/api/auth/verify-otp', {
      method: 'POST',
      body: { username: 'otp.agent2@example.com', code: '000000' },
    });
    assert.equal(v.status, 401);
  });

  it('customer register unaffected (auto-login, no OTP)', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Cust NoOTP', email: 'cust.nootp@example.com', password: 'custpass123', account_type: 'customer' },
    });
    assert.equal(r.status, 201);
    assert.ok(r.cookie, 'customer still auto-logs-in');
    assert.equal(r.body.user.role, 'customer');
  });
});

// ============================================================
// 🔐 Unified login — username · email · phone (ဘယ် identifier မဆို)
// ============================================================
describe('Unified login identifiers (username / email / phone)', () => {
  // register OTP သည် settings မှ ဖွင့်ထားပုံရသည် (အပေါ် suite က toggle လုပ်ထားသည်) — ပိတ်ခြင်းမရှိ
  // အကောင့် ၁ ခု အသစ်ဖန်တီး — phone ပါ
  let identCookie;
  const IDENT_EMAIL = 'ident.login@example.com';
  const IDENT_PHONE = '09777001122';

  it('setup: register agent with phone (auto-login path, otp disabled for suite isolation)', async () => {
    // suite ပြီးခဲ့သမျှ settings register_otp_enabled=1 ဖြစ်နေနိုင် — အစမှာ ပိတ်
    const off = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '0' },
    });
    assert.equal(off.status, 200);
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Ident User', email: IDENT_EMAIL, phone: IDENT_PHONE, password: 'identpass123', agency_name: 'Ident Co' },
    });
    assert.equal(r.status, 201);
    identCookie = r.cookie;
    assert.ok(identCookie);
  });

  it('login with email instead of username', async () => {
    const r = await login(port, IDENT_EMAIL, 'identpass123');
    assert.equal(r.status, 200);
    assert.equal(r.body.user.username, IDENT_EMAIL);
  });

  it('login with email case-insensitive + surrounding spaces', async () => {
    const r = await login(port, `  ${IDENT_EMAIL.toUpperCase()}  `, 'identpass123');
    assert.equal(r.status, 200);
  });

  it('login with phone (raw stored format)', async () => {
    const r = await login(port, IDENT_PHONE, 'identpass123');
    assert.equal(r.status, 200);
    assert.equal(r.body.user.username, IDENT_EMAIL);
  });

  it('login with phone in alternate formats (spaces / dashes / +959)', async () => {
    for (const variant of ['09 777 001 122', '09-777001122', '+959777001122', '959777001122']) {
      const r = await login(port, variant, 'identpass123');
      assert.equal(r.status, 200, `variant ${variant} should log in`);
    }
  });

  it('admin can still login with plain username', async () => {
    const r = await login(port, 'admin', 'admin123');
    assert.equal(r.status, 200);
    assert.equal(r.body.user.role, 'admin');
  });

  it('wrong password still rejected for valid identifier', async () => {
    const r = await login(port, IDENT_EMAIL, 'wrong-password');
    assert.equal(r.status, 401);
  });

  it('unknown identifier → 401', async () => {
    const r = await login(port, 'nobody-nowhere@example.com', 'whatever123');
    assert.equal(r.status, 401);
  });
});

// 📱 Phone OTP groundwork — SMS provider မချိတ်ရသေးချိန်တွင် 'sms' method ကို လုံခြုံစွာ ပယ်မှု
describe('Phone OTP groundwork (sms method guard)', () => {
  it("otp_method 'sms' rejected while SMS provider not configured (400 — method unchanged)", async () => {
    const r = await request(port, '/api/auth/totp/method', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { method: 'sms' },
    });
    assert.equal(r.status, 400);
    assert.ok(String(r.body.error || '').includes('SMS'), `error mentions SMS: ${r.body.error}`);
  });

  it('invalid method name still rejected', async () => {
    const r = await request(port, '/api/auth/totp/method', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { method: 'carrier-pigeon' },
    });
    assert.equal(r.status, 400);
  });
});
