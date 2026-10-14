# Code ပြင်ဆင်မှုမှတ်တမ်း (CODE-CHANGELOG)

> **ဒီဖိုင် ဘာအတွက်လဲ** — ကုဒ်/ဒေတာ တစ်ခုခု ပြင်တိုင်း (feature · fix · refactor · de-dup ·
> migration) **ဘာပြင်တယ် · ဘယ် ဒေတာ/API ထိတယ် · ဘယ် မိတ္တူ (duplicate) ကို sync ရမလဲ ·
> ဘယ်လို စစ်ဆေးတယ်** ကို မှတ်ထားသည်။ ရည်ရွယ်ချက် ၂ ခု —
> ① နောက်ပိုင်း **duplicate code ရှင်းချိန်** တွင် ဘယ်ကုဒ် မိတ္တူလဲ / ဘာကြောင့် မိတ္တူလဲ
>   ကို မှတ်တမ်းကနေ တိုက်ရိုက် သိရန် (အမှား မတက်စေရ)။
> ② ဒေတာ (DB migration · settings key · seed) ပြောင်းလဲမှုကို commit မှတ်တမ်းနှင့် ချိတ်ထားရန်။
>
> **စည်းမျဉ်း** — ကုဒ် ပြင်တိုင်း အောက်ဆုံး (သို့) သင့်သည့် session ဇယားထဲ **entry တစ်ကြောင်း**
> ထည့်ပါ။ entry တွင် ၅ ခု —
> `ရက်စွဲ/commit` · `ဖိုင်` · `ဘာပြင်တယ်` · `ဒေတာ/API ထိမှု` · `မိတ္တူ sync + စစ်ဆေးချက်`။
>
> မိတ္တူ group စာရင်းကို `client/src/lib/dupRegistry.js` က ထိန်းသည် (ကုဒ်နှင့် တိုက်စစ်သည့်
> guard test ပါသည်)။ **§1 မြေပုံထဲက id များနှင့် registry သည် တူညီရမည်** —
> `client/src/lib/dupRegistry.test.js` က စစ်သည်။

---

## 1. မိတ္တူ (duplicate) မြေပုံ — de-dup မလုပ်ခင် ဒီစာရင်း ဖတ်ပါ

| group id | အမျိုးအစား | မိတ္တူ ဖိုင်များ / symbol | ရှင်းလျှင် ဘာသတိထားရမလဲ |
|---|---|---|---|
| `chart-line-math` | mirror | `components/Charts.jsx` ↔ `components/SiteLineChart.jsx` — `readableLine` · `monthRange` · `yearRange` · `purposeColor` · `MAX_LINES` | `lib/chartMath.js` သို့ ရွှေ့ပါ။ Admin (recharts) နှင့် Website (SVG) ဇယား နှစ်ခု တစ်ခုနှင့်တစ်ခု မကွဲရ |
| `media-url-helpers` | mirror | `fileUrl` — Lightbox · TransactionMediaPanel · PropertyDetail · SitePropertyDetail (၄ မိတ္တူ) · `openOnKey` — ၃ မိတ္တူ | `lib/mediaUrl.js` သို့ ရွှေ့ပါ။ admin/public နှစ်မျက်နှာ URL ပုံစံ တူရမည် |
| `date-helpers` | mirror | `today` — Dashboard · Reports · NotificationsBell · `startOfMonth` — Reports · InquiryOpsReport | `lib/dateRanges.js`။ ရက်စွဲ filter နှင့် ဇယား လ ကောက်ချက် တစ်နေ့တည်း ဖြစ်ရမည် |
| `unit-helpers` | mirror | `fmtMB` — MediaUploader · QgisImportPanel · `clamp` — CoverPosModal · lib/cover.js | တူညီသည့် ကန့်သတ်ချက်/တွက်ချက်မှု — တစ်ဖက်တည်း ပြင်လျှင် UI နှင့် ဒေတာ မကိုက် |
| `lakh-constant` | mirror | `KYAT_PER_LAKH` — Labels.jsx · lib/importHints.js · server/lib/importMoney.js (၃ မိတ္တူ) | `shared/constants.js`။ မှားလျှင် import လုပ်သည့် ဈေး ၁၀ ဆ ကွာ |
| `label-tables` | divergence | Labels.jsx ↔ Reports.jsx ↔ portal/PortalInquiries.jsx ↔ server/routes/reports.js | ⚠️ **ရည်ရွယ်ချက်ရှိရှိ ကွဲ** — Reports က အတိုကောက် (ဇယား ကော်လံ ကျဉ်း)၊ portal က emoji၊ server က CSV/PDF။ Labels.jsx ကို import ခိုင်းလျှင် စာသား ရှည်သွား |
| `chart-palette` | divergence | `lib/chartColors.js` `PALETTE` ↔ `components/SiteLineChart.jsx` `LINE_COLORS` | ⚠️ SiteLineChart က ပထမ ၂ အရောင်ကို brand/accent CSS var ဖြင့် အစားထိုးထားသည် — PALETTE ဖြင့် လဲလျှင် homepage ဇယား အရောင် ပြောင်း |
| `money-format` | divergence | `fmtMoney` / `fmtAreaNum` — client/api.js · client/Labels.jsx ↔ server/lib/pdf.js · routes/ai.js · routes/ads.js | ⚠️ `shared/format.js` သို့ စုလျှင် PDF/CSV/AI prompt ထွက် ပုံစံ ပြောင်းနိုင် — `test:pdf` ဖြင့် စစ် |
| `history-field-labels` | divergence | `FIELD_LABELS` — HistoryPage.jsx · PropertyDetail.jsx ↔ server/lib/history.js | ⚠️ ခေါင်းစဉ် ပြင်လျှင် ၃ နေရာ ပြင်ရ — server က မှတ်တမ်း ဒေတာ (DB) ထဲ ထည့်သည် |
| `geo-math` | divergence | `pointInRing` — MapSearchBox.jsx · lib/plots.js · server/lib/qgisPlots.js · `AREA_FIELD` (`@area`) — MapSearchBox · server/lib/plotSearch.js | ⚠️ signature မတူဘဲ သုံးသည် (lat/lng ↔ pt, ring) — ခေါ်သည့်နေရာ အားလုံး ပြင်ရမည် |
| `phone-intl` | divergence | `intlPhone` — components/ChatButtons.jsx ↔ server/home-shell-parts.js | ⚠️ SSR shell က client markup နှင့် byte-exact ဖြစ်ရမည် — `homeShellParity.test.js` ရှိ |
| `settings-full-flag` | divergence | `isFullSettings` — SettingsContext.jsx ↔ AdminPanel.jsx · `monthsAgo` — Reports.jsx ↔ InquiryOpsReport.jsx | ⚠️ settings load/merge အစီအစဉ် ပြောင်းနိုင် |
| `ssr-home-shell` | external | `server/home-shell-parts.js` ↔ `Home.jsx` + `SiteLayout.jsx` (prerender shell) | client markup ပြင်တိုင်း shell ပါ လိုက်ပြင်ပါ — guard: `homeShellParity.test.js` (byte-exact) |
| `service-worker-assets` | external | `client/public/sw.js` inline asset/bucket logic ↔ `lib/swAssets.js` | logic ပြင်လျှင် sw.js ထဲက inline မိတ္တူပါ ပြင်ပါ — guard: `swAssets.test.js` |
| `icon-size-tokens` | external | `styles/base.css` `:root --ic-*` ↔ `lib/iconSizes.js` (IconImg) | token တန်ဖိုးကို နှစ်နေရာလုံး ပြင်ပါ — guard: `iconSizeCss.test.js` (parity + `var(--ic-typo)` + icon ပုံတွင် fixed-px ပိတ်) |

