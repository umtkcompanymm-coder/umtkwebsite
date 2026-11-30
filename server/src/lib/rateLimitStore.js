// ============================================================
//  Rate-limit store — Redis (multi-instance) + in-memory fallback
// ------------------------------------------------------------
//  Single-instance / local dev  → REDIS_URL မထားလျှင် in-memory (အရင်အတိုင်း)
//  Multi-instance deploy (VPS scaling) → REDIS_URL ထားလျှင် Redis
//  သုံးသည် — instance တစ်ခုစီ၏ counter များ တစ်နေရာတည်းတွင် စုပြီး
//  limit ကို cluster တစ်ခုလုံးတွင် တစ်ပြေးညီ ကျင့်သုံးနိုင်သည်။
//
//  Redis ချိတ်မရလျှင် fail-open (request ကို မပိတ်) — rate limit သည်
//  ကာကွယ်ရေး သဘောသာ ဖြစ်၍ Redis ကျသွားချိန်တွင် app အသုံးပြုမှုကို
//  မထိခိုက်စေရန် (error ကို log လုပ်သည်)။
// ============================================================
import Redis from 'ioredis';
// ESM import hoisting ကြောင့် index.js ၏ load မပြေးမီ module တန်ဖိုးများ ဖတ်နိုင်သည် —
// .env မှ REDIS_URL ရရှိရန် ဤ module ကိုယ်တိုင် load လုပ်သည် (db.js နှင့် တူ · idempotent)
import { loadServerEnv } from './loadEnv.js';

loadServerEnv();

const REDIS_URL = process.env.REDIS_URL || '';

// 🔴 Boot ကို ဆွဲမ ထားစေရ — Redis host မရ / DNS ဆွဲထားလျှင် `ensureRedis()` သည်
// socket connect timeout အထိ စောင့်နိုင်သည် (ioredis default 10s)။ `await warmRateLimitStore()`
// သည် `app.listen` မတိုင်မီ ရှိသဖြင့် ထို အချိန်တစ်ခုလုံး **site လုံးဝ မ တက်** ဖြစ်သည်။
// ထို့ကြောင့် ကြိုသတ်မှတ်ချိန် (default 2s) ဖြင့် ဖြတ်ပြီး memory backend ဖြင့် ဆက်သည်။
// REDIS_URL မထားလျှင် ဤတန်ဖိုးကို လုံးဝ မ သုံးပါ။
export const REDIS_CONNECT_TIMEOUT_MS = (() => {
  const v = Number(process.env.RATE_LIMIT_REDIS_TIMEOUT_MS);
  return Number.isFinite(v) && v >= 100 ? Math.min(30_000, Math.floor(v)) : 2000;
})();

// ချိတ်မရပြီးနောက် ချက်ချင်း ထပ်မစမ်းရ — request တိုင်း 2s စောင့်မိပြီး API နှေးမသွားစေရ
const REDIS_RETRY_COOLDOWN_MS = 30_000;
let nextConnectAttemptAt = 0;

let client = null;
let connectPromise = null;
let backend = 'memory'; // 'memory' | 'redis'

/**
 * Promise တစ်ခုကို ms အတွင်း မပြီးလျှင် reject လုပ်သည် (timer ကို unref — process မ ဆွဲထား)။
 * Redis connect ကဲ့သို့ network ချိတ်ဆက်မှုတွင် kernel/DNS အဆင့် ဆွဲထားနိုင်သဖြင့်
 * ioredis ၏ `connectTimeout` တစ်ခုတည်းကို မမှီခိုဘဲ wall-clock အလိုက် ဖြတ်သည်။
 * @param {Promise} promise
 * @param {number} ms
 * @param {string} [label]
 */
