// ⚡ Homepage static pre-render (hydration) parts — server/src/index.js မှ import လုပ်သည်.
// ဤ strings များသည် client/src/pages/public/Home.jsx + SiteLayout.jsx ၏ ပထမဆုံး render နှင့်
// byte-for-byte တူညေံရမည် (React hydrateRoot က node-by-node ယှဉ်သည် — ကွာလျှင် #418 →
// tree တစ်ခုလုံး regenerate ဖြစ်၍ static H1 ပျက်၍ LCP က React mount အချိန်သို့ ပြန်ရောက်သည်)။
// Home.jsx/SiteLayout.jsx ပြောင်းလျှင် ဤဖိုင်ကိုပါ ပြောင်းရန် —
// `client/src/lib/homeShellParity.test.js` (full-tree parity guard · L-5) နှင့် `npm run lh:median` (hydration check) က စောင့်ကြည့်သည်။

const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;');

export const HERO_H1 = "သင်လိုချင်သော အိမ်၊ ခြံ၊ မြေ — ဤနေရာတွင် ရှာဖွေပါ";
const SVG_ATTRS = "viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"";
const USER_SVG = `<svg ${SVG_ATTRS}><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>`;
const MENU_SVG = `<svg ${SVG_ATTRS}><path d="M3 6h18M3 12h18M3 18h18"></path></svg>`;
const CHEV_SVG = `<svg ${SVG_ATTRS}><path d="M6 9l6 6 6-6"></path></svg>`;
// ThemeBar (topbar အတွင်း) — IconMoon/IconSun (client/src/components/Icons.jsx နှင့် တူညီ)
const MOON_SVG = `<svg ${SVG_ATTRS}><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"></path></svg>`;
const SUN_SVG = `<svg ${SVG_ATTRS}><circle cx="12" cy="12" r="4.5"></circle><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"></path></svg>`;
// Footer trust strip — IconShield/IconPin/IconMoney/IconClock (Icons.jsx နှင့် တူညီ · hydration byte-match)
const SHIELD_SVG = `<svg ${SVG_ATTRS} aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><path d="M9 12l2 2 4-4"></path></svg>`;
const PIN_SVG = `<svg ${SVG_ATTRS} aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>`;
const MONEY_SVG = `<svg ${SVG_ATTRS} aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2"></rect><circle cx="12" cy="12" r="3"></circle><path d="M6 12h.01M18 12h.01"></path></svg>`;
const CLOCK_SVG = `<svg ${SVG_ATTRS} aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="M12 6v6l4 2"></path></svg>`;
const PHONE_SVG = `<svg ${SVG_ATTRS} aria-hidden="true"><path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1 1 .4 2 .7 2.9a2 2 0 01-.5 2.1L8 10a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.5c.9.3 1.9.6 2.9.7a2 2 0 011.7 2z"></path></svg>`;
const MAIL_SVG = `<svg ${SVG_ATTRS} aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"></rect><path d="M22 6l-10 7L2 6"></path></svg>`;
const HEART_SVG = `<svg ${SVG_ATTRS} aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.29 1.51 4.04 3 5.5l7 7Z"></path></svg>`;
const AGENT_SVG = `<svg ${SVG_ATTRS} aria-hidden="true"><rect x="2" y="7" width="20" height="13" rx="2"></rect><path d="M16 20V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v15"></path><path d="M2 13h20"></path></svg>`;
const GLOBE_SVG = `<svg ${SVG_ATTRS} aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="M2 12h20M12 2a15.3 15.3 0 014 10 15.3 15.3 0 01-4 10 15.3 15.3 0 01-4-10 15.3 15.3 0 014-10z"></path></svg>`;
const SETTINGS_SVG = `<svg ${SVG_ATTRS} aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.2a1.7 1.7 0 00-1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.2a1.7 1.7 0 001.5-1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3h.1a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.2a1.7 1.7 0 001 1.5h.1a1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9v.1a1.7 1.7 0 001.5 1h.2a2 2 0 110 4h-.2a1.7 1.7 0 00-1.5 1z"></path></svg>`;
const BOT_EMOJI = `<span class="ai-chat-fab-emoji" aria-hidden="true">🤖</span>`;

