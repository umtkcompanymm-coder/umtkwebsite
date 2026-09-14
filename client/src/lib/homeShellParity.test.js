// ============================================================
//  L-5 (audit) — Home SSR shell full-tree parity guard
//
//  server/src/home-shell-parts.js → prerenderHomeShell(brand) က server မှ static
//  markup ဆွဲပြီး main.jsx က hydrateRoot ဖြင့် လက်ခံသည်။ markup က client ၏
//  ပထမဆုံး render (SiteLayout + Home + providers) နှင့် ကွဲလျှင် hydration
//  mismatch → React က tree တစ်ခုလုံး client re-render → static H1 ပျက် → LCP
//  React mount အချိန်သို့ ပြန်ရောက်သည် (ssrParity.test.js ရှိ fragment tests
//  များက အစိတ်အပိုင်းသာ စစ် — ဤ test က tree အပြည့်အစုံ)။
//
//  Home.jsx / SiteLayout.jsx ပြောင်းလျှင် — ဤ test FAIL မည်။ shell (home-shell-parts.js)
//  ကို client markup နှင့် ကိုက်အောင် လိုက်ပြင်ပါ (သို့) client ပြောင်းရင် shell ပါ ပြောင်းပါ။
//
//  Comparison note — byte-exact အတွက် နှစ်ဘက်စလုံးကို normalize လုပ်သည်:
//   · style="…" — React renderToString က `height:17px` (space မရှိ · hex အတိုင်း) ထုတ်ပြီး
//     shell က browser DOM serialization ပုံစံ (`height: 17px` · `rgb(220, 252, 231)`) ဖြင့် ရေးသည်
//     → declaration များကို canonical ပုံစံ (lowercase prop · `: ` · hex→rgb · `0`→`0px`) ဖြင့် တူညီအောင် ပြောင်း
//   · attribute order — hydration အတွက် attribute အစီအစဉ် အရေးမကြီး (value သာ အရေးကြီး)
//     → tag တစ်ခုချင်းစီရှိ attributes ကို နာမည်အလိုက် sort
//   · `<!-- -->` comment separators — React text-node boundary ဖြစ်၍ မဖျက်ပါ
//     (separator ရှိ/မရှိ ကွာလျှင် hydration text mismatch ဖြစ်နိုင်သောကြောင့် ကွာခြားမှု ဖမ်းရမည်)
// ============================================================
import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

// ---- API mock — MSW ကို မသုံး (deterministic guest render အတွက်) ----
// user=null (guest) → SiteLayout ၏ "ဝင်ရန်" guest branch ✓ shell နှင့် ကိုက်
// lists အလွတ် → Home first-render skeleton markup ✓ shell skeleton နှင့် ကိုက်
// ⚠️ vi.mock factory က hoist ဖြစ်သဖြင့် — brand fixture ကို factory အတွင်းမှာပင် ရေးသည်
// (အောက်မှ const BRAND က ဤပုံစံနှင့် ကိုက်ရမည် — တစ်နေရာတည်း မထိန်းနိုင်သောကြောင့်)
vi.mock('../api.js', () => {
  const S = {
    company_name: 'တောင်သာစံ အိမ်ခြံမြေ',
    tagline: 'ယုံကြည်စိတ်ချရသော အိမ်ခြံမြေ ဝန်ဆောင်မှု',
    logo: '/uploads/brand/test-logo.png',
    about: 'အိမ်၊ ခြံ၊ မြေ ဝန်ဆောင်မှု — စေတနာကောင်းလျှင် ကံကောင်းမည်',
    phone: '09761899991', phone2: '09 761 899 992', phone3: '',
    email: 'umtkrealestate@gmail.com',
    open_hours: 'မနက် ၈း၃၀ မှ ညနေ ၅ နာရီ',
    address: 'အခန်း (၃၀၁-၃၀၂)၊ တိုက် (၁၈)၊ မရမ်းကုန်းမြို့နယ်',
    whatsapp: '', viber: '', telegram: '', facebook: '', tiktok: '', youtube: '', website: '',
    dark_mode: '', glass_effect: '', brand_hero: '1', site_width: '',
    primary_color: '', accent_color: '', dropdown_options: '',
    font_family: '', font_scale: '', glass_blur: '',
    logo_bg: '', logo_padding: '', logo_shape: '', logo_size: '', money_unit: '',
  };
  return {
    api: {
      get: vi.fn(async (path) => {
        if (path === '/api/auth/me') return { user: null };
        if (path === '/api/settings') return { settings: S };
        if (String(path).startsWith('/api/public/properties')) {
          return { items: [], townships: [], wards: [], wardByTownship: {}, townshipByRegion: {} };
        }
        if (path === '/api/public/regions') return { regions: [] };
        if (path === '/api/public/announcements') return { items: [] };
        return {};
      }),
      post: vi.fn(async () => ({})),
    },
    setMoneyUnit: vi.fn(),
    formatMMKAmount: (n) => String(n),
  };
});

