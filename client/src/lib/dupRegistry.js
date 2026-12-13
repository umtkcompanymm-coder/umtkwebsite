// ============================================================
//  🧬 Duplicate-code registry — မိတ္တူ (mirror) ကုဒ်များ၏ မှတ်ပုံတင် + drift guard
// ------------------------------------------------------------
//  ဘာကြောင့် လိုလဲ — ဤ project တွင် "တစ်နေရာတည်း import လုပ်၍ မရသေး" သော ကုဒ်တုံး
//  မိတ္တူများ ရှိသည် (server ↔ client · lightweight SVG chart ↔ recharts helper ·
//  browser ↔ SSR shell · inline helper ...)။ ထို မိတ္တူများမှာ —
//   ① တစ်ဖက်တည်း ပြင်မိလျှင် ကျန်တစ်ဖက် တိတ်တဆိတ် ကွဲသွားသည် — ဇယားလိုင်း အရောင်၊
//     ဖိုင် URL ဖွင့်ပုံ ကဲ့သို့ နေရာတွင် "တစ်မျက်နှာ မှန် · တစ်မျက်နှာ မှား" ဖြစ်လာသည်
//     (ဘယ်ဖိုင်က မိတ္တူလဲ မသိထားလျှင် ရှာရ ခက်သည်)
//   ② နောက်ပိုင်း duplicate ရှင်းချိန် — ဘယ်ဟာ တကယ် မိတ္တူလဲ / ဘယ်ဟာ ရည်ရွယ်ချက်ရှိရှိ
//     ကွဲနေတာလဲ မခွဲနိုင်တော့ဘဲ "de-dup" လုပ်လိုက်လျှင် UI/ဒေတာ တိတ်တဆိတ် ပြောင်းသွားသည်
//
//  ဤ registry က ထို ၂ ချက်လုံးကို ဖြေရှင်းသည် — group တစ်ခုချင်းစီကို အမျိုးအစား ၃ မျိုးဖြင့်
//    · `mirror`     — body တူရမည်။ ကွဲလျှင် `dupRegistry.test.js` FAIL (ဘယ်ဖိုင် ဘယ်တုံး၊
//                     ဘယ်လို ပြန်ညှိရမလဲ အတိအကျ ပြသည်)
//    · `divergence` — ရည်ရွယ်ချက်ရှိရှိ ကွဲနေသည် (စာတမ်း)။ **de-dup မလုပ်မီ ဤ entry ဖတ်ပါ** —
//                     ရှင်းလိုက်လျှင် ဘာ ပြောင်းသွားမလဲ entry ၏ `dedup` တွင် ရေးထားသည်။
//                     guard မလုပ် (ကွဲခွင့်ရှိသောကြောင့် fail မဖြစ်)
//    · `external`   — အခြား guard test တစ်ခုက ကာကွယ်ထားပြီး (test ဖိုင် ရှိကြောင်းသာ စစ်)
//
//  ✅ ရှင်းပြီး (de-dup လုပ်ပြီး) ဖြစ်သွားလျှင် **FAIL မဖြစ်ပါ** — source ထဲ symbol မရှိတော့ /
//     ဖိုင် မရှိတော့လျှင် ထို group ကို `resolved` ဟု သတ်မှတ်ပြီး "registry မှ ဖျက်နိုင်ပြီ"
//     ဟု အစီရင်ခံသာ ပေးသည်။ guard က ဖမ်းသည်မှာ **drift တစ်မျိုးတည်း** (တစ်ဖက်တည်း ပြင်မိခြင်း)။
//
//  ဤ module သည် **Node-only** (fs) — app bundle ထဲ မပါပါ (`i18nCoverage.js` နည်းတူ)။
//  ကြည့်ရန်:   cd client && npm run dup:audit
//  မှတ်တမ်း:   docs/CODE-CHANGELOG.md  (§1 မိတ္တူမြေပုံ — id များ ဤ registry နှင့် တိုက်စစ်သည်)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** repo root (client/src/lib → ၃ အဆင့် အပေါ်) */
export const REPO_ROOT = path.resolve(HERE, '../../..');

