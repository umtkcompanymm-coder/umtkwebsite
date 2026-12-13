import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, setMoneyUnit } from '../api.js';
import { applyThemeVars } from '../lib/theme.js';
import { useLang } from './LangContext.jsx';
import { mergeDropdowns } from '../components/Labels.jsx';

const SettingsContext = createContext(null);

// ကိုယ်ပိုင် (per-user / per-visitor) dark mode + glass effect ရွေးချယ်မှု — browser မှာ သိမ်းသည်
// scope: 'guest' (website visitor) သို့မဟုတ် logged-in user id
const prefKey = (scope, name) => `re_pref_${name}_${scope}`;

export const FONT_STACKS = {
  pyidaungsu: '"Pyidaungsu", "Segoe UI", "Noto Sans Myanmar", "Padauk", system-ui, -apple-system, sans-serif',
  system: '"Segoe UI", "Noto Sans Myanmar", "Pyidaungsu", "Padauk", system-ui, -apple-system, sans-serif',
};

// ပထမဆုံး render တည်းက မှန်သော နာမည်/logo ပေါ်ရန် — ထို ဘာသာစကားအတွက် localStorage brand cache
// (သို့) server ထည့်ပေးသော <meta name="re-brand"> မှ ချက်ချင်းဖတ် (async /api/settings fetch ကို
// မစောင့်ရ — ဝင်ချိန်တွင် 'အိမ်ခြံမြေစနစ်' + 🏠 ခဏပြတဲ့ flash ကာကွယ် · hero စာသားပါ မပြောင်းတော့ဘဲ CLS မဖြစ်)
// ⚠️ function အဖြစ် ထားသည် (module-load တွင် တစ်ခါတည်း မတွက်ရ) — ဘာသာစကား ပြောင်းလျှင်
// ထို ဘာသာစကား၏ တန်ဖိုးကို ပြန်ဖတ်ရမည်။
function readBrand(lang = langOf()) {
  try {
    const injected = (() => {
      try {
        const m = document.querySelector('meta[name="re-brand"]');
        return m ? JSON.parse(m.getAttribute('content') || 'null') : null;
      } catch { return null; }
    })();
    // ⚠️ ဤ cache ကို **server meta ထက် ဦးစားပေး**သည် (ဘာသာစကား အလိုက် သိမ်းထားသဖြင့်)။
    // server meta သည် request တွင် ဘာသာစကား မပါသဖြင့် **မြန်မာမူရင်း** သာ ဖြစ်သည် —
    // 中文/English သုံးသူ ပထမ paint တွင် မြန်မာလို (သို့) အရင် ဘာသာစကားအတိုင်း ပေါ်မည့်အစား
    // ဤ ဘာသာစကားအတွက် ယခင် ရရှိထားသည့် တန်ဖိုးကို ပြသည် (CLS/flash ကာကွယ်)။
    const b = JSON.parse(localStorage.getItem(BRAND_CACHE_KEY(lang)) || 'null') || injected;
    if (b && (b.name || b.logo)) {
      // server meta (re-brand) က hero သာမက about/contact/social fields ပါ ထည့်ပေးသည် —
      // footer + contact card ပထမဆုံး render တည်းက ပြည့်စုံစေရန် (short pages တွင် footer က viewport အတွင်းမို့
      // settings နောက်ကျမှ ရောက်လာလျှင် reflow/CLS ဖြစ်သည်)
      return {
        company_name: b.name || '', tagline: b.tagline || '', logo: b.logo || '', primary_color: b.theme || '',
        about: b.about || '',
        // 🧱 about_trust — /about တြင် ကတ် ၄ ခု၏ စာသား (admin မှ ပြင်နိုင်)။ ဒီ key မပါလျှင်
        // ပထမ paint တြင် default (တို) ကတ်များ ပေါ်ပြိး /api/settings ရောက်ချိန် စာသား ရှည်လာ၍
        // footer တွန်းချခံရသည် (CLS 0.49 · /contact perf 0.79 — 2026-12-07 Lighthouse)။
        about_trust: b.about_trust || '',
        phone: b.phone || '', phone2: b.phone2 || '', phone3: b.phone3 || '',
        email: b.email || '', open_hours: b.open_hours || '', address: b.address || '',
        whatsapp: b.whatsapp || '', viber: b.viber || '', telegram: b.telegram || '',
        facebook: b.facebook || '', tiktok: b.tiktok || '', youtube: b.youtube || '',
        instagram: b.instagram || '', linkedin: b.linkedin || '', x: b.x || '', website: b.website || '',
        // Public site မှ render လုပ်သော ကျန် keys — meta ထဲ ပါ၍ fetch ပြီးနောက် မလိုအပ်ဘဲ
        // app-wide re-render မဖြစ်စေရန် ကနဦး settings တွင် ပြည့်စုံစွာ ထည့်ထားသည်
        accent_color: b.accent_color || '', secondary_color: b.secondary_color || b.extra?.secondary_color || '', dropdown_options: b.dropdown_options || '',
        font_family: b.font_family || '', font_scale: b.font_scale || '', glass_blur: b.glass_blur || '',
        logo_bg: b.logo_bg || '', logo_padding: b.logo_padding || '', logo_shape: b.logo_shape || '',
        logo_size: b.logo_size || '', money_unit: b.money_unit || '',
        dark_mode: b.dark_mode || '', glass_effect: b.glass_effect || '',
        brand_hero: b.brand_hero || '',
      };
    }
  } catch { /* silent */ }
  return null;
}

