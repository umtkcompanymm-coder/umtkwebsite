// ============================================================
//  🛡️ Trusted login IP — OTP delivery failure fallback
// ------------------------------------------------------------
//  ပြဿနာ (2026-10-03): `otp_enabled=1` အခါ admin login တိုင်း အလိုအလျောက် OTP ပို့ရန် ကြိုးစားသည်။
//  Gmail App Password မှန်မမှန်ဆိုလျှင် (`535-5.7.8`) **အကောင့်အားလုံး lockout** ဖြစ်ပြီး
//  Gmail ရဲ့ raw error ကို UI ပေါ်တွင် ပြသနေသည်။
//
//  ဖြေရှင်းချက် —
//   ① IP matching သည် **မှန်ကန်/မမှန်ကန်** (pure · IPv4 · IPv6 · CIDR · `*` · fail-closed)
//   ② OTP ပို့မှု fail ဖြစ်သောအခါ trusted IP ကနေသာ fallback (အခြား IP မှာ fail)
//   ③ provider internals များ မရောက်တော့ဘူး (sanitize)
//   ④ wiring guard — auth.js · settings.js · AdminPanel.jsx · lang dicts
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { readRouteSource } from './routeSource.js';
import {
  normalizeIp, parseTrustedIpList, isTrustedIp,
} from '../src/lib/trustedLoginIps.js';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request, testDbUrl,
} from './helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const clientRead = (rel) => fs.readFileSync(path.join(ROOT, '..', 'client', rel), 'utf8');

// ------------------------------------------------------------
//  ① Unit — normalizeIp
describe('🛡️ normalizeIp', () => {
  it('IPv4-mapped IPv6 (`::ffff:127.0.0.1`) → `127.0.0.1`', () => {
    assert.equal(normalizeIp('::ffff:127.0.0.1'), '127.0.0.1');
    assert.equal(normalizeIp('::ffff:192.168.1.10'), '192.168.1.10');
  });

  it('bracket + port (`[::1]:3001`) → `::1`', () => {
    assert.equal(normalizeIp('[::1]:3001'), '::1');
  });

  it('ပုံမှန်မဟုတ်သော input', () => {
    assert.equal(normalizeIp(' 192.168.1.5 '), '192.168.1.5');
    assert.equal(normalizeIp('::1'), '::1');
    assert.equal(normalizeIp(''), '');
    assert.equal(normalizeIp(null), '');
    assert.equal(normalizeIp(undefined), '');
  });
});

// ------------------------------------------------------------
//  ② Unit — parseTrustedIpList
describe('🛡️ parseTrustedIpList', () => {
  it('comma / newline / space / semicolon — အားလုံး ခွဲထားတယ်', () => {
    assert.deepEqual(
      parseTrustedIpList('192.168.1.50,\n192.168.2.0/24; 10.0.0.1 '),
      ['192.168.1.50', '192.168.2.0/24', '10.0.0.1'],
    );
  });

  it('ဗလာ/မမရှိလျှင် စာရင်း ဗလာ', () => {
    assert.deepEqual(parseTrustedIpList(''), []);
    assert.deepEqual(parseTrustedIpList(null), []);
    assert.deepEqual(parseTrustedIpList('   ,  , '), []);
  });
});

