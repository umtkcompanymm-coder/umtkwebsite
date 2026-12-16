/**
 * CORS origin helpers (pure).
 *
 * ဘာကြောင့် ဤဖိုင်သီးသန့်လဲ
 * - index.js ထဲက normalizeOrigin/buildAllowedOrigins ကို သီးသန့် module သို့ ခွဲထုတ်ထားသည်
 *   (MA-01 Phase 1) — pure function ဖြစ်၍ DB မလိုဘဲ unit test လုပ်နိုင်ရန် နှင့် index.js ကို
 *   တဖြည်းဖြည်း သေးအောင် ခွဲရန်။
 * - လုပ်ဆောင်ပုံ (behavior) မပြောင်းပါ — index.js က ယခင်အတိုင်းပင် သုံးသည်။
 *
 * စည်းမျဉ်း (မပြောင်းရ)
 * - production (NODE_ENV === 'production') တွင် localhost dev origin မထည့်ရ။
 * - development/test တွင် localhost:5173 / 127.0.0.1:5173 ကို ခွင့်ပြုသည်။
 * - origin ကို normalize လုပ်သည် (trim · trailing slash ဖယ် · scheme+host lowercase)။
 */

// normalize: trailing slash ဖယ် · host ကို lowercase — browser ပို့သော Origin header နှင့်
// အတိအကျ ကိုက်ညီစေရန် (https://EXAMPLE.com/ ≠ https://example.com မဖြစ်စေရ)
export function normalizeOrigin(o) {
  return String(o || '')
    .trim()
    .replace(/\/$/, '')
    .replace(/^([a-z][a-z0-9+.-]*):\/\//, (_, p) => `${p.toLowerCase()}://`)
    .toLowerCase();
}

// · SITE_URL — အဓိက site origin · SITE_URLS — အပိုဆောင်း origin များ (comma-separated)
//   ဥပမာ — www/non-www · custom domain · VPS URL အများအပြား
export function buildAllowedOrigins(env = process.env) {
  const raw = [env.SITE_URL, ...String(env.SITE_URLS || '').split(',')];
  // 🔐 M-7 — Vite dev origin (localhost:5173) ကို development/test မှသာ whitelist ထဲ ထည့်သည် —
  // production (NODE_ENV=production) တွင် localhost origin ပါမနေရ (attacker က ကိုယ့်စက်ပေါ်မှာ
  // run နေသော စာမျက်နှာမှ API ခေါ်၍ မရစေရန်)။ production တွင်လည်း dev origin လိုပါက
  // SITE_URLS ထဲ ထည့်ရေးပါ (ဥပမာ staging server)။
  if (env.NODE_ENV !== 'production') {
    raw.push('http://localhost:5173', 'http://127.0.0.1:5173');
  }
  return [...new Set(raw.map(normalizeOrigin).filter(Boolean))];
}
