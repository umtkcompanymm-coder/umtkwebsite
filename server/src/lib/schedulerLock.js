// ============================================================
//  Scheduler leader-lock — instance တစ်ခုတည်း job ကို run စေရန်
// ------------------------------------------------------------
//  ပြဿနာ — `index.js` ထဲက scheduler (alert · follow-up · plan-expiry ·
//  cloud backup · temp sweeper · view-log cleanup) သည် **process တစ်ခုစီ**
//  run သည်။ instance ၂ ခု ဖွင့်လျှင် email/backup ၂ ကြိမ် ဖြစ်မည်။
//
//  ဖြေရှင်းချက် — Redis `SET key token NX PX ttl` ဖြင့် တစ်ခုတည်း ကို
//  ခွင့်ပြုသည်။ lock လွှတ်ရာတွင် **compare-and-delete** (Lua) သုံးသည် —
//  TTL ကုန်ပြီး အခြား instance က lock ရထားချိန် ပြန်လွှတ်မိလျှင် (ABA)
//  အခြားသူ၏ lock ကို ဖျက်မိနိုင်သဖြင့် token တိုက်မှ ဖျက်သည်။
//
//  အရေးကြီး ၃ ချက် —
//   ① TTL ကို Redis **server-side** `PX` ဖြင့် သတ်မှတ်သည်။ `Date.now()`
//      တန်ဖိုး မသိမ်းရ — instance နှစ်ခု၏ နာရီ ကွာခြားမှု (skew) မ ထိစေရ။
//      (`rateLimitStore` ၏ `lock:` သည် Date.now သိမ်းသဖြင့် skew-sensitive
//       ဖြစ်သည် — ထို ပုံစံကို ဤနေရာတွင် မ ကူးပါ။)
//   ② `REDIS_URL` မထားလျှင် **memory mode** — single instance အတွက်
//      အပြုအမူ လုံးဝ မ ပြောင်း (job တိုင်း run သည် · ယခုအတိုင်း)။
//   ③ `REDIS_URL` ထားပြီး ချိတ်မရလျှင် default **skip** (fail-closed) —
//      duplicate email သည် အသုံးပြုသူ မြင်ရသည်; မ ပို့ခြင်းကို နောက် tick
//      က ဖြည့်နိုင်သည်။ `SCHED_LOCK_FAIL=run` ဖြင့် ပြောင်းနိုင်သည်။
//
//  ✅ `index.js` နှင့် ချိတ်ပြီး (2026-11-28 · B3) — job ၆ ခုလုံး `lib/schedulerGate.js`
//  မှတဆင့် ဤ lock ဖြင့် run သည်။ `SINGLE_INSTANCE=1` ဖြင့် lock ကို တမင် ပိတ်နိုင်သည်
//  (ယခင် single-instance အပြုအမူ အတိုင်း — rollback လမ်း)။
//  အသုံးပြုပုံ (index.js က တကယ် လုပ်သည့် ပုံစံ) —
//    const gate = createSchedulerGate({ lock: schedulerLock, disabled: SCHED_LOCK_OFF });
//    setInterval(gate('property-alerts', 8 * 60_000)(runAlertJob), ALERT_INTERVAL);
// ============================================================
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import Redis from 'ioredis';
import { withConnectTimeout, REDIS_CONNECT_TIMEOUT_MS } from './rateLimitStore.js';

// lock လွှတ်ခြင်း — token တိုက်မှ ဖျက်သည် (non-owner က ဖျက်မိနိုင်သည့် ABA ကို ကာသည်)
export const RELEASE_SCRIPT = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
// TTL ဆက်တိုး — owner သာ (cloud backup ကဲ့သို့ ကြာသည့် job အတွက် heartbeat)
export const RENEW_SCRIPT = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end";

const KEY_PREFIX = 'sched:lock:';
// ချိတ်မရပြီးနောက် ချက်ချင်း ထပ်မစမ်းရ — tick တိုင်း connect timeout စောင့်မိပြီး
// job များ နှေးမသွားစေရ (rateLimitStore ၏ cooldown နှင့် တူညီသော ပုံစံ)
const RETRY_COOLDOWN_MS = 30_000;

