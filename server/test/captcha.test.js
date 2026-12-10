// ============================================================
//  🛡️ R3 — Cloudflare Turnstile (register CAPTCHA) — lib/captcha.js unit test
// ------------------------------------------------------------
//  ဤ test က **key မလိုဘဲ** siteverify နှင့် ဆက်သွယ်မှု အပြုအမူကို စစ်သည်
//  (global.fetch ကို stub လုပ်သည်)။ Key မချိတ်ရသေးသည့် deploy များတွင်
//  gate ပိတ်ထားခြင်း (backward compatible) နှင့် key ချိတ်ပြီးနောက်
//  **fail-closed** အပြုအမူ (token မပါ / မမှန် / network ကျ) ကို ကာကွယ်သည်။
//
//  ⚠️ register route ၏ အဆုံးထိ flow (400 captcha_failed + security log) ကို
//     api.test.js က စစ်ပြီးသား — ဤဖိုင်က lib အလွှာကို သီးသန့် စစ်သည်။
// ============================================================
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const ENV_KEYS = ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY', 'VITE_TURNSTILE_SITE_KEY'];
const saved = {};
let seq = 0;

function setEnv(obj) {
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, obj);
}

/** module-level `cachedConfig` ရှိသဖြင့် case တိုင်း module အသစ် (query string = cache buster) */
async function freshCaptcha() {
  seq += 1;
  return import(`../src/lib/captcha.js?case=${seq}-${Date.now()}`);
}

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  delete globalThis.fetch;
});

describe('R3 — captcha gate ပိတ်ထားလျှင် (key မ ရှိ)', () => {
  it('captchaEnabled() false · captchaSiteKey() ဗလာ · verifyCaptcha() အမြဲ ok', async () => {
    setEnv({});
    const c = await freshCaptcha();
    assert.equal(c.captchaEnabled(), false);
    assert.equal(c.captchaSiteKey(), '');
    // token မပါသည်ပင် ok — key မချိတ်ရသေးသော deploy သည် ယခင်အတိုင်း အလုပ်လုပ်ရမည်
    assert.deepEqual(await c.verifyCaptcha(''), { ok: true });
    assert.deepEqual(await c.verifyCaptcha(undefined), { ok: true });
  });

  it('site key သာ ရှိ · secret မ ရှိ → gate ပိတ် (တစ်ခုတည်း မလုံလောက်)', async () => {
    setEnv({ TURNSTILE_SITE_KEY: 'site-only' });
    const c = await freshCaptcha();
    assert.equal(c.captchaEnabled(), false);
  });

  it('VITE_ site key ကို fallback အဖြစ် သုံးသည် (client build key တစ်ခုတည်းသာ ရှိလျှင်)', async () => {
    setEnv({ VITE_TURNSTILE_SITE_KEY: 'vite-site', TURNSTILE_SECRET_KEY: 'secret' });
    const c = await freshCaptcha();
    assert.equal(c.captchaEnabled(), true);
    assert.equal(c.captchaSiteKey(), 'vite-site');
  });
});

describe('R3 — key ချိတ်ပြီး · siteverify (fetch stub)', () => {
  beforeEach(() => setEnv({ TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET_KEY: 'secret-key' }));

  it('token မပါ → { ok:false, reason:"missing" } · fetch မ ခေါ်ရ', async () => {
    let called = 0;
    globalThis.fetch = async () => { called++; throw new Error('should not be called'); };
    const c = await freshCaptcha();
    assert.deepEqual(await c.verifyCaptcha('   '), { ok: false, reason: 'missing' });
    assert.equal(called, 0, 'token မရှိလျှင် siteverify ကို မ ခေါ်ရ');
  });

  it('siteverify success → ok · secret/response/remoteip ပါသည် · timeout signal ပါ', async () => {
    let captured = null;
    globalThis.fetch = async (url, opts) => {
      captured = { url, opts };
      return { ok: true, json: async () => ({ success: true }) };
    };
    const c = await freshCaptcha();
    assert.deepEqual(await c.verifyCaptcha('tok-123', '1.2.3.4'), { ok: true });
    assert.equal(captured.url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    assert.equal(captured.opts.method, 'POST');
    assert.ok(captured.opts.signal, 'AbortSignal.timeout ဖြင့် hang မ ဖြစ်စေရ');
    const body = String(captured.opts.body);
    assert.match(body, /secret=secret-key/);
    assert.match(body, /response=tok-123/);
    assert.match(body, /remoteip=1\.2\.3\.4/);
  });

  it('siteverify success:false → ok:false · error-codes ပြန်သည်', async () => {
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ success: false, 'error-codes': ['invalid-input-response'] }) });
    const c = await freshCaptcha();
    const r = await c.verifyCaptcha('tok');
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'invalid');
    assert.deepEqual(r.codes, ['invalid-input-response']);
  });

  it('siteverify HTTP 500 → ok:false (fail-closed)', async () => {
    globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
    const c = await freshCaptcha();
    const r = await c.verifyCaptcha('tok');
    assert.equal(r.ok, false);
    assert.match(r.reason, /siteverify HTTP 500/);
  });

  it('network ကျ / timeout → ok:false (bot က network အားကိုး၍ မ ကျော်နိုင်ရ)', async () => {
    globalThis.fetch = async () => { throw new Error('ETIMEDOUT'); };
    const c = await freshCaptcha();
    const r = await c.verifyCaptcha('tok');
    assert.equal(r.ok, false);
    assert.match(r.reason, /^network: /);
  });
});
