// ============================================================
//  🌐 Auth error codes — server ↔ client i18n (cross-file guard)
// ------------------------------------------------------------
//  Server က error တိုင်းတွင် `code` ပါသည် (lib/authErrors.js · lib/rateLimit.js)။
//  Client က ထို code ကို `SERVER_ERROR_KEYS` (code → မြန်မာမူရင်း key) ဖြင့်
//  `t()` ဘာသာပြန်ပြသည်။ ဤ test က ဖိုင် ၄ ခုကို တိုက်စစ်သည် —
//  code အသစ် ထည့်ပြီး မြေပုံ/ဘာသာပြန် မ ဖြည့်လျှင် ချက်ချင်း သိရမည်။
//
//  ဖိုင်များကို **import** လုပ်သည် (စာသား ဖြတ်ရှာခြင်း မ လုပ်) —
//  dict တည်ဆောက်ပုံ/indentation ပြောင်းလျှင်လည် test မ ကျိုးရ။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readRouteSource } from './routeSource.js';
import { AUTH_ERROR_MESSAGES, LOCKED_CODE } from '../src/lib/authErrors.js';
import { SERVER_ERROR_KEYS } from '../../client/src/lib/serverMessages.js';
import EN from '../../client/src/context/lang-en.js';
import ZH from '../../client/src/context/lang-zh.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
// 2026-12-02 — auth.js ကို routes/auth/ ဖိုဒါ အဖြစ် ခွဲထုတ်သဖြင့် ဖိုင်အားလုံး ပေါင်းဖတ်သည်
// (စစ်ချက် အားလုံး မူလအတိုင်း — အနည်းအကျဉ်း မ လျော့)
const AUTH_ROUTE = readRouteSource('auth');
const RATE_LIMIT_SRC = read('server/src/lib/rateLimit.js');

const CODES = Object.keys(AUTH_ERROR_MESSAGES);
const MYANMAR = /[\u1000-\u109F]/;

/** rateLimit({…}) / trackFailures({…}) ခေါ်တိုင်း၏ စာသား (call အဆုံး `});` အထိ) */
function limiterCalls() {
  const out = [];
  for (const marker of ['rateLimit({', 'trackFailures({']) {
    for (let i = AUTH_ROUTE.indexOf(marker); i > -1; i = AUTH_ROUTE.indexOf(marker, i + 1)) {
      out.push(AUTH_ROUTE.slice(i, AUTH_ROUTE.indexOf('});', i) + 3));
    }
  }
  return out;
}

describe('auth error codes — server', () => {
  it('code တိုင်းတွင် မြန်မာ မူရင်း စာသား ရှိရမည်', () => {
    assert.ok(CODES.length >= 14, 'code အနည်းဆုံး ၁၄ ခု (ယခု ' + CODES.length + ')');
    for (const code of CODES) assert.match(AUTH_ERROR_MESSAGES[code], MYANMAR, code + ' — မြန်မာစာသား မ ဟုတ်');
  });

  it('lock code များသည် AUTH_ERROR_MESSAGES ထဲ တကယ် ရှိရမည်', () => {
    for (const c of Object.values(LOCKED_CODE)) assert.ok(AUTH_ERROR_MESSAGES[c], c + ' — စာသား မ ရှိ');
    assert.ok(AUTH_ROUTE.includes('authError(LOCKED_CODE[code]'), 'lock branch က lock code ပြန်ရမည်');
  });

  it('rateLimit/trackFailures တိုင်းတွင် code ပါရမည် · စာသားကို ထပ် မ ပေးရ', () => {
    const calls = limiterCalls();
    assert.ok(calls.length >= 8, 'rate-limit တည်နေရာ ရှာမ တွေ့ (' + calls.length + ')');
    for (const chunk of calls) {
      const code = (chunk.match(/code: '([a-z_]+)'/) || [])[1];
      assert.ok(code, 'code မပါသော limiter: ' + chunk.slice(0, 60));
      // code မရှိသော/စာလုံးမှားသော code သည် client တွင် မြန်မာစာအတိုင်း ကျန်ခဲ့မည်
      assert.ok(AUTH_ERROR_MESSAGES[code], code + ' — AUTH_ERROR_MESSAGES ထဲ မ ရှိ');
      // စာသားကို authErrors.js တစ်နေရာတည်းမှ ယူသည် — route ထဲ ထပ် မရေးရ
      assert.ok(!chunk.includes("message: '"), code + ' — စာသား ထပ် ပေးနေသည်');
    }
  });

  it('rateLimit.js — default code နှင့် 429 body နှစ်ခုလုံးတွင် code ပါရမည်', () => {
    assert.ok(RATE_LIMIT_SRC.includes("code = 'rate_limited'"), 'default code မ ရှိ');
    assert.equal((RATE_LIMIT_SRC.match(/\n\s*code,\n/g) || []).length, 2, '429 body နှစ်ခုလုံးတွင် code ပါရမည်');
    assert.ok(RATE_LIMIT_SRC.includes('limitText(code, message'), 'code မှ စာသား ယူသည့် limitText မ တွေ့');
  });
});

describe('auth error codes — client (i18n)', () => {
  it('server code တိုင်းအတွက် client map ရှိရမည်', () => {
    assert.deepEqual(CODES.filter((c) => !SERVER_ERROR_KEYS[c]), [], 'SERVER_ERROR_KEYS လွတ်');
  });

  it('client map က server မူရင်းစာသားကိုပင် key အဖြစ် သုံးရမည်', () => {
    assert.deepEqual(CODES.filter((c) => SERVER_ERROR_KEYS[c] !== AUTH_ERROR_MESSAGES[c]), [], 'key မကိုက်');
  });

  it('key တိုင်း lang-en.js တွင် ရှိရမည်', () => {
    assert.deepEqual(Object.values(SERVER_ERROR_KEYS).filter((k) => !(k in EN)), [], 'lang-en လွတ်');
  });

  it('key တိုင်း lang-zh.js တွင် ရှိရမည်', () => {
    assert.deepEqual(Object.values(SERVER_ERROR_KEYS).filter((k) => !(k in ZH)), [], 'lang-zh လွတ်');
  });

  it('Login screen သည် serverErrorText ဖြင့် ဘာသာပြန်ပြရမည်', () => {
    assert.ok(read('client/src/pages/Login.jsx').includes('setError(serverErrorText(err, t))'));
  });
});
