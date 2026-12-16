import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { query } from '../db.js';
import { prerenderHomeShell } from '../home-shell-parts.js';
import { themeCssDecls, DEFAULT_BRAND, DEFAULT_ACCENT, DEFAULT_SECONDARY } from '../../../shared/themeShades.js';
// ⚡ Homepage API preload (home route သီးသန့်) — စည်းမျဉ်းများ/URL များ: ../home-preloads.js
import { homeApiPreloadTags } from '../home-preloads.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------------- Brand (ကုမ္ပဏီ) HTML ထည့်သွင်းခြင်း ----------------
// index.html ထဲတွင် hardcode ထားသော ခေါင်းစဉ် (အိမ်ခြံမြေစီမံခန့်ခွဲမှုစနစ်) ကို DB မှ company_name ဖြင့်
// server-side တွင် ချက်ချင်း အစားထိုးသည် — Website ပထမဆုံး ဖွင့်ချိန်တည်းက မှန်ကန်သော နာမည် ပေါ်ရန်
// (client ၏ async settings fetch ကို မစောင့်ရ)။ SEO title/og:title အတွက်ပါ အကျိုးရှိသည်။
const BRAND_TTL = 20000; // 20s — settings ပြောင်းလျှင် ခဏအတွင်း သက်ရောက်
const BRAND_FETCH_TIMEOUT = 2500; // DB နှောင့်နှေး/ချိတ်မရလျှင် page ကို မထိခိုက်စေရန် — max 2.5s သာ စောင့်
// Website first-paint မှာ footer/contact-card စာသားများ မပြောင်းစေရန် (CLS 0 ထိန်းရန်) —
// hero (company_name/tagline/logo) သာမက about + ဆက်သွယ်ရန်/social အကွက်အားလုံးပါ
// meta re-brand ထဲ ထည့်ပေးရန် (client က React mount မတိုင်မီ ဖတ်)
const BRAND_KEYS = ['company_name', 'tagline', 'primary_color', 'logo', 'about', 'about_trust',
  'phone', 'phone2', 'phone3', 'email', 'open_hours', 'address',
  'whatsapp', 'viber', 'telegram', 'facebook', 'tiktok', 'youtube', 'instagram', 'linkedin', 'x', 'website',
  // Public site မှ render လုပ်သော ကျန် keys — meta ထဲ ပါလျှင် /api/settings fetch ပြီးနောက်
  // မလိုအပ်သော app-wide re-render (long task → TBT) ကို client က ရှောင်နိုင်သည်
  'accent_color', 'secondary_color', 'dropdown_options', 'font_family', 'font_scale', 'glass_blur',
  'logo_bg', 'logo_padding', 'logo_shape', 'logo_size', 'money_unit',
  'dark_mode', 'glass_effect', 'site_width', 'brand_hero',
  // 🔐 footer ကိုယ်ရေးအချက်အလက် မူဝါဒ လင့် — SSR shell (home-shell-parts.js) ကလည်း ဖတ်သဖြင့်
  // meta ထဲ ပါရမည် (မဟုတ်လျှင် server က လင့် ပြ · client က ဖျောက် → hydration mismatch)
  'privacy_page_on'];
let brandCache = { at: 0, name: '', tagline: '', theme: '' };
async function getBrand() {
  const now = Date.now();
  if (now - brandCache.at <= BRAND_TTL) return brandCache;
  try {
    const rows = (await Promise.race([
      query('SELECT key, value FROM settings WHERE key = ANY($1::text[])', [BRAND_KEYS]),
      new Promise((_, rej) => setTimeout(() => rej(new Error('brand fetch timeout')), BRAND_FETCH_TIMEOUT)),
    ])).rows;
    const m = {};
    for (const r of rows) m[r.key] = r.value;
    brandCache = { at: now, name: m.company_name || '', tagline: m.tagline || '', theme: m.primary_color || '', logo: m.logo || '', extra: m };
  } catch {
    // ယခင် ရှိပြီးသား cache ကို ဆက်သုံးသည် — F-2: fail ချိန်တွင်လည်း at set လုပ်ရန် —
    // မလုပ်ပါက TTL ကုန်သည်နှင့်အမျှ request တိုင်း DB retry (timeout 2.5s ချင်း) ဖြစ်နေမည်
    brandCache = { ...brandCache, at: now };
  }
  return brandCache;
}
const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// request ရဲ့ absolute origin — reverse proxy နောက်မှာလည်း https + real host ရရန်
function reqOrigin(req) {
  const proto = req.get('X-Forwarded-Proto') || req.protocol || 'http';
  const host = req.get('X-Forwarded-Host') || req.get('host') || 'localhost:3001';
  return `${proto}://${host}`;
}
const DEFAULT_TITLE = 'အိမ်ခြံမြေစီမံခန့်ခွဲမှုစနစ်';
const DEFAULT_DESC = 'အိမ်၊ ခြံ၊ မြေ အရောင်း/အငှား အကျိုးဆောင် — ယုံကြည်စိတ်ချရသော အိမ်ခြံမြေဝန်ဆောင်မှု';
// ⚡ Homepage static pre-render (hydration) — nav+hero+below-fold markup များကို ../home-shell-parts.js တွင် ထားသည်

