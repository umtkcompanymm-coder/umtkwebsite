// ============================================================
//  Lighthouse CI budget — pure logic (no fs / no network / no Chrome)
//
//  `scripts/lh-ci.mjs` က ဤ module ကို သုံး၍ —
//    · မည်သည့် စာမျက်နှာများကို မည်သည့် preset (desktop/mobile) ဖြင့် စစ်မည် (audit plan)
//    · စာမျက်နှာ တစ်ခုချင်းအတွက် threshold (အနိမ့်ဆုံး ရမှတ်) ကို env မှ ဆွဲထုတ်သည်
//
//  ⚠️ ဤဖိုင်၏ အဓိက အခန်းကဏ္ဍ — threshold သည် **စာမျက်နှာ အုပ်စု** အလိုက် ကွဲသည်။
//     အများပြည်သူ စာမျက်နှာ (public) → မြင့်သော threshold (perf 0.90)
//     အုပ်ချုပ်ရေး စာမျက်နှာ (admin, `/app/**`) → admin app bundle ကြီးသဖြင့် နိမ့်သည်
//     (တိုင်းတာချက် 2026-09-16: perf 57–58 · seo 66 — MAINTENANCE-AUDIT #6)
//
//  ⚠️ admin စာမျက်နှာများသည် login cookie လိုသည် — threshold မီ/မမီ ဆုံးဖြတ်ရာတွင်သာ
//     မဟုတ်၊ **cookie မရလျှင် CI ကျရမည်** (cookie မပါဘဲ admin page စစ်လျှင် login
//     screen ကို စစ်မိပြီး "အတု အစိမ်း" ဖြစ်သည် — ဤဖိုင်က group ကို မှတ်ထားသည်)။
// ============================================================

/** Lighthouse category id များ (lh-ci.mjs က onlyCategories အဖြစ် သုံးသည်) */
export const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];

/** မူလ threshold (public · desktop) — ယခင် lh-ci.mjs ၏ တန်ဖိုးများ အတိုင်း */
export const BASE_DEFAULTS = {
  performance: 0.9,
  accessibility: 0.95,
  'best-practices': 0.95,
  seo: 0.95,
};

/**
 * အုပ်စု အလိုက် မူလ threshold (base ကို override လုပ်သည်)။
 * admin ကို နိမ့်ထားခြင်းသည် "ရပြီ" ဟု ဆိုလိုခြင်း **မဟုတ်ပါ** — မြင့်မားစွာ ထားလျှင်
 * ကြီးသော admin bundle ကြောင့် CI သည် runner အပေါ် မူတည်၍ တလှည့်စီ ကျနိုင်သည်။
 * ဤတန်ဖိုးများသည် "တိုင်းတာချက် အောက် မဆင်းရ" သတ်မှတ်ချက် (floor) ဖြစ်သည်။
 *
 * တိုင်းတာချက် (2026-09-23 · local server + authenticated admin session):
 *   · `/app` desktop → perf 0.99 · mobile (4× CPU simulate) → 0.87–0.88 · seo 0.66 (မြဲ)
 *   · `/app/properties` desktop → 0.99
 *   (2026-08-17 report-admin-*.json ၏ 0.57–0.58 သည် **mobile emulation ဖြင့် တိုင်းထားသည်** —
 *    desktop report ထဲပါ screenEmulation ကို ပြန်ကြည့်ပါ; ထိုအချိန်က lh-ci ၏ desktop preset bug။
 *    ထို့ကြောင့် "admin desktop 57" သည် တကယ် mobile တိုင်းတာချက် ဖြစ်သည်။)
 *
 * ပိုကောင်းလာသည့် အခါတိုင်း ဤ default ကို တင်ပါ (သို့) `LH_PERF_MIN_ADMIN` ဖြင့် override လုပ်ပါ။
 */
export const GROUP_DEFAULTS = {
  public: {},
  admin: { performance: 0.6, seo: 0.6 },
};

export const GROUPS = Object.keys(GROUP_DEFAULTS);
export const PRESETS = ['desktop', 'mobile'];