**စစ်ရန်** — `cd client && npm run dup:audit` (drift ရှိလျှင် exit 1 · drift အတိအကျ ပြသည်)

---

## 2. မှတ်တမ်း — 2026-10-12 → 10-13 session (လက်ရှိ · commit မလုပ်ရသေး)

| ရက်စွဲ | ဖိုင် | ဘာပြင်တယ် | ဒေတာ/API ထိမှု | မိတ္တူ sync + စစ်ဆေးချက် |
|---|---|---|---|---|
| 2026-10-12 | `client/src/pages/public/Home.jsx` · `components/SiteLineChart.jsx` · `components/SiteLineChart.test.jsx` | Homepage ဒေသ ဇယားတွင် “ရောင်း/ငှား” ခလုတ်အစား **`အရေအတွက်` · `ရောင်း` · `ငှား` chip** ။ ရောင်း/ငှား ကို တစ်ခုချင်း/နှစ်ခုလုံး ရွေး၍ လိုင်း ပြသည် (အနည်းဆုံး တစ်ခု ဖွင့်ထားရမည်) | API မထိ — ရှိရင်း `/api/public/properties` ဒေတာကိုသာ စစ်ထုတ်ပြ | `home-shell-parts.js` (SSR shell) ကို client markup နှင့် byte-exact ပြင်ထား → `homeShellParity.test.js` ✔ |
| 2026-10-12 | `client/src/context/lang-zh.js` | ဇယား legend/headline အတွက် 中文 ဖြည့် (`ရောင်း` · `ငှား` · `အရေအတွက်` …) — မြန်မာလို ကျန်နေခဲ့သည် | မထိ (ဘာသာပြန် အဘိဓာန်သာ) | `i18n:baseline` ratchet ပြန်ထုတ် (1332 → 1330) ✔ |
| 2026-10-12 | `server/src/home-shell-parts.js` | prerender shell ၏ ဇယား toolbar/ခလုတ် markup ကို Home.jsx နှင့် တူညီအောင် | မထိ (static markup) | `client/src/lib/homeShellParity.test.js` ✔ → group `ssr-home-shell` |
| 2026-10-12 | `client/src/styles/site.css` · `pages/public/Home.jsx` · `client/src/lib/siteSegCss.test.js` · `server/src/home-shell-parts.js` | **ဇယား toolbar ခလုတ် size မညီမှု ပြင် (အသုံးပြုသူ တိုင်ချက်)** — “အရေအတွက်” · “ရောင်း” · “ငှား” ခလုတ် ၃ ခုကို `.site-seg` (grid · `grid-auto-columns: 1fr`) ထဲ စုသဖြင့် အကျယ်ဆုံး စာသားအတိုင်း သုံးခုလုံး **အကျယ်/အမြင့် တူညီ** (px magic number မလို — font-scale/ဘာသာစကား လိုက်) | မထိ (CSS + markup သာ · API/ဒေတာ မထိ) | 🔴 **SSR shell sync လိုသည်** — `home-shell-parts.js` ကို byte-exact ပြင်ထား (`ssr-home-shell`); `homeShellParity` + `ssrParity` ✔ · guard အသစ် `siteSegCss.test.js` (4 test) · live (:5173) တွင် သုံးခုလုံး 87.13×32 ညီ ✔ (360px တွင် overflow မရှိ) |
| 2026-10-12 | `AGENTS.md` · `CLAUDE.md` · `README.md` · `scripts/check-code-changelog.mjs` · `.github/workflows/ci.yml` · `docs/PROJECT-GUIDE.md` | **စည်းမျဉ်းကို စက်က စည်းစေရ** — `AGENTS.md` (root) တွင် ပြင်တိုင်း မှတ်တမ်းထည့်ရန် · de-dup လုံခြုံရေး · စစ်ဆေးရမည့် command များကို AI/Agent ဖတ်မည့် နေရာတွင် အလိုအလျောက် တင်ထား (CLAUDE.md က ညွှန်း); `scripts/check-code-changelog.mjs` က **ကုဒ် ပြင်ပြီး မှတ်တမ်း မပြင်လျှင်** ကျစေသည်; CI တွင် `change-record-guard` job အသစ် (install မလို) | မထိ (CI job + script အသစ်; secret/env မထိ) | မှတ်တမ်း စစ်ဆေးချက် ✔ · `dup:audit` ✔ · fail/warn လမ်းကြောင်း နှစ်မျိုးလုံး စမ်းပြီး |
| 2026-10-12 | `docs/CODE-CHANGELOG.md` · `client/src/lib/dupRegistry.js` · `client/src/lib/dupRegistry.test.js` · `client/scripts/dup-status.mjs` · `client/package.json` | **ဤမှတ်တမ်း + မိတ္တူ registry/drift guard အသစ်** — ပြင်တိုင်း မှတ်တမ်း ထားရန်၊ de-dup လုပ်ချိန် error မတက်စေရန် | မထိ (`dup:audit` npm script အသစ်) | ကိုယ်တိုင် စစ်သည်: `npm run dup:audit` ✔ · `vitest run src/lib/dupRegistry.test.js` ✔ |
| 2026-10-12 | `server/src/lib/propertyStatus.js` · `server/src/routes/transactions.js` · `server/test/property-status-sync.test.js` · `server/package.json` | **transaction ပယ်ဖျက်/ပြင်/ဖျက်ချိန် property status ပြန်ညှိမှု (အသုံးပြုသူ တိုင်ချက်)** — create (POST) တွင်သာ sold/rented ပြောင်းခဲ့သဖြင့် cancelled/delete ပြီးလျှင် “ရောင်းပြီး” ကျန်ခဲ့သည်။ `syncPropertyStatus()` က create/update/delete တိုင်းတွင် transaction များမှ ပြန်တွက် — `withdrawn` (admin ကိုယ်တိုင် ရုပ်သိမ်း) ကို မဖုံး · create path က pending စာချုပ်ဖြင့် status မဖျက် · `property_id` ပြောင်းလျှင် အဟောင်း+အသစ် နှစ်ခုလုံး ပြန်ညှိ · ပြောင်းလျှင် `property_history` + activity log တွင် မှတ် | API အပြုအမူ ပြောင်း — `PUT/DELETE /api/transactions/:id` က `properties.status` ပါ ပြင်သည် · migration/field အသစ် မထိ | `node --test test/property-status-sync.test.js` ✔ 16 test (pure စည်းမျဉ်း ၇ + real API cancel/pending/delete/kind/property_id/withdrawn/history ၉) |
| 2026-10-12 | `client/src/lib/chatTags.js` (+test) · `client/src/components/AIChatWidget.jsx` · `client/src/styles/site.css` · `client/src/lib/aiChatTagCss.test.js` · `client/src/components/AIChatWidget.test.jsx` · `server/src/lib/tagsAnswer.js` (+test) · `server/src/routes/public.js` | **AI Chat: bot အဖြေ စာသားထဲက tag ကို နှိပ်လို့ရအောင် (ဖောက်သည် တိုင်ချက်)** — bot က “tag chip နှိပ်ပြီး ရှာလို့ရတယ်” ဆိုသော်လည်း စာသားထဲက tag ကို နှိပ်လို့ မရဘဲ အောက်က chip စာရင်းမှာသာ ရခဲ့သည်။ `linkifyTags()` က **တကယ်ရှိသော tag** (`/api/public/tags`) ကို `.ai-tag-link` ခလုတ်အဖြစ် ခွဲပြီး နှိပ်လျှင် ထို tag ဖြင့် ရှာသည် · “🏷 Tags” built-in အဖြေက ကုဒ်ထဲ ရေးထားသော ဥပမာ tag အစား **DB ထဲ တကယ်ရှိသော tag** ကို ပြသည် (နှိပ်တိုင်း ရလဒ် ၀ မဖြစ်စေရ) | API အဖြေ ပြောင်း — `/api/public/ai/search` ၏ `content.answer` (Tags feature) က DB tag စာရင်း ပါလာ · field အသစ် မထိ · tag မရှိလျှင် “နှိပ်လို့ရတယ်” ဟု မဆိုတော့ပါ | `chatTags.test.js` (8) · `aiChatTagCss.test.js` (9) · `AIChatWidget.test.jsx` (9) · server `chat-tags-answer.test.js` (8) ✔ · live (:3001) — Tags အဖြေတွင် “ထောင့်ကွက်” ပေါ် · နှိပ်၍ ရှာလျှင် ၃ ခု တွေ့ ✔ |
| 2026-10-12 | `server/src/routes/public.js` · `server/test/chat-announcement-link.test.js` · `server/package.json` · `client/src/components/AIChatWidget.jsx` · `client/src/styles/site.css` · `client/src/lib/aiChatTagCss.test.js` · `client/src/components/AIChatWidget.test.jsx` | **AI Chat: 📢 ကြော်ငြာ/ကြေညာချက် ကတ် နှိပ်လို့ရအောင် (ဖောက်သည် တိုင်ချက် — “အဲ့မှာ Click လုပ်လို့မရဘူး”)** — ကတ်သည် `<div style=\"cursor:default\">` (onClick မပါ) ဖြစ်သဖြင့် နှိပ်လျှင် ဘာမှ မဖြစ်ခဲ့သည်။ ယခု `<button className=\"ai-card ai-ann-card\">` + “ကြည့်ရန် →” လမ်းညွှန် · အတွင်း link → SPA · အပြင် http(s) → tab အသစ် · link မရှိ → `/ad/:placement` (မရှိလျှင် `/ad/news`) — AdCard/CustomerBell စည်းမျဉ်းနှင့် တူ | API + ပြောင်း — `content.announcements[]` တွင် **`link` · `placement` အသစ်** ပါလာ (client က ရောက်မည့်နေရာ ဆုံးဖြတ်ရန်) | server `chat-announcement-link.test.js` ✔ 3 (real API — သွင်းထားသော ကြော်ငြာ၏ link/placement ပြန်ရ) · client `AIChatWidget.test.jsx` ကြော်ငြာ ၄ ခု ✔ · live (:5173 + :3001) — ကတ် နှိပ် → `/contact` → About ၏ contact အပိုင်း ရောက် ✔ |

