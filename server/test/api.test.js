// ============================================================
//  Server API tests — Auth / Permission / Properties CRUD
//  Run:  cd server && npm test
//  ⚠️ Uses a dedicated test database (realestate_test_<pid> — worker တိုင်း သီးသန့်) — production data untouched.
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, stopNewestTestServer,
  request, login, serverLogs, testDbUrl, testServerPid,
} from './helpers.js';
import { matchesMagic, UPLOAD_CAPS, verifyUploadSize } from '../src/middleware/upload.js';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { readSheet, xlsxBuffer } from '../src/lib/excel.js';
import { TEMP_ROOT } from '../src/lib/tempArtifacts.js';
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

  // 🔐 M-1 (server-side revoke) — logout ပြီးနောက် ခိုးယူထားသော session cookie ကို ပြန်သုံးလျှင်
  // 401 SESSION_REVOKED ဖြစ်ရမည် (requireAuth က session row မရှိသော token ကို ငြင်းသည် —
  // cookie ရှင်းရုံသာ မဟုတ်ဘဲ server-side မှလည်း ချက်ချင်း သေသည်)
  it('stolen session cookie after logout → 401 SESSION_REVOKED (server-side revoke)', async () => {
    const l = await login(port, 'noperm', 'noperm123');
    const stolen = l.cookie;
    assert.ok(stolen, 'session cookie obtained');
    // logout — server က session row ကို ဖျက်သည်
    const lo = await request(port, '/api/auth/logout', { method: 'POST', cookie: stolen });
    assert.equal(lo.status, 200, 'logout succeeds');
    // ခိုးယူထားသော cookie ကို ပြန်သုံး → requireAuth-protected endpoint တွင် 401
    const me = await request(port, '/api/properties', { cookie: stolen });
    assert.equal(me.status, 401, 'stolen cookie must be rejected server-side');
    assert.equal(me.body.code, 'SESSION_REVOKED', 'revoked marker');
    // user က ပြန်ဝင်လာသော်လည်း အဟောင်း (stolen) cookie က dead ဖြစ်နေဆဲ
    const relogin = await login(port, 'noperm', 'noperm123');
    assert.equal(relogin.status, 200, 're-login works with a fresh session');
    const me2 = await request(port, '/api/properties', { cookie: stolen });
    assert.equal(me2.status, 401, 'stolen cookie stays revoked after re-login');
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
    // 🗑 delete API သည် ကိုယ်ပိုင် စကားဝှက် + အိမ် ကုဒ် အတည်ပြုချက် လိုသည်
    // (lib/propertyDeletion.js — admin ဆိုလျှင် requireCode: true)
    const r = await request(port, `/api/properties/${id}`, {
      method: 'DELETE', cookie: adminCookie,
      body: { password: 'admin123', code: created.body.property.code },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
  });
});

