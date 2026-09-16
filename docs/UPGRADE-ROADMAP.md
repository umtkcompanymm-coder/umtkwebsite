# UMTK Real Estate — Current-State Audit & Phased Upgrade Roadmap

Date: 2026-09-03 · Status: **Decision locked — no stack rewrite**. Written after a full
repo review (client + server + schema). Code was **not** modified to produce this document.

---

## 1. Decision (what we will NOT do)

| Proposal | Verdict | Why |
|---|---|---|
| Rewrite to Next.js + TypeScript | ❌ No | App is in production on React 18 + Vite + Express; SEO/SSR needs are already met via the Express home-shell + og/meta/sitemap/robots. A rewrite = months of regression risk for zero UX gain. |
| Tailwind + shadcn/ui everywhere | ❌ No | The project already has a token-based design system (`base.css` + `site.css` + `admin.css`, `--brand` ladder, light/dark/glass modes). Tailwind would discard a working, brand-color-aware system. |
| Framer Motion / Zustand / RHF | ❌ No (for now) | Not required by any concrete pain point. Adopt only when a specific need appears. |
| Keep existing architecture | ✅ Yes | Preserve PostgreSQL schema, API routes, auth, and all existing functions. Improve in place, phase by phase. |

Guardrail for every future task: *do not rewrite or remove existing functionality; preserve
the DB schema and API behavior unless the change explicitly requires it.*

---

## 2. What already exists (audited)

### Frontend — `client/`
- **Stack**: React 18 + Vite + react-router-dom 6 · JS (no TypeScript) · Vitest + Testing
  Library + MSW (47 client tests passing).
- **Design system**: custom token CSS (`--brand` #007a2d ladder, `--accent`, `--surface`,
  `--text` tiers, radii, layered shadows) with **light / dark / glass** modes driven by
  `SettingsContext`; public pages in `site.css`, admin/portal in `admin.css`, shared in `base.css`.
- **Public site** (`/`): hero search, banners, metrics, listings, news, map, features,
  SSR home-shell with byte-exact hydration (`server/src/home-shell-parts.js`).
- **Public pages**: `/properties` (listing + filters + alerts + map), `/properties/:id`
  (detail: gallery/lightbox, spec cards, docs, inquiry, price comparison, reports),
  `/knowledge`, `/about`, `/contact`, `/agents`, `/agent/:id`, favorites, loan calculator.
- **Auth/portals**: staff `/login` + admin `/app`; agent/company portal `/portal/login`;
  roles `admin | manager | staff | viewer`, groups + per-user permissions.
- **GIS**: Leaflet + leaflet-draw + **Turf.js** (`@turf/area`, `point-on-feature`) —
  property maps, area calc, boundary overlays.
- **Charts**: Recharts (market analytics on home/admin).
- **State/data**: React Context (settings/lang/auth) + manual `fetch` + `useEffect`
  (no query cache layer); forms are hand-rolled with server-side validation.

### Backend — `server/`
- **Stack**: Express 4 · **PostgreSQL** via `pg` Pool (DATABASE_URL, optional SSL) ·
  `schema.sql` (26 tables) + `migrations/` + `setup.js`/`seed.js`.
- **Security**: helmet, bcryptjs, JWT, per-route authz middleware, sessions table,
  activity logs, OTP (email/authenticator/telegram), TOTP backup codes, rate limits.
- **Routes** (`src/routes/`, 22 modules): admin, agents, properties, public, media,
  maps, boundaries, salesstats, transactions, knowledge, chatbot, alerts, reports,
  backup, ads, inquiries, testimonials, help, locations, sessions, settings, auth.
- **SEO/SSR**: `index.js` injects per-route `<title>`/meta/og + `robots.txt` +
  `sitemap.xml`; home shell is server-prerendered.
- **Infra deps**: multer + sharp (images/watermark), pdf-lib/pdfkit, exceljs, qrcode,
  nodemailer, megajs, puppeteer, compression, brotli-static, ioredis.

### Testing / QA
- Client: vitest suite (47) incl. `SiteLayout` hydration-ish regression tests.
- Server: route-level tests; Playwright + @axe-core/playwright present (Lighthouse/axe
  checks run on push).

---

## 3. Gap analysis (what ChatGPT's phase list would redo vs. real gaps)

