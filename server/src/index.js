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
import { query, q1 } from './db.js';
import { prerenderHomeShell } from './home-shell-parts.js';
import { themeCssDecls, DEFAULT_BRAND, DEFAULT_ACCENT, DEFAULT_SECONDARY } from '../../shared/themeShades.js';
// ⚡ Homepage API preload (home route သီးသန့်) — စည်းမျဉ်းများ/URL များ: ./home-preloads.js
import { homeApiPreloadTags } from './home-preloads.js';
import { ensureSetup } from './lib/ensureSetup.js';
import { precompressClientAssets, brotliStatic, sendHtmlBrotli } from './brotli-static.js';
import { ASSET_CACHE_CONTROL } from './lib/cachePolicy.js';
// 📁 uploads/ တည်နေရာ — `UPLOAD_DIR` env ဖြင့် ပြောင်းနိုင် (instance ၂ ခု shared volume · lib/paths.js)
import { UPLOAD_DIR, ensureUploadDir } from './lib/paths.js';
import { cpuPoolStats } from './lib/cpuPool.js';
import { exportTimingMiddleware } from './lib/exportTiming.js';
import { requireStrongSecret, requireAuth } from './middleware/auth.js';
import { requirePerm } from './lib/permissions.js';
import { csrfProtect } from './middleware/csrf.js';
import { rateLimitBackend, warmRateLimitStore } from './lib/rateLimitStore.js';
// 🔐 M-5/H-2 — settings secrets encryption-at-rest (boot fail-fast + plaintext စစ်ဆေးချက်)
import { encryptionKeyConfigured, encryptionKeyProblem, plaintextSecretKeys, SECRET_KEYS } from './lib/secretCrypto.js';
// 🌐 S-R4 — TRUST_PROXY ကို hop အရေအတွက်/subnet အနေနှင့်သာ ယုံရန် (lib/trustProxy.js ဖတ်ပါ)
import { parseTrustProxy } from './lib/trustProxy.js';
// 🔐 M-11 — register CAPTCHA (boot warning အတွက်)
import { captchaEnabled } from './lib/captcha.js';

import sharp from 'sharp';

