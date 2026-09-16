// ============================================================
//  .env override tests — server/src/lib/loadEnv.js
//
//  dotenv ၏ မူလအမူအကျင့်က "ရှိပြီးသား process env ကို မလွှမ်းမိုး" ဖြစ်သည် — ထို့ကြောင့်
//  စက်ပတ်ဝန်းကျင်တွင် PORT=0 ကျန်နေလျှင် API က random port ပေါ် တက်၍ Vite proxy
//  (localhost:3001) နှင့် မကိုက်ပဲ browser မှ API request အားလုံး 500 ဖြစ်သည် (တိတ်တဆိတ်)။
//
//  ဤ test သည် loader ကို child process တွင် တိုက်ရိုက် run ကြည့်သည် — DB/network မလိုပါ။
//  ⚠️ server/.env (တကယ့်ဖိုင်) ကို မထိ — ခေတ္တ .env ဖိုင်များကို os.tmpdir() တွင် ရေးသည်။
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SERVER_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOADER_URL = pathToFileURL(path.join(SERVER_DIR, 'src', 'lib', 'loadEnv.js')).href;

/**
 * loader ကို child process တွင် run — process env နှင့် log ကို ကြည့်ရန်
 * @param {{ file?: string|null, processEnv?: object, calls?: number }} opts
 */
function runLoader({ file = null, processEnv = {}, calls = 1 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loadenv-test-'));
  const envFile = path.join(dir, '.env');
  if (file !== null) fs.writeFileSync(envFile, file);

  const callCode = 'm.loadServerEnv({ path: process.env.TEST_ENV_FILE });';
  const code = `
    const m = await import(${JSON.stringify(LOADER_URL)});
    ${callCode.repeat(calls)}
    console.log('RESULT ' + JSON.stringify({
      PORT: process.env.PORT ?? null,
      DATABASE_URL: process.env.DATABASE_URL ?? null,
      JWT_SECRET: process.env.JWT_SECRET ?? null,
      OTHER: process.env.OTHER_VAR ?? null,
    }));
  `;

  // ပေးထားသော env သာ — စက်၏ ကျန်တန်ဖိုးများ တိုက်ရိုက် မပါစေရန် (deterministic)
  const childEnv = {
    TEST_ENV_FILE: envFile,
    PATH: process.env.PATH || '',
    SystemRoot: process.env.SystemRoot || '',
    TEMP: process.env.TEMP || '',
    TMP: process.env.TMP || '',
    ...processEnv,
  };

  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: SERVER_DIR,
    env: childEnv,
    encoding: 'utf8',
    timeout: 30000,
  });
  fs.rmSync(dir, { recursive: true, force: true });

  const result = (r.stdout || '').split('\n').find((l) => l.startsWith('RESULT '));
  return {
    status: r.status,
    stderr: r.stderr || '',
    stdout: r.stdout || '',
    env: result ? JSON.parse(result.slice('RESULT '.length)) : null,
  };
}

test('.env က process env ကို လွှမ်းမိုးသည် + သတိပေးချက် ထုတ်သည် (PORT)', () => {
  const r = runLoader({
    file: 'PORT=3001\nCOMPANY=UMTK\n',
    processEnv: { PORT: '0' }, // desktop app/shell က ကျန်ခဲ့သော တန်ဖိုး
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.env.PORT, '3001', 'PORT က .env တန်ဖိုး ဖြစ်ရမည် (0 မဟုတ်)');
  assert.match(r.stderr, /\[env\]/, 'လွှမ်းမိုးမှုကို သတိပေးရမည်');
  assert.match(r.stderr, /PORT: process "0" → \.env "3001"/, 'မည်သည့်တန်ဖိုးက မည်သည့်တန်ဖိုးကို လွှမ်းမိုးလဲ ရှင်းရမည်');
});

test('တူညီသော တန်ဖိုးဖြစ်လျှင် warning မထုတ်', () => {
  const r = runLoader({ file: 'PORT=3001\n', processEnv: { PORT: '3001' } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.env.PORT, '3001');
  assert.doesNotMatch(r.stderr, /\[env\]/, 'မပြောင်းလဲလျှင် warning မလိုပါ');
});

test('လျှို့ဝှက်တန်ဖိုးများကို log တွင် ဖုံးထားသည် (DATABASE_URL / JWT_SECRET)', () => {
  const r = runLoader({
    file: 'DATABASE_URL=postgres://user:secretpw@db.example.com:5432/realestate\nJWT_SECRET=file-secret-value-0123456789abcdef\n',
    processEnv: { DATABASE_URL: 'postgres://user:envpw@localhost:5432/other', JWT_SECRET: 'env-secret-value' },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.env.DATABASE_URL, 'postgres://user:secretpw@db.example.com:5432/realestate', '.env က လွှမ်းမိုးရမည်');
  assert.match(r.stderr, /DATABASE_URL/, 'မည်သည့် key လွှမ်းမိုးလဲ ဖော်ပြရမည်');
  assert.doesNotMatch(r.stderr, /secretpw/, 'password သည် log တွင် မပေါ်ရ');
  assert.doesNotMatch(r.stderr, /envpw/, 'env ထဲက password လည်း မပေါ်ရ');
  assert.doesNotMatch(r.stderr, /file-secret-value-0123456789abcdef|env-secret-value/, 'secret တန်ဖိုး မပေါ်ရ');
});

test('DOTENV_NO_OVERRIDE=1 — platform env က ဦးစားပေး (opt-out)', () => {
  const r = runLoader({
    file: 'PORT=3001\n',
    processEnv: { PORT: '10000', DOTENV_NO_OVERRIDE: '1' }, // Render/Heroku ကဲ့သို့
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.env.PORT, '10000', 'opt-out လျှင် platform တန်ဖိုး ကျန်ရမည်');
  assert.doesNotMatch(r.stderr, /\[env\]/, 'opt-out လျှင် override warning မထုတ်ရ (တိတ်ဆိတ်စွာ လိုက်နာသည်)');
});

test('.env ဖိုင် မရှိလျှင် မပျက်စီး — env မပြောင်း', () => {
  const r = runLoader({ file: null, processEnv: { PORT: '0' } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.env.PORT, '0', 'ဖိုင်မရှိလျှင် process env အတိုင်း ကျန်ရမည်');
  assert.doesNotMatch(r.stderr, /\[env\]/);
});

test('idempotent — နှစ်ကြိမ် ခေါ်လည်း warning တစ်ကြိမ်သာ', () => {
  const r = runLoader({ file: 'PORT=3001\n', processEnv: { PORT: '0' }, calls: 2 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.env.PORT, '3001');
  assert.equal((r.stderr.match(/\[env\]/g) || []).length, 1, 'warning ထပ်မထုတ်ရ');
});
