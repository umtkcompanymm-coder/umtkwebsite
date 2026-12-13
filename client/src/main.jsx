import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { SettingsProvider } from './context/SettingsContext.jsx';
import { LangProvider } from './context/LangContext.jsx';
import PasswordConfirm from './components/PasswordConfirm.jsx';
import { ConfirmProvider } from './components/ConfirmDialog.jsx';
import { FavoritesProvider } from './hooks/useFavorites.js';
import { installLinkPrefetch } from './lib/routePrefetch.js';
import { isHex, themeVarMap } from '../../shared/themeShades.js';
// base + site — homepage အားလုံး (ကမ္ဘာလုံး) · admin.css ကို AdminLayout (lazy) မှ,
// map.css ကို SiteMap/MapDrawer (lazy routes) မှ သီးခြား load — homepage တွင်
// admin/map CSS (90KB+) မဆွဲတော့ဘဲ payload သေးစေရန်
import './styles/base.css';
import './styles/site.css';
// Premium redesign layer (2026-12-11) — base/site/admin အပေါ်မှ override ·
// မကြိုက်လျှင် ဤ import တစ်ကြောင်းကို ဖျက်ပါ (backup-before-premium-redesign-2026-12-11/)
import './styles/premium.css';

// Brand flash ကာကွယ်ရန် — server ထည့်ပေးသော <meta name="re-brand"> (production) သို့မဟုတ်
// localStorage မှ ယခင် သိမ်းထားသော ကုမ္ပဏီနာမည်ကို React မတင်မီ ချက်ချင်း ထည့်သည်
// (server-side injection မရှိသော dev/offline အခြေအနေများအတွက်ပါ ကာကွယ်မှု)
(function bootBrand() {
  try {
    const injected = (() => {
      try {
        const m = document.querySelector('meta[name="re-brand"]');
        return m ? JSON.parse(m.getAttribute('content') || 'null') : null;
      } catch { return null; }
    })();
    const b = injected || JSON.parse(localStorage.getItem('re_brand_cache') || 'null');
    if (b) {
      if (b.name) {
        document.title = b.name;
        const og = document.querySelector('meta[property="og:title"]');
        if (og) og.setAttribute('content', b.name);
        const ogSite = document.querySelector('meta[property="og:site_name"]');
        if (ogSite) ogSite.setAttribute('content', b.name);
        if (b.tagline) {
          const d = document.querySelector('meta[name="description"]');
          if (d) d.setAttribute('content', b.tagline);
          const od = document.querySelector('meta[property="og:description"]');
          if (od) od.setAttribute('content', b.tagline);
        }
        if (b.theme) {
          const tc = document.querySelector('meta[name="theme-color"]');
          if (tc) tc.setAttribute('content', b.theme);
        }
        // တင်ထားသော logo — tab icon + social preview (og:image) တွင် ကုမ္ပဏီ logo ပေါ်ရန်
        if (b.logo) {
          const abs = b.logo.startsWith('http') ? b.logo : location.origin + b.logo;
          const fav = document.querySelector('link[rel="icon"]');
          if (fav) fav.setAttribute('href', abs);
          const ogImg = document.querySelector('meta[property="og:image"]');
          if (ogImg) ogImg.setAttribute('content', abs);
        }
      }
      // Theme CSS variables ကို React မတင်မီ ချက်ချင်း apply (flash ကာကွယ်ရန်)
      // ⚠️ `--brand` / `--accent` ၂ ခုသာ မဟုတ်ဘဲ လှေကား (`--brand-50…800` · `--brand-readable`) ပါ
      // တစ်ချက်တည်း ထည့်ရသည် — မဟုတ်လျှင် base.css ရဲ့ မူလ လှေကား (emerald) နှင့်
      // DB အရောင် ကွဲပြီး “အရောင် ၂ မျိုး ရော” ပေါ်သည် (အထူးသဖြင့် DB မချိတ်မိချိန်)
      try {
        const root = document.documentElement;
        const p = b.theme || b.extra?.primary_color;
        const a = b.extra?.accent_color;
        const s2 = b.extra?.secondary_color || b.secondary_color;
        if (isHex(p) || isHex(a) || isHex(s2)) {
          for (const [k, v] of Object.entries(themeVarMap(p, a, s2))) root.style.setProperty(k, v);
        }
      } catch {}
    }
  } catch { /* silent */ }
})();