| 2026-10-12 | `client/src/styles/base.css` · `styles/site.css` · `styles/admin.css` · `client/src/lib/iconSizes.js` (+) · `components/IconImg.jsx` (+) · `components/UserAvatar.jsx` · `ClientAvatar.jsx` · `AgentAvatar.jsx` · `ChatButtons.jsx` · `PropCard.jsx` · `PropertySocialLinks.jsx` · `SocialLinks.jsx` · `SocialEditor.jsx` · `ShareMenu.jsx` · `pages/public/SitePropertyDetail.jsx` · `pages/portal/PortalSettings.jsx` | **⬛ icon-size system (အသုံးပြုသူ တောင်းဆိုချက် — “ဆိုရှယ်/avatar/icon ခလုတ်များသည် PNG မူရင်းအရွယ်အတိုင်း ကြီးခြင်း မဖြစ်နိုင်တော့သည့် shared icon-size စနစ်”)** — အရွယ်များကို `:root --ic-*` token တစ်နေရာတည်း (semantic `--ic-xs…xxl` · avatar `--ic-av-xs…xl` · role `--ic-chat/wa/link/social/social-btn/share/empty/admin-social/logo`) မှ ရယူပြီး **`width/height: auto` + `max-*` cap** ဖြင့်သာ ကန့်သတ်သည် — ကြီးသော PNG (96×96 · 192×192) သည် token အရွယ်အထိ ကျုံ့ပြီး **မူရင်း သေးသော PNG သည် ဆွဲချဲ့ မခံရတော့ပါ**။ JSX အတွက် `IconImg` (`size` = token/role/px · `kind="avatar"` က natural အရွယ်ကို တိုင်း၍ `min(box, natural)` cover) · CSS အတွက် `.ic`/`.ic-<token>`/`.ic-fill` utility ။ ပြင်ခဲ့သည့် နေရာများ — `.prop-social-btn img` (96px→22px · public တွင် rule မရှိခဲ့သည့် bug) · `.chat-btn-img` · `.pc-wa img` · `.share-pop-item img` · `.social-icon-btn img` · `.social-link-ico` · `.social-field-label .social-ico img` · `.user-avatar img` · `.agent-avatar` (အရွယ် မရှိဘဲ avatar PNG က box ကို ကြီးစေခဲ့သည်) · `.sidebar-logo/login-logo/pl-logo/foot-brand/about-hero-logo/site-logo img` | မထိ (CSS token + component သာ · API/DB/settings key မထိ) | မိတ္တူ sync အသစ် → group `icon-size-tokens` (CSS ↔ JS) · guard အသစ် `iconSizeCss.test.js` (parity · undeclared `var(--ic-…)` · icon rule တွင် fixed-px ပိတ် · raw `<img>` PNG ပိတ်) ၁၇ + `iconSizes.test.js` ၂၄ + `IconImg.test.jsx` ၁၁ ✔ · `logoSizeCss`/`propSocialIconCss` guard ကို token ခေတ်အတိုင်း ပြင် ✔ · client suite 107 files/1021 test ✔ · build ✔ · **live (:5173 · Chromium) တိုင်းတာ — 96×96→22/24/19/18/27/17/16 · 192×192→36/42/44/52/96 · 8×8 နှင့် 16×16 မူရင်းအတိုင်း (ဆွဲချဲ့ 0) ✔** |

