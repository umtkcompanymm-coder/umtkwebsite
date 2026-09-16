// ============================================================
//  Homepage API preload — ရည်ရွယ်ချက်
//
//  React mount မတိုင်မီ (t=0) ကတည်းက homepage ဒေတာ (properties/banner/regions) ကို
//  စတင် ဆွဲထားသည် — mount ချိန် (2s+) မှ စရမည့်အစား FCP မတိုင်မီ ရောက်၍ TBT window
//  (FCP→TTI) ပြင်ပ ဖြစ်စေသည် (README → Production Scaling ကြည့်)။
//
//  ⚠️ စည်းမျဉ်း ၃ ခု — ချိုးလျှင် preload က အလဟဿ ဖြစ်သည် (request နှစ်ခါ + warning):
//   ၁) URL သည် client/src/pages/public/Home.jsx ၏ တကယ့် fetch URL နှင့် **အတိအကျ** ကိုက်ရမည်
//      (query string အပါ — `?limit=9` ≠ `?limit=9&exclude_featured=1`)
//   ၂) home ('/') တွင်သာ ထည့်ရမည် — အခြား route များတွင်ပါ index.html ကို SPA fallback
//      အဖြစ် ကျွေးသောကြောင့် အားလုံးတွင် ထည့်လျှင် မလိုအပ်သော API/DB request များ ဖြစ်သည်
//   ၃) crossorigin="use-credentials" — app ၏ fetch (credentials:'include') နှင့် ကိုက်ညီရမည်
//      (မဟုတ်လျှင် "credentials mode does not match" → browser က preload ကို မသုံးပါ)
//
//  client/src/lib/preloadParity.test.js က ၁) ကို စောင့်ကြည့်သည် (Home.jsx နှင့် ကိုက်မှု)
// ============================================================

/** @type {readonly string[]} Home.jsx က တကယ် ဆွဲသော URL များ (အတိအကျ) */
export const HOME_API_PRELOADS = [
  '/api/public/properties?limit=9&exclude_featured=1', // Home.jsx — ပထမဆုံး grid request
  '/api/public/announcements',                          // Home.jsx — banner/news
  '/api/public/regions',                                // Home.jsx — ရှာဖွေမည့် နေရာစာရင်း
];

/** `<link rel="preload" …>` tag များ (head ထဲ ထည့်ရန်) */
export function homeApiPreloadTags() {
  return HOME_API_PRELOADS
    .map((u) => `    <link rel="preload" href="${u}" as="fetch" crossorigin="use-credentials" fetchpriority="low" />`)
    .join('\n');
}