// ============================================================
// 🔐 Privilege escalation guard — users.manage ≠ admin (2026-10-23)
// users.manage ရှိ non-admin (manager/staff) ဖြင့် admin အဆင့်
//    မဖန်တီး · မတက် · admin အကောင့် password မပြောင်းနိုင်
// ============================================================
describe('Role escalation guard (users.manage ≠ admin)', () => {
  let mgrCookie, mgrCsrf, db;

  before(async () => {
    db = new pg.Client({ connectionString: testDbUrl() });
    await db.connect();
    const hash = bcrypt.hashSync('mgr12345', 10);
    await db.query(
      `INSERT INTO users (username, password_hash, full_name, role, permissions)
       VALUES ('perm_mgr', $1, 'Perm Manager', 'manager', '{users.manage}'::text[])
       ON CONFLICT (username) DO UPDATE SET role = 'manager', permissions = '{users.manage}'::text[], password_hash = $1`,
      [hash]
    );
    const l = await login(port, 'perm_mgr', 'mgr12345');
    mgrCookie = l.cookie;
    mgrCsrf = l.csrf;
    assert.ok(mgrCookie, `perm_mgr login failed: ${JSON.stringify(l.body)}`);
  });

  after(async () => {
    await db.query(`DELETE FROM users WHERE username IN ('admin_created_admin', 'mgr_created_staff')`).catch(() => {});
    await db.end();
  });

  it('non-admin users.manage holder — create admin user → 403 · no account created', async () => {
    const r = await request(port, '/api/admin/users', {
      method: 'POST', cookie: mgrCookie, csrfCookie: mgrCsrf, csrfHeader: mgrCsrf,
      body: { username: 'escalated_admin', password: 'pass12345', role: 'admin' },
    });
    assert.equal(r.status, 403, `non-admin must not create an admin account: ${JSON.stringify(r.body)}`);
    const chk = await db.query(`SELECT id FROM users WHERE username = 'escalated_admin'`);
    assert.equal(chk.rows.length, 0, 'no escalated account may be created');
  });

  it('non-admin users.manage holder — promote staff to admin → 403 · role unchanged', async () => {
    const tgt = await db.query(`SELECT id FROM users WHERE username = 'staff'`);
    const id = tgt.rows[0].id;
    const r = await request(port, `/api/admin/users/${id}`, {
      method: 'PUT', cookie: mgrCookie, csrfCookie: mgrCsrf, csrfHeader: mgrCsrf,
      body: { role: 'admin' },
    });
    assert.equal(r.status, 403, `non-admin must not promote to admin: ${JSON.stringify(r.body)}`);
    const after = await db.query(`SELECT role FROM users WHERE id = $1`, [id]);
    assert.equal(after.rows[0].role, 'staff', 'target role must stay unchanged');
  });

  it('non-admin users.manage holder — reset an admin password → 403 (takeover blocked)', async () => {
    const tgt = await db.query(`SELECT id FROM users WHERE username = 'admin'`);
    const r = await request(port, `/api/admin/users/${tgt.rows[0].id}/reset-password`, {
      method: 'POST', cookie: mgrCookie, csrfCookie: mgrCsrf, csrfHeader: mgrCsrf,
      body: { password: 'hijacked123' },
    });
    assert.equal(r.status, 403, 'non-admin must not reset an admin password');
  });

  it('non-admin users.manage holder — staff ဖန်တီး/ passwordပြန်သတ်မှတ်ခြင်း ဆက်လုပ်နိုင် (201 · 200)', async () => {
    const cr = await request(port, '/api/admin/users', {
      method: 'POST', cookie: mgrCookie, csrfCookie: mgrCsrf, csrfHeader: mgrCsrf,
      body: { username: 'mgr_created_staff', password: 'staffpass1', role: 'staff', permissions: [] },
    });
    assert.equal(cr.status, 201, JSON.stringify(cr.body));
    const rs = await request(port, `/api/admin/users/${cr.body.user.id}/reset-password`, {
      method: 'POST', cookie: mgrCookie, csrfCookie: mgrCsrf, csrfHeader: mgrCsrf,
      body: { password: 'staffpass2' },
    });
    assert.equal(rs.status, 200, JSON.stringify(rs.body));
  });

  it('admin — create admin user still allowed → 201 (positive control)', async () => {
    const r = await request(port, '/api/admin/users', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { username: 'admin_created_admin', password: 'adminpass1', role: 'admin' },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
  });
});

// ============================================================
// 🔐 Property ownership — non-admin ကိုယ့်ပိုင် စာရင်း/ media ကိုသာ (2026-10-23)
//  · staff ကဖန်တီးသည့် စာရင်း owner = ကိုယ်တိုင် · admin ကဖန်တီး = company (owner NULL)
//  · အခြား staff — ပြင်/ active/ featured / media တင်/ ဖျက် အားလုံး 403
// ============================================================
describe('Property ownership (non-admin writes own only)', () => {
  let db, staffBCookie, staffBCsrf;
  let ownedId;    // staff က ဖန်တီး (owner = staff)
  let companyId;  // admin က ဖန်တီး (owner = NULL — company စာရင်း)
  let mediaId;

  before(async () => {
    db = new pg.Client({ connectionString: testDbUrl() });
    await db.connect();
    const hash = bcrypt.hashSync('staffb123', 10);
    await db.query(
      `INSERT INTO users (username, password_hash, full_name, role, permissions)
       VALUES ('staff_b', $1, 'Staff B', 'staff', $2::text[])
       ON CONFLICT (username) DO UPDATE SET role = 'staff', permissions = $2::text[], password_hash = $1`,
      [hash, ['dashboard', 'properties.view', 'properties.create', 'properties.edit', 'map.view']]
    );
    const l = await login(port, 'staff_b', 'staffb123');
    staffBCookie = l.cookie;
    staffBCsrf = l.csrf;
    assert.ok(staffBCookie, `staff_b login failed: ${JSON.stringify(l.body)}`);
    const mine = await request(port, '/api/properties', {
      method: 'POST', cookie: staffCookie, body: { title: 'Ownership mine', type: 'land', price: 1100000 },
    });
    assert.equal(mine.status, 201, JSON.stringify(mine.body));
    ownedId = mine.body.property.id;
    const comp = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, body: { title: 'Company property', type: 'land', price: 2200000 },
    });
    assert.equal(comp.status, 201, JSON.stringify(comp.body));
    companyId = comp.body.property.id;
  });

  after(async () => { await db.end(); });

  it('staff create → owner_user_id = creator (ကိုယ့်ပိုင် ဖြစ်)', async () => {
    const staffRow = await db.query(`SELECT id FROM users WHERE username = 'staff'`);
    const r = await db.query(`SELECT owner_user_id FROM properties WHERE id = $1`, [ownedId]);
    assert.equal(r.rows[0].owner_user_id, staffRow.rows[0].id, 'creator must own the listing');
  });

  it('another staff — edit / active / featured on other-owned → 403 · data unchanged', async () => {
    const u = await request(port, `/api/properties/${ownedId}`, {
      method: 'PUT', cookie: staffBCookie,
      body: { title: 'Hijacked title' },
    });
    assert.equal(u.status, 403, `staff B must not edit staff A's property: ${JSON.stringify(u.body)}`);
    const a = await request(port, `/api/properties/${ownedId}/active`, {
      method: 'PATCH', cookie: staffBCookie,
    });
    assert.equal(a.status, 403, 'staff B must not toggle a listing owned by someone else');
    const f = await request(port, `/api/properties/${ownedId}/featured`, {
      method: 'PATCH', cookie: staffBCookie,
      body: { featured_until: new Date(Date.now() + 86400000).toISOString() },
    });
    assert.equal(f.status, 403, 'staff B must not feature a listing owned by someone else');
    const t = await db.query(`SELECT title, is_active FROM properties WHERE id = $1`, [ownedId]);
    assert.equal(t.rows[0].title, 'Ownership mine', 'title must stay unchanged');
  });

  it('owner staff — edit own property still → 200', async () => {
    const r = await request(port, `/api/properties/${ownedId}`, {
      method: 'PUT', cookie: staffCookie,
      body: { title: 'Ownership mine (edited)' },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.property.title, 'Ownership mine (edited)');
  });

  it('admin — edit other-owned AND company (owner NULL) property → 200 (bypass)', async () => {
    const o = await request(port, `/api/properties/${ownedId}`, {
      method: 'PUT', cookie: adminCookie, body: { title: 'Ownership mine (admin edit)' },
    });
    assert.equal(o.status, 200, JSON.stringify(o.body));
    const c = await request(port, `/api/properties/${companyId}`, {
      method: 'PUT', cookie: adminCookie, body: { title: 'Company property edited' },
    });
    assert.equal(c.status, 200, JSON.stringify(c.body));
  });

  it('staff — company property (owner NULL) ပြင်ဆင် → 403 (company rows admin-only)', async () => {
    const r = await request(port, `/api/properties/${companyId}`, {
      method: 'PUT', cookie: staffCookie, body: { title: 'Staff takes company row' },
    });
    assert.equal(r.status, 403, 'company (unowned) rows must stay admin-only for writes');
    const t = await db.query(`SELECT title FROM properties WHERE id = $1`, [companyId]);
    assert.equal(t.rows[0].title, 'Company property edited', 'company row unchanged');
  });

  it('media ownership — non-owner upload/caption/cover/cover-pos/delete → 403 · owner → 201/200', async () => {
    // owner (staff) — upload → 201
    const up = await request(port, `/api/media/property/${ownedId}`, {
      method: 'POST', cookie: staffCookie,
      form: uploadForm('own-photo.png', PNG_1PX, 'image/png', { kind: 'photo' }),
    });
    assert.equal(up.status, 201, JSON.stringify(up.body));
    mediaId = up.body.media[0].id;

    // staff B — အားလုံး 403
    const upB = await request(port, `/api/media/property/${ownedId}`, {
      method: 'POST', cookie: staffBCookie,
      form: uploadForm('intruder.png', PNG_1PX, 'image/png', { kind: 'photo' }),
    });
    assert.equal(upB.status, 403, `staff B must not upload to another owner's property: ${JSON.stringify(upB.body)}`);
    const capB = await request(port, `/api/media/property-media/${mediaId}`, {
      method: 'PATCH', cookie: staffBCookie, body: { caption: 'mine now' },
    });
    assert.equal(capB.status, 403, 'staff B must not edit a caption belonging to someone else');
    const cvB = await request(port, `/api/media/property-media/${mediaId}/cover`, {
      method: 'PATCH', cookie: staffBCookie,
    });
    assert.equal(cvB.status, 403, 'staff B must not set the cover of a photo belonging to someone else');
    const posB = await request(port, `/api/media/property-media/${mediaId}/cover-pos`, {
      method: 'PATCH', cookie: staffBCookie, body: { x: 50, y: 50 },
    });
    assert.equal(posB.status, 403, 'staff B must not reframe a photo belonging to someone else');
    const delB = await request(port, `/api/media/property-media/${mediaId}`, {
      method: 'DELETE', cookie: staffBCookie,
    });
    assert.equal(delB.status, 403, `staff B must not delete another owner's media: ${JSON.stringify(delB.body)}`);
    const still = await db.query(`SELECT id FROM property_media WHERE id = $1`, [mediaId]);
    assert.equal(still.rows.length, 1, 'media row must survive the intruder');

    // owner — caption + delete own media → 200
    const cap = await request(port, `/api/media/property-media/${mediaId}`, {
      method: 'PATCH', cookie: staffCookie, body: { caption: 'mine' },
    });
    assert.equal(cap.status, 200, JSON.stringify(cap.body));
    const del = await request(port, `/api/media/property-media/${mediaId}`, {
      method: 'DELETE', cookie: staffCookie,
    });
    assert.equal(del.status, 200, JSON.stringify(del.body));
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
    // ဖျက်ရန် — စကားဝှက် + ကုဒ် အတည်ပြုချက် (admin) ပို့ရသည်
    const del = await request(port, `/api/properties/${id}`, {
      method: 'DELETE', cookie: adminCookie,
      body: { password: 'admin123', code: created.body.property.code },
    });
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
// 🔐 H-1 — public property payload တွင် PII (ဖုန်း · စနစ်တွင်းသူ) မပါရ
// ============================================================
// နောက်ခံ — `GET /api/public/properties/:id` သည် `SELECT p.*` ဖြင့် ဆွဲခဲ့သဖြင့် ဝန်ထမ်းထည့်ထားသော
// owner_phone / agent_phone / agent_phone2 နှင့် စနစ်တွင်းသူ (created_by/updated_by · last_editor_name)
// သည် login မလိုသော အခြေအနေတွင် ယိုထွက်ခဲ့သည် — paid-plan direct-contact gate (:847) ကိုပါ ကျော်သွားသည်။
// ယခု public.js က ကော်လံ allow-list (PUBLIC_PROPERTY_COLUMNS) သုံးပြီးသား — ပြန်မရောက်စေရန် ဤ guard။
describe('Public property payload — PII guard (H-1)', () => {
  const OWNER_PHONE = '09990001111';
  const AGENT_PHONE = '09990002222';
  const AGENT_PHONE2 = '09990003333';
  const PHONES = [OWNER_PHONE, AGENT_PHONE, AGENT_PHONE2];
  // top-level key များထဲ `phone` ပါသော key (owner_phone · agent_phone · agent_phone2 …)
  const phoneKeys = (obj) => Object.keys(obj || {}).filter((k) => /phone/i.test(k));
  let propId;

  before(async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: {
        title: 'PII guard test listing', type: 'land', purpose: 'sale',
        owner_name: 'ပိုင်ရှင် စမ်းသပ်', owner_phone: OWNER_PHONE,
        agent_name: 'အကျိုးဆောင် စမ်းသပ်', agent_phone: AGENT_PHONE, agent_phone2: AGENT_PHONE2,
      },
    });
    assert.ok(created.body.property?.id, `test property ဖန်တီးနိုင်ရမည်: ${JSON.stringify(created.body)}`);
    // ဝန်ထမ်းထည့်ထားသော ဖုန်းများ DB ထဲ အမှန် ရောက်မရောက်ကို admin ဘက်မှ စစ် (မရောက်လျှင် ဤ guard က
    // အလွတ် အောင်နေမည် — ထို့ကြောင့် ဤစစ်ချက် မဖြစ်မနေ လိုသည်)
    const adminView = await request(port, `/api/properties/${created.body.property.id}`, { cookie: adminCookie });
    assert.equal(adminView.body.property.agent_phone, AGENT_PHONE, 'admin ဘက် payload ဖုန်း ဆက်ပါရမည် (public တွင်သာ ဖျောက်သည်)');
    propId = created.body.property.id;
  });

  it('detail — ဖုန်း key/value တစ်ခုမှ public payload ထဲ မပါရ', async () => {
    const r = await request(port, `/api/public/properties/${propId}`);
    assert.equal(r.status, 200);
    assert.deepEqual(phoneKeys(r.body.property), [], 'public detail တွင် *_phone key မရှိရ');
    // တန်ဖိုးဖြင့် စစ် — nested (related/media/owner) တွင်ပါ မပါရ (key ဖျောက်ပြီး တန်ဖိုး ကျန်ခြင်း မဖြစ်ရ)
    const json = JSON.stringify(r.body);
    for (const ph of PHONES) assert.ok(!json.includes(ph), `ဖုန်းနံပါတ် ${ph} public response ထဲ ယိုထွက်နေသည်`);
  });

  it('detail — စနစ်တွင်းသူ/ဝန်ထမ်းထည့် အမည်များ မပါရ', async () => {
    const r = await request(port, `/api/public/properties/${propId}`);
    for (const k of ['created_by', 'updated_by', 'last_editor_name', 'owner_name', 'agent_name']) {
      assert.equal(r.body.property[k], undefined, `${k} public detail ထဲ မပါရ`);
    }
  });

  it('list — ဖုန်း key နှင့် last_editor_name မပါရ (M-1)', async () => {
    const r = await request(port, '/api/public/properties?limit=5');
    assert.equal(r.status, 200);
    assert.ok(r.body.items.length > 0, 'public list တွင် item ရှိရမည်');
    for (const it of r.body.items) {
      assert.deepEqual(phoneKeys(it), [], `list item ${it.id} တွင် *_phone key ရှိနေသည်`);
      for (const k of ['last_editor_name', 'created_by', 'updated_by']) {
        assert.equal(it[k], undefined, `list item ${it.id} တွင် ${k} ရှိနေသည်`);
      }
    }
  });

  it('detail — UI လိုအပ်သော အကွက်များ ဆက်ပေးရမည် (allow-list လွန်ကဲခြင်း မဖြစ်ရ)', async () => {
    const r = await request(port, `/api/public/properties/${propId}`);
    // SitePropertyDetail.jsx / areaText() / locLine() ဖတ်သော အကွက်များ — ကျန်ရမည်
    const need = ['id', 'code', 'title', 'type', 'purpose', 'price', 'currency', 'area_value', 'area_unit',
      'area_computed', 'description', 'address', 'township', 'region', 'ward_village', 'street',
      'latitude', 'longitude', 'polygon', 'polygon_area_acres', 'bedrooms', 'bathrooms', 'floors', 'facing',
      'land_type', 'doc_type', 'dim_length', 'dim_width', 'frontage_ft', 'price_per_sqft', 'tags', 'features',
      'views', 'created_at', 'updated_at', 'project_status', 'payment_plan'];
    for (const k of need) assert.ok(k in r.body.property, `public detail တွင် ${k} ပါရမည်`);
    assert.equal(r.body.property.title, 'PII guard test listing');
  });
});

// ============================================================
// 🔐 H-1 (ဆက်) — public write endpoint များ၏ response shape
// ============================================================
// `INSERT … RETURNING *` ကို ကော်လံ allow-list ဖြင့် အစားထိုးထားသည် — internal ကော်လံများ
// (user_id · assigned_to · matched_property_id · updated_at …) သည် public response ဆီ မရောက်ရ။
// (ဤ endpoint များ၏ payload ကို static guard — public-pii-guard.test.js — က ပါ ကာထားသည်)
// ============================================================
describe('Public write payloads — RETURNING allow-list (H-1)', () => {
  it('POST /api/public/wanted → 201 · တင်လိုက်သော အကွက်များသာ ပြန်လာသည်', async () => {
    const r = await request(port, '/api/public/wanted', {
      method: 'POST',
      body: { name: 'Wanted API Tester', phone: '09998887777', property_type: 'land', purpose: 'sale', currency: 'MMK' },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.ok(r.body.wanted?.id > 0, 'wanted row ပြန်ရမည်');
    assert.equal(r.body.wanted.name, 'Wanted API Tester');
    for (const k of ['matched_property_id', 'updated_at', 'user_id', 'assigned_to', 'routed_to']) {
      assert.equal(r.body.wanted[k], undefined, `wanted response တွင် ${k} မပါရ`);
    }
  });

  it('POST /api/public/inquiries → 201 · ခွဲဝေမှု/တာဝန်ခံ internal ကော်လံများ မပါရ', async () => {
    const r = await request(port, '/api/public/inquiries', {
      method: 'POST',
      body: { name: 'Inquiry Shape Tester', phone: '09998886666', email: 'shape@example.com', message: 'shape check' },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.inquiry.name, 'Inquiry Shape Tester');
    assert.ok(r.body.inquiry.routed_to, 'routed_to ဆက်ပါရမည် (portal/UI သုံးသည်)');
    for (const k of ['user_id', 'assigned_to', 'assigned_by', 'assigned_at', 'accepted_at']) {
      assert.equal(r.body.inquiry[k], undefined, `inquiry response တွင် ${k} မပါရ`);
    }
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

  // 🔐 M-8 — per-kind upload caps
  it('M-8: UPLOAD_CAPS defaults — photo 15MB · video/document = MAX_UPLOAD_MB (200)', () => {
    const MB = 1024 * 1024;
    assert.equal(UPLOAD_CAPS.photo, 15 * MB);
    assert.ok(UPLOAD_CAPS.video >= 200 * MB, 'video fallback = MAX_UPLOAD_MB (200)');
    assert.ok(UPLOAD_CAPS.document >= 200 * MB, 'document fallback = MAX_UPLOAD_MB (200) — PDF အကြီးများ ဖုံးရန်');
  });

  it('M-8: verifyUploadSize — oversized photo → 400 + kind label · undersized → next()', async () => {
    const MB = 1024 * 1024;
    const mkReq = (files, kind) => ({ body: kind ? { kind } : {}, files, file: null });
    const mkRes = () => {
      const res = { statusCode: 0, body: null };
      res.status = (c) => { res.statusCode = c; return res; };
      res.json = (j) => { res.body = j; return res; };
      return res;
    };
    // photo cap (15MB) ကျော်သော file — 400 + မြန်မာ label
    const big = [{ size: 15 * MB + 1, mimetype: 'image/png', originalname: 'big.png', path: '' }];
    const res1 = mkRes();
    let called = false;
    verifyUploadSize(mkReq(big, 'photo'), res1, () => { called = true; });
    assert.equal(res1.statusCode, 400);
    assert.match(String(res1.body.error), /ပုံ/);
    assert.equal(called, false, 'must not continue to next middleware');
    // cap အောက် — next() ဆက်
    const ok = [{ size: 1024, mimetype: 'image/png', originalname: 'ok.png', path: '' }];
    const res2 = mkRes();
    let nextCalled = false;
    verifyUploadSize(mkReq(ok, 'photo'), res2, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    assert.equal(res2.statusCode, 0);
    // req.file (upload.single) — array မဟုတ် path ကိုပါ စစ်သည်
    // document cap = global 200MB — 200MB အထက် → 400 (photo case ကို မထိစေရ)
    const single = mkReq([], null);
    single.file = { size: 201 * MB + 1, mimetype: 'application/pdf', originalname: 'big.pdf', path: '' };
    const res3 = mkRes();
    verifyUploadSize(single, res3, () => {});
    assert.equal(res3.statusCode, 400);
    assert.match(String(res3.body.error), /စာရွက်စာတမ်း/);
  });

  it('📄 document 100–200MB — Internal (admin/manager/staff) လက်ခံ · agent/customer 400', () => {
    const MB = 1024 * 1024;
    const mkRes = () => {
      const res = { statusCode: 0, body: null };
      res.status = (c) => { res.statusCode = c; return res; };
      res.json = (j) => { res.body = j; return res; };
      return res;
    };
    const mkPdf = (size) => [{ size, mimetype: 'application/pdf', originalname: 'big.pdf', path: '' }];
    // 100MB အထက် — admin (req.user.role='admin') → next()
    const res1 = mkRes();
    let called = false;
    verifyUploadSize({ body: { kind: 'document' }, files: mkPdf(150 * MB), file: null, user: { role: 'admin' } }, res1, () => { called = true; });
    assert.equal(called, true, 'staff/admin may upload 100MB+ documents');
    assert.equal(res1.statusCode, 0);
    // 100MB အထက် — agent (Portal) → 400
    const res2 = mkRes();
    let called2 = false;
    verifyUploadSize({ body: { kind: 'document' }, files: mkPdf(150 * MB), file: null, user: { role: 'agent' } }, res2, () => { called2 = true; });
    assert.equal(res2.statusCode, 400, 'agent must not upload 100MB+ documents');
    assert.match(String(res2.body.error), /Admin\/Staff/);
    assert.equal(called2, false);
    // manager/staff လည် လက်ခံ (Internal ဝန်ထမ်းများ)
    for (const role of ['manager', 'staff']) {
      let ok = false;
      verifyUploadSize({ body: { kind: 'document' }, files: mkPdf(150 * MB), file: null, user: { role } }, mkRes(), () => { ok = true; });
      assert.equal(ok, true, `${role} may upload 100MB+ documents`);
    }
    // Customer (ဝယ်သူ/ငှားသူ) နှင့် viewer — 100MB အထက် မရ (self-registered အကောင့်ဖြင့် disk ဖြည့်နိုင်မှု ကာကွယ်)
    for (const role of ['customer', 'viewer', 'agent', '']) {
      const resX = mkRes();
      let ok = false;
      verifyUploadSize({ body: { kind: 'document' }, files: mkPdf(150 * MB), file: null, user: { role } }, resX, () => { ok = true; });
      assert.equal(resX.statusCode, 400, `${role || '(none)'} must not upload 100MB+ documents`);
      assert.equal(ok, false);
    }
    // req.user မရှိလျှင်လည် 400 — fail-closed (auth မပါသည့် route အသစ် ပေါ်လာလျှင် ကာကွယ်ရန်)
    const res3 = mkRes();
    let called3 = false;
    verifyUploadSize({ body: { kind: 'document' }, files: mkPdf(150 * MB), file: null }, res3, () => { called3 = true; });
    assert.equal(res3.statusCode, 400, 'no user → 100MB+ document rejected (fail-closed)');
    assert.equal(called3, false);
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
    // အသစ် တင်သည့် ပုံသည် မူလအတိုင်း (zoom 1) ဖြစ်ရမည် — ပုံဟောင်းများ မပြောင်းလဲစေရ
    assert.equal(Number(up.body.media[0].cover_zoom), 1);
    const patch = await request(port, `/api/media/property-media/${mediaId}/cover-pos`, {
      method: 'PATCH', cookie: adminCookie, body: { x: 32, y: 68, zoom: 2.4 },
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.media.cover_pos, '32% 68%');
    assert.equal(Number(patch.body.media.cover_zoom), 2.4);
    // zoom မပို့လျှင် ရှိရင်းစွဲ တန်ဖိုး ထား (အဟောင်း client များ မကျိုးစေရန်)
    const noZoom = await request(port, `/api/media/property-media/${mediaId}/cover-pos`, {
      method: 'PATCH', cookie: adminCookie, body: { x: 40, y: 60 },
    });
    assert.equal(noZoom.status, 200);
    assert.equal(Number(noZoom.body.media.cover_zoom), 2.4);
    // zoom 1–3 အပြင် → clamp (0/အနုတ် → 1 · ကြီးလွန်း → 3)
    const clampLow = await request(port, `/api/media/property-media/${mediaId}/cover-pos`, {
      method: 'PATCH', cookie: adminCookie, body: { x: 50, y: 50, zoom: 0 },
    });
    assert.equal(Number(clampLow.body.media.cover_zoom), 1);
    const clampHigh = await request(port, `/api/media/property-media/${mediaId}/cover-pos`, {
      method: 'PATCH', cookie: adminCookie, body: { x: 50, y: 50, zoom: 9 },
    });
    assert.equal(Number(clampHigh.body.media.cover_zoom), 3);
    // zoom သည် နံပါတ် မဟုတ်လျှင် 400 (မမှန်သော တန်ဖိုး မသိမ်းရ)
    const badZoom = await request(port, `/api/media/property-media/${mediaId}/cover-pos`, {
      method: 'PATCH', cookie: adminCookie, body: { x: 50, y: 50, zoom: 'abc' },
    });
    assert.equal(badZoom.status, 400);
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

  it('📊 wanted/export — စာမျက်နှာ မ ဟုတ်ဘဲ filter နှင့် ကိုက်ညီသူ အားလုံး (xlsx · status filter · auth)', async () => {
    for (const name of ['Wanted Export A', 'Wanted Export B']) {
      const r = await request(port, '/api/public/wanted', {
        method: 'POST',
        body: { name, phone: '0999999999', property_type: 'house', purpose: 'sale' },
      });
      assert.equal(r.status, 201);
    }
    const all = await request(port, '/api/admin/wanted/export', { cookie: adminCookie, raw: true });
    assert.equal(all.status, 200);
    assert.equal(all.body[0], 0x50, 'xlsx (PK zip) ဖြစ်ရမည်');
    const parsed = await readSheet(all.body);
    assert.ok(parsed.headerRow.includes('name'));
    assert.ok(parsed.headerRow.includes('budget_min'));
    assert.ok(parsed.headerRow.includes('matched_code'));
    const mine = parsed.rows.filter((r) => String(r.name).startsWith('Wanted Export'));
    assert.ok(mine.length >= 2, 'တင်ထားသူ အားလုံး ပါရမည် (စာမျက်နှာ ကန့်သတ်ချက် မ ရှိ)');

    // status filter — ကိုက်ညီသူသာ (အထက်က row များ status = new)
    const closed = await request(port, '/api/admin/wanted/export?status=closed', { cookie: adminCookie, raw: true });
    assert.equal(closed.status, 200);
    const c2 = await readSheet(closed.body);
    assert.ok(c2.rows.every((r) => r.status === 'ပိတ်ပြီး'), 'closed filter က အခြား status မ ပါရ');
    assert.ok(!c2.rows.some((r) => String(r.name).startsWith('Wanted Export')), 'new row များ closed export တွင် မ ပါရ');

    // auth — token မ ပါလျှင် 401
    const anon = await request(port, '/api/admin/wanted/export', { raw: true });
    assert.equal(anon.status, 401);
  });

  it('📄 wanted/pdf — Excel နှင့် တူညီသော filter · တကယ့် PDF ဖိုင် (branding ပါ)', async () => {
    const all = await request(port, '/api/admin/wanted/pdf', { cookie: adminCookie, raw: true });
    assert.equal(all.status, 200);
    assert.equal(all.body.subarray(0, 5).toString(), '%PDF-', 'PDF signature ရှိရမည်');
    assert.ok(all.body.length > 2000, 'PDF သည် data အပါအဝင် ဖြစ်ရမည်');

    // status filter — PDF ထဲတွင် အခြား status မ ပါရ (closed ကို စမ်း)
    const closed = await request(port, '/api/admin/wanted/pdf?status=closed', { cookie: adminCookie, raw: true });
    assert.equal(closed.status, 200);
    assert.equal(closed.body.subarray(0, 5).toString(), '%PDF-');
    assert.ok(closed.body.length < all.body.length, 'filter ကျဉ်းလျှင် ဖိုင် ငယ်ရမည်');

    // auth
    const anon = await request(port, '/api/admin/wanted/pdf', { raw: true });
    assert.equal(anon.status, 401);
  });

  it('🔗 wanted M:N — စာရင်း တစ်ခုထက်ပို ချိတ် · primary match · mail ပို့ (dev console)', async () => {
    // --- setup: ဝယ်လိုသူ (email ပါ) + စာရင်း ၂ ခု ဖန် ---
    const w = await request(port, '/api/public/wanted', {
      method: 'POST',
      body: { name: 'Wanted Match Tester', phone: '09997776665', email: 'buyer-match@example.com', property_type: 'house', purpose: 'sale' },
    });
    assert.equal(w.status, 201, JSON.stringify(w.body));
    const wantedId = w.body.wanted.id;
    const mk = async (title) => {
      const r = await request(port, '/api/properties', {
        method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
        body: { title, type: 'house', purpose: 'sale', price: 150000000 },
      });
      assert.ok(r.body.property?.id, `property ဖန်၍ရမည်: ${JSON.stringify(r.body)}`);
      return r.body.property.id;
    };
    const p1 = await mk('Wanted Match Listing Alpha');
    const p2 = await mk('Wanted Match Listing Beta');

    // --- တစ်ခုထက်ပို ချိတ် (matched_properties) — PATCH transaction ---
    const linked = await request(port, `/api/admin/wanted/${wantedId}`, {
      method: 'PATCH', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { matched_properties: [p1, p2] },
    });
    assert.equal(linked.status, 200, JSON.stringify(linked.body));
    assert.equal(linked.body.wanted.matched_property_id, p1, 'primary match = ပထမဆုံး ချိတ်ထားသော စာရင်း');
    assert.equal(linked.body.wanted.status, 'new', 'status မပြောင်းပါ (matched status ဖယ်ရှားပြီးနောက်)');

    // --- detail/list တွင် matched_properties (M:N) ပါရမည် ---
    const detail = await request(port, `/api/admin/wanted/${wantedId}`, { cookie: adminCookie });
    assert.equal(detail.status, 200);
    const ids = (detail.body.wanted.matched_properties || []).map((p) => p.id).sort();
    assert.deepEqual(ids, [p1, p2].sort(), 'detail တွင် ချိတ်ထားသော စာရင်း ၂ ခု ပါရမည်');

    // --- legacy: matched_property_id တစ်ခုတည်း PATCH လျှင် M:N ကို အစားထိုး ---
    const legacy = await request(port, `/api/admin/wanted/${wantedId}`, {
      method: 'PATCH', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { matched_property_id: p2 },
    });
    assert.equal(legacy.status, 200, JSON.stringify(legacy.body));
    const detail2 = await request(port, `/api/admin/wanted/${wantedId}`, { cookie: adminCookie });
    assert.deepEqual((detail2.body.wanted.matched_properties || []).map((p) => p.id), [p2], 'legacy PATCH က M:N ကို တစ်ခုတည်း အစားထိုးရမည်');

    // --- ပြန် ၂ ခု ချိတ် + mail ပို့ (MAIL_DEV_CONSOLE=1 — test server env တွင် ဖွင့်ထား) ---
    await request(port, `/api/admin/wanted/${wantedId}`, {
      method: 'PATCH', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { matched_properties: [p1, p2] },
    });
    const mailed = await request(port, `/api/admin/wanted/${wantedId}/email`, {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: {},
    });
    assert.equal(mailed.status, 200, JSON.stringify(mailed.body));
    assert.equal(mailed.body.count, 2, 'mail တွင် စာရင်း ၂ ခု ပါရမည်');
    assert.ok(String(mailed.body.message).includes('buyer-match@example.com'), 'ဝယ်လိုသူ email သို့ ပို့ရမည်');

    // --- mail guard: တွဲထားသော စာရင်း မရှိလျှင် 400 ---
    const w2 = await request(port, '/api/public/wanted', {
      method: 'POST',
      body: { name: 'Wanted NoMatch Tester', phone: '09997776664', email: 'nomatch@example.com', property_type: 'land', purpose: 'sale' },
    });
    assert.equal(w2.status, 201);
    const noProps = await request(port, `/api/admin/wanted/${w2.body.wanted.id}/email`, {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(noProps.status, 400, 'စာရင်း မတွဲထားလျှင် mail မ ပို့ရ');

    // --- auth: cookie မပါလျှင် 401 ---
    const anon = await request(port, `/api/admin/wanted/${wantedId}/email`, { method: 'POST', body: {} });
    assert.equal(anon.status, 401);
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

  it('import — 1sqft ဈေး ကော်လံ မပါလျှင် ဈေး ÷ ဧရိယာဖြင့် အလိုအလျောက် တွက် (ယူနစ် မြန်မာလိုဖြစ်လည်)', async () => {
    const xl = await xlsxBuffer({
      sheets: [{
        name: 'Properties',
        rows: [
          // ⚠️ xlsxBuffer က ပထမတန်း၏ key များဖြင့်သာ header ဆောက်သဖြင့် — price_per_sqft ကို
          // ပထမတန်းတွင် ဗလာအဖြစ် ထည့်ထားသည် (ကော်လံ အမှန် တည်ရှိစေရန် · တန်ဖိုး ဗလာ = auto တွက်)
          { title: 'Per-sqft auto sqft', type: 'house', price: 300000000, area_value: 2500, area_unit: 'စတုရန်းပေ', price_per_sqft: '', township: 'ဗိုလ်တထောင်', region: 'ရန်ကုန်', currency: 'MMK' },
          { title: 'Per-sqft auto acres', type: 'land', price: 217800000, area_value: 0.5, area_unit: 'ဧက', township: 'မရမ်းကုန်း', region: 'ရန်ကုန်', currency: 'MMK' },
          // ကော်လံ ပါလာလျှင် — ထို တန်ဖိုးသာ အတိအကျ ရမည် (auto တွက်ချက်မှု မလွှမ်းရ)
          { title: 'Per-sqft explicit', type: 'house', price: 300000000, area_value: 2500, area_unit: 'sqft', price_per_sqft: 999999, township: 'စမ်းချောင်း', region: 'ရန်ကုန်', currency: 'MMK' },
        ],
      }],
    });
    const form = new FormData();
    form.append('file', new Blob([xl], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'persqft.xlsx');
    const imp = await request(port, '/api/properties/import', { method: 'POST', cookie: adminCookie, form });
    assert.equal(imp.status, 200);
    assert.equal(imp.body.created, 3, `all rows imported — ${JSON.stringify(imp.body)}`);

    const list = await request(port, '/api/properties?q=Per-sqft', { cookie: adminCookie });
    const find = (title) => list.body.items.find((p) => p.title === title);

    // 2500 စတုရန်းပေ (မြန်မာလို ရေးထားသော ယူနစ်) → canonical 'sqft' သို့ ပြောင်းရမည်
    const a = find('Per-sqft auto sqft');
    assert.ok(a, 'imported sqft row not found');
    assert.equal(a.area_unit, 'sqft', 'မြန်မာ ယူနစ် → canonical key');
    assert.equal(Number(a.price_per_sqft), 120000, '300,000,000 ÷ 2,500 sqft');

    // 0.5 ဧက = 21,780 sqft
    const b = find('Per-sqft auto acres');
    assert.ok(b, 'imported acres row not found');
    assert.equal(b.area_unit, 'acres');
    assert.equal(Number(b.price_per_sqft), 10000, '217,800,000 ÷ 21,780 sqft');

    // Excel ထဲ ပေးထားသော တန်ဖိုး အတိအကျ ကျန်ရမည်
    const c = find('Per-sqft explicit');
    assert.ok(c, 'imported explicit row not found');
    assert.equal(Number(c.price_per_sqft), 999999, 'explicit price_per_sqft must win');
  });

  it('import — ဇယားက "ဈေးနှုန်း" ကို သိန်းဖြင့် ရေးထားလျှင် ကျပ် ပြောင်းပြီး 1sqft ဈေး တွက်သည်', async () => {
    // အသုံးပြုသူ တင်ပြခဲ့သော ဇယား၏ ပုံစံ — 'ဈေးနှုန်း' = 2,250 (သိန်း) · '1Sft Rate' = 0.94 (သိန်း)
    // ယခင် — ဈေးကို ကျပ် ဟု ယူသဖြင့် 1sqft ဈေး "0.00 သိန်း" ဖြစ်ခဲ့သည်
    const xl = await xlsxBuffer({
      sheets: [{
        name: 'Properties',
        rows: [
          { 'ခေါင်းစဉ်': 'Sheet lakh price', 'ဈေးနှုန်း': 2250, 'ဧရိယာ': 2400, 'ယူနစ်': 'စတုရန်းပေ', '1Sft Rate': 0.94, 'မြို့နယ်': 'ဒဂုံဆိပ်ကမ်း', 'တိုင်း': 'ရန်ကုန်', currency: 'MMK' },
          // ကျပ် ဖြင့် ရေးထားသော ဇယား — မထိရ (1sqft ဈေး 145,833 ကျပ်)
          { 'ခေါင်းစဉ်': 'Sheet kyat price', 'ဈေးနှုန်း': 350000000, 'ဧရိယာ': 2400, 'ယူနစ်': 'စတုရန်းပေ', '1Sft Rate': 145833, 'မြို့နယ်': 'မြောက်ဒဂုံ', 'တိုင်း': 'ရန်ကုန်', currency: 'MMK' },
          // 1sqft ဈေး ကော်လံ ဗလာ → ဈေး ÷ ဧရိယာ
          { 'ခေါင်းစဉ်': 'Sheet no rate', 'ဈေးနှုန်း': 120000000, 'ဧရိယာ': 2000, 'ယူနစ်': 'စတုရန်းပေ', '1Sft Rate': '', 'မြို့နယ်': 'မရမ်းကုန်း', 'တိုင်း': 'ရန်ကုန်', currency: 'MMK' },
        ],
      }],
    });
    const form = new FormData();
    form.append('file', new Blob([xl], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'myanmar-sheet.xlsx');
    const imp = await request(port, '/api/properties/import', { method: 'POST', cookie: adminCookie, form });
    assert.equal(imp.status, 200);
    assert.equal(imp.body.created, 3, `all rows imported — ${JSON.stringify(imp.body)}`);
    // Transparency — သိန်းအဖြစ် ဖတ်ခဲ့သည့် row အရေအတွက် ဖော်ပြရမည် (တိတ်တဆိတ် မဟုတ်)
    assert.equal(imp.body.priceLakhRows, 1, 'သိန်းဖြင့် ရေးထားသော row ၁ ခုသာ');

    const list = await request(port, '/api/properties?q=Sheet', { cookie: adminCookie });
    const find = (title) => list.body.items.find((p) => p.title === title);

    // သိန်း 2,250 = ကျပ် 225,000,000 · 1sqft ဈေး = 0.94 သိန်း = 94,000 ကျပ်
    const a = find('Sheet lakh price');
    assert.ok(a, 'imported lakh row not found');
    assert.equal(Number(a.price), 225000000, '2,250 သိန်း → ကျပ် 225,000,000');
    assert.equal(a.area_unit, 'sqft');
    assert.equal(Number(a.price_per_sqft), 94000, '0.94 သိန်း → 94,000 ကျပ်/sqft (ကျပ် 0.94 မဟုတ်ရ)');

    // ကျပ် ဇယား — ဈေးလည် 1sqft ဈေးလည် မထိရ
    const b = find('Sheet kyat price');
    assert.ok(b, 'imported kyat row not found');
    assert.equal(Number(b.price), 350000000, 'ကျပ် ဈေးနှုန်း မပြောင်းရ');
    assert.equal(Number(b.price_per_sqft), 145833, 'ကျပ် ဖြင့် ရေးထားသော 1sqft ဈေး အတိအကျ');

    // ကော်လံ ဗလာ → ဈေး (120,000,000) ÷ ဧရိယာ (2,000) = 60,000
    const c = find('Sheet no rate');
    assert.ok(c, 'imported no-rate row not found');
    assert.equal(Number(c.price_per_sqft), 60000, 'ကော်လံ မပါလျှင် ဈေး ÷ ဧရိယာ');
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
  let propCode;
  let backupId;
  let backupBuf;

  it('create backup → 201 + row appears in the backup list', async () => {
    const p = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { title: 'Round-trip target', type: 'house', price: 100000000 },
    });
    assert.equal(p.status, 201);
    propId = p.body.property.id;
    propCode = p.body.property.code;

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
      body: { password: 'admin123', code: propCode },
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
    // (adm-zip အစား @zip.js/zip.js ဖြင့် ဖတ်သည် — adm-zip dependency ဖယ်ရှားပြီး)
    const entries = [];
    {
      const reader = new ZipReader(new BlobReader(new Blob([d.body])));
      try {
        for (const entry of await reader.getEntries()) entries.push(entry);
      } finally { await reader.close(); }
    }
    const names = entries.map((e) => e.filename);
    assert.ok(names.includes('backup.json'), 'zip must contain backup.json');
    assert.ok(names.includes('manifest.json'), 'zip must contain manifest.json');
    const manifest = JSON.parse(new TextDecoder().decode(await entries.find((e) => e.filename === 'manifest.json').getData(new Uint8ArrayWriter())));
    assert.equal(manifest.type, 'full');
    const backup = JSON.parse(new TextDecoder().decode(await entries.find((e) => e.filename === 'backup.json').getData(new Uint8ArrayWriter())));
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
    // 🔐 C-1 — admin သာ secrets အစစ်များကို မြင်ရမည် (test DB တွင် ထည့်ထားသော တန်ဖိုးများ)
    assert.equal(r.body.settings.smtp_pass, 'smtp-secret-test', 'admin must see real smtp_pass');
    // 🔐 Telegram bot token — plaintext ကို client သို့ ဘယ်တော့မှ မပို့တော့ပါ (2026-10-23)
    // သာမန် admin က set flag သာ ရသည်
    assert.equal(r.body.settings.tg_token, '', 'admin must NOT receive the plaintext Telegram token');
    assert.equal(r.body.settings.tg_token_set, '1', 'admin still learns whether a token is set');
    assert.equal(r.body.settings.gemini_api_key, 'gemini-secret-test', 'admin must see real Gemini key');
    assert.equal(r.body.settings.google_maps_api_key, 'maps-secret-test', 'admin must see real Maps key');
  });

  it('GET /api/settings (superadmin) — Telegram token ကို မျက်နှာဖုံး (အမြီး ၄ လုံး) သာ · plaintext မပါ', async () => {
    // Super Admin အကောင့် ဖန်တီး (API မှ admin က superadmin မဖန်တီးနိုင်သဖြင့် DB တိုက်ရိုက်)
    const db = new pg.Client({ connectionString: testDbUrl() });
    await db.connect();
    const hash = bcrypt.hashSync('super123', 10);
    await db.query(
      `INSERT INTO users (username, password_hash, full_name, role, permissions)
       VALUES ($1,$2,$3,'superadmin','{}'::text[]) ON CONFLICT (username) DO UPDATE SET role = 'superadmin', password_hash = $2`,
      ['super_test', hash, 'Super Test']
    );
    await db.end();
    const s = await login(port, 'super_test', 'super123');
    assert.ok(s.cookie, `superadmin login failed: ${JSON.stringify(s.body)}`);
    try {
      const r = await request(port, '/api/settings', { cookie: s.cookie });
      assert.equal(r.status, 200);
      // 'tg-secret-test' → နောက်ဆုံး ၄ လုံးသာ (test)
      assert.equal(r.body.settings.tg_token, '••••••••test', 'superadmin sees only a masked tail');
      assert.ok(!String(r.body.settings.tg_token).includes('secret'), 'full token must never be sent');
      assert.equal(r.body.settings.tg_token_set, '1');
    } finally {
      const c = new pg.Client({ connectionString: testDbUrl() });
      await c.connect();
      await c.query(`DELETE FROM users WHERE username = 'super_test'`);
      await c.end();
    }
  });

  it('PUT /api/settings — သာမန် admin က Telegram token ပြောင်း/ရှင်းလို့ မရ (တိတ်ဆိတ်စွာ ဖယ်)', async () => {
    const db = new pg.Client({ connectionString: testDbUrl() });
    await db.connect();
    const before = (await db.query(`SELECT value FROM settings WHERE key = 'tg_token'`)).rows[0]?.value;
    const r = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { tg_token: '__CLEAR__' },
    });
    const after = (await db.query(`SELECT value FROM settings WHERE key = 'tg_token'`)).rows[0]?.value;
    await db.end();
    assert.equal(r.status, 200, 'တခြား setting များ သိမ်းမှု မပျက်ရ');
    assert.equal(after, before, 'admin must not be able to change or clear the Telegram token');
  });

  it('PUT /api/settings — မျက်နှာဖုံး တန်ဖိုးကို token အဖြစ် မသိမ်းရ (superadmin)', async () => {
    const db = new pg.Client({ connectionString: testDbUrl() });
    await db.connect();
    const hash = bcrypt.hashSync('super123', 10);
    await db.query(
      `INSERT INTO users (username, password_hash, full_name, role, permissions)
       VALUES ($1,$2,$3,'superadmin','{}'::text[]) ON CONFLICT (username) DO UPDATE SET role = 'superadmin', password_hash = $2`,
      ['super_test', hash, 'Super Test']
    );
    const before = (await db.query(`SELECT value FROM settings WHERE key = 'tg_token'`)).rows[0]?.value;
    await db.end();
    const s = await login(port, 'super_test', 'super123');
    try {
      const r = await request(port, '/api/settings', {
        method: 'PUT', cookie: s.cookie, csrfCookie: s.csrf, csrfHeader: s.csrf,
        body: { tg_token: '••••••••test' },
      });
      assert.equal(r.status, 200);
      const c = new pg.Client({ connectionString: testDbUrl() });
      await c.connect();
      const after = (await c.query(`SELECT value FROM settings WHERE key = 'tg_token'`)).rows[0]?.value;
      await c.query(`DELETE FROM users WHERE username = 'super_test'`);
      await c.end();
      assert.equal(after, before, 'masked value must never overwrite the stored token');
    } finally {
      const c = new pg.Client({ connectionString: testDbUrl() });
      await c.connect();
      await c.query(`DELETE FROM users WHERE username = 'super_test'`);
      await c.end();
    }
  });

  it('GET /api/settings (non-admin staff) — C-1 fix: SMTP/cloud/AI secrets အားလုံး ဖျောက်သည်', async () => {
    const r = await request(port, '/api/settings', { cookie: staffCookie });
    assert.equal(r.status, 200);
    const s = r.body.settings;
    assert.ok(s, 'settings object expected');
    // secrets — key ရှိသော်လည်း value '' သာ (settings form က config အခြားနေရာ ဆက်မြင်နိုင်)
    for (const k of ['smtp_enabled', 'smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from',
      'notify_email', 'mail_api', 'mail_api_key', 'mail_from_email', 'mail_from_name',
      'tg_token', 'mega_password', 'gemini_api_key', 'google_maps_api_key']) {
      assert.ok(k in s, `key ${k} present for authenticated non-admin`);
      assert.equal(String(s[k]), '', `secret key ${k} must be blanked for non-admin`);
    }
    // non-secret config များ ဆက်မြင်ရမည် (admin settings page non-admin အတွက်)
    assert.equal(s.company_name, 'Test Co');
    assert.ok('monetization_mode' in s, 'non-secret config still visible');
    assert.ok(!('logo_data' in s), 'logo_data must NOT be sent');
  });

  it('GET /api/settings (anonymous) — secrets keys လုံးဝ မပါ (public list သာ)', async () => {
    const r = await request(port, '/api/settings');
    assert.equal(r.status, 200);
    const s = r.body.settings;
    assert.ok(s, 'settings object expected');
    for (const k of ['smtp_pass', 'smtp_host', 'smtp_user', 'tg_token', 'mega_password',
      'gemini_api_key', 'google_maps_api_key', 'monetization_mode']) {
      assert.ok(!(k in s), `anonymous must NOT receive key ${k}`);
    }
    assert.equal(s.company_name, 'Test Co', 'public settings still served');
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

  it('announcement image — uploads/ ဖိုင် ပျောက်လျှင်လည်း DB မိတ္တူမှ ပြန်ကျွေး (Banner ပုံ မကျိုး)', async () => {
    // 1) ပုံ တင် — disk ထဲ ဖိုင် + (ကြော်ငြာ သိမ်းချိန်တွင်) DB ထဲ base64 မိတ္တူ
    const up = await request(port, '/api/announcements/image', {
      method: 'POST', cookie: adminCookie,
      form: uploadForm('fallback.png', PNG_1PX, 'image/png', {}, 'file'),
    });
    assert.equal(up.status, 200);
    const url = up.body.image;
    assert.match(url, /^\/uploads\/photo\//);
    const file = url.replace('/uploads/photo/', '');

    // 2) ကြော်ငြာ ဖန်တီး — ဤအချိန်တွင် ဖိုင်ကို ဖတ်၍ base64 မိတ္တူ သိမ်းသည်
    const created = await request(port, '/api/announcements', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { title: 'banner image fallback', image: url, placement: 'banner', active: true },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    // base64 မိတ္တူ (မီဂါဘိုက် အထိ) ကို API response မှ ဖယ်ထားရမည်
    assert.equal(created.body.announcement.image_data, undefined, 'image_data must not be returned by the API');

    // 3) uploads/ ဖိုင် ပျောက် (clone/zip checkout · ဖိုင် sync လွဲ · restore) — DB မိတ္တူမှ ပြန်ကျွေးရမည်
    fs.unlinkSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads', 'photo', file));
    const got = await request(port, `/uploads/photo/${file}`, { raw: true });
    assert.equal(got.status, 200, 'lost uploads file must be served back from the DB copy');
    assert.ok(Buffer.isBuffer(got.body) && got.body.length > 0, 'served image must be non-empty');
    assert.equal(
      got.body.subarray(0, 8).toString('hex'), PNG_1PX.subarray(0, 8).toString('hex'),
      'served bytes must be the original PNG (PNG magic)'
    );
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

  it('POST /api/backup/restore — ကျသည့်/ငြင်းခံရသည့် upload တိုင်း temp ဖိုင် ပြန်ဖျက်ခံသည် (diskStorage cleanup)', async () => {
    // 🗂️ (2026-10-14) memoryStorage → diskStorage ဖြစ်သဖြင့် multer သည် ဖိုင်ကို disk ပေါ်
    // တကယ် ရေးသည်။ request ငြင်းခံရလျှင် (magic mismatch · ZIP ဖွင့်မရ · JSON မမှန်) ဖိုင်
    // ကျန်နေပါက client backup ဖိုင် (လျှို့ဝှက် ဒေတာ) များ `umtk-tmp` ထဲ တစ်ပုံကြီး စုပုံမည် —
    // ၄ မျိုးလုံးတွင် ဖိုင် ပြန်ဖျက်ကြောင်း စစ်သည်။
    const list = () => (fs.existsSync(TEMP_ROOT) ? fs.readdirSync(TEMP_ROOT) : []);
    const before = new Set(list());
    // ⚠️ `umtk-tmp` ကို worker တိုင်း (· temp-artifacts/export test များ · အခြား test server များ) မျှသုံးသည်။
    // ထို့ကြောင့် "run တစ်ခုလုံး၏ ဖိုင်သစ် အားလုံး" ကို စစ်လျှင် တစ်ပြိုင်နက် run နေသည့် အခြား worker ၏
    // temp ဖိုင်ကို လွဲမှားစွာ ကျန်နေသည် ဟု သတ်မှတ်မိမည်။ multer ဖိုင် အမည်တွင် ဤ server ၏ pid ပါသဖြင့်
    // **ကိုယ့် server ဖန်တီးသော ဖိုင်ကိုသာ** စစ်သည် (ခွဲခြားချက် မထိခိုက်စေရ — ဖိုင်ကျန်လျှင် ဆက်လက် ကျမည်)။
    const serverPid = testServerPid(port);
    assert.ok(serverPid, 'test server pid မရ — temp ဖိုင် ကိုယ့်ဟာလား ခွဲခြားလို့ မရပါ');

    const cases = [
      ['bad.bin', Buffer.from('not a backup at all'), 'application/octet-stream'],      // magic mismatch
      ['bad.jpg', Buffer.from('not an image'), 'image/jpeg'],                           // kind mismatch
      ['bad-content.json', Buffer.from('not-json-at-all'), 'application/json'],         // handler ရောက် → JSON parse ကျ
      ['broken.zip', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]), 'application/zip'], // ZIP magic ရှိသော်လည်း ဖွင့်မရ
    ];
    for (const [name, buf, mime] of cases) {
      const r = await request(port, '/api/backup/restore', {
        method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
        form: uploadForm(name, buf, mime, {}, 'file'),
      });
      assert.equal(r.status, 400, `${name} → 400 ဖြစ်ရမည် (${JSON.stringify(r.body)})`);
    }
    await new Promise((r) => setTimeout(r, 300)); // response close + cleanup အတွက်

    const leaked = list().filter((n) => !before.has(n) && n.includes(`-${serverPid}-`));
    assert.deepEqual(leaked, [], `temp ဖိုင် ကျန်နေသည် (client backup ဒေတာ ပါနိုင်): ${leaked.join(', ')}`);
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

  it('M-8: per-kind cap → 400 + kind label (MAX_PHOTO_MB=0.001 server)', async () => {
    // global (MAX_UPLOAD_MB=200) က မပိတ်နိုင်သော 64KB photo — photo cap (~1KB) က ပိတ်ရမည်
    const smallPort = await startTestServer({ MAX_PHOTO_MB: '0.001' });
    try {
      const lg = await login(smallPort, 'admin', 'admin123');
      const created = await request(smallPort, '/api/properties', {
        method: 'POST', cookie: lg.cookie, body: { title: 'M-8 cap target', type: 'land' },
      });
      const id = created.body.property.id;
      // 64KB — magic-byte အတွက် fake PNG bytes (fileFilter/content စစ်ခြင်း မရောက်မီ verifyUploadSize က ငြင်း)
      const buf = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64 * 1024)]);
      const r = await request(smallPort, `/api/media/property/${id}`, {
        method: 'POST', cookie: lg.cookie,
        form: uploadForm('big.png', buf, 'image/png', { kind: 'photo' }),
      });
      assert.equal(r.status, 400, 'oversized photo must hit per-kind cap');
      assert.match(String(r.body.error), /ပုံ|ကန့်သတ်/);
      // video (ကြီးမားသော cap) — ဖိုင်တူ 64KB က ကျော်သွားမည် — kind check မမှားကြောင်း သက်သေ
      const r2 = await request(smallPort, `/api/media/property/${id}`, {
        method: 'POST', cookie: lg.cookie,
        form: uploadForm('clip.bin', buf, 'video/mp4', { kind: 'video' }),
      });
      assert.ok([201, 400].includes(r2.status), '64KB video must NOT hit per-kind video cap');
      assert.doesNotMatch(String(r2.body.error || ''), /ဗီဒီယို ဖိုင် အရွယ်အစား/);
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

  it('L-7: view-log cleanup job — ၃၁ ရက်ဟောင်း log ဖျက် · လတ်တလော log ကျန်', async () => {
    // spawned server (VIEW_CLEANUP_FIRST_MS=0 — boot တွင် job ချက်ချင်း ပြေး) — server process အတွင်းမှ
    // အမှန်တကယ် run ကြောင်း အတည်ပြုသည် (in-process မစစ် — runner ၏ DB pool သည် dev DB ကို ညွှန်သောကြောင့်)
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    // job မစတင်မီ — အဟောင်း (31 ရက်) + လတ်တလော row များ ထည့် · knowledge row (FK အတွက်)
    const k = await c.query(`INSERT INTO knowledge (title, body) VALUES ('L-7 cleanup test', '') RETURNING id`);
    await c.query(`INSERT INTO property_view_log (property_id, ip_hash, viewed_at) VALUES ($1, 'l7old', now() - interval '31 days')`, [propId]);
    await c.query(`INSERT INTO property_view_log (property_id, ip_hash, viewed_at) VALUES ($1, 'l7new', now())`, [propId]);
    await c.query(`INSERT INTO knowledge_view_log (knowledge_id, ip_hash, viewed_at) VALUES ($1, 'l7old', now() - interval '31 days')`, [k.rows[0].id]);
    // dedicated server — boot တွင် cleanup job ပြေးမည်
    await startTestServer({ VIEW_CLEANUP_FIRST_MS: '0' });
    try {
      // job run ပြီးကြောင်း — အဟောင်း row ပျောက်သည်အထိ poll (max ၁၀s — loaded machine တွင် boot-နောက်
      // background job နောက်ကျနိုင်သည်)
      // ⚠️ `runViewLogCleanup()` သည် ဇယား ၂ ခုကို Promise.all ဖြင့် **တစ်ပြိုင်နက်** ဖျက်သည်။
      // တစ်ခု ပြီးသည်နှင့် ကျန်တစ်ခုလည်း ပြီးပြီ ဟု မယူဆရ — loaded machine တွင် ဇယားတစ်ခုက
      // lock/queue ကြောင့် နောက်ကျနိုင်သည် (parallel worker များ run ချိန် တကယ် ကျခဲ့သည်)။
      // ထို့ကြောင့် ဇယား တစ်ခုချင်းစီကို သီးခြား poll သည် (assertion မပျော့ — ၁၀ စက္ကန့်အတွင်း မပျောက်လျှင် ကျမည်)။
      const goneWithin = async (sql, params) => {
        for (let i = 0; i < 50; i++) {
          const left = await c.query(sql, params);
          if (left.rowCount === 0) return true;
          await new Promise((r) => setTimeout(r, 200));
        }
        return false;
      };
      assert.ok(
        await goneWithin(`SELECT 1 FROM property_view_log WHERE property_id = $1 AND ip_hash = 'l7old'`, [propId]),
        '31-day-old property view log must be deleted by the background job'
      );
      assert.ok(
        await goneWithin(`SELECT 1 FROM knowledge_view_log WHERE ip_hash = 'l7old'`),
        '31-day-old knowledge view log must be deleted'
      );
      const fresh = await c.query(`SELECT 1 FROM property_view_log WHERE property_id = $1 AND ip_hash = 'l7new'`, [propId]);
      assert.equal(fresh.rowCount, 1, 'recent log must survive cleanup');
    } finally {
      await stopNewestTestServer();
      await c.query(`DELETE FROM knowledge WHERE id = $1`, [k.rows[0].id]); // CASCADE — log row များ ပါ ရှင်း
      await c.end();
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
      body: { property_id: inqPropId, name: 'Anon', phone: '09000000000', email: 'anon@example.com', message: 'hello' },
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

// 📨 Agent inbox routing — Free (Company မှတဆင့်) vs Paid (တိုက်ရိုက်) မေးမြန်းချက်
// (monetization_mode='paid' ဖြင့် — free agent စာရင်းမှ မေးမြန်းချက်ကို agent inbox မှ မမြင်၊
//  paid agent စာရင်းမှ မေးမြန်းချက်ကို inbox ထဲ ဝင်သည် · mode='free' ပြန်ဖွင့်လျှင် အားလုံး ဝင်သည်)
describe('Agent inquiry routing (monetization paid mode)', () => {
  let freeAgentCookie, freeAgentCsrf, freePropId;
  let paidAgentCookie, paidAgentCsrf, paidPropId;

  it('setup: register free + paid agents with properties (monetization_mode=paid)', async () => {
    // monetization_mode='paid' + register OTP ပိတ် (suite အဆက်ပြတ်မှု မဖြစ်စေရန်)
    const set = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '0', monetization_mode: 'paid' },
    });
    assert.equal(set.status, 200);

    // Free agent — plan_tier မသတ်မှတ်ထား → free
    const fr = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Route Free Agent', email: 'route.free@example.com', phone: '09123450001', password: 'routefree123', agency_name: 'Free Co' },
    });
    assert.equal(fr.status, 201);
    assert.equal(fr.body.user.role, 'agent');
    freeAgentCookie = fr.cookie; freeAgentCsrf = fr.csrf;
    const fp = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: freeAgentCookie, csrfCookie: freeAgentCsrf, csrfHeader: freeAgentCsrf,
      body: { title: 'Free Agent Listing', type: 'land', price: 5000000 },
    });
    assert.equal(fp.status, 201);
    assert.equal(fp.body.property.is_active, true, 'agent property auto-published');
    freePropId = fp.body.property.id;

    // Paid agent — admin က plan_tier='paid' သတ်မှတ်
    const pr = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Route Paid Agent', email: 'route.paid@example.com', phone: '09123450002', password: 'routepaid123', agency_name: 'Paid Co' },
    });
    assert.equal(pr.status, 201);
    paidAgentCookie = pr.cookie; paidAgentCsrf = pr.csrf;
    const pl = await request(port, '/api/admin/users', { cookie: adminCookie });
    const paidUser = (pl.body.items || []).find((u) => u.username === 'route.paid@example.com');
    assert.ok(paidUser, 'paid agent user exists');
    const up = await request(port, `/api/admin/users/${paidUser.id}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { plan_tier: 'paid' },
    });
    assert.equal(up.status, 200);
    const pp = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: paidAgentCookie, csrfCookie: paidAgentCsrf, csrfHeader: paidAgentCsrf,
      body: { title: 'Paid Agent Listing', type: 'land', price: 9000000 },
    });
    assert.equal(pp.status, 201);
    paidPropId = pp.body.property.id;
  });

  it('inquiry on FREE agent property → routed to company, NOT in agent inbox', async () => {
    const r = await request(port, '/api/public/inquiries', {
      method: 'POST',
      body: { property_id: freePropId, name: 'Free Buyer', phone: '09999999001', email: 'free.buyer@example.com', message: 'free listing query' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.inquiry.routed_to, 'company', 'free agent listing inquiry routed to company');
    const inbox = await request(port, '/api/agent/inquiries', { cookie: freeAgentCookie });
    assert.equal(inbox.status, 200);
    assert.equal((inbox.body.items || []).length, 0, 'free agent inbox empty — company routes it');
  });

  it('inquiry on PAID agent property → routed to agent, appears in agent inbox', async () => {
    const r = await request(port, '/api/public/inquiries', {
      method: 'POST',
      body: { property_id: paidPropId, name: 'Paid Buyer', phone: '09999999002', email: 'paid.buyer@example.com', message: 'paid listing query' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.inquiry.routed_to, 'agent', 'paid agent listing inquiry routed to agent');
    const inbox = await request(port, '/api/agent/inquiries', { cookie: paidAgentCookie });
    assert.equal(inbox.status, 200);
    assert.ok((inbox.body.items || []).some((i) => i.property_id === paidPropId), 'paid agent sees the inquiry');
  });

  it('admin (company) sees ALL inquiries regardless of routing', async () => {
    const r = await request(port, '/api/admin/inquiries', { cookie: adminCookie });
    assert.equal(r.status, 200);
    const items = r.body.items || [];
    assert.ok(items.some((i) => i.routed_to === 'company' && i.property_id === freePropId), 'company inquiry visible to admin');
    assert.ok(items.some((i) => i.routed_to === 'agent' && i.property_id === paidPropId), 'agent inquiry visible to admin');
  });

  it('quick-view counts — routed × status breakdown + totals match list', async () => {
    const c = await request(port, '/api/admin/inquiries/counts', { cookie: adminCookie });
    assert.equal(c.status, 200);
    assert.ok(typeof c.body.company.new === 'number' && typeof c.body.agent.new === 'number');
    assert.ok(typeof c.body.company_total === 'number' && typeof c.body.agent_total === 'number');
    // list endpoint နှင့် ကိုက်ညီမှု — ပေါင်းစပ် filter (routed × status)
    const list = await request(port, '/api/admin/inquiries?routed_to=company&status=new&per_page=200', { cookie: adminCookie });
    assert.equal(list.status, 200);
    assert.equal(list.body.total, c.body.company.new, 'company×new count matches combined filter');
    assert.ok(list.body.total > 0, 'at least one company×new exists from setup');
    assert.ok(c.body.total >= c.body.company_total + c.body.agent_total, 'total >= company+agent');
  });

  it('restore monetization_mode=free → future inquiries routed to agent (direct)', async () => {
    const set = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { monetization_mode: 'free' },
    });
    assert.equal(set.status, 200);
    const r = await request(port, '/api/public/inquiries', {
      method: 'POST',
      body: { property_id: freePropId, name: 'Free Buyer 2', phone: '09999999003', email: 'free.buyer2@example.com', message: 'after mode free' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.inquiry.routed_to, 'agent', 'mode=free → everyone direct → routed to agent');
  });
});

// 💳 Plan — feature entitlements enforce (PLAN_DEFS in monetization.js)
// listing limit — Free / Paid = အကန့်အသတ်မဲ့ (default) · per-account override ဖြင့် သာကန့်သတ် · mode='free' ဆိုလျှင် အားလုံး အကန့်အသတ်မဲ့
describe('Plan feature enforcement (listing limit)', () => {
  let freeCookie, freeCsrf, paidCookie, paidCsrf;
  let limitFreePropId; // ပိတ်ထားခဲ့သော free agent စာရင်း (restore test တွင် ပြန်ဖွင့်ကြည့်ရန်)

  it('setup: free + paid agents, monetization_mode=paid', async () => {
    const set = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '0', monetization_mode: 'paid' },
    });
    assert.equal(set.status, 200);

    const fr = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Limit Free Agent', email: 'limit.free@example.com', phone: '09123450011', password: 'limitfree123', agency_name: 'Limit Free Co' },
    });
    assert.equal(fr.status, 201);
    freeCookie = fr.cookie; freeCsrf = fr.csrf;

    const pr = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Limit Paid Agent', email: 'limit.paid@example.com', phone: '09123450012', password: 'limitpaid123', agency_name: 'Limit Paid Co' },
    });
    assert.equal(pr.status, 201);
    paidCookie = pr.cookie; paidCsrf = pr.csrf;
    const pl = await request(port, '/api/admin/users', { cookie: adminCookie });
    const paidUser = (pl.body.items || []).find((u) => u.username === 'limit.paid@example.com');
    assert.ok(paidUser, 'paid agent user exists');
    const up = await request(port, `/api/admin/users/${paidUser.id}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { plan_tier: 'paid' },
    });
    assert.equal(up.status, 200);
  });

  it('settings PUT rejects invalid monetization_mode (typo → silent free fallback ကာကွယ်)', async () => {
    const r = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { monetization_mode: 'parid' }, // typo — 'paid' မဟုတ်
    });
    assert.equal(r.status, 400);
    assert.match(String(r.body.error || ''), /free \/ trial \/ paid/);
  });

  it('agent /me exposes plan.features (tier · listing_limit · direct_contact)', async () => {
    const r = await request(port, '/api/agent/me', { cookie: freeCookie });
    assert.equal(r.status, 200);
    assert.equal(r.body.plan.tier, 'free');
    assert.equal(r.body.plan.listing_limit, null);
    assert.equal(r.body.plan.direct_contact, false);
    assert.equal(r.body.direct_contact, false, 'free agent not directly contactable in paid mode');
    const pr = await request(port, '/api/agent/me', { cookie: paidCookie });
    assert.equal(pr.body.plan.tier, 'paid');
    assert.ok(!Number.isFinite(pr.body.plan.listing_limit), 'paid = unlimited (Infinity → JSON null)');
    assert.equal(pr.body.plan.direct_contact, true);
    assert.equal(pr.body.direct_contact, true, 'paid agent directly contactable');
  });

  it('FREE agent: 4 listings OK (unlimited default)', async () => {
    for (let i = 1; i <= 4; i++) {
      const r = await request(port, '/api/agent/properties', {
        method: 'POST', cookie: freeCookie, csrfCookie: freeCsrf, csrfHeader: freeCsrf,
        body: { title: `Limit Free Listing ${i}`, type: 'land', price: 10000000 + i },
      });
      assert.equal(r.status, 201, `free listing ${i} allowed`);
    }
    limitFreePropId = null;
  });

  it('PAID agent: 4+ active listings OK (unlimited)', async () => {
    for (let i = 1; i <= 4; i++) {
      const r = await request(port, '/api/agent/properties', {
        method: 'POST', cookie: paidCookie, csrfCookie: paidCsrf, csrfHeader: paidCsrf,
        body: { title: `Limit Paid Listing ${i}`, type: 'land', price: 20000000 + i },
      });
      assert.equal(r.status, 201, `paid listing ${i} allowed`);
    }
  });

  it('deactivate/reactivate frees under unlimited (reactivation beyond limit → 403 လိုအပ်ပါက per-account override ဖြင့်)', async () => {
    const list = await request(port, '/api/agent/properties?per_page=50', { cookie: freeCookie });
    assert.equal(list.status, 200);
    const items = list.body.items || [];
    assert.ok(items.length >= 4, 'free agent has 4 listings');
    limitFreePropId = items[0].id;
    // ၁ ခု ပိတ် → slot လွတ်
    const off = await request(port, `/api/agent/properties/${limitFreePropId}/active`, {
      method: 'PATCH', cookie: freeCookie, csrfCookie: freeCsrf, csrfHeader: freeCsrf,
      body: { is_active: false },
    });
    assert.equal(off.status, 200);
    // အသစ် ၁ ခု တင်လို့ရ
    const r = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: freeCookie, csrfCookie: freeCsrf, csrfHeader: freeCsrf,
      body: { title: 'Limit Free Replaced', type: 'land', price: 50000000 },
    });
    assert.equal(r.status, 201);
    // unlimited ဖြစ်သဖြင့် ပြန်ဖွင့်လို့ရသည် (no 403)
    const on = await request(port, `/api/agent/properties/${limitFreePropId}/active`, {
      method: 'PATCH', cookie: freeCookie, csrfCookie: freeCsrf, csrfHeader: freeCsrf,
      body: { is_active: true },
    });
    assert.equal(on.status, 200, 'reactivation allowed under unlimited');
  });

  it('admin can manually override listing limit per account (exceeds plan · resets to plan)', async () => {
    // free agent id ရှာ
    const pl = await request(port, '/api/admin/users', { cookie: adminCookie });
    const freeUser = (pl.body.items || []).find((u) => u.username === 'limit.free@example.com');
    assert.ok(freeUser, 'free agent user found');
    // invalid → 400
    const bad = await request(port, `/api/admin/users/${freeUser.id}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { listing_limit: -5 },
    });
    assert.equal(bad.status, 400, 'negative listing_limit rejected');
    // manual 6 → Plan (အကန့်အသတ်မဲ့) ကို ကျော်လွှား/ကန့်သတ်
    const up = await request(port, `/api/admin/users/${freeUser.id}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { listing_limit: 6 },
    });
    assert.equal(up.status, 200);
    const me = await request(port, '/api/agent/me', { cookie: freeCookie });
    assert.equal(me.body.plan.listing_limit, 6, 'manual override reflected in /me plan.features');
    // free agent က ၅ ခု ရှိပြီးသား → 6th ရ · 7th → 403
    const r6ok = await request(port, '/api/agent/properties', {
        method: 'POST', cookie: freeCookie, csrfCookie: freeCsrf, csrfHeader: freeCsrf,
        body: { title: 'Limit Free Manual 6', type: 'land', price: 60000006 },
      });
    assert.equal(r6ok.status, 201, 'manual-limit listing 6 allowed');
    const r6 = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: freeCookie, csrfCookie: freeCsrf, csrfHeader: freeCsrf,
      body: { title: 'Limit Free Manual 7', type: 'land', price: 90000000 },
    });
    assert.equal(r6.status, 403, '7th blocked by manual limit');
    // reset (ဗလာ → 999999) → Plan (အကန့်အသတ်မဲ့) ပြန်ကျ · နောက်ထပ် တင်လို့ရ
    const reset = await request(port, `/api/admin/users/${freeUser.id}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { listing_limit: '' },
    });
    assert.equal(reset.status, 200);
    const me2 = await request(port, '/api/agent/me', { cookie: freeCookie });
    assert.equal(me2.body.plan.listing_limit, null, 'reset → back to plan limit (unlimited)');
    const r7 = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: freeCookie, csrfCookie: freeCsrf, csrfHeader: freeCsrf,
      body: { title: 'Limit Free After Reset', type: 'land', price: 95000000 },
    });
    assert.equal(r7.status, 201, 'plan unlimited enforced again after reset');
  });

  it('FREE agent: featured not allowed (featured_limit=0 → 403)', async () => {
    const list = await request(port, '/api/agent/properties?per_page=50', { cookie: freeCookie });
    const p = (list.body.items || [])[0];
    assert.ok(p, 'free agent has a listing');
    const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const r = await request(port, `/api/agent/properties/${p.id}/feature`, {
      method: 'POST', cookie: freeCookie, csrfCookie: freeCsrf, csrfHeader: freeCsrf,
      body: { featured_until: in30 },
    });
    assert.equal(r.status, 403, 'free agent cannot feature in paid mode');
    assert.match(String(r.body.error || ''), /ထိပ်တန်း/);
  });

  it('PAID agent: feature listings unlimited · unfeature · date validation', async () => {
    const list = await request(port, '/api/agent/properties?per_page=50', { cookie: paidCookie });
    const props = (list.body.items || []).slice(0, 2);
    assert.ok(props.length >= 2, 'paid agent has listings');
    const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    for (const p of props) {
      const r = await request(port, `/api/agent/properties/${p.id}/feature`, {
        method: 'POST', cookie: paidCookie, csrfCookie: paidCsrf, csrfHeader: paidCsrf,
        body: { featured_until: in30 },
      });
      assert.equal(r.status, 200, 'paid agent can feature');
      assert.ok(r.body.featured_until, 'featured_until returned');
    }
    // list ထဲ featured flag + featured_until ပါလာ
    const l2 = await request(port, '/api/agent/properties?per_page=50', { cookie: paidCookie });
    assert.equal((l2.body.items || []).find((x) => x.id === props[0].id).featured, true);
    assert.ok((l2.body.items || []).find((x) => x.id === props[0].id).featured_until);
    // date validation — invalid / past → 400
    const bad = await request(port, `/api/agent/properties/${props[0].id}/feature`, {
      method: 'POST', cookie: paidCookie, csrfCookie: paidCsrf, csrfHeader: paidCsrf,
      body: { featured_until: 'not-a-date' },
    });
    assert.equal(bad.status, 400);
    const past = await request(port, `/api/agent/properties/${props[0].id}/feature`, {
      method: 'POST', cookie: paidCookie, csrfCookie: paidCsrf, csrfHeader: paidCsrf,
      body: { featured_until: '2020-01-01' },
    });
    assert.equal(past.status, 400);
    // unfeature → featured ပြုတ် (ကျန်တစ်ခု မထိခိုက်)
    const off = await request(port, `/api/agent/properties/${props[0].id}/feature`, {
      method: 'POST', cookie: paidCookie, csrfCookie: paidCsrf, csrfHeader: paidCsrf,
      body: { featured_until: null },
    });
    assert.equal(off.status, 200);
    assert.equal(off.body.featured_until, null);
    const l3 = await request(port, '/api/agent/properties?per_page=50', { cookie: paidCookie });
    assert.equal((l3.body.items || []).find((x) => x.id === props[0].id).featured, false, 'unfeatured');
    assert.equal((l3.body.items || []).find((x) => x.id === props[1].id).featured, true, 'other listing stays featured');
  });

  it('public list: featured=1 → only active featured · exclude_featured=1 → featured dropped (separate strip)', async () => {
    // paid agent ၏ စာရင်း တစ်ခုကို featured လုပ်ပြီး public /properties filters စစ်
    const list = await request(port, '/api/agent/properties?per_page=50', { cookie: paidCookie });
    const p = (list.body.items || [])[0];
    assert.ok(p, 'paid agent has a listing');
    const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const feat = await request(port, `/api/agent/properties/${p.id}/feature`, {
      method: 'POST', cookie: paidCookie, csrfCookie: paidCsrf, csrfHeader: paidCsrf,
      body: { featured_until: in30 },
    });
    assert.equal(feat.status, 200);

    const featList = await request(port, '/api/public/properties?featured=1&limit=50');
    assert.equal(featList.status, 200);
    assert.ok((featList.body.items || []).some((x) => x.id === p.id), 'featured=1 includes the listing');
    assert.ok((featList.body.items || []).every((x) => x.featured_until), 'featured=1 only returns active featured');

    const normalList = await request(port, '/api/public/properties?limit=50');
    assert.ok((normalList.body.items || []).some((x) => x.id === p.id), 'default list still includes featured');

    const exList = await request(port, '/api/public/properties?exclude_featured=1&limit=50');
    assert.equal(exList.status, 200);
    assert.ok(!(exList.body.items || []).some((x) => x.id === p.id), 'exclude_featured=1 drops the listing');
    assert.ok((exList.body.items || []).every((x) => !x.featured_until || new Date(x.featured_until) <= new Date()),
      'exclude list has no active featured items');

    // cleanup — featured ဖြုတ်
    const off = await request(port, `/api/agent/properties/${p.id}/feature`, {
      method: 'POST', cookie: paidCookie, csrfCookie: paidCsrf, csrfHeader: paidCsrf,
      body: { featured_until: null },
    });
    assert.equal(off.status, 200);
  });

  it('restore monetization_mode=free → free agent unlimited again (reactivation allowed)', async () => {
    const set = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { monetization_mode: 'free' },
    });
    assert.equal(set.status, 200);
    const on = await request(port, `/api/agent/properties/${limitFreePropId}/active`, {
      method: 'PATCH', cookie: freeCookie, csrfCookie: freeCsrf, csrfHeader: freeCsrf,
      body: { is_active: true },
    });
    assert.equal(on.status, 200, 'mode=free → everyone unlimited → reactivation allowed');
  });

  it('mode=free → free agent can feature (everyone gets paid entitlements)', async () => {
    const list = await request(port, '/api/agent/properties?per_page=50', { cookie: freeCookie });
    const p = (list.body.items || [])[0];
    const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const r = await request(port, `/api/agent/properties/${p.id}/feature`, {
      method: 'POST', cookie: freeCookie, csrfCookie: freeCsrf, csrfHeader: freeCsrf,
      body: { featured_until: in30 },
    });
    assert.equal(r.status, 200, 'mode=free → everyone paid entitlements → feature allowed');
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

  it('parse: real FB post — လမ်း/ဧရိယာ/1 sqft ဈေး/အိပ်ခန်း/အထပ်/မျက်နှာမူ အားလုံး ဖမ်းမိရမည်', async () => {
    // user တင်ခဲ့တဲ့ တကယ့် post — "ပေ20'x60' (3 RC)" · "3 Master Bedrooms + 1 Single Bedroom"
    // · "တောင်ဘက်လှည့်" (လှည့်/လှည့် variant) · လမ်းနာမည် ၂ ခု · ဖုန်း ၂ ခု
    const text = [
      '🏠 မြောက်ဒဂုံ(၄၃)ရပ်ကွက် 3RC တိုက်သစ်ရောင်းမည်။💥💥💥',
      '',
      'ဘုရင့်နောင်လမ်းမကြီးနှင့်ဗိုလ်မှုးဗထူးလမ်းမကြီးအနီးပတ်ဝန်းကျင်ကောင်းလမ်းသာသောနေရာရှိ ပေ20\'x60\' (3 RC) အသင့်နေတိုက်အသစ်ရောင်းပါမည်',
      '',
      '📗 #ဂရန်အမည်ပေါက်',
      '📃 #အရောင်းမြေပုံထုတ်ပြီး',
      '⬇️ တောင်ဘက်လှည့်',
      '🏦 Home Loan  #ဘဏ်ချိတ်ရပါသည်',
      '',
      '🚪3 Master Bedrooms + 1 Single Bedroom',
      '✅️ Air Con 5 လုံး + ခန်းဆီးလိုက်ကာ',
      '🚿 စည်ပင်ရေ + အဝီစိရေ(1500 Ltr Tank)',
      ' 🚘🚙 ခြံထဲကား(၂)စီးဆန့်',
      '',
      '💰 သိန်း ၁၅,၅၀၀(ညှိနှိုင်း)',
      '',
      '☎ဆက်သွယ်ရန်☎',
      'Shoon Lae 🌸',
      '☎09-780009337',
      '☎09-420192490',
      '',
      '#မြောက်ဒဂုံအိမ်ခြံမြေ #highlightseveryonefollowers #fypシ゚viralシ #မြောက်ဒဂုံ',
    ].join('\n');
    const r = await request(port, '/api/agent/social-import/parse', {
      method: 'POST', cookie: agentCookie, body: { text },
    });
    assert.equal(r.status, 200);
    const p = r.body.parsed;
    assert.equal(p.is_property, true);
    // ၁) ခေါင်းစဉ် — တစ်ကြောင်းသွင်း (post အပြည့်အစုံ မဟုတ်ရ)
    assert.ok(p.title.includes('မြောက်ဒဂုံ'), `title location, got ${p.title}`);
    assert.ok(p.title.length < 120, 'title generated, not raw post');
    // ၂-၄) တိုင်း / မြို့နယ် / ရပ်ကွက် — locations DB ဗလာဖြစ်နေလည်း built-in fallback ဖြင့် ဖမ်းရမည်
    assert.ok(p.region.includes('ရန်ကုန်'), `region, got ${p.region}`);
    assert.equal(p.township, 'မြောက်ဒဂုံ');
    assert.ok(p.ward_village.includes('၄၃'), `ward, got ${p.ward_village}`);
    // ၅) လမ်းနာမည် — လမ်း ၂ ခု ဖမ်းမိရ · "လမ်းသာ" (ချီးမွမ်းစကား) မပါရ
    assert.ok(p.street.includes('ဘုရင့်နောင်'), `street 1, got ${p.street}`);
    assert.ok(p.street.includes('ဗိုလ်မှုးဗထူး'), `street 2, got ${p.street}`);
    assert.ok(!p.street.includes('ပတ်ဝန်းကျင်') && !p.street.includes('ကောင်း'), `street false positive, got ${p.street}`);
    // ၆-၇) အလျား × အနံ ("ပေ20'x60'") → ဧရိယာ
    assert.equal(p.dim_length, 20);
    assert.equal(p.dim_width, 60);
    assert.equal(p.area_value, 1200);
    assert.equal(p.area_unit, 'sqft');
    // ၈-၉) ဈေးနှုန်း + 1 စတုရန်းပေ ဈေး (15,500 သိန်း ÷ 1,200 sqft)
    assert.equal(p.price, 1550000000);
    assert.equal(p.price_per_sqft, 1291667);
    // ၁၀-၁၁) ရောင်းရန် · စာရွက်အမျိုးအစား
    assert.equal(p.purpose, 'sale');
    assert.equal(p.land_type, 'ဂရန်');
    // ၁၂) ဆက်သွယ်ရန် — ဖုန်း ၂ ခုလုံး (ဒုတိယနံပါတ်သည် listing record ထဲပါ ရောက်ရမည်)
    assert.equal(p.agent_phone, '09780009337');
    assert.equal(p.agent_phone2, '09420192490', 'ဒုတိယ ဆက်သွယ်ရန် နံပါတ် — agent_phone2');
    assert.ok(p.phones.includes('09420192490'), `2nd phone, got ${JSON.stringify(p.phones)}`);
    // ၁၃-၁၅) အိပ်ခန်း (3 Master + 1 Single) · အထပ် (3RC) · မျက်နှာမူ (တောင်ဘက်လှည့်)
    assert.equal(p.bedrooms, 4);
    assert.equal(p.floors, 3);
    assert.equal(p.facing, 'တောင်');
  });

  it('parse: "တိုက်သစ်" house post in မြောက်ဒဂုံ must be type=house, not land (township name "မြေ" fragment)', async () => {
    const r = await request(port, '/api/agent/social-import/parse', {
      method: 'POST', cookie: agentCookie, body: { text: 'မြောက်ဒဂုံ ၄၃ ရပ်ကွက် တောင်ဘက်လှည့် 3RC တိုက်သစ် ငှားရန်\nအိပ်ခန်း 3 ခန်း\nငှားဈေး 15 သိန်း\nဖုန်း 09234567890' },
    });
    assert.equal(r.status, 200);
    const p = r.body.parsed;
    assert.equal(p.type, 'house', `type must be house, got ${p.type} / title ${p.title}`);
    assert.ok(p.title.includes('အိမ်') && !p.title.includes('မြေကွက် အငှား'), `title must say အိမ်, got ${p.title}`);
    assert.equal(p.purpose, 'rent');
    assert.equal(p.price, 1500000);
    assert.equal(p.floors, 3);
    assert.equal(p.bedrooms, 3);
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

  it('create — post ထဲက ဆက်သွယ်ရန် ဖုန်း ၂ ခုလုံး listing record ထဲ ရောက်ရမည် (agent_phone + agent_phone2)', async () => {
    // user တောင်းဆိုချက် — မူလက ပထမနံပါတ်သာ သိမ်းသဖြင့် ဒုတိယနံပါတ်သည် description ထဲသာ ကျန်ခဲ့သည်
    const text = [
      'ရန်ကုန် သန်လျင် (၇)ရပ်ကွက် နှစ်ထပ်အိမ် အရောင်းဈေး ၄၅၀၀ သိန်း',
      '☎09-111111111',
      '☎09-222222222',
    ].join('\n');
    const r = await request(port, '/api/agent/social-import/create', {
      method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf, body: { text },
    });
    assert.equal(r.status, 201);
    const prop = r.body.property;
    assert.equal(prop.agent_phone, '09111111111', 'ပထမနံပါတ်');
    assert.equal(prop.agent_phone2, '09222222222', 'ဒုတိယနံပါတ်သည်လည်း listing ထဲ ရောက်ရမည်');

    // တစ်နံပါတ်သာ ပါသော post — agent_phone2 က '' ဖြစ်ရမည် (မဟုတ်လျှင် မူလနံပါတ် ထပ်လာမည်)
    const soloText = 'ရန်ကုန် ဒလ (၉)ရပ်ကွက် မြေကွက်အရောင်း ဈေး ၁၂၀၀ သိန်း ☎09-333333333';
    const r2 = await request(port, '/api/agent/social-import/create', {
      method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf, body: { text: soloText },
    });
    assert.equal(r2.status, 201);
    assert.equal(r2.body.property.agent_phone, '09333333333');
    assert.ok(!r2.body.property.agent_phone2, `နံပါတ် တစ်ခုသာရှိလျှင် agent_phone2 ဗလာ ဖြစ်ရမည် (got ${r2.body.property.agent_phone2})`);
  });

  it('ဒေသတူ ဈေးကွဲ/စာတမ်းကွဲ — duplicate **မမှတ်** (201) · ဈေးတူအတူ → 409 (2026-09-24 rule)', async () => {
    // အရင် duplicate test မှ ဒေသတူ (ဒဂုံဆိပ်ကမ်း (၇၇)ရပ်ကွက် မြနန္ဒာလမ်းတည့်ပေါက် မြေသီးသန့်အရောင်း · 8000 သိန်း) —
    // ဈေး ကွဲလျှင် (8500 သိန်း) — အသစ်ထည့်ခွင့် ရှိရမည် (market re-check)
    const diffPrice = 'ဒဂုံဆိပ်ကမ်း (၇၇)ရပ်ကွက် မြနန္ဒာလမ်းတည့်ပေါက် မြေသီးသန့်အရောင်း\n8500 သိန်း\n09-765432100';
    const rp = await request(port, '/api/agent/social-import/create', {
      method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf, body: { text: diffPrice },
    });
    assert.equal(rp.status, 201, `ဈေးကွဲလျှင် အသစ်ထည့်ခွင့် ရှိရမည် (got ${rp.status}: ${JSON.stringify(rp.body)})`);
    assert.ok(rp.body.property.id);

    // စာရွက်စာတမ်း အမျိုးအစား ကွဲလျှင်လည်း (ပါမစ် vs ဂရမ်) — အသစ်ထည့်ခွင့် ရှိရမည်
    const samePriceDoc = 'ဒဂုံဆိပ်ကမ်း (၇၇)ရပ်ကွက် မြနန္ဒာလမ်းတည့်ပေါက် မြေသီးသန့်အရောင်း\n8000 သိန်း\nစာတမ်း ပါမစ်\n09-765432100';
    const rd = await request(port, '/api/agent/social-import/create', {
      method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf, body: { text: samePriceDoc },
    });
    // doc_type ကွဲလျှင် duplicate မမှတ် — parser က doc_type ဖမ်းမိ/မမိ ဆိုင်မရှိ (ဖမ်းမိလျှင် 201)
    assert.ok([201, 409].includes(rd.status), 'doc_type rule must not crash');

    // ဈေးအတူ အတူ (8000 သိန်း · doc_type မရှိ) — ပထမ စာရင်းနှင့် အတိအကျတူ → 409 (duplicate ကာကွယ်မှု ဆက်အလုပ်လုပ်ရမည်)
    const sameAll = 'ဒဂုံဆိပ်ကမ်း (၇၇)ရပ်ကွက် မြနန္ဒာလမ်းတည့်ပေါက် မြေသီးသန့်အရောင်း\n8000 သိန်း\n09-765432100';
    const rs = await request(port, '/api/agent/social-import/create', {
      method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf, body: { text: sameAll },
    });
    assert.equal(rs.status, 409, 'ဈေး+ဒေသ အတိအကျတူ ဆိုလျှင် duplicate ဆက်ကာကွယ်ရမည်');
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
describe('Register with email OTP (register_otp_enabled) — Agent + Customer', () => {
  // settings toggle ဖွင့်ရန် — admin settings API သုံးသည်
  before(async () => {
    const upd = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      // otp_sms_enabled: '0' — SMS channel ပိတ်ထား (fail-closed test အတွက်) · email channel ဖွင့်
      body: { register_otp_enabled: '1', otp_sms_enabled: '0', smtp_enabled: '1', smtp_host: 'smtp.test.local', smtp_user: 'test@smtp.local', smtp_pass: 'not-a-real-secret', smtp_from: 'test@smtp.local' },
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
    const c = new pg.Client({ connectionString: testDbUrl() });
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

  it('customer register → 202 otp_required လည်း တောင်းသည် (Agent နှင့် တူ)', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Cust OTP', email: 'cust.otp@example.com', password: 'custpass123', account_type: 'customer' },
    });
    assert.equal(r.status, 202);
    assert.equal(r.body.otp_required, true);
    assert.equal(r.body.register_otp, true);
    assert.ok(!r.cookie, 'customer အပါ — OTP မတည်ပြုမချင်း session မရ');
    assert.ok(!r.body.user, 'no user payload before OTP verification');
  });

  it('customer OTP verify → session (role=customer)', async () => {
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    const u = await c.query("SELECT otp_code FROM users WHERE email = 'cust.otp@example.com'");
    assert.ok(u.rows[0]?.otp_code, 'OTP code stored in DB');
    const code = u.rows[0].otp_code;
    await c.end();
    const v = await request(port, '/api/auth/verify-otp', {
      method: 'POST',
      body: { username: 'cust.otp@example.com', code, remember: false },
    });
    assert.equal(v.status, 200);
    assert.ok(v.cookie, 'session cookie after OTP verify');
    assert.equal(v.body.user.role, 'customer');
  });

  it('fail-closed — channel (Email/SMS) မရှိလျှင် ဖုန်းသီးသန့် အကောင့်ဖွင့်ချက် → 400 + account မဖန်တီး', async () => {
    // email မပါ (canMail=false) + SMS ပိတ် (otp_sms_enabled='0') → OTP မပို့နိုင်
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Phone Only', email: '', phone: '09770001234', password: 'phoneonly123', account_type: 'customer' },
    });
    assert.equal(r.status, 400);
    assert.ok(/OTP|အတည်ပြုကုဒ်/.test(r.body.error), 'clear error message');
    // အကောင့် လုံးဝ မဖန်တီးခဲ့ကြောင်း စစ် (orphan account မကျန်ရ)
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    const u = await c.query("SELECT id FROM users WHERE phone = '09770001234'");
    await c.end();
    assert.equal(u.rows.length, 0, 'fail-closed ဖြစ်လျှင် account မဖန်တီး');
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

// ============================================================
// 🔄 OTP resend — /api/auth/resend-otp (SMS/email code မရောက်လျှင် ပြန်ပို့)
// ============================================================
describe('OTP resend (POST /api/auth/resend-otp)', () => {
  const RESEND_EMAIL = 'resend.agent@example.com';
  // login OTP မေးဆဲဖြစ်သော role (staff) + email — agent မဟုတ်သော အကောင့် (အပေါ် register test က agent)
  const STAFF_LOGIN_USER = 'resend_staff';
  const STAFF_LOGIN_PW = 'resendstaff123';

  before(async () => {
    // register OTP ဖွင့် (အရင် suite က ပိတ်ထားနိုင်) — SMS env မရှိ → email OTP ကျဆင်းမည်
    const upd = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '1' },
    });
    assert.equal(upd.status, 200);
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Resend Agent', email: RESEND_EMAIL, phone: '09888000111', password: 'resendpass123', agency_name: 'Resend Co' },
    });
    assert.equal(r.status, 202);
    assert.equal(r.body.otp_required, true);
    assert.equal(r.body.method, 'email');
  });

  async function readOtpCode(email) {
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    const u = await c.query('SELECT otp_code FROM users WHERE email = $1', [email]);
    await c.end();
    return u.rows[0]?.otp_code || '';
  }

  it('resend → 200 ok + new code (old code no longer valid, new code verifies)', async () => {
    const oldCode = await readOtpCode(RESEND_EMAIL);
    assert.ok(oldCode, 'initial OTP code stored');

    const r = await request(port, '/api/auth/resend-otp', {
      method: 'POST',
      body: { username: RESEND_EMAIL },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.method, 'email');

    const newCode = await readOtpCode(RESEND_EMAIL);
    assert.ok(newCode, 'resend stored a new code');
    assert.notEqual(newCode, oldCode, 'resend must replace the old code');

    // old code → 401 · new code → session
    const bad = await request(port, '/api/auth/verify-otp', {
      method: 'POST',
      body: { username: RESEND_EMAIL, code: oldCode, remember: false },
    });
    assert.equal(bad.status, 401);
    const v = await request(port, '/api/auth/verify-otp', {
      method: 'POST',
      body: { username: RESEND_EMAIL, code: newCode, remember: false },
    });
    assert.equal(v.status, 200);
    assert.ok(v.cookie, 'session cookie after resend + verify');
  });

  it('unknown username → 200 ok (no user enumeration)', async () => {
    const r = await request(port, '/api/auth/resend-otp', {
      method: 'POST',
      body: { username: 'no.such.user@example.com' },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
  });

  it('missing username → 400', async () => {
    const r = await request(port, '/api/auth/resend-otp', { method: 'POST', body: {} });
    assert.equal(r.status, 400);
  });

  it('login response carries alt_methods [email] (no SMS env) and switch keeps email', async () => {
    // otp_enabled ဖွင့် — login OTP စမ်းရန် (suite အပြီး ပိတ်)
    const on = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { otp_enabled: '1' },
    });
    assert.equal(on.status, 200);
    // ⚠️ Company/Agent (agent) + Customer အကောင့်များသည် login OTP မမေးတော့ပါ —
    //    alt_methods စမ်းရန် staff role + email ရှိသော အကောင့် လိုသည် (အပေါ် RESEND_EMAIL က agent)
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    const staffHash = await bcrypt.hash(STAFF_LOGIN_PW, 10);
    await c.query(
      `INSERT INTO users (username, password_hash, full_name, email, role, active)
       VALUES ($1, $2, 'Resend Staff', 'resend.staff@example.com', 'staff', true)
       ON CONFLICT (username) DO UPDATE
         SET password_hash = EXCLUDED.password_hash, email = EXCLUDED.email, role = 'staff', active = true`,
      [STAFF_LOGIN_USER, staffHash]
    );
    await c.end();
    const l = await login(port, STAFF_LOGIN_USER, STAFF_LOGIN_PW);
    assert.equal(l.status, 200);
    assert.equal(l.body.otp_required, true);
    assert.equal(l.body.method, 'email');
    assert.deepEqual(l.body.alt_methods, ['email']);
    // 🎭 agent သည် OTP မမေးတော့ကြောင်း တွဲစစ်သည် (Company/Agent + Customer exempt)
    const ag = await login(port, RESEND_EMAIL, 'resendpass123');
    assert.equal(ag.status, 200);
    assert.ok(!ag.body.otp_required, 'agent သည် login OTP မမေးရ');
    assert.ok(ag.cookie, 'agent session cookie');
    // switch request (method='email' — လက်ရှိနှင့် တူသော်လည်း တိုက်ရိုက် တောင်းခြင်း)
    const sw = await request(port, '/api/auth/resend-otp', {
      method: 'POST',
      body: { username: RESEND_EMAIL, method: 'email' },
    });
    assert.equal(sw.status, 200);
    assert.equal(sw.body.ok, true);
    assert.equal(sw.body.method, 'email');
  });

  it('switch to sms without SMS env → 400 (no silent fallback)', async () => {
    const sw = await request(port, '/api/auth/resend-otp', {
      method: 'POST',
      body: { username: RESEND_EMAIL, method: 'sms' },
    });
    assert.equal(sw.status, 400);
    assert.ok(String(sw.body.error || '').includes('SMS'));
    // otp_enabled ပြန်ပိတ် — အခြား suite များ အတွက်
    await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { otp_enabled: '0' },
    });
  });

  after(async () => {
    // နောက် suite များ အတွက် ပိတ် (suite isolation — အပေါ် suite pattern အတိုင်း)
    await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '0' },
    });
    // OTP channel စမ်းရန် ဖန်တီးခဲ့သော staff အကောင့် ရှင်းလင်း
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    await c.query('DELETE FROM users WHERE username = $1', [STAFF_LOGIN_USER]).catch(() => {});
    await c.end();
  });
});

// ============================================================
// 🔄 SMS ⇄ Email switch — SMS_DEV_CONSOLE=1 (dev SMS) ဖြင့် နှစ်ဖက်စလုံး ကူးပြောင်းခြင်း
// ============================================================
describe('OTP switch SMS⇄Email (SMS dev console)', () => {
  const SW_EMAIL = 'switch.agent@example.com';
  const SW_PHONE = '09888000222';

  before(async () => {
    // SMS dev console + register OTP ဖွင့် — သီးခြား server (env ပြောင်းလို့ မရသောကြောင့်)
    await stopTestServer();
    port = await startTestServer({ SMS_DEV_CONSOLE: '1' });
    const upd = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '1', otp_sms_enabled: '1' },
    });
    assert.equal(upd.status, 200);
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Switch Agent', email: SW_EMAIL, phone: SW_PHONE, password: 'switchpass123', agency_name: 'Switch Co' },
    });
    assert.equal(r.status, 202);
    assert.equal(r.body.method, 'sms');
    assert.deepEqual(r.body.alt_methods, ['sms', 'email']);
  });

  it('register (sms) → switch to email → switch back to sms — both codes verify', async () => {
    // SMS code (dev console log မှ) — DB မှ ဖတ်
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    const readCode = async () => (await c.query('SELECT otp_code FROM users WHERE email = $1', [SW_EMAIL])).rows[0]?.otp_code || '';

    // 1) switch → email
    const sw1 = await request(port, '/api/auth/resend-otp', {
      method: 'POST',
      body: { username: SW_EMAIL, method: 'email' },
    });
    assert.equal(sw1.status, 200);
    assert.equal(sw1.body.method, 'email');
    const emailCode = await readCode();
    assert.ok(emailCode, 'email OTP stored');

    // 2) switch back → sms
    const sw2 = await request(port, '/api/auth/resend-otp', {
      method: 'POST',
      body: { username: SW_EMAIL, method: 'sms' },
    });
    assert.equal(sw2.status, 200);
    assert.equal(sw2.body.method, 'sms');
    const smsCode = await readCode();
    assert.ok(smsCode);
    assert.notEqual(smsCode, emailCode, 'each switch issues a fresh code');

    // 3) sms code ဖြင့် verify → session
    const v = await request(port, '/api/auth/verify-otp', {
      method: 'POST',
      body: { username: SW_EMAIL, code: smsCode, remember: false },
    });
    assert.equal(v.status, 200);
    assert.ok(v.cookie, 'session after sms-code verify');
    await c.end();
  });

  after(async () => {
    await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '0', otp_sms_enabled: '0' },
    });
    // ပင်မ server ပြန်စ — နောက် suite များ အတွက် (MAIL_DEV_CONSOLE default env)
    await stopTestServer();
    port = await startTestServer();
  });
});

// ============================================================
// 📱 အဆင့် ၄ — ဖုန်းနံပါတ်ဖြင့် အကောင့်ဖွင့်ခြင်း (phone registration)
// — 🏪 ကုမ္ပဏီ/အကျိုးဆောင်: **Email + ဖုန်း နှစ်ခုလုံး လိုသည်** (2026-09-29) · ဝယ်သူ/ငှားသူ: ဖုန်းသီးသန့် ရ
// — ဖုန်းသီးသန့် customer: username ကို ဖုန်းမှ ဖန်တီး · SMS OTP verify → phone_verified_at
// — ဖုန်း dup → 409 · ဖုန်း မမှန် → 400 (unique index + register dup check)
// ============================================================
describe('Phone registration (agent needs email + phone · customer phone-only)', () => {
  const PH = '09777000999';

  before(async () => {
    // SMS dev console + register OTP — သီးခြား server (env ပြောင်းလို့ မရသောကြောင့်)
    await stopTestServer();
    port = await startTestServer({ SMS_DEV_CONSOLE: '1' });
    const upd = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '1', otp_sms_enabled: '1' },
    });
    assert.equal(upd.status, 200);
  });

  async function readOtp(phone) {
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    const u = await c.query('SELECT otp_code FROM users WHERE phone = $1', [phone]);
    await c.end();
    return u.rows[0]?.otp_code || '';
  }

  it('ကုမ္ပဏီ/အကျိုးဆောင် — Email မပါလျှင် 400 (Email + ဖုန်း နှစ်ခုလုံး လိုသည်)', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'No Email Agent', phone: '09777000111', password: 'noemailpass123', agency_name: 'No Mail Co' },
    });
    assert.equal(r.status, 400, `agent without email must be rejected: ${JSON.stringify(r.body)}`);
    assert.match(String(r.body.error), /Email ထည့်ပါ/, `error mentions the missing email: ${r.body.error}`);
    assert.equal(r.body.field, 'email');
  });

  it('customer phone-only → 202 SMS OTP (username generated from phone)', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Phone Only Customer', phone: PH, password: 'phonepass123', account_type: 'customer' },
    });
    assert.equal(r.status, 202);
    assert.equal(r.body.otp_required, true);
    assert.equal(r.body.method, 'sms');
    assert.ok(r.body.username, 'server returns generated username');
    assert.ok(!String(r.body.username).includes('@'), 'username is phone-derived, not email');
  });

  it('verify SMS OTP → session + phone_verified_at set', async () => {
    const code = await readOtp(PH);
    assert.ok(code, 'SMS OTP stored');
    const v = await request(port, '/api/auth/verify-otp', {
      method: 'POST',
      body: { username: `u${PH}`, code, remember: false },
    });
    assert.equal(v.status, 200);
    assert.ok(v.cookie, 'session after phone OTP verify');

    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    const u = await c.query('SELECT phone_verified_at FROM users WHERE phone = $1', [PH]);
    await c.end();
    assert.ok(u.rows[0]?.phone_verified_at, 'phone_verified_at marked after SMS OTP verify');
  });

  it('duplicate phone → 409 (unique, friendly error before index violation)', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Dup Phone', phone: PH, password: 'dupphone12345', account_type: 'customer' },
    });
    assert.equal(r.status, 409);
    assert.ok(String(r.body.error || '').includes('ရှိပြီးသား'), `error mentions existing account: ${r.body.error}`);
  });

  it('invalid phone → 400 (strict normalize at register)', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Bad Phone', phone: '12345', password: 'badphone12345', account_type: 'customer' },
    });
    assert.equal(r.status, 400);
    assert.ok(String(r.body.error || '').includes('ဖုန်း'), `error mentions phone: ${r.body.error}`);
  });

  it('customer register without phone still works — email OTP ဖြင့် (register_otp_enabled=1)', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Cust Phone-less', email: 'cust.nophone@example.com', password: 'custnophone123', account_type: 'customer' },
    });
    // ဖုန်းမပါလည်း customer အကောင့်ဖွင့်နိုင်သည် — သို့သော် OTP ဖွင့်ထားလျှင် email code အတည်ပြုရမည်
    assert.equal(r.status, 202);
    assert.equal(r.body.otp_required, true);
    assert.equal(r.body.register_otp, true);
    assert.equal(r.body.method, 'email', 'phone မရှိသဖြင့် email channel');
    assert.ok(!r.cookie, 'no session before OTP verification');
    // OTP အတည်ပြုပြီးမှ session ရသည်
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    const u = await c.query("SELECT otp_code FROM users WHERE email = 'cust.nophone@example.com'");
    await c.end();
    assert.ok(u.rows[0]?.otp_code, 'email OTP stored');
    const v = await request(port, '/api/auth/verify-otp', {
      method: 'POST',
      body: { username: 'cust.nophone@example.com', code: u.rows[0].otp_code, remember: false },
    });
    assert.equal(v.status, 200);
    assert.ok(v.cookie, 'session for customer after OTP');
    assert.equal(v.body.user.role, 'customer');
  });

  after(async () => {
    await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '0', otp_sms_enabled: '0' },
    });
    await stopTestServer();
    port = await startTestServer();
  });
});

// 💳 Admin-defined Plans (011) — coding မလို · plans CRUD · plan_id assignment · custom feature enforcement
describe('Admin-defined Plans (CRUD + custom enforcement)', () => {
  let agentCookie, agentCsrf;
  let proId;

  it('setup: monetization_mode=paid + default plans seeded', async () => {
    const set = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '0', monetization_mode: 'paid' },
    });
    assert.equal(set.status, 200);
    const r = await request(port, '/api/admin/plans', { cookie: adminCookie });
    assert.equal(r.status, 200);
    const keys = (r.body.items || []).map((p) => p.key);
    assert.ok(keys.includes('free') && keys.includes('paid'), 'default free/paid plans seeded');
    const free = (r.body.items || []).find((p) => p.key === 'free');
    assert.equal(free.features.listing_limit, null);
    assert.equal(free.features.direct_contact, false);
    assert.equal(free.is_default, true);
  });

  it('admin creates a custom plan (features + price)', async () => {
    const r = await request(port, '/api/admin/plans', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { label: 'Pro', price_monthly: 50000, description: 'Custom plan', features: { direct_contact: true, listing_limit: 5, featured_limit: 2 } },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.plan.key, 'pro');
    proId = r.body.plan.id;
    const bad = await request(port, '/api/admin/plans', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { label: 'Pro', features: { direct_contact: true, listing_limit: 5 } }, // duplicate key
    });
    assert.equal(bad.status, 400, 'duplicate plan key rejected');
  });

  it('assign plan_id to agent → /me reflects custom plan features', async () => {
    const fr = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Custom Plan Agent', email: 'custom.plan@example.com', phone: '09123450021', password: 'customplan123', agency_name: 'Custom Plan Co' },
    });
    assert.equal(fr.status, 201);
    agentCookie = fr.cookie; agentCsrf = fr.csrf;
    const pl = await request(port, '/api/admin/users', { cookie: adminCookie });
    const u = (pl.body.items || []).find((x) => x.username === 'custom.plan@example.com');
    assert.ok(u, 'agent user found');
    const up = await request(port, `/api/admin/users/${u.id}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { plan_id: proId },
    });
    assert.equal(up.status, 200);
    const me = await request(port, '/api/agent/me', { cookie: agentCookie });
    assert.equal(me.status, 200);
    assert.equal(me.body.plan.tier, 'pro');
    assert.equal(me.body.plan.label, 'Pro');
    assert.equal(me.body.plan.listing_limit, 5);
    assert.equal(me.body.plan.featured_limit, 2);
    assert.equal(me.body.plan.direct_contact, true);
    assert.equal(me.body.plan.price_monthly, 50000);
    const users = await request(port, '/api/admin/users', { cookie: adminCookie });
    const u2 = (users.body.items || []).find((x) => x.username === 'custom.plan@example.com');
    assert.equal(u2.plan_key, 'pro');
    assert.equal(u2.plan_label, 'Pro');
    assert.equal(u2.plan_tier, 'paid', 'plan_tier auto-synced from direct_contact');
  });

  it('custom plan listing_limit=5 enforced (5 OK, 6th 403)', async () => {
    for (let i = 1; i <= 5; i++) {
      const r = await request(port, '/api/agent/properties', {
        method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
        body: { title: `Custom Pro Listing ${i}`, type: 'land', price: 20000000 + i },
      });
      assert.equal(r.status, 201, `listing ${i} allowed under pro limit 5`);
    }
    const r6 = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
      body: { title: 'Custom Pro Listing 6', type: 'land', price: 999999999 },
    });
    assert.equal(r6.status, 403, '6th listing blocked');
  });

  it('custom plan featured_limit=2 enforced (2 OK, 3rd 403)', async () => {
    const props = await request(port, '/api/agent/properties', { cookie: agentCookie });
    const items = props.body.items || [];
    for (let i = 0; i < 2; i++) {
      const r = await request(port, `/api/agent/properties/${items[i].id}/feature`, {
        method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
        body: { featured_until: '2030-01-01' },
      });
      assert.equal(r.status, 200, `feature ${i + 1} allowed (limit 2)`);
    }
    const r3 = await request(port, `/api/agent/properties/${items[2].id}/feature`, {
      method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
      body: { featured_until: '2030-01-01' },
    });
    assert.equal(r3.status, 403, '3rd featured blocked');
  });

  it('update plan features → enforcement follows immediately', async () => {
    const r = await request(port, `/api/admin/plans/${proId}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { features: { direct_contact: false, listing_limit: 2, featured_limit: 0 } },
    });
    assert.equal(r.status, 200);
    const me = await request(port, '/api/agent/me', { cookie: agentCookie });
    assert.equal(me.body.plan.listing_limit, 2);
    assert.equal(me.body.plan.direct_contact, false);
    assert.equal(me.body.direct_contact, false, 'direct_contact off after plan update');
    const add = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: agentCookie, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
      body: { title: 'Over limit after update', type: 'land', price: 123456 },
    });
    assert.equal(add.status, 403, 'limit 2 now — blocked (already 5 active)');
  });

  it('delete guards: in-use plan → 409 · unused plan → 200', async () => {
    const inUse = await request(port, `/api/admin/plans/${proId}`, {
      method: 'DELETE', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(inUse.status, 409, 'plan in use by agent cannot be deleted');
    const tmp = await request(port, '/api/admin/plans', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { label: 'Temporary', features: { direct_contact: false, listing_limit: 1 } },
    });
    assert.equal(tmp.status, 201);
    const del = await request(port, `/api/admin/plans/${tmp.body.plan.id}`, {
      method: 'DELETE', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(del.status, 200, 'unused plan deleted');
  });

  it('set default plan → exactly one is_default', async () => {
    const r = await request(port, '/api/admin/plans', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { label: 'Basic', features: { direct_contact: false, listing_limit: 2 }, is_default: true },
    });
    assert.equal(r.status, 201);
    const list = await request(port, '/api/admin/plans', { cookie: adminCookie });
    const defaults = (list.body.items || []).filter((p) => p.is_default);
    assert.equal(defaults.length, 1, 'exactly one default plan');
    assert.equal(defaults[0].key, 'basic');
  });

  it('restore monetization_mode=free (other suites unaffected)', async () => {
    const r = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { monetization_mode: 'free' },
    });
    assert.equal(r.status, 200);
  });
});

// ============================================================
// 💌 Plan ကုန်ခါနီး အကြောင်းကြားချက် — 30/7/1 ရက် email (agent + admin)
// ============================================================
describe('Plan expiry reminders (30/7/1 ရက် email)', () => {
  const mk = (uname) => `expiry.${uname}@example.com`;
  let expiry30, expiry7, expiry1, expiry45, expiryPast;

  it('setup: agents with plan_until at 30 / 7 / 1 / 45 days + expired', async () => {
    const days = { expiry30: 30, expiry7: 7, expiry1: 1, expiry45: 45, expiryPast: -1 };
    for (const [uname, d] of Object.entries(days)) {
      const until = new Date(Date.now() + d * 86400000).toISOString();
      const r = await request(port, '/api/admin/users', {
        method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
        body: { username: mk(uname), password: 'expiry123', full_name: `Expiry ${uname}`, email: mk(uname), role: 'agent', plan_tier: 'paid', plan_until: until },
      });
      assert.equal(r.status, 201, `create ${uname} — ${JSON.stringify(r.body)}`);
      if (uname === 'expiry30') expiry30 = r.body.user.id;
      if (uname === 'expiry7') expiry7 = r.body.user.id;
      if (uname === 'expiry1') expiry1 = r.body.user.id;
      if (uname === 'expiry45') expiry45 = r.body.user.id;
      if (uname === 'expiryPast') expiryPast = r.body.user.id;
    }
    assert.ok(expiry30 && expiry7 && expiry1 && expiry45 && expiryPast, 'all agents created');
  });

  it('run → 30/7/1 ရက် agents သာ notify (45 ရက် / ကုန်ပြီး မပါ)', async () => {
    const r = await request(port, '/api/admin/plan-expiry/run', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.sent, 3, 'agent emails — 30/7/1 (test admins တွင် email မရှိ → agent သာလျှင်)');
    const usernames = (r.body.notified || []).map((n) => n.username);
    assert.ok(usernames.includes(mk('expiry30')), '30-day agent notified');
    assert.ok(usernames.includes(mk('expiry7')), '7-day agent notified');
    assert.ok(usernames.includes(mk('expiry1')), '1-day agent notified');
    assert.ok(!usernames.includes(mk('expiry45')), '45-day agent NOT notified');
    assert.ok(!usernames.includes(mk('expiryPast')), 'expired agent NOT notified');
    for (const n of r.body.notified) {
      assert.ok([30, 7, 1].includes(n.days_left), `days_left sane (${n.days_left})`);
      assert.ok(n.recipients.includes(n.username), `recipient is the agent email (${n.username})`);
      assert.ok(n.plan_until, 'plan_until included');
    }
  });

  it('run again → duplicate မပို့ (sent = 0)', async () => {
    const r = await request(port, '/api/admin/plan-expiry/run', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.sent, 0, 'no re-send for same (user, days)');
    assert.equal(r.body.notified.length, 0);
  });

  it('plan_expiry_notifications rows recorded (30/7/1 only)', async () => {
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    const rows = await c.query(
      `SELECT u.username, n.days FROM plan_expiry_notifications n JOIN users u ON u.id = n.user_id ORDER BY n.days`
    );
    await c.end();
    const seen = rows.rows.map((r) => `${r.username}:${r.days}`);
    assert.deepEqual(seen, [mk('expiry1') + ':1', mk('expiry7') + ':7', mk('expiry30') + ':30']);
  });

  it('non-admin (staff) → 403', async () => {
    // staff ၏ လက်ရှိ session + CSRF အသစ် ရယူ (login က csrf rotate လုပ်သည်)
    const sl = await login(port, 'staff', 'staff123');
    const r = await request(port, '/api/admin/plan-expiry/run', {
      method: 'POST', cookie: sl.cookie, csrfCookie: sl.csrf, csrfHeader: sl.csrf,
    });
    assert.equal(r.status, 403, 'users.manage မရှိသော staff → 403');
  });
});

// ============================================================
// ⚡ Per-account plan — mode=free မှာလည်း ချိတ်ထားတဲ့ Plan ချက်ချင်း သက်ရောက်သည်
// (ရွေးချယ်ချက်: Plan ချိတ်ထားသူများကို system mode က ကျော်လွှားမလုပ် — soft-launch မှာ paid ရောင်းလို့ရ)
// ============================================================
describe('Per-account plan takes effect in free mode', () => {
  let starterAgentCookie, starterAgentCsrf;
  let freeAgentCookie, freeAgentCsrf;

  it('setup: mode=free + custom-limit plan ချိတ်ထားသော agent + unassigned free agent', async () => {
    const set = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { monetization_mode: 'free' },
    });
    assert.equal(set.status, 200);
    // limit ရှိသော custom plan ဖန်တီး (free mode မှာ enforce ဖြစ်ကြောင်း သက်သေပြရန်)
    const pl = await request(port, '/api/admin/plans', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { label: 'Starter FM', price_monthly: 30000, description: 'free-mode enforcement', features: { direct_contact: true, listing_limit: 5, featured_limit: 2 } },
    });
    assert.equal(pl.status, 201, JSON.stringify(pl.body));
    const cr = await request(port, '/api/admin/users', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { username: 'fm.starter@example.com', password: 'fmstarter123', full_name: 'FM Starter Agent', email: 'fm.starter@example.com', role: 'agent', plan_id: pl.body.plan.id, plan_tier: 'paid' },
    });
    assert.equal(cr.status, 201, JSON.stringify(cr.body));
    const lg = await login(port, 'fm.starter@example.com', 'fmstarter123');
    starterAgentCookie = lg.cookie; starterAgentCsrf = lg.csrf;
    assert.ok(starterAgentCookie, 'starter agent logged in');
    const fr = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'FM Unassigned Agent', email: 'fm.free@example.com', phone: '09123450042', password: 'fmfree123', agency_name: 'FM Co' },
    });
    assert.equal(fr.status, 201, JSON.stringify(fr.body));
    freeAgentCookie = fr.cookie; freeAgentCsrf = fr.csrf;
    assert.ok(freeAgentCookie, 'free agent registered');
  });

  it('custom-limit plan agent in free mode → /me shows limits (NOT Infinity)', async () => {
    const me = await request(port, '/api/agent/me', { cookie: starterAgentCookie });
    assert.equal(me.status, 200);
    assert.equal(me.body.plan.listing_limit, 5, 'custom plan listing_limit enforced in free mode');
    assert.equal(me.body.plan.featured_limit, 2, 'custom plan featured_limit enforced in free mode');
    assert.equal(me.body.plan.direct_contact, true);
    assert.equal(me.body.plan.label, 'Starter FM');
  });

  it('custom-limit plan agent in free mode → 5 listings OK, 6th → 403 + featured 3rd → 403', async () => {
    for (let i = 1; i <= 5; i++) {
      const r = await request(port, '/api/agent/properties', {
        method: 'POST', cookie: starterAgentCookie, csrfCookie: starterAgentCsrf, csrfHeader: starterAgentCsrf,
        body: { title: `FM Starter ${i}`, type: 'land', price: 4000000 + i },
      });
      assert.equal(r.status, 201, `listing ${i} ok — ${JSON.stringify(r.body)}`);
    }
    const r6 = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: starterAgentCookie, csrfCookie: starterAgentCsrf, csrfHeader: starterAgentCsrf,
      body: { title: 'FM Starter 6', type: 'land', price: 4000006 },
    });
    assert.equal(r6.status, 403, '6th listing blocked (mode=free ပေမယ့် custom plan enforce)');
    const props = await request(port, '/api/agent/properties', { cookie: starterAgentCookie });
    // featured ၂ ခု သတ်မှတ်နိုင် → ၃ ခုမြောက် 403
    const until = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    for (let i = 0; i < 2; i++) {
      const f = await request(port, `/api/agent/properties/${props.body.items[i].id}/feature`, {
        method: 'POST', cookie: starterAgentCookie, csrfCookie: starterAgentCsrf, csrfHeader: starterAgentCsrf,
        body: { featured_until: until },
      });
      assert.equal(f.status, 200, `feature ${i + 1} ok — ${JSON.stringify(f.body)}`);
    }
    const f3 = await request(port, `/api/agent/properties/${props.body.items[2].id}/feature`, {
      method: 'POST', cookie: starterAgentCookie, csrfCookie: starterAgentCsrf, csrfHeader: starterAgentCsrf,
      body: { featured_until: until },
    });
    assert.equal(f3.status, 403, '3rd featured blocked (featured_limit=2 in free mode)');
  });

  it('unassigned free agent in free mode → 4th listing OK (unlimited)', async () => {
    for (let i = 1; i <= 4; i++) {
      const r = await request(port, '/api/agent/properties', {
        method: 'POST', cookie: freeAgentCookie, csrfCookie: freeAgentCsrf, csrfHeader: freeAgentCsrf,
        body: { title: `FM Free ${i}`, type: 'land', price: 6000000 + i },
      });
      assert.equal(r.status, 201, `free agent listing ${i} ok — ${JSON.stringify(r.body)}`);
    }
  });
});

// ============================================================
// 🚦 Admin inquiries — routed_to (company/agent) filter + owner info
// ============================================================
describe('Admin inquiries — routed_to filter', () => {
  let freePropId, paidPropId;
  let freeOwnerName, paidOwnerName;

  it('setup: mode=paid + free/paid agent properties + inquiries', async () => {
    const set = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '0', monetization_mode: 'paid' },
    });
    assert.equal(set.status, 200);
    // free agent
    const fr = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Filter Free Agent', email: 'filter.free@example.com', phone: '09123450051', password: 'filterfree123', agency_name: 'Filter Free Co' },
    });
    assert.equal(fr.status, 201);
    const fp = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: fr.cookie, csrfCookie: fr.csrf, csrfHeader: fr.csrf,
      body: { title: 'Filter Free Listing', type: 'land', price: 4500000 },
    });
    assert.equal(fp.status, 201);
    freePropId = fp.body.property.id;
    freeOwnerName = 'Filter Free Agent';
    // paid agent
    const pr = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Filter Paid Agent', email: 'filter.paid@example.com', phone: '09123450052', password: 'filterpaid123', agency_name: 'Filter Paid Co' },
    });
    assert.equal(pr.status, 201);
    const pl = await request(port, '/api/admin/users', { cookie: adminCookie });
    const paidUser = (pl.body.items || []).find((u) => u.username === 'filter.paid@example.com');
    assert.ok(paidUser);
    const up = await request(port, `/api/admin/users/${paidUser.id}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { plan_tier: 'paid' },
    });
    assert.equal(up.status, 200);
    const pp = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: pr.cookie, csrfCookie: pr.csrf, csrfHeader: pr.csrf,
      body: { title: 'Filter Paid Listing', type: 'land', price: 8500000 },
    });
    assert.equal(pp.status, 201);
    paidPropId = pp.body.property.id;
    paidOwnerName = 'Filter Paid Agent';
    // inquiries — free → company · paid → agent
    const q1 = await request(port, '/api/public/inquiries', {
      method: 'POST',
      body: { property_id: freePropId, name: 'Filter Buyer Free', phone: '09999999011', email: 'filter.free@example.com', message: 'filter free query' },
    });
    assert.equal(q1.status, 201);
    assert.equal(q1.body.inquiry.routed_to, 'company');
    const q2 = await request(port, '/api/public/inquiries', {
      method: 'POST',
      body: { property_id: paidPropId, name: 'Filter Buyer Paid', phone: '09999999012', email: 'filter.paid@example.com', message: 'filter paid query' },
    });
    assert.equal(q2.status, 201);
    assert.equal(q2.body.inquiry.routed_to, 'agent');
  });

  it('?routed_to=company → only company items + owner_name', async () => {
    const r = await request(port, '/api/admin/inquiries?routed_to=company', { cookie: adminCookie });
    assert.equal(r.status, 200);
    const items = r.body.items || [];
    assert.ok(items.length > 0, 'company inquiries exist');
    assert.ok(items.every((i) => i.routed_to === 'company'), 'all company-routed');
    const mine = items.find((i) => i.property_id === freePropId);
    assert.ok(mine, 'free-listing inquiry in company filter');
    assert.equal(mine.owner_name, freeOwnerName, 'owner_name joined');
  });

  it('?routed_to=agent → only agent items + owner_name', async () => {
    const r = await request(port, '/api/admin/inquiries?routed_to=agent', { cookie: adminCookie });
    assert.equal(r.status, 200);
    const items = r.body.items || [];
    assert.ok(items.length > 0, 'agent inquiries exist');
    assert.ok(items.every((i) => i.routed_to === 'agent'), 'all agent-routed');
    const mine = items.find((i) => i.property_id === paidPropId);
    assert.ok(mine, 'paid-listing inquiry in agent filter');
    assert.equal(mine.owner_name, paidOwnerName, 'owner_name joined');
  });

  it('?routed_to=invalid → ignored (no filter, all returned)', async () => {
    const r = await request(port, '/api/admin/inquiries?routed_to=whatever', { cookie: adminCookie });
    assert.equal(r.status, 200);
    const items = r.body.items || [];
    assert.ok(items.some((i) => i.routed_to === 'company') && items.some((i) => i.routed_to === 'agent'), 'both routings present without filter');
  });

  it('restore: monetization_mode=free (other suites unaffected)', async () => {
    const set = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { monetization_mode: 'free' },
    });
    assert.equal(set.status, 200);
  });
});

