// ── Route chunk ကြိုဆွဲခြင်း (prefetch) ─────────────────────────────────────
// လင့်ပေါ် mouse တင်/ဖုန်း ထိလာချိန် (intent ရှိချိန်) ထို route ၏ chunk များကို နောက်ကွယ်မှ
// ကြိုဆွဲထားသည်။ နှိပ်လိုက်ချိန်တွင် module သည် memory ထဲ ရောက်ပြီးဖြစ်၍ စာမျက်နှာ ချက်ချင်း ပေါ်သည်
// (ကွန်ရက် round-trip တစ်ခုလုံး ချွေတာသည် — route ပြောင်းတိုင်း skeleton မြင်ရချိန် သိသိသာသာ လျော့သည်)။
//
// ⚠️ App.jsx ၏ lazy(() => import(...)) နှင့် ဖိုင်လမ်းကြောင်း **တူညီ** ရမည် — ES module တစ်ခုကို
// specifier တူလျှင် တစ်ခါသာ execute လုပ်သည်။ ထို့ကြောင့် prefetch ပြီးသား module ကို lazy() က
// ချက်ချင်း (synchronous နီးပါး) resolve လုပ်သည်၊ ထပ်မဆွဲပါ။
//
// ဤစာရင်းတွင် ကြီးသော/မြေပုံဆိုင်ရာ route များသာ ထည့်သည် — route အားလုံး ကြိုဆွဲလျှင် bandwidth
// ကုန်၍ အကျိုးမရှိ (သုံးစွဲသူ အများစု မဝင်သော စာမျက်နှာအတွက် ကြိုဆွဲရသည်)။
export const PREFETCH = {
  // Admin မြေပုံ — MapPage (leaflet, PlotsLayer) + MapDrawer (leaflet-draw + turf — ဧရိယာတွက် tab)
  '/app/map': [
    () => import('../pages/admin/MapPage.jsx'),
    () => import('../components/MapDrawer.jsx'),
  ],
  // Website စာရင်းကြည့်ရန် — Listing + SiteMap (leaflet ~216KB + map.css — စာမျက်နှာ၏ အကြီးဆုံး အပိုင်း)
  '/properties': [
    () => import('../pages/public/Listing.jsx'),
    () => import('../components/SiteMap.jsx'),
  ],
};

// ကြိုဆွဲပြီးသား path များ — pointerover သည် ကလေးများအပေါ် ဖြတ်တိုင်း fire ဖြစ်သည်၊
// focusin/touchstart လည်း ထပ်လာနိုင်သည် — တစ်ခါတည်း ဆွဲပြီးလျှင် ပြန်မဆွဲရန်
const loaded = new Set();

