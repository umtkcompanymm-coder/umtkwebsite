// ============================================================
//  API test helpers — node:test အတွက်
//  ⚠️ Production DB (realestate) ကို ဘယ်တော့မှ မထိပါ —
//     သီးခြား realestate_test DB ကို အသုံးပြုသည်
// ============================================================
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import bcrypt from 'bcryptjs';

dotenv.config(); // server/.env မှ DATABASE_URL ဖတ်ရန် (cwd = server/)

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.join(__dirname, '..');
const SCHEMA_PATH = path.join(SERVER_DIR, 'src', 'schema.sql');
const TEST_DB = 'realestate_test';

// ------------------------------------------------------------
// DB URLs
// ------------------------------------------------------------
function baseDbUrl() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL not set — copy server/.env.example to server/.env and edit it');
  return url;
}

export function testDbUrl() {
  const u = new URL(baseDbUrl());
  u.pathname = `/${TEST_DB}`;
  return u.toString();
}

function adminDbUrl() {
  const u = new URL(baseDbUrl());
  u.pathname = '/postgres'; // maintenance DB — database ဖန်တီးရန်
  return u.toString();
}

function sslOpt() {
  return process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false;
}

// ------------------------------------------------------------
// Test DB — အသစ် ဖန်တီး + schema + test users သွင်းခြင်း
// ------------------------------------------------------------
// ⚠️ ဤ test များသည် /postgres maintenance DB မှ realestate_test ဇယားကို ဖန်တီး/ဖျက်သည် —
//    local PostgreSQL (CREATE DATABASE ခွင့်ရှိသူ) လိုအပ်သည်။
//    Cloud DB (Neon/Supabase) ဆိုပါက CREATE DATABASE မရနိုင် → test မအောင်ပါ။
export async function setupTestDb() {
  const admin = new pg.Client({ connectionString: adminDbUrl(), ssl: sslOpt() });
  try {
    await admin.connect();
  } catch (e) {
    throw new Error(`Test DB မဖန်တီးနိုင် — local PostgreSQL (CREATE DATABASE ခွင့်ရှိသူ) လိုအပ်သည်။ (${e.message})`);
  }
  // ယခင် test run က ချန်ခဲ့လျှင် ဖျက် (WITH (FORCE) — lingering connections ပါ ပိတ်)
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  } catch {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB}`).catch(() => {});
  }
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();

  const db = new pg.Client({ connectionString: testDbUrl(), ssl: sslOpt() });
  await db.connect();
  const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
  await db.query(schema);

  // settings — OTP ပိတ် (login က token ချက်ချင်းပြန်) + code prefix တည်ငြိမ်စေရန်
  // + 🔐 C-1 regression: secrets များကို test DB တွင် ထည့်ထား — admin သာ မြင်ရမည်
  //   (non-admin က '' ဖြစ်နေလျှင်/ပျောက်နေလျှင် မှန်သည် · admin က တန်ဖိုးအစစ် ရမည်)
  await db.query(
    `INSERT INTO settings (key, value) VALUES
       ('otp_enabled','0'),('code_prefix','TEST'),('company_name','Test Co'),
       ('smtp_pass','smtp-secret-test'),('smtp_host','smtp.test.example'),('mail_api_key','mail-api-secret-test'),
       ('tg_token','tg-secret-test'),('mega_password','mega-secret-test'),
       ('gemini_api_key','gemini-secret-test'),('google_maps_api_key','maps-secret-test')
     ON CONFLICT (key) DO NOTHING`
  );

  // Yangon မြို့နယ်/ရပ်ကွက် နမူနာ — social-import parser ရဲ့ နေရာ ကိုက်စစ်မှု အတွက်
  // (locations ဇယားက အလွတ် ဖြစ်နေလျှင် parser က township/ward ထုတ်ပေးနိုင်စွမ်း စမ်းမရ)
  const locs = [
    ['ရန်ကုန်', 'တောင်ဒဂုံ', ''],
    ['ရန်ကုန်', 'ဒဂုံဆိပ်ကမ်း', ''],
    ['ရန်ကုန်', 'မြောက်ဒဂုံ', ''],
    ['ရန်ကုန်', 'အရှေ့ဒဂုံ', ''],
    ['ရန်ကုန်', 'အရှေ့ဒဂုံ', '(၂) ရပ်ကွက်'],
    ['ရန်ကုန်', 'ဒဂုံဆိပ်ကမ်း', '(၇၇) ရပ်ကွက်'],
    ['ရန်ကုန်', 'အရှေ့ဒဂုံ', '၁၃ ရပ်ကွက်'],
  ];
  for (const [region, township, ward] of locs) {
    await db.query(
      `INSERT INTO locations (region, township, ward) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
      [region, township, ward]
    );
  }

  // Test users:
  //  - admin          — role admin (အကုန်ခွင့်ပြု)
  //  - staff          — view/create/edit (ဖျက်ခွင့် မပါ)
  //  - staff_delete   — properties.delete ပေးထားသော်လည်း admin မဟုတ် → 403 ရမည် (admin-only rule)
  //  - noperm         — ခွင့်ပြုချက် လုံးဝမရှိ
  const users = [
    ['admin', 'admin123', 'Admin User', 'admin', []],
    ['staff', 'staff123', 'Staff User', 'staff', ['dashboard', 'properties.view', 'properties.create', 'properties.edit', 'map.view']],
    ['staff_delete', 'staffdel123', 'Staff Delete', 'staff', ['dashboard', 'properties.view', 'properties.delete']],
    ['noperm', 'noperm123', 'No Perm', 'staff', []],
  ];
  for (const [username, password, fullName, role, perms] of users) {
    const hash = bcrypt.hashSync(password, 10);
    await db.query(
      `INSERT INTO users (username, password_hash, full_name, role, permissions) VALUES ($1,$2,$3,$4,$5)`,
      [username, hash, fullName, role, perms]
    );
  }
  await db.end();
}