// ---- Test brand — production ၏ server-side <meta name="re-brand"> injection ကို
//      တမ်းကြည့် (cachedBrand → ပထမဆုံး render တည်းက shell နှင့် တူညီသော brand) ----
const BRAND = {
  name: 'တောင်သာစံ အိမ်ခြံမြေ',
  tagline: 'ယုံကြည်စိတ်ချရသော အိမ်ခြံမြေ ဝန်ဆောင်မှု',
  logo: '/uploads/brand/test-logo.png',
  about: 'အိမ်၊ ခြံ၊ မြေ ဝန်ဆောင်မှု — စေတနာကောင်းလျှင် ကံကောင်းမည်',
  phone: '09761899991',
  phone2: '09 761 899 992',
  phone3: '',
  email: 'umtkrealestate@gmail.com',
  open_hours: 'မနက် ၈း၃၀ မှ ညနေ ၅ နာရီ',
  address: 'အခန်း (၃၀၁-၃၀၂)၊ တိုက် (၁၈)၊ မရမ်းကုန်းမြို့နယ်',
  whatsapp: '', viber: '', telegram: '', facebook: '', tiktok: '', youtube: '', website: '',
  dark_mode: '', site_width: '', brand_hero: '1',
};

// SettingsContext initial settings (re-brand meta mirror) — shell ကလည်း ဤ fields များကိုသာ ဖတ်သည်
const TEST_SETTINGS = {
  company_name: BRAND.name,
  tagline: BRAND.tagline,
  logo: BRAND.logo,
  about: BRAND.about,
  phone: BRAND.phone,
  phone2: BRAND.phone2,
  phone3: '',
  email: BRAND.email,
  open_hours: BRAND.open_hours,
  address: BRAND.address,
  whatsapp: '', viber: '', telegram: '', facebook: '', tiktok: '', youtube: '', website: '',
  dark_mode: '', glass_effect: '', brand_hero: '1', site_width: '',
  primary_color: '', accent_color: '', dropdown_options: '',
  font_family: '', font_scale: '', glass_blur: '',
  logo_bg: '', logo_padding: '', logo_shape: '', logo_size: '', money_unit: '',
};