// ---- Chrome glyph fragments (hydration byte-mirrors of SiteLayout/AIChatWidget) ----
// ဤ constants များကို nav()/footer()/prerenderHomeShell တွင် တိုက်ရိုက်သုံးသည် —
// client/src/lib/ssrParity.test.js က renderToString နှင့် byte-for-byte ယှဉ်သည်။
export const NAV_FAV = `<a title="သိမ်းထားသော စာရင်းများ" class="nav-fav" href="/favorites">${HEART_SVG}</a>`;
export const MOBILE_FAV = `<a class="" href="/favorites">${HEART_SVG} <!-- -->သိမ်းထားသော စာရင်းများ</a>`;
export const MOBILE_LANG_LABEL = `<span class="mobile-lang-label">${GLOBE_SVG} <!-- -->ဘာသာစကား</span>`;
// ဘာသာစကား dropdown (LangSwitch) ၏ **ပိတ်ထား** ပုံစံ — SiteLayout က ဤ markup ကို ပထမ render တွင်
// ထုတ်သဖြင့် byte ကိုက်ရမည် (homeShellParity.test.js က စစ်သည်)။ ဖွင့်ထားသည့် စာရင်းကို client က
// state ဖြင့် ထည့်သဖြင့် shell တွင် မ ပါဝင်။
// ⚠️ LANGS စာရင်း (client/src/context/LangContext.jsx) မှ ပထမဆုံး = default 'my' — label 'မြန်မာ'
export const langSwitch = (cls) => `<div class="lang-switch ${cls}"><button type="button" class="lang-switch-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="ဘာသာစကား" title="ဘာသာစကား">မြန်မာ<span class="lang-switch-caret" aria-hidden="true">▾</span></button></div>`;
export const PORTAL_LINK = `<a href="/login">${AGENT_SVG} ကုမ္ပဏီ/အကျိုးဆောင် Portal</a>`;
export const ADMIN_LINK = `<a class="foot-admin" href="/login">${SETTINGS_SVG} Admin</a>`;
export const LANG_H2 = `<h2>${GLOBE_SVG} <!-- -->Language</h2>`;
export const CHAT_FAB = `<button type="button" class="ai-chat-fab " aria-label="AI Chat Bot">${BOT_EMOJI}<span class="ai-chat-fab-pulse"></span></button>`;