/**
 * category → env token။ ဤ project သည် 2026-09 ကတည်းက အတိုကောက် token များကို
 * သုံးလာသည် (`LH_PERF_MIN` · `LH_A11Y_MIN` · `LH_BP_MIN` · `LH_SEO_MIN` — lighthouse/README.md)
 * ထို့ကြောင့် တရားဝင် token သည် အတိုကောက်သာ — ရှိပြီးသား env/စာရွက်စာတမ်း မကျိုးစေရ။
 */
export const ENV_TOKENS = {
  performance: 'PERF',
  accessibility: 'A11Y',
  'best-practices': 'BP',
  seo: 'SEO',
};

const num = (v, fallback) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * စာမျက်နှာ path သည် အုပ်ချုပ်ရေး app (`/app`, `/app/...`) လား။
 * Portal (`/portal/**`) ကို admin အုပ်စုထဲ မထည့်ပါ — သီးသန့် အကောင့် role လိုသည်။
 * @param {string} page
 * @returns {boolean}
 */
export function isAdminPage(page) {
  return page === '/app' || page.startsWith('/app/');
}

/**
 * path နှင့် preset အတွက် report ဖိုင် slug။
 * ဥပမာ → `app-properties.desktop` · `home.mobile` · `properties-29.desktop`
 * @param {string} page
 * @param {string} preset
 * @returns {string}
 */