/** ကုဒ်ပြင်ဆင်မှုမှတ်တမ်း — registry ၏ id အားလုံး ဤဖိုင်တွင် ရှိရမည် (guard က စစ်သည်) */
export const CHANGELOG_FILE = 'docs/CODE-CHANGELOG.md';

// ============================================================
//  Registry
// ============================================================
/**
 * @typedef {object} Unit  — မိတ္တူ ရှိကြောင်း စစ်ရမည့် symbol တစ်ခု
 * @property {string} symbol   တူညီရမည့် declaration အမည်
 * @property {string[]} sources repo root မှ ဆက်စပ် ဖိုင်လမ်းကြောင်း ≥ ၂ ခု
 *
 * Group: { id, kind, area, why, dedup, units?, guardTest? }
 */
export const GROUPS = [
  // ─────────────────────────────────────────────────────────
  //  ① mirror — body တူရမည် (guard ရှိ)
  // ─────────────────────────────────────────────────────────
  {
    id: 'chart-line-math',
    kind: 'mirror',
    area: '📈 Line ဇယား သင်္ချာ (SVG ↔ recharts)',
    why:
      'public website ၏ ဇယားက recharts (341KB) ကို homepage bundle မှ ဖယ်ရန် `SiteLineChart.jsx` '
      + 'ဖြင့် ကိုယ်ပိုင် SVG ပြန်ရေးထားသည်။ Admin က Charts.jsx (recharts) ကို ဆက်သုံးသဖြင့် '
      + 'တူညီသော helper များ နှစ်နေရာ ရှိသည် — တစ်ဖက်တည်း ပြင်လျှင် Admin နှင့် Website '
      + 'ဇယား နှစ်ခု တစ်ခုနှင့်တစ်ခု မတူတော့ဘဲ (လိုင်းအရောင်/လအပိုင်းအခြား) ဖောက်သည် မြင်ရသည်',
    dedup: '`client/src/lib/chartMath.js` (သို့) `chartColors.js` ထဲ ရွှေ့ပြီး နှစ်ဖိုင်လုံးမှ import လုပ်ပါ',
    units: [
      { symbol: 'readableLine', sources: ['client/src/components/Charts.jsx', 'client/src/components/SiteLineChart.jsx'] },
      { symbol: 'monthRange', sources: ['client/src/components/Charts.jsx', 'client/src/components/SiteLineChart.jsx'] },
      { symbol: 'yearRange', sources: ['client/src/components/Charts.jsx', 'client/src/components/SiteLineChart.jsx'] },
      { symbol: 'purposeColor', sources: ['client/src/components/Charts.jsx', 'client/src/components/SiteLineChart.jsx'] },
      { symbol: 'MAX_LINES', sources: ['client/src/components/Charts.jsx', 'client/src/components/SiteLineChart.jsx'] },
    ],
  },
  {
    id: 'media-url-helpers',
    kind: 'mirror',
    area: '🖼️ မီဒီယာ URL / ဖိုင် ဖွင့်ခြင်း',
    why:
      'ဓာတ်ပုံ/စာရွက် URL ဆောက်သည့် `fileUrl` ကို Lightbox · TransactionMediaPanel · '
      + 'PropertyDetail · SitePropertyDetail တွင် ၄ မိတ္တူ ရေးထားသည် (public နှင့် admin နှစ်မျက်နှာ '
      + 'တူညီရမည်)။ `openOnKey` (Enter/Space ဖြင့် ဖွင့် — a11y) က ၃ မိတ္တူ — တစ်ဖက်တည်း '
      + 'ပြင်လျှင် keyboard ဖြင့် မဖွင့်နိုင်တော့သည့် မျက်နှာ တစ်ခု ပေါ်လာသည်)',
    dedup: '`client/src/lib/mediaUrl.js` ထဲ ရွှေ့ပြီး လေးဖိုင်လုံးမှ import လုပ်ပါ',
    units: [
      {
        symbol: 'fileUrl',
        sources: [
          'client/src/components/Lightbox.jsx',
          'client/src/components/TransactionMediaPanel.jsx',
          'client/src/pages/admin/PropertyDetail.jsx',
          'client/src/pages/public/SitePropertyDetail.jsx',
        ],
      },
      {
        symbol: 'openOnKey',
        sources: [
          'client/src/components/TransactionMediaPanel.jsx',
          'client/src/pages/admin/PropertyDetail.jsx',
          'client/src/pages/public/SitePropertyDetail.jsx',
        ],
      },
    ],
  },
  {
    id: 'date-helpers',
    kind: 'mirror',
    area: '🗓️ ရက်စွဲ helper',
    why:
      'Dashboard · Reports · NotificationsBell က `today()` ကို ကိုယ်စီ ရေးထားသည် — server သို့ '
      + 'ပို့သည့် ရက်စွဲ filter (start/end) နှင့် ဒေတာ ကောက်ချက် လများ တစ်နေ့တည်း ဖြစ်ရမည်။ '
      + '`startOfMonth()` က Reports နှင့် InquiryOpsReport (tab တစ်ခုတည်းမှာ ဆွဲပြသည့် နှစ်တုံး)',
    dedup: '`client/src/lib/dateRanges.js` ထဲ ရွှေ့ပါ',
    units: [
      {
        symbol: 'today',
        sources: [
          'client/src/components/NotificationsBell.jsx',
          'client/src/pages/admin/Dashboard.jsx',
          'client/src/pages/admin/Reports.jsx',
        ],
      },
      {
        symbol: 'startOfMonth',
        sources: ['client/src/pages/admin/Reports.jsx', 'client/src/components/InquiryOpsReport.jsx'],
      },
    ],
  },
  {
    id: 'unit-helpers',
    kind: 'mirror',
    area: '🧮 ယူနစ်/အတိုင်းအတာ helper',
    why:
      '`fmtMB` (upload limit စာသား) က MediaUploader နှင့် QgisImportPanel (import panel) နှစ်ခု — '
      + 'တူညီသည့် ဖိုင် အရွယ်အစား ကန့်သတ်ချက်ကို ပြသရမည်။ `clamp` က CoverPosModal (admin) နှင့် '
      + 'lib/cover.js (တွက်ချက်) — cover နေရာချမှု နှစ်ခု တူညီရသည်',
    dedup: '`clamp` → `client/src/lib/num.js` · `fmtMB` → `client/src/lib/bytes.js`',
    units: [
      { symbol: 'fmtMB', sources: ['client/src/components/MediaUploader.jsx', 'client/src/components/QgisImportPanel.jsx'] },
      { symbol: 'clamp', sources: ['client/src/components/CoverPosModal.jsx', 'client/src/lib/cover.js'] },
    ],
  },
  {
    id: 'lakh-constant',
    kind: 'mirror',
    area: '💰 သိန်း ↔ ကျပ် ကိန်းသေ',
    why:
      'သိန်းဖြင့် ရေးသည့် ဈေးကို ကျပ်သို့ ပြောင်းသည့် `KYAT_PER_LAKH` က client (Labels · importHints) '
      + 'နှင့် server (importMoney) — တစ်ခုကို ပြင်လျှင် import လုပ်သည့် ဈေး ၁၀ ဆ မှားသည်',
    dedup: '`shared/constants.js` ထဲ ရွှေ့ပါ (server/client နှစ်ဖိုင်လုံး import လုပ်နိုင်သည်)',
    units: [
      {
        symbol: 'KYAT_PER_LAKH',
        sources: [
          'client/src/components/Labels.jsx',
          'client/src/lib/importHints.js',
          'server/src/lib/importMoney.js',
        ],
      },
    ],
  },

  // ─────────────────────────────────────────────────────────
  //  ② divergence — ရည်ရွယ်ချက်ရှိရှိ ကွဲနေသည် (de-dup မလုပ်မီ ဖတ်ပါ)
  // ─────────────────────────────────────────────────────────
  {
    id: 'label-tables',
    kind: 'divergence',
    area: '🔤 label ဇယား (Labels.jsx ↔ Reports/Portal)',
    why: 'ကွဲနေတာ ရည်ရွယ်ချက်ရှိသည် — Labels.jsx က ဖောက်သည် မြင်ရမည့် အရှည်စာသား (ရောင်းရန်/ငှားရန်), Reports.jsx က ဇယား ကော်လံ ကျဉ်းစေရန် အတိုကောက် (ရောင်းရန်/ရောင်းပြီး/ရုပ်သိမ်း), PortalInquiries.jsx က emoji မပါသော portal label (SVG icon ဖြင့် ပြသည်), server/src/routes/reports.js က CSV/PDF အတွက် သီးခြား စာသား',
    dedup: '⚠️ Reports/Portal/server ကို Labels.jsx ကို import ခိုင်းလျှင် CSV/PDF နှင့် ဇယား စာသားများ ရှည်သွားမည် (ကော်လံ ကျဉ်းနေရာတွင် ပြတ်မည်) — ရည်ရွယ်ချက်ရှိရှိ ခွဲထားသည်ကို ဆက်ထားပါ',
  },
  {
    id: 'chart-palette',
    kind: 'divergence',
    area: '🎨 ဇယား အရောင် အစုအဝေး',
    why: '`chartColors.PALETTE` (cyan/blue/violet…) နှင့် `SiteLineChart.jsx` ၏ inline `LINE_COLORS` က မတူပါ — SiteLineChart က ပထမ ၂ အရောင်ကို brand/accent CSS var (`--brand-readable`) ဖြင့် အစားထိုးထားသည် (homepage တွင် brand နှင့်တူအောင်)',
    dedup: '⚠️ LINE_COLORS ကို PALETTE ဖြင့် အစားထိုးလျှင် homepage ဇယား လိုင်း အရောင် (ပထမ ၂ လိုင်း) ပြောင်းသွားမည် — အသွင်အပြင် စစ်ပြီးမှ လုပ်ပါ',
  },
  {
    id: 'money-format',
    kind: 'divergence',
    area: '💵 ငွေ/ဧရိယာ format',
    why: '`fmtMoney` · `fmtAreaNum` က client (api.js · Labels.jsx) နှင့် server (lib/pdf.js · routes/ai.js · routes/ads.js) နှစ်ဘက်တွင် ရှိသည် — decimal/unit/currency လိုအပ်ချက် (UI ↔ PDF/CSV/AI prompt) မတူသဖြင့် body ကွာသည် (PROJECT-GUIDE §12 item 5 တွင် မှတ်ထားသော အကြွေး)',
    dedup: '⚠️ `shared/format.js` သို့ စုလျှင် PDF/CSV တွင် ထွက်သည့် နံပါတ် ပုံစံ ပြောင်းနိုင်သည် — PDF test (`npm run test:pdf`) + AI prompt တိုက်စစ်ပါ',
  },
  {
    id: 'history-field-labels',
    kind: 'divergence',
    area: '🕘 မှတ်တမ်း field ခေါင်းစဉ်',
    why: '`FIELD_LABELS` က HistoryPage.jsx · PropertyDetail.jsx (Admin UI) နှင့် server/src/lib/history.js (diff payload) တွင် ရှိသည် — server က မှတ်တမ်း ဒေတာ (DB) ထဲ ထည့်သည့် စာသားမို့ client မှ မဖတ်နိုင် (dependency လှည့်မရ)',
    dedup: '⚠️ ခေါင်းစဉ် တစ်ခု ပြင်လျှင် သုံးနေရာလုံး ပြင်ရမည် — မှတ်တမ်း အဟောင်း (DB) ထဲက စာသား ပြောင်းမည် မဟုတ်ကြောင်း သတိထားပါ',
  },
  {
    id: 'geo-math',
    kind: 'divergence',
    area: '🗺️ point-in-ring / area field',
    why: 'point-in-ring က MapSearchBox.jsx (lat,lng,ring) · lib/plots.js (pt,ring) · server/src/lib/qgisPlots.js တွင် signature မတူဘဲ သုံးသည် — `AREA_FIELD` (`@area` marker) က client MapSearchBox နှင့် server plotSearch နှစ်ဘက် ရှိရမည် (search index နှင့် UI label)',
    dedup: '⚠️ signature တူအောင် ပေါင်းလျှင် ခေါ်သည့် နေရာ အားလုံး ပြင်ရမည် (map search → plot search → QGIS import) — geometry test ရှိပြီးမှ လုပ်ပါ',
  },
  {
    id: 'phone-intl',
    kind: 'divergence',
    area: '📞 ဖုန်းနံပါတ် (SSR shell mirror)',
    why: '`intlPhone` က ChatButtons.jsx (client) နှင့် server/src/home-shell-parts.js (prerender shell) တွင် နှစ်တုံး — မတူညီသော body ဖြင့် တူညီသော output ထုတ်သည် (shell က client render နှင့် byte-exact ဖြစ်ရမည်)',
    dedup: '⚠️ shell နှင့် client markup ကို `homeShellParity.test.js` က byte-exact စစ်သည် — တစ်ဖက်တည်း ပြင်လျှင် hydration mismatch ဖြစ်မည်',
    guardTest: 'client/src/lib/homeShellParity.test.js',
  },
  {
    id: 'settings-full-flag',
    kind: 'divergence',
    area: '⚙️ settings completeness flag',
    why: '`isFullSettings` (SettingsContext.jsx ↔ AdminPanel.jsx) နှင့် `monthsAgo` (Reports.jsx ↔ InquiryOpsReport.jsx) — ခေါ်သည့် နေရာ၏ ဒေတာ ပုံစံ အပေါ် မူတည်ပြီး ကွဲထားသည် (ရွေးချယ်စရာ အနည်းငယ်)',
    dedup: '⚠️ ပေါင်းလျှင် settings load/merge အစီအစဉ် ပြောင်းနိုင်သည် (`SettingsContext.test.js` ရှိသည်)',
  },

  // ─────────────────────────────────────────────────────────
  //  ③ external — အခြား guard test က ကာကွယ်ထားသည်
  // ─────────────────────────────────────────────────────────
  {
    id: 'ssr-home-shell',
    kind: 'external',
    area: '🏠 Home SSR shell ↔ client markup',
    why: 'server/src/home-shell-parts.js က homepage ကို static markup အဖြစ် ကြိုဆွဲသည် — Home.jsx/SiteLayout.jsx နှင့် ကွဲလျှင် hydration mismatch → static H1 ပျက် → LCP ကျသည်',
    dedup: 'client markup ပြင်တိုင်း shell ကို လိုက်ပြင်ပါ (test က byte-exact စစ်သည်)',
    guardTest: 'client/src/lib/homeShellParity.test.js',
  },
  {
    id: 'service-worker-assets',
    kind: 'external',
    area: '📦 service worker asset မိတ္တူ',
    why: 'client/public/sw.js က asset bucket/hash logic ကို inline မိတ္တူ ထားသည် — lib/swAssets.js နှင့် ကွဲလျှင် stale cache ကြောင့် အဟောင်း bundle ပြန်ပေါ်သည်',
    dedup: 'logic ပြင်လျှင် sw.js ထဲက inline မိတ္တူပါ ပြင်ပါ',
    guardTest: 'client/src/lib/swAssets.test.js',
  },
  {
    id: 'icon-size-tokens',
    kind: 'external',
    area: '⬛ icon အရွယ် token (CSS `:root` ↔ JS)',
    why: 'icon/logo/avatar ပုံများ၏ အရွယ်သည် နှစ်နေရာ ရှိသည် — CSS `client/src/styles/base.css` ၏ `:root --ic-*` (rule များက `var(--ic-…)` ဖြင့် ယူသည်) နှင့် `client/src/lib/iconSizes.js` (IconImg component က inline cap ထည့်သည်)။ တစ်ဖက်တည်း ပြင်လျှင် CSS rule နှင့် component ထုတ်သည့် အရွယ် ကွဲသွားသည် (ဥပမာ 96×96 PNG တစ်ခုတည်းကို 22px နှင့် 24px နှစ်မျိုး ပြ)',
    dedup: 'တန်ဖိုး/ token အသစ် ထည့်လျှင် နှစ်နေရာလုံး ထည့်ပါ — စစ်ချက် အရင်းအမြစ်: `lib/iconCssAudit.js` (token parity + `var(--ic-typo)` + icon rule တွင် fixed-px ပိတ်) ကို `iconSizeCss.test.js` နှင့် `uiRegression.test.js` နှစ်ခုလုံး ခေါ်သည် (`npm run test:ui`)',
    guardTest: 'client/src/lib/iconSizeCss.test.js',
  },
  {
    id: 'plot-label-centering',
    kind: 'external',
    area: '🏷 အကွက် label ဗဟိုချက်ချိန် (JS ↔ CSS `translate`)',
    why: 'label (Leaflet permanent tooltip) နေရာချသည့် JS — `client/src/lib/plotLabelDom.js` (`LABEL_CENTER_CSS`) နှင့် ဗဟိုချက်ချိန်သည့် CSS — `client/src/styles/map.css` (`.plot-label { translate }`) သည် တစ်နေရာတည်းမှ ဆင်းသက်သည် မဟုတ်ပါ။ တစ်ဖက်တည်း ပြင်လျှင် label များ ဗဟိုချက် လွဲသွားသည် — Leaflet က `transform` ဖြင့် နေရာချပြီး ဗဟိုချက်ကို CSS က ချိန်သဖြင့် နှစ်ခု ပေါင်းမှ အလယ်ကျသည် (JS က `offsetWidth/Height` မဖတ်တော့ဘဲ forced reflow မဖြစ်စေရန် ၂၀၂၆-၁၀-၁၆ တွင် ခွဲထားသည်)။ CSS `translate` မထောက်ပံ့သည့် browser တွင် JS က Leaflet ၏ မူလ offset တွက်ချက်မှုသို့ ဆက်သွား (မြင်ကွင်း မမှား · နှေး ဆဲ)',
    dedup: 'တန်ဖိုး နှစ်ခု တူရမည် — စစ်ချက်: `plotLabelCss.test.js` (`LABEL_CENTER_CSS` ↔ `.plot-label` block ထဲက `translate` · `.plot-label` တွင် `transform` ကိုယ်တိုင် မရေးရ · `.leaflet-tooltip` တွင် `translate` မပါရ)',
    guardTest: 'client/src/lib/plotLabelCss.test.js',
  },
];