const SHELL_BANNER = "<section class=\"site-banners\"><div class=\"sk banner-ph\" aria-hidden=\"true\"></div></section>";
const SHELL_GRID = "<section class=\"site-section\"><h2>နောက်ဆုံး ထည့်သွင်းထားသော အိမ်ခြံမြေများ</h2><div class=\"sec-sub\">လက်ရှိရရှိနိုင်သော အိမ်ခြံမြေများထဲမှ နောက်ဆုံးစာရင်းများ</div><div class=\"grid\" style=\"grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));\"><div class=\"prop-card\" aria-hidden=\"true\"><div class=\"pc-img\"><div class=\"sk\" style=\"position: absolute; inset: 0px;\"></div></div><div class=\"pc-body\"><div class=\"sk\" style=\"height: 17px; width: 88%;\"></div><div class=\"sk\" style=\"height: 13px; width: 62%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 17px; width: 38%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 13px; width: 50%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 12px; width: 100%; margin-top: 12px;\"></div></div></div><div class=\"prop-card\" aria-hidden=\"true\"><div class=\"pc-img\"><div class=\"sk\" style=\"position: absolute; inset: 0px;\"></div></div><div class=\"pc-body\"><div class=\"sk\" style=\"height: 17px; width: 88%;\"></div><div class=\"sk\" style=\"height: 13px; width: 62%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 17px; width: 38%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 13px; width: 50%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 12px; width: 100%; margin-top: 12px;\"></div></div></div><div class=\"prop-card\" aria-hidden=\"true\"><div class=\"pc-img\"><div class=\"sk\" style=\"position: absolute; inset: 0px;\"></div></div><div class=\"pc-body\"><div class=\"sk\" style=\"height: 17px; width: 88%;\"></div><div class=\"sk\" style=\"height: 13px; width: 62%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 17px; width: 38%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 13px; width: 50%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 12px; width: 100%; margin-top: 12px;\"></div></div></div><div class=\"prop-card\" aria-hidden=\"true\"><div class=\"pc-img\"><div class=\"sk\" style=\"position: absolute; inset: 0px;\"></div></div><div class=\"pc-body\"><div class=\"sk\" style=\"height: 17px; width: 88%;\"></div><div class=\"sk\" style=\"height: 13px; width: 62%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 17px; width: 38%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 13px; width: 50%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 12px; width: 100%; margin-top: 12px;\"></div></div></div><div class=\"prop-card\" aria-hidden=\"true\"><div class=\"pc-img\"><div class=\"sk\" style=\"position: absolute; inset: 0px;\"></div></div><div class=\"pc-body\"><div class=\"sk\" style=\"height: 17px; width: 88%;\"></div><div class=\"sk\" style=\"height: 13px; width: 62%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 17px; width: 38%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 13px; width: 50%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 12px; width: 100%; margin-top: 12px;\"></div></div></div><div class=\"prop-card\" aria-hidden=\"true\"><div class=\"pc-img\"><div class=\"sk\" style=\"position: absolute; inset: 0px;\"></div></div><div class=\"pc-body\"><div class=\"sk\" style=\"height: 17px; width: 88%;\"></div><div class=\"sk\" style=\"height: 13px; width: 62%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 17px; width: 38%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 13px; width: 50%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 12px; width: 100%; margin-top: 12px;\"></div></div></div><div class=\"prop-card\" aria-hidden=\"true\"><div class=\"pc-img\"><div class=\"sk\" style=\"position: absolute; inset: 0px;\"></div></div><div class=\"pc-body\"><div class=\"sk\" style=\"height: 17px; width: 88%;\"></div><div class=\"sk\" style=\"height: 13px; width: 62%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 17px; width: 38%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 13px; width: 50%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 12px; width: 100%; margin-top: 12px;\"></div></div></div><div class=\"prop-card\" aria-hidden=\"true\"><div class=\"pc-img\"><div class=\"sk\" style=\"position: absolute; inset: 0px;\"></div></div><div class=\"pc-body\"><div class=\"sk\" style=\"height: 17px; width: 88%;\"></div><div class=\"sk\" style=\"height: 13px; width: 62%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 17px; width: 38%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 13px; width: 50%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 12px; width: 100%; margin-top: 12px;\"></div></div></div><div class=\"prop-card\" aria-hidden=\"true\"><div class=\"pc-img\"><div class=\"sk\" style=\"position: absolute; inset: 0px;\"></div></div><div class=\"pc-body\"><div class=\"sk\" style=\"height: 17px; width: 88%;\"></div><div class=\"sk\" style=\"height: 13px; width: 62%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 17px; width: 38%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 13px; width: 50%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 12px; width: 100%; margin-top: 12px;\"></div></div></div></div><div class=\"mt-4\" style=\"text-align: center;\"><button class=\"btn btn-outline btn-lg\">အားလုံးကြည့်ရန် →</button></div></section>";
const SHELL_SENTINEL = "<div aria-hidden=\"true\"></div>";
const SHELL_CHART = "<section class=\"site-section cv-auto\"><h2>📈 ဒေသ ရွေးပြီး မြို့နယ်/ဒေသများကို Line ဇယားနဲ့ ယှဉ်ကြည့်ရန်</h2><div class=\"sec-sub\">2026 ခုနှစ်အတွင်း လစဉ် အရောင်း/ငှား အရေအတွက် — ဒေသ ရွေးပြီး မြို့နယ်/ဒေသအလိုက် ယှဉ်ကြည့်နိုင်သည်</div><div class=\"row mb-3\" style=\"gap: 8px; flex-wrap: wrap;\"><div class=\"searchable-select\" style=\"width: 200px;\"><div class=\"ss-trigger  \" role=\"button\" tabindex=\"0\" aria-haspopup=\"listbox\" aria-expanded=\"false\"><span class=\"ss-value \">🌏 ဒေသ အားလုံး</span><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 9l6 6 6-6\"></path></svg></div></div><div class=\"site-seg\"><button class=\"btn btn-sm btn-outline\">အရေအတွက်</button><button type=\"button\" aria-pressed=\"true\" class=\"btn btn-sm btn-brand\">ရောင်း</button><button type=\"button\" aria-pressed=\"true\" class=\"btn btn-sm btn-brand\">ငှား</button></div></div><div class=\"card card-pad\"><div style=\"height: 320px;\"><div class=\"sk-chart\" aria-hidden=\"true\" style=\"height: 300px;\"><div class=\"sk \" aria-hidden=\"true\" style=\"width: 14px; height: 28%; border-radius: 4px;\"></div><div class=\"sk \" aria-hidden=\"true\" style=\"width: 14px; height: 65%; border-radius: 4px;\"></div><div class=\"sk \" aria-hidden=\"true\" style=\"width: 14px; height: 47%; border-radius: 4px;\"></div><div class=\"sk \" aria-hidden=\"true\" style=\"width: 14px; height: 29%; border-radius: 4px;\"></div><div class=\"sk \" aria-hidden=\"true\" style=\"width: 14px; height: 66%; border-radius: 4px;\"></div><div class=\"sk \" aria-hidden=\"true\" style=\"width: 14px; height: 48%; border-radius: 4px;\"></div><div class=\"sk \" aria-hidden=\"true\" style=\"width: 14px; height: 30%; border-radius: 4px;\"></div><div class=\"sk \" aria-hidden=\"true\" style=\"width: 14px; height: 67%; border-radius: 4px;\"></div><div class=\"sk \" aria-hidden=\"true\" style=\"width: 14px; height: 49%; border-radius: 4px;\"></div><div class=\"sk \" aria-hidden=\"true\" style=\"width: 14px; height: 31%; border-radius: 4px;\"></div></div></div></div></section>";
const SHELL_FEATURES = "<section class=\"site-section\" style=\"background: var(--bg); border-radius: 0px;\"><div class=\"grid\" style=\"grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));\"><div class=\"card card-pad feat-card feat-link\" role=\"button\" tabindex=\"0\" style=\"text-align: center; cursor: pointer;\"><div class=\"feat-icon\" style=\"background: rgb(220, 252, 231); color: rgb(21, 128, 61);\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M9 3L3 6v15l6-3 6 3 6-3V3l-6 3-6-3z\"></path><path d=\"M9 3v15M15 6v15\"></path></svg></div><div class=\"bold mt-2\">မြေပုံပေါ်တွင် ကြည့်ရှုနိုင်</div><div class=\"text-sm muted mt-1\">အိမ်ခြံမြေတိုင်း၏ နေရာအတိအကျကို မြေပုံပေါ်တွင် ကြည့်ရှုနိုင်သည်</div><div class=\"feat-more\">မြေပုံကြည့်ရန် →</div></div><div class=\"card card-pad feat-card\" style=\"text-align: center;\"><div class=\"feat-icon\" style=\"background: rgb(224, 242, 254); color: rgb(3, 105, 161);\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 17l14-14 4 4L7 21z\"></path><path d=\"M9 11l2 2M12 8l2 2M6 14l2 2\"></path></svg></div><div class=\"bold mt-2\">တိကျသော ဧရိယာ</div><div class=\"text-sm muted mt-1\">ခြံကွက်တိုင်း၏ ဧက၊ စတုရန်းပေကို တိကျစွာ တွက်ချက်ထားသည်</div></div><div class=\"card card-pad feat-card\" style=\"text-align: center;\"><div class=\"feat-icon\" style=\"background: rgb(243, 232, 255); color: rgb(126, 34, 206);\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\"></rect><circle cx=\"8.5\" cy=\"8.5\" r=\"1.5\"></circle><path d=\"M21 15l-5-5L5 21\"></path></svg></div><div class=\"bold mt-2\">ဓာတ်ပုံ &amp; ဗီဒီယို</div><div class=\"text-sm muted mt-1\">အိမ်ခြံမြေ၏ အသေးစိတ် မှတ်တမ်းများ ကြည့်ရှုနိုင်သည်</div></div><div class=\"card card-pad feat-card\" style=\"text-align: center;\"><div class=\"feat-icon\" style=\"background: rgb(254, 243, 199); color: rgb(180, 83, 9);\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M17 21v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2\"></path><circle cx=\"10\" cy=\"7\" r=\"4\"></circle><path d=\"M21 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75\"></path></svg></div><div class=\"bold mt-2\">ယုံကြည်စိတ်ချရ</div><div class=\"text-sm muted mt-1\">အတွေ့အကြုံရှိ အကျိုးဆောင် အဖွဲ့မှ ဝန်ဆောင်မှုပေးသည်</div></div></div></section>";
const SHELL_NEWS = "<section class=\"site-section cv-auto\"><h2>📣 သတင်းနှင့် ကြေညာချက်များ</h2><div class=\"sec-sub\">ကုမ္ပဏီ၏ သတင်းများနှင့် အသိပေးချက်များ</div><div class=\"news-grid\" aria-hidden=\"true\"><div class=\"news-card\"><div class=\"sk\" style=\"height: 160px; width: 100%;\"></div><div class=\"news-body\"><div class=\"sk\" style=\"height: 13px; width: 35%;\"></div><div class=\"sk\" style=\"height: 18px; width: 85%; margin: 10px 0px;\"></div><div class=\"sk\" style=\"height: 14px; width: 100%;\"></div><div class=\"sk\" style=\"height: 14px; width: 70%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 16px; width: 45%; margin-top: 12px;\"></div></div></div><div class=\"news-card\"><div class=\"sk\" style=\"height: 160px; width: 100%;\"></div><div class=\"news-body\"><div class=\"sk\" style=\"height: 13px; width: 35%;\"></div><div class=\"sk\" style=\"height: 18px; width: 85%; margin: 10px 0px;\"></div><div class=\"sk\" style=\"height: 14px; width: 100%;\"></div><div class=\"sk\" style=\"height: 14px; width: 70%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 16px; width: 45%; margin-top: 12px;\"></div></div></div><div class=\"news-card\"><div class=\"sk\" style=\"height: 160px; width: 100%;\"></div><div class=\"news-body\"><div class=\"sk\" style=\"height: 13px; width: 35%;\"></div><div class=\"sk\" style=\"height: 18px; width: 85%; margin: 10px 0px;\"></div><div class=\"sk\" style=\"height: 14px; width: 100%;\"></div><div class=\"sk\" style=\"height: 14px; width: 70%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 16px; width: 45%; margin-top: 12px;\"></div></div></div><div class=\"news-card\"><div class=\"sk\" style=\"height: 160px; width: 100%;\"></div><div class=\"news-body\"><div class=\"sk\" style=\"height: 13px; width: 35%;\"></div><div class=\"sk\" style=\"height: 18px; width: 85%; margin: 10px 0px;\"></div><div class=\"sk\" style=\"height: 14px; width: 100%;\"></div><div class=\"sk\" style=\"height: 14px; width: 70%; margin-top: 8px;\"></div><div class=\"sk\" style=\"height: 16px; width: 45%; margin-top: 12px;\"></div></div></div></div></section>";
const SHELL_CTA = "<section class=\"site-section cv-auto\" style=\"text-align: center;\"><h2>သင့်အိမ်ခြံမြေ ရောင်းရန်/ငှားရန် ရှိပါသလား?</h2><p class=\"sec-sub\" style=\"max-width: 560px; margin: 0px auto 20px;\">ကျွန်ုပ်တို့ထံ ဆက်သွယ်ပါ — သင့်အိမ်ခြံမြေကို ကျွန်ုပ်တို့၏ ကွန်ရက်ဖြင့် ကြော်ငြာပေးပါမည်။</p><button class=\"btn btn-primary btn-lg\">ဆက်သွယ်ရန်</button></section></div></main>";