// ------------------------------------------------------------
//  ③ Unit — isTrustedIp (လုံခြုံရေးကြီးမား)
describe('🛡️ isTrustedIp', () => {
  it('⚠️ rule မရှိတော့ → **အားလုံး false** (fail-closed)', () => {
    for (const rules of ['', null, undefined, [], '  ,  ']) {
      assert.equal(isTrustedIp('127.0.0.1', rules), false, `rules=${JSON.stringify(rules)}`);
      assert.equal(isTrustedIp('8.8.8.8', rules), false, `rules=${JSON.stringify(rules)}`);
    }
  });

  it('တိကျသော IPv4 match', () => {
    assert.equal(isTrustedIp('192.168.1.50', '192.168.1.50'), true);
    assert.equal(isTrustedIp('192.168.1.51', '192.168.1.50'), false);
    assert.equal(isTrustedIp('192.168.1.51', '192.168.1.50, 10.0.0.1'), false);
    assert.equal(isTrustedIp('10.0.0.1', '192.168.1.50, 10.0.0.1'), true);
  });

  it('IPv4-mapped form ကလည်း match ဖြစ်မည်', () => {
    assert.equal(isTrustedIp('::ffff:192.168.1.50', '192.168.1.50'), true);
  });

  it('CIDR — IPv4 block', () => {
    assert.equal(isTrustedIp('192.168.1.99', '192.168.1.0/24'), true);
    assert.equal(isTrustedIp('192.168.2.99', '192.168.1.0/24'), false);
    assert.equal(isTrustedIp('10.1.2.3', '10.0.0.0/8'), true);
    assert.equal(isTrustedIp('11.1.2.3', '10.0.0.0/8'), false);
    assert.equal(isTrustedIp('192.168.1.0', '192.168.1.0/32'), true);    // /32 = host တစ်လုံးတည်း
    assert.equal(isTrustedIp('192.168.1.50', '192.168.1.0/32'), false);
    assert.equal(isTrustedIp('8.8.8.8', '0.0.0.0/0'), true);   // /0 = အားလုံး
  });

  it('CIDR — IPv6', () => {
    assert.equal(isTrustedIp('::1', '::1/128'), true);
    assert.equal(isTrustedIp('2001:db8::1', '2001:db8::/32'), true);
    assert.equal(isTrustedIp('2001:dba::1', '2001:db8::/32'), false);
  });

  it('`192.168.1.0/24` ကို IPv6 client အတွက် မယုံကြည်ခြင်းမရှိ (family မကိုက်ညီ)', () => {
    assert.equal(isTrustedIp('::1', '192.168.1.0/24'), false);
    assert.equal(isTrustedIp('192.168.1.5', '::1/128'), false);
  });

  it('`*` → အားလုံးယူပါသည် (ခြင်းကြောက်စွာပါ — သိမ်းရန်မဟုတ်ဘဲ test လုပ်ခြင်း)', () => {
    assert.equal(isTrustedIp('8.8.8.8', '*'), true);
    assert.equal(isTrustedIp('::1', '192.168.1.0/24, *'), true);
  });

  it('မမှန်သော rule → false ပဲ (တစ်ခုမှ error မပြောင်း)', () => {
    for (const bad of ['999.999.999.999', '192.168.1.0/99', '192.168.1.0/abc', 'abc', '192.168.1.0/-1']) {
      assert.equal(isTrustedIp('192.168.1.5', bad), false, `rule=${bad}`);
    }
  });

  it('IP မရှိလျှင် false — `*` မပါ ပင် မယုံကြည် (fail-closed)', () => {
    // req.ip မရှိသောအခါ `*` မပါတော့ဘူး — မည်သူများနေလည်း ယုံကြည်ခြင်း မရှိရ
    assert.equal(isTrustedIp('', '*'), false);
    assert.equal(isTrustedIp('', '192.168.1.50'), false);
    assert.equal(isTrustedIp(null, '192.168.1.50'), false);
    assert.equal(isTrustedIp(undefined, '192.168.1.0/24'), false);
  });
});

// ------------------------------------------------------------
//  ④ e2e — OTP ပို့မှု fail အခါ fallback (real server + real DB)
// ------------------------------------------------------------
//  SMTP ကို မဖွင့်နိုင်သော host (127.0.0.1:1 → ECONNREFUSED) အဖြစ် ချိန်ထားပြီး
//  လက်တွေ့ပို့မှု မအောင်မြင်မည့် အခြေအနေကို ဖန်တီးထားပါသည် (network မလို — ချက်ချင်းမြန်)။
let e2ePort;
let e2eDb;

