// ============================================================
//  🛡️ ဆူပါ အက်ဒမင် (Super Admin) + IP Ban + Security Alert ဆက်တင်
// ------------------------------------------------------------
//  လိုအပ်ချက် (အသုံးပြုသူ) —
//   ① IP Ban ကို APP ထဲက **ဆူပါ အက်ဒမင်** သာ လုပ်နိုင်ရမည် (သာမန် admin မရ)
//   ② Management တွင် 'ဆူပါ အက်ဒမင်' ကို သီးသန့် ခွဲရမည် (admin ခွင့်ပြုချက်အားလုံး + Security)
//   ③ ထို အပိုင်းတွင် Security နှင့် ဆိုင်သော API/Email (alert လိပ်စာ · threshold) ကို သတ်မှတ်နိုင်ရမည်
//
//  စစ်ဆေးချက် အလွှာ ၃ ခု —
//   ① pure — IP rule parsing/matching · email list validation (DB မလို)
//   ② e2e   — real server + real test DB (rights · ban enforcement · settings)
//   ③ wiring — ဖိုင် ချိတ်ဆက်မှု (index.js · AdminPanel · lang dicts)
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { spawn } from 'node:child_process';
import { normalizeIp, parseIpRule, isIpBannedRule } from '../src/lib/ipBans.js';
import { ROLES, SUPERADMIN_ROLE, isAdminRole, isSuperAdminRole } from '../../shared/roles.js';
import {
  SECURITY_SETTING_DEFAULTS,
  SECURITY_SETTING_KEYS,
  parseEmailList,
  isEmailAddress,
} from '../../shared/security-settings.js';
import { setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request, testDbUrl } from './helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const clientRead = (rel) => fs.readFileSync(path.join(ROOT, '..', 'client', rel), 'utf8');
// 🧩 admin စာသားများကို `lang-<lang>-admin.js` သို့ ခွဲထားသဖြင့် — dict နှစ်ဖိုင် ပေါင်းစစ်သည်
// (ဖိုင် မရှိသေးလျှင် မူလ dict တစ်ခုတည်း — အားနည်းသွားခြင်း မရှိ)
const langRead = (lang) => {
  const parts = [clientRead(`src/context/lang-${lang}.js`)];
  const adminFile = path.join(ROOT, '..', 'client', 'src', 'context', `lang-${lang}-admin.js`);
  if (fs.existsSync(adminFile)) parts.push(fs.readFileSync(adminFile, 'utf8'));
  return parts.join('\n');
};

// ------------------------------------------------------------
//  ① pure — IP rule
// ------------------------------------------------------------
describe('🚫 parseIpRule — IP/CIDR စစ်ဆေးမှု', () => {
  it('IPv4 · CIDR မှန်ကန်လျှင် normalize ပြန်သည်', () => {
    assert.equal(parseIpRule('203.0.113.9'), '203.0.113.9');
    assert.equal(parseIpRule(' 203.0.113.9 '), '203.0.113.9');
    assert.equal(parseIpRule('203.0.113.0/24'), '203.0.113.0/24');
    assert.equal(parseIpRule('0.0.0.0/0'), '0.0.0.0/0');
    assert.equal(parseIpRule('::ffff:203.0.113.9'), '203.0.113.9');
    assert.equal(parseIpRule('::1'), '::1');
  });

  it('မမှန်သော တန်ဖိုးများ → null (hostname/injection မဖြစ်စေရ)', () => {
    for (const bad of ['', '  ', 'localhost', '999.1.1.1', '203.0.113.0/33', '203.0.113.0/x',
      '203.0.113.9; DROP TABLE ip_bans', "1.2.3.4' OR '1'='1", '10.0.0.0/-1']) {
      assert.equal(parseIpRule(bad), null, `bad=${JSON.stringify(bad)}`);
    }
  });

  it('normalizeIp — IPv4-mapped · bracket · lowercase', () => {
    assert.equal(normalizeIp('::ffff:127.0.0.1'), '127.0.0.1');
    assert.equal(normalizeIp('[::1]:3001'), '::1');
    assert.equal(normalizeIp('2001:DB8::1'), '2001:db8::1');
    assert.equal(normalizeIp(''), '');
    assert.equal(normalizeIp(null), '');
  });

  it('isIpBannedRule — တိကျသော IP နှင့် CIDR အတွင်း/အပြင်', () => {
    assert.equal(isIpBannedRule('203.0.113.9', '203.0.113.9'), true);
    assert.equal(isIpBannedRule('203.0.113.9', '203.0.113.10'), false);
    assert.equal(isIpBannedRule('203.0.113.0/24', '203.0.113.200'), true);
    assert.equal(isIpBannedRule('203.0.113.0/24', '203.0.114.1'), false);
    assert.equal(isIpBannedRule('0.0.0.0/0', '8.8.8.8'), true);
    // IPv4-mapped request IP လည်း ကိုက်ရမည် (localhost စမ်းသပ်မှုတွင် အရေးကြီး)
    assert.equal(isIpBannedRule('127.0.0.1', '::ffff:127.0.0.1'), true);
    assert.equal(isIpBannedRule('203.0.113.0/24', ''), false);
    assert.equal(isIpBannedRule('', '203.0.113.9'), false);
  });
});

