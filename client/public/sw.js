/* Real Estate App — service worker v6
   ရည်ရွယ်ချက်: stale cache ကြောင့် အဟောင်းဗားရှင်း ပြန်ပေါ်မှု လုံးဝ မရှိရန်
   v5 (ဤဗားရှင်း) — audit တွေ့ရှိချက်များ အပေါ် ခိုင်မာအောင် ပြင်သည်:
     (၁) Navigation (index.html) ကို cache လုံးဝ မလုပ်တော့ — network မှသာ။
         အရင်က network မအောင်လျှင် cache ထဲက (ဟောင်းနိုင်သော) shell ပြန်ကျွေးသည် —
         ထို stale shell က ဟောင်းနေသော chunk နာမည်များကို ညွှန်း၍ အဟောင်းဗားရှင်း
         ပြန်ပေါ်နိုင်သည်။ ယခု — offline ဆိုလျှင် OFFLINE_HTML (ရိုးရိုးရှင်းရှင်း) သာ။
     (၃) `/plots/*` (QGIS layer index/data) ကို cache **မလုပ်**တော့ — Admin က အရောင်/နံပါတ်/
         zoom ချိန်လိုက်ချိန် စာမျက်နှာ ပထမဆုံး ဖွင့်ချက်မှာပင် အသစ် ရောက်ရန်
         (v6 — stale-while-revalidate က server ၏ no-cache ကို လွှမ်းမိုးခဲ့သဖြင့် အဟောင်း ပြခဲ့သည်)။
     (၂) Assets ကို index hash အလိုက် bucket (re-assets-<indexHash>) တွင် သိမ်းသည် —
         navigation အောင်မြင်တိုင်း လက်ရှိ hash ကို ဖတ်ပြီး အခြားဟောင်းနေသော bucket
         များကို အလိုအလျောက် ဖျက်သည် (deploy အဟောင်း chunks များ မစုနေရ၊ manual
         version bump မလိုတော့)။ hashed asset သည် content-addressed (hash = content)
         ဖြစ်၍ တူညီသော နာမည်အတွက် ဟောင်းသော code ပြန်ကျွေးစရာ မရှိ။
   (၄) OFFLINE_HTML ကို **အလိုအလျောက် ပြန်လည်ချိတ်စမ်းသည့်** စာမျက်နှာအဖြစ် ပြောင်းပြီး (2026-10-04) —
         server ပိတ်နေစဉ် ဖွင့်ထားသော စာမျက်နှာသည် "အင်တာနက်" ဟု ကျန်နေပြီး ဆာဗာ ပြန်လက်ပြီးလျှင်
         ကိုယ်တိုင် reload မလုပ်ိုင်သေးသည့် အခြေအနေ (user က "Backup မထုတ်ဘူး / Offline ဖြစ်နေတယ်" ဟု မှတ်တမ်းတင်)။
         ယခု — `/api/health` ကို back-off ဖြင့် စစ်နေပြီး ဆာဗာ ပြန်ရောက်တာနှင့် `location.reload()`
         ကိုယ်တိုင်ခေါ်သည် · `online` event / tab ပြန်မြင်ချိန်တွင်လည်း ချက်ချင်း စမ်းသည် · ခလုတ်လည်း ထည့်ထားသည်။
   ⚠️ အောက်က extractIndexHash/ASSET_PREFIX/isStaleAssetBucket တို့သည်
       client/src/lib/swAssets.js ၏ inline မိတ္တူ — နှစ်နေရာလုံး တစ်ပြိုင်တည်း ပြောင်းပါ
       (swAssets.test.js က ကိုက်ညီကြောင်း စစ်ပေးသည်)။ */