| 2026-10-12 | `client/src/lib/uiRegression.test.js` (+) · `client/src/lib/cssAudit.js` (+) · `client/src/lib/iconCssAudit.js` (+) · `client/src/lib/iconSizeCss.test.js` · `client/package.json` · `docs/PROJECT-GUIDE.md` | **CSS/UI regression ၃ မျိုး (မြေပုံ zoom · icon အရွယ် · စာသား အကွက်ကျော်) ကို တစ်နေရာတည်းမှ စစ်သည့် စုစည်း suite** — ယခင် guard ၁၀ ကျော်က ဖိုင်အလိုက် ကွဲနေသဖြင့် “ဒီသုံးချက် ဘယ်မှာ စစ်လဲ” ဆိုသည့် အဖြေ တစ်နေရာ မရှိခဲ့။ ယခု `uiRegression.test.js` (① zoom ② icon ③ စာသား) + `npm run test:ui` (၁၁ ဖိုင် · ၁၂၁ test · ~၁၁ စက္ကန့်) ဖြင့် တစ်ကြိမ်တည်း စစ်နိုင်သည် · CSS parser မိတ္တူ ၈ မျိုးကို `lib/cssAudit.js` (comment/media/group-selector/`:root` var ဖတ်သည်) တစ်နေရာတည်း စုပြီး — icon စည်းမျဉ်းကို `lib/iconCssAudit.js` မှ test ၂ ဖိုင် မျှဝေ သုံးသည် (drift မဖြစ်)။ 《အလွတ် မစစ်ကြောင်း》 သက်သေ — ဟောင်း zoom စည်းမျဉ်း (z≥18 ဖျောက်) ကို ဖမ်းမိမှု · fixed-px icon rule ကို ဖမ်းမိမှု · အကွက်ကျော်နိုင်သည့် selector ၄ ခုလုံး ဖမ်းမိမှု | မထိ (test/doc + npm script သာ · app runtime မထိ) | `npm run test:ui` ✔ ၁၁ ဖိုင်/၁၂၁ test (exit 0) · client suite 108 ဖိုင် ✔ · `dupRegistry` ✔ · ၃ မျိုးလုံး၏ “ဖမ်းစက် ကိုယ်တိုင် အလုပ်လုပ်သည်” assertion များ ထည့်ထား |
| 2026-10-13 | `server/src/routes/transactions.js` · `client/src/pages/admin/Transactions.jsx` · `client/src/components/PropertyTransactionHistory.jsx` (+) · `client/src/components/TransactionMediaPanel.jsx` · `client/src/context/lang-en.js` · `client/src/context/lang-zh.js` · `server/test/transactions-group.test.js` (+) · `client/src/pages/admin/__tests__/Transactions.test.jsx` (+) | **🏠 ရောင်း/ငှား မှတ်တမ်း — အိမ်ခြံမြေ အလိုက် စုစည်းမှု + 📜 History (ကြည့်ရုံသာ)** — ① တူညီသည့် အိမ်ခြံမြေ၏ မှတ်တမ်းများကို လိုင်း များစွာ ပြခဲ့သဖြင့် “UMTK-0204 ရှာလျှင် ၂ လိုင်း” ဖြစ်နေသည် → `group=property` တွင် **လိုင်း တစ်ခု = အိမ်ခြံမြေ တစ်ခု** (မှတ်တမ်း အကြိမ်အရေအတွက် · မီဒီယာ အရေအတွက် · နောက်ဆုံး လုပ်ဆောင်ချက် — မည်သူ စာရင်းသွင်းခဲ့သည် · အချိန်) ② 📜 History ခလုတ် → ထို အိမ်ခြံမြေ၏ မှတ်တမ်း အားလုံး + စာချုပ်/စာရွက်စာတမ်း **ကြည့်/ဒေါင်းလုဒ် ရုံသာ** (`TransactionMediaPanel` `readOnly` — တင်/ဖျက် ခလုတ် လုံးဝ မပေါ်) — “Update လုပ်လို့ရတာမျိုး မလိုချင်” | API အသစ် — `GET /api/transactions?group=property` (စုစည်းပြီး — `txn_count` · `media_count` · နောက်ဆုံး မှတ်တမ်း၏ `creator_name`) · `GET /api/transactions/property/:id` (မှတ်တမ်း အားလုံး + မီဒီယာ တစ်ခါတည်း)။ `group` မပါလျှင် ယခင် အပြုအမူ မပြောင်း (နောက်ကြောင်း လိုက်ဖက်) · migration/DB field အသစ် မထိ | မိတ္တူ — `readOnly` prop ကို `TransactionMediaPanel` တစ်နေရာတည်းတွင်သာ ပြင် (PropertyDetail ၏ အသုံးပြုမှု မပျက်) · `npm --prefix server test test/transactions-group.test.js` ✔ 7 · `npx vitest run src/pages/admin/__tests__/Transactions.test.jsx` ✔ 3 · i18nCoverage ✔ |
| 2026-10-13 | `client/src/styles/map.css` · `client/src/lib/mapSearchFocusCss.test.js` | **🔍 မြေပုံ ရှာဖွေရေး ဝင်း — “Selection Box အစိမ်း” ပြန်ပေါ်မှု (အသုံးပြုသူ တိုင်ချက် · ဒုတိယအကြိမ်)** — ယခင် (၂၀၂၆-၁၀-၀၈) က focus ring ၏ အရောင်/ဘောင်ကို neutral ပြောင်းခဲ့သည်၊ ဒါပေမယ့် **အမှန်ရင်း အကြောင်းရင်း ဖြစ်သည့် cascade tie ကို မဖြေရှင်းခဲ့ပါ** — base.css ရဲ့ `:focus-visible { outline: 2px solid …var(--brand)… }` (0,1,0) နှင့် `.map-search-input { outline: none }` (0,1,0) သည် specificity တူညီသဖြင့် **stylesheet အစဉ်** က ဆုံးဖြတ်သည်။ build တွင် entry CSS ကို `server/src/index.js` က `<style>` အဖြစ် inline လုပ်သဖြင့် ဤဖိုင် ကျော်လွှားနိုင်ခဲ့သည်; ဤ session တွင် map.css သည် lazy `mapMarkers` chunk သို့ ရွှေ့ခံရပြီး **အစဉ် ပြောင်း** သွားသဖြင့် cursor ချတိုင်း အဖြူ box အပေါ် အစိမ်း ၂px ကွက် ပြန်ပေါ်သည်။ ဖြေရှင်းချက် — `.map-search-input:focus` / `:focus-visible` (0,2,0) ဖြင့် အစဉ်မခွဲဘဲ ပိတ်သည် (base.css ၏ `.input:focus` နည်းတူ) | မထိ (CSS + guard test သာ · API/DB မထိ) | မိတ္တူ — `.input:focus` pattern (base.css) နှင့် တူညီအောင် ပြင်ထား · guard အား တိုးချဲ့ (`mapSearchFocusCss.test.js` — rule နှစ်ခု ရှိရမည်; ဖြတ်ကြည့်လျှင် FAIL ဖြစ်ကြောင်း စမ်းပြီး) ✔ 4 test · build ✔ · **live :3001** — ခလုတ်နှိပ်စဉ် `:focus-visible` match=true ဖြစ်လျှင်ပင် `outline: none` ✔ (base rule ကို နောက်ကျ ထည့်၍ အစဉ်လှန်စမ်း: ယခင်→ အစိမ်း ၂px ထွက်သည် · ယခု→ none) |
| 2026-10-13 | `scripts/check-import-boundaries.mjs` (+) · `client/src/lib/importBoundaries.test.js` (+) | **🧱 import boundary guard — “တစ်ခု ပြင်လျှင် တစ်ခု မထိအောင်”** — အလွှာ (layer) ဖြတ် import ကို စက်က ဖမ်းသည် (စည်းမျဉ်း ၆ ခု · ဖိုင် ၅၀၁ စစ်) — ① `client/src/lib` → components/pages/context/api မရ ② component → page မရ ③ client → server မရ ④ server → client မရ ⑤ `server/src/lib` → routes/middleware/index မရ ⑥ `shared/` → client/server မရ။ ဖိုင် တစ်ခု သက်ရောက်သည့် စည်းမျဉ်း **အားလုံး** စစ်သည် (ပထမ တစ်ခုဖြင့် ရပ်လျှင် `server/src/lib` ရှိ ချိုးဖောက်မှု ၃ ခုကို ဖုံးသွားခဲ့သည် — ယခု ဖမ်းမိပြီး ကျဉ်းမြောင်းသည့် specifier-level ခွင့်ပြုချက် `SERVER_LIB_IMPORTS` ဖြင့် ရှင်းထားသည်: `UPLOAD_DIR` · `getSecret` — handler မဟုတ်၊ တန်ဖိုးသာ) · `--self-test` ဖြင့် guard ကိုယ်တိုင် တကယ်စစ်ကြောင်း စမ်း | မထိ (guard script + test သာ · app runtime/API/DB မထိ) | Guard အသစ် `node scripts/check-import-boundaries.mjs` ✔ (exit 0) · `--self-test` ✔ (စည်းမျဉ်း ၄ ခုလုံး အတုအယောက် ချိုးဖောက်မှု ဖမ်းမိ) · `client/src/lib/importBoundaries.test.js` ✔ 4 test (CI `client-tests` job ၏ `npm test` ထဲ အလိုအလျောက် ပါ) |
| 2026-10-13 | `client/src/components/QgisImportPanel.jsx` · `client/src/lib/plots.js` · `client/src/components/MapSearchBox.jsx` · `server/src/lib/plotStylePatch.js` · `server/src/lib/plotSearch.js` · `server/src/routes/plots.js` · `client/src/lib/constantsSync.test.js` | **✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type — Line Style) + field အစီအစဉ် (အသုံးပြုသူ တိုင်ချက် ၂ ခု)** — ① “ရွေးချယ်မှု အရောင် က ကြားထဲ ရောက်နေတယ်” — bulk ဖောင် တွင် selectColor သည် fill ↔ fillStyle အကြား ညပ်နေခဲ့သဖြင့် **သီးခြား “ရွေးချယ်မှု (Selection)” group** ကို grid အောက်တွင် ခွဲ · ② “Selection Type ကို Line Style ရွေးလို့လဲ ရချင်တယ်” — `style.selectStyle` အသစ် (solid/dash/dot/dashdot · မူလ dash = ယခင် `6 4`) ။ MapSearchBox က layer အလိုက် dashArray ဆွဲ · QGIS export ထဲ မပါသဖြင့် re-import တိုင်း ဆက်ထိန်း (selectColor ကဲ့သို့) | API/DB ပြောင်း — `style` JSONB ထဲ `selectStyle` အသစ် (migration မလို · JSONB field) · `PATCH /api/plots/:id/style` + `PATCH /api/plots/style` (APPEARANCE_FIELDS) က လက်ခံ · `/plots/search` ရလဒ်တွင် ပါလာ | மိတ္တူ sync အသစ် → `SELECT_STYLE_KEYS` (client `lib/plots.js` ↔ server `plotStylePatch.js`) · guard `constantsSync.test.js` ✔ · `plots.test.js` (selectStyleOf/selectDashArray) · `QgisImportPanel.test.jsx` (bulk gating · field အစီအစဉ် · dropdown) · server `plots-api.test.js` (patch/index.json/search/re-import) ✔ |