// ---- Normalizers (file-header comment ကို ကြည့်ပါ) ----
const hex2rgb = (h) => {
  const n = parseInt(h.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};
const normStyle = (v) => v
  .split(';')
  .map((d) => {
    const i = d.indexOf(':');
    if (i < 0) return d.trim();
    const prop = d.slice(0, i).trim().toLowerCase();
    const val = d
      .slice(i + 1)
      .trim()
      .replace(/#[0-9a-fA-F]{6}\b/g, (m) => hex2rgb(m))
      .split(/\s+/)
      .map((t) => (t === '0' ? '0px' : t))
      .join(' ');
    return `${prop}: ${val}`;
  })
  .filter(Boolean)
  .join('; ');
// <tag attr="…"> ကိုသာ ပြန်ရေးသည် — closing tags/text/comments များ မထိပါ
const norm = (s) => s.replace(/<([a-zA-Z][a-zA-Z0-9-]*)((?:\s[^<>]*?)?)>/g, (_, tag, attrs) => {
  const parts = [...attrs.matchAll(/\s([a-zA-Z-]+)="([^"]*)"/g)]
    .filter(([, k]) => k !== 'data-discover' && k !== 'data-rr-open-button') // react-router internal — hydration အတွက် အရေးမကြီး
    .map(([, k, v]) => [k, k === 'style' ? normStyle(v) : v])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return `<${tag}${parts.map(([k, v]) => ` ${k}="${v}"`).join('')}>`;
});

// prerenderHomeShell က index.js ၏ getBrand() shape ({ name, tagline, logo, extra: settings }) ကို မျှော်လင့်သည်
const SHELL_BRAND = { name: BRAND.name, tagline: BRAND.tagline, logo: BRAND.logo, extra: { ...BRAND } };

const firstDiff = (a, b) => {
  let i = 0;
  const n = Math.min(a.length, b.length);
  while (i < n && a[i] === b[i]) i++;
  const around = (x) => JSON.stringify(x.slice(Math.max(0, i - 90), i + 140));
  return `home-shell parity mismatch — first difference at offset ${i}\n  client: ${around(a)}\n  server: ${around(b)}`;
};

const renderClient = () =>
  renderToString(
    React.createElement(
      MemoryRouter,
      { initialEntries: ['/'], future: { v7_startTransition: true, v7_relativeSplatPath: true } },
      React.createElement(
        Routes,
        null,
        React.createElement(
          Route,
          { path: '/', element: React.createElement(SettingsProvider, null, React.createElement(AuthProvider, null, React.createElement(ToastProvider, null, React.createElement(SiteLayout)))) },
          React.createElement(Route, { index: true, element: React.createElement(Home) })
        )
      )
    )
  );

// cachedBrand က module-load အချိန်မှာပင် ဖတ်သဖြင့် — <meta name="re-brand"> ကို ဤနေရာမှာ
// အရင် inject လုပ် (vi.mock ပြီးရင်း · component imports မလုပ်မီ) ပြီးမှ component များကို
// dynamic import လုပ်သည် — ထို့ကြောင့် SettingsContext ၏ ပထမဆုံး render သည် shell နှင့်
// တူညီသော brand fields များ ရရှိသည် (production server-side injection လမ်းကြောင်း)
import { prerenderHomeShell } from '../../../server/src/home-shell-parts.js';
document.head.insertAdjacentHTML(
  'beforeend',
  `<meta name="re-brand" content='${JSON.stringify(BRAND).replaceAll("'", "&#39;")}'>`
);
const { default: SiteLayout } = await import('../pages/public/SiteLayout.jsx');
const { default: Home } = await import('../pages/public/Home.jsx');
const { SettingsProvider } = await import('../context/SettingsContext.jsx');
const { AuthProvider } = await import('../context/AuthContext.jsx');
const { ToastProvider } = await import('../components/Toast.jsx');

describe('L-5 — home shell ↔ client first render (full-tree SSR parity)', () => {
  test('brand hero ON (settings/mock) — prerendered shell matches client tree', () => {
    localStorage.clear(); // SettingsContext module state (re_settings_cache) ရှင်း — cachedBrand (re-brand meta) ဖြင့်သာ စတင်ရန်
    const client = norm(renderClient());
    const server = norm(prerenderHomeShell({ ...SHELL_BRAND, extra: { ...SHELL_BRAND.extra, brand_hero: '1' } }));
    if (client !== server) throw new Error(firstDiff(client, server));
    expect(client).toBe(server);
  });

  // NOTE — default hero (brand_hero off) case: SettingsContext ၏ cachedBrand သည် module-load
  // အချိန်တွင်သာ ဖတ်သဖြင့် (re-brand meta မှ brand_hero='1' fixture) default-hero branch ကို
  // ဤ test file တွင် တစ်ပြိုင်နက် စစ်ရန် module reload/re-mock လိုအပ်သည် — fragment-level
  // default-hero parity ကို ssrParity.test.js (HERO_H1 · chrome glyphs) နှင့် SiteLayout.test.jsx
  // (default-hero nav/footer) များက ဖုံးလွှမ်းပြီးသား ဖြစ်သည်။
});
