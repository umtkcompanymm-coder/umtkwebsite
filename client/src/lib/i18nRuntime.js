// ============================================================
//  i18n runtime bridge — React hook မဟုတ်သည့် helper များအတွက် ဘာသာပြန်
// ------------------------------------------------------------
//  ပြဿနာ: `Labels.jsx` (areaText · priceText · fmtNum · placementLabel …) နှင့်
//  `api.js` (formatMMKAmount) တို့သည် React component **မဟုတ်** သောကြောင့်
//  useLang() ကို ခေါ်၍ မရပါ။ ဒါပေမယ့် ၎င်းတို့ ထုတ်ပေးသည့် စာသားများ
//  ('သိန်း' · 'စတုရန်းပေ' · 'အနောက်' …) က UI မှာ တိုက်ရိုက် ပေါ်နေသည် —
//  English/中文 ရွေးလျှင် မြန်မာစာ ကျန်နေခဲ့သည်။
//
//  ဖြေရှင်း: LangProvider က လက်ရှိ t() ကို ဤနေရာတွင် မှတ်ထားပြီး helper များက
//  T() ဖြင့် ဖတ်သည် (i18next ၏ `i18n.t` — component အပြင်ဘက် သုံးသည့် ပုံစံအတိုင်း)။
//
//  အာမခံချက် ၃ ချက်
//   · Provider မရှိလျှင် (test / standalone) — **မူရင်းစာသား ပြန်သည်** (identity)
//   · မြန်မာ (lang === 'my') တွင် t() ကိုယ်တိုင် မူရင်းကို ပြန်သဖြင့် မြန်မာ UI လုံးဝ မထိ
//   · ဘာသာပြန် မရှိသေးသည့် စာသားလည်း မူရင်းအတိုင်း (t() ရဲ့ fallback အတိုင်း)
// ============================================================

const identity = (text) => text;
const BASE = 'my';
let current = identity;
let currentLang = BASE;

/** LangProvider မှ လက်ရှိ t() ကို သတ်မှတ်သည် (render body တွင် ခေါ်သည်) */
export function setTranslator(fn, lang) {
  current = typeof fn === 'function' ? fn : identity;
  currentLang = typeof lang === 'string' && lang ? lang : BASE;
}

/** Provider unmount (test များကြား) တွင် မူရင်း အခြေအနေသို့ ပြန်ထားသည် */
export function resetTranslator() {
  current = identity;
  currentLang = BASE;
}

/** စာသားတစ်ခုကို လက်ရှိ ဘာသာစကားသို့ ပြန်သည် (hook မလိုပါ) */
export function T(text) {
  return current(text);
}

/** လက်ရှိ ဘာသာစကား ကုဒ် ('my' | 'en' | 'zh') — စာသား ဆက်စပ်ရိုက်သည့် helper များအတွက် */
export function currentLangCode() {
  return currentLang;
}
