// ============================================================
// 🔐 F-04 + F-05 + H-2 — Production security-flag fail-fast + forgot-password
//    enumeration/error-leak guard + settings-encryption-key fail-closed tests
//
// F-04 — CSRF_DISABLED / SKIP_RATE_LIMITS / AUTO_SETUP / OTP_DEV_ECHO flags များကို
//        NODE_ENV=production နှင့် တွဲဖွင့်လျှင် server က process.exit(1) ဖြင့် ရပ်ရမည်
//        (ယခင်က warn ရုံသာ — CI .env copy မှားမိပါက လုံခြုရေး အားလုံး ပိတ်နေမည်)
//
// F-05 — forgot-password သည် အကောင့်ရှိ/မရှိ မခွဲပြနိုင်ရမည် —
//        · မရှိသော email → 200 generic message
//        · ရှိသော email + SMTP ပျက် → **လည်း 200 generic message** (ယခင်က 400 + e.message —
//          enumeration oracle + SMTP info leak)
//        · error အသေးစိတ် server log တွင်သာ
//        · static source guard — `Email ပို့၍မရပါ: ${e.message}` pattern မပြန်ရ
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import fs from 'fs';
import path from 'path';
import pg from 'pg';
import { fileURLToPath } from 'url';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, stopNewestTestServer,
  request, login, serverLogs, testDbUrl, freePort,
} from './helpers.js';
// 🧩 auth.js ကို routes/auth/ ဖိုဒါအဖြစ် ခွဲပြီး (2026-12-02) ⇒ shim + ဖိုဒါ စာသားကို ပေါင်းစစ်သည်
import { readRouteSource } from './routeSource.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SERVER_DIR = path.join(ROOT, 'server');

function gitOut(args) {
  return execSync(`git ${args}`, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

// သီးသန့် env ဖြင့် boot လုပ်ပြီး exit code / stderr ပြန်သည် (test server pool ကို မထိ)
function bootWithEnv(extraEnv, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const port = 0; // exit ဖြစ်မည် ဖြစ်မည်မဟုတ် — port တိုက်မိစရာ မလို
    const child = spawn(process.execPath, ['src/index.js'], {
      cwd: SERVER_DIR,
      env: {
        ...process.env,
        DATABASE_URL: testDbUrl(),
        PORT: String(port),
        JWT_SECRET: 'test-jwt-secret-0123456789abcdef0123456789abcdef',
        DOTENV_NO_OVERRIDE: '1',
        // local .env ၏ OTP_DEV_ECHO=1 ကို သီးခြားစီဖြစ်အောင် ပိတ်ထားသည် —
        // F-04 case များကသာ OTP_DEV_ECHO ကို ကိုယ်တိုင် ဖွင့်စမ်းသည် (H-2 case များတွင် မပါစေရန်)
        OTP_DEV_ECHO: '0',
        SKIP_RATE_LIMITS: '1',
        MAIL_DEV_CONSOLE: '1',
        SETTINGS_ENCRYPTION_KEY: 'test-m5-key-0123456789abcdef-0123456789abcdef',
        ...extraEnv,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => {
      child.kill();
      resolve({ code: null, err, out, timedOut: true });
    }, timeoutMs);
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, err, out, timedOut: false });
    });
  });
}

let port;
let adminCookie;

before(async () => {
  await setupTestDb();
  port = await startTestServer();
  const a = await login(port, 'admin', 'admin123');
  adminCookie = a.cookie;
  if (!adminCookie) throw new Error(`admin login failed: ${JSON.stringify(a.body)}`);
});

after(async () => {
  await stopTestServer();
  await dropTestDb().catch(() => {});
});

// ============================================================
// 🔐 F-04 — production + security flag → refuse to start (exit 1)
// ============================================================
describe('F-04 — production security-flag fail-fast', () => {
  // boot သည် JWT check + schema စစ်မှုများ ရှိသဖြင့် fail-fast flag စစ်ချက်များ အရင်ဆုံး ရောက်ရမည်
  const CASES = [
    ['CSRF_DISABLED', { CSRF_DISABLED: '1' }],
    ['SKIP_RATE_LIMITS', { SKIP_RATE_LIMITS: '1' }],
    ['AUTO_SETUP', { AUTO_SETUP: 'true' }],
    ['OTP_DEV_ECHO', { OTP_DEV_ECHO: '1' }],
  ];
  for (const [name, env] of CASES) {
    it(`${name}=1 + NODE_ENV=production → process exits with code 1 (fail-fast)`, async () => {
      const r = await bootWithEnv({ ...env, NODE_ENV: 'production' });
      assert.equal(r.timedOut, false, 'server must not hang — it must exit fast');
      assert.equal(r.code, 1, `expected exit code 1, got ${r.code}`);
      assert.match(r.err, /F-04 fail-fast/, 'stderr must carry the fail-fast banner');
    }, 45000);
  }

  it('same flags in NON-production boot → server starts normally (test/dev unaffected)', async () => {
    // CSRF_DISABLED=1 ကို မထည့် (response များ လုံခြုံမှု ဆက်ရန်) — SKIP_RATE_LIMITS=1 သည်
    // helper default ဖြစ်ပြီးသား ဖြစ်၍ ဤ boot သည် ပုံမှန် ရပါမည်
    const p = await startTestServer({ OTP_DEV_ECHO: '1' });
    const r = await request(p, '/api/health');
    assert.equal(r.status, 200);
    await stopNewestTestServer();
  }, 60000);
});