export function withConnectTimeout(promise, ms, label = 'redis') {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} connect timeout (${ms}ms)`)), ms);
    timer.unref?.();
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

export function rateLimitBackend() {
  return backend;
}

// အခြား module များ (public cache · IP ban cache) အတွက် တူညီသော Redis client။
// REDIS_URL မရှိ / ချိတ်မရလျှင် `null` ⇒ ထို module များ in-memory ဖြင့် ဆက်သည်။
export async function getRedisClient() {
  return ensureRedis();
}

// 🔴 boot ချိန်တွင် Redis ကို ကြိုချိတ်ရန် — ချိတ်ခြင်းသည် lazy ဖြစ်သဖြင့်
// (ပထမဆုံး rate-limit request မှ ချိတ်သည်) traffic မတိုင်မီ /api/health က
// 'memory' ပြနေတတ်သည် — ops က deploy/restart ပြီးချင်း မှားဖတ်နိုင်သည်။
// ချိတ်မရလျှင် ensureRedis() ကိုယ်တိုင် catch လုပ်ပြီး memory backend ဖြင့်
// ဆက်လုပ်သည် (fail-open) — ဤ function က error မ ပစ်ပါ။
export async function warmRateLimitStore() {
  // ensureRedis() ကိုယ်တိုင် timeout + catch ရှိသဖြင့် ဤနေရာတွင် ဘယ်တော့မှ မ စောင့်ရပါ
  // (အများဆုံး REDIS_CONNECT_TIMEOUT_MS သာ) — မ ရလျှင် memory backend ဖြင့် ဆက်သည်။
  await ensureRedis().catch(() => null);
}

// Redis client ကို ပထမဆုံး အသုံးပြုချိန်တွင် ချိတ်သည် (lazy) — REDIS_URL မထားလျှင်
// Redis လုံးဝ မချိတ်ဘဲ in-memory သာ သုံးသည်။
async function ensureRedis() {
  if (!REDIS_URL) return null;
  if (client) return client;
  // မကြာသေးမီ ကျခဲ့လျှင် ထပ်မ စမ်းရ — request တိုင်း timeout အထိ စောင့်မိလျှင် API နှေးမည်
  if (Date.now() < nextConnectAttemptAt) return null;
  if (!connectPromise) {
    connectPromise = (async () => {
      let cRef = null;
      try {
        const c = new Redis(REDIS_URL, {
          lazyConnect: true,
          // socket အဆင့် timeout — wall-clock timeout နှင့် တွဲသုံးသည်
          connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
          // Redis ကျသွားလျှင် queue ထဲတွင် မည်မျှကြာ ထိုင်စောင့်နေမည့်အစား ချက်ချင်း error → fail-open
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
          retryStrategy: () => null, // auto-reconnect loop မလုပ်ဘဲ boot ချိန်တွင် တစ်ခါသာ စမ်းသည်
        });
        c.on('error', (e) => console.error('[rate-limit] redis error:', e.message));
        cRef = c;
        await withConnectTimeout(c.connect(), REDIS_CONNECT_TIMEOUT_MS);
        client = c;
        backend = 'redis';
        console.log('[rate-limit] Redis backend active — multi-instance ready');
      } catch (e) {
        client = null;
        // timeout ဖြင့် ပြတ်ထားသော client ကို ပိတ် — socket/timer ကျန်မနေစေရ
        try { cRef?.disconnect(); } catch {}
        nextConnectAttemptAt = Date.now() + REDIS_RETRY_COOLDOWN_MS;
        console.error(
          `[rate-limit] Redis connect failed — using in-memory (single-instance), next retry in ${Math.round(REDIS_RETRY_COOLDOWN_MS / 1000)}s:`,
          e.message
        );
      } finally {
        connectPromise = null;
      }
    })();
  }
  await connectPromise;
  return client;
}

// Redis op error ဖြစ်လျှင် တစ်ကြိမ်သာ log (spam မဖြစ်ရန်) — fail-open
let lastErrLog = 0;
function logOpError(e) {
  const now = Date.now();
  if (now - lastErrLog > 60_000) {
    lastErrLog = now;
    console.error('[rate-limit] redis op failed — fail-open:', e.message);
  }
}

const rand = () => Math.random().toString(36).slice(2, 10);

// sliding-window hit — atomic (Lua) — ZADD timestamp + prune + count
const HIT_SCRIPT = `
local key, now, window, max = KEYS[1], tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
if redis.call('ZCARD', key) >= max then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry = window - (now - tonumber(oldest[2]))
  if retry < 1 then retry = 1 end
  return {0, retry}
end
redis.call('ZADD', key, now, now .. ':' .. ARGV[4])
redis.call('PEXPIRE', key, window)
return {1, 0}
`;

// failure + lock — atomic (Lua) — ကန့်သတ်ချက် ကျော်လျှင် lock key ထားပြီး fails ရှင်း
const FAIL_SCRIPT = `
local fkey, lkey, now, window, max, lockMs = KEYS[1], KEYS[2], tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3]), tonumber(ARGV[4])
redis.call('ZREMRANGEBYSCORE', fkey, 0, now - window)
redis.call('ZADD', fkey, now, now .. ':' .. ARGV[5])
redis.call('PEXPIRE', fkey, window)
if redis.call('ZCARD', fkey) >= max then
  redis.call('SET', lkey, now + lockMs, 'PX', lockMs)
  redis.call('DEL', fkey)
  return 1