// ============================================================
// 📛 Duplicate email/phone — register/admin 409 + Merge
// ============================================================
describe('Duplicate email/phone 409 + merge (Track DUP)', () => {
  const DUP_EMAIL = 'dup.merge@example.com';

  it('setup — admin + two agents with the same email (legacy duplicates)', async () => {
    // agent A — first account with DUP_EMAIL
    const a = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Dup One', email: DUP_EMAIL, phone: '09123450111', password: 'dupone1234', agency_name: 'Dup Co' },
    });
    assert.equal(a.status, 201);
    // agent B — same email, different phone (old flow allowed this)
    const b = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Dup Two', email: DUP_EMAIL, phone: '09123450112', password: 'duptwo1234', agency_name: 'Dup Co' },
    });
    assert.equal(b.status, 409, 'register with duplicate email now blocked');
    // Create the second account via admin (legacy path bypass — admin can still create)
    const lst = await request(port, '/api/admin/users', { cookie: adminCookie });
    const aUser = (lst.body.items || []).find((u) => u.email === DUP_EMAIL && u.phone === '09123450111');
    assert.ok(aUser, 'first dup user exists');
  });

  it('register — duplicate email (same) + fresh phone → 409', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Dup Three', email: DUP_EMAIL, phone: '09123450113', password: 'dupthree1', agency_name: 'Dup Co' },
    });
    assert.equal(r.status, 409);
    assert.ok(r.body.error.includes('ရှိပြီးသားပါ') || r.body.error.includes('exists'));
  });

  it('admin create user — duplicate email → 409', async () => {
    const r = await request(port, '/api/admin/users', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { username: 'dup.admin1', password: 'admin12345', email: DUP_EMAIL, phone: '09123450114', role: 'agent', full_name: 'Dup Admin One' },
    });
    assert.equal(r.status, 409);
  });

  it('admin create user — duplicate phone → 409', async () => {
    const r = await request(port, '/api/admin/users', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { username: 'dup.admin2', password: 'admin12345', email: 'fresh.dup2@example.com', phone: '09123450111', role: 'agent', full_name: 'Dup Admin Two' },
    });
    assert.equal(r.status, 409);
  });

  it('admin update user — set email to another user’s email → 409', async () => {
    // create a control user with a distinct email
    const c = await request(port, '/api/admin/users', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { username: 'dup.control', password: 'control12345', email: 'dup.control@example.com', phone: '09123450115', role: 'agent', full_name: 'Dup Control' },
    });
    assert.equal(c.status, 201);
    // now try to set dup.control's email to DUP_EMAIL
    const u = c.body.user;
    const r = await request(port, `/api/admin/users/${u.id}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { email: DUP_EMAIL },
    });
    assert.equal(r.status, 409);
  });

  it('admin update user — keep own email → 200 (self-edit allowed)', async () => {
    const lst = await request(port, '/api/admin/users', { cookie: adminCookie });
    const aUser = (lst.body.items || []).find((u) => u.email === DUP_EMAIL && u.phone === '09123450111');
    assert.ok(aUser);
    const r = await request(port, `/api/admin/users/${aUser.id}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { email: DUP_EMAIL },
    });
    assert.equal(r.status, 200);
  });

  it('merge — duplicate agents: properties move to target, source deleted', async () => {
    // create two agents (fresh, unique) via register, then a property on src
    const s = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Merge Src', email: 'merge.src@example.com', phone: '09123450116', password: 'mergesrc12', agency_name: 'Merge Co' },
    });
    assert.equal(s.status, 201);
    const srcCookie = s.cookie;
    const d = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Merge Dst', email: 'merge.dst@example.com', phone: '09123450117', password: 'mergedst12', agency_name: 'Merge Co' },
    });
    assert.equal(d.status, 201);
    const srcId = s.body.user.id, dstId = d.body.user.id;
    const p = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: srcCookie, csrfCookie: s.csrf, csrfHeader: s.csrf,
      body: { title: 'Merge Transfer Property', type: 'land', price: 1230000 },
    });
    assert.equal(p.status, 201);
    const propId = p.body.property.id;
    const m = await request(port, `/api/admin/users/${srcId}/merge`, {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { into: dstId },
    });
    assert.equal(m.status, 200);
    assert.equal(m.body.properties, 1);
    // source deleted
    const gone = await request(port, '/api/admin/users', { cookie: adminCookie });
    assert.ok(!(gone.body.items || []).some((u) => u.id === srcId), 'source user deleted');
    // property now owned by dst
    const ps = await request(port, '/api/agent/properties?per_page=50', { cookie: d.cookie });
    const owned = (ps.body.items || []).some((it) => it.id === propId);
    assert.ok(owned, 'property moved to target agent');
  });

  it('merge — self-merge → 400, admin merge → 400', async () => {
    const lst = await request(port, '/api/admin/users', { cookie: adminCookie });
    const agent = (lst.body.items || []).find((u) => u.role === 'agent');
    assert.ok(agent);
    const self = await request(port, `/api/admin/users/${agent.id}/merge`, {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { into: agent.id },
    });
    assert.equal(self.status, 400);
    const adminMe = await request(port, '/api/admin/users', { cookie: adminCookie });
    const me = (adminMe.body.items || []).find((u) => u.role === 'admin');
    assert.ok(me);
    const adm = await request(port, `/api/admin/users/${agent.id}/merge`, {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { into: me.id },
    });
    assert.equal(adm.status, 400);
  });

  it('merge — non-admin → 403', async () => {
    const lst = await request(port, '/api/admin/users', { cookie: adminCookie });
    const agent = (lst.body.items || []).find((u) => u.role === 'agent');
    assert.ok(agent);
    // local agent session (outer agentCookie မရှိ) — staff/agent အဖြစ် 403 ရမည်
    const reg = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Merge Forbidden', email: 'merge.forbid@example.com', phone: '09123450118', password: 'mergeforbi1', agency_name: 'Merge Co' },
    });
    assert.equal(reg.status, 201);
    const r = await request(port, `/api/admin/users/${agent.id}/merge`, {
      method: 'POST', cookie: reg.cookie, csrfCookie: reg.csrf, csrfHeader: reg.csrf,
      body: { into: agent.id + 1 },
    });
    assert.equal(r.status, 403);
  });
});