// .env ကို process env ထက် ဦးစားပေး load — စက်ပတ်ဝန်းကျင်တွင် PORT=0 ကဲ့သို့ တန်ဖိုး ကျန်နေလျှင်
// API က random port ပေါ် တက်၍ client proxy (3001) နှင့် မကိုက်ပဲ API request အားလုံး 500 ဖြစ်သည်။
// (db.js ကလည်း ခေါ်ပြီးသား — idempotent ဖြစ်၍ warning တစ်ကြိမ်သာ ထွက်သည်)
loadServerEnv();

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
// · SITE_URL — အဓိက site origin · SITE_URLS — အပိုဆောင်း origin များ (comma-separated)
//   ဥပမာ — www/non-www · custom domain · VPS URL အများအပြား
//   normalize: trailing slash ဖယ် · host ကို lowercase — browser ပို့သော Origin header နှင့်
//   အတိအကျ ကိုက်ညီစေရန် (https://EXAMPLE.com/ ≠ https://example.com မဖြစ်စေရ)
function normalizeOrigin(o) {
  return String(o || '').trim().replace(/\/$/, '').replace(/^([a-z][a-z0-9+.-]*):\/\//, (_, p) => `${p.toLowerCase()}://`).toLowerCase();
}
function buildAllowedOrigins() {
  const raw = [process.env.SITE_URL, ...String(process.env.SITE_URLS || '').split(',')];
  // 🔐 M-7 — Vite dev origin (localhost:5173) ကို development/test မှသာ whitelist ထဲ ထည့်သည် —
  // production (NODE_ENV=production) တွင် localhost origin ပါမနေရ (attacker က ကိုယ့်စက်ပေါ်မှာ
  // run နေသော စာမျက်နှာမှ API ခေါ်၍ မရစေရန်)။ production တွင်လည်း dev origin လိုပါက
  // SITE_URLS ထဲ ထည့်ရေးပါ (ဥပမာ staging server)။
  if (process.env.NODE_ENV !== 'production') {
    raw.push('http://localhost:5173', 'http://127.0.0.1:5173');
  }
  return [...new Set(raw.map(normalizeOrigin).filter(Boolean))];
}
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
ensureUploadDir(UPLOAD_DIR);
// instance ၂ ခု ဖွင့်လျှင် `UPLOAD_DIR` ကို shared volume/NFS သို့ ညီညွတ်စွာ ထားရမည် —
// boot log တွင် တကယ် သုံးနေသည့် လမ်းကို ပြသည် (မှားထားလျှင် ဖိုင် တစ်ဖက်တွင် မ ပေါ်)
console.log(`[uploads] ${UPLOAD_DIR}${process.env.UPLOAD_DIR ? ' (UPLOAD_DIR env)' : ' (default)'}`);

// 🔐 Uploads လုံခြုံရေး — (1) nosniff (MIME sniffing ဖြင့် HTML အတု run မခံရအောင်)
// (2) ပုံ/ဗီဒီယို မဟုတ်သော ဖိုင်များ (.html/.svg/.js… ) ကို browser ထဲ inline ဖွင့်၍ XSS မဖြစ်စေရန်
//     Content-Disposition: attachment (download သာ ခိုင်း) — stored XSS ကာကွယ်ရန် အရေးကြီးဆုံး အလွှာ
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.avif']); // svg မပါ — svg သည် script ထည့်နိုင်သော format (legacy svg များပါ download သာ)
const VIDEO_EXT = new Set(['.mp4', '.webm', '.mov', '.avi', '.mkv', '.ogg', '.ogv']);
// browser ထဲ (iframe/lightbox) တွင် ဘေးကင်းစွာ inline ဖွင့်၍ရသော ဖိုင်များ — PDF သည် browser ၏
// sandboxed PDF viewer ဖြင့် ပြသည် (script run မလုပ်နိုင်) · txt သည် text/plain ဖြစ်၍ လုံခြုံ
const INLINE_EXT = new Set(['.pdf', '.txt']);
app.use('/uploads', (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const ext = path.extname(req.path).toLowerCase();
  // ပုံ/ဗီဒီယို + inline-ဖွင့်နိုင်သော ဖိုင်များ မှလွဲ၍ ကျန်အကုန် (.html/.svg/.js/.docx/.xlsx…) ကို
  // Content-Disposition: attachment (download သာ ခိုင်း) — stored XSS ကာကွယ်ရန် အရေးကြီးဆုံး အလွှာ
  if (!IMAGE_EXT.has(ext) && !VIDEO_EXT.has(ext) && !INLINE_EXT.has(ext)) {
    res.setHeader('Content-Disposition', 'attachment');
  }
  next();
});
// ⚡ Performance — upload ဖိုင်နာမည်များသည် timestamp+random ဖြင့် ဖန်တီး၍
// များသောအားဖြင့် မပြောင်းသော်လည်း — watermark backfill ကဲ့သို့ ဖိုင်ကို
// နာမည်တူနှင့် in-place ပြန်ရေးနိုင်သည် (ပုံ/ဗီဒီယို ပြန်လည်ကြည့်ရှုမှု မြန်စေရန်)
// → immutable မသုံးဘဲ ၇ ရက် cache ထားသည် — reload လုပ်တိုင်း browser က
// ပြန်စစ်ပြီး (revalidate) ပြောင်းထားသော ဖိုင်ကို ချက်ချင်းမြင်ရသည်
// 🔐 Sensitive document guard (H-2 fix + F-07) — /uploads/document/* ကို auth မလိုဘဲ ဒေါင်းလုဒ်လို့မရအောင်:
//  · knowledge_files (public knowledge articles) → public အတိုင်း (website ဆောင်းပါး ပူးတွဲဖိုင်)
//  · property_media (ပိုင်ရှင်/ID/စာချုပ်) → F-07 အရ public မဟုတ်တော့ပါ —
//    staff (properties.view) သို့မဟုတ် ပိုင်ရှင် agent (properties.owner_user_id)
//  · client_media (ID card / စာချုပ်) → staff (clients.view) သို့မဟုတ် ပိုင်ရှင် agent (clients.assigned_to)
//  · transaction_media (contracts) → staff (transactions.view) သို့မဟုတ် ပိုင်ရှင် agent (t.created_by / client.assigned_to)
//  · unknown file → 404 (filename မသိ၍ guess လုပ်လို့မရ — timestamp+random)
//  · protected ဖိုင်အားလုံး — Cache-Control: private, no-store (shared cache/proxy မှ မသိမ်းစေရန်)
// photo/video များကို public အတိုင်း ထား (website ပေါ်တွင် လိုအပ်)
// ⚠️ express.static မတိုင်မီ မှတ်ပုံတင်ရမည် (static က ဖိုင်ရှိလျှင် guard ကို မရောက်ဘဲ ကျွေးသည်)
app.use('/uploads/document', async (req, res, next) => {
  const raw = String(req.path || '').replace(/^\/+/, '');
  const file = raw.replace(/[^A-Za-z0-9._-]/g, ''); // path traversal guard (photo thumb နှင့် တူညီသော policy)
  if (!file || file !== raw) return res.status(404).json({ error: 'Not found' });
  try {
    // public by design — knowledge attachments (ဆောင်းပါး ပူးတွဲဖိုင်)
    if (await q1('SELECT 1 FROM knowledge_files WHERE filename = $1 LIMIT 1', [file])) return next();
    // 🔐 F-07 — property documents: staff (properties.view) သို့မဟုတ် ပိုင်ရှင် agent (owner_user_id)
    const pm = await q1(
      `SELECT p.owner_user_id FROM property_media m
       JOIN properties p ON p.id = m.property_id
       WHERE m.filename = $1 AND m.kind = $2 LIMIT 1`, [file, 'document']
    );
    if (pm) {
      // requireAuth က req.user ကို ဖြည့်ပေးသည် (uploads path မှာ global auth မရှိ)
      return requireAuth(req, res, async (err) => {
        if (err) return next(err);
        res.setHeader('Cache-Control', 'private, no-store');
        if (req.user.role === 'agent' && pm.owner_user_id === req.user.id) return next();
        return requirePerm('properties.view')(req, res, () => next());
      });
    }
    // protected — client documents: staff (clients.view) သို့မဟုတ် ပိုင်ရှင် agent (assigned_to)
    const cm = await q1(
      `SELECT c.assigned_to FROM client_media cm
       JOIN clients c ON c.id = cm.client_id
       WHERE cm.filename = $1 AND cm.kind = $2 LIMIT 1`, [file, 'document']
    );
    if (cm) {
      // requireAuth က req.user ကို ဖြည့်ပေးသည် (uploads path မှာ global auth မရှိ)
      return requireAuth(req, res, async (err) => {
        if (err) return next(err);
        res.setHeader('Cache-Control', 'private, no-store');
        if (req.user.role === 'agent' && cm.assigned_to === req.user.id) return next();
        return requirePerm('clients.view')(req, res, () => next());
      });
    }
    // protected — transaction contracts: staff (transactions.view) သို့မဟုတ် ပိုင်ရှင် agent (created_by / client.assigned_to)
    const tm = await q1(
      `SELECT t.created_by, c.assigned_to FROM transaction_media tm
       JOIN transactions t ON t.id = tm.transaction_id
       LEFT JOIN clients c ON c.id = t.client_id
       WHERE tm.filename = $1 AND tm.kind = $2 LIMIT 1`, [file, 'document']
    );
    if (tm) {
      return requireAuth(req, res, async (err) => {
        if (err) return next(err);
        res.setHeader('Cache-Control', 'private, no-store');
        if (req.user.role === 'agent' && (tm.created_by === req.user.id || tm.assigned_to === req.user.id)) return next();
        return requirePerm('transactions.view')(req, res, () => next());
      });
    }
    return res.status(404).json({ error: 'Not found' });
  } catch (e) {
    console.error('[uploads-doc-guard]', e.message);
    return res.status(500).json({ error: 'Internal error' });
  }
});
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));



