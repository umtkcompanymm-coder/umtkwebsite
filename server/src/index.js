import express from 'express';
import compression from 'compression';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { query } from './db.js';
import { prerenderHomeShell } from './home-shell-parts.js';
import { precompressClientAssets, brotliStatic, sendHtmlBrotli } from './brotli-static.js';
import { ensureSetup } from './lib/ensureSetup.js';
import { requireStrongSecret } from './middleware/auth.js';
import { csrfProtect } from './middleware/csrf.js';
import { rateLimitBackend } from './lib/rateLimitStore.js';
import { MAX_DB_PROPERTY_PHOTO } from './middleware/upload.js';
import { makePhotoThumb } from './lib/images.js';
import sharp from 'sharp';

dotenv.config();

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
      'script-src': ["'self'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:', 'blob:',
        'https://*.basemaps.cartocdn.com', 'https://*.tile.openstreetmap.org',
        'https://tile.openstreetmap.de', 'https://server.arcgisonline.com'],
      'font-src': ["'self'", 'data:'],
      'connect-src': ["'self'",
        'https://*.basemaps.cartocdn.com', 'https://*.tile.openstreetmap.org',
        'https://tile.openstreetmap.de', 'https://server.arcgisonline.com',
        'https://nominatim.openstreetmap.org',
        // နယ်နိမိတ်မျဉ်း fallback — static bundle (/api/boundaries) မရှိမှသာ
        // browser မှ Overpass သို့ တိုက်ရိုက် ခေါ်သည် (CORS ရှိ · API key မလို)
        'https://overpass-api.de'],
      'media-src': ["'self'", 'blob:', 'data:'],
      'worker-src': ["'self'", 'blob:'],
      'manifest-src': ["'self'"],
      // helmet default ပါ upgrade-insecure-requests ကို ပိတ် — local http (localhost) စမ်းမှုတွင်
      // subresources အကုန် https သို့ အတင်း upgrade လုပ်ခံရ၍ ကွဲနိုင်သည် (production https မှာ မလို)
      'upgrade-insecure-requests': null,
    },
  },
  crossOriginEmbedderPolicy: false,
}));

// CORS — whitelist origin များသာ (site ကိုယ်တိုင် + dev server) — ကျန် origin များမှ API ခေါ်လို့မရ
// (စာရင်းမဲ့ origin များကို browser က ပိတ်သည်)
// · SITE_URL — အဓိက site origin · SITE_URLS — အပိုဆောင်း origin များ (comma-separated)
//   ဥပမာ — www/non-www · custom domain · Render/VPS URL အများအပြား
//   normalize: trailing slash ဖယ် · host ကို lowercase — browser ပို့သော Origin header နှင့်
//   အတိအကျ ကိုက်ညီစေရန် (https://EXAMPLE.com/ ≠ https://example.com မဖြစ်စေရ)
function normalizeOrigin(o) {
  return String(o || '').trim().replace(/\/$/, '').replace(/^([a-z][a-z0-9+.-]*):\/\//, (_, p) => `${p.toLowerCase()}://`).toLowerCase();
}
function buildAllowedOrigins() {
  const raw = [process.env.SITE_URL, ...String(process.env.SITE_URLS || '').split(','), 'http://localhost:5173', 'http://127.0.0.1:5173'];
  return [...new Set(raw.map(normalizeOrigin).filter(Boolean))];
}
const ALLOWED_ORIGINS = buildAllowedOrigins();
app.use(cors({
  origin: ALLOWED_ORIGINS, // whitelist — စာရင်းမဲ့ origin များကို browser က ပိတ်သည်
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
  maxAge: 86400,
}));
app.use(express.json({ limit: '20mb' }));

// ⚡ Performance — HTTP response အကုန်လုံးကို gzip ချုံ့သည် (API JSON + static JS/CSS)
// payload 60-80% ကျသည် (Accept-Encoding: gzip ပို့သော browser/နောက်ကွယ်အားလုံး)
// ပုံ/ဗီဒီယို (အရင်က ချုံ့ပြီးသား format) များကို compression က ကိုယ်တိုင် ကျော်သည်
app.use(compression());

// CSRF double-submit ကာကွယ်မှု — state ပြောင်းလဲသော request များတွင်
// X-CSRF-Token header လိုအပ်သည် (re_csrf cookie နှင့် ကိုက်ညီရမည်)
app.use(csrfProtect);

// Reverse proxy (nginx/caddy) နောက်တွင်ရှိလျှင် — real client IP ရရှိစေရန်
// TRUST_PROXY=1 (သို့) TRUST_PROXY=2 … စသည်ဖြင့် .env တွင် ထည့်ပါ
// (proxy မရှိဘဲ ဖွင့်ထားပါက X-Forwarded-For အတုထည့်ပြီး limit ကို ကျော်နိုင်သည် — proxy ရှိမှသာ ဖွင့်ပါ)
const trustProxy = process.env.TRUST_PROXY;
if (trustProxy) {
  app.set('trust proxy', trustProxy === 'true' ? true : parseInt(trustProxy, 10) || 1);
  console.log(`[rate-limit] trust proxy = ${trustProxy}`);
}

// static files
const UPLOAD_DIR = path.join(__dirname, '../uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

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
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));

