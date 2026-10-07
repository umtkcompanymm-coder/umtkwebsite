// ============================================================
// 🔐 F-07 — Signed document URLs — HMAC-signed short-lived download links
//
// sign endpoint (GET /api/media/document/:table/:id/sign) —
//  · anonymous → 401 · customer → 404 · staff w/o perm → 404 · owner agent → 200
//  · ပြန်လာသည့် URL သည် sig+exp ပါသည် — **cookie မပါဘဲ** download လုပ်နိုင်ရမည်
//  · sig မှား (tamper) → 404 · exp ကုန် → 404 · table/id ပြောင်း → 404
//  · ttl cap — ၁၅ မိနစ်ထက် ကြီးလျှင် ၁၅ မိနစ် ဖြစ်သည်
// session download path (sig မပါ) — ယခင် H-2+F-07 tests များက ဖုံးပြီးသား
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, stopNewestTestServer,
  request, login, serverLogs, testDbUrl,
} from './helpers.js';
import { signDocumentUrl, verifyDocumentSignature } from '../src/lib/signedUrls.js';

const docDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads', 'document');
const sigFile = `sig_${Date.now()}.pdf`;
let port;
let adminCookie;
let staffCookie;      // properties.view + edit
let nopermCookie;     // ခွင့်ပြုချက် မရှိ
let ownerAgentCookie; // property ၏ owner agent
let otherAgentCookie; // မပိုင်သော agent
let propId;
let docId;

before(async () => {
  await setupTestDb();
  port = await startTestServer();
  const [a, s, n] = await Promise.all([
    login(port, 'admin', 'admin123'),
    login(port, 'staff', 'staff123'),
    login(port, 'noperm', 'noperm123'),
  ]);
  adminCookie = a.cookie; staffCookie = s.cookie; nopermCookie = n.cookie;
  if (!adminCookie || !staffCookie || !nopermCookie) throw new Error(`login failed: ${JSON.stringify({ a: a.body, s: s.body, n: n.body })} — ${serverLogs().err.slice(-300)}`);

  // owner/other agent — H-2 suite နည်းတူ
  const dbc = new pg.Client({ connectionString: testDbUrl() });
  await dbc.connect();
  const agents = [
    ['sigowner', 'sigowner123', 'agent'],
    ['sigother', 'sigother123', 'agent'],
  ];
  for (const [uname, pass, role] of agents) {
    await dbc.query(
      `INSERT INTO users (username, password_hash, full_name, role, permissions) VALUES ($1,$2,$3,$4,'{}')`,
      [uname, bcrypt.hashSync(pass, 10), uname, role]
    );
  }
  const ow = await dbc.query(`SELECT id FROM users WHERE username = 'sigowner'`);
  const prop = await dbc.query(
    `INSERT INTO properties (title, type, price, status, owner_user_id) VALUES ('SIG prop','house',1000,'available',$1) RETURNING id`,
    [ow.rows[0].id]
  );
  propId = prop.rows[0].id;

  fs.mkdirSync(docDir, { recursive: true });
  fs.writeFileSync(path.join(docDir, sigFile), 'signed-doc-content');
  const media = await dbc.query(
    `INSERT INTO property_media (property_id, kind, filename, original_name) VALUES ($1,'document',$2,'signed.pdf') RETURNING id`,
    [propId, sigFile]
  );
  docId = media.rows[0].id;
  await dbc.end();

  const [o, t] = await Promise.all([
    login(port, 'sigowner', 'sigowner123'),
    login(port, 'sigother', 'sigother123'),
  ]);
  ownerAgentCookie = o.cookie;
  otherAgentCookie = t.cookie;
  if (!ownerAgentCookie || !otherAgentCookie) throw new Error('agent logins failed');
});

after(async () => {
  await stopTestServer();
  await dropTestDb().catch(() => {});
  try { fs.unlinkSync(path.join(docDir, sigFile)); } catch { /* ignore */ }
});