// ⚡ Performance — WebP thumbnail (card/grid/lightbox-thumb များအတွက်)
// upload ချိန်တွင် uploads/photo/thumb-<file>.webp ဖြစ်အောင် ထုတ်ထားသည် —
// thumb မရှိလျှင် (အဟောင်း/seed ပုံများ) မူရင်းပုံကို ပြန်ကျွေးသည်
app.get('/uploads/photo/t/:file', (req, res, next) => {
  const file = String(req.params.file).replace(/[^A-Za-z0-9._-]/g, ''); // path traversal ကာကွယ်
  if (!file) return next();
  const thumbPath = path.join(UPLOAD_DIR, 'photo', `thumb-${file}.webp`);
  if (fs.existsSync(thumbPath)) {
    res.set('Cache-Control', 'public, max-age=604800');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.sendFile(thumbPath);
  }
  const origPath = path.join(UPLOAD_DIR, 'photo', file);
  if (fs.existsSync(origPath)) {
    res.set('Cache-Control', 'public, max-age=604800');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.sendFile(origPath);
  }
  return res.redirect(302, '/uploads/photo/' + encodeURIComponent(file));
});

// 🛟 DB base64 fallback — /uploads/photo/:file ကို disk မှာ မတွေ့ရင် (backup restore ပြီးနောက်
// ဒါမှမဟုတ် ဖိုင် sync လွဲခြင်း · uploads/ သည် .gitignore ဖြစ်သဖြင့် clone/zip ဖြင့် မပါလာခြင်း)
// DB ထဲမှ သိမ်းထားသော base64 (property_media.data · announcements.image_data · avatar_data ·
// agency_logo_data · logo_data) မှ ပြန်ကျွေးသည် — schema.sql က ကတိပြုထားသော အပြုအမူ။
// (static က disk မှာ ရှိသော ဖိုင်ကို အရင်ကျွေးပြီးမှ next() → ဤ route ရောက်သည်)
const IMG_MIME_RE = /^image\/(jpeg|png|gif|webp|bmp|avif)$/;
async function serveDbPhoto(req, res, next) {
  try {
    const file = String(req.params.file || '').replace(/[^A-Za-z0-9._-]/g, ''); // path traversal ကာကွယ်
    if (!file || file.startsWith('thumb-')) return next();
    const url = '/uploads/photo/' + file;
    // 1) property photos — data column (base64)
    let row = (await query(
      `SELECT data, mime FROM property_media WHERE filename = $1 AND kind = 'photo' AND COALESCE(data, '') <> '' LIMIT 1`, [file]
    )).rows[0];
    // 2) ကြော်ငြာ/သတင်း Banner ပုံ — image_data (base64 · migration 024)
    //    (announcements.image သည် URL အဖြစ် သိမ်း — ဖိုင် ပျောက်လျှင် ဤမိတ္တူမှ ကျွေး)
    if (!row) row = (await query(
      `SELECT image_data AS data, image_mime AS mime FROM announcements WHERE image = $1 AND COALESCE(image_data, '') <> '' LIMIT 1`, [url]
    )).rows[0];
    // 3) user avatar / agency logo · agent avatar · client avatar
    if (!row) row = (await query(
      `SELECT COALESCE(avatar_data, agency_logo_data) AS data, COALESCE(avatar_mime, agency_logo_mime) AS mime
         FROM users WHERE avatar = $1 OR agency_logo = $1 LIMIT 1`, [url]
    )).rows[0];
    if (!row) row = (await query(
      `SELECT avatar_data AS data, avatar_mime AS mime FROM agents WHERE avatar = $1 LIMIT 1`, [url]
    )).rows[0];
    if (!row) row = (await query(
      `SELECT avatar_data AS data, avatar_mime AS mime FROM clients WHERE avatar = $1 LIMIT 1`, [url]
    )).rows[0];
    // 4) brand logo (settings key-value)
    if (!row) {
      const kv = (await query(
        `SELECT key, value FROM settings WHERE key = ANY($1::text[])`, [['logo', 'logo_data']]
      )).rows;
      const m = {};
      for (const r of kv) m[r.key] = r.value;
      if (m.logo_data && m.logo === url) row = { data: m.logo_data, mime: 'image/webp' };
    }
    if (!row || !row.data) return next(); // တကယ့် 404 — SPA catch-all က uploads/ ကို ကျော်နေမို့ default 404
    const mime = IMG_MIME_RE.test(String(row.mime || '')) ? row.mime : 'application/octet-stream';
    res.set('Content-Type', mime);
    res.set('Cache-Control', 'public, max-age=604800');
    res.set('X-Content-Type-Options', 'nosniff');
    if (mime === 'application/octet-stream') res.setHeader('Content-Disposition', 'attachment');
    return res.send(Buffer.from(row.data, 'base64'));
  } catch (e) {
    console.error('[uploads-db-fallback]', e.message);
    return next();
  }
}
app.get('/uploads/photo/:file', serveDbPhoto);