// Logo ဖိုင် disk ပေါ်မှ ပျောက်နေလျှင် (Render free tier ကဲ့သို့ ephemeral filesystem —
// restart/deploy တိုင်း uploads folder ရှင်းခံရသည်) — DB ထဲက base64 (logo_data) မှ ပြန်ကျွေးသည်။
// ဒါကြောင့် logo URL (/uploads/brand/xxx.webp) မပြောင်းဘဲ Admin/Login/Website/PDF အကုန် အမြဲအလုပ်လုပ်သည်။
app.get('/uploads/brand/:file', async (req, res, next) => {
  try {
    const rows = (await query(`SELECT key, value FROM settings WHERE key = ANY($1::text[])`, [['logo', 'logo_data', 'logo_mime']])).rows;
    const m = {};
    for (const r of rows) m[r.key] = r.value;
    if (m.logo && m.logo.endsWith('/' + req.params.file) && m.logo_data) {
      const buf = Buffer.from(m.logo_data, 'base64');
      if (buf.length) {
        // best-effort — disk သို့ ပြန်ရေးသည် (နောက် restart အထိ ဖိုင်ဖြင့်သာ ကျွေးနိုင်ရန်)
        try {
          fs.mkdirSync(path.join(UPLOAD_DIR, 'brand'), { recursive: true });
          fs.writeFileSync(path.join(UPLOAD_DIR, 'brand', req.params.file), buf);
        } catch { /* disk write မအောင်လျှင် DB မှပင် ဆက်ကျွေးသည် */ }
        res.setHeader('Content-Type', m.logo_mime || 'image/webp');
        res.setHeader('Cache-Control', 'public, max-age=604800');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.send(buf);
      }
    }
    next(); // 404
  } catch {
    next();
  }
});

// ⚡ Performance — WebP thumbnail (card/grid/lightbox-thumb များအတွက်)
// upload ချိန်တွင် uploads/photo/thumb-<file>.webp ဖြစ်အောင် ထုတ်ထားသည် —
// thumb မရှိလျှင် (အဟောင်း/seed ပုံများ) မူရင်းပုံကို ပြန်ကျွေးသည် ·
// disk ပေါ်တွင် နှစ်ခုလုံး မရှိလျှင် (Render) မူရင်းလမ်းကြောင်းသို့ redirect —
// အောက်က DB fallback route က base64 မှ ပြန်ကျွေးမည်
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