// PWA — service worker ကို background တွင် register (install လုပ်လို့ရအောင်)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // updateViaCache:'none' — SW script ကို HTTP cache မှ မယူရဘဲ အမြဲ server မှ စစ်ရန် (deploy အသစ် ချက်ချင်း သက်ရောက်ရန်)
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => { /* dev/offline — silent */ });
  });
}

// ⚡ Route chunk ကြိုဆွဲခြင်း (prefetch) — လင့်ပေါ် mouse/finger တင်လာချိန် (intent)
// ထို route ၏ chunk ကို နောက်ကွယ်မှ ဆွဲထားသည်။ မြေပုံ ကဲ့သို့ လေးသော စာမျက်နှာများ
// နှိပ်ပြီးချင်း ပေါ်လာစေသည်။ Delegated listener — လင့်တစ်ခုချင်း ပြင်စရာ မလိုပါ
// (မည့်သည့် route များ ကြိုဆွဲမည်ကို src/lib/routePrefetch.js တွင် သတ်မှတ်ထားသည်)
installLinkPrefetch();

// Hero (Burmese) စာသားကို ပထမဆုံး paint တည်းက Pyidaungsu ဖြင့် ပြရန် — font swap ကြောင့် layout shift (CLS) မဖြစ်စေရန်
// font နှစ်မျိုးလုံးကို preload ထားပြီးဖြစ်၍ network မစောင့်ရပါ — parse/apply သာ စောင့်သည် (ဘေးကင်းရန် 2.5s timeout)
(async () => {
  if ('fonts' in document) {
    try {
      const safe = (p) => Promise.race([p, new Promise((r) => setTimeout(r, 2500))]);
      await Promise.all([
        safe(document.fonts.load('400 16px "Pyidaungsu"', 'ကြိုဆိုပါသည် ၁၂၃ အိမ်ခြံမြေ')),
        safe(document.fonts.load('400 16px "Pyidaungsu"', 'UMTK abc 0123')),
      ]);
    } catch { /* silent */ }
  }

  // 🌐 **remount မလုပ်တော့ပါ (2026-11-25)** — ယခင် `<App key={lang} />` ကြောင့် ဘာသာစကား
  // ပြောင်းတိုင်း route tree တစ်ခုလုံး remount ဖြစ်ပြီး component ၁၃၇–၁၅၇ ခု ပြန် render ဖြစ်ခဲ့သည်။
  // ယခု DB ဘာသာပြန် ပြန်ဆွဲခြင်းကို **data effect များ၏ `lang` dependency** ဖြင့် လုပ်သည် —
  // api.js က `?lang=` ကို currentLangCode() မှ တပ်ပေးသဖြင့် ဒေတာ အသစ် ရလာသည်၊
  // SettingsContext ကလည်း lang ပြောင်းတိုင်း /api/settings ကို ပြန်ဆွဲပြီးသား။
  const rootEl = document.getElementById('root');
  const app = (
    <React.StrictMode>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        {/* 🌐 LangProvider သည် SettingsProvider ၏ **အပြင်** ဖြစ်ရမည် — SettingsProvider က
            လက်ရှိ ဘာသာစကားကို ဖတ်ပြီး (useLang) ဘာသာစကား ပြောင်းတိုင်း /api/settings ကို
            ?lang= အလိုက် ပြန်ဆွဲသည် (မဟုတ်လျှင် footer မှ ဆက်သွယ်ရန် အချက်အလက်/ဖွင့်ချိန်/
            နိဒါန်း များသည် အရင် ဘာသာစကားအတိုင်း ကျန်နေမည် — App က key={lang} ဖြင့် remount ဖြစ်သော်လည်း
            SettingsProvider သည် remount မဖြစ်သောကြောင့်)။ */}
        <LangProvider>
          <SettingsProvider>
            <AuthProvider>
              <FavoritesProvider>
                <ConfirmProvider>
                  <>
                    <App />
                    <PasswordConfirm />
                  </>
                </ConfirmProvider>
              </FavoritesProvider>
            </AuthProvider>
          </SettingsProvider>
        </LangProvider>
      </BrowserRouter>
    </React.StrictMode>
  );
  // Homepage — server က static nav+hero ကို #root ထဲ ထည့်ထားသည် (data-shell)
  // hydrateRoot → React က ထို node များကို ADOPT လုပ်သည် (H1 node မပြောင်း → LCP ပထမဆုံး paint မှာတည်)
  // အခြားစာမျက်နှာများ — createRoot (ပုံမှန် client render)
  if (rootEl?.dataset?.shell === '1') {
    ReactDOM.hydrateRoot(rootEl, app);
  } else {
    ReactDOM.createRoot(rootEl).render(app);
  }
})();
