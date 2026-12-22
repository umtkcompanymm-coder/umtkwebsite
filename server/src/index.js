// Express 4 သည် async route rejection ကို error handler ဆီ မပို့ဘဲ connection ပျက်သွားသည် —
// ဒီ patch ကို ပထမဆုံး import လုပ်ထားလျှင် async error အကုန် အောက်က error middleware ဆီ ရောက်သည်
import 'express-async-errors';
import express from 'express';
import crypto from 'node:crypto';
import compression from 'compression';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { loadServerEnv, ENV_PATH } from './lib/loadEnv.js';
// 🔒 MA-06 Phase 6E — deterministic read-only startup switch (default off)
import { assertReadOnlyStartupConfig } from './lib/readOnlyStartup.js';
import { query, q1 } from './db.js';
import { ensureSetup } from './lib/ensureSetup.js';
// 📁 uploads/ တည်နေရာ — `UPLOAD_DIR` env ဖြင့် ပြောင်းနိုင် (instance ၂ ခု shared volume · lib/paths.js)
import { UPLOAD_DIR, ensureUploadDir } from './lib/paths.js';
import { buildAllowedOrigins } from './lib/corsOrigins.js';
import { registerUploadServing } from './middleware/uploadServing.js';
import { registerStaticServing } from './middleware/staticServing.js';
import { registerShutdownHandlers } from './lib/shutdown.js';
import { registerBackgroundJobs } from './backgroundJobs.js';
import seoRoutes from './routes/seo.js';
import healthRoutes from './routes/health.js';
import { errorHandler } from './middleware/errorHandler.js';
import { getBrand, reqOrigin, renderIndexHtml } from './lib/brandHtml.js';
import { registerFavicon } from './lib/favicon.js';
import { exportTimingMiddleware } from './lib/exportTiming.js';
import { requireStrongSecret, requireAuth } from './middleware/auth.js';
import { requirePerm } from './lib/permissions.js';
import { csrfProtect } from './middleware/csrf.js';
import { warmRateLimitStore } from './lib/rateLimitStore.js';
// 🔐 M-5/H-2 — settings secrets encryption-at-rest (boot fail-fast + plaintext စစ်ဆေးချက်)
import { encryptionKeyConfigured, encryptionKeyProblem, plaintextSecretKeys, SECRET_KEYS } from './lib/secretCrypto.js';
// 🌐 S-R4 — TRUST_PROXY ကို hop အရေအတွက်/subnet အနေနှင့်သာ ယုံရန် (lib/trustProxy.js ဖတ်ပါ)
import { parseTrustProxy } from './lib/trustProxy.js';
// 🔐 M-11 — register CAPTCHA (boot warning အတွက်)
import { captchaEnabled } from './lib/captcha.js';


// .env ကို process env ထက် ဦးစားပေး load — စက်ပတ်ဝန်းကျင်တွင် PORT=0 ကဲ့သို့ တန်ဖိုး ကျန်နေလျှင်
// API က random port ပေါ် တက်၍ client proxy (3001) နှင့် မကိုက်ပဲ API request အားလုံး 500 ဖြစ်သည်။
// (db.js ကလည်း ခေါ်ပြီးသား — idempotent ဖြစ်၍ warning တစ်ကြိမ်သာ ထွက်သည်)
loadServerEnv();

// 🔒 MA-06 Phase 6E — read-only startup mode. Invalid values fail fast here
// (before any DB, Redis, Chrome, Telegram, or background work).
const READ_ONLY_STARTUP = assertReadOnlyStartupConfig();
if (READ_ONLY_STARTUP) {
  console.log('[startup] MA06_READ_ONLY_STARTUP=1 — read-only startup mode active (boot side effects suppressed)');
}

// ⚠️ Safety net — မှားယွင်းသော request တစ်ခု (ဥပမာ id=NaN) ကြောင့် server တစ်ခုလုံး
// crash မဖြစ်စေရန် — error ကို log လုပ်ပြီး ဆက်လက်လည်ပတ်သည် (log ဖြင့် နောက်ကြောင်း ရှာနိုင်သည်)
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason instanceof Error ? reason.stack || reason.message : reason);
});
process.on('uncaughtException', (err) => {
  // sync error ဖြစ်၍ state မသေချာ — log ပြီး exit လုပ်ကာ process manager က ပြန်စေသည်
  console.error('[uncaughtException]', err.stack || err.message);
  setTimeout(() => process.exit(1), 100);
});

// 🔐 Security hardening — JWT_SECRET အားနည်း/မပါလျှင် server က refuse to start
// (public-known secret ဖြင့် token အတု ထုတ်ခံရခြင်း ကာကွယ်ရန်)
requireStrongSecret();