// ပရိုဖိုင်ပုံ / client / agent ပုံများ disk ပေါ်မှ ပျောက်နေလျှင် — DB ထဲက base64 (avatar_data) မှ ပြန်ကျွေးသည်
// (logo ကဲ့သို့ပင် Render ephemeral filesystem အတွက် — restart လုပ်လျှင်လည်း ပုံ မပျောက်)
// express.static က disk မှ မတွေ့လျှင် next() ခေါ်သောကြောင့် ဤ route က နောက်မှ စစ်သည်
app.get('/uploads/photo/:file', async (req, res, next) => {
  try {
    const f = req.params.file;
    const rows = (await query(
      `SELECT 'user' AS src, avatar_data, avatar_mime FROM users WHERE avatar = $1
       UNION ALL
       SELECT 'client', avatar_data, avatar_mime FROM clients WHERE avatar = $1
       UNION ALL
       SELECT 'agent', avatar_data, avatar_mime FROM agents WHERE avatar = $1
       UNION ALL
       SELECT 'property', data AS avatar_data, mime AS avatar_mime FROM property_media WHERE filename = $2 AND kind = 'photo' AND data <> ''`,
      [`/uploads/photo/${f}`, f]
    )).rows;
    const hit = rows.find((r) => r.avatar_data);
    if (hit && hit.avatar_data) {
      const buf = Buffer.from(hit.avatar_data, 'base64');
      if (buf.length) {
        // best-effort — disk သို့ ပြန်ရေးသည် (နောက် restart အထိ ဖိုင်ဖြင့်သာ ကျွေးနိုင်ရန်)
        try {
          fs.mkdirSync(path.join(UPLOAD_DIR, 'photo'), { recursive: true });
          fs.writeFileSync(path.join(UPLOAD_DIR, 'photo', f), buf);
        } catch { /* disk write မအောင်လျှင် DB မှပင် ဆက်ကျွေးသည် */ }
        res.setHeader('Content-Type', hit.avatar_mime || 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=604800');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.send(buf);
      }
    }
    next(); // 404
  } catch {
    next();
  }
});

// စာရွက်စာတမ်း (document) ဖိုင်များ disk ပေါ်မှ ပျောက်နေလျှင် (Render ephemeral filesystem) — DB ထဲက base64 (data) မှ ပြန်ကျွေးသည်။
// (photo / avatar / brand DB fallback pattern အတိုင်း — PDF/DOCX/XLSX များ disk ပျက်လျှင်လည်း browser ထဲ ကြည့်နိုင်ရန်)
app.get('/uploads/document/:file', async (req, res, next) => {
  try {
    const f = req.params.file;
    const rows = (await query(
      `SELECT data, mime FROM property_media WHERE filename = $1 AND kind = 'document' AND data <> ''`,
      [f]
    )).rows;
    const hit = rows.find((r) => r.data);
    if (hit && hit.data) {
      const buf = Buffer.from(hit.data, 'base64');
      if (buf.length) {
        // best-effort — disk သို့ ပြန်ရေးသည် (နောက် restart အထိ ဖိုင်ဖြင့်သာ ကျွေးနိုင်ရန်)
        try {
          fs.mkdirSync(path.join(UPLOAD_DIR, 'document'), { recursive: true });
          fs.writeFileSync(path.join(UPLOAD_DIR, 'document', f), buf);
        } catch { /* disk write မအောင်လျှင် DB မှပင် ဆက်ကျွေးသည် */ }
        res.setHeader('Content-Type', hit.mime || 'application/pdf');
        res.setHeader('Cache-Control', 'public, max-age=604800');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.send(buf);
      }
    }
    next(); // 404
  } catch {
    next();
  }
});

// ---------------- SEO: robots.txt + sitemap.xml ----------------
app.get('/robots.txt', async (req, res) => {
  try {
    const site = (await query('SELECT value FROM settings WHERE key = $1', ['site_url'])).rows[0]?.value || 'http://localhost:5173';
    res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /app\n\nSitemap: ${site.replace(/\/$/, '')}/sitemap.xml\n`);
  } catch { res.type('text/plain').send('User-agent: *\nAllow: /\n'); }
});

app.get('/sitemap.xml', async (req, res) => {
  try {
    const site = (await query('SELECT value FROM settings WHERE key = $1', ['site_url'])).rows[0]?.value || 'http://localhost:5173';
    const base = site.replace(/\/$/, '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const rows = (await query("SELECT id, updated_at FROM properties WHERE is_active = true ORDER BY id")).rows;
    const lastmod = (d) => (d ? new Date(d).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10));
    const urls = [
      `<url><loc>${base}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`,
      `<url><loc>${base}/properties</loc><changefreq>daily</changefreq><priority>0.9</priority></url>`,
      `<url><loc>${base}/contact</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>`,
      ...rows.map((p) => `<url><loc>${base}/properties/${p.id}</loc><lastmod>${lastmod(p.updated_at)}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`),
    ];
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`);
  } catch (e) {
    res.status(500).type('text/plain').send(`Sitemap error: ${e.message}`);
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
import backupRoutes, { startCloudAutoBackup } from './routes/backup.js';
import { closeMega } from './lib/cloudBackup.js';
import { runAlertJob } from './lib/propertyAlerts.js';
import { runFollowUpReminders } from './lib/followUpReminders.js';
import locationRoutes from './routes/locations.js';
import agentRoutes from './routes/agents.js';
import announcementRoutes from './routes/announcements.js';
import knowledgeRoutes from './routes/knowledge.js';
import chatbotFaqRoutes from './routes/chatbotFaqs.js';
import testimonialRoutes from './routes/testimonials.js';
import sessionsRoutes from './routes/sessions.js';
import salesStatsRoutes from './routes/salesstats.js';
import agentPortalRoutes from './routes/agent.js';
import publicRoutes from './routes/public.js';
import helpRoutes from './routes/help.js';
import mapRoutes from './routes/maps.js';
import boundariesRoutes from './routes/boundaries.js';
import aiRoutes from './routes/ai.js';

app.use('/api/auth', authRoutes);
app.use('/api/properties', propertyRoutes);
app.use('/api/ads', adRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/locations', locationRoutes);
app.use('/api/agents', agentRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/knowledge', knowledgeRoutes);
app.use('/api/chatbot-faqs', chatbotFaqRoutes);
app.use('/api/testimonials', testimonialRoutes);
app.use('/api/sessions', sessionsRoutes);
app.use('/api/sales-stats', salesStatsRoutes);
app.use('/api/backup', backupRoutes);
app.use('/api/agent', agentPortalRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/help', helpRoutes);
app.use('/api/maps', mapRoutes);
app.use('/api/boundaries', boundariesRoutes);
app.use('/api/ai', aiRoutes);

app.get('/api/health', (req, res) => res.json({
  ok: true,
  time: new Date().toISOString(),
  // rate-limit backend — 'redis' (multi-instance) / 'memory' (single-instance fallback) —
  // ops က deploy ပြီးနောက် Redis ချိတ်မချိတ် ချက်ချင်း စစ်နိုင်ရန်
  rateLimit: rateLimitBackend(),
  // CORS whitelist — browser မှ API ခေါ်ခွင့်ရှိသော origin စာရင်း (ops စစ်ရန်)
  allowedOrigins: ALLOWED_ORIGINS,
}));

// ---------------- Brand (ကုမ္ပဏီ) HTML ထည့်သွင်းခြင်း ----------------
// index.html ထဲတွင် hardcode ထားသော ခေါင်းစဉ် (အိမ်ခြံမြေစီမံခန့်ခွဲမှုစနစ်) ကို DB မှ company_name ဖြင့်
// server-side တွင် ချက်ချင်း အစားထိုးသည် — Website ပထမဆုံး ဖွင့်ချိန်တည်းက မှန်ကန်သော နာမည် ပေါ်ရန်
// (client ၏ async settings fetch ကို မစောင့်ရ)။ SEO title/og:title အတွက်ပါ အကျိုးရှိသည်။
const BRAND_TTL = 20000; // 20s — settings ပြောင်းလျှင် ခဏအတွင်း သက်ရောက်
const BRAND_FETCH_TIMEOUT = 2500; // DB နှောင့်နှေး/ချိတ်မရလျှင် page ကို မထိခိုက်စေရန် — max 2.5s သာ စောင့်
// Website first-paint မှာ footer/contact-card စာသားများ မပြောင်းစေရန် (CLS 0 ထိန်းရန်) —
// hero (company_name/tagline/logo) သာမက about + ဆက်သွယ်ရန်/social အကွက်အားလုံးပါ
// meta re-brand ထဲ ထည့်ပေးရန် (client က React mount မတိုင်မီ ဖတ်)
const BRAND_KEYS = ['company_name', 'tagline', 'primary_color', 'logo', 'about',
  'phone', 'phone2', 'phone3', 'email', 'open_hours', 'address',
  'whatsapp', 'viber', 'telegram', 'facebook', 'tiktok', 'youtube', 'instagram', 'linkedin', 'x', 'website',
  // Public site မှ render လုပ်သော ကျန် keys — meta ထဲ ပါလျှင် /api/settings fetch ပြီးနောက်
  // မလိုအပ်သော app-wide re-render (long task → TBT) ကို client က ရှောင်နိုင်သည်
  'accent_color', 'dropdown_options', 'font_family', 'font_scale', 'glass_blur',
  'logo_bg', 'logo_padding', 'logo_shape', 'logo_size', 'money_unit',
  'dark_mode', 'glass_effect', 'site_width', 'brand_hero'];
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
  } catch { /* ယခင် ရှိပြီးသား cache ကို ဆက်သုံးသည် */ }
  return brandCache;
}
const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// request ရဲ့ absolute origin — reverse proxy (Render/VPS) နောက်မှာလည်း https + real host ရရန်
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
  return htmlWithInlineCss
    .replace(/<div id="root"><\/div>/, rootWithShell)
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escHtml(title)}</title>`)
    .replace(/<meta name="theme-color" content="[^"]*"/, `<meta name="theme-color" content="${escHtml(brand?.theme || '#14532d')}"`)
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
    .replace('</head>', `    <meta name="re-brand" content="${escHtml(JSON.stringify({ name: brand?.name || '', tagline: brand?.tagline || '', theme: brand?.theme || '', logo: brand?.logo || '', ...(brand?.extra || {}) }))}" />\n    <script type="application/ld+json">${jsonLd}</script>\n  </head>`);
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
  // Render ephemeral filesystem — disk မှ မရလျှင် DB ထဲက base64 (logo_data) မှ ပြန်ရှာ
  try {
    const rows = (await query(`SELECT key, value FROM settings WHERE key = ANY($1::text[])`, [['logo_data']])).rows;
    if (rows[0]?.value) return Buffer.from(rows[0].value, 'base64');
  } catch { /* ignore */ }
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
// Render / VPS တွင် client/dist ပါ ရှိနေလျှင် Node service တစ်ခုတည်းက website + API + uploads အားလုံး ကျွေးနိုင်သည်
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
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
    },
  }));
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
  if (err?.status) return res.status(err.status).json({ error: err.message });
  console.error('[error]', err);
  res.status(500).json({ error: err.message || 'Server error' });
});

// PORT validation — မမှန်သော/0 တန်ဖိုး (ဥပမာ shell environment မှ stray PORT=0 — dotenv က
// ရှိပြီးသား env var ကို override မလုပ်ပါ) ကြောင့် server က random OS-assigned port တွင်
// မဖွင့်စေရန် — မမှန်လျှင် default 3001 သို့ ပြန်ကျသည်။
function resolvePort() {
  const p = parseInt(process.env.PORT || '3001', 10);
  if (Number.isInteger(p) && p > 0 && p <= 65535) return p;
  console.warn(`[config] Invalid PORT "${process.env.PORT}" — falling back to 3001`);
  return 3001;
}
const PORT = resolvePort();

// Render free tier သည် preDeployCommand ကို မထောက်ပံ့ပါ — ထို့ကြောင့်
// AUTO_SETUP=true ထားလျှင် server boot ချိန်တွင် schema + admin + defaults ကို
// ကိုယ်တိုင် (idempotent) လုပ်ပေးသည် — fresh DB မှာ admin/admin123 နဲ့ ချက်ချင်း ဝင်လို့ရမည်။
// Render ကဲ့သို့ ephemeral filesystem — fix မတိုင်ခင် တင်ထားသော logo (logo_data မပါသေးသော) ကို
// boot ချိန်တွင် disk ဖိုင်မှ logo_data ပြန်ဖြည့်သည် (ဖိုင်ရှိနေလျှင်) — နောက်တစ်ခါ restart မှာ မပျက်စေရန်
const MIME_BY_EXT = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml' };
async function backfillLogoData() {
  try {
    const rows = (await query(`SELECT key, value FROM settings WHERE key = ANY($1::text[])`, [['logo', 'logo_data']])).rows;
    const m = {};
    for (const r of rows) m[r.key] = r.value;
    if (m.logo && !m.logo_data && m.logo.startsWith('/uploads/brand/')) {
      const f = m.logo.replace('/uploads/brand/', '');
      const p = path.join(UPLOAD_DIR, 'brand', f);
      if (fs.existsSync(p)) {
        const buf = fs.readFileSync(p);
        const mime = MIME_BY_EXT[path.extname(f).toLowerCase()] || 'application/octet-stream';
        await query(`INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, ['logo_data', buf.toString('base64')]);
        await query(`INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, ['logo_mime', mime]);
        console.log('[logo] backfilled logo_data from disk (' + f + ')');
      }
    }
  } catch (e) {
    console.log('[logo] backfill skipped:', e.message);
  }
}

// fix မတိုင်ခင် တင်ထားသော property ပုံများ (data မပါသေး) အတွက် — disk ဖိုင်ရှိနေလျှင်
// boot ချိန်တွင် property_media.data (base64) ပြန်ဖြည့်သည် — နောက်တစ်ခါ restart မှာ မပျက်စေရန်
// (MIME_BY_EXT ကို ပြန်သုံးသည် — .svg → image/svg+xml အပါအဝင် legacy ပုံများအတွက်ပါ မှန်ကန်)
async function backfillPropertyMediaData() {
  try {
    const rows = (await query(`SELECT id, filename, mime FROM property_media WHERE kind = 'photo' AND data = ''`)).rows;
    let filled = 0;
    for (const r of rows) {
      const p = path.join(UPLOAD_DIR, 'photo', r.filename);
      if (!fs.existsSync(p)) continue;
      const buf = fs.readFileSync(p);
      if (buf.length > MAX_DB_PROPERTY_PHOTO) continue; // DB cap ကျော်လျှင် disk ဖြင့်သာ
      const mime = r.mime || MIME_BY_EXT[path.extname(r.filename).toLowerCase()] || 'image/jpeg';
      await query(`UPDATE property_media SET data = $1, mime = $2 WHERE id = $3`, [buf.toString('base64'), mime, r.id]);
      filled++;
    }
    if (filled) console.log(`[property-media] backfilled ${filled} photo(s) into DB from disk`);
  } catch (e) {
    console.log('[property-media] backfill skipped:', e.message);
  }
}

// fix မတိုင်ခင် တင်ထားသော စာရွက်စာတမ်းများ (data မပါသေး) အတွက် — disk ဖိုင်ရှိနေလျှင်
// boot ချိန်တွင် property_media.data + transaction_media.data (base64) ပြန်ဖြည့်သည်
// (photo backfill pattern အတိုင်း — Render ephemeral disk ပျောက်လျှင် ဖိုင်မပျက်စေရန်)
async function backfillDocumentData() {
  try {
    const rows = (await query(`SELECT id, filename, mime FROM property_media WHERE kind = 'document' AND data = ''`)).rows;
    let filled = 0;
    for (const r of rows) {
      const p = path.join(UPLOAD_DIR, 'document', r.filename);
      if (!fs.existsSync(p)) continue;
      const buf = fs.readFileSync(p);
      if (buf.length > MAX_DB_PROPERTY_PHOTO) continue; // DB cap ကျော်လျှင် disk ဖြင့်သာ
      const mime = r.mime || 'application/pdf';
      await query(`UPDATE property_media SET data = $1, mime = $2 WHERE id = $3`, [buf.toString('base64'), mime, r.id]);
      filled++;
    }
    if (filled) console.log(`[document-media] backfilled ${filled} document(s) into DB from disk`);
  } catch (e) {
    console.log('[document-media] backfill skipped:', e.message);
  }
}

// ⚡ Performance — upload ချိန်မတိုင်ခင် ရှိပြီးသား ဓာတ်ပုံများအတွက် WebP thumbnail backfill (idempotent) —
// seed/အဟောင်း ပုံများအတွက်ပါ thumb ရှိစေရန် (disk ဖိုင် သို့မဟုတ် DB base64 မှ)
async function backfillMissingThumbs() {
  try {
    const rows = (await query(`SELECT id, filename FROM property_media WHERE kind = 'photo'`)).rows;
    let made = 0;
    for (const r of rows) {
      const thumbPath = path.join(UPLOAD_DIR, 'photo', `thumb-${r.filename}.webp`);
      if (fs.existsSync(thumbPath)) continue;
      const origPath = path.join(UPLOAD_DIR, 'photo', r.filename);
      let input = origPath;
      if (!fs.existsSync(origPath)) {
        const dbRow = (await query(`SELECT data FROM property_media WHERE id = $1 AND data <> ''`, [r.id])).rows[0];
        if (!dbRow) continue;
        input = Buffer.from(dbRow.data, 'base64'); // disk မရှိ (Render) — DB base64 မှ
      }
      const url = await makePhotoThumb(input, r.filename);
      if (url) made++;
    }
    if (made) console.log(`[thumb] backfilled ${made} thumbnail(s) for existing photos`);
  } catch (e) {
    console.log('[thumb] backfill skipped:', e.message);
  }
}

async function start() {
  if (process.env.AUTO_SETUP === 'true') {
    try {
      console.log('[auto-setup] AUTO_SETUP=true — ensuring schema + defaults…');
      await ensureSetup();
      console.log('[auto-setup] done');
    } catch (e) {
      // fail fast — Render က deploy failed အဖြစ် ပြပြီး log မှာ အကြောင်းရင်း မြင်ရမည်
      console.error('[auto-setup] FAILED:', e.message);
      process.exit(1);
    }
  }
  // fix မတိုင်ခင် တင်ထားသော logo များအတွက် logo_data backfill (idempotent)
  await backfillLogoData();
  // fix မတိုင်ခင် တင်ထားသော property ပုံများအတွက် data backfill (idempotent)
  await backfillPropertyMediaData();
  // fix မတိုင်ခင် တင်ထားသော စာရွက်စာတမ်းများအတွက် data backfill (idempotent)
  await backfillDocumentData();
  // ရှိပြီးသား ဓာတ်ပုံများအတွက် WebP thumbnail backfill (idempotent — boot ကြာချိန် လက်ခံနိုင်သည်)
  await backfillMissingThumbs();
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
  const server = app.listen(PORT, () => {
    console.log(`✅ Real Estate API running on http://localhost:${PORT}`);
    // Cloud Auto Backup — cloud ကိုပဲ (Telegram/MEGA) — server စတင်ပြီးနောက် ၅ မိနစ်မှ ပထမဆုံးအကြိမ်
    startCloudAutoBackup();
    // Property Alerts — စာရင်းအသစ် အကြောင်းကြားချက် — ၁၀ မိနစ်တစ်ခါ
    // (server restart ဖြစ်လျှင် ၂၄ နာရီအတွင်း စာရင်းများကို ပြန်စစ်၍ လွတ်သွားသော အကြောင်းကြားချက် ရှိလျှင် ပို့ပေးသည်)
    const ALERT_INTERVAL = 10 * 60 * 1000;
    runAlertJob().catch(() => {});
    setInterval(() => runAlertJob().catch(() => {}), ALERT_INTERVAL);
    // Follow-up အလိုအလျောက် သတိပေးချက် — ရက်ကျော်နေသော follow-ups — နာရီတိုင်း
    runFollowUpReminders().catch(() => {});
    setInterval(() => runFollowUpReminders().catch(() => {}), 60 * 60 * 1000);
  });
  // Port နေရာယူပြီးသားဆိုလျှင် — raw EADDRINUSE stack trace အစား ရှင်းလင်းသော အမှားစာတမ်းဖြင့်
  // ချက်ချင်း exit လုပ်သည် (process manager က fail ဖြစ်ကြောင်း ရှင်းရှင်းလင်းလင်း မြင်ရမည်)
  server.on('error', (err) => {
    if (err?.code === 'EADDRINUSE') {
      console.error(`❌ Port ${PORT} is already in use — ဤ app (သို့) အခြား program တစ်ခုက ယူထားသည်။`);
      console.error('   ဖြေရှင်းနည်း: ထို process ကို ပိတ်ပါ (netstat -ano | grep :' + PORT + ') သို့မဟုတ် server/.env ရှိ PORT ကို ပြောင်းပါ။');
      process.exit(1);
    }
    throw err; // အခြား error — အောက်က uncaughtException handler က ကိုင်တွယ်မည်
  });
  // Graceful shutdown — MEGA session cleanup
  const shutdown = () => { console.log('shutting down…'); closeMega(); process.exit(0); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
start();
