// ============================================================
//  Shared TTL cache — Redis (multi-instance) + in-memory fallback
// ------------------------------------------------------------
//  ပြဿနာ: ယခင် public cache (`publicCache.js`) နှင့် IP ban cache
//  (`ipBans.js`) သည် **process တစ်ခုစီ၏ memory** တွင်သာ ရှိသည်။
//  instance ၂ ခု (3001 + 3002) ဖွင့်လျှင် —
//    · A က cache လုပ်ထားသော စာရင်းကို B မ သိ ⇒ DB ကို ထပ်ခေါ်
//    · admin က settings/ban ပြောင်းလျှင် A ပဲ ရှင်း၊ B က ၂၀–၆၀ စက္ကန့်
//      အဟောင်း ပြန်ကျွေး ⇒ “တစ်ခါပေါ် တစ်ခါမပေါ်” ဖြစ်သည်။
//
//  ဖြေ: REDIS_URL ရှိလျှင် Redis (SET … PX) ကို အမှန်၊ memory ကို ဖြတ်
//  မှတ်အဖြစ်သာ သုံးသည်။ Redis မရှိ/ကျလျှင် ယခင် အတိုင်း in-memory
//  (single-instance) — fail-open, site မ ရပ်။
//
//  ⚠️ တန်ဖိုးကို JSON ဖြင့် သိမ်းသဖြင့် Redis မှ ပြန်လာသော တန်ဖိုးသည်
//  JSON-safe ဖြစ်ရမည် (Date → ISO string၊ undefined → ပျောက်)။ cache
//  လုပ်သင့်သည့် အရာများ (HTTP body · facet string/count · ban row) မှာ
//  JSON-safe ဖြစ်သည်။
// ============================================================
import { getRedisClient } from './rateLimitStore.js';

/**
 * @param {object} opts
 * @param {string} opts.ns — Redis key namespace (`cache:<ns>:<key>`)
 * @param {number} opts.ttlMs — သက်တမ်း (Redis PX · memory expiry)
 * @param {() => Promise<any>|any} [opts.getRedis] — Redis client ပေးသူ (null = memory)
 * @param {number} [opts.maxEntries] — memory fallback ၏ အများဆုံး entry
 * @param {() => number} [opts.now] — စမ်းသပ်ရန် နာရီ
 * @param {object} [opts.log] — console ကဲ့သို့
 */
export function createSharedCache({
  ns,
  ttlMs,
  getRedis = getRedisClient,
  maxEntries = 100,
  now = () => Date.now(),
  log = console,
} = {}) {
  if (!ns) throw new Error('createSharedCache: ns လိုအပ်');
  const ttl = Math.max(1, Math.floor(Number(ttlMs) || 0));
  const keyOf = (k) => `cache:${ns}:${k}`;
  const mem = new Map(); // fallback (Redis မရှိချိန်) — key → { at, value }
  let lastErrAt = 0;

  // Redis op error ကို ၁ မိနစ်လျှင် တစ်ကြိမ်သာ log (request တိုင်း spam မဖြစ်ရန်)
  function opError(e) {
    const t = now();
    if (t - lastErrAt > 60_000) {
      lastErrAt = t;
      log.error(`[cache:${ns}] Redis op မ ရ — in-memory ဖြင့် ဆက်:`, e?.message || e);
    }
  }

  async function redis() {
    try {
      return await getRedis();
    } catch (e) {
      opError(e);
      return null;
    }
  }

  async function get(key) {
    const r = await redis();
    if (r) {
      try {
        const raw = await r.get(keyOf(key));
        if (raw != null) {
          try { return JSON.parse(raw); } catch { return null; }
        }
      } catch (e) { opError(e); }
    }
    const hit = mem.get(key);
    if (!hit) return null;
    if (now() - hit.at >= ttl) { mem.delete(key); return null; }
    return hit.value;
  }

  async function set(key, value) {
    const r = await redis();
    if (r) {
      try {
        await r.set(keyOf(key), JSON.stringify(value), 'PX', ttl);
      } catch (e) { opError(e); }
    }
    if (mem.size >= maxEntries && !mem.has(key)) mem.delete(mem.keys().next().value);
    mem.set(key, { at: now(), value });
  }

  async function del(key) {
    mem.delete(key);
    const r = await redis();
    if (!r) return;
    try { await r.del(keyOf(key)); } catch (e) { opError(e); }
  }

  // ဤ namespace ၏ key အားလုံး (SCAN + UNLINK — KEYS မ သုံးရ: Redis ကို ပိတ်ဆို့သည်)
  async function clear() {
    mem.clear();
    const r = await redis();
    if (!r) return 0;
    let removed = 0;
    try {
      let cursor = '0';
      do {
        const [next, keys] = await r.scan(cursor, 'MATCH', `${keyOf('')}*`, 'COUNT', 200);
        cursor = next;
        if (keys && keys.length) {
          await r.unlink(...keys);
          removed += keys.length;
        }
      } while (cursor !== '0');
    } catch (e) { opError(e); }
    return removed;
  }

  return { get, set, del, clear };
}