// 🔐 F-04/H-2 — cheap production fail-fast checks (env-only, no DB, no heavy I/O)
// These run before expensive startup work (for example client asset precompression)
// so bad production flags fail fast.
if (process.env.SKIP_RATE_LIMITS === '1') {
  if (process.env.NODE_ENV === 'production') {
    console.error('🚨🔴 [SECURITY] SKIP_RATE_LIMITS=1 ကို PRODUCTION တွင် ဖွင့်ထားသည် — rate limit / brute-force lock အားလုံး ပိတ်မည်။ server/.env မှ ဖယ်ပြီး ပြန်စပါ။ (F-04 fail-fast)');
    process.exit(1);
  }
  globalThis.__skipRateLimits = true;
  console.warn('⚠️ [SECURITY] SKIP_RATE_LIMITS=1 ဖွင့်ထားသည် — rate limits ပိတ်နေသည် (test-only). Production တွင် ဘယ်တော့မှ မဖွင့်ပါနှင့်။');
}
if (process.env.AUTO_SETUP === 'true' && process.env.NODE_ENV === 'production') {
  console.error('🚨🔴 [SECURITY] AUTO_SETUP=true ကို PRODUCTION တွင် ဖွင့်ထားသည် — boot ချိန်တိုင်း schema ensure/reset လုပ်မည်။ server/.env မှ ဖယ်ပြီး ပြန်စပါ။ (F-04 fail-fast)');
  process.exit(1);
}
// 🔐 M-5 + H-2 — settings-table secrets encryption-at-rest (lib/secretCrypto.js)
// key ချိတ်ထားလျှင် SMTP/Telegram/MEGA/Gemini/ZIP-password/Google-Maps ကို AES-256-GCM ဖြင့် သိမ်းသည်။
// 🔐 H-2 **fail-closed**: key မရှိ (သို့) အားနည်းလျှင် `encryptSecret()` က throw လုပ်သဖြင့်
// production တွင် server ကို လုံးဝ မစတင်တော့ပါ (plaintext credential သိမ်းနိုင်သော အခြေအနေကို ပိတ်)။
// ဤစစ်ချက်သည် boot အစတွင် (DB မချိတ်မီ) ပြေးသည် — settings.js/CI .env မှားမိလျှင် ချက်ချင်း သိရသည်။
if (!READ_ONLY_STARTUP && process.env.NODE_ENV !== 'production' && process.env.SETTINGS_ENCRYPTION_KEY === undefined) {
  try {
    const newKey = crypto.randomBytes(32).toString('hex');
    const stamp = new Date().toISOString().slice(0, 10);
    fs.appendFileSync(ENV_PATH, `\n# 🔐 H-2 — server boot က ${stamp} တွင် အလိုအလျောက် ဖန်တီး (settings secrets encryption — ဤ key ပျောက်လျှင် secret များ ဖတ်၍မရ)\nSETTINGS_ENCRYPTION_KEY=${newKey}\n`);
    process.env.SETTINGS_ENCRYPTION_KEY = newKey; // key cache တွက်မီ set — ဤ boot ချက်ချင်း အသုံးပြုနိုင်
    console.log('🔐 SETTINGS_ENCRYPTION_KEY အသစ် ဖန်တီးပြီး (server/.env) — settings secrets ကို အလိုအလျောက် စာဝှက်သိမ်းမည် (⚠️ backup ထားပါ)');
  } catch (e) {
    console.warn(`🔐 SETTINGS_ENCRYPTION_KEY အလိုအလျောက် ဖန်တီး/သိမ်း၍မရ (${e.message}) — secret သိမ်းလျှင် 409 ဖြစ်မည် (server/.env ထဲ ထည့်ပါ)`);
  }
}
if (!encryptionKeyConfigured()) {
  const why = encryptionKeyProblem() || 'SETTINGS_ENCRYPTION_KEY မကောင်းပါ';
  const hint = 'key ဖန်တီး: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))" → server/.env တွင် SETTINGS_ENCRYPTION_KEY=<hex 64> ထည့်ပြီး ပြန်စပါ';
  if (process.env.NODE_ENV === 'production') {
    console.error(`🚨🔴 [SECURITY] ${why} — ${hint}။ secrets ကို စာဝှက်၍ မရဘဲ production server ကို မစတင်ပါ (fail-closed · H-2 fail-fast)`);
    process.exit(1);
  }
  console.warn(`⚠️ [SECURITY] ${why} — ${hint} (dev/test — boot ဆက်သည် · production တွင် မစတင်ပါ)`);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.disable('x-powered-by'); // နည်းပညာ ရှာဖွေခေါင်းယူမှု (info disclosure) ကာကွယ်

// 🔐 Security headers (helmet) — CSP ဖွင့်ထားသည် (XSS defense-in-depth):
//  · script-src 'self' — inline/ပြင်ပ script ပိတ် (Vite production build က self module script သာသုံး)
//  · style-src 'unsafe-inline' — React style attribute + Leaflet map လိုအပ်ချက်
//  · img/connect — map tiles (CARTO/OSM/Esri) + geocoding (nominatim) + data:/blob: (marker/ဒေါင်းလုဒ်)
//  · frame-ancestors 'self' — clickjacking ကာကွယ် (X-Frame-Options: SAMEORIGIN နှင့် ကိုက်ညီ)
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      'default-src': ["'self'"],
      'base-uri': ["'self'"],
      'object-src': ["'none'"],
      'frame-ancestors': ["'self'"],
      'form-action': ["'self'"],
      'script-src': ["'self'", 'https://challenges.cloudflare.com'], // M-11 — Turnstile widget script
      'frame-src': ["'self'", 'https://challenges.cloudflare.com'], // M-11 — Turnstile widget iframe
      'style-src': ["'self'", "'unsafe-inline'"],
      // ⚠️ base tile host များ — client/src/lib/mapLayers.js ၏ provider စာရင်းနှင့် ကိုက်ရမည်။
      // CARTO (basemaps.cartocdn.com) ကို ဖယ်ထားသည် — API key မပါလျှင် "API KEY REQUIRED"
      // watermark tile ပြန်သဖြင့် ၂၀၂၆-၀၉-၂၅ တွင် လုံးဝ မသုံးတော့ပါ (mapLayers.test.js က ကာထားသည်)
      'img-src': ["'self'", 'data:', 'blob:',
        'https://*.tile.openstreetmap.org', 'https://tile.openstreetmap.de',
        'https://tile.openstreetmap.jp', 'https://server.arcgisonline.com'],
      'font-src': ["'self'", 'data:'],
      'connect-src': ["'self'",
        'https://*.tile.openstreetmap.org', 'https://tile.openstreetmap.de',
        'https://tile.openstreetmap.jp', 'https://server.arcgisonline.com',
        'https://nominatim.openstreetmap.org',
        // နယ်နိမိတ်မျဉ်း fallback — static bundle (/api/boundaries) မရှိမှသာ
        // browser မှ Overpass သို့ တိုက်ရိုက် ခေါ်သည် (CORS ရှိ · API key မလို)
        // ⚠️ mirror သုံးခုလုံး **ထည့်ရမည်** — MapSearchBox က primary မကျလျှင်
        // kumi.systems → private.coffee သို့ ဆက်စမ်းသည်။ CSP ထဲ မပါလျှင် browser က
        // တောင်းဆိုမှုကို ဖြတ်ပစ်သဖြင့် **အိမ်အမှတ်/အကွက်အမှတ် ရှာဖွေမှု production တွင်
        // အမြဲ မအောင်မြင်**ပါ ("ရလဒ် မပေါ်" — ၂၀၂၆-၀၉-၂၄ ပြင်)။
        // `server/test/csp-geocoder.test.js` က ဤစာရင်းနှင့် client ကုဒ်ကို တိုက်စစ်သည်။
        'https://overpass-api.de',
        'https://overpass.kumi.systems',
        'https://overpass.private.coffee'],
      'media-src': ["'self'", 'blob:', 'data:'],
      'worker-src': ["'self'", 'blob:'],
      'manifest-src': ["'self'"],
      // helmet default ပါ upgrade-insecure-requests ကို ပိတ် — local http (localhost) စမ်းမှုတွင်
      // subresources အကုန် https သို့ အတင်း upgrade လုပ်ခံရ၍ ကွဲနိုင်သည် (production https မှာ မလို)
      'upgrade-insecure-requests': null,
    },
  },
  crossOriginEmbedderPolicy: false,
  // 🗺️ OSM tile policy (operations.osmfoundation.org/policies/tiles §3.1) — web page များမှ
  // tile.openstreetmap.org သို့ တောင်းဆိုရာတွင် valid HTTP Referer ပါရမည်။ helmet ၏ default
  // `Referrer-Policy: no-referrer` ဖြင့် browser က Referer လုံးဝ မပို့သဖြင့် production site
  // (ဥပမာ www.umtkrealestate.com) မှ tile တောင်းဆိုမှု အားလုံးကို OSM က 403 "osm.wiki/Blocked"
  // ဖြင့် ပိတ်လိုက်သည်။ `strict-origin-when-cross-origin` — same-origin တွင် အပြည့်အစုံ ·
  // cross-origin (tile server) တွင် origin သာ (https://www.umtkrealestate.com) ပို့ —
  // privacy ကောင်းစေရန်နှင့် OSM policy နှစ်ခုလုံး ကိုက်ညီသည်။
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}));