// ============================================================
//  ကုဒ်တုံး ဖြတ်ထုတ်ခြင်း (extractor)
// ============================================================
/**
 * `code` ထဲမှ `name` declaration တစ်ခုလုံးကို ပြန်ပေးသည် (မရှိလျှင် null)။
 *
 * ဖြတ်သည့် အစ — `^(export )?(async )?function NAME` (သို့) `^(export )?(const|let|var) NAME =`
 * ဖြတ်သည့် အဆုံး — `{}` depth ပြန် 0 ဖြစ်သည့် နေရာ (သို့) depth 0 တွင် `;` / ASI newline
 * String (single · double · template) နှင့် comment များကို ကျော်သည် — ထိုအတွင်း `{` `}` `;`
 * များကို မရေတွက်ရ (မဟုတ်လျှင် body အလယ်မှာ ရပ်သွားမည်)။
 */
export function sliceDeclaration(code, name) {
  const re = new RegExp(
    `^(?:export\\s+)?(?:async\\s+)?(?:function\\s+${name}\\b|(?:const|let|var)\\s+${name}\\s*=)`,
    'm',
  );
  const m = re.exec(code);
  if (!m) return null;
  const start = m.index;
  let i = start + m[0].length;
  let depth = 0;
  let sawBlock = false;
  while (i < code.length) {
    const c = code[i];
    if (c === '/' && code[i + 1] === '/') { while (i < code.length && code[i] !== '\n') i += 1; continue; }
    if (c === '/' && code[i + 1] === '*') { const end = code.indexOf('*/', i + 2); if (end < 0) return null; i = end + 2; continue; }
    if (c === "'" || c === '"' || c === '`') {
      const q = c;
      i += 1;
      while (i < code.length && code[i] !== q) {
        if (code[i] === '\\') i += 1;
        i += 1;
      }
      i += 1;
      continue;
    }
    if (c === '{') { depth += 1; sawBlock = true; i += 1; continue; }
    if (c === '}') {
      depth -= 1;
      i += 1;
      if (depth === 0 && sawBlock) {
        if (code[i] === ';') i += 1;
        return code.slice(start, i);
      }
      continue;
    }
    if (c === ';' && depth === 0 && !sawBlock) return code.slice(start, i + 1);
    if (c === '\n' && depth === 0 && !sawBlock) {
      // ASI — လိုင်း အဆုံးတွင် ဆက်ရန် လိုသည့် အက္ခရာ မရှိလျှင် ရပ်သည် (`;` မပါသည့် const)
      let j = i - 1;
      while (j >= start && /\s/.test(code[j])) j -= 1;
      if (!'+-*/%&|=,?:([{<>'.includes(code[j])) return code.slice(start, i);
    }
    i += 1;
  }
  return null;
}