**မစစ်နိုင်ခဲ့သည့် အချက်** — လည်ပတ်နေသော server ကို မပြန်စတင်ရသေးသဖြင့် **live site ၏
prerender shell** တွင် chip အသစ် ပါလာသည်ကို restart/deploy ပြီးမှ မြင်ရမည် (dev မှာမူ parity test
ဖြင့် byte-exact စစ်ထားသည်)။
| 2026-10-13 | `server/src/routes/reports.js` · `client/src/pages/admin/Reports.jsx` · `client/src/styles/admin.css` · `client/src/context/lang-en.js` · `client/src/context/lang-zh.js` · `server/test/report-timeline-kind.test.js` (+) · `client/src/lib/reportTimelineDrilldown.test.js` (+) · `server/package.json` | **🕘 Reports → Timeline: “ကလစ်လို့ မရ” badge များကို နှိပ်၍ အသေးစိတ် ကြည့်နိုင်စေရ (အသုံးပြုသူ တိုင်ချက်)** — ဇယားထဲက “ပြင်ဆင်မှု ၄ ခု · ရောင်း/ငှား ၂ ကြိမ် · ကြော်ငြာ ၁ ခု” သည် `<span>` ဖြစ်သဖြင့် နှိပ်၍ မရခဲ့ပါ။ ယခု badge ၃ ခု + Data သွင်းနေ့ + KPI ကတ် (စုစုပေါင်း · ပြင်ဆင်မှုများ · ရောင်း/ငှား) သည် **ခလုတ်** ဖြစ်ပြီး နှိပ်လျှင် ထို အမျိုးအစား (+ထို အိမ်ခြံမြေ) ဖြစ်ရပ်များသာ ပြသည့် ဖြစ်ရပ် ဇယားသို့ တိုက်ရိုက် ဆင်းသည် (ထပ် နှိပ် → စစ်ထုတ်မှု ပြန်ဖျက် · စိပ် + “ရှင်းမည်” ဖြင့် မြင်ရသည်)။ စစ်ထုတ်မှုကို URL (`tl_kind`/`tl_id`) တွင် သိမ်းသဖြင့် link ကူးပို့နိုင်။ “ရောင်း/ငှား ဖြစ်ရပ်” ကတ်သည် (deals + entries) ရောနေခဲ့သဖြင့် **deal သက်သက်** ဖြစ်စေရန် ပြင်သည် (နှိပ်လျှင် ပြသည့် အရေအတွက်နှင့် ကိုက်ရန်) | **API ထိ** — `GET /api/reports/property-timeline` တွင် `kind` (entry·change·deal·ad) parameter အသစ် · response တွင် `counts` အသစ် (စစ်ထုတ်မီ စုစုပေါင်း — ကတ်များ သုည မဖြစ်စေရ) · DB/migration မထိ · မမှန်သော `kind` → စစ်ထုတ်ခြင်း မလုပ် (၅၀၀ လွတ် မထွက်စေရ) | server `report-timeline-kind.test.js` ✔ ၅ (real API/DB — counts · kind ၄ မျိုး · kind+property_id · bogus) · client guard `reportTimelineDrilldown.test.js` ✔ ၆ · client suite 111 ဖိုင်/1075 ✔ · i18n ratchet ✔ (EN “View these events” · ZH “查看这些事件”) · `server/package.json` test စာရင်းထဲ ထည့်ထား · build ✔ · dup:audit ✔ (**Live** :3001 · Chromium — API ကို ကုဒ်အသစ်ဖြင့် ပြန်စတင် (PID 14028 · log → `server-drilldown.log`) → KPI “ပြင်ဆင်မှုများ” နှိပ် → 58/77 (အားလုံး ✏️ ပြင်) ✔ · UMTK-0001 ၏ “2 ခု” badge → URL `tl_kind=ad&tl_id=1` · 2/22 (အားလုံး 📣) ✔ · “ရောင်းငှား ဖြစ်ရပ်” ကတ် → 1/77 (🟢 ရောင်း — ဈေး+ဖောက်သည် ပါ) ✔ · “ရှင်းမည်” → 77 ✔) |