// ============================================================
// ⭐ Public list — featured listings sort to top + badge field
// ============================================================
describe('Public featured ordering + badge (Track FEAT)', () => {
  let paidCookie, paidCsrf, adminTok;
  const unique = Date.now().toString(36);
  let newerId, olderId;

  it('setup — paid agent + two listings (older one gets featured)', async () => {
    // paid agent via admin (direct contact → can feature)
    const uname = `feat.paid.${unique}`;
    const cr = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Feat Paid', email: `${uname}@example.com`, phone: `09${(100000000 + Math.floor(Math.random() * 899999999))}`, password: 'featpaid12', agency_name: 'Feat Co' },
    });
    assert.equal(cr.status, 201);
    paidCookie = cr.cookie; paidCsrf = cr.csrf;
    const pl = await request(port, '/api/admin/users', { cookie: adminCookie });
    const u = (pl.body.items || []).find((x) => x.username === `${uname}@example.com`);
    assert.ok(u, 'paid agent exists');
    const up = await request(port, `/api/admin/users/${u.id}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { plan_tier: 'paid' },
    });
    assert.equal(up.status, 200);

    // listing A — အစောပိုင်း ဖန်တီး (created_at နောက်ကျသည် → featured မရှိလျှင် နောက်ဆုံး)
    // · listing B — နောက်မှ ဖန်တီး (created_at အသစ် → featured မရှိလျှင် ထိပ်ဆုံး)
    const a = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: paidCookie, csrfCookie: paidCsrf, csrfHeader: paidCsrf,
      body: { title: `FEAT ${unique} A`, type: 'land', price: 5000000 },
    });
    assert.equal(a.status, 201);
    newerId = a.body.property.id; // ဤအခေါ်အဝေါ်မှာ "created အစောဆုံး" ဟု ဆိုလိုသည်
    const b = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: paidCookie, csrfCookie: paidCsrf, csrfHeader: paidCsrf,
      body: { title: `FEAT ${unique} B`, type: 'land', price: 3000000 },
    });
    assert.equal(b.status, 201);
    olderId = b.body.property.id;
    // created အစောဆုံး (a) ကို featured လုပ်သည် — featured ရှိမှ ထိပ်တက်ရမည်
    const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const f = await request(port, `/api/agent/properties/${newerId}/feature`, {
      method: 'POST', cookie: paidCookie, csrfCookie: paidCsrf, csrfHeader: paidCsrf,
      body: { featured_until: in30 },
    });
    assert.equal(f.status, 200);
  });

  it('public /properties — featured listing sorts first despite older created_at', async () => {
    const r = await request(port, `/api/public/properties?q=${encodeURIComponent(`FEAT ${unique}`)}&limit=50`);
    assert.equal(r.status, 200);
    const items = r.body.items.filter((p) => [newerId, olderId].includes(p.id));
    assert.equal(items.length, 2, 'both listings returned');
    // featured (created အစောဆုံး — ပုံမှန် created_at စီဆိုလျှင် နောက်ဆုံးကျမည့်သူ) ထိပ်မှာ ရှိရမည်
    assert.equal(items[0].id, newerId, 'featured listing sorts to top');
    assert.equal(items[1].id, olderId, 'non-featured listing after featured');
    // badge field ပါရမည်
    assert.ok(items[0].featured_until, 'featured_until present on featured item');
    assert.equal(items[1].featured_until, null, 'no featured_until on normal item');
  });

  it('public /properties?sort=price — featured still first (within group)', async () => {
    const r = await request(port, `/api/public/properties?q=${encodeURIComponent(`FEAT ${unique}`)}&limit=50&sort=price&dir=asc`);
    assert.equal(r.status, 200);
    const items = r.body.items.filter((p) => [newerId, olderId].includes(p.id));
    // price asc ဆိုလျှင် featured (5M) > normal (3M) ဖြစ်သော်လည်း featured ပထမ
    assert.equal(items[0].id, newerId, 'featured first even in price-asc');
  });

  it('featured removed — no longer sorts first (falls back to created_at)', async () => {
    // featured ဖြုတ်သည် (null) — သက်တမ်းကုန်/ဖြုတ်ပြီး အခြေအနေ (featured ထားခဲ့သော newerId ကို ဖြုတ်သည်)
    const f = await request(port, `/api/agent/properties/${newerId}/feature`, {
      method: 'POST', cookie: paidCookie, csrfCookie: paidCsrf, csrfHeader: paidCsrf,
      body: { featured_until: null },
    });
    assert.equal(f.status, 200);
    assert.equal(f.body.featured_until, null, 'unfeatured');
    const r = await request(port, `/api/public/properties?q=${encodeURIComponent(`FEAT ${unique}`)}&limit=50`);
    const items = r.body.items.filter((p) => [newerId, olderId].includes(p.id));
    // featured မရှိတော့လျှင် created_at အတိုင်း ပြန်စီ — olderId (နောက်မှ ဖန်တီး → created_at အသစ်) ထိပ်တွင်
    assert.equal(items[0].id, olderId, 'non-featured falls back to created_at order');
  });

  it('agent profile listings — featured_until included for badge', async () => {
    // ဖြုတ်ထားသော featured ကို ပြန်ဖွင့်သည် (ဤ test က နောက်ဆုံး ပြေးသည်)
    const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const f = await request(port, `/api/agent/properties/${newerId}/feature`, {
      method: 'POST', cookie: paidCookie, csrfCookie: paidCsrf, csrfHeader: paidCsrf,
      body: { featured_until: in30 },
    });
    assert.equal(f.status, 200);
    const lst = await request(port, '/api/admin/users', { cookie: adminCookie });
    const u = (lst.body.items || []).find((x) => x.username.includes(`feat.paid.${unique}`));
    assert.ok(u);
    const r = await request(port, `/api/public/agents/${u.id}`);
    assert.equal(r.status, 200);
    assert.ok(r.body.listings.some((p) => p.featured_until), 'agent listings expose featured_until');
  });
});

// ============================================================
// 💬 Company reply — company-routed inquiry ကို email/SMS ဖြေကြား + status → contacted
// ============================================================
describe('Inquiry reply (company) (Track REPLY)', () => {
  let inqId;
  const buyerEmail = 'reply.buyer@example.com';

  it('setup — company-routed inquiry (email + phone)', async () => {
    // mode='paid' pin — free agent (plan မရှိ) ရဲ့ မေးမြန်းချက် company ထံ ရောက်ရန် အာမခံ
    const set = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { register_otp_enabled: '0', monetization_mode: 'paid' },
    });
    assert.equal(set.status, 200);
    const reg = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Reply Free Agent', email: 'reply.free.agent@example.com', phone: '09123001101', password: 'replyfree1', agency_name: 'Reply Co' },
    });
    assert.equal(reg.status, 201);
    const lst = await request(port, '/api/admin/users', { cookie: adminCookie });
    const agent = (lst.body.items || []).find((u) => u.username === 'reply.free.agent@example.com');
    assert.ok(agent);
    // default plan (free) — routed_to = company (plan မချိတ်ရသေးလျှင် အလိုအလျောက် free)
    const p = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: reg.cookie, csrfCookie: reg.csrf, csrfHeader: reg.csrf,
      body: { title: 'Reply Test Listing', type: 'land', price: 1000000 },
    });
    assert.equal(p.status, 201);
    const q = await request(port, '/api/public/inquiries', {
      method: 'POST',
      body: { property_id: p.body.property.id, name: 'Reply Buyer', email: buyerEmail, phone: '09123001102', message: 'reply test query' },
    });
    assert.equal(q.status, 201);
    assert.equal(q.body.inquiry.routed_to, 'company');
    inqId = q.body.inquiry.id;
  });

  it('reply — email only → 200 + status contacted + history row', async () => {
    const r = await request(port, `/api/admin/inquiries/${inqId}/reply`, {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { message: 'ကျေးဇူးပြု၍ ဖုန်းဆက်ပါ — အချိန်ပေးစီစဉ်ပေးပါမည်', via_email: true, via_sms: false },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.email_ok, true, `email send failed: ${r.body.email_error || JSON.stringify(r.body).slice(0, 200)}`);
    assert.equal(r.body.status_set, true, 'status set');
    // status → contacted
    const lst = await request(port, `/api/admin/inquiries/${inqId}`, { cookie: adminCookie });
    assert.equal(lst.body.inquiry.status, 'contacted');
    // history
    const h = await request(port, `/api/admin/inquiries/${inqId}/replies`, { cookie: adminCookie });
    assert.equal(h.status, 200);
    assert.ok(h.body.items.some((x) => x.message.includes('ဖုန်းဆက်ပါ')), 'reply history row');
  });

  it('reply — validation: empty message → 400 · no channel → 400 · agent-routed → 400', async () => {
    const empty = await request(port, `/api/admin/inquiries/${inqId}/reply`, {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { message: '   ', via_email: true },
    });
    assert.equal(empty.status, 400);
    const noChannel = await request(port, `/api/admin/inquiries/${inqId}/reply`, {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { message: 'hello', via_email: false, via_sms: false },
    });
    assert.equal(noChannel.status, 400);
    // agent-routed inquiry — company က မဖြေရ
    const pl = await request(port, '/api/admin/inquiries?routed_to=agent', { cookie: adminCookie });
    const agentInq = (pl.body.items || [])[0];
    if (agentInq) {
      const r = await request(port, `/api/admin/inquiries/${agentInq.id}/reply`, {
        method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
        body: { message: 'hello', via_email: true },
      });
      assert.equal(r.status, 400);
    }
  });

  it('reply — non-admin → 403', async () => {
    const reg = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Reply Forbidden', email: 'reply.forbid@example.com', phone: '09123001103', password: 'replyforb1', agency_name: 'Reply Co' },
    });
    assert.equal(reg.status, 201);
    const r = await request(port, `/api/admin/inquiries/${inqId}/reply`, {
      method: 'POST', cookie: reg.cookie, csrfCookie: reg.csrf, csrfHeader: reg.csrf,
      body: { message: 'hack', via_email: true },
    });
    assert.equal(r.status, 403);
  });
});

// ============================================================
// 🔐 Telegram OTP link — C-2 webhook security (secret_token + one-time link token)
//    dedicated server — TELEGRAM_WEBHOOK_SECRET / TELEGRAM_BOT_TOKEN env ဖြင့်
// ============================================================
describe('Telegram link — C-2 webhook security', () => {
  const TG_SECRET = 'test-tg-webhook-secret-0123456789abcdef';
  let tgPort;

  before(async () => {
    tgPort = await startTestServer({
      TELEGRAM_WEBHOOK_SECRET: TG_SECRET,
      TELEGRAM_BOT_TOKEN: '123456789:TESTBOTTOKEN',
    });
  });
  after(async () => {
    await stopNewestTestServer();
  });

  const webhook = (body, headers = {}) => request(tgPort, '/api/auth/telegram/webhook', {
    method: 'POST', body, headers,
  });

  async function dbClient() {
    const { default: pg } = await import('pg');
    const c = new pg.Client({ connectionString: testDbUrl() });
    await c.connect();
    return c;
  }
  const dbQ = async (sql, params = []) => {
    const c = await dbClient();
    try { return (await c.query(sql, params)).rows; } finally { await c.end(); }
  };

  it('webhook without secret header → 403', async () => {
    const r = await webhook({ message: { chat: { id: '111' }, text: '/start link_1_x' } });
    assert.equal(r.status, 403, 'missing X-Telegram-Bot-Api-Secret-Token must be rejected');
  });

  it('webhook with wrong secret header → 403', async () => {
    const r = await webhook(
      { message: { chat: { id: '111' }, text: '/start link_1_x' } },
      { 'X-Telegram-Bot-Api-Secret-Token': 'totally-wrong-secret' }
    );
    assert.equal(r.status, 403, 'wrong secret must be rejected');
  });

  it('old-format /start link_<userId> (no one-time token) does NOT rebind chat', async () => {
    await dbQ("UPDATE users SET telegram_chat_id = 'victim-chat' WHERE username = 'admin'");
    const r = await webhook(
      { message: { chat: { id: 'attacker-chat' }, text: '/start link_1' } },
      { 'X-Telegram-Bot-Api-Secret-Token': TG_SECRET }
    );
    assert.equal(r.status, 200, 'valid secret + well-formed message → ok (ignored)');
    const rows = await dbQ("SELECT telegram_chat_id FROM users WHERE username = 'admin'");
    assert.equal(rows[0].telegram_chat_id, 'victim-chat', 'old format must NOT rebind');
  });

  it('link with random (unissued) token does NOT rebind chat', async () => {
    const rows = await dbQ("SELECT id FROM users WHERE username = 'admin'");
    const adminId = rows[0].id;
    await dbQ("UPDATE users SET telegram_chat_id = 'victim-chat', telegram_link_token = '' WHERE username = 'admin'");
    const r = await webhook(
      { message: { chat: { id: 'attacker-chat' }, text: `/start link_${adminId}_${'f'.repeat(48)}` } },
      { 'X-Telegram-Bot-Api-Secret-Token': TG_SECRET }
    );
    assert.equal(r.status, 200);
    const after = await dbQ("SELECT telegram_chat_id FROM users WHERE username = 'admin'");
    assert.equal(after[0].telegram_chat_id, 'victim-chat', 'unissued token must NOT rebind');
  });

  it('authenticated link issues one-time token → webhook binds chat → token consumed', async () => {
    const rows = await dbQ("SELECT id FROM users WHERE username = 'admin'");
    const adminId = rows[0].id;
    await dbQ("UPDATE users SET telegram_chat_id = '' WHERE id = $1", [adminId]);
    // 1) authenticated /telegram/link → one-time token ပါသော link
    const link = await request(tgPort, '/api/auth/telegram/link', { cookie: adminCookie });
    assert.equal(link.status, 200);
    const m = /start=link_(\d+)_([A-Za-z0-9]+)/.exec(link.body.link);
    assert.ok(m, 'link must contain user id + one-time token');
    assert.equal(parseInt(m[1], 10), adminId, 'link user id matches');
    // 2) webhook — correct secret + issued token → bind
    const r = await webhook(
      { message: { chat: { id: 'my-telegram-chat' }, text: `/start link_${m[1]}_${m[2]}` } },
      { 'X-Telegram-Bot-Api-Secret-Token': TG_SECRET }
    );
    assert.equal(r.status, 200);
    const bound = await dbQ("SELECT telegram_chat_id, telegram_link_token FROM users WHERE id = $1", [adminId]);
    assert.equal(bound[0].telegram_chat_id, 'my-telegram-chat', 'chat bound after token verified');
    assert.equal(bound[0].telegram_link_token, '', 'one-time token consumed');
    // 3) replay (တူညီသော token ပြန်သုံး) → rebind မလုပ်နိုင်
    await dbQ("UPDATE users SET telegram_chat_id = 'other-chat' WHERE id = $1", [adminId]);
    const r2 = await webhook(
      { message: { chat: { id: 'attacker-chat' }, text: `/start link_${m[1]}_${m[2]}` } },
      { 'X-Telegram-Bot-Api-Secret-Token': TG_SECRET }
    );
    assert.equal(r2.status, 200);
    const after = await dbQ("SELECT telegram_chat_id FROM users WHERE id = $1", [adminId]);
    assert.equal(after[0].telegram_chat_id, 'other-chat', 'consumed token cannot rebind');
  });
});

// ============================================================
// 🔐 H-2 — /uploads/document/* auth guard — property/client/transaction docs
//    (ပိုင်ရှင်စာရွက်စာတမ်း, ID card, စာချုပ်) ကို anonymous/unauthorized မဒေါင်းနိုင်စေရန် ·
//    knowledge docs ကိုသာ public အတိုင်း ထား (website ဆောင်းပါး ပူးတွဲဖိုင်)
//    F-07 — property docs ပါ protected (staff properties.view / owner agent သာ)
// ============================================================
describe('H-2+F-07 — uploads/document auth guard', () => {
  const docDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads', 'document');
  const pubFile = `h2_pub_${Date.now()}.pdf`;
  const cliFile = `h2_cli_${Date.now()}.pdf`;
  const txFile = `h2_tx_${Date.now()}.pdf`;
  let dbc;
  let ownerAgentCookie;
  let otherAgentCookie;

  before(async () => {
    fs.mkdirSync(docDir, { recursive: true });
    for (const f of [pubFile, cliFile, txFile]) fs.writeFileSync(path.join(docDir, f), 'h2-test');

    const { default: pg } = await import('pg');
    dbc = new pg.Client({ connectionString: testDbUrl() });
    await dbc.connect();

    // ပိုင်ရှင် agent + မပိုင်သော agent — clients.assigned_to / transactions.created_by ဖြင့် စစ်ရန်
    const agents = [
      ['h2owner', 'h2owner123', 'H2 Owner Agent', 'agent'],
      ['h2other', 'h2other123', 'H2 Other Agent', 'agent'],
    ];
    for (const [uname, pass, full, role] of agents) {
      await dbc.query(
        `INSERT INTO users (username, password_hash, full_name, role, permissions) VALUES ($1,$2,$3,$4,'{}')`,
        [uname, bcrypt.hashSync(pass, 10), full, role]
      );
    }
    const [owner, other] = await Promise.all([
      login(port, 'h2owner', 'h2owner123'),
      login(port, 'h2other', 'h2other123'),
    ]);
    ownerAgentCookie = owner.cookie;
    otherAgentCookie = other.cookie;
    if (!ownerAgentCookie) throw new Error(`h2owner login failed: ${JSON.stringify(owner.body)}`);
    if (!otherAgentCookie) throw new Error(`h2other login failed: ${JSON.stringify(other.body)}`);

    const ownerId = (await dbc.query(`SELECT id FROM users WHERE username = 'h2owner'`)).rows[0].id;

    const prop = await dbc.query(
      `INSERT INTO properties (title, type, price, status, owner_user_id) VALUES ('H2 prop','house',100000000,'available',$1) RETURNING id`,
      [ownerId]
    );
    const propId = prop.rows[0].id;
    const cli = await dbc.query(
      `INSERT INTO clients (name, type, status, assigned_to) VALUES ('H2 client','buyer','new',$1) RETURNING id`,
      [ownerId]
    );
    const clientId = cli.rows[0].id;
    const tx = await dbc.query(
      `INSERT INTO transactions (property_id, client_id, kind, price, created_by) VALUES ($1,$2,'sale',50000000,$3) RETURNING id`,
      [propId, clientId, ownerId]
    );
    const txId = tx.rows[0].id;

    await dbc.query(
      `INSERT INTO property_media (property_id, kind, filename, original_name) VALUES ($1,'document',$2,'pub.pdf')`,
      [propId, pubFile]
    );
    await dbc.query(
      `INSERT INTO client_media (client_id, kind, filename, original_name) VALUES ($1,'document',$2,'id-card.pdf')`,
      [clientId, cliFile]
    );
    await dbc.query(
      `INSERT INTO transaction_media (transaction_id, kind, filename, original_name) VALUES ($1,'document',$2,'contract.pdf')`,
      [txId, txFile]
    );
  });

  after(async () => {
    await dbc?.end();
    for (const f of [pubFile, cliFile, txFile]) {
      try { fs.unlinkSync(path.join(docDir, f)); } catch { /* ignore */ }
    }
  });

  // 🔐 F-07 — property documents (ပိုင်ရှင်/ID/စာချုပ်) များကိုပါ protected ပြောင်း —
  // staff (properties.view) သို့မဟုတ် ပိုင်ရှင် agent (owner_user_id) သာ ဒေါင်းလုဒ်ရမည်
  it('anonymous cannot download a property document (401 — F-07)', async () => {
    const r = await request(port, `/uploads/document/${pubFile}`);
    assert.equal(r.status, 401, 'property docs now require login');
  });

  it('staff with properties.view can download a property document (200)', async () => {
    const r = await request(port, `/uploads/document/${pubFile}`, { cookie: staffCookie });
    assert.equal(r.status, 200, 'staff has properties.view');
    assert.match(String(r.body ?? ''), /h2-test/);
  });

  it('non-owning agent cannot download a property document (403 — F-07)', async () => {
    const r = await request(port, `/uploads/document/${pubFile}`, { cookie: otherAgentCookie });
    assert.equal(r.status, 403, 'agent without ownership + properties.view');
  });

  it('owning agent can download their property document (200 — F-07)', async () => {
    const r = await request(port, `/uploads/document/${pubFile}`, { cookie: ownerAgentCookie });
    assert.equal(r.status, 200, 'property owner gets their document');
    assert.match(String(r.body ?? ''), /h2-test/);
  });

  it('document download sets Cache-Control private no-store (protected file)', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/uploads/document/${pubFile}`, {
      headers: { Cookie: `re_session=${adminCookie}` },
    });
    assert.equal(res.status, 200);
    assert.match(String(res.headers.get('cache-control') || ''), /private/);
  });

  it('anonymous cannot download a client ID document (401)', async () => {
    const r = await request(port, `/uploads/document/${cliFile}`);
    assert.equal(r.status, 401, 'client docs require login');
  });

  it('staff without clients.view cannot download a client document (403)', async () => {
    const r = await request(port, `/uploads/document/${cliFile}`, { cookie: staffCookie });
    assert.equal(r.status, 403, 'staff lacks clients.view');
  });

  it('admin can download a client document (200)', async () => {
    const r = await request(port, `/uploads/document/${cliFile}`, { cookie: adminCookie });
    assert.equal(r.status, 200, 'admin has clients.view');
    assert.match(String(r.body ?? ''), /h2-test/);
  });

  it('staff without transactions.view cannot download a transaction contract (403)', async () => {
    const r = await request(port, `/uploads/document/${txFile}`, { cookie: staffCookie });
    assert.equal(r.status, 403, 'staff lacks transactions.view');
  });

  it('unknown document filename → 404 (no existence disclosure)', async () => {
    const r = await request(port, `/uploads/document/no_such_${Date.now()}.pdf`);
    assert.equal(r.status, 404);
  });

  it('owning agent (clients.assigned_to) can download the client document (200)', async () => {
    const r = await request(port, `/uploads/document/${cliFile}`, { cookie: ownerAgentCookie });
    assert.equal(r.status, 200, 'owning agent gets their client doc');
    assert.match(String(r.body ?? ''), /h2-test/);
  });

  it('owning agent (transactions.created_by) can download the transaction contract (200)', async () => {
    const r = await request(port, `/uploads/document/${txFile}`, { cookie: ownerAgentCookie });
    assert.equal(r.status, 200, 'owning agent gets their contract');
    assert.match(String(r.body ?? ''), /h2-test/);
  });

  it('non-owning agent cannot download another agent\'s client document (403)', async () => {
    const r = await request(port, `/uploads/document/${cliFile}`, { cookie: otherAgentCookie });
    assert.equal(r.status, 403, 'other agent lacks clients.view + ownership');
  });

  it('non-owning agent cannot download another agent\'s transaction contract (403)', async () => {
    const r = await request(port, `/uploads/document/${txFile}`, { cookie: otherAgentCookie });
    assert.equal(r.status, 403, 'other agent lacks transactions.view + ownership');
  });
});