// ---------------- SEO: robots.txt + sitemap.xml ----------------
app.get('/robots.txt', async (req, res) => {
  try {
    const site = (await query('SELECT value FROM settings WHERE key = $1', ['site_url'])).rows[0]?.value || 'http://localhost:5173';
    res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /app\n\nSitemap: ${site.replace(/\/$/, '')}/sitemap.xml\n`);
  } catch { res.type('text/plain').send('User-agent: *\nAllow: /\n'); }
});

app.get('/sitemap.xml', async (req, res) => {
  try {
    // 🔐 site_url + privacy_page_on ကို query တစ်ခုတည်းဖြင့် ဖတ်သည် — `/privacy` ကို Admin က
    // ဖွင့်ထားမှ (`!== '0'`) sitemap ထဲ ထည့်သည် (ပိတ်ထားစဉ် အဲ့ URL သည် `/` သို့ ပြန်ညွှန်သဖြင့်
    // sitemap ထဲ ပါလျှင် Google က လင့် အလွဲ အကြံပြုမိနိုင်သည်)
    const settingRows = (await query('SELECT key, value FROM settings WHERE key = ANY($1::text[])', [['site_url', 'privacy_page_on']])).rows;
    const kv = Object.fromEntries(settingRows.map((r) => [r.key, r.value]));
    const site = kv.site_url || 'http://localhost:5173';
    const base = site.replace(/\/$/, '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const rows = (await query("SELECT id, updated_at FROM properties WHERE is_active = true ORDER BY id")).rows;
    const lastmod = (d) => (d ? new Date(d).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10));
    const urls = [
      `<url><loc>${base}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`,
      `<url><loc>${base}/properties</loc><changefreq>daily</changefreq><priority>0.9</priority></url>`,
      `<url><loc>${base}/wanted</loc><changefreq>weekly</changefreq><priority>0.7</priority></url>`,
      `<url><loc>${base}/knowledge</loc><changefreq>weekly</changefreq><priority>0.6</priority></url>`,
      `<url><loc>${base}/about</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>`,
      `<url><loc>${base}/contact</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>`,
      ...(kv.privacy_page_on !== '0' ? [`<url><loc>${base}/privacy</loc><changefreq>monthly</changefreq><priority>0.4</priority></url>`] : []),
      ...rows.map((p) => `<url><loc>${base}/properties/${p.id}</loc><lastmod>${lastmod(p.updated_at)}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`),
    ];
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`);
  } catch (e) {
    // 🔐 H-4 — အတွင်းပိုင်း error message ကို public page မှ မပေါက် — server log သို့သာ ရေးသည်
    console.error('[sitemap]', e.stack || e.message);
    res.status(500).type('text/plain').send('Sitemap error');
  }
});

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
import backupRoutes, { startCloudAutoBackup } from './routes/backup.js';
import { startTempSweeper } from './lib/tempArtifacts.js';
import { sweepOrphanedSessions } from './lib/importSessions.js';
import { closeMega } from './lib/cloudBackup.js';
import { runAlertJob } from './lib/propertyAlerts.js';
import { startViewLogCleanup } from './lib/views.js';
// 🗄️ activity_logs retention — ကာလကျော် ကိုယ်ရေးမှတ်တမ်း ဖျက်ခြင်း (lib/retention.js)
import { startAuditLogCleanup } from './lib/retention.js';
import { runFollowUpReminders } from './lib/followUpReminders.js';
import { runPlanExpiryReminders } from './lib/planExpiryReminders.js';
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

app.get('/api/health', async (req, res) => {
  // 🩺 DB readiness — process တက်၍ DB ချိတ်မရ/ကျနေလျှင် site အလုပ် မ လုပ်နိုင်ပါ။
  // ⚠️ `ok` ကို 200 အတိုင်း ထားသည် — deploy/watchdog က health 200 ကို restart အချက်အလက်
  //    အဖြစ် သုံးသဖြင့် DB ကျရုံဖြင့် restart loop မ ဖြစ်စေရ။ ပြင်ပ monitor က `db` ကို စစ်ပါ။
  let db = 'ok';
  let timer = null;
  try {
    await Promise.race([
      query('SELECT 1'),
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('db ping timeout')), 1500); }),
    ]);
  } catch {
    db = 'down';
  } finally {
    if (timer) clearTimeout(timer);
  }
  res.json({
  ok: true,
  time: new Date().toISOString(),
  // 🩺 DB ping ရလဒ် — 'ok' / 'down' (1.5s ကျော်လျှင် 'down')
  db,
  // rate-limit backend — 'redis' (multi-instance) / 'memory' (single-instance fallback) —
  // ops က deploy ပြီးနောက် Redis ချိတ်မချိတ် ချက်ချင်း စစ်နိုင်ရန်
  rateLimit: rateLimitBackend(),
  // ⚙️ CPU pool (PDF/Excel/ပုံ worker threads) — ops က export များ worker ပေါ်
  // တကယ် ရောက်နေကြောင်း / queue ပိတ်ဆို့နေကြောင်း ချက်ချင်း စစ်နိုင်ရန်
  cpu: cpuPoolStats(),
  // 🔐 M-12 — CORS whitelist အပြည့်အစုကို မပြန်တော့ (config info disclosure) —
  // အရေအတွက် သာ ပြသည် (ops — Redis ချိတ်မချိတ် + whitelist ချိတ်မချိတ် အမြန်စစ်ရန်)။
  // origin တစ်ခုချင်း စစ်ချင်လျှင် — CORS preflight (OPTIONS + Origin header) ပို့ပြီး
  // Access-Control-Allow-Origin ပြန်လာ/မလာ ကြည့်ပါ (browser behavior အတိုင်း)။
  corsOrigins: ALLOWED_ORIGINS.length,
  });
});