**Live စစ်ဆေးမှု မှတ်တမ်း (2026-10-12 · နောက်ပိုင်း)** — :3001 API server ကို ကုဒ်အသစ်ဖြင့်
ပြန်စတင်ပြီး (`node src/index.js` · listener PID 14412 · log → `server-restart.log`) —
`/api/public/ai/search` ၏ Tags အဖြေ (DB tag “ထောင့်ကွက်”) ✔ · tag ဖြင့် ရှာ → ၃ ခု ✔ ·
ကြော်ငြာ ကတ် `link`/`placement` (id 2 → `/contact` · id 8 → external https) ✔ ·
Browser (:5173) မှ ကတ် နှိပ် → `/about#contact` ✔ (ဤဖိုင် ထိပ်ပိုင်း မှတ်ချက် — chip အသစ်
ပါလာမှုမှာလည်း restart ပြီးသဖြင့် live ဖြစ်ပြီ)။

---

## 3. မှတ်တမ်း — ယခင် commit များ (2026-09-15 → 2026-10-09)

| ရက်စွဲ | commit | ဘာပြင်တယ် | ဒေတာ/API ထိမှု |
|---|---|---|---|
| 2026-10-09 | `98b40d1` | Deploy 10-09 bundle | — |
| 2026-10-08 | `2c2681c` | ဓာတ်ပုံ viewer crash + plot ခလုတ် ဂဏန်း + deploy script ခိုင်မာအောင် | — |
| 2026-10-07 | `b265c5a` … `98d53a0` | Deploy bundle ၅ ခု | migration `033_plan_per_account` (b265c5a) — plan ကို account အလိုက် |
| 2026-09-30 | `e76aa4c` | `SETTINGS_ENCRYPTION_KEY` မရှိလျှင် settings secrets **fail-closed** | env key လိုအပ်လာ — deploy runbook စစ် |
| 2026-09-29 | `f254688` | 2026-09-29 audit အစီရင်ခံစာ + H-1 shipped | — |
| 2026-09-29 | `14610d9` | public property payload မှ **staff ဆက်သွယ်ရန် အချက်အလက် မပေါက်ကြားစေရ** | `/api/public/properties` response field ဖြတ် |
| 2026-09-29 | `fa48b9e` | testimonial + alert-subscriber tab ကို Administration မှ ဖယ် | Admin UI |
| 2026-09-29 | `90cd086` | portal listing delete ကို in-app dialog ဖြင့် | portal API |
| 2026-09-29 | `29c85de` | Email/Telegram/MEGA တစ်နေရာတည်း (admin tab မှားနေမှု ပြင်) | admin tab + settings |
| 2026-09-29 | `77f6daf` | sign-up တွင် verification code မကျော်နိုင်ရ · Telegram OTP switch တကယ်ဖြစ်စေ | migration `032_signup_otp_required` · `/api/auth/*` |
| 2026-09-29 | `3c37d1f` · `124e07f` | parcel layer ၏ zoom အတိုးအလျှော့ audit + zoom bounds ကို admin ရှင်းနိုင် | map layer settings |
| 2026-09-29 | `10bda9f` | ကိုယ်ပိုင် စာရွက်များကို **permission-checked signed URL** ဖြင့် · cover/import/settings ကျန် အလုပ် | migration `030_plot_import_log` · `031_cover_zoom` · media API |
| 2026-09-25 | `1228811` | QGIS map import · buyer lead ကို credit ဖြင့် ဖွင့် · ward zoom အထက် plot ကာကွယ် | migration `025`–`029` (plot_layers · plot_layer_fields · inquiry_assigned · inquiry_assign_ack · lead_unlocks) |
| 2026-09-22 | `f6df240` | app တစ်ခုလုံး ရွေးထားသည့် ဘာသာစကား လိုက်စေ (EN/中文 အကြွေး ဆပ် + ဒေတာ audit) | migration `022_help_section_views` · `023_locations_i18n` · `024_announcement_image_data` |
| 2026-09-21 | `f454425` | မြန်မာ/English/中文 သုံးဘာသာ (မြန်မာ record မထိ) | migration `021_content_i18n` |
| 2026-09-16 | `0ca61f6` | admin ကြော်ငြာ/အသိပေးချက် ကို website bell ထဲ | migration `020_customer_broadcasts` |
| 2026-09-15 | `0ee616c` | per-sqft ဈေး (သိန်း) · API Keys hub · ဒုတိယ ဖုန်း | migration `019_secondary_contact_phone` (+ `001` seed) |
| 2026-09-15 | `c3e2b92` | env precedence · default brand color · header logo size · home API preload | migration `018_default_brand_color` |