export function slugFor(page, preset) {
  const base = page === '/' ? 'home' : page.replace(/^\//, '').replace(/[/?#]+/g, '-').replace(/-+$/, '').replace(/:/g, '-');
  return `${base || 'root'}.${preset}`;
}

/** category → env token (LH_<TOKEN>_MIN…) */
function envToken(category) {
  return ENV_TOKENS[category] || String(category).toUpperCase().replace(/[^A-Z0-9]+/g, '_');
}

/**
 * threshold တစ်ခုအတွက် **env** key များ (အုပ်စု-scoped က အရင်၊ ထို့နောက် preset၊ ထို့နောက် base)။
 * ⚠️ ဤစာရင်းထဲတွင် **အုပ်စု default** မပါ — ၎င်းသည် env မဟုတ်ဘဲ code ထဲက တန်ဖိုးဖြစ်ပြီး
 * `resolveThreshold()` တွင် group-scoped env နှင့် preset/base env ကြား၌ ထားထားသည်။
 *   LH_PERF_MIN_ADMIN_MOBILE → LH_PERF_MIN_ADMIN → [admin default] → LH_PERF_MIN_MOBILE → LH_PERF_MIN
 * `public` အတွက် group-scoped key ကို အသုံးမပြု (`LH_PERF_MIN_PUBLIC`) — base key ကသာ ကိုယ်စားပြုသည်။
 * @param {string} category
 * @param {{group?:string, preset?:string}} ctx
 * @returns {string[]}
 */
export function thresholdEnvKeys(category, { group = 'public', preset = 'desktop' } = {}) {
  const cat = envToken(category);
  const keys = [];
  if (group !== 'public') {
    keys.push(`LH_${cat}_MIN_${group.toUpperCase()}_${preset.toUpperCase()}`, `LH_${cat}_MIN_${group.toUpperCase()}`);
  }
  keys.push(`LH_${cat}_MIN_${preset.toUpperCase()}`, `LH_${cat}_MIN`);
  return keys;
}

const explicit = (env, key) => env[key] !== undefined && String(env[key]).trim() !== '';

/**
 * စာမျက်နှာ · အုပ်စု · preset တစ်ခုအတွက် threshold။ အစဉ် —
 *   ① group-scoped env (LH_PERF_MIN_ADMIN[_MOBILE])
 *   ② **group default** (lhBudget.js — admin သည် ကိုယ်ပိုင် floor ရှိသည်)
 *   ③ preset env (LH_PERF_MIN_MOBILE) ④ base env (LH_PERF_MIN) ⑤ base default
 *
 * ⚠️ ② က ③④ ကို ဖြတ်သည် — မဟုတ်လျှင် `LH_PERF_MIN=0.90` (public အတွက် သတ်မှတ်သည်) သည်
 * admin ကိုပါ တစ်ပါတည်း 0.90 သို့ တင်လိမ့်မည် — အများပြည်သူ gate တစ်ခုတည်း ပြောင်းလိုက်ရုံနှင့်
 * admin budget ပျောက်သည်။ ဤစာရင်းသည် "admin ကို သီးသန့်" ဆိုသည့် အဓိပ္ပာယ်ကို ကာသည်။
 * @param {object} opts
 * @param {string} opts.category
 * @param {string} [opts.group]
 * @param {string} [opts.preset]
 * @param {Record<string,string|undefined>} [opts.env]
 * @returns {number}
 */
export function resolveThreshold({ category, group = 'public', preset = 'desktop', env = {} }) {
  const keys = thresholdEnvKeys(category, { group, preset });
  const groupKeys = group === 'public' ? [] : keys.slice(0, 2);
  for (const key of groupKeys) if (explicit(env, key)) return num(env[key], BASE_DEFAULTS[category]);

  const groupDefault = GROUP_DEFAULTS[group]?.[category];
  if (groupDefault !== undefined) return groupDefault;

  for (const key of keys.slice(groupKeys.length)) if (explicit(env, key)) return num(env[key], BASE_DEFAULTS[category]);
  return BASE_DEFAULTS[category];
}

/** စာမျက်နှာ တိုင်း၏ category အားလုံးအတွက် threshold object */
export function thresholdsFor({ group = 'public', preset = 'desktop', env = {} }) {
  return Object.fromEntries(CATEGORIES.map((c) => [c, resolveThreshold({ category: c, group, preset, env })]));
}

const splitList = (v) =>
  String(v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * env မှ audit plan တည်ဆောက်သည် — [{preset, group, pages:[path…]}…]
 *
 * Env:
 *   LH_CI_PRESETS            desktop (default) | desktop,mobile | mobile   (LH_CI_PRESET ဟောင်းလည်း ရ)
 *   LH_CI_PAGES              public စာမျက်နှာ (desktop)   default /,/properties,/contact,/login
 *   LH_CI_PAGES_MOBILE       public စာမျက်နှာ (mobile)    default /  (mobile run သည် ကြာသဖြင့် တစ်ခုသာ)
 *   LH_CI_ADMIN              '1' ဖြစ်လျှင် admin စာမျက်နှာများ ပါဝင်သည်
 *   LH_CI_ADMIN_PAGES        admin စာမျက်နှာ (non-mobile) default /app,/app/properties
 *   LH_CI_ADMIN_PAGES_MOBILE admin စာမျက်နှာ (mobile)     default /app
 * @param {Record<string,string|undefined>} [env]
 * @returns {Array<{preset:string, group:string, pages:string[]}>}
 */
export function buildAuditPlan(env = {}) {
  // LH_CI_PRESET (singular — ယခင် အမည်) ကိုပါ လက်ခံသည်
  const presetEnv = env.LH_CI_PRESETS || env.LH_CI_PRESET;
  const presets = splitList(presetEnv).length ? splitList(presetEnv) : ['desktop'];
  const wantAdmin = String(env.LH_CI_ADMIN || '') === '1';
  const publicDesktop = splitList(env.LH_CI_PAGES).length ? splitList(env.LH_CI_PAGES) : ['/', '/properties', '/contact', '/login'];
  const publicMobile = splitList(env.LH_CI_PAGES_MOBILE).length ? splitList(env.LH_CI_PAGES_MOBILE) : ['/'];
  const adminDesktop = splitList(env.LH_CI_ADMIN_PAGES).length ? splitList(env.LH_CI_ADMIN_PAGES) : ['/app', '/app/properties'];
  const adminMobile = splitList(env.LH_CI_ADMIN_PAGES_MOBILE).length ? splitList(env.LH_CI_ADMIN_PAGES_MOBILE) : ['/app'];

  const plan = [];
  for (const preset of presets) {
    if (!PRESETS.includes(preset)) throw new Error(`မသိသော preset: ${preset} (desktop|mobile သာ)`);
    const pages = preset === 'mobile' ? publicMobile : publicDesktop;
    plan.push({ preset, group: 'public', pages });
    if (wantAdmin) {
      plan.push({ preset, group: 'admin', pages: preset === 'mobile' ? adminMobile : adminDesktop });
    }
  }
  return plan;
}
