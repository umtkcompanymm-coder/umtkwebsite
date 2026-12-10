import { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { setTranslator, resetTranslator } from '../lib/i18nRuntime.js';
// 🌐 first-paint dict များ — R17 (2026-12-02) မှစ၍ module သီးသန့် (lang-en.js/lang-zh.js က spread လုပ်သည်)
import EN_SITE from './lang-site-en.js';
import ZH_SITE from './lang-site-zh.js';

const LangContext = createContext(null);

// mm → en dictionary (website customer view UI strings — ဒေတာ (နာမည်/မြို့နယ် စသည်) ကိုမူ မပြောင်းပါ)
// ⚡ Eager subset — website (public) မှာ သုံးသော ဘာသာပြန်များသာ ပထမဆုံး bundle ထဲ ပါသည်
// (English ပြောင်းမှသာ လိုအပ် — မြန်မာ default အတွက် critical JS ~200KB သက်သာသည်)
// ကျန် 1600+ admin strings များကို lang-en.js (lazy chunk) မှ English ဖွင့်လျှင် ဆွဲသည်


// 🇨🇳 中文 — website (public) မှာ ပထမဆုံး အသုံးပြုသော ဘာသာပြန်များ (**EN_SITE နှင့် key တူရမည်** —
// lib/langKeys.test.js က တန်ဖိုး/ပမာဏ ကိုက်ညီမှုကို စစ်ပေးသည်)။
// ကျန် admin + website strings များကို lang-zh.js (lazy chunk) မှ 中文 ပြောင်းလျှင် ဆွဲသည်။
// 中文 မရှိသေးသော key များအတွက် fallback အစီအစဉ်: ZH_SITE/lang-zh.js → lang-en.js → မြန်မာ (မူရင်း)


// ဘာသာစကား ၃ မျိုး — ကူးပြောင်းရာ switcher များက ဤစာရင်းကို ဖတ်သည် (အသစ်ထည့်ရင် ဒီတစ်နေရာသာ)
export const LANGS = [
  { code: 'my', label: 'မြန်မာ' },
  { code: 'en', label: 'English' },
  { code: 'zh', label: '中文' },
];

// site (first paint) dictionary — EN_SITE / ZH_SITE
const SITE_DICTS = { en: EN_SITE, zh: ZH_SITE };

// full dictionary loaders — statically analyzable (Vite dynamic import map)
const DICT_LOADERS = {
  en: () => import('./lang-en.js'),
  zh: () => import('./lang-zh.js'),
};

// admin/portal-only half of the English dictionary — website visitors never fetch it;
// AdminLayout · PortalLayout က ensureAdminDict() ဖြင့် လိုအပ်မှ ဆွဲသည်
const ADMIN_DICT_LOADER = () => import('./lang-en-admin.js');

const has = (obj, key) => !!obj && Object.prototype.hasOwnProperty.call(obj, key);
const isLang = (v) => LANGS.some((l) => l.code === v);

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    try {
      const v = localStorage.getItem('site_lang');
      return isLang(v) ? v : 'my';
    } catch { return 'my'; }
  });
  // 🌐 ဘာသာစကား ပြောင်းသည့် အချိန်တည်းတွင် localStorage ကိုပါ ရေးသည် (effect ကို မစောင့်) —
  // React effect များသည် children → parent အစီအစဉ်ဖြင့် run သဖြင့် မူလ effect အတိုင်းဆိုလျှင်
  // ဒေတာ ဆွဲသည့် (children) effect များသည် 'site_lang' အဟောင်းကို ဖတ်မိပြီး ဘာသာစကား
  // အဟောင်း၏ ဒေတာ (ဆက်တင်/ကြော်ငြာ/ဆောင်းပါး) ကို ပြန်ရနိုင်သည်။ api.js သည်
  // currentLangCode() ကို ဦးစားပေးသဖြင့် မူလအတိုင်းလည်း မှန်သည် — ဤဟာက React အပြင်
  // ဖတ်သည့် နေရာများ (helper · ပြန်ဖွင့်ချိန်) အတွက် ထပ်ဆင့် အာမခံချက်။
  const setLang = useCallback((v) => {
    if (!isLang(v)) return;
    try { localStorage.setItem('site_lang', v); } catch { /* private mode */ }
    setLangState(v);
    // ♿ html lang ကို ချက်ချင်း update — effect မစောင့်ဘဲ screen reader ဘာသာစကား မှန်စေရန် (WCAG 3.1.2)
    document.documentElement.lang = v;
  }, []);
  // full dictionary (admin strings အပါအဝင်) — သက်ဆိုင်သည့် ဘာသာသို့ ပြောင်းမှသာ lazy ဆွဲ
  const [dicts, setDicts] = useState(() => ({ en: null, zh: null }));
  // admin dict ဆွဲပြီး/မပြီး — နှစ်ကြိမ် မ ဆွဲစေရ
  const [adminDictRequested, setAdminDictRequested] = useState(false);

  useEffect(() => {
    // zh ဖြစ်လျှင် en ကို ပါ ဆွဲသည် — 中文 မရှိသေးသည့် key များအတွက် English သို့ fallback
    const codes = lang === 'zh' ? ['zh', 'en'] : [lang];
    const todo = codes.filter((c) => c !== 'my' && !dicts[c] && DICT_LOADERS[c]);
    if (!todo.length) return;
    let alive = true;
    todo.forEach((c) => {
      DICT_LOADERS[c]()
        .then((m) => { if (alive) setDicts((d) => ({ ...d, [c]: m.default })); })
        .catch(() => {});
    });
    return () => { alive = false; };
  }, [lang, dicts]);

  // Admin/portal စာမျက်နှာများ mount ဖြစ်ချိန်တွင် ထို အပိုင်း၏ English key များကို ဆွဲသည်
  // (my ဖြစ်လျှင် မလိုအပ်; zh ဖြစ်လျှင် English fallback အတွက် en ထဲ ပေါင်းထည့်သည်)
  const ensureAdminDict = useCallback(() => {
    if (lang === 'my' || adminDictRequested) return;
    setAdminDictRequested(true);
    ADMIN_DICT_LOADER()
      .then((m) => setDicts((d) => ({ ...d, en: { ...(d.en || {}), ...m.default } })))
      .catch(() => { setAdminDictRequested(false); });
  }, [lang, adminDictRequested]);

  useEffect(() => {
    try { localStorage.setItem('site_lang', lang); } catch {}
    document.documentElement.lang = lang;
  }, [lang]);

  const t = useCallback((text) => {
    if (lang === 'my' || typeof text !== 'string') return text;
    // hasOwnProperty — ဘာသာပြန်တန်ဖိုး ဗလာ ('ခု' → '') ဖြစ်လျှင်ပင် မူလစာသား ပြန်မလာစေရန်
    if (has(dicts[lang], text)) return dicts[lang][text];
    if (has(SITE_DICTS[lang], text)) return SITE_DICTS[lang][text];
    if (lang !== 'en') {
      // 中文 မရှိသေးသော key — မြန်မာ ပြန်မပြ၊ English သို့ ဆက် (မြန်မာမူရင်း ရှိပြီးသား)
      const en = dicts.en || EN_SITE;
      if (lang !== 'en' && en && has(en, text)) return en[text];
    }
    return text;
  }, [lang, dicts]);

  // provider unmount ဖြစ်လျှင် (test များကြား) global bridge ကို မူရင်းသို့ ပြန် —
  // မဟုတ်ပါက တစ်ခြား test က ရှေ့ test ရဲ့ ဘာသာစကားကို ဆက်ခံနိုင်သည်
  useEffect(() => () => resetTranslator(), []);

  // hook မဟုတ်သည့် helper များ (Labels.jsx · api.js) က ဘာသာပြန် ရရှိရန် —
  // ဒီနေရာ (render body) တွင် သတ်မှတ်သည်: provider က children မတိုင်မီ render ဖြစ်သဖြင့်
  // အောက်က component များ ဖတ်ချိန်တွင် အသစ်ဆုံး t() ရှိပြီးသား ဖြစ်သည်
  // 🔁 value ကို memoize — မဟုတ်လျှင် render တိုင်း object အသစ် ⇒ consumer ၁၁၆ ခု ပြန် render (2026-11-20)
  const langValue = useMemo(() => ({ lang, setLang, t, ensureAdminDict }), [lang, setLang, t, ensureAdminDict]);
  setTranslator(t, lang);

  return (
    <LangContext.Provider value={langValue}>{children}</LangContext.Provider>
  );
}

export function useLang() {
  return useContext(LangContext) || { lang: 'my', setLang: () => {}, t: (x) => x, ensureAdminDict: () => {} };
}