/**
 * Scheduler leader-lock instance တစ်ခု ဖန်တီးသည်။
 *
 * @param {object} [opts]
 * @param {() => Promise<object|null>} [opts.getRedis] Redis client ရယူသည့် function —
 *        null ပြန်လျှင် memory mode (single instance)။ မ ပေးလျှင် module ကိုယ်တိုင်
 *        `REDIS_URL` မှ lazy ချိတ်သည် (timeout + cooldown ပါ)။
 * @param {object} [opts.env] env (test တွင် inject လုပ်နိုင်)
 * @param {object} [opts.log] `{ error, warn }` — default console
 * @param {() => number} [opts.now] နာရီ (memory mode TTL အတွက် · test တွင် fake)
 * @param {string} [opts.instanceId] token ထဲ ပါမည့် အမည် (default host:pid)
 */
export function createSchedulerLock({
  getRedis = null,
  env = process.env,
  log = console,
  now = () => Date.now(),
  instanceId = null,
} = {}) {
  const id = instanceId || `${hostname()}:${process.pid}`;
  const failMode = String(env.SCHED_LOCK_FAIL || 'skip').toLowerCase() === 'run' ? 'run' : 'skip';
  const connectTimeoutMs = Number(env.SCHED_LOCK_REDIS_TIMEOUT_MS) > 0
    ? Number(env.SCHED_LOCK_REDIS_TIMEOUT_MS)
    : REDIS_CONNECT_TIMEOUT_MS;

  const memory = new Map(); // key → { token, until, backend:'memory' }
  const lastWarnAt = new Map(); // job → timestamp (log ကို တစ်မိနစ်လျှင် ၁ ကြိမ်သာ)

  let redisGetter = getRedis;
  let client = null;      // ရရှိပြီးသား client
  let clientPromise = null;
  let nextConnectAt = 0;
  let backend = 'memory'; // 'memory' | 'redis' | 'unavailable'

  // getRedis မ ပေးလျှင် — REDIS_URL ရှိမှ ချိတ်သည်။ မရှိလျှင် memory အဖြစ် ဆက်။
  if (!redisGetter) {
    const url = String(env.REDIS_URL || '').trim();
    if (url) {
      redisGetter = async () => {
        if (client) return client;
        if (!clientPromise) {
          clientPromise = (async () => {
            const c = new Redis(url, {
              lazyConnect: true,
              maxRetriesPerRequest: 1,
              enableOfflineQueue: false,
              retryStrategy: () => null, // ကျလျှင် ချက်ချင်း မ ပြန်စေး — cooldown က ထိန်း
            });
            c.on('error', () => {}); // unhandled 'error' event က process ကို မ သတ်စေရ
            await withConnectTimeout(c.connect(), connectTimeoutMs, 'sched-lock-redis');
            client = c;
            backend = 'redis';
            return c;
          })().catch((e) => {
            client = null;
            nextConnectAt = now() + RETRY_COOLDOWN_MS;
            backend = 'unavailable';
            throw e;
          }).finally(() => { if (!client) clientPromise = null; });
        }
        return clientPromise;
      };
    }
  }

  const key = (job) => `${KEY_PREFIX}${job}`;
  const tokenFor = (job) => `${id}:${job}:${randomUUID()}`;

  function warnThrottled(job, message) {
    const t = now();
    const last = lastWarnAt.get(job) || 0;
    if (t - last < 60_000) return;
    lastWarnAt.set(job, t);
    (log.warn || log.error || (() => {})).call(log, message);
  }

  // lock ရယူသည် — `{ ok, token, backend }` သို့ `{ ok:false, reason }`
  // reason — 'held' (အခြား instance ကိုင်ထား) · 'error' (Redis ကျ/timeout) · 'skip'
  async function acquire(job, ttlMs) {
    const ttl = Math.max(1000, Math.floor(Number(ttlMs) || 0));
    const token = tokenFor(job);

    if (!redisGetter) {
      // memory mode — single instance: lock သည် အမြဲ ရသည် (ယခု အပြုအမူ အတိုင်း)
      backend = 'memory';
      memory.set(key(job), { token, until: now() + ttl });
      return { ok: true, token, backend: 'memory' };
    }

    let c = null;
    try {
      c = await redisGetter();
    } catch (e) {
      // ချိတ်မရ — fail mode အလိုက်
      if (failMode === 'run') {
        warnThrottled(job, `[sched-lock] redis မရ (${e.message}) — SCHED_LOCK_FAIL=run ⇒ ${job} ကို run`);
        return { ok: true, token, backend: 'unavailable-run' };
      }
      warnThrottled(job, `[sched-lock] redis မရ (${e.message}) ⇒ ${job} skip (fail-closed · SCHED_LOCK_FAIL=run ဖြင့် ပြောင်းနိုင်)`);
      return { ok: false, reason: 'error', backend: 'unavailable' };
    }

    try {
      const r = await c.set(key(job), token, 'PX', ttl, 'NX');
      if (r === 'OK') {
        backend = 'redis';
        return { ok: true, token, backend: 'redis' };
      }
      return { ok: false, reason: 'held', backend: 'redis' };
    } catch (e) {
      // SET ကိုယ်တိုင် ကျ (connection ပြတ်) — fail mode အလိုက်
      if (failMode === 'run') {
        warnThrottled(job, `[sched-lock] SET ကျ (${e.message}) — SCHED_LOCK_FAIL=run ⇒ ${job} ကို run`);
        return { ok: true, token, backend: 'error-run' };
      }
      warnThrottled(job, `[sched-lock] SET ကျ (${e.message}) ⇒ ${job} skip`);
      return { ok: false, reason: 'error', backend };
    }
  }

  // lock လွှတ်သည် — ကိုယ့် token ဖြစ်မှ ဖျက်သည်။ `true` = ဖျက်ခဲ့သည်
  async function release(job, token) {
    const k = key(job);
    if (memory.has(k)) {
      const cur = memory.get(k);
      if (cur.token !== token) return false;
      memory.delete(k);
      return true;
    }
    if (!redisGetter) return false;
    try {
      const c = await redisGetter();
      const n = await c.eval(RELEASE_SCRIPT, 1, k, token);
      return Number(n) === 1;
    } catch (e) {
      warnThrottled(job, `[sched-lock] release ကျ (${e.message}) — TTL ကုန်သည်အထိ စောင့်ရမည်`);
      return false;
    }
  }

  // TTL ဆက်တိုး (owner သာ) — ကြာသည့် job အတွက် TTL ကုန်ခြင်းကို ကာသည်
  async function renew(job, token, ttlMs) {
    const ttl = Math.max(1000, Math.floor(Number(ttlMs) || 0));
    const k = key(job);
    if (memory.has(k)) {
      const cur = memory.get(k);
      if (cur.token !== token) return false;
      cur.until = now() + ttl;
      return true;
    }
    if (!redisGetter) return false;
    try {
      const c = await redisGetter();
      const n = await c.eval(RENEW_SCRIPT, 1, k, token, ttl);
      return Number(n) === 1;
    } catch (e) {
      warnThrottled(job, `[sched-lock] renew ကျ (${e.message})`);
      return false;
    }
  }

  /**
   * lock ရမှ `fn` run သည်။ မ ရလျှင် fn ကို လုံးဝ မ ခေါ်ပါ (duplicate မ ဖြစ်စေရ)။
   * fn ကျလျှင်ပင် lock ကို `finally` ဖြင့် လွှတ်သည်။
   *
   * @returns {Promise<{ran:boolean, skipped?:string, result?:any, error?:any}>}
   */
  async function withLeader(job, ttlMs, fn) {
    const got = await acquire(job, ttlMs);
    if (!got.ok) return { ran: false, skipped: got.reason || 'held' };
    try {
      const result = await fn({ job, token: got.token, backend: got.backend });
      return { ran: true, result, backend: got.backend };
    } catch (error) {
      return { ran: true, error, backend: got.backend };
    } finally {
      await release(job, got.token).catch(() => false);
    }
  }

  return {
    acquire,
    release,
    renew,
    withLeader,
    key,
    get backend() { return redisGetter ? backend : 'memory'; },
    failMode,
    instanceId: id,
  };
}

// index.js အတွက် default instance (env မှ REDIS_URL ကို ကိုယ်တိုင် ဖတ်သည်)
export const schedulerLock = createSchedulerLock();

export default schedulerLock;