// SearchableSelect ပိတ်ထားသော trigger — React markup နှင့် အတိအကျ (ss-trigger နောက် space နှစ်ခု)
const select = (label) => `<div class="searchable-select"><div class="ss-trigger  " role="button" tabindex="0" aria-haspopup="listbox" aria-expanded="false"><span class="ss-value muted">${escHtml(label)}</span>${CHEV_SVG}</div></div>`;

// ⚠️ element အကြား whitespace တစ်လုံးမျှ မထည့်ရ (React text-node နှင့် မကိုက်ညီ → hydration mismatch)
export function prerenderHomeShell(brand) {
  const e = brand?.extra || {};
  const name = brand?.name || e.company_name || 'အိမ်ခြံမြေစနစ်';
  const tagline = brand?.tagline || '';
  const about = e.about || brand?.tagline || 'အိမ်၊ ခြံ၊ မြေ အကျိုးဆောင်။ ယုံကြည်စိတ်ချရသော ဝန်ဆောင်မှု။';
  const logo = brand?.logo || '';
  const year = new Date().getFullYear();
  const dark = String(e.dark_mode) !== '0';
  const siteWidth = e.site_width === '1400' ? '1400px'
    : e.site_width === '1600' ? '1600px'
    : e.site_width === 'auto' ? 'min(94%, 1600px)'
    : '1200px';
  const s = {
    name, logo, about, tagline,
    // 🔐 /privacy လင့် ပြ/ဖျောက် — SiteLayout.jsx နှင့် တူညီသော စည်းမျဉ်း (`!== '0'` = ဖွင့်)
    privacy: String(e.privacy_page_on) !== '0',
    phone: e.phone || '', phone2: e.phone2 || '', phone3: e.phone3 || '',
    email: e.email || '', open_hours: e.open_hours || '', address: e.address || '',
    whatsapp: e.whatsapp || '', viber: e.viber || '', telegram: e.telegram || '',
    facebook: e.facebook || '', tiktok: e.tiktok || '', youtube: e.youtube || '',
    website: e.website || '',
  };
  const navHtml = nav(s, dark);
  const heroHtml = hero(select, HERO_H1, escHtml(name), escHtml(tagline), e.brand_hero === '1', logo);
  const footHtml = footer(s, year);
  const chartHtml = SHELL_CHART.replaceAll('__YEAR__', String(year));
  // ⚠️ element အကြား whitespace တစ်လုံးမျှ မထည့်ရ (React text-node နှင့် မကိုက်ညီ → hydration mismatch)
  return `<div class="site-page" style="--site-width: ${siteWidth};">` +
    `<a class="skip-link" href="#main">အဓိက အကြောင်းအရာ</a>` + navHtml + heroHtml + SHELL_BANNER + SHELL_GRID + SHELL_SENTINEL + chartHtml + SHELL_FEATURES + SHELL_NEWS + SHELL_CTA + footHtml +
    // SiteLayout.jsx ၏ နောက်ဆုံး — AIChatWidget (FAB) + site-page ပိတ် + ToastProvider ၏ toast-wrap
    `<div class="ai-chat-root">${CHAT_FAB}</div></div><div aria-atomic="false" aria-live="polite" class="toast-wrap"></div>`;
}