// Test DB ဖျက် — test ပြီးနောက် သန့်ရှင်းရေး
export async function dropTestDb() {
  const admin = new pg.Client({ connectionString: adminDbUrl(), ssl: sslOpt() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  } catch {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB}`).catch(() => {});
  }
  await admin.end();
}

// ------------------------------------------------------------
// Server — လွတ်နေသော port တွင် စတင်ခြင်း (child process)
// ------------------------------------------------------------
export function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

const children = [];
let logs = { out: '', err: '' };

// env = { KEY: value } — အပိုပေးလျှင် ထို env ဖြင့် server သီးခြားစတင်သည်
// (ဥပမာ MAX_UPLOAD_MB သေးသေးထား၍ file-size-limit စမ်းရန်)
export async function startTestServer(env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      DATABASE_URL: testDbUrl(),
      PORT: String(port),
      JWT_SECRET: 'test-jwt-secret-0123456789abcdef0123456789abcdef',
      DB_SSL: process.env.DB_SSL || 'false',
      // ⚠️ server/.env ၏ env-override ကို ပိတ်သည် — test သည် PORT/DATABASE_URL ကို
      // ရည်ရွယ်ချက်ရှိရှိ အစားထိုးသည် (မပိတ်လျှင် .env က realestate DB နှင့် port 3001 ကို
      // လွှမ်းမိုးမည် → test များ dev DB ကို ထိပြီး port လည်း တိုက်မိမည်)
      DOTENV_NO_OVERRIDE: '1',
      // test ထဲ rate limit / brute-force lock မဖြစ်စေရန် (request အရေအတွက် များသည်)
      SKIP_RATE_LIMITS: '1',
      // test ထဲ email မပို့ — console သို့ ရေးသည် (register OTP အတည်ပြုမှု စမ်းသပ်နိုင်ရန်)
      MAIL_DEV_CONSOLE: '1',
      // 🔐 M-5 — test server တွင် settings-secrets encryption ဖွင့်သည် (default key) —
      // encrypted-at-rest path အားလုံး စမ်းသပ်ရန် · seeded plaintext rows များက legacy
      // backward-compat path ကို အသုံးချသည် (decrypt passthrough)
      SETTINGS_ENCRYPTION_KEY: process.env.SETTINGS_ENCRYPTION_KEY || 'test-m5-key-0123456789abcdef-0123456789abcdef',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  if (children.length === 1) logs = { out: '', err: '' };
  child.stdout.on('data', (d) => { logs.out += d; });
  child.stderr.on('data', (d) => { logs.err += d; });

  // /api/health တုန့်ပြန်သည်အထိ စောင့် (max 45s) — boot တွင် brotli precompress (79 assets) +
  // PDF Chrome warm-up ပါသောကြောင့် loaded machine တွင် 20s+ ကြာနိုင်သည်
  const deadline = Date.now() + 45000;
  for (;;) {
    if (child.exitCode !== null) throw new Error(`Server exited early (${child.exitCode}): ${logs.err.slice(-500)}`);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.ok) break;
    } catch { /* not up yet */ }
    if (Date.now() > deadline) throw new Error(`Server did not start in time: ${logs.err.slice(-500)}`);
    await new Promise((r) => setTimeout(r, 300));
  }
  return port;
}

export async function stopTestServer() {
  const list = children.splice(0);
  for (const child of list) {
    if (child.exitCode !== null) continue;
    child.kill();
    await new Promise((resolve) => {
      child.once('exit', resolve);
      setTimeout(resolve, 3000);
    });
  }
}

// နောက်ဆုံးစတင်ထားသော server တစ်ခုတည်းကိုသာ ရပ်ရန်
// (ဥပမာ MAX_UPLOAD_MB သေးသေးဖြင့် သီးခြား server — ပင်မ server ကို မထိဘဲ)
export async function stopNewestTestServer() {
  const child = children.pop();
  if (!child || child.exitCode !== null) return;
  child.kill();
  await new Promise((resolve) => {
    child.once('exit', resolve);
    setTimeout(resolve, 3000);
  });
}

export function serverLogs() {
  return logs;
}

// ------------------------------------------------------------
// HTTP helper
// — JWT ကို httpOnly cookie (re_session) ဖြင့် ပေးပို့သည် —
//   Set-Cookie header မှ session cookie ကို ဖမ်း၍ Cookie: header အဖြစ် ပြန်ပို့သည်
// ------------------------------------------------------------
const SESSION_COOKIE = 're_session';
const CSRF_COOKIE = 're_csrf';

// Response ၏ Set-Cookie header များမှ သတ်မှတ် cookie တန်ဖိုး ထုတ်ယူ
// (Node ≥ 19.7 — undici fetch က getSetCookie() ထောက်ပံ့သည်)
export function cookieValueFrom(res, name) {
  const sc = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const c of sc) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    if (pair.slice(0, i).trim() === name) return pair.slice(i + 1).trim();
  }
  return null;
}

export function sessionCookieFrom(res) {
  return cookieValueFrom(res, SESSION_COOKIE);
}

export function csrfCookieFrom(res) {
  return cookieValueFrom(res, CSRF_COOKIE);
}

// multipart (FormData) ဖြင့် ဖိုင်တင်ရန် — Content-Type ကို fetch က boundary နှင့် ကိုယ်တိုင် ထားပေးသည်
// · cookie      — re_session (httpOnly session cookie) တန်ဖိုး
// · csrfCookie  — re_csrf (CSRF cookie) တန်ဖိုး — Cookie: header တွင် ထည့်ပို့သည်
// · csrfHeader  — X-CSRF-Token header တန်ဖိုး (double-submit: cookie နှင့် ကိုက်ရမည်)
// response များတွင် cookie (re_session) + csrf (re_csrf) — နှစ်ခုလုံး ပြန်ပေးသည်
export async function request(port, pathname, { method = 'GET', token, cookie, csrfCookie, csrfHeader, body, form, raw = false, headers: extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
  if (body) headers['Content-Type'] = 'application/json';
  // Bearer (script-style) သို့မဟုတ် session cookie — တစ်ခုခု ပို့သည်
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const cookies = [];
  if (cookie) cookies.push(`${SESSION_COOKIE}=${cookie}`);
  if (csrfCookie) cookies.push(`${CSRF_COOKIE}=${csrfCookie}`);
  if (cookies.length) headers['Cookie'] = cookies.join('; ');
  if (csrfHeader) headers['X-CSRF-Token'] = csrfHeader;
  const res = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method,
    headers,
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  const out = { status: res.status, cookie: sessionCookieFrom(res), csrf: csrfCookieFrom(res) };
  // binary (xlsx/pdf) response — raw buffer ပြန်ပေးသည်
  if (raw) {
    const buffer = Buffer.from(await res.arrayBuffer());
    return { ...out, body: buffer };
  }
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { ...out, body: json };
}

export async function login(port, username, password) {
  return request(port, '/api/auth/login', { method: 'POST', body: { username, password } });
}