// index.html cache — ဖိုင်အသစ် ပြောင်းတိုင်း ပြန်ဖတ်ရန် (mtime check):
// ရှေးက စတင်ချိန်တစ်ခါပဲ ဖတ်ပြီး ထာဝရ သိမ်းထားလို့ client rebuild လုပ်ပြီး process မပြန်စပါက
// stale index.html (မရှိတော့သော chunk နာမည်များ) ကို ဆက်ကျွေးပြီး "စာမျက်နှာ ဖွင့်၍မရပါ" ခဏခဏ ဖြစ်ခဲ့သည်
let indexHtmlCache = null;
let indexHtmlMtime = 0;

// Production: built client (client/dist) ကို တစ်ခုတည်း service ဖြင့် ကျွေးရန်
const CLIENT_DIST = path.join(__dirname, '../../../client/dist');

function renderIndexHtml(brand, isHome = false) {
  try {
    const st = fs.statSync(path.join(CLIENT_DIST, 'index.html'));
    if (st.mtimeMs !== indexHtmlMtime) { indexHtmlCache = null; indexHtmlMtime = st.mtimeMs; }
  } catch { /* ဖိုင် မရှိလျှင် ယခင် cache ကို ဆက်သုံးသည် */ }
  const html = indexHtmlCache || (indexHtmlCache = (() => {
    try { return fs.readFileSync(path.join(CLIENT_DIST, 'index.html'), 'utf8'); } catch { return ''; }
  })());
  if (!html) return html;
  const title = brand?.name || DEFAULT_TITLE;
  const desc = brand?.tagline || DEFAULT_DESC;
  // ⚡ Entry CSS (global — base+site) ကို HTML ထဲ ထည့်၍ render-blocking stylesheet request ကို ဖယ်သည်
  // (14.8KB သာ — Lighthouse render-blocking ~395ms သက်သာ · CSP style-src 'unsafe-inline' ရှိပြီးသား။
  //  admin/map CSS များသည် route-level lazy မို့ index.html တွင် မပါ — မထိခိုက်)
  let htmlWithInlineCss = html;
  try {
    const cssLinkRe = /<link rel="stylesheet"[^>]*href="([^"]+\.css)"[^>]*>/;
    const m = html.match(cssLinkRe);
    if (m && !html.includes('</style>')) {
      const cssPath = path.join(CLIENT_DIST, m[1].replace(/^\//, ''));
      if (fs.existsSync(cssPath)) {
        const css = fs.readFileSync(cssPath, 'utf8');
        htmlWithInlineCss = html.replace(cssLinkRe, `<style>${css}</style>`);
      }
    }
  } catch { /* inline မအောင်လျှင် မူလ link ဖြင့် ဆက်သွား */ }
  const origin = String(brand?.origin || '').replace(/\/$/, '');
  const logo = brand?.logo ? `${origin}${brand.logo}` : '';
  const ogImage = logo || `${origin}/icons/icon-512.png`;
  // Organization + WebSite schema — Google က logo ကို search result မှာ ပေါင်းစပ်ပြနိုင်ရန်
  // (JSON-LD ထဲ </script> ထည့်လို့မရအောင် < ကို \u003c ဖြင့် escape)
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', '@id': `${origin}/#org`, name: title, url: `${origin}/`, logo: logo ? { '@type': 'ImageObject', url: logo } : undefined },
      { '@type': 'WebSite', '@id': `${origin}/#site`, name: title, url: `${origin}/` },
    ],
  }).replace(/</g, '\\u003c');
  // Homepage သာ — static nav+hero ကို #root တွင် ထည့် (LCP စောစော paint · React က mount ချိန်တွင် အစားထိုး)
  // data-shell="1" — client က hydrateRoot သုံးရန် အချက်ပြ (createRoot ဖြင့် ဆိုလျှင် static nodes
  // အားလုံး ဖျက်ပြီး ပြန်ဆောက်သည် → LCP က React mount အချိန်သို့ ပြန်ရောက်သည်)
  // ⚠️ hydration က page တစ်ခုလုံး၏ ပထမဆုံး render နှင့် byte-exact ဖြစ်ရမည် —
  // home-shell-parts.js က Home.jsx/SiteLayout.jsx နှင့် တွဲ၍ ပြောင်းရန် (npm run lh:median က စောင့်ကြည့်သည်)
  const rootWithShell = isHome
    ? `<div id="root" data-shell="1">${prerenderHomeShell(brand)}</div>`
    : '<div id="root"></div>';
  // 🌙 Dark Mode first-paint — `<html>` ပေါ်တွင် ပထမဆုံး render တည်းက `dark-mode` class ထည့်၍
  //   light flash (page load မှာ အဖြူ အရင်ပေါ်ပြီး React mount မှ အမှောင်ပြောင်းခြင်း) ကို ကာကွယ်သည်။
  //   တန်ဖိုးကို home-shell-parts.js ၏ prerenderHomeShell နှင့် တူညီစွာ brand.extra.dark_mode မှ ယူသည်
  //   ('0' မဟုတ်လျှင် dark · client SettingsContext က mount အပြီး personal pref ဖြင့် ပြန်ညှိသည်)
  const darkFirstPaint = String(brand?.extra?.dark_mode) !== '0';
  // 🎨 Theme first-paint — CSS variables ကို server-side မှ inject လုပ်၍ JS mount မတိုင်မီ အရောင် မှန်စေရန်
  // (refresh/reload လုပ်ချိန်တွင် millisecond အနည်းငယ် အရောင် ပြောင်းသွားခြင်းကို ကာကွယ်)
  // DB မချိတ်မိလျှင် brand cache ဗလာ ဖြစ်သည် — မူလ အစိမ်းရင့် (shared DEFAULT_BRAND) သို့ ပြန်ကျသည်
  const primaryColor = brand?.theme || brand?.extra?.primary_color || DEFAULT_BRAND;
  const accentColor = brand?.extra?.accent_color || DEFAULT_ACCENT;
  // 🎨 အရောင် **တစ်ခုတည်း** — `--brand` + လှေကား (`--brand-50…800` · `--brand-readable`) + accent လှေကားကို
  // `shared/themeShades.js` (client နှင့် တူညီသော တွက်ချက်မှု) မှ တစ်ချက်တည်း ထည့်သည်။
  // ⚠️ ယခင် `--brand`/`--accent` ၂ ခုသာ ထည့်ခဲ့သဖြင့် inlined CSS ၏ မူလ လှေကား (emerald) နှင့်
  // ကွဲပြီး gradient/ခလုတ်များတွင် “အရောင် ၂ မျိုး ရော” ပေါ်ခဲ့သည် (DB မချိတ်မိလျှင် applyThemeVars မ run
  // သဖြင့် ထို အနေအထား ဆက်ကျန်သည်)။
  const secondaryColor = brand?.extra?.secondary_color || DEFAULT_SECONDARY;
  const themeCss = themeCssDecls(primaryColor, accentColor, secondaryColor);
  // inline CSS တည်း အပြီးမွာ အရောင် variable ဟောင်း များကို ဖယ်၍ တန်ဖိုးအသစ် ထည့်ခြင်း (flash ကာကွယ်ရန်)
  try {
    const rootRe = /:root\{([^}]+)\}/;
    if (rootRe.test(htmlWithInlineCss)) {
      htmlWithInlineCss = htmlWithInlineCss.replace(rootRe, (m, inner) => {
        let updated = inner
          .replace(/--brand(-[a-z0-9]+)?\s*:[^;]+;?/g, '')
          .replace(/--brand2(-[a-z0-9]+)?\s*:[^;]+;?/g, '')
          .replace(/--accent(-[1-8]00)?\s*:[^;]+;?/g, '')
          .trim();
        const sep = updated && !updated.endsWith(';') ? ';' : '';
        return `:root{${themeCss};${updated ? sep + updated : ''}}`;
      });
    }
  } catch { /* ignore */ }
  // React mount မတိုင်မီ CSS ဟောင်း (cache) ကျန်နေလျှင်ပါ တူညီသော တန်ဖိုး ပြန်ရောက်ရန် — ဤ `<style>` သည်
  // `</head>` အနီးတွင် (inlined CSS ၏ အောက်) ရောက်သဖြင့် cascade အစဉ်ဖြင့် ဟောင်းတန်ဖိုးကို လွှမ်းသည်။
  // ⚠️ 2026-12-07 — ယခင် inline `<script>` က `documentElement.style` ကို တိုက်ရိုက် ချိန်ခဲ့သည်။ CSP
  // (`script-src 'self'`) က ထို inline script ကို **အမြဲ** ပိတ်သဖြင့် စာမျက်နှာ တိုင်းတွင် console error
  // ထွက်ပြီး Lighthouse best-practices 0.92 (≥0.95 မ မီ) ဖြစ်ခဲ့သည်။ `style-src` တွင် 'unsafe-inline'
  // ရှိပြီးသား (React style attribute · Leaflet) ဖြစ်သဖြင့် **CSS variable** ဖြင့် လုပ်လျှင် CSP မ ထိ။
  const themeVarsStyle = `  <style id="brand-flash-vars">:root{${themeCss}}</style>\n`;
  const brandFlashBlock = `  <style id="brand-flash-prevent">:root{${themeCss}}</style>\n`;
  return htmlWithInlineCss
    .replace(/<html([^>]*)>/, `<html$1${darkFirstPaint ? ' class="dark-mode"' : ''}>`)
    .replace('<head>', '<head>' + brandFlashBlock)
    .replace('</head>', themeVarsStyle + '  </head>')
    .replace(/<div id="root"><\/div>/, rootWithShell)
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escHtml(title)}</title>`)
    .replace(/<meta name="theme-color" content="[^"]*"/, `<meta name="theme-color" content="${escHtml(brand?.theme || primaryColor)}"`)
    .replace(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${escHtml(desc)}"`)
    .replace(/<meta property="og:site_name" content="[^"]*"/, `<meta property="og:site_name" content="${escHtml(brand?.name || 'အိမ်ခြံမြေစနစ်')}"`)
    .replace(/<meta property="og:title" content="[^"]*"/, `<meta property="og:title" content="${escHtml(title)}"`)
    .replace(/<meta property="og:description" content="[^"]*"/, `<meta property="og:description" content="${escHtml(desc)}"`)
    // Google/social preview တွင် ကုမ္ပဏီ logo ပေါ်ရန် — og:image ကို တင်ထားသော logo URL (absolute) သို့ ပြောင်း
    .replace(/<meta property="og:image" content="[^"]*"/, `<meta property="og:image" content="${escHtml(ogImage)}"`)
    .replace(/<link rel="icon"[^>]*>/, '<link rel="icon" href="/favicon.ico" />')
    .replace(/<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${escHtml(origin)}/" />`)
    .replace(/<meta name="twitter:card"[^>]*>/, `<meta name="twitter:card" content="summary_large_image" />\n    <meta name="twitter:image" content="${escHtml(ogImage)}" />`)
    // Client က React mount မတိုင်မီ brand ချက်ချင်းဖတ်ရန် — inline script ကို CSP (script-src 'self') က ပိတ်သောကြောင့်
    // meta tag ဖြင့် ထည့်သည် (meta သည် CSP နှင့် မထိခိုက်) — hero စာသား + footer/contact စာသား ပထမဆုံး render တည်းက
    // မှန်ရန် (CLS မဖြစ် — သေးသော short pages (/contact,/login) တွင် footer က viewport အတွင်း ရောက်နေသောကြောင့်)
    // home သီးသန့် — API preload များကို head ထဲ ထည့် (client/index.html တွင် hardcode မထားတော့ပါ)
    .replace('</head>', `${isHome ? `${homeApiPreloadTags()}\n` : ''}    <meta name="re-brand" content="${escHtml(JSON.stringify({ name: brand?.name || '', tagline: brand?.tagline || '', theme: brand?.theme || '', logo: brand?.logo || '', ...(brand?.extra || {}) }))}" />\n    <script type="application/ld+json">${jsonLd}</script>\n  </head>`);
}

export {
  BRAND_TTL,
  BRAND_FETCH_TIMEOUT,
  BRAND_KEYS,
  getBrand,
  escHtml,
  reqOrigin,
  renderIndexHtml,
  CLIENT_DIST,
  DEFAULT_TITLE,
  DEFAULT_DESC,
};
