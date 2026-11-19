// ============================================================
//  Rate limiting — Redis (multi-instance) သို့မဟုတ် in-memory (single)
//  - rateLimit():    window အတွင်း request အရေအတွက် ကန့်သတ် (spam ကာကွယ်)
//  - trackFailures(): မအောင်မြင်သည့် ကြိုးစားမှုများ ရေတွက် → ကန့်သတ်ချက်ကျော်လျှင် lock
//  Storage ကို rateLimitStore.js မှ ယူသည် — REDIS_URL ထားလျှင် Redis (multi-instance
//  deployment တွင် instance များစွာကြား counter တစ်ပြေးညီ) · မထားလျှင် in-memory
// ============================================================
import { store } from './rateLimitStore.js';
import { AUTH_ERROR_MESSAGES } from './authErrors.js';

// 429 body ၏ စာသား — `code` ၏ မြန်မာမူရင်း (authErrors.js) ကို ယူသည်။
// ထို့ကြောင့် server စာသား = client i18n key = en/zh ဘာသာပြန် key — တစ်နေရာတည်း။
// `message` ပေးထားလျှင် (auth မဟုတ်သော route များ) ၎င်းက ဦးစားပေးသည်။
function limitText(code, message, fallback) {
  return message || AUTH_ERROR_MESSAGES[code] || fallback;
}

function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

// ---------------- အရေအတွက် ကန့်သတ် (per-IP/per-key) ----------------
// 🌐 `code` — client က ဘာသာပြန်ပြရန် (default: generic 'rate_limited') · စာသားကို
//    code မှ အလိုအလျောက် ယူသဖြင့် `message` ကို ထပ်ပေးစရာ မလိုပါ (auth route များ)
export function rateLimit({ windowMs = 10 * 60 * 1000, max = 6, keyPrefix = 'rl', message, code = 'rate_limited' } = {}) {
  return async (req, res, next) => {
    // test-only hook — globalThis.__skipRateLimits ရှိလျှင် မစစ်ဘဲ ကျော်သည် (test ထဲ rate limit ပိတ်ရန်)
    // request-time တွင် စစ်သည် — index.js သည် route module များ import ပြီးမှ flag ထားသောကြောင့်
    // factory-time စစ်ချက်သည် test server များတွင် အမြဲ false ဖြစ်နေတတ်သည်
    if (typeof globalThis !== 'undefined' && globalThis.__skipRateLimits) return next();
    const key = `${keyPrefix}:${clientIp(req)}`;
    const r = await store.hit(key, windowMs, max);
    if (!r.ok) {
      const retryAfter = Math.max(1, Math.ceil(r.retryAfterMs / 1000));
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({
        error: limitText(code, message, `လုပ်ဆောင်ချက် များလွန်းနေပါသည် — ${Math.ceil(retryAfter / 60)} မိနစ်အကြာတွင် ပြန်ကြိုးစားပါ`),
        code,
        retry_after_seconds: retryAfter,
      });
    }
    next();
  };
}

// ---------------- မအောင်မြင်သည့်ကြိုးစားမှု ခြေရာခံ (login brute-force ကာကွယ်) ----------------
// keyFn(req) → သော့ (ဥပမာ IP + username) · maxFailures ကျော်လျှင် windowMs ကြာ lock
export function trackFailures({ windowMs = 15 * 60 * 1000, maxFailures = 5, lockMs, lockMsForFailures, keyFn, message, code = 'rate_limited' } = {}) {
  const lockDuration = typeof lockMsForFailures === 'function'
    ? (failures) => Math.max(1000, Number(lockMsForFailures(failures)) || windowMs)
    : () => Math.max(1000, Number(lockMs) || windowMs);
  const keyFor = (req) => (keyFn ? keyFn(req) : clientIp(req));

  const middleware = async (req, res, next) => {
    // test-only hook — globalThis.__skipRateLimits ရှိလျှင် မစစ်ဘဲ ကျော်သည်
    if (typeof globalThis !== 'undefined' && globalThis.__skipRateLimits) return next();
    const key = keyFor(req);
    const lock = await store.isLocked(key);
    if (lock.locked) {
      const wait = Math.max(1, Math.ceil(lock.waitMs / 1000));
      res.set('Retry-After', String(wait));
      return res.status(429).json({
        error: limitText(code, message, `ကြိုးစားမှု များလွန်းသည် — ${Math.ceil(wait / 60)} မိနစ်အကြာတွင် ပြန်ကြိုးစားပါ`),
        code,
        retry_after_seconds: wait,
        attempts_left: 0,
        locked: true,
      });
    }
    req._rateKey = key;
    next();
  };

  // မအောင်မြင်မှု တစ်ကြိမ် မှတ် — ကန့်သတ်ချက် ကျော်လျှင် lock
  middleware.noteFailure = async (req) => {
    const key = req._rateKey || keyFor(req);
    const failures = Number(req._failureCount || 0) + 1;
    req._failureCount = failures;
    return store.noteFailure(key, windowMs, maxFailures, lockDuration(failures));
  };

  // အောင်မြင်ပါက ရေတွက်ချက် ရှင်းပစ်
  middleware.clearFailures = (req) => store.clear(req._rateKey || keyFor(req));

  // UI အတွက် — lock ရှိ/မရှိ + window အတွင်း မအောင်မြင်မှု အရေအတွက်
  middleware.maxFailures = maxFailures;
  middleware.isLocked = (req) => store.isLocked(req._rateKey || keyFor(req));
  middleware.failCount = (req) => store.failCount(req._rateKey || keyFor(req), windowMs);

  return middleware;
}