/**
 * body နှစ်ခုကို နှိုင်းယှဉ်ရန် normalize —
 *   · comment (line · block) ဖျက် — comment ကွာခြားချက်ကို drift မဟုတ်ဟု သတ်မှတ်သည်
 *     (Charts.jsx က SiteLineChart.jsx ထက် ရှင်းလင်းချက် ပို ရေးထားသည်)
 *   · whitespace collapse · နောက်ဆုံး `;` ဖျက် · အစ `export ` ဖျက် (client က export လုပ်၊
 *     server က မလုပ်သည့် ကွာခြားချက်သည် ယုတ္တိကို မထိသဖြင့် drift မဟုတ်)
 * ⚠️ String အတွင်းရှိ `//` (ဥပမာ URL) ကိုပါ ဖျက်သည် — နှစ်ဖက်လုံးတွင် တူညီစွာ ဖျက်သဖြင့်
 *    နှိုင်းယှဉ်မှု မှားမည် မဟုတ်ပါ (သို့သော် URL တစ်ဖက်တည်း ပြောင်းလျှင် မဖမ်းနိုင်ပါ)။
 */
export function normalizeBody(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/;$/, '')
    .replace(/^export\s+/, '')
    .trim();
}

/** repo root မှ ဖိုင် ဖတ်ခြင်း (မရှိလျှင် null) */
export function readSource(rel) {
  const p = path.join(REPO_ROOT, rel);
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
}