| Suggested phase | Reality in repo |
|---|---|
| Search/filter (price/type/location/area/sale-rent/sort) | ✅ already in `/properties` |
| Map linking + polygon/area + QGIS boundaries | ✅ Leaflet-draw + Turf + `/api/maps`, `/api/boundaries` |
| Admin (property/media/agent/user/analytics, publish/featured) | ✅ `/app` |
| Image optimization, lazy loading, metadata/sitemap/structured data | ✅ WebP thumbs, lazy routes, per-page og/JSON-LD, sitemap |
| Dark/Light mode | ✅ plus glass mode |

**Real gaps (worth doing):**
1. **Public customer account** — today favorites/alerts live in localStorage/email only;
   no public login, saved-search sync, or inquiry history.
2. **Shared validation** — forms hand-rolled on both sides; a shared Zod layer would stop
   client/server drift.
3. **Server-state layer** — manual fetch + Context everywhere; TanStack Query would unify
   caching/retry/refetch when the need bites (watch for stale-data/flash bugs first).
4. **Icon consistency** — emoji render differently per OS (Windows vs Android vs iOS);
   Lucide-style SVGs would normalize cross-platform appearance (optional).
5. **Empty/loading/error state polish** across remaining pages (partially done).
6. **Full-screen map / polygon-search page** (only if GIS is a product goal).

---

## 4. Phased plan (locked)

### Track A — UI/UX (visual, preview each phase)
- A1. Public detail + listing polish ✅ *(glass pass + footer Admin link, committed)*
- A2. **Agent/Company Portal** dashboard → glass/modern ✅ *(09c9e51 — also styled the portal
      dashboard stat cards + tables that previously had NO CSS rules — a merge gap)*
- A2b. Portal register → **2-step wizard** ✅ *(2026-09-04 — Step 1 အကောင့် → Step 2
      ကုမ္ပဏီ/အေဂျင်စီ + အတည်ပြု; step indicator + validation gating + back; also fixed
      stale-nav bug: register ပြီး refreshUser() မခေါ်လို့ /portal ကို မရောက်ဘဲ login page မှာ
      ပိတ်နေတာ — customer AccountPage မှာ ပြင်ခဲ့သလိုပဲ ဒီမှာပါ ပြန်)*
- A2c. Portal register → **email OTP verification** ✅ *(2026-09-07 —
      `register_otp_enabled` setting ဖွင့်ထားပါက agent register ပြီးလျှင် session မထုတ်ဘဲ
      6-digit code ကို email ပို့ပြီး OTP step ပြသည် — verify မှ /portal ရောက်သည်; customer
      register မပါ (auto-login အတိုင်း); SMTP မဖွင့်ရသေးလျှင် OTP ကျော် (auto-login) ·
      MAIL_DEV_CONSOLE=1 ဖြင့် dev/test တွင် email အစား server log)*
- A3. **Admin dashboard** (`/app`) → glass/modern ✅ *(9f72da6 stat/chart/table surfaces,
      6d912dd `.filter-bar` trays — both committed & pushed)*
- A4. Knowledge / About / Contact / Agents directory consistency sweep ✅ *(agent
      directory/profile cards were unstyled (markup/CSS gap) — now glass tiles; About trust &
      testimonial cards glassed; Knowledge/About/Contact verified visually)*
- A5. Shared Empty/Error state components ✅ *(`EmptyState`/`ErrorState` in
      `components/EmptyState.jsx` + glass styling; applied to agents, favorites, listing,
      home, knowledge, placement + portal dashboard/listings/inquiries; Agent error blocks
      now have retry. Legacy `.empty` sites untouched.)* — **Track A complete**

### Track B — Engineering (small, incremental)
- B1. Adopt **Zod** — shared schemas used by both client forms and server routes. ✅ first
      wave: canonical schemas in repo-root `shared/schemas.js` (imported by server + client
      via Vite `fs.allow`); enforced on `/inquiries`, `/wanted`, `/alerts`, `/testimonials`
      with the same Burmese messages, and pre-validated in the contact, property-detail,
      listing-alert and about-testimonial forms. `/report` also switched (reason/details,
      same messages; missing required fields never leak zod's English errors — locked by
      tests). **Track B1 complete** — future forms should reuse the module as they are
      touched.
