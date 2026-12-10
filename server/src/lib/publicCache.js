// ============================================================
//  Public read-only API — short-TTL cache (Redis · multi-instance)
//  round-trip တစ်ခုစီ 50-150ms ကျသောကြောင့်
//  မပြောင်းလဲလေ့ရှိသော GET endpoints (settings/announcements/regions/
//  stats/region-trend) ကို ခဏသာ cache လုပ်ထားပေးသည်။
//  · TTL က short (၃၀-၃၀၀ စက္ကန့်) — ပြောင်းလဲမှုက ခဏအတွင်း သက်ရောက်သည်
//  · `REDIS_URL` ရှိလျှင် **Redis** ကို အမှန် — instance အားလုံး တူညီသော
//    cache ကို မြင် · admin က invalidate လုပ်လျှင် instance အားလုံး ရှင်းသည်
//    (Redis မရှိ/ကျလျှင် process-memory ဖြင့် ဆက် — fail-open)
//  · req.user ရှိလျှင် (admin) cache မသုံး — အမြဲ fresh (settings တွင် SMTP
//    secrets မပေါက်စေရန် အရေးကြီးသည်)
//  · Admin က ဒေတာပြောင်းလျှင် invalidatePublic(prefix) ဖြင့် ချက်ချင်း ဖျက်နိုင်သည်
//  · store တစ်ခုစီကို entry ၁၀၀ ဖြင့် ကန့်သတ်ထားသည် (memory မပေါက်စေရန်)
// ============================================================
import { createSharedCache } from './sharedCache.js';
import { getRedisClient } from './rateLimitStore.js';

const caches = new Map(); // prefix -> shared cache (Redis + memory)

/**
 * prefix တစ်ခုအတွက် cache ကို တစ်ခါတည်း ဖန်တီးသည်။
 * TTL ကို ပထမဆုံး ခေါ်ချိန်မှ သတ်မှတ်သည် — prefix တစ်ခုတည်းကို TTL မတူ
 * နှစ်မျိုးဖြင့် မ ခေါ်ရ (public.js တွင် prefix တစ်ခုစီ TTL တစ်မျိုးသာ ရှိသည်)။
 * @param {string} prefix
 * @param {number} ttlMs
 */
function cacheFor(prefix, ttlMs) {
  let c = caches.get(prefix);
  if (!c) {
    c = createSharedCache({ ns: `public:${prefix}`, ttlMs });
    caches.set(prefix, c);
  }
  return c;
}

// Cookie ပါသော request နှင့် မပါသော request ကို browser/shared cache တွင် သီးခြား key ထားရန် —
// (Vary: Cookie မပါလျှင် anonymous payload ကို browser က cache လုပ်ပြီး နောက် authenticated
// request (admin) ကို ထို cache မှ ပြန်ကျွေးနိုင်သည် → admin page များ skeleton မှာ ရစ်နေမည်)
export function setVaryCookie(res) {
  const existing = res.get('Vary') || '';
  const parts = existing ? existing.split(',').map((s) => s.trim()).filter(Boolean) : [];
  if (!parts.includes('Cookie')) parts.push('Cookie');
  res.set('Vary', parts.join(', '));
}

/**
 * Express middleware — GET နှင့် anonymous (no req.user) သာလျှင် cache သုံးသည်။
 * Cache hit → သိမ်းထားသော body ကို ပြန်သည်။ Miss → handler ၏ res.json ကို
 * ဖမ်း၍ ရလာသော body ကို သိမ်းသည်။
 * @param {number} ttlMs — cache သက်တမ်း (milliseconds)
 * @param {string} [prefix] — store ခွဲရန် key (invalidate လုပ်ရာတွင်လည်း သုံးသည်)
 */
export function shortCache(ttlMs, prefix = 'default') {
  const cache = cacheFor(prefix, ttlMs);
  const maxAge = Math.max(1, Math.floor(ttlMs / 1000));
  const sendHeaders = (res) => {
    setVaryCookie(res);
    res.set('Cache-Control', `public, max-age=${maxAge}`);
  };
  return async (req, res, next) => {
    if (req.method !== 'GET' || req.user) return next();
    const key = req.originalUrl;
    try {
      const hit = await cache.get(key);
      if (hit !== null && hit !== undefined) {
        sendHeaders(res);
        return res.json(hit);
      }
    } catch {
      // cache ဖတ်မ ရ ⇒ fresh ဆက် (cache က site ကို မ ရပ်စေရ)
    }
    const origJson = res.json.bind(res);
    res.json = (body) => {
      if (body !== undefined) {
        // response ကို မ ဆွဲထားရ — သိမ်းခြင်းကို နောက်ကွယ်တွင် လုပ်
        Promise.resolve(cache.set(key, body)).catch(() => {});
      }
      sendHeaders(res);
      return origJson(body);
    };
    next();
  };
}