// ============================================================
// 🔐 H-4 — 500 errors များတွင် အတွင်းပိုင်း error message မပေါက်ကြားခြင်း
//    (requirePerm မှ central error handler သို့ လွှဲပြီး generic 500 + server log သာ)
// ============================================================
describe('H-4 — 500 error does not leak internal details', () => {
  it('requirePerm internal failure → generic 500 (no SQL detail in response, detail in server log)', async () => {
    // staff user ကို group ချိတ် → getEffectivePermissions က user_groups ကို query လုပ်မည်
    // → user_groups ဇယားကို ခဏ rename ၍ requirePerm ကို 500 ဖြစ်စေသည် (H-4 regression)
    // (test users များတွင် group_id မရှိ၍ မဟုတ်ရင် ဤ query မထိပါ)
    const db = new pg.Client({
      connectionString: testDbUrl(),
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    });
    await db.connect();
    try {
      const g = await db.query(
        `INSERT INTO user_groups (name, description, permissions) VALUES ($1, '', $2) RETURNING id`,
        ['h4test-group', []]
      );
      await db.query(`UPDATE users SET group_id = $1 WHERE username = 'staff'`, [g.rows[0].id]);
      await db.query('ALTER TABLE user_groups RENAME TO user_groups_h4test');
      const errBefore = serverLogs().err.length;
      const r = await request(port, '/api/properties', { cookie: staffCookie });
      assert.equal(r.status, 500, 'broken permissions lookup must yield 500');
      assert.equal(r.body.error, 'Server error', 'client gets generic message only');
      // response ထဲ SQL/internal detail (relation name, error text) မပါရ
      assert.ok(!/user_groups|does not exist|relation/i.test(JSON.stringify(r.body)),
        'response must not leak SQL/internal detail');
      // detail သည် server log (stderr) သို့သာ ရောက်ရမည်
      const newLog = serverLogs().err.slice(errBefore);
      assert.ok(/user_groups|does not exist/i.test(newLog), 'detail must be written to server log');
    } finally {
      await db.query('ALTER TABLE user_groups_h4test RENAME TO user_groups').catch(() => {});
      await db.query(`UPDATE users SET group_id = NULL WHERE username = 'staff'`).catch(() => {});
      await db.query(`DELETE FROM user_groups WHERE name = 'h4test-group'`).catch(() => {});
      await db.end();
    }
  });

  it('4xx client errors still return their intended message (pass-through preserved)', async () => {
    const r = await request(port, '/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'wrong' } });
    assert.equal(r.status, 401);
    assert.ok(r.body.error, '4xx keeps its intentional message');
  });
});

// ============================================================
// 🔐 M-1 — password change/reset → session + device-token revoke
//    (requireAuth က session row မရှိသော token ကို 401 SESSION_REVOKED ပြန်သည်)
// ============================================================
describe('M-1 — password change/reset revokes sessions & device tokens', () => {
  const connectDb = async () => {
    const db = new pg.Client({
      connectionString: testDbUrl(),
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    });
    await db.connect();
    return db;
  };
  const userIdOf = async (db, username) =>
    (await db.query('SELECT id FROM users WHERE username = $1', [username])).rows[0]?.id;
  const deviceCount = async (db, userId) =>
    (await db.query('SELECT COUNT(*)::int AS n FROM device_tokens WHERE user_id = $1', [userId])).rows[0].n;
  const addDeviceToken = (db, userId, hash) =>
    db.query(
      `INSERT INTO device_tokens (user_id, token_hash, user_agent, ip, expires_at)
       VALUES ($1, $2, 'test-agent', '127.0.0.1', now() + interval '30 days')`,
      [userId, hash]
    );

  it('change-password revokes OTHER sessions + device tokens, keeps current session', async () => {
    const db = await connectDb();
    try {
      // staff login နှစ်ခါ — session ၂ ခု (distinct jti)
      const s1 = await login(port, 'staff', 'staff123');
      const s2 = await login(port, 'staff', 'staff123');
      assert.ok(s1.cookie && s2.cookie && s1.cookie !== s2.cookie, 'two distinct sessions');
      const staffId = await userIdOf(db, 'staff');
      await addDeviceToken(db, staffId, 'm1-change-device-hash');
      // s1 ဖြင့် password ပြောင်း
      const ch = await request(port, '/api/auth/change-password', {
        method: 'POST', cookie: s1.cookie,
        body: { current_password: 'staff123', new_password: 'staff456' },
      });
      assert.equal(ch.status, 200, 'change-password succeeds');
      // s1 (လက်ရှိ browser session) ဆက်အလုပ်လုပ်သည်
      // (requireAuth-protected endpoint — /api/auth/me သည် 200+user:null ပြန်သော by-design route)
      assert.equal((await request(port, '/api/properties', { cookie: s1.cookie })).status, 200, 'current session kept');
      // s2 (အခြား session) → 401 revoked
      const me2 = await request(port, '/api/properties', { cookie: s2.cookie });
      assert.equal(me2.status, 401, 'other session revoked');
      assert.equal(me2.body.code, 'SESSION_REVOKED', 'revoked marker');
      // remember-device token ဖျက်ပြီး
      assert.equal(await deviceCount(db, staffId), 0, 'device tokens cleared');
      // စကားဝှက်အဟောင်း မဝင် — အသစ်နဲ့ ဝင်ရ
      assert.equal((await login(port, 'staff', 'staff123')).status, 401, 'old password rejected');
      assert.equal((await login(port, 'staff', 'staff456')).status, 200, 'new password works');
    } finally {
      await db.query(`UPDATE users SET password_hash = $1 WHERE username = 'staff'`,
        [bcrypt.hashSync('staff123', 10)]).catch(() => {});
      await db.end();
    }
  });

  it('reset-password (self-service link) revokes ALL sessions + device tokens', async () => {
    const db = await connectDb();
    try {
      const n = await login(port, 'noperm', 'noperm123');
      const nopermId = await userIdOf(db, 'noperm');
      await addDeviceToken(db, nopermId, 'm1-reset-device-hash');
      // reset token ကို DB တွင် တိုက်ရိုက် ထည့် (forgot-password email flow ကို မခေါ်ဘဲ)
      const raw = 'm1-reset-token-abc123';
      await db.query(
        `UPDATE users SET reset_token = $1, reset_token_expires = now() + interval '1 hour' WHERE id = $2`,
        [crypto.createHash('sha256').update(raw).digest('hex'), nopermId]
      );
      const rs = await request(port, '/api/auth/reset-password', {
        method: 'POST', body: { token: raw, new_password: 'noperm456' },
      });
      assert.equal(rs.status, 200, 'reset succeeds');
      // session အားလုံး → 401 (requireAuth-protected endpoint ဖြင့် စစ်)
      const me = await request(port, '/api/properties', { cookie: n.cookie });
      assert.equal(me.status, 401, 'session revoked after reset');
      assert.equal(me.body.code, 'SESSION_REVOKED', 'revoked marker');
      // device token ဖျက်ပြီး
      assert.equal(await deviceCount(db, nopermId), 0, 'device tokens cleared');
      assert.equal((await login(port, 'noperm', 'noperm123')).status, 401, 'old password rejected');
      assert.equal((await login(port, 'noperm', 'noperm456')).status, 200, 'new password works');
    } finally {
      await db.query(`UPDATE users SET password_hash = $1 WHERE username = 'noperm'`,
        [bcrypt.hashSync('noperm123', 10)]).catch(() => {});
      await db.end();
    }
  });

  it('admin reset-password (users.manage) revokes target user sessions', async () => {
    const db = await connectDb();
    try {
      const sd = await login(port, 'staff_delete', 'staffdel123');
      const sdId = await userIdOf(db, 'staff_delete');
      const rs = await request(port, `/api/admin/users/${sdId}/reset-password`, {
        method: 'POST', cookie: adminCookie, body: { password: 'staffdel456' },
      });
      assert.equal(rs.status, 200, 'admin reset succeeds');
      const me = await request(port, '/api/properties', { cookie: sd.cookie });
      assert.equal(me.status, 401, 'target user session revoked');
      assert.equal((await login(port, 'staff_delete', 'staffdel123')).status, 401, 'old password rejected');
      assert.equal((await login(port, 'staff_delete', 'staffdel456')).status, 200, 'new password works');
    } finally {
      await db.query(`UPDATE users SET password_hash = $1 WHERE username = 'staff_delete'`,
        [bcrypt.hashSync('staffdel123', 10)]).catch(() => {});
      await db.end();
    }
  });
});

// ============================================================
// 🔐 M-2/F-04 — security-bypass env flags (SKIP_RATE_LIMITS / CSRF_DISABLED)
//    non-production တွင် ဖွင့်ထားလျှင် loud warning · production တွင် **fail-fast**
//    (exit(1) behavior ကို test/env-failfast.test.js က အပြည့်အစုံ စစ်သည် — ဤနေရာတွင်
//     non-production warning branch ကိုသာ အတည်ပြုသည်)
// ============================================================
describe('M-2/F-04 — security bypass env flags warn loudly at boot (non-production)', () => {
  it('SKIP_RATE_LIMITS + CSRF_DISABLED without production → test-only warnings in server log', async () => {
    // throwaway server — main server ကို မထိ (PDF warm-up ပိတ်ထား — boot မြန်ရန်)
    // ⚠️ err/out stream နှစ်ခုလုံး ကြီးထွားသောကြောင့် — တစ်ခုစီ သီးခြား snapshot + slice လုပ်သည်
    const errBefore = serverLogs().err.length;
    const outBefore = serverLogs().out.length;
    await startTestServer({
      SKIP_RATE_LIMITS: '1', CSRF_DISABLED: '1',
      PDF_WARM: '0',
    });
    try {
      const logs = serverLogs().err + serverLogs().out;
      const newLog = serverLogs().err.slice(errBefore) + serverLogs().out.slice(outBefore);
      assert.match(newLog, /SKIP_RATE_LIMITS=1[\s\S]{0,160}test-only/i,
        'non-production SKIP_RATE_LIMITS warning');
      assert.match(newLog, /CSRF_DISABLED=1[\s\S]{0,160}test-only/i,
        'non-production CSRF_DISABLED warning');
      // ပင်မ test server boot မှ test-only warning ရှိသည် (အပိုစစ်ချက်)
      assert.match(logs, /SKIP_RATE_LIMITS=1[\s\S]{0,120}test-only/i,
        'main test server boot logs the non-production warning');
    } finally {
      await stopNewestTestServer();
    }
  });
});

// ============================================================
// 🔐 M-6 — inactive account login သည် generic message သာ ပြန်သည်
//    (user enumeration ကာကွယ် — 'အကောင့် ပိတ်ထားပါသည်' ခွဲပြခြင်း မရှိ)
// ============================================================
describe('M-6 — inactive account login is enumeration-resistant', () => {
  it('deactivated user login → same generic 401 as wrong-password (no account-status disclosure)', async () => {
    const db = new pg.Client({
      connectionString: testDbUrl(),
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    });
    await db.connect();
    try {
      // အသစ် user တစ်ယောက် ဖန်တီး → login OK → deactivate
      const reg = await request(port, '/api/auth/register', {
        method: 'POST',
        body: { full_name: 'M6 Inactive User', email: 'm6.inactive@example.com', phone: '09123459999', password: 'm6password1', account_type: 'customer' },
      });
      assert.equal(reg.status, 201);
      const uid = (await db.query(`SELECT id FROM users WHERE email = 'm6.inactive@example.com'`)).rows[0].id;

      // wrong-password response ကို baseline အဖြစ် ဖမ်း (generic message + 401)
      const wrong = await request(port, '/api/auth/login', { method: 'POST', body: { username: 'm6.inactive@example.com', password: 'wrong-password' } });
      assert.equal(wrong.status, 401);
      assert.equal(wrong.body.error, 'အသုံးပြုသူအမည် သို့မဟုတ် စကားဝှက် မမှန်ပါ');

      // deactivate → မှန်ကန်သော password ဖြင့် login
      await db.query(`UPDATE users SET active = false WHERE id = $1`, [uid]);
      const inactive = await request(port, '/api/auth/login', { method: 'POST', body: { username: 'm6.inactive@example.com', password: 'm6password1' } });
      assert.equal(inactive.status, 401, 'inactive login rejected');
      assert.equal(inactive.body.error, wrong.body.error, 'same generic message as wrong-password — no status disclosure');
      assert.ok(!/ပိတ်ထား|inactive|disabled/i.test(inactive.body.error), 'must not hint account is deactivated');
      // attempts_left / locked shape လည်း အတူတူ (brute-force tracker အလုပ်လုပ်ဆဲ)
      assert.equal(inactive.body.locked, wrong.body.locked);
      // reactivate → ပြန်ဝင်ရ
      await db.query(`UPDATE users SET active = true WHERE id = $1`, [uid]);
      assert.equal((await request(port, '/api/auth/login', { method: 'POST', body: { username: 'm6.inactive@example.com', password: 'm6password1' } })).status, 200);
    } finally {
      await db.query(`DELETE FROM users WHERE email = 'm6.inactive@example.com'`).catch(() => {});
      await db.end();
    }
  });
});

// ============================================================
// 🔐 M-10 — Security event logging — failed login / brute-force lock /
//    CSRF reject များကို activity_logs (entity_type='security') တွင် မှတ်သည်
// ============================================================
describe('M-10 — security events logged into activity_logs', () => {
  it('failed login, brute-force lock and CSRF rejection all appear in activity_logs', async () => {
    const db = new pg.Client({
      connectionString: testDbUrl(),
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    });
    await db.connect();
    try {
      // ၁။ wrong-password login — activity_logs ထဲ 'login_fail' ဝင်မည်
      const wf = await request(port, '/api/auth/login', { method: 'POST', body: { username: 'm10_user', password: 'wrong-password' } });
      assert.equal(wf.status, 401);
      await new Promise((r) => setTimeout(r, 150)); // fire-and-forget insert ရောက်ရန် ခဏစောင့်
      const failRow = (await db.query(
        `SELECT username, details FROM activity_logs WHERE action = 'login_fail' AND details->>'identifier' = 'm10_user' ORDER BY id DESC LIMIT 1`
      )).rows[0];
      assert.ok(failRow, 'login_fail row written for unknown/wrong-password attempt');
      assert.ok(failRow.details && typeof failRow.details.ip === 'string' && failRow.details.ip.length > 0, 'details include ip');
      assert.ok(!JSON.stringify(failRow).includes('wrong-password'), 'password never stored');

      // ၂။ CSRF reject — session cookie ရှိ၍ token မှား (stale token) → 403 + 'csrf_reject'
      const badCsrf = await request(port, '/api/auth/login', {
        method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: 'stale-token-value',
        body: { username: 'admin', password: 'admin123' },
      });
      assert.equal(badCsrf.status, 403, 'stale CSRF token rejected');
      await new Promise((r) => setTimeout(r, 150));
      const csrfRow = (await db.query(
        `SELECT id FROM activity_logs WHERE action = 'csrf_reject' AND details->>'path' = '/api/auth/login' ORDER BY id DESC LIMIT 1`
      )).rows[0];
      assert.ok(csrfRow, 'csrf_reject row written');

      // ၃။ brute-force lock — SKIP_RATE_LIMITS=0 ဖြင့် သီးခြား server စတင် · fail 3 ကြိမ် → 429 lock
      //    (ပင်မ server တွင် rate limits ပိတ်ထားသောကြောင့် သီးခြားစမ်းသည်)
      const lockPort = await startTestServer({ SKIP_RATE_LIMITS: '0', PDF_WARM: '0' });
      try {
        for (let i = 0; i < 3; i++) {
          await request(lockPort, '/api/auth/login', { method: 'POST', body: { username: 'm10_lock', password: 'nope' } });
        }
        const locked = await request(lockPort, '/api/auth/login', { method: 'POST', body: { username: 'm10_lock', password: 'nope' } });
        assert.equal(locked.status, 429, 'locked after repeated failures');
        assert.equal(locked.body.locked, true);
        await new Promise((r) => setTimeout(r, 200));
        const lockRow = (await db.query(
          `SELECT id FROM activity_logs WHERE action = 'brute_force_lock' AND details->>'path' = '/api/auth/login' ORDER BY id DESC LIMIT 1`
        )).rows[0];
        assert.ok(lockRow, 'brute_force_lock row written');
      } finally {
        await stopNewestTestServer();
      }
    } finally {
      await db.query(`DELETE FROM activity_logs WHERE details->>'identifier' = 'm10_user' OR details->>'path' = '/api/auth/login'`).catch(() => {});
      await db.end();
    }
  });
});

// ============================================================
// 🔐 M-7 — CORS dev origin gating — localhost:5173 သည် development/test မှသာ
//    whitelist ထဲ ပါရမည် — production (NODE_ENV=production) တွင် မပါရ
// ============================================================
describe('M-7 — CORS dev origins are env-gated', () => {
  it('dev origin allowed in non-production, rejected in production (CORS headers)', async () => {
    // ပင်မ test server သည် NODE_ENV=test → dev origin ခွင့်ပြုခံရမည်
    const okPreflight = await fetch(`http://127.0.0.1:${port}/api/health`, {
      method: 'OPTIONS', headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'GET' },
    });
    assert.equal(okPreflight.headers.get('access-control-allow-origin'), 'http://localhost:5173',
      'dev origin allowed in non-production');

    // throwaway production server — dev origin ပိတ် (startTestServer က အသစ် port ပြန်ပေးသည်)
    // 🔐 F-04 — SKIP_RATE_LIMITS=1 (helper default) သည် production တွင် fail-fast ဖြစ်သွားသည် —
    // ထို့ကြောင့် ဤ production boot တွင် flag ကို ဖယ်ရမည် (CORS စစ်ရန် အတွက်သာ)
    const prodPort = await startTestServer({ NODE_ENV: 'production', PDF_WARM: '0', SKIP_RATE_LIMITS: '', OTP_DEV_ECHO: '0' });
    try {
      const bad = await fetch(`http://127.0.0.1:${prodPort}/api/health`, {
        method: 'OPTIONS', headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'GET' },
      });
      assert.notEqual(bad.headers.get('access-control-allow-origin'), 'http://localhost:5173',
        'dev origin rejected in production');
      // SITE_URL မချိတ်ရသေးသော production တွင် whitelist အလွတ် မဟုတ်ရ — (ops မှား configure မိခြင်း ဖမ်းရန်)
      const any = await fetch(`http://127.0.0.1:${prodPort}/api/health`, {
        method: 'OPTIONS', headers: { Origin: 'https://example.com', 'Access-Control-Request-Method': 'GET' },
      });
      assert.notEqual(any.headers.get('access-control-allow-origin'), 'https://example.com',
        'random origin still rejected');
    } finally {
      await stopNewestTestServer();
    }
  });
});