---

## 4. ဒေတာ (DB) ပြောင်းလဲမှု မှတ်တမ်း — migration များ

| migration | commit | ရက်စွဲ | အကြောင်းအရာ |
|---|---|---|---|
| `033_plan_per_account` | `b265c5a` | 2026-10-07 | plan (tier/expiry) ကို account အလိုက် |
| `032_signup_otp_required` | `77f6daf` | 2026-09-29 | sign-up တွင် OTP မဖြစ်မနေ |
| `031_cover_zoom` | `10bda9f` | 2026-09-29 | cover ဓာတ်ပုံ zoom |
| `030_plot_import_log` | `10bda9f` | 2026-09-29 | plot import မှတ်တမ်း |
| `029_lead_unlocks` | `1228811` | 2026-09-25 | credit ဖြင့် lead ဖွင့်မှု မှတ်တမ်း |
| `028_inquiry_assign_ack` | `1228811` | 2026-09-25 | မေးမြန်းချက် လွှဲအပ်မှု အတည်ပြု |
| `027_inquiry_assigned` | `1228811` | 2026-09-25 | မေးမြန်းချက် တာဝန်ခံ |
| `026_plot_layer_fields` | `1228811` | 2026-09-25 | plot layer field များ |
| `025_plot_layers` | `1228811` | 2026-09-25 | QGIS plot layer |
| `024_announcement_image_data` | `f6df240` | 2026-09-22 | ကြော်ငြာ ဓာတ်ပုံ ဒေတာ |
| `023_locations_i18n` | `f6df240` | 2026-09-22 | တည်နေရာ အမည် ဘာသာပြန် |
| `022_help_section_views` | `f6df240` | 2026-09-22 | Help ပိုင်း ကြည့်ရှုမှု |
| `021_content_i18n` | `f454425` | 2026-09-21 | content ဘာသာပြန် |
| `020_customer_broadcasts` | `0ca61f6` | 2026-09-16 | ဖောက်သည် bell အသိပေးချက် |
| `019_secondary_contact_phone` | `0ee616c` | 2026-09-15 | ဒုတိယ ဆက်သွယ်ရန် ဖုန်း |
| `018_default_brand_color` | `c3e2b92` | 2026-09-15 | default brand အရောင် |