// ယခင် (ဘာသာစကား မခွဲထားသည့်) cache များကို ဖျက်သည် — ထိုအထဲတွင် ကျန်ခဲ့သည့် ဘာသာပြန်
// (ဥပမာ 中文 ဖတ်ထားချိန် ရေးခဲ့သော address) ကို English UI က ပြန်မယူစေရန် (တကယ် ဖြစ်ခဲ့သည့် bug)
function clearLegacyCaches() {
  try {
    localStorage.removeItem(LEGACY_SETTINGS_CACHE_KEY);
    localStorage.removeItem(LEGACY_BRAND_CACHE_KEY);
  } catch { /* silent */ }
}

// ============================================================
//  Settings short-TTL cache (localStorage) — page load တိုင်း /api/settings မခေါ်ရန်
//  TTL 30s — server ၏ anonymous Cache-Control: public, max-age=30 နှင့် တပြေးညီ
//  (server cache ထက် ပိုကြာမသိမ်း — အချက်အလက် stale မဖြစ်စေရန်)
//
//  ⚠️ cache key သည် **ဘာသာစကား အလိုက်** ဖြစ်ရမည် ('re_settings_cache_zh' စသည်) —
//  /api/settings က ?lang= အလိုက် address/open_hours/tagline/about များကို ဘာသာပြန်ပြသသည်။
//  key ကို မခွဲလျှင် 中文 ဖတ်ထားသည့် payload ကို English UI က cache ထဲမှ ပြန်ယူပြီး
//  ဆက်တင် စာသား (ဆက်သွယ်ရန်/ဖွင့်ချိန်/နိဒါန်း) သည် 中文 လိုပဲ ကျန်နေမည် (တကယ် ဖြစ်ခဲ့သည်)။
// ============================================================
const langOf = () => {
  try { return (localStorage.getItem('site_lang') || 'my').slice(0, 5) || 'my'; } catch { return 'my'; }
};
const SETTINGS_CACHE_KEY = (lang = langOf()) => `re_settings_cache_${lang}`;
const BRAND_CACHE_KEY = (lang = langOf()) => `re_brand_cache_${lang}`;
const LEGACY_SETTINGS_CACHE_KEY = 're_settings_cache';
const LEGACY_BRAND_CACHE_KEY = 're_brand_cache';
const SETTINGS_CACHE_TTL = 30 * 1000;