// ---------------- Unknown API path → JSON 404 ----------------
// ⚠️ ဤနေရာသည် **API route အားလုံး မှတ်ပုံတင်ပြီးနောက်** ဖြစ်ရမည် —
// အပေါ်တွင် ထားမိလျှင် အောက်က route များ (public · ai · plots …) ကို ဖုံးပြီး
// အားလုံး 404 ဖြစ်သွားမည်။ SPA fallback က HTML 200 ပြန်ခြင်းမှ ကာကွယ်သည်။
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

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
// ⚡ Homepage static pre-render (hydration) — nav+hero+below-fold markup များကို ./home-shell-parts.js တွင် ထားသည်

// index.html cache — ဖိုင်အသစ် ပြောင်းတိုင်း ပြန်ဖတ်ရန် (mtime check):
// ရှေးက စတင်ချိန်တစ်ခါပဲ ဖတ်ပြီး ထာဝရ သိမ်းထားလို့ client rebuild လုပ်ပြီး process မပြန်စပါက
// stale index.html (မရှိတော့သော chunk နာမည်များ) ကို ဆက်ကျွေးပြီး "စာမျက်နှာ ဖွင့်၍မရပါ" ခဏခဏ ဖြစ်ခဲ့သည်
let indexHtmlCache = null;
let indexHtmlMtime = 0;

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