// intlPhone — ChatButtons.jsx နှင့် တူညီ (09… → 95… · + ရှိလျှင် ဖယ်)
const intlPhone = (raw) => {
  let d = String(raw || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('0')) d = '95' + d.slice(1);
  return d;
};
// ThemeBar topbar ခလုတ် — client က personal pref မရှိလျှင် စနစ် (dark_mode) အတိုင်း render လုပ်သည်
const themeTopbarBtn = (dark) => {
  const title = dark
    ? 'Dark Mode — စနစ်ဆက်တင်အတိုင်း ဖွင့်ထား (နှိပ်၍ ကိုယ်ပိုင် ပိတ်မည်)'
    : 'Dark Mode — စနစ်ဆက်တင်အတိုင်း ပိတ်ထား (နှိပ်၍ ကိုယ်ပိုင် ဖွင့်မည်)';
  return `<button type="button" class="theme-topbar-btn ${dark ? 'on' : ''}" title="${title}" aria-label="${title}">${dark ? MOON_SVG : SUN_SVG}</button>`;
};

// nav/hero builders — စာသားနှင့် structure က Home.jsx/SiteLayout.jsx နှင့် အတိအကျ ကိုက်ညေံရမည်
// ⚠️ element အကြား whitespace တစ်လုံးမျှ မထည့်ရ — text nodes ခွဲရန် လိုအပ်သော နေရာတွင်
// React SSR ကဲ့သို့ <!-- --> comment separator များကို ထည့်ထားသည် (mobile favorites စသည်)
const nav = (s, dark) => `<nav class="site-nav"><div class="site-nav-inner">` +
  `<a class="site-logo" href="/"><img src="${escHtml(s.logo || '/icons/umtk-logo.png')}" alt="" aria-hidden="true"/><span>${escHtml(s.name)}</span></a>` +
  `<div class="site-links"><a aria-current="page" class="active" href="/">ပင်မ</a><a class="" href="/properties">အိမ်ခြံမြေများ</a><a class="" href="/wanted">ဝယ်လိုသည့် စာရင်း</a><a class="" href="/knowledge">အသိပညာ</a><a class="" href="/about">အကြောင်း</a>${NAV_FAV}<a class="admin-link" title="ဝင်ရန် (သို့) အကောင့်ဖွင့်ရန်" href="/login">${USER_SVG} <!-- -->ဝင်ရန်</a></div>` +
  themeTopbarBtn(dark) +
  `<button type="button" class="site-menu-btn " aria-label="မီနူး" aria-expanded="false">${MENU_SVG}</button>` +
  `</div>` +
  `<div class="site-mobile-menu "><a aria-current="page" class="active" href="/">ပင်မ</a><a class="" href="/properties">အိမ်ခြံမြေများ</a><a class="" href="/wanted">ဝယ်လိုသည့် စာရင်း</a><a class="" href="/knowledge">အသိပညာ</a><a class="" href="/about">အကြောင်း</a><a class="" href="/loan-calculator">ချေးငွေ/အရစ်ကျ တွက်စက်</a>${MOBILE_FAV}<a class="admin-link" title="ဝင်ရန် (သို့) အကောင့်ဖွင့်ရန်" href="/login">${USER_SVG} <!-- -->ဝင်ရန်</a><div class="mobile-lang">${MOBILE_LANG_LABEL}${langSwitch('lang-switch-menu-v')}</div></div>` +
  `</nav>`;