// localStorage တွင် မသိမ်းသင့်သော fields — SMTP/mail လျှို့ဝှက်ချက်များ (server ၏ SMTP_PRIVATE_KEYS နှင့် ကိုက်) +
// logo_data (base64 ဖြင့် ကြီးမားသော DB-fallback ပုံ — client က မသုံး၊ /uploads/brand မှ ကျွေးသည်)
// ⚠️ **credential keys (server/src/routes/settings.js → CREDENTIAL_KEYS) ကိုပါ ထည့်ရမည်** —
// admin session cookie ပါသော request (website ကြည့်နေသည့် admin ပါ) တွင် server သည် secrets ပါ ပြန်သည်။
// ဤစာရင်းထဲ မပါလျှင် ၎င်းတို့သည် localStorage ထဲ plaintext ရောက်သွားသည် (2026-09-22 တွင် ဤ drift တွေ့ပြီး ဖြည့်သည်)
const SETTINGS_CACHE_STRIP = ['smtp_enabled', 'smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'notify_email', 'mail_api', 'mail_api_key', 'mail_from_email', 'mail_from_name', 'logo_data', 'tg_token', 'mega_password', 'gemini_api_key', 'google_maps_api_key'];

function sanitizeForCache(s) {
  if (!s) return s;
  const out = { ...s };
  for (const k of SETTINGS_CACHE_STRIP) delete out[k];
  return out;
}

// admin (full) settings ရှိ/မရှိ — SMTP ကဲ့သို့ admin-သာ fields ပါမှသာ full ဟု သတ်မှတ်သည်
// (AdminPanel.jsx ရှိ helper နှင့် တူညီ — /app ↔ website ကူးပြောင်းမှု ဆုံးဖြတ်ရန်)
function isFullSettings(s) {
  return !!s && typeof s === 'object' && ('smtp_enabled' in s || 'notify_email' in s);
}

// သက်တမ်းကုန်ပြီး (stale) cache ကိုပါ ပြန်ပေးနိုင်ရန် — readStale သတ်မှတ်လျှင် TTL မစစ်
function readCachedSettings(readStale = false, lang = langOf()) {
  try {
    const c = JSON.parse(localStorage.getItem(SETTINGS_CACHE_KEY(lang)) || 'null');
    if (c && c.data && (readStale || typeof c.ts === 'number' && Date.now() - c.ts < SETTINGS_CACHE_TTL)) {
      return c.data;
    }
  } catch { /* silent */ }
  return null;
}

function writeCachedSettings(data, lang = langOf()) {
  try {
    localStorage.setItem(SETTINGS_CACHE_KEY(lang), JSON.stringify({ ts: Date.now(), data: sanitizeForCache(data) }));
  } catch { /* silent — private mode / quota */ }
}

export function SettingsProvider({ children }) {
  // 🌐 လက်ရှိ ဘာသာစကား — settings ထဲက စာသား (address/open_hours/tagline/about စသည်) သည်
  // server မှ ?lang= အလိုက် ဘာသာပြန်လာသဖြင့် **ဘာသာစကား ပြောင်းတိုင်း ပြန်ဆွဲရမည်**။
  // (မယူလျှင် — footer/contact card သည် အရင် ဘာသာစကားအတိုင်း ဆက်ကျန်နေမည်)
  const { lang } = useLang();
  // ကနဦး settings — ထို ဘာသာစကား၏ short-TTL cache လတ်ဆတ်နေလျှင် အပြည့်အစုံ (dropdowns/အရောင်များ ပါ)
  // ချက်ချင်း ရသည် (fetch ပြီးမှသာ အပြည့်အစုံ ရမည့် ယခင်နည်းထက် ပထမဆုံး render တည်းက မှန်သည်)
  const [settings, setSettings] = useState(() => readCachedSettings(false, lang) || readBrand(lang));
  // admin full settings ဆွဲယူ၍ မရချိန် error စာ — SettingsGate က ErrorState + retry ပြရန် သုံးသည်
  // (ယခင်က Skeleton ထာဝရ လည်နေပြီး user က "အကြာကြီးပဲ" ဖြစ်နေခဲ့သည် — error ကို surface မလုပ်ခဲ့ခြင်းကြောင့်)
  const [settingsError, setSettingsError] = useState(null);
  // dropdown စာရင်းများ (Admin မှ ပြင်ဆင်နိုင်) — settings နှင့် အတူ ဖြည့်ပေး
  const dropdowns = settings ? mergeDropdowns(settings.dropdown_options) : null;
  // scope — logged-in user id (admin) သို့မဟုတ် 'guest' (website visitor)
  const [scope, setScope] = useState('guest');
  // ကိုယ်ပိုင်ရွေးချယ်မှု — null = စနစ် (Admin) ဆက်တင်အတိုင်း လိုက်ရန်
  // ကနဦး 'guest' scope အတွက် localStorage မှ ချက်ချင်းဖတ် (reload တွင် theme flash မဖြစ်ရန်)
  const [personalDark, setPersonalDarkState] = useState(() => {
    const d = localStorage.getItem(prefKey('guest', 'dark'));
    return d === null ? null : d === '1' ? '1' : '0';
  });
  const [personalGlass, setPersonalGlassState] = useState(() => {
    const g = localStorage.getItem(prefKey('guest', 'glass'));
    return g === null ? null : g === '1' ? '1' : '0';
  });
  // ကိုယ်ပိုင် Theme အရောင် (primary/accent) — scope အလိုက် localStorage တွင် JSON သိမ်း
  const [personalTheme, setPersonalThemeState] = useState(() => {
    try {
      const t = JSON.parse(localStorage.getItem(prefKey('guest', 'theme')) || 'null');
      return t && t.primary ? t : null;
    } catch { return null; }
  });

  // ထိုအသုံးပြုသူ (scope) ၏ ကိုယ်ပိုင်ရွေးချယ်မှုသာ ဖတ်သည် — User အလိုက် သီးခြား။
  // (user A ပြောင်းလဲမှုက user B နှင့် website (guest) ကို မထိစေရန် — guest မှ အမွေမယူပါ)
  const readPref = (sc, name) => localStorage.getItem(prefKey(sc, name));
  // လက်ရှိ scope (Admin = user id / Website = guest) ၏ သော့တစ်ခုတည်းသို့သာ ရေးသည် —
  // User တစ်ဦးက ချိန်းတိုင်း အကုန်လိုက်ချိန်းမည့် အပြုအမူ မဖြစ်စေရန်
  const writePref = (name, val) => {
    if (val === null) localStorage.removeItem(prefKey(scope, name));
    else localStorage.setItem(prefKey(scope, name), val);
  };

  // scope ပြောင်းတိုင်း ထိုအသုံးပြုသူ၏ ကိုယ်ပိုင်ရွေးချယ်မှုကို ပြန်ဖတ်
  const loadPersonal = (sc) => {
    const d = readPref(sc, 'dark');
    const g = readPref(sc, 'glass');
    setPersonalDarkState(d === null ? null : d === '1' ? '1' : '0');
    setPersonalGlassState(g === null ? null : g === '1' ? '1' : '0');
    try {
      const t = JSON.parse(readPref(sc, 'theme') || 'null');
      setPersonalThemeState(t && t.primary ? t : null);
    } catch { setPersonalThemeState(null); }
  };
  useEffect(() => { loadPersonal(scope); }, [scope]);

  const setPersonalScope = (sc) => { if (sc !== scope) setScope(sc || 'guest'); };
  const setPersonalDark = (v) => { // v: '1' | '0' | null
    const val = v === null ? null : v === '1' ? '1' : '0';
    writePref('dark', val);
    setPersonalDarkState(val);
  };
  const setPersonalGlass = (v) => {
    const val = v === null ? null : v === '1' ? '1' : '0';
    writePref('glass', val);
    setPersonalGlassState(val);
  };
  // ကိုယ်ပိုင် Theme အရောင် — v: { primary, accent, secondary } | null
  const setPersonalTheme = (v) => {
    if (v === null) writePref('theme', null);
    else writePref('theme', JSON.stringify({ primary: v.primary, accent: v.accent, secondary: v.secondary }));
    setPersonalThemeState(v === null ? null : { primary: v.primary, accent: v.accent, secondary: v.secondary });
  };

  // full (admin) settings ကို memory ထဲ ခဏသိမ်း — /app ထပ်ဝင်တိုင်း (website ↔ admin ကူးပြောင်း)
  // admin settings ကို ပြန်မဆွဲရန် (skeleton loading မြန်သည်) · secrets က memory ထဲသာ — localStorage မရေး
  const FULL_MEM_TTL = 60 * 1000;
  const fullMemRef = useRef(null); // { at, data }
  // admin (full) settings fetch မအောင် (transient network / ဆာဗာ ခဏပြတ်) — skeleton မှာ ရစ်နေမည့်အစား
  // ခဏစောင့်ပြီး ပြန်ကြိုးစားသည် (self-heal — AdminPanel စာမျက်နှာများသည် full settings မရမချင်း
  // PageSkeleton ပြသောကြောင့် ထာဝရ skeleton ဖြစ်ခြင်းကို ကာကွယ်ရန်)
  const retryRef = useRef(null);
  const cancelRetry = () => { if (retryRef.current) { clearTimeout(retryRef.current); retryRef.current = null; } };
  // unmount ချိန်တွင် pending retry ပိတ် (state update after unmount warning ရှောင်)
  useEffect(() => () => cancelRetry(), []);

  const load = async (force = false, bypassMem = false) => {
    // short-TTL cache လတ်ဆတ်နေလျှင် — /api/settings ကို လုံးဝ မခေါ် (DB round-trip + network သက်သာ)
    // force (Admin သိမ်းပြီးနောက် refresh) ဆိုလျှင် အမြဲ fetch
    // ⚠️ cache ကို **လက်ရှိ ဘာသာစကား** ဖြင့် ရှာသည် — အခြား ဘာသာစကား၏ payload ကို
    // ပြန်မယူစေရ (မဟုတ်လျှင် English UI တွင် 中文 ဆက်တင် စာသား ကျန်နေမည်)
    if (!force) {
      const cached = readCachedSettings(false, lang);
      if (cached) {
        // ⚠️ full (admin) settings ရှိပြီးသားကို public cache နဲ့ မအစားထိုးပါ — cache သည်
        // admin-သာ keys (SMTP စသည်) ပါသော full payload မဟုတ်လို့ ဤသို့ ပြန်စိုက်မိလျှင်
        // website သွားပြီး admin ပြန်ဝင်တိုင်း settings refetch + Skeleton ပြန်ပေါ်နေမည်
        setSettings((prev) => (isFullSettings(prev) ? prev : cached));
        return;
      }
    }
    // Admin full settings — memory cache (60s) — refresh() ကသာ bypass (သိမ်းပြီးနောက် fresh ရရန်)
    // ⚠️ force=true ဖြစ်လျှင် memory cache ကိုပါ bypass — public cache (smtp_enabled မပါ) ကို admin settings အဖြစ် မသုံးစေရန်
    if (!bypassMem && !force) {
      const mc = fullMemRef.current;
      if (mc && Date.now() - mc.at < FULL_MEM_TTL) { setSettings(mc.data); return; }
    }
    try {
      // api.js က လက်ရှိ ဘာသာစကားကို ?lang= အဖြစ် တပ်ပေးသည် (i18nRuntime ၏ currentLangCode မှ —
      // localStorage မဟုတ်သဖြင့် ဘာသာစကား ပြောင်းပြီးချိန် အဟောင်း မဖတ်မိ)
      // timeout 15s — မူလ 40s × 2 attempts (api retry) ဆိုလျှင် error surface ဖြစ်ချိန် ~82s ကြာသည်;
      // 15s ဆိုလျှင် ~32s တွင် ErrorState/ပြန်ကြိုးစား ပြနိုင်ပြီး နောက်ကွယ်တွင် auto-retry ဆက်သွားသည်
      const res = await api.get('/api/settings', { timeout: 15000 });
      // ⚠️ /app (force) တွင် admin-သာ fields (smtp_enabled/notify_email) မပါသော payload လက်ခံမရ —
      // session cookie မမှန်/သက်တမ်းကုန် ဖြစ်နေလျှင် ဆာဗာက anonymous (ဖြတ်ထားသော) settings ပြန်ပို့သည်။
      // ထိုသို့ ဖြစ်လျှင် isFullSettings=false → AdminPanel က skeleton ပြမည် — ဒါကို ပျက်ကွက်မှု
      // အဖြစ် သတ်မှတ်၍ retry လုပ်သည် (ခဏတာ မှားနေခြင်းဆိုလျှင် ပြန်ကောင်းမည်)
      if (force && !isFullSettings(res.settings)) throw new Error('admin settings incomplete');
      if (force) {
        // Admin (/app) — smtp ကဲ့သို့ admin-သာ fields ပြည့်စုံရန် အပြည့်အစုံ ထည့်
        setSettings(res.settings);
        fullMemRef.current = { at: Date.now(), data: res.settings };
      } else {
        // Public site — visible keys အကုန် တူနေလျှင် state မပြောင်း (React က re-render ရှောင်သည်) —
        // server ထည့်ပေးသော re-brand meta က visible keys ကို ကြိုပြီးသား ပါ၍ ဒီ fetch သည်
        // dropdown_options စသည် ပြောင်းမှသာ ပြန်ဆွဲရန် — မလိုအပ်သော app-wide re-render (long task → TBT) ကို ရှောင်သည်
        setSettings((prev) => {
          if (!prev) return res.settings;
          // ⚠️ anonymous (public) payload ဖြင့် admin (full) settings ကို မချပါ —
          // (website fetch က admin fetch ထက် နောက်ကျမှ ရောက်လျှင် ပင် skeleton ပြန်မပေါ်စေရန်)
          if (isFullSettings(prev)) return prev;
          for (const k of Object.keys(prev)) {
            if (String(prev[k] ?? '') !== String(res.settings[k] ?? '')) return res.settings;
          }
          return prev;
        });
      }
      writeCachedSettings(res.settings, lang);
      setSettingsError(null); // အောင်ပြီ — error state ရှင်း
      cancelRetry(); // အောင်ပြီ — pending retry ရှိလျှင် ရပ်
    } catch (e) {
      // network ပြဿနာ / full payload မရ — ရှိပြီးသား full settings ကို မဖျက်ပါ ({ } ဖြင့် အစားမထိုး —
      // ထိုသို့ဆိုလျှင် AdminPanel က skeleton ပြနေမည်) · သက်တမ်းကုန်နေသော cache ရှိလျှင် ၎င်းဖြင့် ပြန်ပြ
      setSettings((prev) => (isFullSettings(prev) ? prev : (readCachedSettings(true, lang) || prev)));
      // /app (full settings လို) ဆိုလျှင် — ၁၀ စက္ကန့်စောင့်ပြီး ပြန်ကြိုးစား (self-heal —
      // skeleton မှာ ထာဝရ ရစ်နေမည့်အစား ဆာဗာ ပြန်ရလျှင် အလိုအလျောက် ပေါ်လာသည်)
      if (force) {
        // 🔴 Skeleton ထာဝရ မဖြစ်စေရန် — ပထမ fail ချိန်မှာတင် error ပြပါ (auto-retry က နောက်ကွယ်တွင် ဆက်သွားပြီး
        // အောင်လျှင် gate က form သို့ အလိုအလျောက် ပြောင်းသည်)
        setSettingsError(e?.message && e.message !== 'admin settings incomplete'
          ? e.message
          : 'စနစ် ဆက်တင်များ ဆွဲယူ၍ မရပါ — အင်တာနက်/ဆာဗာ ချိတ်ဆက်မှု စစ်ပြီး ပြန်ကြိုးစားကြည့်ပါ');
        if (retryRef.current) return;
        retryRef.current = setTimeout(() => { retryRef.current = null; load(true, true); }, 10000);
      }
    }
  };

  // /app ↔ public ကူးပြောင်းမှုကို ခြေရာခံရန် — mount နှင့် /app ဝင်/ထွက်ချိန်တွင်သာ load ခေါ်ရန်
  // (/app အတွင်း page ရွေ့လျားမှုတိုင်း ပြန်မခေါ်ရန် — admin page တစ်ခုချင်းစီတွင် settings ထပ်မခေါ်ရ)
  const pathRef = useRef(null);
  useEffect(() => {
    // Admin webapp (/app) — smtp ကဲ့သို့ admin-သာ fields ပြည့်စုံရန် အမြဲ full fetch (cache မှ အရင်ပြသော်လည်း)
    // Website (/) — short-TTL cache လတ်ဆတ်နေလျှင် fetch လုံးဝ မလုပ်
    // public site မှ login ဝင်ပြီး /app သို့ ရောက်လျှင်လည်း ပြန်ခေါ်သည် — cache သည် public payload
    // (admin-သာ fields မပါ) ဖြစ်နေ၍ Email/SMTP ဆက်တင်များ ဗလာ ပေါ်နေနိုင်သည်
    const cur = location.pathname;
    const prev = pathRef.current;
    pathRef.current = cur;
    const wasApp = prev !== null && prev.startsWith('/app');
    const isApp = cur.startsWith('/app');
    // /app → /app ချင်း ကူးသည့်အခါ ပြန်မခေါ် — သို့သော် settings မပြည့်စုံသေးလျှင် (cold start timeout ကြောင့်) ပြန်ခေါ်ရန်
    if (prev !== null && wasApp === isApp && (!isApp || isFullSettings(settings))) return;
    load(isApp);
    // load သည် stable မဟုတ်သော်လည်း mount + /app ဝင်/ထွက်ချိန်များတွင်သာ ခေါ်ရန် ရည်ရွယ်သည် (deps ထဲ မထည့်)
  }, [location.pathname]);

  // 🌐 ဘာသာစကား ပြောင်းချိန် — settings ကို ထို ဘာသာစကားအတိုင်း ပြန်ဆွဲရမည်။
  // မလုပ်လျှင် footer/contact card မှ ဆက်သွယ်ရန် အချက်အလက် · ဖွင့်ချိန် · နိဒါန်း (about) · tagline
  // စသည့်တို့သည် အရင် ဘာသာစကားအတိုင်း ဆက်ကျန်နေမည် (English/မြန်မာ ပြောင်းလည်း 中文 လိုပဲ ကျန်နေသည့်
  // bug ၏ အရင်း)။ bypassMem=true — cache/memory ကို မယုံဘဲ အသစ် ဆွဲသည်။
  const prevLangRef = useRef(lang);
  useEffect(() => {
    if (prevLangRef.current === lang) return;
    prevLangRef.current = lang;
    // ယခင် (ဘာသာစကား မခွဲထားသည့်) cache များကို ဖျက် — 中文 ကျန်ခဲ့သည့် တန်ဖိုး မပြန်လာစေရ
    clearLegacyCaches();
    // /app တွင် ရှိလျှင် full settings (admin fields ပါ) ကို force ဖြင့် ပြန်ဆွဲ — မဟုတ်လျှင်
    // (public) cache/memory ကို မယုံဘဲ ပြန်ဆွဲသော်လည်း full payload မလိုပါ။
    load(location.pathname.startsWith('/app'), true);
  }, [lang]);

  useEffect(() => {
    if (!settings) return;
    // ငွေပမာဏ ပြသယူနစ် (သိန်း/ကုဋေ) — တစ်စနစ်လုံး ချက်ချင်း သက်ရောက်ရန်
    setMoneyUnit(settings.money_unit);
    const root = document.documentElement;
    // ကိုယ်ပိုင် Theme အရောင် ရှိလျှင် ၎င်းက စနစ်ဆက်တင်ကို လွှမ်းမိုးသည် (User အလိုက်)
    const primary = personalTheme?.primary || settings.primary_color;
    const accent = personalTheme?.accent || settings.accent_color;
    const secondary = personalTheme?.secondary || settings.secondary_color;
    applyThemeVars(root, primary, accent, secondary);
    const scale = parseFloat(settings.font_scale) || 1;
    root.style.setProperty('--font-scale', scale);
    root.style.setProperty('--app-font', FONT_STACKS[settings.font_family] || FONT_STACKS.pyidaungsu);
    // Logo နောက်ခံအရောင် — မထားရင် CSS fallback (sidebar ရဲ့ မူလ ဖြူဖျော့နောက်ခံ) ကို သုံးရန် var ကို ဖယ်ထား
    if (settings.logo_bg) root.style.setProperty('--logo-bg', settings.logo_bg);
    else root.style.removeProperty('--logo-bg');
    // Logo ပုံသဏ္ဍာန် / အရွယ်အစား / padding — Admin ရော Website ရော ချက်ချင်း သက်ရောက်ရန်
    const shape = settings.logo_shape || 'rounded';
    // Logo ပိုထင်ရှားရန် — မသတ်မှတ်ရသေးလျှင် မူလ 52px (နဂို 40px — sidebar/site header/login သုံးနေရာလုံး)
    root.style.setProperty('--logo-size', `${parseFloat(settings.logo_size) || 52}px`);
    root.style.setProperty('--logo-padding', `${Math.max(0, parseFloat(settings.logo_padding) || 0)}px`);
    root.style.setProperty('--logo-radius', shape === 'circle' ? '50%' : shape === 'square' ? '0px' : '22%');
    // Water Glass Effect — ဖွင့်ထားလျှင် glass-mode class ကို root မှာ ထား၍ CSS က နေရာများ (Login ကတ် / Admin topbar / Website header / Modal / Follow-up panel) တွင် backdrop blur သက်ရောက်စေသည်
    // Water Glass Effect — စနစ်ဆက်တင် (Admin) + ကိုယ်ပိုင်ရွေးချယ်မှု ပေါင်း
    // ကိုယ်ပိုင်ရွေးချယ်မှု ရှိလျှင် ၎င်းက စနစ်ဆက်တင်ကို လွှမ်းမိုးသည်
    root.classList.toggle('glass-mode', effGlass);
    root.style.setProperty('--glass-blur', `${Math.max(4, Math.min(32, parseFloat(settings.glass_blur) || 12))}px`);
    // Dark Mode — စနစ်ဆက်တင် + ကိုယ်ပိုင်ရွေးချယ်မှု
    root.classList.toggle('dark-mode', effDark);
    const title = document.querySelector('title');
    if (settings.company_name && title) title.textContent = settings.company_name;
    // og tags + theme-color + localStorage brand cache — နာမည်/အရောင် ပြောင်းလျှင် အကုန် ချက်ချင်း သက်ရောက်ရန်
    try {
      const ogTitle = document.querySelector('meta[property="og:title"]');
      if (ogTitle && settings.company_name) ogTitle.setAttribute('content', settings.company_name);
      const ogSite = document.querySelector('meta[property="og:site_name"]');
      if (ogSite && settings.company_name) ogSite.setAttribute('content', settings.company_name);
      if (settings.tagline) {
        const md = document.querySelector('meta[name="description"]');
        if (md) md.setAttribute('content', settings.tagline);
        const od = document.querySelector('meta[property="og:description"]');
        if (od) od.setAttribute('content', settings.tagline);
      }
      const tc = document.querySelector('meta[name="theme-color"]');
      if (tc && primary) tc.setAttribute('content', primary);
      // တင်ထားသော logo — tab icon + social preview (og:image) တွင် ကုမ္ပဏီ logo ပေါ်ရန်
      // (server က /favicon.ico မှလည်း ကျွေးသည် — ဒီဟာက dev/ချက်ချင်း သက်ရောက်ရန် ထပ်ဆင့်)
      if (settings.logo) {
        const absLogo = settings.logo.startsWith('http') ? settings.logo : location.origin + settings.logo;
        const fav = document.querySelector('link[rel="icon"]');
        if (fav) fav.setAttribute('href', absLogo);
        const ogImg = document.querySelector('meta[property="og:image"]');
        if (ogImg) ogImg.setAttribute('content', absLogo);
      }
      // နောက် refresh တွင် React မတင်မီ ချက်ချင်း မှန်သော နာမည် ပေါ်ရန် localStorage တွင် သိမ်း
      // (about/contact fields ပါ ထည့်သည် — footer/contact card ပထမဆုံး render ပြည့်စုံစေရန်)
      // ⚠️ ဘာသာစကား အလိုက် key — English UI သည် 中文 ဖတ်ထားချိန် ရေးထားသည့်
      // address/open_hours များကို ပထမ paint တွင် ပြန်မယူစေရ (reload ပြီးလည်း မကျန်စေရ)
      localStorage.setItem(BRAND_CACHE_KEY(lang), JSON.stringify({
        name: settings.company_name || '', tagline: settings.tagline || '', theme: primary || '',
        accent_color: accent || '', secondary_color: secondary || '', extra: { primary_color: primary || '', accent_color: accent || '', secondary_color: secondary || '' },
        logo: settings.logo || '', about: settings.about || '',
        phone: settings.phone || '', phone2: settings.phone2 || '', phone3: settings.phone3 || '',
        email: settings.email || '', open_hours: settings.open_hours || '', address: settings.address || '',
        whatsapp: settings.whatsapp || '', viber: settings.viber || '', telegram: settings.telegram || '',
        facebook: settings.facebook || '', tiktok: settings.tiktok || '', youtube: settings.youtube || '',
        instagram: settings.instagram || '', linkedin: settings.linkedin || '', x: settings.x || '', website: settings.website || '',
        brand_hero: settings.brand_hero || '',
      }));
    } catch { /* silent */ }
    // lang — brand cache ကို လက်ရှိ ဘာသာစကား key အောက်တွင် ရေးရန် (deps ထဲ ပါရမည်)
  }, [settings, personalDark, personalGlass, personalTheme, lang]);

  // ထိရောက်သော (effective) အခြေအနေ — personal pref ရှိလျှင် ၎င်း၊ မရှိလျှင် စနစ်ဆက်တင်
  const effDark = personalDark !== null ? personalDark === '1' : String(settings?.dark_mode) !== '0';
  const effGlass = personalGlass !== null ? personalGlass === '1' : String(settings?.glass_effect) === '1';

  // refresh — Admin ပြောင်းလဲမှုပြီးနောက် အမြဲ fresh fetch (memory cache မသုံးဘဲ)
  const refresh = () => load(true, true);
  // value ကို memo လုပ်ထားသည် — settings မပြောင်းသရွေ့ consumer အားလုံး re-render မဖြစ်စေရန်
  // (setPersonalScope/setPersonalDark ၃ ခုသည် scope ကိုသာ သုံး၍ deps တွင် scope ပါ — အမြဲ fresh ဖြစ်သည်)
  const value = useMemo(() => ({
    settings, settingsError, dropdowns, refresh,
    setPersonalScope, personalDark, personalGlass, setPersonalDark, setPersonalGlass,
    personalTheme, setPersonalTheme,
    effDark, effGlass,
  }), [settings, settingsError, dropdowns, scope, personalDark, personalGlass, personalTheme]);
  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export const useSettings = () => useContext(SettingsContext);