> migration အသစ် ထည့်တိုင်း — ဤဇယားနှင့် `server/src/migrations/` နှစ်ခုလုံး အသစ်ရမည်
> (up.sql · down.sql အတွဲလိုက်)။

---

## 5. de-dup (duplicate ရှင်းခြင်း) checklist — error မတက်စေရ

1. `npm run dup:audit` ဖြင့် အရင်ကြည့် — group က `mirror` လား `divergence` လား။
2. `divergence` ဖြစ်လျှင် **မရှင်းခင်** registry ထဲက `dedup` မှတ်ချက် ဖတ်ပါ (UI/PDF/CSV
   စာသား ပြောင်းသွားနိုင်သည်)။
3. `mirror` ဖြစ်လျှင် — shared module တစ်ခုသို့ ရွှေ့ပြီး **အားလုံး** import လုပ်စေပါ။
4. ရှင်းပြီးလျှင် registry ထဲက entry ကို ဖျက်ပါ (test FAIL မဖြစ်ပါ — `resolved` ဟု သာ အစီရင်ခံသည်)၊
   §1 ဇယားထဲက လိုင်းကိုပါ ဖျက်ပါ။
5. စစ်ဆေး — `cd client && npm test` (drift guard အပါ) · server: `cd server && npm test` ·
   UI ပြောင်းလဲမှုရှိလျှင် `npm run build` ။
6. မှတ်တမ်း — §2/§3 ဇယားထဲ entry အသစ် ထည့် (**ဒေတာ/API ထိမှု** ကော်လံ မကျန်ခဲ့စေရ)။

---

## 6. entry အသစ် ထည့်ရန် ပုံစံ (ကော်ပီ)

```markdown
| 2026-10-13 | `client/src/...` · `server/src/...` | ဘာပြင်တယ် (အတိုချုပ်) | DB migration / API field / settings key — မထိလျှင် “မထိ” | မိတ္တူ group id + စစ်ဆေးသည့် test/command |
```
