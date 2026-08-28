// ============================================================
//  Public read-only API — short-TTL in-memory cache
//  Render (cloud DB) တွင် round-trip တစ်ခုစီ 50-150ms ကျသောကြောင့်
//  မပြောင်းလဲလေ့ရှိသော GET endpoints (settings/announcements/regions/
//  stats/region-trend) ကို ခဏသာ မှတ်ဉာဏ်ထဲ သိမ်းထားပေးသည်။
//  · TTL က short (၃၀-၃၀၀ စက္ကန့်) — ပြောင်းလဲမှုက ခဏအတွင်း သက်ရောက်သည်
//  · req.user ရှိလျှင် (admin) cache မသုံး — အမြဲ fresh (settings တွင် SMTP
//    secrets မပေါက်စေရန် အရေးကြီးသည်)
//  · Admin က ဒေတာပြောင်းလျှင် invalidatePublic(prefix) ဖြင့် ချက်ချင်း ဖျက်နိုင်သည်
//  · store တစ်ခုစီကို entry ၁၀၀ ဖြင့် ကန့်သတ်ထားသည် (memory မပေါက်စေရန်)
// ============================================================

const stores = new Map(); // prefix -> Map<url, { at, data }>
const MAX_ENTRIES = 100;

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
  let store = stores.get(prefix);
  if (!store) {
    store = new Map();
    stores.set(prefix, store);
  }
  return (req, res, next) => {
    if (req.method !== 'GET' || req.user) return next();
    const key = req.originalUrl;
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < ttlMs) {
      setVaryCookie(res);
      res.set('Cache-Control', `public, max-age=${Math.max(1, Math.floor(ttlMs / 1000))}`);
      return res.json(hit.data);
    }
    const origJson = res.json.bind(res);
    res.json = (body) => {
      if (body !== undefined) {
        if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value); // အဟောင်းဆုံး ဖျက်
        store.set(key, { at: Date.now(), data: body });
      }
      setVaryCookie(res);
      res.set('Cache-Control', `public, max-age=${Math.max(1, Math.floor(ttlMs / 1000))}`);
      return origJson(body);
    };
    next();
  };
}

/**
 * သတ်မှတ်ထားသော prefix ၏ cache အားလုံးကို ဖျက်သည်
 * (Admin မှ settings/announcements ပြောင်းလဲချိန်တွင် ခေါ်ရန်)
 * @param {string} prefix
 */
export function invalidatePublic(prefix) {
  stores.get(prefix)?.clear();
}