describe('F-07 — signed document URLs', () => {
  it('sign endpoint: anonymous → 401', async () => {
    const r = await request(port, `/api/media/document/property_media/${docId}/sign`);
    assert.equal(r.status, 401);
  });

  it('sign endpoint: staff without perms → 404', async () => {
    const r = await request(port, `/api/media/document/property_media/${docId}/sign`, { cookie: nopermCookie });
    assert.equal(r.status, 404);
  });

  it('sign endpoint: owner agent → 200 + signed url (5 min expiry)', async () => {
    const r = await request(port, `/api/media/document/property_media/${docId}/sign`, { cookie: ownerAgentCookie });
    assert.equal(r.status, 200);
    assert.match(r.body.url, /\/api\/media\/document\/property_media\/\d+\?u=\d+&exp=\d+&sig=/);
    const exp = new Date(r.body.expires_at).getTime();
    assert.ok(exp > Date.now() + 4 * 60 * 1000 && exp <= Date.now() + 5.2 * 60 * 1000, 'expiry ≈ 5 minutes');
  });

  it('signed URL downloads WITHOUT any cookie (sig carries authorization)', async () => {
    const s = await request(port, `/api/media/document/property_media/${docId}/sign`, { cookie: staffCookie });
    assert.equal(s.status, 200, 'staff (properties.view) can sign');
    const res = await fetch(`http://127.0.0.1:${port}${s.body.url}`); // cookie မပါ
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'signed-doc-content');
  });

  // 🔐 M-2 — signature ကို router-level မှာ verify လုပ်သည် — မမှန်လျှင် 401 (handler မရောက်)
  it('M-2 — garbage `?sig=x` WITHOUT cookie → 401 (was 200 before the fix)', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/media/document/property_media/${docId}?sig=x`);
    assert.equal(res.status, 401);
  });

  it('M-2 — `?sig=` present on a NON-document route → still requires auth (scope check)', async () => {
    // GET /api/media/transaction/:id သည် requirePerm('transactions.view') — sig ပါသော်လည်း bypass မရ
    const anon = await fetch(`http://127.0.0.1:${port}/api/media/transaction/1?sig=x`);
    assert.equal(anon.status, 401);
    // upload route ပါ — POST + sig → 401 (requirePerm က 401 ပြန်သည်)
    const anonPost = await request(port, `/api/media/property/${propId}?sig=x`, { method: 'POST' });
    assert.equal(anonPost.status, 401);
  });

  it('M-2 — tampered signature → 401 (router rejects before handler 404)', async () => {
    const s = await request(port, `/api/media/document/property_media/${docId}/sign`, { cookie: ownerAgentCookie });
    // sig ၏ နောက်ဆုံး စာလုံး ပြောင်းလဲ (sig သည် 43-char base64url — နောက်ဆုံး char ကို flip)
    const m = s.body.url.match(/sig=(.+)$/);
    assert.ok(m, 'sig param present');
    const flipped = m[1].slice(0, -1) + (m[1].slice(-1) === 'A' ? 'B' : 'A');
    const tampered = s.body.url.replace(/sig=.+$/, `sig=${flipped}`);
    const res = await fetch(`http://127.0.0.1:${port}${tampered}`);
    assert.equal(res.status, 401);
  });

  it('M-2 — id swapped in URL (signature from another doc) → 401 (sig no longer matches)', async () => {
    const s = await request(port, `/api/media/document/property_media/${docId}/sign`, { cookie: ownerAgentCookie });
    const swapped = s.body.url.replace(/\/property_media\/\d+\?/, `/property_media/${docId + 999}?`);
    const res = await fetch(`http://127.0.0.1:${port}${swapped}`);
    assert.equal(res.status, 401);
  });

  it('M-2 — expired signature → 401', async () => {
    // သက်တမ်းကုန်သော URL — verify path (router) က exp စစ်သည်
    const past = Date.now() - 1000;
    const forged = `/api/media/document/property_media/${docId}?u=1&exp=${past}&sig=forged`;
    const res = await fetch(`http://127.0.0.1:${port}${forged}`);
    assert.equal(res.status, 401);
  });

  it('ttl cap: request 1 hour → server clamps to 15 minutes max', async () => {
    const r = await request(port, `/api/media/document/property_media/${docId}/sign?ttl=${60 * 60 * 1000}`, { cookie: adminCookie });
    assert.equal(r.status, 200);
    const exp = new Date(r.body.expires_at).getTime();
    assert.ok(exp <= Date.now() + 15.2 * 60 * 1000, 'expiry must be clamped to 15 min');
    assert.ok(exp > Date.now() + 4 * 60 * 1000, 'and still ≥ default-ish (not tiny)');
  });

  it('non-document kind → sign 404 (photos stay on public static path)', async () => {
    const dbc = new pg.Client({ connectionString: testDbUrl() });
    await dbc.connect();
    const ph = await dbc.query(
      `INSERT INTO property_media (property_id, kind, filename) VALUES ($1,'photo','sig_photo_test.jpg') RETURNING id`,
      [propId]
    );
    await dbc.end();
    const r = await request(port, `/api/media/document/property_media/${ph.rows[0].id}/sign`, { cookie: adminCookie });
    assert.equal(r.status, 404, 'only kind=document can be signed');
  });

  it('lib: verifyDocumentSignature unit — expired/tampered/non-numeric rejected', () => {
    const { url } = signDocumentUrl('property_media', 42, 7, 1000);
    const m = url.match(/\?u=(\d+)&exp=(\d+)&sig=(.+)$/);
    assert.ok(verifyDocumentSignature('property_media', 42, m[1], m[2], m[3]), 'valid sig accepted');
    assert.equal(verifyDocumentSignature('property_media', 43, m[1], m[2], m[3]), null, 'wrong id rejected');
    assert.equal(verifyDocumentSignature('client_media', 42, m[1], m[2], m[3]), null, 'wrong table rejected');
    assert.equal(verifyDocumentSignature('property_media', 42, m[1], Date.now() - 5000, m[3]), null, 'past exp rejected');
    assert.equal(verifyDocumentSignature('property_media', 42, m[1], m[2], 'x'.repeat(120)), null, 'oversized sig rejected');
    assert.equal(verifyDocumentSignature('property_media', 'abc', m[1], m[2], m[3]), null, 'non-numeric id rejected');
  });
});