// CORS — whitelist origin များသာ (site ကိုယ်တိုင် + dev server) — ကျန် origin များမှ API ခေါ်လို့မရ
// (စာရင်းမဲ့ origin များကို browser က ပိတ်သည်)
// normalize/build logic ကို server/src/lib/corsOrigins.js သို့ ခွဲထုတ်ထားသည် (MA-01 Phase 1) —
// behavior မပြောင်း၊ pure helper ဖြစ်၍ DB မလိုဘဲ unit test လုပ်နိုင်သည်။
const ALLOWED_ORIGINS = buildAllowedOrigins();
app.use(cors({
  origin: ALLOWED_ORIGINS, // whitelist — စာရင်းမဲ့ origin များကို browser က ပိတ်သည်
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
  maxAge: 86400,
}));
// 📧 AgentMail webhook — Svix signature သည် exact raw body လိုသည် —
// express.json အလျင် raw parser ဖြင့် ဖမ်းသည် (parse ပြီးသော object ဖြင့် verify မရ)
app.use('/api/agentmail/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
app.use(express.json({ limit: '20mb' }));
// 🔐 M-3 — email unsubscribe confirmation form (application/x-www-form-urlencoded) —
// public alerts/unsubscribe POST က HTML form မှ လာသဖြင့် JSON parser က ဖမ်းမရ — urlencoded parser ထည့်သည်
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

// ⚡ Performance — HTTP response အကုန်လုံးကို gzip ချုံ့သည် (API JSON + static JS/CSS)
// payload 60-80% ကျသည် (Accept-Encoding: gzip ပို့သော browser/နောက်ကွယ်အားလုံး)
// ပုံ/ဗီဒီယို (အရင်က ချုံ့ပြီးသား format) များကို compression က ကိုယ်တိုင် ကျော်သည်
app.use(compression({ threshold: 1024, level: 6 }));

// CSRF double-submit ကာကွယ်မှု — state ပြောင်းလဲသော request များတွင်
// X-CSRF-Token header လိုအပ်သည် (re_csrf cookie နှင့် ကိုက်ညီရမည်)
app.use(csrfProtect);

// Reverse proxy (nginx/caddy) နောက်တွင်ရှိလျှင် — real client IP ရရှိစေရန်
// TRUST_PROXY=1 (သို့) TRUST_PROXY=2 … စသည်ဖြင့် .env တွင် ထည့်ပါ
// (proxy မရှိဘဲ ဖွင့်ထားပါက X-Forwarded-For အတုထည့်ပြီး limit ကို ကျော်နိုင်သည် — proxy ရှိမှသာ ဖွင့်ပါ)
// 🔐 S-R4 — `true` ကို hop 1 အဖြစ်သာ ယုံသည် (ယခင် `true` က hop အားလုံး ယုံသဖြင့်
//     client ပေးပို့သော XFF အတုက req.ip ဖြစ်လာ ⇒ rate limit · IP ban · trusted-IP OTP ကျော်နိုင်ခဲ့)
//     · hop အရေအတွက် · subnet စာရင်း (lib/trustProxy.js) · test/trust-proxy.test.js
const trustProxy = process.env.TRUST_PROXY;
if (trustProxy) {
  const trustProxySetting = parseTrustProxy(trustProxy);
  app.set('trust proxy', trustProxySetting);
  console.log(`[rate-limit] trust proxy = ${trustProxy} (${JSON.stringify(trustProxySetting)})`);
}

// 🚫 IP Ban — ဆူပါ အက်ဒမင် (Admin Panel → Super Admin → Security) က ပိတ်ထားသော IP/CIDR
// များကို ဤနေရာတွင် (trust proxy ပြီးနောက် — req.ip မှန်) စစ်သည်။ `/api/health` နှင့်
// `/api/security/*` (ban ဖြုတ်ရန် recovery လမ်း — auth+superadmin ကာကွယ်ပြီး) ကို ကျော်သည်။
// စာရင်းကို ၂၀ စက္ကန့် cache ထားသဖြင့် request တိုင်း DB မခေါ်ပါ (lib/ipBans.js)။
app.use(ipBanGuard);

// static files
// 🔒 MA-06 Phase 6E — read-only startup skips filesystem directory creation.
if (READ_ONLY_STARTUP) {
  console.log('[uploads] read-only mode — skipped UPLOAD_DIR creation');
} else {
  ensureUploadDir(UPLOAD_DIR);
}
if (!process.env.UPLOAD_DIR && process.env.NODE_ENV === 'production') {
  console.warn('[uploads] UPLOAD_DIR is not set; default server/uploads is instance-local and is not shared across instances. Set a shared UPLOAD_DIR for multi-instance deployments.');
}
// instance ၂ ခု ဖွင့်လျှင် `UPLOAD_DIR` ကို shared volume/NFS သို့ ညီညွတ်စွာ ထားရမည် —
// boot log တွင် တကယ် သုံးနေသည့် လမ်းကို ပြသည် (မှားထားလျှင် ဖိုင် တစ်ဖက်တွင် မ ပေါ်)
console.log(`[uploads] ${UPLOAD_DIR}${process.env.UPLOAD_DIR ? ' (UPLOAD_DIR env)' : ' (default)'}`);

registerUploadServing(app, { UPLOAD_DIR });





app.use(seoRoutes);

// routes
import authRoutes from './routes/auth.js';
import propertyRoutes from './routes/properties.js';
import adRoutes from './routes/ads.js';
import mediaRoutes from './routes/media.js';
import transactionRoutes from './routes/transactions.js';
import clientRoutes from './routes/clients.js';
import reportRoutes from './routes/reports.js';
import adminRoutes from './routes/admin.js';
import settingsRoutes from './routes/settings.js';
import securityRoutes from './routes/security.js';
import systemRoutes from './routes/system.js';
import { ipBanGuard } from './lib/ipBans.js';
import backupRoutes, { inspectRestoreRecovery, stopCloudAutoBackupTimers } from './routes/backup.js';

import { closeMega, releaseIdleOwnedCloudClaims } from './lib/cloudBackup.js';
// 🗄️ activity_logs retention — ကာလကျော် ကိုယ်ရေးမှတ်တမ်း ဖျက်ခြင်း (lib/retention.js)
// 🔒 B3 — scheduler leader-lock + gate (instance ၂ ခု ဖွင့်လျှင် job တစ်ခုတည်း run စေရ)
import { schedulerLock } from './lib/schedulerLock.js';
import { createSchedulerGate } from './lib/schedulerGate.js';
import locationRoutes from './routes/locations.js';
import agentRoutes from './routes/agents.js';
import agentPortalRoutes from './routes/agent.js';
import socialImportRoutes, { adminRouter as adminSocialImportRoutes } from './routes/socialImport.js';
import announcementRoutes from './routes/announcements.js';
import knowledgeRoutes from './routes/knowledge.js';
import chatbotFaqRoutes from './routes/chatbotFaqs.js';
import testimonialRoutes from './routes/testimonials.js';
import sessionsRoutes from './routes/sessions.js';
import salesStatsRoutes from './routes/salesstats.js';
import publicRoutes from './routes/public.js';
// 💬 Website Live Chat — ဖောက်သည် (public, token) + ဝန်ထမ်း (admin inbox)
import liveChatRoutes, { publicChatRoutes } from './routes/liveChat.js';
import favoriteRoutes from './routes/favorites.js';
import savedSearchRoutes from './routes/savedSearches.js';
import customerRoutes from './routes/customer.js';
import helpRoutes from './routes/help.js';
import mapRoutes from './routes/maps.js';
import boundariesRoutes from './routes/boundaries.js';
import plotsAdminRoutes, { serveRoutes as plotsServeRoutes } from './routes/plots.js';
import { plotDataCacheControl } from './lib/publicCache.js';
import aiRoutes from './routes/ai.js';
import translationRoutes from './routes/translations.js';
// 📧 AgentMail — agent ကိုယ်ပိုင် email inbox · webhook (Svix signature စစ်သည်)
import agentMailRoutes from './routes/agentMail.js';

// 🚫 API responses — **Cache-Control: no-store** (stale UI ကာကွယ်ရန်)
// ပြဿနာ: /api GET များတွင် Cache-Control မပါသောကြောင့် browser (Chrome) က
// ပြန်လည်သုံးနိုင်သော မိတ္တူကို memory/disk cache ထဲမှ ပြန်ကျွေးသည် →
// mutation (⭐ ထိပ်တန်း/အခြေအနေ/ဖျက်) အပြီး refetch လုပ်သော်လည်း UI မပြောင်း၊
// စာမျက်နှာ ကိုယ်တိုင် Refresh နှိပ်မှသာ ပြောင်းလဲမှု ပေါ်သည်။
// no-store ⇒ browser က လုံးဝ မသိမ်း · Vary/Pragma ပါ တွဲပေးသည် (proxy/cache အတွက်)
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// ⏱️ export/download route များ — server-side phase များကို `Server-Timing` header
// ဖြင့် ပြန်ပေးသည် (browser DevTools/curl/soak က ဖတ်နိုင်) ⇒ WAN RTT ကို ခွဲထုတ်ရန်
app.use('/api', exportTimingMiddleware);

app.use('/api/auth', authRoutes);
app.use('/api/favorites', favoriteRoutes);
app.use('/api/saved-searches', savedSearchRoutes);
app.use('/api/customer', customerRoutes);
app.use('/api/properties', propertyRoutes);
app.use('/api/ads', adRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/settings', settingsRoutes);
// 🔐 Security (IP Ban · alert email/threshold) — ဆူပါ အက်ဒမင် သီးသန့်
app.use('/api/security', securityRoutes);
// 🖥️ ဆာဗာ အခြေအနေ (disk · RAM · uptime · project path) — ဆူပါ အက်ဒမင် သီးသန့်
app.use('/api/system', systemRoutes);
app.use('/api/locations', locationRoutes);
app.use('/api/agents', agentRoutes);
app.use('/api/agent', agentPortalRoutes);
app.use('/api/agent/social-import', socialImportRoutes);
app.use('/api/admin/social-import', adminSocialImportRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/knowledge', knowledgeRoutes);
app.use('/api/chatbot-faqs', chatbotFaqRoutes);
app.use('/api/testimonials', testimonialRoutes);
app.use('/api/sessions', sessionsRoutes);
app.use('/api/sales-stats', salesStatsRoutes);
app.use('/api/backup', backupRoutes);
// 💬 Live Chat — token ဖြင့် ဖောက်သည် ဘက် (login မလို) · ဝန်ထမ်း ဘက် (requireAuth + chat.manage)
app.use('/api/public/chat', publicChatRoutes);
app.use('/api/live-chat', liveChatRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/help', helpRoutes);
app.use('/api/maps', mapRoutes);
app.use('/api/boundaries', boundariesRoutes);
app.use('/api/ai', aiRoutes);
// 📧 AgentMail — reply များကို signature-verified webhook ဖြင့် လက်ခံ
app.use('/api/agentmail', agentMailRoutes);
app.use('/api/plots', plotsAdminRoutes);
// 🗺 QGIS မြေပုံ layer — Admin မှ တင်ထားသည့် data (DB) ကို ဦးစားပေး၊
// မရှိလျှင် build-time bundle (client/public/plots/) ကို ကျွေးသည် (express.static(CLIENT_DIST)
// မတိုင်မီ ဤနေရာတွင် — dev server (port 3001) တွင်လည်း တူညီစွာ အလုပ်လုပ်ရန်)
app.use('/plots', plotsServeRoutes);
app.use('/plots', express.static(path.join(__dirname, '../../client/public/plots'), {
  // 🗂 build-time bundle လမ်း (DB ဗလာ) — client က index.json ၏ content hash ကို `?v=` ဖြင့် တပ်သည်။
  // hash ပါလျှင် content-addressed — immutable (zoom/pan/visit တိုင်း ဖိုင် ပြန်မဆွဲရ);
  // hash မပါလျှင် no-cache (bundled index ကို လက်ဖြင့် လှဲလှယ်ခဲ့လျှင် အဟောင်း ရက်ပေါင်းများစွာ မကျန်စေရ)။
  // @see lib/publicCache.js · plotDataCacheControl
  setHeaders: (res) => {
    const v = res.req && res.req.query ? res.req.query.v : null;
    res.setHeader('Cache-Control', plotDataCacheControl(v));
  },
}));
app.use('/api/translations', translationRoutes);

app.use('/api', healthRoutes);

// ---------------- Unknown API path → JSON 404 ----------------
// ⚠️ ဤနေရာသည် **API route အားလုံး မှတ်ပုံတင်ပြီးနောက်** ဖြစ်ရမည် —
// အပေါ်တွင် ထားမိလျှင် အောက်က route များ (public · ai · plots …) ကို ဖုံးပြီး
// အားလုံး 404 ဖြစ်သွားမည်။ SPA fallback က HTML 200 ပြန်ခြင်းမှ ကာကွယ်သည်။
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ---------------- Brand / Favicon (MA-01 Phase 2 extraction) ----------------
registerFavicon(app, { getBrand });
registerStaticServing(app, { getBrand, reqOrigin, renderIndexHtml });

app.use(errorHandler);

// 🔒 B3 rollback လမ်း — `SINGLE_INSTANCE=1` ဆိုလျှင် leader-lock ကို လုံးဝ မ စစ်ဘဲ
// (ယခင် အပြုအမူ အတိုင်း) job တိုင်း run သည်။ Redis ကျ/မရှိ ဖြစ်နေစဉ်လည်း သုံးနိုင်သည်။
const SCHED_LOCK_OFF = String(process.env.SINGLE_INSTANCE || '') === '1';
let PORT = parseInt(process.env.PORT || '3001', 10);
// 🔧 Guard — PORT=0 / မမှန်ကန်တဲ့ တန်ဖိုး (ဥပမာ desktop app environment က inject လုပ်တာ)
// ဆိုလိုင် server က random port မှာ ပြေးပြီး Vite proxy (localhost:3001) ချိတ်မိမှာ မဟုတ် →
// browser မှ API request အားလုံး 500 ဖြစ်သည် (login "Request failed (500)") — default 3001 ကို ပြန်သုံးသည်
if (!PORT || PORT <= 0 || PORT > 65535) {
  console.warn(`[port] invalid PORT="${process.env.PORT}" — falling back to 3001`);
  PORT = 3001;
}
// SKIP_RATE_LIMITS / H-2 fail-fast moved to early env-failfast block.
// 🔐 M-11 — register CAPTCHA — TURNSTILE keys မချိတ်ရသေးလျှင် (production) သတိပေးသည် —
// public register endpoint သည် bot account mass-creation ခံရနိုင်သည် (rate limit 30/hr/IP ရှိသော်လည်း)
if (!captchaEnabled() && process.env.NODE_ENV === 'production') {
  console.warn('🚨🟡 [SECURITY] TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY မချိတ်ရသေး — public register တွင် CAPTCHA ပိတ်နေသည် (M-11) — bot account mass-creation ခံရနိုင်သည်။');
}



async function start() {
  // AUTO_SETUP=true (Render / GitHub Actions Lighthouse စသည့် fresh DB) — boot ချိန်တွင်
  // schema + admin + defaults ကို idempotent လုပ်ပေးသည် (CI: lighthouse.yml က empty postgres ပေးသည်)
  if (READ_ONLY_STARTUP && process.env.AUTO_SETUP === 'true') {
    console.warn('[auto-setup] suppressed — MA06_READ_ONLY_STARTUP=1 wins over AUTO_SETUP=true');
  }
  if (!READ_ONLY_STARTUP && process.env.AUTO_SETUP === 'true') {
    // 🔐 M-2/F-04 — AUTO_SETUP=true သည် CI/fresh-DB အတွက်သာ — production တွင် boot ချိန်တိုင်း
    // schema reset/ensure လုပ်နိုင်သည် → **fail-fast: server မစတင်ပါ** (CI မှလွဲ၍ မည်သူမှ မဖွင့်ရ)
    if (process.env.NODE_ENV === 'production') {
      console.error('🚨🔴 [SECURITY] AUTO_SETUP=true ကို PRODUCTION တွင် ဖွင့်ထားသည် — boot ချိန်တိုင်း schema ensure/reset လုပ်မည်။ server/.env မှ ဖယ်ပြီး ပြန်စပါ။ (F-04 fail-fast)');
      process.exit(1);
    }
    try {
      console.log('[auto-setup] AUTO_SETUP=true — ensuring schema + defaults…');
      await ensureSetup();
      console.log('[auto-setup] done');
    } catch (e) {
      console.error('[auto-setup] FAILED:', e.message);
      process.exit(1); // fail fast — deploy/CI log တွင် အကြောင်းရင်း မြင်ရမည်
    }
  }
  // 🔐 H-2 — boot ချိန်တွင် settings ထဲ **plaintext အဖြစ် ကျန်နေသေး** သော secret များကို စစ်ပြီး သတိပေးသည်
  // (key ချိတ်ပြီးသော်လည်း ဟောင်း row များက prefix မပါဘဲ ကျန်နိုင်သည် — ၎င်းတို့ကို လက်ဖြင့်/script ဖြင့် ပြန်စာဝှက်ရမည်)
  try {
    if (encryptionKeyConfigured()) {
      const rows = (await query('SELECT key, value FROM settings WHERE key = ANY($1::text[])', [SECRET_KEYS])).rows;
      const kv = {};
      for (const r of rows) kv[r.key] = r.value;
      const plain = plaintextSecretKeys(kv);
      if (plain.length) {
        console.warn(`🚨🟡 [SECURITY] settings ထဲ plaintext အဖြစ် ကျန်နေသော secret ${plain.length} ခု: ${plain.join(', ')} — \`npm run secrets:encrypt -- --apply\` (သို့) Settings → 🔑 API Keys မှ ပြန်သိမ်းပါ (docs/H2-Secrets-Encryption-Key-Runbook.md)`);
      }
    }
  } catch (e) {
    console.error('[secretCrypto] boot-time plaintext secret scan failed:', e.message);
  }
  // Brand (ကုမ္ပဏီ) cache ကို boot ချိန်တွင် ကြိုဖြည့်သည် — ပထမဆုံး request မှာပင် စောင့်စရာမလိုဘဲ ချက်ချင်း ဖြေနိုင်
  getBrand().catch(() => {});
  // Telegram Bot webhook — boot ချိန်တွင်လည်း မှတ်ပုံတင်သည် (token သိမ်းပြီးသားဆိုလျှင်)
  // user က /start link နှိပ်လျှင် /api/auth/telegram/webhook သို့ message ပြန်ရောက်ရန်
  // (Telegram OTP ချိတ်ဆက်မှုအတွက် — settings သိမ်းချိန်တွင်လည်း ပြန်မှတ်သည်)
  if (READ_ONLY_STARTUP) {
    console.log('[telegram] webhook registration skipped (read-only mode)');
  } else {
    const tBase = String(process.env.SITE_URL || '').trim().replace(/\/$/, '');
    if (tBase) {
      import('./lib/telegram.js')
        .then((m) => m.setTelegramWebhook(tBase))
        .catch((e) => console.error('[telegram] webhook boot failed:', e.message));
    }
  }
  // PDF (Puppeteer) browser ကို boot ချိန်တွင် background မှ ကြိုဖွင့်ထားသည် (warm-up)
  // — ပထမဆုံး PDF export မှာ Chrome launch ၌ ၁ မိနစ်ခန့် ကြာတတ်၍ မြန်စေရန်။
  // PDF_WARM=0 ထားလျှင် ပိတ်နိုင်သည် (Chrome memory မလိုသော server များအတွက်)
  if (READ_ONLY_STARTUP) {
    console.log('[pdf-html] warm-up skipped (read-only mode)');
  } else if (process.env.PDF_WARM !== '0') {
    import('./lib/pdf-html.js')
      .then((m) => m.warmUpPdf())
      .catch((e) => console.error('[pdf-html] warm-up failed:', e.message));
  }
  // 🔴 T2 — rate-limit Redis ကို boot ချိန်တွင် ကြိုချိတ်သည် — lazy connect ကြောင့်
  // traffic မတိုင်မီ /api/health က 'memory' ပြနေသည့် အခြေအနေ ဖယ်ရန် (ops signal မှန်ရမည်)။
  // Redis မရလျှင် fail-open — boot ကို မ ရပ်ပါ (function ကိုယ်တိုင် catch လုပ်သည်)
  if (READ_ONLY_STARTUP) {
    console.log('[rate-limit] read-only mode: skipped Redis warm-up (memory backend)');
  } else {
    await warmRateLimitStore();
  }
  // Package 5 — read-only restore recovery inspection at startup. Never blocks boot.
  try {
    const restoreRecoveryFindings = inspectRestoreRecovery({ source: 'startup' });
    if (Array.isArray(restoreRecoveryFindings) && restoreRecoveryFindings.length > 0) {
      console.warn(`[backup-restore] startup recovery findings: ${restoreRecoveryFindings.length}`);
    }
  } catch (e) {
    console.error('[backup-restore] startup recovery inspection failed:', e?.message || e);
  }
  // 🔒 B3 — leader-lock အခြေအနေကို boot log တွင် ပြသည် (ops က log မှ သိရန်)
  // · SINGLE_INSTANCE=1 → lock ပိတ် (instance ၁ ခုသာ ဖွင့်ရမည်)
  // · REDIS_URL မရှိ → memory mode (instance ၁ ခုသာ) — ယခင် အပြုအမူ အတိုင်း
  // · REDIS_URL ရှိ → Redis `SET sched:lock:<job> NX PX ttl` ဖြင့် instance တစ်ခုတည်း run
  if (SCHED_LOCK_OFF) {
    console.warn('[sched-lock] SINGLE_INSTANCE=1 — leader-lock ပိတ်ထား (instance ၁ ခုသာ ဖွင့်ပါ)');
  } else if (!String(process.env.REDIS_URL || '').trim()) {
    console.warn('[sched-lock] REDIS_URL မရှိ — memory mode (instance ၁ ခုသာ ဖွင့်နိုင် · ၎င်းတွင် job အားလုံး ယခုအတိုင်း run မည်)');
  } else {
    console.log('[sched-lock] Redis leader-lock ဖွင့်ထား — instance များစွာ ဖွင့်နိုင် (job တစ်ခုကို တစ်ခုတည်း)');
  }
  app.listen(PORT, () => {
    console.log(`✅ Real Estate API running on http://localhost:${PORT}`);
    // 🔒 MA-06 Phase 6E — read-only startup registers no background jobs.
    if (READ_ONLY_STARTUP) {
      console.log('[background-jobs] skipped (MA06_READ_ONLY_STARTUP=1)');
      return;
    }
    // 🔒 B3 — job တိုင်းကို leader-lock ဖြင့် ပတ်သည် (`SINGLE_INSTANCE=1` ဆိုလျှင် gate က no-op)
    // TTL ကို interval ထက် ~၂၀% နည်းထားသည် — job တစ်ခု ပြီးဆုံးချိန်နှင့် နောက် tick တွဲ မကျစေရ
    const gate = createSchedulerGate({ lock: schedulerLock, disabled: SCHED_LOCK_OFF });
    if (schedulerLock.backend === 'memory' && !SCHED_LOCK_OFF && String(process.env.REDIS_URL || '').trim()) {
      console.warn('[sched-lock] Redis ချိတ်မ ရသေးပါ — ပထမဆုံး tick တွင် ချိတ်ကြိုးစားမည် (SCHED_LOCK_FAIL=' + schedulerLock.failMode + ')');
    }
    registerBackgroundJobs({ gate });
  });
  registerShutdownHandlers({
    closeMega,
    closeSharedBrowser: () => import('./lib/pdf-html.js').then((m) => m.closeSharedBrowser()),
    stopCloudTimers: stopCloudAutoBackupTimers,
    releaseCloudClaims: releaseIdleOwnedCloudClaims,
  });
}
start();