// ------------------------------------------------------------
//  ② pure — role + security settings catalog
// ------------------------------------------------------------
describe('🛡️ role catalog (shared/roles.js)', () => {
  it('superadmin သည် admin အဆင့် ခွင့်ပြုချက်အားလုံး ရသည် — Security က သီးသန့်', () => {
    assert.ok(ROLES.includes(SUPERADMIN_ROLE));
    assert.equal(isAdminRole('admin'), true);
    assert.equal(isAdminRole('superadmin'), true);
    assert.equal(isSuperAdminRole('superadmin'), true);
    assert.equal(isSuperAdminRole('admin'), false, 'admin သည် IP Ban မလုပ်နိုင်ရ');
    assert.equal(isSuperAdminRole('manager'), false);
    assert.equal(isAdminRole('manager'), false);
  });
});

describe('🚨 security settings catalog (shared/security-settings.js)', () => {
  it('default key များသည် SECURITY_SETTING_DEFAULTS နှင့် တူသည်', () => {
    assert.deepEqual(SECURITY_SETTING_KEYS, Object.keys(SECURITY_SETTING_DEFAULTS));
    assert.ok(SECURITY_SETTING_KEYS.includes('security_alert_emails'));
    assert.ok(SECURITY_SETTING_KEYS.includes('security_alert_enabled'));
  });

  it('parseEmailList — comma/newline/space ခွဲ · isEmailAddress စစ်', () => {
    assert.deepEqual(parseEmailList('a@b.co, c@d.co\nE@F.co'), ['a@b.co', 'c@d.co', 'E@F.co']);
    assert.deepEqual(parseEmailList(''), []);
    assert.equal(isEmailAddress('owner@example.com'), true);
    assert.equal(isEmailAddress('not-an-email'), false);
    assert.equal(isEmailAddress('a@b'), false);
  });
});

// ------------------------------------------------------------
//  ③ e2e — real server + real test DB
// ------------------------------------------------------------
let port;
let saCookie;
let saCsrf;
let adminCookie;
let adminCsrf;
let staffCookie;
let staffCsrf;
let db;

before(async () => {
  await setupTestDb();
  port = await startTestServer();
  db = new pg.Client({ connectionString: testDbUrl() });
  await db.connect();

  // 🆕 ဆူပါ အက်ဒမင် အကောင့် (schema CHECK တွင် 'superadmin' ပါမှ insert ရမည် —
  // migration 035 + schema.sql ညီမှုကို ဤအဆင့်က လက်တွေ့ သက်သေပြသည်)
  await db.query(
    `INSERT INTO users (username, password_hash, full_name, role, email, active)
     VALUES ('sa', (SELECT password_hash FROM users WHERE username = 'admin'),
             'Super Admin', 'superadmin', 'sa@test.local', true)
     ON CONFLICT (username) DO UPDATE SET role = 'superadmin'`
  );

  const saLogin = await login(port, 'sa', 'admin123');
  assert.equal(saLogin.status, 200, JSON.stringify(saLogin.body));
  saCookie = saLogin.cookie; saCsrf = saLogin.csrf;
  const admLogin = await login(port, 'admin', 'admin123');
  assert.equal(admLogin.status, 200, JSON.stringify(admLogin.body));
  adminCookie = admLogin.cookie; adminCsrf = admLogin.csrf;
  const stLogin = await login(port, 'staff', 'staff123');
  staffCookie = stLogin.cookie; staffCsrf = stLogin.csrf;
});