// ------------------------------------------------------------
//  filter နှင့် မဆိုင်သော (သို့) ပြောင်းလဲမှု ရှားသော read query များအတွက် TTL memo
//  — e.g. listing facets (`SELECT DISTINCT township/region/…`) ကို request တိုင်း
//    ပြန်တွက်နေခြင်း ရပ်ရန် (တစ်ချိန်တည်း ခေါ်သူများလည်း query တစ်ခုသာ ပြေးသည်)။
//  · reject ဖြစ်လျှင် entry ကို ဖျက်၍ နောက်အကြိမ် ပြန်ကြိုးစားသည် (error ကို TTL မတွဲစေရ)
//  · `shortCache` (middleware) နှင့် မတူ — ဤဟာက **query အဆင့်** memo ဖြစ်သည်
//    (request တစ်ခုအတွင်း တွက်ပြီးသား ရလဒ်ကို request တစ်ခုလုံးအတွက် ပြန်သုံးနိုင်)
// ------------------------------------------------------------
const memos = new Map();

/**
 * @param {string} key — memo key (prefix ဖြင့် group ဖွဲ့ရန် e.g. `facets:townships`)
 * @param {number} ttlMs — သက်တမ်း (milliseconds)
 * @param {() => Promise<any>} fn — cache miss တွင်သာ ခေါ်မည့် loader (query)
 */
export function memoQuery(key, ttlMs, fn) {
  // filter key အလိုက် memo (C-2 count) သုံးလျှင် key အရေအတွက် ကြီးလာနိုင်သဖြင့်
  // သက်တမ်းကုန်ပြီးသား entry များကို ၂၀၀ ကျော်လျှင် ရှင်းသည် (memory မ ပေါက်စေရ)
  if (memos.size > 200) {
    const t = Date.now();
    for (const [k, v] of memos) if (t - v.at >= 5 * 60 * 1000) memos.delete(k);
  }
  const hit = memos.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.promise;
  // `REDIS_URL` ရှိလျှင် ရလဒ်ကို Redis တွင်လည်း သိမ်းသည် — instance တစ်ခုစီ
  // query မထပ်ရ (key တစ်ခုစီ TTL သီးခြား ဖြစ်သဖြင့် ns ကို key ဖြင့် ခွဲသည်)
  const cache = createSharedCache({ ns: `memo:${key}`, ttlMs, maxEntries: 1 });
  const promise = (async () => {
    try {
      const cached = await cache.get('v');
      if (cached !== null) return cached;
    } catch { /* cache ဖတ်မ ရ ⇒ query ဆက် */ }
    const value = await fn();
    Promise.resolve(cache.set('v', value)).catch(() => {});
    return value;
  })().catch((err) => {
    memos.delete(key);
    throw err;
  });
  memos.set(key, { at: Date.now(), promise });
  return promise;
}

/**
 * သတ်မှတ်ထားသော prefix ၏ cache အားလုံးကို ဖျက်သည်
 * (Admin မှ settings/announcements ပြောင်းလဲချိန်တွင် ခေါ်ရန်)
 * @param {string} prefix
 */
/**
 * `memoQuery` ဖြင့် သိမ်းထားသော entry များကို prefix အလိုက် ချက်ချင်း ဖျက်သည် —
 * (ဥပမာ property အသစ် ထည့်/ပြင်/ဖျက်လျှင် `properties:locations` ကို ဖျက်ရ)
 *
 * ⚠️ ယခင် မူ — local `memos` Map ထဲ ရှိသည့် key များကိုသာ ဖျက်ခဲ့သည် ⇒ **instance အခြား**
 * တွင် ကိုယ်တိုင် မ တွက်ရသေးသော key ရှိလျှင် ထို instance ၏ Redis memo က ၆၀s အထိ
 * ကျန်နိုင်သည် (invalidation က locally မ မြင်သော key)။
 * ယခု — local memory ကို ဖျက်ပြီး **Redis ကို prefix pattern ဖြင့် SCAN + UNLINK** လုပ်သည်
 * (`cache:memo:<prefix>*`) ⇒ instance အားလုံး (local map ထဲ key မရှိသော instance ပါ)
 * ချက်ချင်း အသစ်ဆုံး ပြန်ဖတ်သည်။ Redis မရှိ/ကျလျှင် local memory ဖျက်ခြင်းဖြင့် ဆက် (fail-open)။
 * @param {string} prefix — memo key ၏ အစ (e.g. `properties:locations`)
 * @param {() => Promise<any>} [getRedis] — စမ်းသပ်ရန် inject (default = rateLimitStore client)
 * @returns {Promise<number>} Redis မှ ဖျက်လိုက်သည့် key အရေအတွက်
 */