- B2. Icon audit — replace OS-mismatched emoji with crisp SVGs as touched. ✅ first wave:
      property-card meta rows (location/area/bed/bath/facing/doc/updated) now use the
      repo's own `Icons.jsx` stroke icons (extended with `IconNav`; existing icons made
      sizeable) instead of 📍🧭📐🛏🛁📄🕒 emoji. ✅ second wave: property-detail
      quick-fact cards (bed/bath/floors/facing/dims/frontage/land-type/doc/sqft-price/
      features) now render the same stroke icons (extended with `IconBuilding`,
      `IconWidth`, `IconSparkle`). ✅ third wave: footer trust strip (✅📍🤝⏱️ →
      IconShield/IconPin/IconMoney/IconClock) — updated in BOTH `SiteLayout.jsx` and the
      `home-shell-parts.js` SSR mirror (constants + `.ft-ico svg` sizing), verified clean
      hydration on the prerendered home page. ✅ fourth wave: footer contact rows
      (📞✉️🕐📍 → IconPhone/IconMail/IconClock/IconPin in SocialLinks.jsx + SSR
      `contactRows`); added a permanent `ssrParity.test.js` locking
      `renderToStaticMarkup(SocialLinks)` === the server mirror so footer hydration
      can't silently drift. ✅ fifth wave: last chrome glyphs — nav ❤️ favorites,
      mobile menu ❤️/🌐, footer 🏪/⚙️/🌐, chat FAB 🤖 — all swapped to
      IconHeart/IconAgent/IconSettings/IconGlobe/IconBot in SiteLayout.jsx +
      AIChatWidget.jsx and mirrored byte-for-byte in home-shell-parts.js (new
      exported fragment constants NAV_FAV/MOBILE_FAV/MOBILE_LANG_LABEL/
      PORTAL_LINK/ADMIN_LINK/LANG_H2/CHAT_FAB, reused inside nav()/footer()/shell,
      and locked by ssrParity.test.js via renderToString). B2 complete: no
      OS-dependent emoji left in the public chrome.
- B3. Optional later: TanStack Query on the hottest data pages (home/listing) only if
      stale/flash issues are observed.

### Track C — Features (only after product confirmation)
- C1. Public customer account: users table extension (public role), login,
      favorites sync, saved searches, inquiry history. **DONE (2026-09-04)**: migration
      004 (customer role + `customer_favorites`), `/register` account_type=customer,
      `/api/favorites` CRUD, FavoritesContext server sync (localStorage when logged
      out), `/account` page (login/register/logout), nav greeting.
      **Saved searches DONE (2026-09-04)**: migration 005 + `/api/saved-searches`
      CRUD (50/user cap, per-user isolation), listing page “ရှာဖွေမှု သိမ်းမည်” box
      (auto-named from filters, logged-in only), `/account` list with re-run + delete.
      **Inquiry history DONE (2026-09-04)**: migration 006 (`inquiries.user_id`),
      `optionalUser` middleware on public inquiries POST (logged-in customer မေးမြန်းမှု
      အကောင့်နှင့် ချိတ်), `GET /api/customer/inquiries` (property title/photo + status),
      `/account` “မေးမြန်းထားသော စာရင်းများ” section (status badges + property link),
      detail-page inquiry form auto-prefill from profile.
      **Track C1 COMPLETE.** Also hardened: `express-async-errors` patch so async route
      rejections hit the error handler instead of silently killing the connection.
- C2. Publishing model: publish/draft/featured states if the business wants moderation.
- C3. GIS page (full-screen map, draw-polygon search) if UMTK grows into a GIS platform.

### Sequencing rule
1. Commit all in-flight UI work before starting a phase.
2. One phase at a time → preview → explicit approval → next.
3. Any DOM change on public pages must be mirrored byte-exact in
   `server/src/home-shell-parts.js` (SSR hydration).
4. CSS-only changes are hydration-safe; prefer them where possible.
5. Run client tests + relevant server tests + a Lighthouse/axe spot check per phase.

---

## 5. Maintenance conventions (from repo history)
- Burmese UI copy lives in translation files (`lang-en.js` EN side mirrors `LangContext`);
  keep both dictionaries in sync when adding a label.
- Docs (this file, SESSION-LOG, MERGE-GAP-ANALYSIS) updated at the end of each working
  session so the merge story stays traceable.
- Never use `sudo`/destructive commands; never touch `merge-main` unless asked.