// ---------------- Favicon: Google search result တွင် ကုမ္ပဏီ logo ပေါ်ရန် ----------------
// Google က site favicon ကို search result ဘေးမှာ ပြသည် — အရင်က 🏠 emoji data-URI မို့
// တင်ထားသော brand logo ကို 64px PNG အဖြစ် ပြောင်း၍ /favicon.ico မှာ ကျွေးသည် (fallback: emoji SVG)
const FAVICON_FALLBACK_SVG = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🏠</text></svg>`;
let faviconCache = { at: 0, key: '', buf: null, type: 'image/png' };
async function readLogoBuffer(logoUrl) {
  const m = /^\/uploads\/brand\/([^/]+)$/.exec(logoUrl || '');
  if (!m) return null;
  const p = path.join(UPLOAD_DIR, 'brand', m[1]);
  if (fs.existsSync(p)) return fs.readFileSync(p);
  return null;
}
app.get('/favicon.ico', async (req, res, next) => {
  try {
    const brand = await getBrand();
    const key = brand?.logo || '__default__';
    if (Date.now() - faviconCache.at > 60000 || faviconCache.key !== key) {
      let buf = null;
      let type = 'image/png';
      const input = key === '__default__' ? null : await readLogoBuffer(key);
      if (input && input.length) {
        try {
          buf = await sharp(input).resize(64, 64, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
        } catch { buf = null; }
      }
      if (!buf) { buf = Buffer.from(FAVICON_FALLBACK_SVG); type = 'image/svg+xml'; }
      faviconCache = { at: Date.now(), key, buf, type };
    }
    res.set('Content-Type', faviconCache.type);
    res.set('Cache-Control', 'public, max-age=86400');
    res.set('X-Content-Type-Options', 'nosniff');
    return res.send(faviconCache.buf);
  } catch {
    next();
  }
});

// ---------------- Production: built client (client/dist) ကို တစ်ခုတည်း service ဖြင့် ကျွေးရန် ----------------
// VPS တွင် client/dist ပါ ရှိနေလျှင် Node service တစ်ခုတည်းက website + API + uploads အားလုံး ကျွေးနိုင်သည်
const CLIENT_DIST = path.join(__dirname, '../../client/dist');
if (fs.existsSync(CLIENT_DIST)) {
  // ⚡ Brotli q11 — static assets (JS/CSS) ကို startup တွင် ကြိုချုံ့သည် (gzip ထက် ~17% သေးသည်)
  precompressClientAssets(CLIENT_DIST);
  // Server-side brand injection — / နှင့် manifest ကို company_name ဖြင့် ကျွေးသည် (static မတင်မီ ဦးစားပေး)
  app.get('/', async (req, res, next) => {
    try {
      const brand = await getBrand();
      brand.origin = reqOrigin(req);
      sendHtmlBrotli(req, res, renderIndexHtml(brand, req.path === '/'));
    }
    catch { next(); }
  });
  app.get('/manifest.webmanifest', async (req, res, next) => {
    try {
      const brand = await getBrand();
      const m = JSON.parse(fs.readFileSync(path.join(CLIENT_DIST, 'manifest.webmanifest'), 'utf8'));
      if (brand.name) {
        m.name = brand.name;
        const firstWord = brand.name.split(/\s+/)[0];
        m.short_name = (firstWord || brand.name).slice(0, 12);
      }
      if (brand.theme) m.theme_color = brand.theme;
      res.type('application/manifest+json').set('Cache-Control', 'no-cache').send(JSON.stringify(m));
    } catch { next(); }
  });
  // ⚡ Brotli static — express.static မတိုင်မီ: br လက်ခံသော client များကို precompressed .br ကျွေးသည်
  // (compression() က Content-Encoding ရှိနေလျှင် ထပ်မချုံ့ဘဲ ကျော်သည်)
  app.use('/assets', brotliStatic);
  app.use(express.static(CLIENT_DIST, {
    maxAge: '7d',
    // index.html + sw.js ကို cache မလုပ်ရန် — deploy အသစ်မှာ ချက်ချင်း သက်ရောက်ရန်
    // `/plots/` (QGIS အကွက် data) လည်း ထို့အတူ — `npm run plots:import` ဖြင့် ပြန်သွင်းတိုင်း
    // အဟောင်း အကွက်များ ၇ ရက် ဆက်ပြနေမည် မဟုတ်စေရ (client က ?v=<hash> ဖြင့်လည်း ကာထားသည်)
    setHeaders: (res, filePath) => {
      const p = filePath.replace(/\\/g, '/');
      if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
      else if (p.includes('/plots/')) res.setHeader('Cache-Control', 'no-cache');
      // hashed asset (index-<hash>.js|css) — ၁ နှစ် immutable · nginx ၏ /assets/ နှင့် တူညီ
      // (brotli-static.js သည်လည် ဤ တန်ဖိုးကိုပင် သုံးသည် — lib/cachePolicy.js)
      else if (p.includes('/assets/')) res.setHeader('Cache-Control', ASSET_CACHE_CONTROL);
    },
  }));
  // 🧱 ဖိုင် မ ရှိသော /assets · /plots လမ်းကြောင်းများကို **404** ဖြင့် ရှင်းရှင်း ပြန်သည်။
  //    အောက်က SPA fallback ကိုယ်တိုင် index.html (200 text/html) ပြန်လျှင် browser က
  //    “Expected a JavaScript module script but the server responded with a MIME type of
  //    text/html” ဟု error ပြီး ErrorBoundary က “ဆာဗာ ချို့ယွင်း/ပြန်လည်စတင်ပါ” screen ကို
  //    tab/page ဝင်တိုင်း ခဏ ပေါ်စေသည် (deploy အသစ် ပြီးနောက် tab အဟောင်းက chunk
  //    နာမည်ဟောင်း ဆွဲချိန်တွင်လည် ဖြစ်သည်)။ 404 ဖြစ်လျှင် ErrorBoundary က chunk error
  //    အဖြစ် မှတ်ပြီး တိတ်တဆိတ် တစ်ကြိမ် reload လုပ်သည် (အမှား screen မ ပေါ်)။
  app.use(['/assets', '/plots'], (req, res) => res.status(404).type('text/plain').send('Not found'));
  // 🔁 `/contact` → `/about#contact` — **server-side** 301
  // ဘာကြောင့် — ယခင် client-side `<Navigate>` ဖြင့် လုပ်ခဲ့သဖြင့် ပထမ paint တွင် layout ဗလာ (header+footer)
  // ဖြစ်ပြီး About content ဝင်လာချိန် footer ကို 543px (desktop) / 729px (mobile) တွန်းချခဲ့သည် —
  // Lighthouse `/contact` CLS 0.495 ၏ အဓိက အကြောင်းရင်း (တိုင်းတာချက် — server/tmp-cls-throttled.mjs:
  // footer.site-foot dy=+543/729 · testimonials fetch က +80px သာ · hero logo 0.002)။
  // Redirect ဖြင့် Lighthouse သည် `/about` ကို တိုက်ရိုက် တိုင်းတာသည် (CLS 0.011 · mobile 0.000)။
  app.get(['/contact', '/contact/'], (req, res) => res.redirect(301, '/about#contact'));
  app.get(/^\/(?!api\/|uploads\/).*/, async (req, res, next) => {
    if (req.method !== 'GET') return next();
    try {
      const brand = await getBrand();
      brand.origin = reqOrigin(req);
      sendHtmlBrotli(req, res, renderIndexHtml(brand, req.path === '/'));
    }
    catch (e) { next(); }
  });
  console.log(`[static] serving built client from ${CLIENT_DIST}`);
} else {
  console.log('[static] client/dist not found — dev mode သို့မဟုတ် client မဆောက်ရသေးပါ (cd client && npm run build)');
}