const CACHE_ICONS = 're-app-v6';
const ASSET_PREFIX = 're-assets-';
const PRECACHE = [
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-192-maskable.png',
  '/icons/icon-512-maskable.png',
  '/icons/apple-touch-icon.png',
];
// 📡 Offline စာမျက်နှာ — navigation fetch မအောင်မြင်လျှင် ပြသည်။ အလိုအလျောက် ပြန်လည်ချိတ်စမ်းသည် (2026-10-04) —
//    server ပြန်လက်ပေမယ့် အခါ user က ကိုယ်တိုင် refresh မလုပ်ဘဲ မူလစာမျက်နှာသို့ ပြန်ဝင်ရောက်မည်။
//    · `/api/health` ကို back-off (2s → 15s) ဖြင့် စစ်နေသည် — 200 ရရှိသည်များ `location.reload()`
//    · `online` event · tab ပြန်မြင်ချိန် (visibilitychange) တွင် ချက်ချင်း ထပ်စမ်းသည်
//    · "ထပ်ကြိုးစားမည်" ခလုတ် — အသုံးပြုသူ ကိုယ်တိုင်စမ်းနိုင်ရန်
//    (SW fetch handler က `/api/*` ကို မစမ်းမနေသဖြင့် ဤ health check သည် တိုက်ရိုက် network သို့ ရောက်သည်)
const OFFLINE_HTML = `<!doctype html><html lang="my"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><style>body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#f4f4f5;color:#18181b;margin:0;padding:40px 16px;text-align:center}main{max-width:520px;margin:0 auto;background:#fff;border:1px solid #e4e4e7;border-radius:14px;padding:28px 22px}h1{font-size:20px;margin:0 0 10px}p{color:#52525b;font-size:14px;line-height:1.7;margin:8px 0}b{color:#18181b}.st{font-size:13px;color:#71717a;margin-top:12px}button{margin-top:16px;font:inherit;font-weight:600;color:#fff;background:#16a34a;border:0;border-radius:10px;padding:10px 20px;cursor:pointer}code{background:#f4f4f5;padding:2px 6px;border-radius:6px}</style></head><body><main><h1>📡 အင်တာနက် ချိတ်ဆက်မှု မရှိပါ</h1><p>ဆာဗာကို ပြန်လည် ရအောင်မြင်လိုက်ပါ — ဤစာမျက်နှာသည် <b>အလိုအလျောက် ထပ်ကြိုးစားနေပါသည်</b>။ ဆာဗာ ပြန်ရောက်လိုက်လျှင် ခဏမှ မူလစာမျက်နှာသို့ ပြန်လည်ဝင်ရောက်မည် (ကိုယ်တိုင် refresh မလိုအပ်)။</p><p class="st" id="st">ဆာဗာကို စစ်နေပါသည်…</p><button id="btn" type="button">🔄 ထပ်ကြိုးစားမည်</button><p class="st">ဆာဗာ ပိတ်ထားလျှင် <code>cd server &amp;&amp; node src/index.js</code> ကို ပြန်လည် စတင်ပါ။</p></main><script>(function(){var st=document.getElementById('st'),btn=document.getElementById('btn'),n=0,timer=null;function say(m){if(st)st.textContent=m}function probe(){fetch('/api/health',{cache:'no-store'}).then(function(r){if(!r.ok)throw new Error('bad');say('✅ ဆာဗာ ပြန်လည်ရောက်ပါပြီ — ပြန်လည်ချိတ်နေသည်…');location.reload()}).catch(function(){n++;say('ဆာဗာကို မတွေ့သေး — အကြိမ် '+n+' တွင် မရောက်သေးပါ')})}function loop(){if(timer)clearTimeout(timer);var w=Math.min(2000+n*1500,15000);say('ဆာဗာကို မတွေ့သေး — '+Math.round(w/1000)+' စက္ကန့် နောက် ထပ်စမ်းမည်…');timer=setTimeout(function(){probe();loop()},w)}btn.addEventListener('click',function(){btn.disabled=true;say('ထပ်စမ်းနေပါသည်…');location.reload()});window.addEventListener('online',function(){n=0;probe()});document.addEventListener('visibilitychange',function(){if(!document.hidden){n=0;probe()}});probe();loop()})();</script></body></html>`;

// [keep-in-sync: swAssets.js] built index.html မှ index chunk hash ထုတ်သည်
function extractIndexHash(html) {
  const m = /\/assets\/index-([A-Za-z0-9_-]+)\.js/.exec(String(html || ''));
  return m ? m[1] : null;
}
// [keep-in-sync: swAssets.js] ဟောင်းနေသော asset bucket စစ်သည်
function isStaleAssetBucket(cacheName, keep) {
  return cacheName.startsWith(ASSET_PREFIX) && cacheName !== keep;
}

// လက်ရှိ asset bucket — navigation အောင်မြင်တိုင်း index hash မှ ဆုံးဖြတ်သည်
let assetBucket = null;

async function pruneStaleBuckets(keep) {
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => isStaleAssetBucket(k, keep)).map((k) => caches.delete(k)));
  } catch { /* ignore */ }
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_ICONS).then((c) => c.addAll(PRECACHE).catch(() => null)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(
      // icons cache နှင့် asset buckets မှလွဲ၍ ကျန်အကုန် ဖျက် (အဟောင်း cache ဗားရှင်းများ)
      keys.filter((k) => k !== CACHE_ICONS && !k.startsWith(ASSET_PREFIX)).map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

function shouldHandle(url) {
  if (url.origin !== self.location.origin) return false;
  const p = url.pathname;
  // dev-only paths & API — never cache
  // ⚠️ `/plots` — QGIS layer data/index (Admin က အရောင် · နံပါတ် · zoom ကို ချိန်နိုင်သည်)။
  // SW ၏ stale-while-revalidate က server ၏ `Cache-Control: no-cache` ကို လွှမ်းမိုးသဖြင့်
  // ပြောင်းပြီးနောက် စာမျက်နှာ ပထမဆုံး ဖွင့်ချိန် **အဟောင်း** ကို ပြသည် (Auto-update လည်
  // ၂ ကြိမ်မြောက် poll မှသာ ရောက်သည်) — 2026-09-24 တွင် တွေ့၍ ဤနေရာမှ ဖယ်ထားသည်။
  if (p.startsWith('/api') || p.startsWith('/uploads') || p.startsWith('/plots') || p.startsWith('/src') ||
      p.startsWith('/@') || p.startsWith('/node_modules') || p.includes('__vite')) return false;
  return true;
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || !shouldHandle(new URL(request.url))) return;

  // Navigations: network-only — stale shell မဖြစ်ရန် HTML ကို cache မလုပ်တော့
  if (request.mode === 'navigate') {
    e.respondWith(
      fetch(request).then((res) => {
        if (res && res.ok) {
          const ct = res.headers.get('content-type') || '';
          if (ct.includes('text/html')) {
            res.clone().text().then((html) => {
              const h = extractIndexHash(html);
              if (h) {
                const bucket = ASSET_PREFIX + h;
                if (assetBucket !== bucket) {
                  assetBucket = bucket;
                  pruneStaleBuckets(bucket); // deploy အဟောင်း bucket များ ဖျက်
                }
              }
            }).catch(() => null);
          }
        }
        return res;
      }).catch(() => new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))
    );
    return;
  }

  // Static assets (hashed — content-addressed): current bucket တွင် stale-while-revalidate
  e.respondWith(
    caches.match(request).then((cached) => {
      const net = fetch(request).then((res) => {
        if (res && res.ok && assetBucket) {
          const copy = res.clone();
          caches.open(assetBucket).then((c) => c.put(request, copy)).catch(() => null);
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});