export async function invalidateMemo(prefix, getRedis = getRedisClient) {
  for (const key of [...memos.keys()]) if (key.startsWith(prefix)) memos.delete(key);

  let r = null;
  try { r = await getRedis(); } catch { return 0; } // Redis မရ — memory ဖျက်ပြီးသား (fail-open)
  if (!r) return 0;
  let removed = 0;
  try {
    // memoQuery ၏ Redis key = `cache:memo:<memoKey>:v` (sharedCache keyOf)
    let cursor = '0';
    do {
      const [next, keys] = await r.scan(cursor, 'MATCH', `cache:memo:${prefix}*`, 'COUNT', 200);
      cursor = next;
      if (keys && keys.length) {
        await r.unlink(...keys);
        removed += keys.length;
      }
    } while (cursor !== '0');
  } catch { /* Redis op error — local memory ဖျက်ပြီးသား */ }
  return removed;
}

export function invalidatePublic(prefix) {
  const c = caches.get(prefix);
  if (!c) return Promise.resolve(0);
  // ခေါ်သူများ await မ လုပ်သဖြင့် rejection ကို ဤနေရာတွင် မြိုသည်
  return Promise.resolve(c.clear()).catch(() => 0);
}

// ------------------------------------------------------------
//  🗺 QGIS အကွက် data (`/plots/<id>.geojson?v=<hash>`) — Cache-Control
// ------------------------------------------------------------
/** content hash ပုံစံ — `qgisExport.toIndexPayload` / `plots-import.mjs` က sha1 ၏ ၁၀ လုံး ဖြတ်သည် */
export const PLOT_HASH_RE = /^[0-9a-f]{10}$/i;

/**
 * `/plots/<id>.geojson` ၏ `Cache-Control` တန်ဖိုး။
 *
 * Client (`lib/plots.js` — `plotsFileUrl`) သည် index.json ၏ `hash` (content-derived · DB
 * `content_hash`) ကို `?v=` အဖြစ် တပ်သည် — ဒေတာ ပြောင်းလျှင် hash လည်း ပြောင်း၍ **URL ပြောင်း**သည်
 * (index.json ကိုယ်တိုင် no-cache ဖြစ်သဖြင့် hash အသစ် ချက်ချင်း ရောက်သည်)။ ထို့ကြောင့် hash
 * မှန်သည့် URL သည် **content-addressed** — immutable (တစ်နှစ်) ပေးနိုင်သည်။
 *
 * ⚠️ ယခင် (၂၀၂၆-၁၀-၁၆ အထိ) အမြဲ `no-cache` ဖြစ်သဖြင့် — မြေပုံ ချဲ့/ချုံ့တိုင်း၊ စာမျက်နှာ
 * ပြန်လာတိုင်း ဖိုင်ကြီး (အကွက် ၁၀၀၀+) ကို server → DB မှ ပြန်ဆွဲနေခဲ့သည် (“QGIS data load
 * လုပ်တာ အရမ်းကြာ”)။ ယခု — hash ပါသည့် URL ကို browser/disk cache က ချက်ချင်း ပြန်ပေးသည်
 * (network မထိ · DB မထိ)။
 *
 * hash မပါ/ပုံစံမမှန် (အဟောင်း client · hash မရှိသည့် layer · LS cache အဟောင်း) လျှင် `no-cache`
 * — ဒေတာ ပြောင်းလျှင် ချက်ချင်း ရောက်ရမည် (မှားသည့် အဟောင်း အကွက် ရက်ပေါင်းများစွာ မကျန်စေရ)။
 *
 * @param {unknown} v — request ၏ `?v=` တန်ဖိုး
 * @returns {string} Cache-Control header တန်ဖိုး
 */
export function plotDataCacheControl(v) {
  return PLOT_HASH_RE.test(String(v ?? '')) ? 'public, max-age=31536000, immutable' : 'no-cache';
}