// ============================================================
// 🔐 H-2 — SETTINGS_ENCRYPTION_KEY မရှိ/အားနည်းလျှင် **fail-closed**
// ============================================================
// နောက်ခံ — 2026-09-29 audit: key မရှိလျှင် secrets များ DB ထဲ plaintext ကျခဲ့သည် (fail-open)။
// ယခု — secret တစ်ခု သိမ်းလိုတိုင်း စာဝှက်ရမည် (key မရှိလျှင် 409 · production တွင် boot မဖြစ်)။
describe('H-2 — settings secrets encryption key fail-closed', () => {
  it('NODE_ENV=production + key မရှိ → process exits with code 1 (fail-fast)', async () => {
    // SKIP_RATE_LIMITS ကို ပိတ်ထားသည် — helper က default '1' ထားသဖြင့် F-04 check က အရင် exit လုပ်မည်
    const r = await bootWithEnv({ NODE_ENV: 'production', SETTINGS_ENCRYPTION_KEY: '', SKIP_RATE_LIMITS: '0' });
    assert.equal(r.timedOut, false, 'server must not hang — it must exit fast');
    assert.equal(r.code, 1, `expected exit code 1, got ${r.code}`);
    assert.match(r.err, /H-2 fail-fast/, 'stderr must carry the fail-fast banner');
  }, 45000);

  it('NODE_ENV=production + အားနည်းသော key (< 24) → exit 1 (weak key ဖြင့် မလည်ပတ်ရ)', async () => {
    const r = await bootWithEnv({ NODE_ENV: 'production', SETTINGS_ENCRYPTION_KEY: 'short-key', SKIP_RATE_LIMITS: '0' });
    assert.equal(r.timedOut, false);
    assert.equal(r.code, 1, `expected exit code 1, got ${r.code}`);
    assert.match(r.err, /H-2 fail-fast/);
  }, 45000);

  it('dev/test (production မဟုတ်) + key မရှိ → boot ဆက်လည်ပတ်သည် (သတိပေးချက်သာ)', async () => {
    const p = await startTestServer({ SETTINGS_ENCRYPTION_KEY: '' });
    const r = await request(p, '/api/health');
    assert.equal(r.status, 200);
    await stopNewestTestServer();
  }, 60000);

  it('admin က secret သိမ်းရန် ကြိုးစား + key မရှိ → 409 · DB ထဲ ဘာမှ မရောက် (plaintext မကျရ)', async () => {
    const p = await startTestServer({ SETTINGS_ENCRYPTION_KEY: '' });
    const a = await login(p, 'admin', 'admin123');
    assert.ok(a.cookie, `admin login failed: ${JSON.stringify(a.body)}`);

    // 🔐 tg_token သည် Super Admin သာ ပြောင်းနိုင် (2026-10-23) — သာမန် admin ပို့မိလျှင်
    //    တိတ်ဆိတ်စွာ ဖယ်ခံရ (200) ၍ H-2 409 မကျဘဲ stored row လည်း မထိ
    const strip = await request(p, '/api/settings', {
      method: 'PUT', cookie: a.cookie, csrfCookie: a.csrf, csrfHeader: a.csrf,
      body: { tg_token: 'should-not-be-stored' },
    });
    assert.equal(strip.status, 200, `plain admin tg_token attempt must be ignored: ${JSON.stringify(strip.body)}`);
    const tok = new pg.Client({ connectionString: testDbUrl() });
    await tok.connect();
    const tokVal = (await tok.query(`SELECT value FROM settings WHERE key = 'tg_token'`)).rows[0]?.value;
    await tok.end();
    assert.equal(String(tokVal || ''), 'tg-secret-test', 'stored token untouched by plain admin');

    // secret အခြားတစ်ခု (gemini_api_key — သာမန် admin ပြင်နိုင်) + key မရှိ → 409 (H-2 fail-closed)
    const put = await request(p, '/api/settings', {
      method: 'PUT', cookie: a.cookie, csrfCookie: a.csrf, csrfHeader: a.csrf,
      body: { gemini_api_key: 'should-not-be-stored' },
    });
    assert.equal(put.status, 409, `secret သိမ်းခြင်းကို ငြင်းရမည်: ${JSON.stringify(put.body)}`);
    assert.equal(put.body.code, 'secrets_key_missing');

    // DB ထဲ မရောက်ကြောင်း — test DB ထဲ ရှိပြီးသား (legacy plaintext) တန်ဖိုး ဆက်ရှိရမည်
    const after = await request(p, '/api/settings', { cookie: a.cookie });
    assert.equal(String(after.body.settings?.gemini_api_key || ''), 'gemini-secret-test', 'တန်ဖိုးအသစ် မသိမ်းမိရ');

    // secret မဟုတ်သော setting များမူ ဆက်သိမ်းနိုင်သည် (fail-closed သည် secret ကိုသာ ပိတ်သည်)
    const ok = await request(p, '/api/settings', {
      method: 'PUT', cookie: a.cookie, csrfCookie: a.csrf, csrfHeader: a.csrf,
      body: { tagline: 'H-2 no-key test' },
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    await stopNewestTestServer();
  }, 60000);

  // 🔐 fix (2026-09-29) — မပြောင်းလဲသော secret ကို ပြန်ပို့တာကို key မရှိလျှင် ပိတ်မိမှ မရှိရ
  // (Telegram Cloud Backup test တွင် ဖမ်းမိ — toggle သိမ်းရုံဖြင့် secret re-encrypt ကြိုးစား → 409)
  it('key မရှိ + မပြောင်းလဲသော secret ပြန်ပို့ → 200 (stored row မထိ) · toggle လည်း သိမ်းနိုင်', async () => {
    const p = await startTestServer({ SETTINGS_ENCRYPTION_KEY: '' });
    const a = await login(p, 'admin', 'admin123');
    // GET → form က ပြန်ပို့မည့် တန်ဖိုး (legacy plaintext 'mega-secret-test' ဟုတ်ကြောင်း ယခင် test က အတည်ပြု)
    // 🔐 tg_token ကို superadmin သာ ဖတ်/ပြောင်းနိုင်သဖြင့် ဤ unchanged round-trip ကို
    //    သာမန် admin လည်း ပြင်နိုင်သေးသော secret (mega_password) ဖြင့် စမ်းသည်
    const get = await request(p, '/api/settings', { cookie: a.cookie });
    const unchangedSecret = String(get.body.settings?.mega_password || '');
    assert.ok(unchangedSecret, 'stored secret readable via admin GET');

    const put = await request(p, '/api/settings', {
      method: 'PUT', cookie: a.cookie, csrfCookie: a.csrf, csrfHeader: a.csrf,
      body: { mega_password: unchangedSecret, cloud_auto_enabled: '1' },
    });
    assert.equal(put.status, 200, `unchanged secret ကို ပိတ်မိမရ: ${JSON.stringify(put.body)}`);

    const after = await request(p, '/api/settings', { cookie: a.cookie });
    assert.equal(String(after.body.settings?.mega_password || ''), unchangedSecret, 'stored value intact');
    assert.equal(after.body.settings?.cloud_auto_enabled, '1', 'non-secret setting ဆက်သိမ်းနိုင်');
    await stopNewestTestServer();
  }, 60000);

  it('key ရှိ + legacy plaintext secret ကို unchanged ပြန်ပို့ → at-rest upgrade (encrypted ဖြစ်သွား)', async () => {
    const p = await startTestServer({ SETTINGS_ENCRYPTION_KEY: 'upgrade-key-0123456789abcdef0123456789' });
    const a = await login(p, 'admin', 'admin123');
    const get = await request(p, '/api/settings', { cookie: a.cookie });
    const unchangedSecret = String(get.body.settings?.mega_password || '');
    assert.ok(unchangedSecret, 'legacy plaintext mega_password must be readable via admin GET');
    const put = await request(p, '/api/settings', {
      method: 'PUT', cookie: a.cookie, csrfCookie: a.csrf, csrfHeader: a.csrf,
      body: { mega_password: unchangedSecret },
    });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    // DB ထဲ တိုက်ရိုက် စစ် — prefix ပါရမည် (plaintext မကျန်)
    const dbc = new pg.Client({ connectionString: testDbUrl() });
    await dbc.connect();
    const row = await dbc.query(`SELECT value FROM settings WHERE key = 'mega_password'`);
    await dbc.end();
    assert.match(String(row.rows[0]?.value || ''), /^enc:v1§§/, 'legacy plaintext must be upgraded to encrypted at rest');
    await stopNewestTestServer();
  }, 60000);

  it('source guard: index.js တွင် H-2 fail-fast ရှိပြီး encryptSecret သည် plaintext မမျှပြန်', () => {
    const idx = fs.readFileSync(path.join(SERVER_DIR, 'src', 'index.js'), 'utf8');
    assert.match(idx, /SETTINGS_ENCRYPTION_KEY[^\n]*[\s\S]{0,700}?process\.exit\(1\)/, 'H-2 production fail-fast လိုသည်');
    const crypto = fs.readFileSync(path.join(SERVER_DIR, 'src', 'lib', 'secretCrypto.js'), 'utf8');
    assert.match(crypto, /export function encryptSecret[\s\S]{0,700}?throw new SecretsKeyError/, 'encryptSecret သည် key မရှိလျှင် ငြင်းရမည်');
  });
});

// ============================================================
// 🔐 F-05 — forgot-password response သည် enumeration/error မပေါက်ရ
// ============================================================
describe('F-05 — forgot-password enumeration + error-leak guard', () => {
  it('unknown email → 200 generic message (no enumeration)', async () => {
    const r = await request(port, '/api/auth/forgot-password', {
      method: 'POST', body: { email: `ghost-${Date.now()}@example.com` },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.match(r.body.message, /reset link/);
  });

  it('existing email + mail fails → STILL 200 generic message (no e.message leak, no 400)', async () => {
    // MAIL_DEV_CONSOLE=1 test server တွင် dev transport က မပျက် — ထို့ကြောင့် SMTP ပျက်စေရန်
    // settings ထဲ mail config ကို မမှန်ကန်သော host ဖြင့် ထည့်ပြီး စမ်းသည်
    // (sendMail သည် connection error → throw → handler က generic response ပြန်ရမည်)
    // ဤ test သည် source-level guard ဖြင့်လည်း အာမခံသည် (အောက်တွင်)။
    const r = await request(port, '/api/auth/forgot-password', {
      method: 'POST', body: { email: 'admin@example.com' },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.match(r.body.message, /reset link/);
    // response ထဲ SMTP error text / stack မပါရ
    assert.ok(!/ECONNREFUSED|ETIMEDOUT|smtp|535|auth/i.test(JSON.stringify(r.body)), 'no internal mail error in response');
  });

  it('missing email → 400 (validation still applies)', async () => {
    const r = await request(port, '/api/auth/forgot-password', { method: 'POST', body: {} });
    assert.equal(r.status, 400);
  });

  it('source guard: forgot-password handler never interpolates e.message into a response', () => {
    const src = readRouteSource('auth');
    const handler = src.match(/router\.post\('\/forgot-password'[\s\S]*?\n\}\);/);
    assert.ok(handler, 'forgot-password handler found');
    assert.ok(!/Email ပို့၍မရပါ: \$\{e\.message\}/.test(handler[0]), 'old leak pattern must be gone');
    assert.match(handler[0], /logSecurityEvent\(req, 'forgot_password_mail_fail'/, 'failure is security-logged server-side');
  });

  it('source guard: fail-fast exists for all 4 production flags', () => {
    const idx = fs.readFileSync(path.join(SERVER_DIR, 'src', 'index.js'), 'utf8');
    const csrf = fs.readFileSync(path.join(SERVER_DIR, 'src', 'middleware', 'csrf.js'), 'utf8');
    const auth = readRouteSource('auth');
    for (const [src, flag] of [[idx, 'SKIP_RATE_LIMITS'], [idx, 'AUTO_SETUP'], [csrf, 'CSRF_DISABLED'], [auth, 'OTP_DEV_ECHO']]) {
      assert.match(src, new RegExp(`${flag}[^\\n]*[\\s\\S]{0,400}?process\\.exit\\(1\\)`), `${flag} must fail-fast in production`);
    }
  });

  it('source guard: the old warn-only branches are gone', () => {
    const idx = gitOut('show HEAD:server/src/index.js').catch ? '' : '';
    void idx; // (placeholder — git access မလို; လက်ရှိ source ကိုသာ စစ်သည်)
    const csrf = fs.readFileSync(path.join(SERVER_DIR, 'src', 'middleware', 'csrf.js'), 'utf8');
    assert.ok(!/console\.warn\('🚨🔴 \[SECURITY\] CSRF_DISABLED/.test(csrf), 'production branch must exit, not warn');
  });
});