/** group တစ်ခုကို စစ်ပြီး drift/status ပြန်ပေးသည် */
export function auditGroup(group) {
  const units = (group.units || []).map((u) => {
    const found = u.sources.map((file) => {
      const code = readSource(file);
      const raw = code ? sliceDeclaration(code, u.symbol) : null;
      return { file, present: !!raw, body: raw ? normalizeBody(raw) : null };
    });
    const present = found.filter((x) => x.present);
    const base = present.length ? present[0].body : null;
    const differing = present.filter((x) => x.body !== base).map((x) => x.file);
    return {
      symbol: u.symbol,
      found,
      presentCount: present.length,
      same: differing.length === 0,
      differing,
      base,
      baseFile: present.length ? present[0].file : null,
    };
  });
  const guarded = group.kind === 'mirror';
  const drifted = guarded && units.filter((u) => u.presentCount >= 2 && !u.same);
  const liveUnits = units.filter((u) => u.presentCount >= 2);
  let status;
  if (!guarded) status = 'doc';
  else if (drifted.length) status = 'drift';
  else if (liveUnits.length) status = 'ok';
  else status = 'resolved';
  return { id: group.id, kind: group.kind, area: group.area, why: group.why, dedup: group.dedup, guardTest: group.guardTest, status, units };
}

/** registry တစ်ခုလုံး စစ်သည် */
export function auditGroups(groups = GROUPS) {
  return groups.map(auditGroup);
}

/** group များ၏ source ဖိုင် အားလုံး (စာရင်း စစ်ရန်) */
export function allSources(groups = GROUPS) {
  return [...new Set(groups.flatMap((g) => (g.units || []).flatMap((u) => u.sources)))];
}