// Footer — SiteLayout.jsx အတိုင်း: trust strip + site-foot-inner ၄ ကော်လံ + copy
// SocialLinks.jsx နှင့် တူညီသော စည်းမျဉ်း — တန်ဖိုးရှိမှသာ row တစ်ခုစီ ထည့်သည်
const socialIcons = (s) => {
  let out = '';
  const defs = [
    ['whatsapp', 'WhatsApp', s.whatsapp, (v) => `https://wa.me/${intlPhone(v)}`],
    ['viber', 'Viber', s.viber, (v) => `viber://chat?number=${encodeURIComponent('+' + intlPhone(v))}`],
    ['telegram', 'Telegram', s.telegram, (v) => `https://t.me/${String(v).replace(/^@/, '')}`],
    ['facebook', 'Facebook', s.facebook, (v) => v],
    ['tiktok', 'TikTok', s.tiktok, (v) => (v.startsWith('http') ? v : `https://www.tiktok.com/@${String(v).replace(/^@/, '')}`)],
    ['youtube', 'YouTube', s.youtube, (v) => v],
  ];
  for (const [kind, label, val, href] of defs) {
    const v = String(val || '').trim();
    if (v) out += `<a class="social-icon-btn social-ico-${kind}" href="${escHtml(href(v))}" target="_blank" rel="noreferrer" title="${label}" aria-label="${label}"><img src="/icons/${kind}.png" alt="${label}"/></a>`;
  }
  return out ? `<div class="social-icon-row">${out}</div>` : '';
};
export const contactRows = (s) => {
  let out = '';
  const phones = [s.phone, s.phone2, s.phone3].filter((p) => p && String(p).trim());
  phones.forEach((p) => {
    const v = String(p).trim();
    out += `<a class="social-link" href="tel:${escHtml(v)}"><span class="social-link-ico svg">${PHONE_SVG}</span>${escHtml(v)}</a>`;
  });
  if (s.email) out += `<a class="social-link" href="mailto:${escHtml(s.email)}"><span class="social-link-ico svg">${MAIL_SVG}</span>${escHtml(s.email)}</a>`;
  // SocialLinks.jsx နှင့် တူညီ — မြေပုံ/hours ကဲ့သို့ flex row (icon chip + label)
  if (s.open_hours) out += `<span style="font-size:13.5px;display:flex;align-items:center;gap:8px;padding:3px 0"><span class="social-link-ico svg">${CLOCK_SVG}</span><span>${escHtml(s.open_hours)}</span></span>`;
  if (s.address) out += `<span style="font-size:13.5px;display:flex;align-items:center;gap:8px;padding:3px 0"><span class="social-link-ico svg">${PIN_SVG}</span><span>${escHtml(s.address)}</span></span>`;
  return out;
};
const footer = (s, year) => {
  const nameH = escHtml(s.name);
  const logo = s.logo || '/icons/umtk-logo.png';
  const social = socialIcons(s);
  const contact = contactRows(s);
  const hasContact = !!(s.phone || s.email || s.address || s.whatsapp || s.viber || s.telegram || s.facebook);
  return '<footer class="site-foot">' +
    '<div class="foot-trust">' +
    `<span class="ft-item"><span class="ft-ico">${SHIELD_SVG}</span>လိုင်စင်ရ အိမ်ခြံမြေ ဝန်ဆောင်မှု</span>` +
    `<span class="ft-item"><span class="ft-ico">${PIN_SVG}</span>မြေပုံပေါ်တွင် နေရာအတိအကျ</span>` +
    `<span class="ft-item"><span class="ft-ico">${MONEY_SVG}</span>ပွင့်လင်းသော ဈေးနှုန်း</span>` +
    `<span class="ft-item"><span class="ft-ico">${CLOCK_SVG}</span>မြန်ဆန်သော တုံ့ပြန်မှု</span>` +
    '</div>' +
    '<div class="site-foot-inner">' +
    '<div>' +
    '<div class="foot-brand">' +
    `<img src="${escHtml(logo)}" alt="" aria-hidden="true"/>` +
    `<div><h2>${nameH}</h2>${s.tagline ? `<div class="foot-tagline">${escHtml(s.tagline)}</div>` : ''}</div>` +
    '</div>' +
    `<p style="font-size:13.5px;line-height:1.7">${escHtml(s.about || s.tagline)}</p>` +
    '</div>' +
    '<div>' +
    '<h2>လင့်များ</h2>' +
    '<a href="/">ပင်မ</a><a href="/properties">အိမ်ခြံမြေများ</a><a href="/agents">အကျိုးဆောင်များ</a><a href="/wanted">ဝယ်လိုသည့် စာရင်း</a><a href="/knowledge">အသိပညာ</a><a href="/about">အကြောင်း</a>' + (s.privacy ? '<a href="/privacy">ကိုယ်ရေးအချက်အလက် မူဝါဒ</a>' : '') + '<a href="/contact">ဆက်သွယ်ရန်</a><a href="/compare">နှိုင်းယှဉ်ရန်</a><a href="/loan-calculator">ချေးငွေ/အရစ်ကျ တွက်စက်</a>' + PORTAL_LINK + ADMIN_LINK +
    `<div class="foot-social-block"><h2>ဆိုရှယ်မီဒီယာ</h2>${social}</div>` +
    '</div>' +
    '<div>' +
    LANG_H2 +
    langSwitch('lang-switch-footer') +
    '</div>' +
    '<div>' +
    '<h2>ဆက်သွယ်ရန်</h2>' +
    (contact || '<span class="foot-empty-hint">ဆက်သွယ်ရန် အချက်အလက် မရရှိနိုင်သေးပါ — မကြာမီ ထည့်သွင်းပေးပါမည်</span>') +
    '</div>' +
    '</div>' +
    `<div class="copy">© ${year} ${nameH} — All rights reserved</div>` +
    '</footer>';
};
// brandHero=true ဆိုလျှင် — ကုမ္ပဏီ အမည် + logo + tagline ထင်ရှားစွာ (brand_hero ဆက်တင်)
// ⚠️ element အကြား whitespace တစ်လုံးမျှ မထည့်ရ (Home.jsx ၏ brand hero markup နှင့် byte-exact ဖြစ်ရန်)
const hero = (select, h1, name, tagline, brandHero, logo) => `<span aria-live="polite" aria-atomic="true" style="position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap;"></span><main id="main" tabindex="-1"><div><section class="site-hero"><div class="site-hero-inner">` +
  (brandHero
    ? `<div class="brand-hero">${logo ? `<img class="brand-hero-logo" src="${escHtml(logo)}" alt="${escHtml(name)}">` : `<img class="brand-hero-logo" src="/icons/umtk-logo.svg" alt="${escHtml(name)}">`}<h1 class="brand-hero-name">${escHtml(name)}</h1>${tagline ? `<p class="brand-hero-tag">${escHtml(tagline)}</p>` : ''}</div>`
    : `<h1>${h1}</h1>` +
      `<p>${name} မှ ကြိုဆိုပါသည်။ ${tagline}။ ရောင်းရန်/ငှားရန် အိမ်ခြံမြေများကို အချိန်နှင့်တပြေးညီ ကြည့်ရှုနိုင်ပါသည်။</p>`) +
  `<form class="hero-search"><input class="input" placeholder="မြို့နယ်၊ ခေါင်းစဉ် ရှာရန်…" aria-label="မြို့နယ်၊ ခေါင်းစဉ် ရှာရန်" value="">` +
  select('အမျိုးအစား') + select('ရည်ရွယ်ချက်') + select('တိုင်း/ပြည်နယ်') + select('မြို့နယ်') + select('ရပ်ကွက်/ကျေးရွာ') +
  `<button class="btn btn-primary" type="submit">ရှာမည်</button></form>` +
  `<div class="mt-3 pills-ph" aria-hidden="true"></div>` +
  `</div></section>`;
