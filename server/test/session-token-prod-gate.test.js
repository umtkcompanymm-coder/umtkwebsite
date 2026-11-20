// ============================================================
//  🔐 session-token production gate — OTP/2FA ကျော်သည့် session mint ကို ချုပ်
// ------------------------------------------------------------
//  `session-token.mjs` သည် password/OTP မ လိုဘဲ session ဖန်တီးသဖြင့် production တွင်
//  `--allow-prod` မ ပါလျှင် ငြင်းရမည် (exit 2) နှင့် ထုတ်/ငြင်း နှစ်ခုလုံးကို audit မှတ်ရမည်။
//  ဤ guard က ထို အာမခံချက်ကို static + spawn ဖြင့် စစ်သည် (DB မ လို — gate က query မတိုင်မီ ရပ်)။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SERVER_DIR = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT_PATH = fileURLToPath(new URL('../scripts/session-token.mjs', import.meta.url));
const SRC = readFileSync(SCRIPT_PATH, 'utf8');

/** `mint()` ၏ body (နောက် top-level function အထိ) */
function mintBody() {
  const at = SRC.indexOf('async function mint()');
  assert.ok(at > -1, 'mint() ကို ရှာမတွေ့ပါ');
  return SRC.slice(at, SRC.indexOf('\n(async () =>', at));
}

describe('session-token — production OTP/2FA bypass gate', () => {
  it('`--allow-prod` flag နှင့် prod လက္ခဏာ (NODE_ENV · cwd /opt/realestate) ရှိရမည်', () => {
    assert.match(SRC, /const ALLOW_PROD = argv\.includes\('--allow-prod'\)/);
    assert.match(SRC, /PROD_ENV_KEYS = \['NODE_ENV', 'APP_ENV', 'ENVIRONMENT'\]/);
    assert.match(SRC, /PROD_MARKERS = \['\/opt\/realestate', '\/var\/www'\]/);
  });

  it('production ဖြစ်ပြီး flag မ ပါလျှင် exit 2 ဖြင့် ငြင်းရမည်', () => {
    assert.match(SRC, /async function prodGate/);
    assert.match(SRC, /process\.exit\(2\)/);
    assert.match(SRC, /`--allow-prod` ထည့်ပါ/);
  });

  it('gate က mint ၏ အစတွင် — user query/jwt.sign မတိုင်မီ', () => {
    const body = mintBody();
    const gate = body.indexOf('await prodGate(');
    const select = body.indexOf('FROM users');
    const sign = body.indexOf('jwt.sign(');
    assert.ok(gate > -1, 'mint() က prodGate ကို ခေါ်ရမည်');
    assert.ok(gate < select, 'gate က user query မတိုင်မီ ဖြစ်ရမည် (မ ခွင့်ပြုလျှင် DB ပါ မ ထိ)');
    assert.ok(gate < sign, 'gate က jwt.sign မတိုင်မီ ဖြစ်ရမည်');
  });

  it('ထုတ်ခြင်း/ငြင်းခြင်း နှစ်ခုလုံးကို audit မှတ်ရမည်', () => {
    assert.match(SRC, /logActivity\([^)]*'session_token_denied'/);
    assert.match(SRC, /logActivity\([^)]*'session_token_mint'/);
    assert.match(mintBody(), /session_token_mint/);
    // audit တွင် prod bypass အချက် ပါရမည်
    assert.match(mintBody(), /allow_prod: ALLOW_PROD/);
    assert.match(mintBody(), /prod: gate\.prod/);
  });

  it('session row တွင် bypass ဖြင့် ထုတ်ကြောင်း မှတ်ရမည် (browser session နှင့် ခွဲမြင်ရ)', () => {
    assert.match(SRC, /session-token\.mjs\$\{gate\.prod \? ' · --allow-prod' : ''\}/);
  });

  it('token တန်ဖိုးကို screen/log တွင် မ ပြရ', () => {
    // console တွင် **တန်ဖိုး** မ ပါရ — `${token}` interpolation သို့မဟုတ် `, token` argument
    assert.ok(!/console\.(?:log|warn|error)\([^;\n]*\$\{token\}/.test(SRC), 'console တွင် ${token} မ ပါရ');
    assert.ok(!/console\.(?:log|warn|error)\([^;\n]*[,+]\s*token\b/.test(SRC), 'console တွင် token တိုက်ရိုက် မ ပါရ');
    assert.match(mintBody(), /token\.length/);
  });

  // spawn စမ်း — `.env` က NODE_ENV ကို လွှမ်းမိုးနေလျှင် (local dev) ဤ test ကို ကျော်
  const dotenvNodeEnv = (() => {
    try {
      const m = /^\s*NODE_ENV\s*=\s*(\S+)\s*$/m.exec(readFileSync(new URL('../.env', import.meta.url), 'utf8'));
      return m ? m[1] : null;
    } catch {
      return null;                       // .env မ ရှိ — process env သာ
    }
  })();

  it('တကယ် run လျှင် — production တွင် flag မ ပါဘဲ exit 2', { skip: dotenvNodeEnv && dotenvNodeEnv !== 'production' ? `server/.env က NODE_ENV=${dotenvNodeEnv} ဟု လွှမ်းမိုးသဖြင့် spawn စမ်း၍ မရ` : false }, () => {
    const r = spawnSync(process.execPath, [SCRIPT_PATH, '--username', 'admin', '--yes'], {
      cwd: SERVER_DIR,
      env: { ...process.env, NODE_ENV: 'production' },
      encoding: 'utf8',
      input: '',
      timeout: 30_000,
    });
    assert.equal(r.status, 2, `exit 2 မ ဟုတ် (status=${r.status})\nstderr:\n${r.stderr}`);
    assert.match(r.stderr, /--allow-prod/, 'ငြင်းသည့် message တွင် --allow-prod ပါရမည်');
    assert.match(r.stderr, /OTP\/2FA/, 'OTP/2FA ကျော်ကြောင်း ရှင်းပြရမည်');
  });
});