after(async () => {
  if (db) await db.end().catch(() => {});
  await stopTestServer();
  await dropTestDb().catch(() => {});
});

const sa = (pathname, opts = {}) => request(port, pathname, { cookie: saCookie, csrfCookie: saCsrf, csrfHeader: saCsrf, ...opts });
const adm = (pathname, opts = {}) => request(port, pathname, { cookie: adminCookie, csrfCookie: adminCsrf, csrfHeader: adminCsrf, ...opts });
const stf = (pathname, opts = {}) => request(port, pathname, { cookie: staffCookie, csrfCookie: staffCsrf, csrfHeader: staffCsrf, ...opts });

describe('🔐 /api/security — ဆူပါ အက်ဒမင် သီးသန့်', () => {
  it('anonymous → 401', async () => {
    const r = await request(port, '/api/security');
    assert.equal(r.status, 401);
  });

  it('သာမန် admin → 403 (IP Ban ကို admin မလုပ်နိုင်ရ)', async () => {
    const r = await adm('/api/security');
    assert.equal(r.status, 403, JSON.stringify(r.body));
    const post = await adm('/api/security/ip-bans', { method: 'POST', body: { ip: '203.0.113.9' } });
    assert.equal(post.status, 403);
  });

  it('staff → 403', async () => {
    const r = await stf('/api/security');
    assert.equal(r.status, 403);
  });

  it('ဆူပါ အက်ဒမင် → 200 + ပုံစံ မှန် (bans · settings · email · recent)', async () => {
    const r = await sa('/api/security');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(Array.isArray(r.body.bans));
    assert.equal(r.body.settings.security_alert_enabled, SECURITY_SETTING_DEFAULTS.security_alert_enabled);
    assert.equal(typeof r.body.email.smtp_ready, 'boolean');
    assert.ok(Array.isArray(r.body.recent));
    assert.equal(r.body.max_ban_hours, 24 * 365);
  });

  it('IP မှန် → 201 · စာရင်းတွင် ပါလာ · CIDR အတွင်း/အပြင် စစ်နိုင်', async () => {
    const r = await sa('/api/security/ip-bans', { method: 'POST', body: { ip: '203.0.113.0/24', note: 'test brute-force', expires_in_hours: 24 } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.ban.ip, '203.0.113.0/24');

    const list = await sa('/api/security');
    const found = list.body.bans.find((b) => b.ip === '203.0.113.0/24');
    assert.ok(found, 'IP ban စာရင်းတွင် မတွေ့ပါ');
    assert.equal(found.active, true);
    assert.equal(found.created_by_name, 'sa');

    // DB ထဲ တကယ် ဝင်ကြောင်း (source of truth)
    const row = await db.query("SELECT note, expires_at FROM ip_bans WHERE ip = '203.0.113.0/24'");
    assert.equal(row.rows.length, 1);
    assert.equal(row.rows[0].note, 'test brute-force');
    assert.ok(row.rows[0].expires_at, 'သက်တမ်း သတ်မှတ်ထားရမည်');
  });

  it('IP မမှန် → 400 · သက်တမ်း ကျော်လွန် → 400 · မိမိ IP → 400 (lockout ကာကွယ်)', async () => {
    const bad = await sa('/api/security/ip-bans', { method: 'POST', body: { ip: 'not-an-ip' } });
    assert.equal(bad.status, 400);

    const tooLong = await sa('/api/security/ip-bans', { method: 'POST', body: { ip: '198.51.100.7', expires_in_hours: 24 * 365 + 1 } });
    assert.equal(tooLong.status, 400);

    const own = await sa('/api/security/ip-bans', { method: 'POST', body: { ip: '127.0.0.1' } });
    assert.equal(own.status, 400, 'မိမိ IP ကို ပိတ်ခွင့်ပြုလျှင် ချက်ချင်း lockout ဖြစ်မည်');
  });

  it('ဖြုတ်ခြင်း — 200 + စာရင်းမှ ပျောက် · မရှိသော id → 404', async () => {
    const list = await sa('/api/security');
    const ban = list.body.bans.find((b) => b.ip === '203.0.113.0/24');
    const del = await sa(`/api/security/ip-bans/${ban.id}`, { method: 'DELETE' });
    assert.equal(del.status, 200, JSON.stringify(del.body));
    const after = await sa('/api/security');
    assert.equal(after.body.bans.find((b) => b.ip === '203.0.113.0/24'), undefined);
    const missing = await sa('/api/security/ip-bans/999999', { method: 'DELETE' });
    assert.equal(missing.status, 404);
  });
});

describe('🚨 security alert ဆက်တင် (API/Email)', () => {
  it('email မမှန် → 400 · threshold ကျော်လွန် → 400', async () => {
    const badEmail = await sa('/api/security/settings', { method: 'PUT', body: { security_alert_emails: 'owner@ok.co, broken' } });
    assert.equal(badEmail.status, 400);
    const badNum = await sa('/api/security/settings', { method: 'PUT', body: { security_alert_window_minutes: 99999 } });
    assert.equal(badNum.status, 400);
  });

  it('မှန်ကန်သော ဆက်တင် → 200 + DB တွင် တကယ် သိမ်း (normalize လုပ်ပြီး)', async () => {
    const r = await sa('/api/security/settings', {
      method: 'PUT',
      body: {
        security_alert_enabled: '1',
        security_alert_emails: 'Owner@Example.com, sec@example.com  owner@example.com',
        security_alert_window_minutes: '15',
        security_alert_failed_logins_threshold: '3',
      },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    // ထပ်နေသော လိပ်စာ ဖယ် · lowercase
    assert.equal(r.body.settings.security_alert_emails, 'owner@example.com, sec@example.com');
    assert.equal(r.body.settings.security_alert_window_minutes, '15');

    const row = await db.query("SELECT value FROM settings WHERE key = 'security_alert_emails'");
    assert.equal(row.rows[0].value, 'owner@example.com, sec@example.com');
  });

  it('သာမန် admin — security key ကို မပြင်နိုင် · GET တွင်လည်း မ​ပြရ', async () => {
    const put = await adm('/api/settings', { method: 'PUT', body: { security_alert_enabled: '0', company_name: 'Test Co' } });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    const row = await db.query("SELECT value FROM settings WHERE key = 'security_alert_enabled'");
    assert.equal(row.rows[0].value, '1', 'သာမန် admin က security key ပြင်မိသည် — ပိတ်ရမည်');

    const adminGet = await adm('/api/settings');
    assert.equal(adminGet.body.settings.security_alert_enabled, undefined, 'admin သို့ security key မပြရ');
    const saGet = await sa('/api/settings');
    assert.equal(saGet.body.settings.security_alert_enabled, '1', 'ဆူပါ အက်ဒမင် မြင်ရမည်');
  });

  it('စမ်းသပ် အီးမေးလ် — SMTP မရှိလျှင် 400 (provider internals မပေါက်ရ)', async () => {
    await db.query("UPDATE settings SET value = '' WHERE key = 'smtp_enabled'");
    await db.query("UPDATE settings SET value = '' WHERE key = 'smtp_host'");
    const r = await sa('/api/security/test-alert', { method: 'POST', body: {} });
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.equal(r.body.code, 'smtp_not_configured');
  });
});

describe('🚫 IP Ban ကို အမှန်တကယ် ကျင့်သုံးမှု (enforcement)', () => {
  it('ပိတ်ထားသော IP → 403 · /api/health နှင့် recovery လမ်း ကျန်ရှိရမည်', async () => {
    // မိမိ IP (localhost) ကို ပိတ်၍ lockout အခြေအနေ တကယ် စမ်းသည် —
    // API က ငြင်းသဖြင့် DB မှ တိုက်ရိုက် ရေးပြီး server ကို ပြန်စတင်သည် (cache ရှင်းရန်)
    // ⚠️ IPv4 (127.0.0.1) နှင့် IPv6 (::1) နှစ်မျိုးလုံး — req.ip သည် OS ပေါ် မူတည်၍
    // `::1` သိုမဟုတ် `127.0.0.1` ဖြစ်နိုင်သည် (guard က normalize လုပ်သော်လည်း exact rule လိုသည်)
    try {
      await db.query(
        `INSERT INTO ip_bans (ip, note, created_by_name, expires_at)
         VALUES ('127.0.0.1', 'test lockout', 'test', NULL),
                ('::1', 'test lockout v6', 'test', NULL)
         ON CONFLICT (ip) DO UPDATE SET expires_at = NULL`
      );
      await stopTestServer();
      port = await startTestServer();

      const blocked = await request(port, '/api/properties', { cookie: saCookie });
      assert.equal(blocked.status, 403, JSON.stringify(blocked.body));
      assert.equal(blocked.body.code, 'ip_banned');

      // health — ban ရှိလျှင်ပါ ရရမည် (monitoring မကျိုးစေရ)
      const health = await request(port, '/api/health');
      assert.equal(health.status, 200);

      // recovery လမ်း — /api/security ကို guard က မကျော်ရ (auth+superadmin ကာကွယ်ပြီး)
      const list = await sa('/api/security');
      assert.equal(list.status, 200, JSON.stringify(list.body));
      const lockoutBans = list.body.bans.filter((b) => b.ip === '127.0.0.1' || b.ip === '::1');
      assert.ok(lockoutBans.length, 'lockout ban မတွေ့ပါ');
      for (const ban of lockoutBans) {
        const del = await sa(`/api/security/ip-bans/${ban.id}`, { method: 'DELETE' });
        assert.equal(del.status, 200, JSON.stringify(del.body));
      }

      // ဖြုတ်ပြီးနောက် ပုံမှန် ပြန်ရ
      const ok = await request(port, '/api/properties', { cookie: saCookie });
      assert.notEqual(ok.status, 403, 'ban ဖြုတ်ပြီးနောက် မပိတ်ရ');

      // logSecurityEvent (ip_ban_blocked) မှတ်မိကြောင်း — fire-and-forget ဖြစ်၍ စောင့်သည်
      let rows = [];
      for (let i = 0; i < 20 && !rows.length; i++) {
        const r = await db.query("SELECT details FROM activity_logs WHERE action = 'ip_ban_blocked' ORDER BY id DESC LIMIT 1");
        rows = r.rows;
        if (!rows.length) await new Promise((res) => setTimeout(res, 100));
      }
      assert.ok(rows.length, 'ip_ban_blocked event မှတ်မထားပါ');
    } finally {
      // Crash-safe cleanup: remove only this test's inserted ban rows,
      // even if startTestServer() threw or an assertion failed.
      // Filter by created_by_name = 'test' so pre-existing bans are preserved.
      try {
        if (db) await db.query("DELETE FROM ip_bans WHERE ip IN ('127.0.0.1', '::1') AND created_by_name = 'test'");
      } catch (_) { /* ignore cleanup errors to preserve original failure */ }
      // Stop any server this test started (no-op if none running or already dead).
      try { await stopTestServer(); } catch (_) { /* ignore */ }
    }
  });

  it('သက်တမ်းကုန်သော ban သည် အလိုအလျောက် အာဏာမသက်ရောက်', async () => {
    await db.query(
      `INSERT INTO ip_bans (ip, note, created_by_name, expires_at)
       VALUES ('127.0.0.2', 'expired', 'test', now() - interval '1 hour')
       ON CONFLICT (ip) DO UPDATE SET expires_at = EXCLUDED.expires_at`
    );
    await stopTestServer();
    port = await startTestServer();
    // မိမိ IP မဟုတ်သဖြင့် ဤ request မထိခိုက်ရ — စာရင်းတွင် active=false ဖြင့် မြင်ရမည်
    const list = await sa('/api/security');
    const expired = list.body.bans.find((b) => b.ip === '127.0.0.2');
    assert.equal(expired.active, false);
    const ok = await request(port, '/api/health');
    assert.equal(ok.status, 200);
  });
});

describe('🔐 superadmin role ကို user စီမံခန့်ခွဲမှုတွင် ခွဲထားမှု', () => {
  it('ဆူပါ အက်ဒမင် က ဆူပါ အက်ဒမင် အကောင့် ဖန်တီးနိုင်သည် · သာမန် admin က မရ (escalation ကာကွယ်)', async () => {
    const byAdmin = await adm('/api/admin/users', {
      method: 'POST',
      body: { username: 'sa_escalate', password: 'secret123', role: 'superadmin' },
    });
    assert.equal(byAdmin.status, 403, JSON.stringify(byAdmin.body));

    const bySa = await sa('/api/admin/users', {
      method: 'POST',
      body: { username: 'sa_new', password: 'secret123', full_name: 'New SA', role: 'superadmin' },
    });
    assert.equal(bySa.status, 201, JSON.stringify(bySa.body));
    assert.equal(bySa.body.user.role, 'superadmin');

    // ဆူပါ အက်ဒမင် အကောင့်ကို သာမန် admin က ပြင်/ဖျက် (role ပြောင်း) လုပ်လို့ မရ
    const demote = await adm(`/api/admin/users/${bySa.body.user.id}`, { method: 'PUT', body: { role: 'staff' } });
    assert.equal(demote.status, 403, JSON.stringify(demote.body));

    // မမှန်သော role → 400 (DB CHECK မကျမီ ရှင်းလင်းသော error)
    const badRole = await sa('/api/admin/users', { method: 'POST', body: { username: 'sa_bad', password: 'secret123', role: 'wizard' } });
    assert.equal(badRole.status, 400);
  });

  it('ဆူပါ အက်ဒမင် သည် admin ၏ လုပ်ပိုင်ခွင့်အားလုံး ရသည် (ဥပမာ settings သိမ်း)', async () => {
    const r = await sa('/api/settings', { method: 'PUT', body: { company_name: 'Super Co' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const row = await db.query("SELECT value FROM settings WHERE key = 'company_name'");
    assert.equal(row.rows[0].value, 'Super Co');
  });
});

// ------------------------------------------------------------
//  ④ bootstrap CLI — ပထမဆုံး ဆူပါ အက်ဒမင် ခန့်နိုင်သော လမ်းကြောင်း
// ------------------------------------------------------------
//  UI တွင် ဆူပါ အက်ဒမင် က သာ role='superadmin' သတ်မှတ်ခွင့်ရသဖြင့်
//  တစ်ဦးမှ မရှိသေးသည့် အခါ (fresh install) ဤ CLI ကသာ လမ်းရှိသည် —
//  ထို လမ်းကြောင်း တကယ် အလုပ်လုပ်ကြောင်း ဤနေရာတွင် စမ်းသည်။
function runSuperadminCli(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['scripts/superadmin.mjs', ...args], {
      cwd: ROOT,
      env: { ...process.env, DATABASE_URL: testDbUrl(), DOTENV_NO_OVERRIDE: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('exit', (code) => resolve({ code, out }));
  });
}

describe('🛠️ superadmin CLI (bootstrap)', () => {
  it('grant → role ပြောင်း + session အားလုံး ဖြတ် + activity log မှတ်', async () => {
    await db.query("UPDATE users SET role = 'staff' WHERE username = 'staff'");
    await db.query(
      `INSERT INTO user_sessions (user_id, token_jti, user_agent, ip)
       VALUES ((SELECT id FROM users WHERE username = 'staff'), 'cli-test-jti', 'test', '127.0.0.1')`
    );
    const r = await runSuperadminCli(['grant', 'staff']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /staff → superadmin/);

    const row = await db.query("SELECT role FROM users WHERE username = 'staff'");
    assert.equal(row.rows[0].role, 'superadmin', 'role မပြောင်းပါ');
    const sess = await db.query(
      "SELECT count(*)::int n FROM user_sessions WHERE user_id = (SELECT id FROM users WHERE username = 'staff')"
    );
    assert.equal(sess.rows[0].n, 0, 'role ပြောင်းလျှင် session အားလုံး ဖြတ်ရမည်');
    const log = await db.query("SELECT details FROM activity_logs WHERE action = 'role_change' ORDER BY id DESC LIMIT 1");
    const dets = typeof log.rows[0].details === 'string' ? JSON.parse(log.rows[0].details) : log.rows[0].details;
    assert.equal(dets.from, 'staff');
    assert.equal(dets.to, 'superadmin');
    assert.equal(dets.via, 'cli');
  });

  it('revoke → admin သို့ ပြန်ချ · မရှိသော user → exit 1', async () => {
    const rev = await runSuperadminCli(['revoke', 'staff']);
    assert.equal(rev.code, 0, rev.out);
    const row = await db.query("SELECT role FROM users WHERE username = 'staff'");
    assert.equal(row.rows[0].role, 'admin');

    const missing = await runSuperadminCli(['grant', 'no_such_user_xyz']);
    assert.equal(missing.code, 1);
    assert.match(missing.out, /မတွေ့ပါ/);
  });
});

// ------------------------------------------------------------
//  ⑤ Wiring guard — ဖိုင် ချိတ်ဆက်မှု (regression ကာကွယ်)
// ------------------------------------------------------------
describe('🧩 wiring guard — ချိတ်ဆက်မှု မပြတ်ရ', () => {
  it('index.js — ipBanGuard + /api/security mount', () => {
    const src = read('src/index.js');
    assert.ok(/import securityRoutes from '\.\/routes\/security\.js'/.test(src), 'security route import မရှိ');
    assert.ok(/import \{ ipBanGuard \} from '\.\/lib\/ipBans\.js'/.test(src), 'ipBanGuard import မရှိ');
    assert.ok(/app\.use\(ipBanGuard\)/.test(src), 'ipBanGuard တပ်မထားပါ');
    assert.ok(/app\.use\('\/api\/security', securityRoutes\)/.test(src), '/api/security mount မရှိ');
  });

  it('schema.sql ↔ migration 035 — superadmin role + ip_bans', () => {
    const schema = read('src/schema.sql');
    const up = read('src/migrations/035_super_admin_ip_ban/up.sql');
    assert.ok(schema.includes("'superadmin','admin'"), 'schema CHECK တွင် superadmin မပါ');
    assert.ok(up.includes("'superadmin','admin'"), 'migration CHECK တွင် superadmin မပါ');
    for (const sql of [schema, up]) {
      assert.ok(/CREATE TABLE IF NOT EXISTS ip_bans/.test(sql));
      assert.ok(/CREATE INDEX IF NOT EXISTS idx_ip_bans_expires/.test(sql));
    }
  });

  it('bootstrap CLI — npm script + shared/roles.js ကို ပြန်သုံး', () => {
    const pkg = JSON.parse(read('package.json'));
    assert.ok(pkg.scripts.superadmin, 'npm run superadmin script မရှိ');
    const cli = read('scripts/superadmin.mjs');
    assert.ok(cli.includes("from '../../shared/roles.js'"), 'role အမည်ကို တစ်နေရာတည်းမှ မယူပါ');
    assert.ok(cli.includes('DELETE FROM user_sessions'), 'role ပြောင်းလျှင် session မဖြတ်ပါ');
    // CI/repo test list ထဲ ပါဝင်ကြောင်း (မဟုတ်လျှင် ဤ test ကိုယ်တိုင် guard ဖြစ်မည် မဟုတ်)
    // ယခု full test list သည် run-tests.mjs (SUITES.full) တွင် ရှိသည် — package.json က runner ကိုသာ ခေါ်သည်
    assert.ok(String(pkg.scripts.test).includes('node test/run-tests.mjs full'), 'full suite runner မခေါ်ပါ');
    const runnerSrc = read('test/run-tests.mjs');
    assert.ok(runnerSrc.includes("'test/superadmin-ip-ban.test.js'"), 'server full test list တွင် မပါပါ');
  });

  it('securityAlerts.js — enable ဆက်တင် + အပို email + superadmin ပါဝင်မှု', () => {
    const src = read('src/lib/securityAlerts.js');
    assert.ok(src.includes("'security_alert_enabled'"), 'alert ဖွင့်/ပိတ် မစစ်ပါ');
    assert.ok(src.includes("parseEmailList"), 'အပို email လိပ်စာ မဖတ်ပါ');
    assert.ok(/role IN \('admin','superadmin'\)/.test(src), 'superadmin မပါဝင်ပါ');
  });

  it('client — Super Admin tab + စာမျက်နှာ + role label + i18n', () => {
    const panel = clientRead('src/pages/admin/AdminPanel.jsx');
    assert.ok(panel.includes("key: 'security'"), 'Super Admin tab မရှိ');
    assert.ok(panel.includes('superadminOnly: true'), 'tab ကို superadmin သီးသန့် မထားပါ');
    assert.ok(panel.includes("user?.role === 'superadmin'"), 'role အရ tab မစစ်ပါ');
    // 🐞 အသုံးပြုသူ တိုင်ချက် — "Security နှိပ်ရင် tab မဟုတ်ဘဲ စာမျက်နှာ တစ်ခုသို့ ရောက်သွားသည်"
    // ထို့ကြောင့် security သည် ဤစာမျက်နှာ၏ tab အဖြစ် ကိုယ်တိုင် render ဖြစ်ရမည် (လွှဲခြင်း မ ရှိရ)
    assert.ok(panel.includes('<SuperAdminSecurity embedded />'), 'tab က လုံခြုံရေး စာမျက်နှာကို ကိုယ်တိုင် မ render ပါ');
    assert.ok(/import SuperAdminSecurity from '\.\/SuperAdminSecurity\.jsx'/.test(panel), 'SuperAdminSecurity import မရှိ');
    assert.ok(!/security: '\/app\/security'/.test(panel), 'tab က စာမျက်နှာ အသစ်သို့ ပြန်လွှဲနေသည် (တိုင်ချက် ပြန်ပေါ်မည်)');

    // route coverage guard — pages/** ဖိုင် တိုင်း App.jsx မှ route ရှိရမည်
    const app = clientRead('src/App.jsx');
    assert.ok(app.includes('const SuperAdminSecurity = lazy('), 'lazy import မရှိ');
    assert.ok(app.includes('path="security"'), 'route မရှိ');
    assert.ok(app.includes('<SuperAdminSecurity />'), 'route တွင် စာမျက်နှာ မချိတ်ပါ');

    const page = clientRead('src/pages/admin/SuperAdminSecurity.jsx');
    assert.ok(page.includes("api.get('/api/security')"), 'API မခေါ်ပါ');
    assert.ok(page.includes('/api/security/ip-bans'), 'IP ban API မချိတ်ပါ');
    assert.ok(page.includes("user?.role !== 'superadmin'"), 'client guard မရှိ');

    const labels = clientRead('src/components/Labels.jsx');
    assert.ok(labels.includes('superadmin:'), 'ROLE_LABELS တွင် superadmin မပါ');

    const en = langRead('en');
    const zh = langRead('zh');
    for (const key of ['IP ပိတ်ခြင်း (IP Ban)', 'Security Alert ဆက်တင်များ', 'ဆူပါ အက်ဒမင်']) {
      assert.ok(en.includes(`'${key}':`), `lang-en.js တွင် မရှိ — ${key}`);
      assert.ok(zh.includes(`'${key}':`), `lang-zh.js တွင် မရှိ — ${key}`);
    }
  });
});
