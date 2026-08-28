// Service-worker asset-cache helpers — stale-cache ကြောင့် အဟောင်းဗားရှင်း ပြန်မပေါ်စေရန်
//
// မူအရ: အိမ်ခြံမြေ App သည် online လိုအပ်သည် — navigation (index.html) ကို cache မလုပ်
// (network မှသာ — ဟောင်းနေသော shell ဘယ်တော့မှ ပြန်မပေါ်)။ Assets ကို index hash အလိုက်
// bucket (re-assets-<hash>) တွင် သိမ်းပြီး navigation အသစ်တိုင်း ဟောင်းနေသော bucket များကို
// အလိုအလျောက် ဖျက်သည် (deploy အဟောင်း chunks များ မစုနေရ)။ hashed asset သည် content-
// addressed (hash = content) ဖြစ်၍ သူ့ဘာသာ ဘေးကင်းသည်။
//
// ⚠️ sw.js (client/public/sw.js) တွင် ဤ functions ၏ inline မိတ္တူ ရှိသည် — ပြောင်းလဲလျှင်
// နှစ်နေရာလုံး တစ်ပြိုင်တည်း ပြောင်းပါ (swAssets.test.js က ကိုက်ညီကြောင်း စစ်ပေးသည်)။

export const ASSET_PREFIX = 're-assets-';

// built index.html မှ index chunk hash ထုတ်သည် (Vite: <script src="/assets/index-<hash>.js">)
export function extractIndexHash(html) {
  const m = /\/assets\/index-([A-Za-z0-9_-]+)\.js/.exec(String(html || ''));
  return m ? m[1] : null;
}

export function assetBucketFor(hash) {
  return hash ? ASSET_PREFIX + hash : null;
}

// ဟောင်းနေသော asset buckets (အခြား deploy ၏ chunks) ဖျက်ရန် စစ်သည်
export function isStaleAssetBucket(cacheName, keep) {
  return cacheName.startsWith(ASSET_PREFIX) && cacheName !== keep;
}