before(async () => {
  await setupTestDb();
  e2ePort = await startTestServer({ MAIL_DEV_CONSOLE: '0' });
  e2eDb = new pg.Client({ connectionString: testDbUrl() });
  await e2eDb.connect();
  await e2eDb.query(
    `INSERT INTO settings (key, value) VALUES
       ('otp_enabled', '1'),
       ('smtp_enabled', '1'),
       ('smtp_host', '127.0.0.1'),
       ('smtp_port', '1'),
       ('smtp_user', 'nobody@example.com'),
       ('smtp_pass', 'not-a-real-password'),
       ('smtp_from', 'test'),
       ('login_trusted_ips', '')
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
  );
  // admin ကို OTP-exempt မဟုတ်ပါ (role=admin) · email OTP path မှာ ဝင်ရန် email ပေးထား
  await e2eDb.query(
    `UPDATE users SET email = 'admin@umtk.test', otp_method = 'email', totp_enabled = false,
            telegram_chat_id = NULL, phone = NULL
     WHERE username = 'admin'`,
  );
});

after(async () => {
  if (e2eDb) await e2eDb.end().catch(() => {});
  await stopTestServer();
  await dropTestDb().catch(() => {});
});

const setTrusted = async (value) => {
  await e2eDb.query("UPDATE settings SET value = $1 WHERE key = 'login_trusted_ips'", [value]);
  // cache TTL (၆၀ စက္ကန့်) ကျော်မနေရ — Admin UI မလမ်းနဲ့ပဲ သတ်မှတ်တဲ့အတွက်
  // ဒီနေရာမှာ တိုက်ရိုက် DB ကို ရေးသွားပြီး cache ကျန်နေနိုင်သော် သေချာအောင်
  // process အသစ်ပြန်စတင်မည် (အောက်က restartTestServer() ကြည့်ပါ)
};

describe('🛡️ e2e — OTP ပို့မှု fail ဖြစ်သည့်အခါ login', () => {
  it('① trusted IP မရှိကား → 400 + sanitize လုပ်ထားသော message', async () => {
    await setTrusted('');
    const r = await login(e2ePort, 'admin', 'admin123');
    assert.equal(r.status, 400, JSON.stringify(r.body));
    // provider internals (ECONNREFUSED · 127.0.0.1:1 · connection details) မရောက်စေရ
    const msg = String(r.body.error || '');
    for (const leak of ['127.0.0.1:1', 'ECONNREFUSED', 'connect ', 'gsmtp', 'nodemailer']) {
      assert.ok(!msg.includes(leak), `raw provider detail ပေါ်နေသည် — "${leak}"`);
    }
    // စာသားသည် `lib/authErrors.js#otp_send_failed` (မြန်မာ မူရင်း) — 2026-11-18 တွင် error code စနစ်သို့ ပြောင်းခဲ့သည်
    assert.match(msg, /ကုဒ် ပို့၍မရပါ/);
  });

  it('② trusted IP ရှိကား → 200 + session (OTP မမေးဘဲ)', async () => {
    // localhost test request = 127.0.0.1 · test server က `trust proxy` မဖွင့်သော် req.ip = ::1/::ffff:127.0.0.1
    await setTrusted('127.0.0.1, ::1, ::ffff:127.0.0.1');
    // cache ရှင်းရန် — settings PUT မလမ်းရင် cache က ဆက်လက်ကျန်
    await stopTestServer();
    e2ePort = await startTestServer({ MAIL_DEV_CONSOLE: '0' });
    const r = await login(e2ePort, 'admin', 'admin123');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.otp_bypassed, true);
    assert.equal(r.body.otp_bypass_reason, 'trusted_ip');
    assert.ok(r.body.user, 'user payload ပါရမည်');
    assert.ok(r.cookie, 'session cookie ပေးသွားရမည်');
    assert.equal(r.body.otp_required, undefined, 'OTP form မဖွင့်ရ');
  });

  it('③ bypass ဖြစ်ကြောင်း audit/security log မှာ မှတ်တမ်းတင်မည်', async () => {
    // logSecurityEvent က fire-and-forget — event ပေါ်တစ်ချက်ချင်း စောင့်ရမည်
    let rows = [];
    for (let i = 0; i < 20 && !rows.length; i++) {
      const r = await e2eDb.query(
        `SELECT id, action, details FROM activity_logs
         WHERE action = 'login_otp_bypass_trusted_ip' ORDER BY id DESC LIMIT 1`,
      );
      rows = r.rows;
      if (!rows.length) await new Promise((res) => setTimeout(res, 100));
    }
    assert.ok(rows.length, 'login_otp_bypass_trusted_ip event မရှိပါ');
    const dets = typeof rows[0].details === 'string' ? JSON.parse(rows[0].details) : (rows[0].details || {});
    assert.equal(dets.reason, 'trusted_ip_fallback');
    assert.equal(dets.channel, 'email');
    assert.equal(dets.role, 'admin');
  });

  it('④ agent/customer အကောင့်များ — OTP exempt အဖြစ် ဆက်လက်ပါပါသည် (ဘေးမြောက်မရှိ)', async () => {
    await e2eDb.query(
      `INSERT INTO users (username, password_hash, role, plan_id)
       VALUES ('tl_agent', (SELECT password_hash FROM users WHERE username='admin'), 'agent', NULL)
       ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
    );
    const r = await login(e2ePort, 'tl_agent', 'admin123');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.otp_bypassed, undefined, 'agent အတွက် bypass flag မပါရ');
    assert.equal(r.body.otp_skipped_reason, 'role:agent');
    await e2eDb.query("DELETE FROM users WHERE username = 'tl_agent'");
  });
});

// ------------------------------------------------------------
//  ⑤ Wiring guard
describe('🔌 trusted-IP fallback wiring', () => {
  it('auth.js — sendNewOtp() ရဲ့ error message မှာ provider internals မပါရ', () => {
    const src = readRouteSource('auth');
    // `OTP ပို့၍မရပါ: ${e.message}` — raw provider error ကို user ကို ပြနေတယ် (bug)
    assert.ok(!src.includes('OTP ပို့၍မရပါ: ${e.message}'),
      'raw provider error message မရောက်တော့ပါ — sanitize helper သုံးရမည်');
    assert.match(src, /function otpDeliveryError\(e, channel\)/);
    // အမှန် error ကို server log တွင်သာ ရေးရမည်
    assert.match(src, /\[otp\] \$\{channel\} delivery failed/);
  });

  it('auth.js — OTP fail အခါ trusted IP ကနေသာ fallback · အခြားက 400', () => {
    const src = readRouteSource('auth');
    // 2026-12-02 — auth/ ဖိုဒါ ခွဲပြီးနောက် shared.js သည် ဖိုဒါ တစ်ထပ် နက်သဖြင့် '../../lib/…'
    assert.match(src, /import \{ isTrustedRequestIp \} from '(?:\.\.\/)+lib\/trustedLoginIps\.js'/);
    assert.match(src, /const trusted = await isTrustedRequestIp\(req\)/);
    assert.match(src, /if \(!trusted\) return res\.status\(400\)\.json\(\{ \.\.\.authError\('otp_send_failed'\), detail: sent\.error \}\)/);
    // 2026-11-18 — `...pwFlag` (space ပါ စကားဝှက် အသိပေးချက်) ထပ်တိုးလာသဖြင့် အဆုံးကို မ တိတိကျကျ စစ်တော့
    assert.match(src, /return completeLogin\(req, res, user, \{ otp_bypassed: true, otp_bypass_reason: 'trusted_ip'/);
    // audit — fallback ဖြစ်ပါက မှတ်တမ်းမရောက်မိစေရ
    assert.match(src, /login_otp_bypass_trusted_ip/);
    assert.match(src, /login_otp_delivery_failed/);
  });

  it('trustedLoginIps.js — fail-closed + cache invalidation hook', () => {
    const src = read('src/lib/trustedLoginIps.js');
    assert.match(src, /if \(!list\.length\) return false;/);          // rule မရှိ → false
    assert.match(src, /return false;   \/\/ setting ဖတ်ခြင်း မအလုပ်လုပ်လျှင် လုံးဝ မယုံကြည် \(fail-closed\)/);
    assert.match(src, /export function clearTrustedIpCache\(\)/);
  });

  it('settings.js — `login_trusted_ips` default + save အခါ cache ရှင်း', () => {
    const src = read('src/routes/settings.js');
    assert.match(src, /login_trusted_ips: ''/);
    assert.match(src, /clearTrustedIpCache/);
    assert.match(src, /Object\.keys\(body\)\.includes\('login_trusted_ips'\)/);
  });

  it('SecurityTab.jsx (admin panel ခွဲထားသော ဖိုင်) — Trusted IP ကွက် UI ပါရမည် (OTP ဖွင့်ထားသည့်အခါသာ)', () => {
    // 2026-11-28 — AdminPanel (၂,၃၉၈ လိုင်း) ကို `pages/admin/panel/` ခွဲပြီး ဖြစ်သဖြင့် ကွက်သည် ဤဖိုင်တွင် ရှိသည်
    const js = clientRead('src/pages/admin/panel/SecurityTab.jsx');
    assert.match(js, /set\('login_trusted_ips', e\.target\.value\)/);
    assert.match(js, /Trusted IP/);
    assert.match(js, /form\.otp_enabled === '1' && \(\s*<div className="field" style=\{\{ gridColumn: '1 \/ -1' \}\}>\s*<label>🛡️/);
  });

  it('i18n — ကိုယ်ပိုင် key ၂ ခုလုံး lang-en + lang-zh တွင် ရှိရမည်', () => {
    // English dict က ၂ ပိုင်း (website · admin/portal) — 2026-11-17 ခွဲထားသည်
    const en = read('../client/src/context/lang-en.js') + read('../client/src/context/lang-en-admin.js');
    const zh = read('../client/src/context/lang-zh.js');
    for (const key of [
      'Trusted IP (OTP မပို့နိုင်သောအခါ အရေးကြီးဝင်ခွင့်ပြုသည့် network)',
      'ဗလာထားထားလျှင် ပိတ်ပါမည် (ပုံမှန်)။ ဤ IP/CIDR များမှ လာသည့် request တွေတွင်သာ OTP ပို့မှု မအောင်မြင်သည့်အခါ (Gmail App Password မှန်မမှန် · SMS credit ကုန်) စကားဝှက်ဖြင့် ဝင်နိုင်ပါမည် — အခြား IP များအတွက် OTP အကာအကွယ် ဆက်လက်ရှိပါမယ်။ ပုံစံ — `192.168.1.50` (တစ်ခုတည်း) · `192.168.1.0/24` (အတုန်း) · `127.0.0.1` · `*` (အားလုံး — ⚠️ မသုံးပါနှင့်)။',
    ]) {
      assert.ok(en.includes(`'${key}':`), `lang-en.js/lang-en-admin.js တွင် မရှိပါ — ${key.slice(0, 30)}`);
      assert.ok(zh.includes(`'${key}':`), `lang-zh.js တွင် မရှိပါ — ${key.slice(0, 30)}`);
    }
  });
});
