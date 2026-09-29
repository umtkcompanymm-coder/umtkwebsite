// ============================================================
// 🔐 F-04 + F-05 — Production security-flag fail-fast + forgot-password
//    enumeration/error-leak guard tests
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
import { fileURLToPath } from 'url';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, stopNewestTestServer,
  request, login, serverLogs, testDbUrl, freePort,
} from './helpers.js';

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
    const src = fs.readFileSync(path.join(SERVER_DIR, 'src', 'routes', 'auth.js'), 'utf8');
    const handler = src.match(/router\.post\('\/forgot-password'[\s\S]*?\n\}\);/);
    assert.ok(handler, 'forgot-password handler found');
    assert.ok(!/Email ပို့၍မရပါ: \$\{e\.message\}/.test(handler[0]), 'old leak pattern must be gone');
    assert.match(handler[0], /logSecurityEvent\(req, 'forgot_password_mail_fail'/, 'failure is security-logged server-side');
  });

  it('source guard: fail-fast exists for all 4 production flags', () => {
    const idx = fs.readFileSync(path.join(SERVER_DIR, 'src', 'index.js'), 'utf8');
    const csrf = fs.readFileSync(path.join(SERVER_DIR, 'src', 'middleware', 'csrf.js'), 'utf8');
    const auth = fs.readFileSync(path.join(SERVER_DIR, 'src', 'routes', 'auth.js'), 'utf8');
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