// '/app/map/' · '/app/map?zoom=12' · '/app/map#x' → '/app/map' (root '/' ကို မထိ)
export function normalizePath(pathname) {
  let p = String(pathname || '/');
  const cut = p.search(/[?#]/);
  if (cut >= 0) p = p.slice(0, cut);
  if (p.length > 1) p = p.replace(/\/+$/, '') || '/';
  return p || '/';
}

// path တစ်ခုအတွက် chunk များ ကြိုဆွဲသည်။ ဆွဲမည့် route မရှိလျှင်/ဆွဲပြီးသားဖြစ်လျှင် false ပြန်သည်
// (စမ်းသပ်မှုအတွက် table ကို ထည့်ပေးလို့ရသည်)
export function prefetchRoute(pathname, table = PREFETCH) {
  const path = normalizePath(pathname);
  const loaders = table[path];
  if (!loaders || !loaders.length || loaded.has(path)) return false;
  loaded.add(path);
  for (const load of loaders) {
    try {
      // မအောင်မြင်လျှင် (offline/ပိတ်ထား) ဆက်လက် အလုပ်လုပ်ရန် — user နှိပ်ချိန် ပုံမှန် ဆွဲမည်
      Promise.resolve(load()).catch(() => {});
    } catch { /* မအောင်မြင်လျှင် မလုပ်ပါ */ }
  }
  return true;
}

// စမ်းသပ်မှုအတွက် — ကြိုဆွဲပြီးသား အခြေအနေ ပြန်ရှင်းရန်
export function resetPrefetch() {
  loaded.clear();
}

// စာမျက်နှာ တည်ငြိမ်ပြီး (idle) မှ ကြိုဆွဲခြင်း — ဖုန်း/တက်ဘလက်တွင် hover မရှိသဖြင့် link intent
// နည်းလမ်းက အလုပ်မလုပ်ပါ (tap နှင့် navigate တစ်ချိန်တည်းဖြစ်သည်)။ ထို့ကြောင့် သုံးစွဲသူသည်
// မူလစာမျက်နှာတွင် ခဏနေလျှင် လೇးသော route ကို နောက်ကွယ်မှ ကြိုဆွဲထားသည်။
// ကာကွယ်မှုများ — Data Saver / 2G ဖြစ်လျှင် လုံးဝ မဆွဲ (သုံးစွဲသူ၏ ဒေတာ မကုန်စေရ)။
// မလိုလျှင် ပြန်လည်ရသည့် function ကို ခေါ်၍ ပယ်ဖျက်နိုင်သည် (unmount တွင်)
export function prefetchOnIdle(pathname, { delay = 3000, table = PREFETCH } = {}, win = typeof window !== 'undefined' ? window : null) {
  if (!win || typeof win.setTimeout !== 'function') return () => {};
  const conn = win.navigator && win.navigator.connection;
  if (conn && (conn.saveData || conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g')) return () => {};
  let cancelled = false;
  let idleId = null;
  const run = () => { if (!cancelled) prefetchRoute(pathname, table); };
  const timer = win.setTimeout(() => {
    if (cancelled) return;
    // စာမျက်နှာ လှုပ်ရှားမှု မရှိချိန် (idle) ကျမှ ဆွဲသည် — လက်ရှိ render/image များနှင့် မယှဉ်ပြိုင်စေရ
    if (typeof win.requestIdleCallback === 'function') idleId = win.requestIdleCallback(run, { timeout: 2000 });
    else run();
  }, delay);
  return () => {
    cancelled = true;
    win.clearTimeout(timer);
    if (idleId != null && typeof win.cancelIdleCallback === 'function') win.cancelIdleCallback(idleId);
  };
}

// Document တစ်ခုလုံးအတွက် link intent listener များ တပ်သည် (delegated — link တစ်ခုချင်း
// တပ်စရာမလို၊ app တစ်ခုလုံး၏ /app/map · /properties လင့်များ အားလုံး အကျုံးဝင်သည်)။
// ပြန်ရလာသည့် function ကို ခေါ်၍ listener များ ဖြုတ်နိုင်သည်။
export function installLinkPrefetch(doc = typeof document !== 'undefined' ? document : null, table = PREFETCH) {
  if (!doc || typeof doc.addEventListener !== 'function') return () => {};
  const onIntent = (e) => {
    const target = e.target;
    const a = target && typeof target.closest === 'function' ? target.closest('a[href]') : null;
    if (!a) return;
    const raw = a.getAttribute('href') || '';
    if (!raw || raw.startsWith('#') || raw.startsWith('mailto:') || raw.startsWith('tel:')) return;
    if (a.target === '_blank' || a.hasAttribute('download')) return;
    // ပြင်ပ လင့် (external) ကို မကြိုဆွဲ — ဤ app ၏ chunk များ မဟုတ်ပါ
    let url;
    try { url = new URL(raw, doc.baseURI || 'http://localhost/'); } catch { return; }
    const origin = typeof location !== 'undefined' ? location.origin : url.origin;
    if (url.origin !== origin) return;
    prefetchRoute(url.pathname, table);
  };
  const events = ['pointerover', 'focusin', 'touchstart'];
  for (const ev of events) doc.addEventListener(ev, onIntent, { passive: true });
  return () => { for (const ev of events) doc.removeEventListener(ev, onIntent); };
}