end
return 0
`;

// ---------------- In-memory backend (single-instance fallback) ----------------
const memBuckets = new Map(); // key → [timestamps]
const memFails = new Map();   // key → { fails: [timestamps], lockedUntil, lockMs }

// window-based prune ကို op တစ်ခုချင်းစီအတွင်း (hit/noteFailure တွင် windowMs နှင့်အတူ) လုပ်သည် —
// ဤ interval သည် အကုန်ရှင်းပြီး (empty) ဖြစ်သွားသော bucket/entry များကိုသာ ဖယ်ရှားသည်
setInterval(() => {
  for (const [k, times] of memBuckets) {
    if (!times.length) memBuckets.delete(k);
  }
  for (const [k, e] of memFails) {
    if (!e.fails.length && e.lockedUntil <= Date.now()) memFails.delete(k);
  }
}, 60 * 1000).unref?.();

const memory = {
  async hit(key, windowMs, max) {
    const now = Date.now();
    const times = (memBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (times.length >= max) {
      return { ok: false, retryAfterMs: Math.max(1, windowMs - (now - times[0])) };
    }
    times.push(now);
    memBuckets.set(key, times);
    return { ok: true };
  },
  async isLocked(key) {
    const e = memFails.get(key);
    if (!e) return { locked: false };
    // cleanup ကို interval ကသာ လုပ်သည် — ဤနေရာတွင် entry မဖျက် (fail counter မပျောက်စေရန်)
    const wait = e.lockedUntil - Date.now();
    return wait > 0 ? { locked: true, waitMs: wait } : { locked: false };
  },
  async noteFailure(key, windowMs, maxFailures, lockMs = windowMs) {
    const now = Date.now();
    let e = memFails.get(key);
    if (!e) { e = { fails: [], lockedUntil: 0 }; memFails.set(key, e); }
    e.fails = e.fails.filter((t) => now - t < windowMs);
    e.fails.push(now);
    if (e.fails.length >= maxFailures) {
      e.lockedUntil = now + lockMs;
      e.fails = [];
    }
  },
  async clear(key) {
    memFails.delete(key);
  },
  async failCount(key, windowMs) {
    const e = memFails.get(key);
    if (!e) return 0;
    const now = Date.now();
    return e.fails.filter((t) => now - t < windowMs).length;
  },
};

// ---------------- Unified store API ----------------
export const store = {
  // sliding-window count — allowed ဆိုလျှင် timestamp မှတ်ပြီး {ok:true} ·
  // မရလျှင် {ok:false, retryAfterMs}
  async hit(key, windowMs, max) {
    const r = await ensureRedis();
    if (!r) return memory.hit(key, windowMs, max);
    try {
      const res = await r.eval(HIT_SCRIPT, 1, key, Date.now(), windowMs, max, rand());
      return res[0] === 1 ? { ok: true } : { ok: false, retryAfterMs: Math.max(1, Math.ceil(res[1])) };
    } catch (e) { logOpError(e); return { ok: true }; }
  },

  // lock ရှိမရှိ — {locked, waitMs}
  async isLocked(key) {
    const r = await ensureRedis();
    if (!r) return memory.isLocked(key);
    try {
      const v = await r.get(`lock:${key}`);
      if (!v) return { locked: false };
      const wait = Number(v) - Date.now();
      if (wait <= 0) return { locked: false };
      return { locked: true, waitMs: wait };
    } catch (e) { logOpError(e); return { locked: false }; }
  },

  // failure ၁ ကြိမ် မှတ် — ကန့်သတ်ချက် ကျော်လျှင် lock (အတွင်းတွင် ရှင်း)
  async noteFailure(key, windowMs, maxFailures, lockMs = windowMs) {
    const r = await ensureRedis();
    if (!r) return memory.noteFailure(key, windowMs, maxFailures, lockMs);
    try {
      await r.eval(FAIL_SCRIPT, 2, `fail:${key}`, `lock:${key}`, Date.now(), windowMs, maxFailures, lockMs, rand());
    } catch (e) { logOpError(e); }
  },

  // အောင်မြင်ပါက counter/lock ရှင်းပစ်
  async clear(key) {
    const r = await ensureRedis();
    if (!r) return memory.clear(key);
    try { await r.del(`fail:${key}`, `lock:${key}`); } catch (e) { logOpError(e); }
  },

  // လက်ရှိ window အတွင်း မအောင်မြင်မှု အရေအတွက် (UI — "ကျန် X ကြိမ်" ပြရန်)
  async failCount(key, windowMs) {
    const r = await ensureRedis();
    if (!r) return memory.failCount(key, windowMs);
    try {
      await r.zremrangebyscore(`fail:${key}`, 0, Date.now() - windowMs);
      return await r.zcard(`fail:${key}`);
    } catch (e) { logOpError(e); return 0; }
  },
};
