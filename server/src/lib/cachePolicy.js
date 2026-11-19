// ============================================================
//  /assets/ cache policy — Node နှင့် nginx တူညီရမည် (single source of truth)
// ------------------------------------------------------------
//  Vite build က asset တိုင်းကို /assets/<name>-<hash8>.js|css ဖြင့် ထုတ်သည် —
//  content-addressed ဖြစ်သဖြင့် ဖိုင်ပြောင်းတိုင်း နာမည် ပြောင်းသည်။ ထို့ကြောင့်
//  browser ကို ၁ နှစ် immutable ထားနိုင်သည် (revalidate request လုံးဝ မ လိုအပ် —
//  deploy အသစ်တွင် index.html က နာမည်အသစ် ကို ညွှန်သဖြင့် အဟောင်း မ ကျန်ပါ)။
//
//  ⚠️ ဤတန်ဖိုးသည် deploy/nginx-realestate.conf ၏ `location ^~ /assets/` (နှင့်
//  deploy/setup.sh က ရေးထုတ်သော config) နှင့် တိတိကျကျ ကိုက်ညီရမည်။
//  နှစ်နေရာ ကွဲလျှင် (ဖြစ်ခဲ့သည် — Node 604800 vs nginx 31536000) —
//  Node မှတဆင့် ဆွဲသော asset က ရက် ၇၊ nginx မှ ဆွဲသော asset က ၁ နှစ် ဖြစ်ပြီး
//  proxy ပြောင်းတိုင်း browser behavior မတူ — test/static-cache-policy.test.js က ဖမ်းသည်။
// ============================================================
export const ASSET_MAX_AGE_SECONDS = 31536000; // 365 ရက် = ၁ နှစ်
export const ASSET_CACHE_CONTROL = `public, max-age=${ASSET_MAX_AGE_SECONDS}, immutable`;