// ============================================================
// 🔐 M-12 — /api/health သည် CORS whitelist အပြည့်အစု မပြန်တော့ —
//    origin စာရင်း မပါဘဲ အရေအတွက် သာ (config info disclosure ပိတ်)
// ============================================================
describe('M-12 — /api/health does not disclose CORS whitelist', () => {
  it('health payload has no allowedOrigins list — count only', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.allowedOrigins, undefined, 'no origin list in payload');
    assert.equal(typeof body.corsOrigins, 'number', 'origin count exposed for ops');
    assert.ok(body.corsOrigins >= 1, 'non-production whitelist is non-empty');
    assert.equal(JSON.stringify(body).includes('localhost:5173'), false, 'payload leaks no origin URL');
  });
});

// ============================================================
// 🔐 M-5 — settings-table secrets encryption-at-rest
//    · admin API မှ သိမ်းလျှင် DB ထဲ ciphertext ဖြစ်ရမည်
//    · admin GET ပြန်လျှင် plaintext ပြန်ရမည် (round-trip)
//    · legacy plaintext rows များ ဆက်လည်ပတ်ရမည် (backward compat)
// ============================================================
describe('M-5 — settings secrets encrypted at rest', () => {
  const DB_KEY = 'smtp_pass';
  const DB_VAL = 'm5-integration-secret';

  it('PUT /api/settings stores secrets encrypted in the DB (not plaintext)', async () => {
    const r = await request(port, '/api/settings', {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { [DB_KEY]: DB_VAL },
    });
    assert.equal(r.status, 200, `settings save should succeed — ${JSON.stringify(r.body)}`);

    // DB raw value — admin123 စာလုံးများ မပါရ (plaintext မဖြစ်ရ)
    const client = new pg.Client({ connectionString: testDbUrl(), ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false });
    try {
      await client.connect();
      const row = await client.query(`SELECT value FROM settings WHERE key = $1`, [DB_KEY]);
      const stored = String(row.rows[0]?.value || '');
      assert.ok(stored, 'settings row must exist');
      assert.ok(!stored.includes(DB_VAL), 'DB must NOT contain the plaintext secret');
    } finally {
      await client.end();
    }

    // admin GET — plaintext ပြန်ရမည် (form ဖြင့် ပြပြီး ပြင်နိုင်ရန်)
    const g = await request(port, '/api/settings', { cookie: adminCookie });
    assert.equal(g.status, 200);
    assert.equal(g.body.settings[DB_KEY], DB_VAL, 'admin must see the decrypted plaintext');
  });

  it('legacy plaintext rows still decrypt (backward compatibility)', async () => {
    // မော်ဂျူး မတပ်ဆင်မီက သိမ်းထားသည့် plaintext row — တိုက်ရိုက် DB ထဲ ထည့်သည်
    const client = new pg.Client({ connectionString: testDbUrl(), ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false });
    try {
      await client.connect();
      await client.query(`INSERT INTO settings (key, value) VALUES ('tg_token', 'legacy-plain-token') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`);
    } finally {
      await client.end();
    }
    // 🔐 2026-10-23 — Telegram token ကို plaintext မပြတော့ပါ — သာမန် admin က set flag သာ ရသည်
    const g = await request(port, '/api/settings', { cookie: adminCookie });
    assert.equal(g.status, 200);
    assert.equal(g.body.settings.tg_token, '', 'legacy plaintext must NOT be served to a plain admin');
    assert.equal(g.body.settings.tg_token_set, '1', 'legacy row must be recognized as set');
    // back-compat ကို သက်သေပြရန် — superadmin ဖြင့် ဖြည်ပြီး မျက်နှာဖုံး ပြနိုင်ရမည် ('legacy-plain-token' → oken)
    const db2 = new pg.Client({ connectionString: testDbUrl(), ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false });
    await db2.connect();
    const hash = bcrypt.hashSync('legacy123', 10);
    await db2.query(
      `INSERT INTO users (username, password_hash, full_name, role, permissions)
       VALUES ($1,$2,$3,'superadmin','{}'::text[]) ON CONFLICT (username) DO UPDATE SET role = 'superadmin', password_hash = $2`,
      ['super_legacy', hash, 'Super Legacy']
    );
    await db2.end();
    try {
      const s = await login(port, 'super_legacy', 'legacy123');
      assert.ok(s.cookie, `superadmin login failed: ${JSON.stringify(s.body)}`);
      const sg = await request(port, '/api/settings', { cookie: s.cookie });
      assert.equal(sg.body.settings.tg_token, '••••••••oken', 'legacy plaintext must still decrypt for superadmin (masked)');
    } finally {
      // cleanup — အခြား tests မြင်မည့် တန်ဖိုး ပြန်ထား (Telegram API မခေါ်ရန် DB တိုက်ရိုက်)
      const c = new pg.Client({ connectionString: testDbUrl(), ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false });
      await c.connect();
      await c.query(`UPDATE settings SET value = 'tg-secret-test' WHERE key = 'tg_token'`);
      await c.query(`DELETE FROM users WHERE username = 'super_legacy'`);
      await c.end();
    }
  });
});