// error handler
app.use((err, req, res, next) => {
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'File too large' });
  // upload fileFilter မှ ငြင်းပယ်ချက် (ပုံမဟုတ်/အန္တရာယ်ရှိသော ဖိုင်) — 400 ဖြင့် ပြန်သည်
  // 4xx များသည် client ၏ ထည့်သွင်းမှု အပေါ် မူတည်၍ ရည်ရွယ်ချက်ရှိရှိ ပြသသည့် message များ — ဆက်ပြသည်
  if (err?.status && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  // 🔐 H-4 — 500 error များတွင် အတွင်းပိုင်း အချက်အလက် (SQL detail, file path, library internals) ကို
  // client သို့ မပြန် — generic message သာ · အသေးစိတ်ကို server log သို့သာ ရေးသည်
  console.error('[error]', req.method, req.originalUrl, err instanceof Error ? (err.stack || err.message) : err);
  res.status(500).json({ error: 'Server error' });
});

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
// test-only — SKIP_RATE_LIMITS=1 ဖြင့် rate limit / brute-force lock အားလုံး ကျော်သည်
if (process.env.SKIP_RATE_LIMITS === '1') {
  // 🔐 M-2/F-04 — ဤ flag သည် test အတွက်သာ — production တွင် မှားဖွင့်မိပါက rate-limit /
  // brute-force lock အားလုံး ပိတ်သွားမည် → **fail-fast: server မစတင်ပါ**
  if (process.env.NODE_ENV === 'production') {
    console.error('🚨🔴 [SECURITY] SKIP_RATE_LIMITS=1 ကို PRODUCTION တွင် ဖွင့်ထားသည် — rate limit / brute-force lock အားလုံး ပိတ်မည်။ server/.env မှ ဖယ်ပြီး ပြန်စပါ။ (F-04 fail-fast)');
    process.exit(1);
  }
  globalThis.__skipRateLimits = true;
  console.warn('⚠️ [SECURITY] SKIP_RATE_LIMITS=1 ဖွင့်ထားသည် — rate limits ပိတ်နေသည် (test-only). Production တွင် ဘယ်တော့မှ မဖွင့်ပါနှင့်။');
}
// 🔐 M-5 + H-2 — settings-table secrets encryption-at-rest (lib/secretCrypto.js)
// key ချိတ်ထားလျှင် SMTP/Telegram/MEGA/Gemini/ZIP-password/Google-Maps ကို AES-256-GCM ဖြင့် သိမ်းသည်။
// 🔐 H-2 **fail-closed**: key မရှိ (သို့) အားနည်းလျှင် `encryptSecret()` က throw လုပ်သဖြင့်
// production တွင် server ကို လုံးဝ မစတင်တော့ပါ (plaintext credential သိမ်းနိုင်သော အခြေအနေကို ပိတ်)။
// ဤစစ်ချက်သည် boot အစတွင် (DB မချိတ်မီ) ပြေးသည် — settings.js/CI .env မှားမိလျှင် ချက်ချင်း သိရသည်။
// key ဖန်တီးရန်: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
// အဟောင်း (plaintext) secret များ ပြန်စာဝှက်ရန် — docs/H2-Secrets-Encryption-Key-Runbook.md
//
// 🔐 H-2 — dev/local: SETTINGS_ENCRYPTION_KEY env တွင် **လုံးဝ မသတ်မှတ်ထား** (undefined — .env ထဲ မပါ)
// ဆိုလျှင် server boot ကိုယ်တိုင် key ဖန်တီး၍ server/.env ထဲ ရေးသိမ်းပေးသည် (တစ်ခါတည်း —
// setup.sh က Linux server fresh install တွင် ဖန်တီးပြီးသား · local dev (.env.example copy —
// key line comment ဖြစ်) တွင် လူက ထပ်ထည့်နေရခြင်းကို အဆုံးသတ်သည်)။
// ⚠️ ခွဲခြားမှု — `SETTINGS_ENCRYPTION_KEY: ''` (empty string — test fail-closed path) ကို မထိ။
//    undefined (env မပါ) သာ auto-generate — env-failfast tests ၏ 409/warning expectations မပျက်ရ။
// production တွင် မဖြစ်ရ — setup.sh/运维 က key ကို စီမံပြီး fail-closed (အပေါ်က) က အဓိက ကာကွယ်မှု။
if (process.env.NODE_ENV !== 'production' && process.env.SETTINGS_ENCRYPTION_KEY === undefined) {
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
// 🔐 M-11 — register CAPTCHA — TURNSTILE keys မချိတ်ရသေးလျှင် (production) သတိပေးသည် —
// public register endpoint သည် bot account mass-creation ခံရနိုင်သည် (rate limit 30/hr/IP ရှိသော်လည်း)
if (!captchaEnabled() && process.env.NODE_ENV === 'production') {
  console.warn('🚨🟡 [SECURITY] TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY မချိတ်ရသေး — public register တွင် CAPTCHA ပိတ်နေသည် (M-11) — bot account mass-creation ခံရနိုင်သည်။');
}



async function start() {
  // AUTO_SETUP=true (Render / GitHub Actions Lighthouse စသည့် fresh DB) — boot ချိန်တွင်
  // schema + admin + defaults ကို idempotent လုပ်ပေးသည် (CI: lighthouse.yml က empty postgres ပေးသည်)
  if (process.env.AUTO_SETUP === 'true') {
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
  {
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
  if (process.env.PDF_WARM !== '0') {
    import('./lib/pdf-html.js')
      .then((m) => m.warmUpPdf())
      .catch((e) => console.error('[pdf-html] warm-up failed:', e.message));
  }
  // 🔴 T2 — rate-limit Redis ကို boot ချိန်တွင် ကြိုချိတ်သည် — lazy connect ကြောင့်
  // traffic မတိုင်မီ /api/health က 'memory' ပြနေသည့် အခြေအနေ ဖယ်ရန် (ops signal မှန်ရမည်)။
  // Redis မရလျှင် fail-open — boot ကို မ ရပ်ပါ (function ကိုယ်တိုင် catch လုပ်သည်)
  await warmRateLimitStore();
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
    // 🔒 B3 — job တိုင်းကို leader-lock ဖြင့် ပတ်သည် (`SINGLE_INSTANCE=1` ဆိုလျှင် gate က no-op)
    // TTL ကို interval ထက် ~၂၀% နည်းထားသည် — job တစ်ခု ပြီးဆုံးချိန်နှင့် နောက် tick တွဲ မကျစေရ
    const gate = createSchedulerGate({ lock: schedulerLock, disabled: SCHED_LOCK_OFF });
    if (schedulerLock.backend === 'memory' && !SCHED_LOCK_OFF && String(process.env.REDIS_URL || '').trim()) {
      console.warn('[sched-lock] Redis ချိတ်မ ရသေးပါ — ပထမဆုံး tick တွင် ချိတ်ကြိုးစားမည် (SCHED_LOCK_FAIL=' + schedulerLock.failMode + ')');
    }
    // Cloud Auto Backup — cloud ကိုပဲ (Telegram/MEGA) — server စတင်ပြီးနောက် ၅ မိနစ်မှ ပထမဆုံးအကြိမ်
    startCloudAutoBackup({ wrap: gate('cloud-auto-backup', 20 * 60 * 60 * 1000) });
    // 🗂️ Temp artifact sweeper — backup ZIP / PDF / report temp များ crash ကြောင့် ကွက်ကျန်ခဲ့ပါက
    // boot ချိန် + ၃ နာရီတစ်ခါ အလိုအလျောက် ရှင်းသည် (uploads/ နှင့် DB ကို လုံးဝ မထိ)
    startTempSweeper({ wrap: gate('temp-sweeper', 150 * 60 * 1000) });
    // 🗂️ QGIS import staging — crash/restart ကြောင့် ကွက်ကျန်ခဲ့သော session ဖိုဒါများကို boot ချိန် တစ်ကြိမ် ရှင်းသည်
    // (အသက်ရှင်နေသော session များကို မထိပါ — TTL ၏ ၂ ဆ ထက် ဟောင်းသည့် ဖိုဒါများသာ)
    sweepOrphanedSessions()
      .then((r) => { if (r.removed) console.log(`[temp] swept ${r.removed} orphaned import session(s)`); })
      .catch(() => {});
    // Property Alerts — စာရင်းအသစ် အကြောင်းကြားချက် — ၁၀ မိနစ်တစ်ခါ
    // (server restart ဖြစ်လျှင် ၂၄ နာရီအတွင်း စာရင်းများကို ပြန်စစ်၍ လွတ်သွားသော အကြောင်းကြားချက် ရှိလျှင် ပို့ပေးသည်)
    const ALERT_INTERVAL = 10 * 60 * 1000;
    const alertsJob = gate('property-alerts', 8 * 60 * 1000)(runAlertJob);
    alertsJob().catch(() => {});
    setInterval(alertsJob, ALERT_INTERVAL);
    // Follow-up အလိုအလျောက် သတိပေးချက် — ရက်ကျော်နေသော follow-ups — နာရီတိုင်း
    const followUpJob = gate('follow-up', 50 * 60 * 1000)(runFollowUpReminders);
    followUpJob().catch(() => {});
    setInterval(followUpJob, 60 * 60 * 1000);
    // Plan ကုန်ခါနီး အကြောင်းကြားချက် — portal အကောင့် plan_until မကုန်မီ 30/7/1 ရက်ကျန်ချိန် — နာရီတိုင်း
    // (plan_expiry_notifications ဇယားက duplicate မပို့စေရန် ကာကွယ်သည် — server restart ဖြစ်လျှင်လည်း လွတ်သွားသော သတိပေးချက် ရှိလျှင် ပို့ပေးသည်)
    const planExpiryJob = gate('plan-expiry', 50 * 60 * 1000)(runPlanExpiryReminders);
    planExpiryJob().catch(() => {});
    setInterval(planExpiryJob, 60 * 60 * 1000);
    // View-log အဟောင်းများ ရှင်းလင်း — ၆ နာရီတစ်ခါ (L-7 — ယခင် 5%-probability နည်း အစား background job)
    startViewLogCleanup({ wrap: gate('viewlog-cleanup', 5 * 60 * 60 * 1000) });
    // 🗄️ activity_logs အဟောင်း ရှင်းလင်း — ၂၄ နာရီတစ်ခါ (AUDIT_LOG_RETENTION_DAYS — default 365)
    startAuditLogCleanup({ wrap: gate('auditlog-cleanup', 23 * 60 * 60 * 1000) });
  });
  // Graceful shutdown — MEGA session cleanup
  const shutdown = () => {
    console.log('shutting down…');
    closeMega();
    // PDF (Chromium) child process ကို ပိတ်သည် — မပိတ်လျှင် restart တိုင်း Chrome တစ်ခုစီ ကျန်နေပြီး
    // memory စုပုံလာသည် (dynamic import — PDF_WARM=0 ဖြင့် puppeteer ကို လုံးဝ မဆွဲစေရ)
    // ⚠️ ယခင် 4s race သည် pool ၏ 5s wait ကို ဖြတ်သဖြင့် browser.close() မ ရောက်ဘဲ
    // Chrome ကျန်ခဲ့သည် (systemd "left-over process (chrome)")။ ယခု worker များကို
    // browser ပိတ်ခိုင်းပြီး (ack 3s) မှ ရပ်သည် — စုစုပေါင်း 10s အထိ ခွင့်ပြု။
    Promise.race([
      import('./lib/pdf-html.js').then((m) => m.closeSharedBrowser()).catch(() => {}),
      new Promise((r) => setTimeout(r, 10_000)),
    ]).finally(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
start();