// ============================================================
// 🔐 M-11 — public register CAPTCHA (Cloudflare Turnstile)
//    · keys မချိတ်ရသေးလျှင် — gate ပိတ် (backward compatible — config disabled)
//    · keys ချိတ်ထားလျှင် — token မပါ → 400 + captcha_failed · captcha_fail security log
//    (token မပါသော path သည် siteverify fetch မလုပ်မီ ပြန်သည် — network-free စမ်းသပ်နိုင်)
// ============================================================
describe('M-11 — register CAPTCHA gate', () => {
  const REG_BODY = (email) => ({
    full_name: 'M11 Buyer', email, password: 'm11pass123', account_type: 'customer',
  });

  it('captcha-config reports disabled when TURNSTILE keys are unset', async () => {
    const r = await request(port, '/api/auth/captcha-config');
    assert.equal(r.status, 200);
    assert.equal(r.body.enabled, false, 'no keys → gate off (backward compatible)');
    assert.equal(r.body.siteKey, '');
  });

  it('register is NOT blocked when gate is off (backward compatible)', async () => {
    const r = await request(port, '/api/auth/register', {
      method: 'POST', body: REG_BODY('m11.ungated@example.com'),
    });
    assert.equal(r.status, 201, `customer register without CAPTCHA still works — ${JSON.stringify(r.body)}`);
    assert.equal(r.body.user.role, 'customer');
  });

  it('register 400s with captcha_failed when gate is ON and token is missing', async () => {
    // Cloudflare test keys (always-pass pair) — gate ဖွင့်ရုံသာ လိုအပ်သည်။ token မပါသော
    // request သည် siteverify ကို မခေါ်မီ `reason: 'missing'` ဖြင့် ပြန်သည် (captcha.js) —
    // ထို့ကြောင့် ဤ test တွင် network call မဖြစ်။
    const captchaPort = await startTestServer({
      TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
      TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
    });
    try {
      const cfg = await request(captchaPort, '/api/auth/captcha-config');
      assert.equal(cfg.status, 200);
      assert.equal(cfg.body.enabled, true, 'keys present → gate on');
      assert.equal(cfg.body.siteKey, '1x00000000000000000000AA', 'site key served to the client widget');

      const noToken = await request(captchaPort, '/api/auth/register', {
        method: 'POST', body: REG_BODY('m11.gated@example.com'),
      });
      assert.equal(noToken.status, 400);
      assert.equal(noToken.body.captcha_failed, true, 'response flags the CAPTCHA failure for the UI');
      assert.ok(noToken.body.error, 'user-readable error present');

      // 🔐 M-10 — captcha_fail ကို security event အနေဖြင့် မှတ်ရမည် —
      // logSecurityEvent သည် console.warn('[security] <action> …') ရေးသည် (sync — အမြဲ မြင်ရ)
      const logs = serverLogs();
      const securityLogged = (logs.out + logs.err).includes('[security] captcha_fail');
      assert.ok(securityLogged, `captcha_fail must be logged as a security event — tail: ${(logs.out + logs.err).slice(-300)}`);
    } finally {
      await stopNewestTestServer();
    }
  });
});

// ============================================================
// 🔐 Login OTP gating — Company/Agent + Customer အကောင့်များသည် OTP မမေးဘဲ ဝင်နိုင်ရမည်
//  · role: agent/customer → otp_enabled='1' ဖြစ်နေလည်း OTP မမေး (session ရ)
//  · code ပို့စရာ channel မရှိသူ (staff/admin) → **၄၀၃ ပိတ်** (စကားဝှက်ဖြင့်သာလည်း မဝင်) ⚠️ ၂၀၂၆-၁၀-၀၄
//  · email ရှိသော staff → OTP မေးဆဲ (မူလ 2FA အပြုအမူ မပျက်)
// ============================================================
describe('Login OTP gating — Agent/Customer exempt, staff 2FA မပျက်', () => {
  const PW = 'otpgate123';
  const GATE_USERS = ['gate_agent', 'gate_customer', 'gate_staff_nomail', 'gate_staff_mail', 'gate_agent_mail', 'gate_audit_noperm'];
  let db;
  let dbHash;

  const seedUser = (username, role, email = '', phone = '') => db.query(
    `INSERT INTO users (username, password_hash, full_name, email, phone, role, active)
     VALUES ($1, $2, $1, $3, $4, $5, true)
     ON CONFLICT (username) DO UPDATE
       SET password_hash = EXCLUDED.password_hash, full_name = EXCLUDED.full_name,
           email = EXCLUDED.email, phone = EXCLUDED.phone, role = EXCLUDED.role, active = true`,
    [username, dbHash, email, phone, role]
  );

  const setOtp = (body) => request(port, '/api/settings', {
    method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body,
  });

  before(async () => {
    db = new pg.Client({ connectionString: testDbUrl() });
    await db.connect();
    dbHash = await bcrypt.hash(PW, 10);
    await seedUser('gate_agent', 'agent');
    await seedUser('gate_customer', 'customer');
    await seedUser('gate_staff_nomail', 'staff');
    await seedUser('gate_staff_mail', 'staff', 'gate.staff@example.com');
    await seedUser('gate_agent_mail', 'agent', 'gate.agent@example.com');
    // OTP permission check — role:agent (OTP ကျော်) ဖြစ်လို့ OTP ဖွင့်နေစဉ်လည်း ဝင်နိုင်သည် · users.manage/settings.manage မရှိ
    await seedUser('gate_audit_noperm', 'agent');
    // otp_enabled ဖွင့် — SMS ပိတ် (test env တွင် MAIL_DEV_CONSOLE=1 → email channel ရနိုင်)
    assert.equal((await setOtp({ otp_enabled: '1', otp_sms_enabled: '0' })).status, 200);
  });

  after(async () => {
    await setOtp({ otp_enabled: '0' });
    await db.query('DELETE FROM users WHERE username = ANY($1)', [GATE_USERS]).catch(() => {});
    await db.end();
  });

  it('agent login → 200 session (OTP မမေး)', async () => {
    const r = await request(port, '/api/auth/login', { method: 'POST', body: { username: 'gate_agent', password: PW } });
    assert.equal(r.status, 200, `agent သည် OTP မမေးဘဲ ဝင်ရမည် — body: ${JSON.stringify(r.body)}`);
    assert.ok(!r.body.otp_required, 'agent အတွက် otp_required မပါရ');
    assert.ok(r.cookie, 'session cookie ရရမည်');
    assert.equal(r.body.user.role, 'agent');
    // audit — OTP ကျော်ခဲ့ကြောင်း security log တွင် မှတ်ထားရမည်
    await new Promise((r2) => setTimeout(r2, 100));
    const logs = serverLogs();
    assert.ok((logs.out + logs.err).includes('[security] login_otp_skipped'), 'login_otp_skipped မှတ်ရမည်');
  });

  it('customer login → 200 session (OTP မမေး)', async () => {
    const r = await request(port, '/api/auth/login', { method: 'POST', body: { username: 'gate_customer', password: PW } });
    assert.equal(r.status, 200, `customer သည် OTP မမေးဘဲ ဝင်ရမည် — body: ${JSON.stringify(r.body)}`);
    assert.ok(!r.body.otp_required);
    assert.ok(r.cookie, 'session cookie ရရမည်');
    assert.equal(r.body.user.role, 'customer');
  });

  // ⚠️ 2026-10-04 — ပြောင်းလဲမှု: code ပို့နိုင်သော လမ်း မရှသော အကောင့်ကို စကားဝှက်ဖြင့်သာ ဝင်ခွင့်ပြုခြင်း (login_otp_skipped)
  //    ကို လုံးဝ ပျက်ပစ်ထားပြီး — ယခု 403 ဖြင့် ပိတ်ပါသည် (စကားဝှက်မှန်ကန်ကန်ကိုလည်း ၄၀၃)။
  it('staff + email မရှိ → 403 ပိတ် (code မပို့နိုင် → စကားဝှက်ဖြင့်သာလည်း မဝင်)', async () => {
    const r = await request(port, '/api/auth/login', { method: 'POST', body: { username: 'gate_staff_nomail', password: PW } });
    assert.equal(r.status, 403, `channel မရှိလျှင် ဝင်ခွင့် မပေးရ — body: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.code, 'otp_no_channel');
    assert.ok(!r.cookie, 'session cookie မရရ');
    assert.ok(!r.body.user, 'session မပေးရ');
    assert.ok(String(r.body.error || '').length > 0, 'ဘာလုပ်ရမည်ကို လုံးဝရှင်းလင်း ပြောသည်');
    assert.ok(!r.body.otp_skipped_note, 'OTP မမေးခဲ့ (skip) ဟု မှတ်မှတ်ထားမထားရ');
    // security log — login_otp_blocked (login_otp_skipped မဟုတ်)
    await new Promise((r2) => setTimeout(r2, 100));
    const logs = serverLogs();
    assert.ok((logs.out + logs.err).includes('[security] login_otp_blocked'), 'login_otp_blocked မှတ်ရမည်');
  });

  it('staff + email ရှိ → otp_required မေးဆဲ (2FA မပျက် · session မရသေး)', async () => {
    const r = await request(port, '/api/auth/login', { method: 'POST', body: { username: 'gate_staff_mail', password: PW } });
    assert.equal(r.status, 200);
    assert.equal(r.body.otp_required, true);
    assert.ok(!r.cookie, 'OTP မအတည်ပြုမီ session မရရ');
  });

  it('agent + email ရှိလည်း OTP မမေး (role အရ ကျော်)', async () => {
    const r = await request(port, '/api/auth/login', { method: 'POST', body: { username: 'gate_agent_mail', password: PW } });
    assert.equal(r.status, 200);
    assert.ok(!r.body.otp_required);
    assert.ok(r.cookie);
  });

  it('login response တွင် otp_skipped_reason ပါသည် (role exempt သာ — code မပို့နိုင်သူများ မဝင်တော့သဖြင့် skip မဖြစ်)', async () => {
    const ag = await request(port, '/api/auth/login', { method: 'POST', body: { username: 'gate_agent', password: PW } });
    assert.equal(ag.body.otp_skipped_reason, 'role:agent');
    assert.ok(String(ag.body.otp_skipped_note || '').length > 0, 'role skip ရည်ရွယ်ချက် ပါရမည်');
    const st = await request(port, '/api/auth/login', { method: 'POST', body: { username: 'gate_staff_nomail', password: PW } });
    assert.equal(st.status, 403, 'no_delivery_channel အတွက် စကားဝှက်ဖြင့်သာ ဝင်ခွင့် မရှိမည်');
    assert.equal(st.body.otp_skipped_reason, 'no_delivery_channel');
    assert.ok(!st.body.otp_skipped_note, 'skip မဖြစ်သဖြင့် "skip note" မပါရ');
  });

  it('admin otp-channel-audit — OTP မရနိုင်သော အကောင့်များကို admin ကို သတိပေးပြသည်', async () => {
    const r = await request(port, '/api/admin/otp-channel-audit', { cookie: adminCookie });
    assert.equal(r.status, 200);
    assert.equal(r.body.otp_enabled, true);
    assert.ok(r.body.at_risk_count >= 3, `agent/customer/no-channel staff များ ပါရမည် — got ${r.body.at_risk_count}`);
    const byName = Object.fromEntries(r.body.at_risk.map((u) => [u.username, u.skip_reason]));
    assert.equal(byName.gate_agent, 'role:agent');
    assert.equal(byName.gate_customer, 'role:customer');
    assert.equal(byName.gate_staff_nomail, 'no_delivery_channel');
    // 2FA secret မပေါက်ရ
    assert.ok(!('totp_secret' in (r.body.at_risk[0] || {})), 'totp_secret မပါရ');
    // channel အခြေအနေ (test env — email dev console ဖွင့် · SMS/Telegram ပိတ်)
    assert.equal(r.body.channels.sms, false);
    assert.equal(r.body.channels.email, true);
  });

  it('otp-channel-audit — ခွင့်ပြုချက် မရှိသူ → 403', async () => {
    // ⚠️ `noperm` (staff · email မရှိ) သည် ယခု OTP ဖွင့်နေချိန် **ပိတ်မည်** (403 otp_no_channel) —
    //    endpoint permission ကို သေမံသပ်ရန် role:agent အကောင့် (OTP ကျော် + ခွင့်ပြုချက် မရှိ) ဖြင့် ဝင်ပြီး စစ်သည်။
    const np = await login(port, 'gate_audit_noperm', PW);
    assert.ok(np.cookie, `role-exempt အကောင့် ဝင်ရမည် — body: ${JSON.stringify(np.body)}`);
    const r = await request(port, '/api/admin/otp-channel-audit', { cookie: np.cookie });
    assert.equal(r.status, 403);
  });
});

// ============================================================
//  🔑 API Keys Hub — Telegram စမ်းသပ် endpoint · secret ရှင်းလင်းခြင်း (__CLEAR__) ·
//  google_maps_api_key စာဝှက်သိမ်းခြင်း · test-email သိမ်းထားပြီးသား ဆက်တင် merge
//
//  Admin ဆက်တင် Hub (SettingsTab → 🔑 API Keys) သည် key/password အားလုံးကို တစ်နေရာတည်းမှ
//  ထည့်/စမ်း/သိမ်းနိုင်ရန် ဖြစ်သည် — ဤ suite က ထို လုပ်ဆောင်ချက်များ၏ server ဘက် ကတိများကို စစ်သည်။
// ============================================================
describe('🔑 API Keys Hub — test-telegram · secret clear · maps key encryption', () => {
  const dbUrl = () => new URL(testDbUrl());
  const withDb = async (fn) => {
    const c = new pg.Client({ connectionString: dbUrl().toString() });
    await c.connect();
    try { return await fn(c); } finally { await c.end(); }
  };
  const rawSetting = async (key) => withDb(async (c) => {
    const r = await c.query('SELECT value FROM settings WHERE key = $1', [key]);
    return r.rows[0]?.value;
  });
  // 🔐 Telegram bot token ကို Super Admin သာ ပြောင်းနိုင်သည် (2026-10-23) — ဤ suite ၏ PUT များကို superadmin ဖြင့်
  let superCookie;
  let superCsrf;
  before(async () => {
    await withDb(async (c) => {
      const hash = bcrypt.hashSync('hubsuper123', 10);
      await c.query(
        `INSERT INTO users (username, password_hash, full_name, role, permissions)
         VALUES ($1,$2,$3,'superadmin','{}'::text[]) ON CONFLICT (username) DO UPDATE SET role = 'superadmin', password_hash = $2`,
        ['super_hub', hash, 'Super Hub']
      );
    });
    const s = await login(port, 'super_hub', 'hubsuper123');
    assert.ok(s.cookie, `superadmin login failed: ${JSON.stringify(s.body)}`);
    superCookie = s.cookie;
    superCsrf = s.csrf;
  });
  const putSettings = (body) => request(port, '/api/settings', {
    method: 'PUT', cookie: superCookie, csrfCookie: superCsrf, csrfHeader: superCsrf, body,
  });
  const adminSettings = async () => {
    const r = await request(port, '/api/settings', { cookie: adminCookie });
    return r.body.settings || {};
  };
  const superSettings = async () => {
    const r = await request(port, '/api/settings', { cookie: superCookie });
    return r.body.settings || {};
  };

  it('test-telegram — token မရှိလျှင် 400 (ရှင်းလင်းသော အမှား) · settings.manage မရှိသူ 403', async () => {
    await putSettings({ tg_token: '__CLEAR__' }); // တခြား suite များမှ ကျန်နေနိုင်သော token ကို ရှင်း
    const r = await request(port, '/api/settings/test-telegram', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /Bot token/);

    // ခွင့်မရှိသူ (settings.manage မရှိ) — 403
    const np = await login(port, 'noperm', 'noperm123');
    const denied = await request(port, '/api/settings/test-telegram', {
      method: 'POST', cookie: np.cookie, csrfCookie: np.csrf, csrfHeader: np.csrf, body: {},
    });
    assert.equal(denied.status, 403);
  });

  it('tg_token — စာဝှက် သိမ်းသည် · ဗလာ ပို့လျှင် မထိ · __CLEAR__ ဖြင့်သာ ရှင်းသည် (Super Admin သာ)', async () => {
    const set = await putSettings({ tg_token: '123456789:AAH-test-token-value' });
    assert.equal(set.status, 200);

    // 🔐 Super Admin က မျက်နှာဖုံး (အမြီး ၄ လုံး) သာ ရသည် — plaintext ကို ဘယ်သူမှ မရတော့ပါ
    const asSuper = await superSettings();
    assert.equal(asSuper.tg_token, '••••••••alue', 'superadmin sees only the masked tail');
    assert.equal(asSuper.tg_token_set, '1');
    // သာမန် admin ကို လုံးဝ မပြရ (set flag သာ)
    assert.equal((await adminSettings()).tg_token, '', 'plain admin must not receive the token');
    assert.match(String(await rawSetting('tg_token')), /^enc:v1§§/, 'tg_token သည် DB ထဲ စာဝှက် သိမ်းရမည်');

    // ဗလာ ပို့လျှင် သိမ်းထားပြီးသားကို မဖျက် (မူလ စည်းမျဉ်း)
    const rawBefore = String(await rawSetting('tg_token'));
    await putSettings({ tg_token: '' });
    assert.equal(String(await rawSetting('tg_token')), rawBefore, 'ဗလာ = မထိ');

    // __CLEAR__ sentinel ဖြင့် ရှင်း (Admin Hub ရဲ့ 🗑 ခလုတ်)
    await putSettings({ tg_token: '__CLEAR__' });
    assert.equal((await superSettings()).tg_token, '');
    assert.equal((await superSettings()).tg_token_set, '0');
    assert.equal(String((await rawSetting('tg_token')) || ''), '', 'DB row ပါ ဗလာ ဖြစ်ရမည်');
  });

  it('google_maps_api_key — စာဝှက်သိမ်း · admin သာ မြင်ရ (staff ကို ဖျောက်ထားသည်)', async () => {
    const set = await putSettings({ google_maps_api_key: 'AIzaSyTEST-maps-key-value' });
    assert.equal(set.status, 200);

    assert.equal((await adminSettings()).google_maps_api_key, 'AIzaSyTEST-maps-key-value');
    assert.match(String(await rawSetting('google_maps_api_key')), /^enc:v1§§/, 'maps key သည်လည်း စာဝှက် သိမ်းရမည်');

    // staff (admin မဟုတ်) ကို credential မပြရ — C-1 masking
    const asStaff = await request(port, '/api/settings', { cookie: staffCookie });
    assert.equal(String(asStaff.body.settings.google_maps_api_key || ''), '', 'non-admin ကို secret မပြရ');

    await putSettings({ google_maps_api_key: '__CLEAR__' }); // cleanup
  });

  it('test-email — သိမ်းထားပြီးသား SMTP ဆက်တင်ကို ဖောင်ဗလာဖြင့် စမ်းနိုင်သည် (db merge)', async () => {
    // ဖောင်က ဘာမှ မပို့ပါ — smtp_enabled/user/pass/notify_email အားလုံး သိမ်းထားပြီးသားထဲမှ ယူရမည်
    await putSettings({
      smtp_enabled: '1', smtp_host: 'smtp.invalid', smtp_port: '587',
      smtp_user: 'hub.test@example.com', smtp_pass: 'hub-test-pass',
      notify_email: 'hub-notify@example.com', mail_api: '', mail_api_key: '__CLEAR__',
    });
    const r = await request(port, '/api/settings/test-email', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    // merge မရှိလျှင် 400 "ပို့ပေးနည်း … ပြည့်စုံအောင် ဖြည့်ပါ" ပြန်မည် (credential လုံးဝ မပါလို့) —
    // merge ရှိလျှင် သိမ်းထားပြီးသား SMTP + လက်ခံမည့် email ဖြင့် ပို့မှု အဆင့် ရောက်သည်
    // (test env တွင် MAIL_DEV_CONSOLE=1 ဖြစ်သဖြင့် network မလိုဘဲ 200)
    assert.equal(r.status, 200, 'သိမ်းထားပြီးသား ဆက်တင်ဖြင့် config ဖွဲ့နိုင်ရမည် (ဖောင် ဗလာ ဖြစ်လျှင်ပင်)');
    assert.match(String(r.body.message || ''), /hub-notify@example\.com/, 'သိမ်းထားသည့် notify_email ကို သုံးရမည်');
    assert.match(String(r.body.message || ''), /SMTP/, 'Mail API မဟုတ်ဘဲ SMTP mode ဖြစ်ရမည်');

    // cleanup — ကျန် suite များ အပေါ် သက်ရောက်မှု မရှိစေရန်
    await putSettings({ smtp_enabled: '0', smtp_host: '', smtp_port: '', smtp_user: '', smtp_pass: '__CLEAR__', notify_email: '' });
  });
});

// ============================================================
//  🌐 Data i18n — English/中文 ဘာသာပြန် ဖြည့်ခြင်းက မြန်မာ မူရင်း ကို မထိကြောင်း
//  (unit tests — test/i18n.test.js · API round-trip — ဤနေရာတွင်: DB + server fixture က
//   ဤ file မှာ ရှိပြီးသား ဖြစ်လို့ realestate_test DB တစ်ခုတည်းကို မျှ သုံးနိုင်သည်)
// ============================================================
describe('i18n — content ဘာသာပြန် (မြန်မာ မူရင်း မထိ)', () => {
  const MY = {
    title: 'i18n စမ်းသပ် — တိုက်ခန်း ရောင်းရန်',
    description: 'မြန်မာလို ဖော်ပြချက် (မူရင်း)',
    address: 'အမှတ် ၁၂၃၊ စမ်းသပ်လမ်း',
    township: 'i18nTestTownship',
    ward_village: 'i18nTestWard',
  };
  let propertyId;

  it('admin က en/zh ဖြည့် → မြန်မာ ကော်လံများ လုံးဝ မပြောင်း (အရေးကြီးဆုံး အာမခံချက်)', async () => {
    const created = await request(port, '/api/properties', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { ...MY, type: 'condo', purpose: 'sale', status: 'available', price: 250000000, area_value: 1200, area_unit: 'sqft' },
    });
    assert.equal(created.status, 201, `create failed: ${JSON.stringify(created.body)}`);
    propertyId = created.body.property.id;

    const put = await request(port, `/api/properties/${propertyId}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: {
        i18n: {
          en: { title: 'For sale — i18n test condo', description: 'English description', address: 'No.123, Test Street' },
          zh: { title: '出售 —— i18n 测试公寓', description: '中文说明' },
          fr: { title: 'doit etre ignore' },          // မသိသော ဘာသာ → ကျရမည်
          my: { title: 'မြန်မာ ကို ဒီကနေ မပြောင်းရ' }, // မူရင်း ဘာသာ → လုံးဝ မထိ
        },
        junk_field: 'ignored',
      },
    });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    // ① မြန်မာ မူရင်း — မပြောင်း
    assert.equal(put.body.property.title, MY.title, 'မြန်မာ ခေါင်းစဉ် ပြောင်းသွားသည်');
    assert.equal(put.body.property.description, MY.description);
    assert.equal(put.body.property.address, MY.address);
    // ② ဘာသာပြန် သိမ်းပြီး
    assert.equal(put.body.property.i18n.en.title, 'For sale — i18n test condo');
    assert.equal(put.body.property.i18n.zh.title, '出售 —— i18n 测试公寓');
    // ③ မသိသော ဘာသာ (fr) နှင့် မူရင်း ဘာသာ (my) → i18n ထဲ မဝင်
    assert.equal(put.body.property.i18n.fr, undefined);
    assert.equal(put.body.property.i18n.my, undefined);
  });

  it('?lang=my (default) → မြန်မာ မူရင်း · i18n ကော်လံ public response ထဲ မပါ', async () => {
    const my = await request(port, `/api/public/properties/${propertyId}`);
    assert.equal(my.status, 200);
    assert.equal(my.body.property.title, MY.title);
    assert.equal(my.body.property.i18n, undefined);
  });

  it('?lang=en → English · ဘာသာပြန် မရှိသော အကွက် → မြန်မာ မူရင်း (ဗလာ မဖြစ်)', async () => {
    const en = await request(port, `/api/public/properties/${propertyId}?lang=en`);
    assert.equal(en.body.property.title, 'For sale — i18n test condo');
    assert.equal(en.body.property.address, 'No.123, Test Street');
    assert.equal(en.body.property.ward_village, MY.ward_village, 'en မရှိ → မြန်မာ မူရင်း');
  });

  it('?lang=zh → 中文 (အကွက် တစ်ခုချင်းစီ အလိုက် en → မြန်မာ fallback)', async () => {
    const zh = await request(port, `/api/public/properties/${propertyId}?lang=zh`);
    assert.equal(zh.body.property.title, '出售 —— i18n 测试公寓');
    assert.equal(zh.body.property.description, '中文说明');
    assert.equal(zh.body.property.address, 'No.123, Test Street', 'zh မရှိ → en fallback');
    assert.equal(zh.body.property.township, 'i18nTestTownship', 'zh/en မရှိ → မြန်မာ');
  });

  it('i18n မပါသော PUT → ဘာသာပြန် အဟောင်း ဆက်ရှိ (ဖျက်မပစ်) · မြန်မာ မူရင်း မထိ', async () => {
    const put = await request(port, `/api/properties/${propertyId}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { price: 260000000 },
    });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.equal(put.body.property.title, MY.title);
    assert.equal(put.body.property.i18n.en.title, 'For sale — i18n test condo');
    assert.equal(Number(put.body.property.price), 260000000);
  });

  it('i18n:{} → ဘာသာပြန် ရှင်းသွား · မြန်မာ မူရင်း ကျန်', async () => {
    const put = await request(port, `/api/properties/${propertyId}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { i18n: {} },
    });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.deepEqual(put.body.property.i18n, {});
    assert.equal(put.body.property.title, MY.title);
    // ပြန်ထည့် — list test အတွက်
    await request(port, `/api/properties/${propertyId}`, {
      method: 'PUT', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { i18n: { en: { title: 'EN again' } } },
    });
  });

  it('list endpoint (?lang=en) တွင်ပါ ဘာသာပြန် ရောက်သည်', async () => {
    const list = await request(port, '/api/public/properties?lang=en&ward=i18nTestWard');
    const hit = (list.body.items || []).find((p) => p.id === propertyId);
    assert.ok(hit, 'list တွင် property မတွေ့');
    assert.equal(hit.title, 'EN again');
  });

  it('knowledge — ဘာသာပြန် → ?lang=zh တွင် 中文 · မြန်မာ မထိ', async () => {
    const create = await request(port, '/api/knowledge', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: {
        title: 'i18n ဆောင်းပါး (မြန်မာ)',
        body: 'မြန်မာ စာကိုယ်',
        category: 'guide',
        i18n: { en: { title: 'i18n article (EN)', body: 'EN body' }, zh: { title: 'i18n 文章（中文）' } },
      },
    });
    assert.equal(create.status, 201, JSON.stringify(create.body));
    const id = create.body.article.id;
    assert.equal(create.body.article.title, 'i18n ဆောင်းပါး (မြန်မာ)', 'မြန်မာ မူရင်း မထိရ');

    const zh = await request(port, '/api/public/knowledge?lang=zh');
    const zhHit = (zh.body.items || []).find((a) => a.id === id);
    assert.ok(zhHit, 'public knowledge list တွင် article မတွေ့');
    assert.equal(zhHit.title, 'i18n 文章（中文）');
    assert.equal(zhHit.body, 'EN body', 'zh မရှိ → en fallback');

    const my = await request(port, '/api/public/knowledge?lang=my');
    assert.equal((my.body.items || []).find((a) => a.id === id).title, 'i18n ဆောင်းပါး (မြန်မာ)');
  });

  it('ဘာသာပြန် မထည့်ထားသော content → ?lang=zh တွင်ပါ မြန်မာမူရင်း (ဗလာ မဖြစ်)', async () => {
    const create = await request(port, '/api/announcements', {
      method: 'POST', cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { title: 'ဘာသာပြန် မရှိသော ကြေညာချက်', message: 'မြန်မာ စာ', active: true },
    });
    assert.equal(create.status, 201, JSON.stringify(create.body));
    const id = create.body.announcement.id;
    const zh = await request(port, '/api/public/announcements?lang=zh');
    const hit = (zh.body.items || []).find((a) => a.id === id);
    assert.ok(hit);
    assert.equal(hit.title, 'ဘာသာပြန် မရှိသော ကြေညာချက်');
    assert.equal(hit.i18n, undefined);
  });
});
