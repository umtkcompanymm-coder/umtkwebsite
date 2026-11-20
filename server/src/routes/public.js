import { Router } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { query, q1 } from '../db.js';
import { getTokenFromReq, getSecret, optionalUser } from '../middleware/auth.js';
import { sendInquiryEmail, sendInquiryTelegram, SMTP_PRIVATE_KEYS } from '../lib/mail.js';
import { createAlert, unsubscribeAlert } from '../lib/propertyAlerts.js';
import { rateLimit } from '../lib/rateLimit.js';
import { withUrlAll, PHOTOS_COL, COVER_POS_COL, COVER_ZOOM_COL } from '../lib/media.js';
import { parseAiQuery, bestNameMatch } from '../lib/aiParse.js';
// 🤖 Website chatbot အတွက် RAG (context ရှာပြီး Gemini နဲ့ အဖြေ) — အောက်ဆုံး AI step တွင်သာ ခေါ်သည်
import { askBot } from '../lib/chatRag.js';
// 🏷 “Tags ဆိုတာဘာလဲ” အဖြေ — tag ဥပမာများကို ကုဒ်ထဲ မရေးဘဲ **DB ထဲ တကယ်ရှိသော tag** မှ ဆွဲရန်
import { tagsAnswerText } from '../lib/tagsAnswer.js';
import { shortCache, memoQuery } from '../lib/publicCache.js';
import { countPropertyView, countKnowledgeView } from '../lib/views.js';
import { getContactInfo, buildPhotoDownloadComposites, compositePhotoSafely } from '../lib/images.js';
import { sendServerError } from '../lib/httpError.js';
// 🔐 M-5 — settings ထဲ စာဝှက်ထားသော secrets ဖြည်ရန်
import { decryptSecretsInPlace } from '../lib/secretCrypto.js';
import { getMonetizationConfig, isEffectivelyPaid } from '../lib/monetization.js';
// 🌐 Data i18n — ?lang=en|zh ဖြင့် ဘာသာပြန် ပြန် (မြန်မာ မူရင်း ကော်လံများ မထိ)
import { langOf, localizeRow, localizeRows, localizeSettings, locationLabels } from '../lib/i18n.js';
import {
  inquirySchema,
  wantedSchema,
  alertSchema,
  testimonialSchema,
  reportSchema,
  parseOr400,
} from '../../../shared/schemas.js';
import sharp from 'sharp';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = path.join(__dirname, '../../uploads');

const router = Router();

// ---------------- လုံခြုံရေး: Website မေးမြန်းချက် spam ကာကွယ် ----------------
// IP တစ်ခုမှ ၁၀ မိနစ်အတွင်း ၁၀ ကြိမ်ထက် ပိုမပို့ရ (ပုံမှန် Customer များကို မထိခိုက်စေရန်)
const inquiryLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, keyPrefix: 'inquiry', message: 'မေးမြန်းချက် ပို့မှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

// 🔐 F-02 — photo download သည် request တစ်ခုချင်းစီတွင် sharp composite (CPU စားသည်) —
// IP တစ်ခုမှ ၁ မိနစ်အတွင်း ၃၀ ကြိမ်ထက် မပိုရ (DoS amplifier ဖြစ်ခြင်း + watermark bypass ကြိုးစားမှု ကန့်သတ်ရန်)
const downloadPhotoLimit = rateLimit({ windowMs: 60 * 1000, max: 30, keyPrefix: 'dlphoto', message: 'ဓာတ်ပုံ ဒေါင်းလုဒ် များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

// ---------------- PUBLIC SETTINGS ----------------
// SMTP လျှို့ဝှက်များ (App Password အပါအဝင်) ကို public သို့ မပြ — admin (token ပါလျှင်) သာ မြင်ရ
router.get('/settings', (req, res, next) => {
  // session cookie (httpOnly) သို့မဟုတ် Bearer token ဖြင့် ဝင်ထားသူကိုသာ SMTP secret ပြသည်
  const token = getTokenFromReq(req);
  if (token) {
    try { req.user = jwt.verify(token, getSecret()); } catch {}
  }
  next();
}, shortCache(30 * 1000, 'settings'), async (req, res) => {
  const rows = await query('SELECT key, value, i18n FROM settings');
  const s = {};
  const i18nByKey = {};
  for (const r of rows.rows) {
    s[r.key] = r.value;
    if (r.i18n && typeof r.i18n === 'object') i18nByKey[r.key] = r.i18n;
  }
  // 🌐 ဘာသာပြန် (settings ဇယားတွင် per-key i18n) — မြန်မာ မူရင်း မထိ
  const lang = langOf(req);
  const localized = localizeSettings(s, i18nByKey, lang);
  Object.assign(s, localized);
  // 🔐 M-5 — စာဝှက်ထားသော secret keys ကို ပြန်ဖြည် (admin/authenticated payload အတွက် —
  // anonymous response တွင် အောက်မှာ secret အကုန် ဖျက်ပြီးသား) · legacy plaintext မထိ
  decryptSecretsInPlace(s);
  if (!req.user) {
    for (const k of SMTP_PRIVATE_KEYS) s[k] = '';
    // 🔐 နောက်ထပ် ထည့်လာသော secret ပုံစံ key များကိုပါ မပေါက်စေရန် (defense-in-depth) —
    // pass/secret/api_key/token ပါသော key များကို anonymous အတွက် ဖျောက်သည်
    for (const k of Object.keys(s)) {
      if (/(pass|secret|api_?key|token)/i.test(k)) s[k] = '';
    }
  }
  // authenticated — SMTP secrets ပါသော full payload ကို browser cache တွင် မသိမ်းစေရန်
  // (secret ပေါက်ခြင်း / anonymous request သို့ ပြန်ကျွေးခြင်း ရှောင်)
  if (req.user) res.set('Cache-Control', 'private, no-store');
  res.json({ settings: s });
});

// ---------------- PUBLIC ANNOUNCEMENTS (website banners & news & custom placements) ----------------
// placement = banner|news|custom — active သာလျှင်၊ sort_order → created_at စဉ် (placement မရွေးပါက အားလုံး)
router.get('/testimonials', shortCache(60 * 1000, 'testimonials'), async (req, res) => {
  const agentId = parseInt(req.query.agent_id, 10);
  const rows = await query(
    `SELECT t.id, t.name, t.role, t.content, t.rating, t.agent_id, t.created_at, a.name AS agent_name, t.i18n
     FROM testimonials t LEFT JOIN agents a ON a.id = t.agent_id
     WHERE t.approved = true${agentId ? ' AND t.agent_id = $1' : ''}
     ORDER BY t.sort_order DESC, t.id DESC`,
    agentId ? [agentId] : []
  );
  res.json({ items: localizeRows(rows.rows, langOf(req), 'testimonials') });
});

router.get('/announcements', shortCache(60 * 1000, 'announcements'), async (req, res) => {
  const placement = req.query.placement ? String(req.query.placement).slice(0, 40) : null;
  const params = [];
  let where = 'active = true';
  if (placement) { where += ` AND placement = $${params.length + 1}`; params.push(placement); }
  const rows = await query(
    `SELECT id, title, message, link, image, video, placement, sort_order, created_at, i18n
     FROM announcements WHERE ${where}
     ORDER BY placement, sort_order, id DESC`, params);
  res.json({ items: localizeRows(rows.rows, langOf(req), 'announcements') });
});

// ---------------- PUBLIC KNOWLEDGE ARTICLES ----------------
// Pin (★) ထားသော ဆောင်းပါးများ ထိပ်ဆုံး → ကျန်တာများ အသစ်ဆုံး (created_at) အရင်ပြ
// ?category= ဖြင့် ကဏ္ဍအလိုက် filter လုပ်နိုင်သည် (cache က originalUrl အတိုင်း
// key ခွဲထားလို့ ကဏ္ဍတစ်ခုစီက သီးခြား cache entry ရသည်)
router.get('/knowledge', shortCache(60 * 1000, 'knowledge'), async (req, res) => {
  const category = req.query.category ? String(req.query.category).slice(0, 40) : null;
  const params = [];
  let where = 'active = true';
  if (category) { where += ` AND category = $${params.length + 1}`; params.push(category); }
  const rows = await query(
    `SELECT id, title, body, sort_order, category, pinned, cover_emoji, cover_color, views, created_at, i18n
     FROM knowledge WHERE ${where}
     ORDER BY pinned DESC, created_at DESC, id DESC`, params
  );
  // 🌐 knowledge — ခေါင်းစဉ်/စာကိုယ်/ကဏ္ဍ ဘာသာပြန်
  const knLang = langOf(req);
  const localized = localizeRows(rows.rows, knLang, 'knowledge');
  const items = await Promise.all((localized || []).map(async (a) => {
    const files = await query(
      `SELECT id, kind, filename, original_name, mime, size, caption, created_at
       FROM knowledge_files WHERE knowledge_id = $1 ORDER BY id ASC`,
      [a.id]
    );
    return { ...a, files: (files.rows || []).map(({ data, ...rest }) => ({ ...rest, url: `/uploads/${rest.kind}/${rest.filename}` })) };
  }));
  res.json({ items });
});

// Knowledge article ဖတ်ရှုမှု ရေတွက်ခြင်း — frontend က ဆောင်းပါး ဖွင့်သည့်အခါ fire-and-forget ခေါ်သည်
// (bot မရေတွက် · IP တစ်ခု ၂၄ နာရီ ၁ ကြိမ်သာ — property view ပုံစံ)
router.post('/knowledge/:id/view', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  const row = await q1('SELECT id, views FROM knowledge WHERE id = $1', [id]);
  if (!row) return res.status(404).json({ error: 'Article not found' });
  await countKnowledgeView(id, req); // fire-and-forget မလို — light + fast · errors ကို internally ကိုင်တွယ်ပြီးသား
  const fresh = await q1('SELECT views FROM knowledge WHERE id = $1', [id]);
  res.json({ ok: true, views: fresh?.views ?? row.views });
});

// ---------------- PUBLIC PROPERTIES LIST ----------------

// 📊 Listing facets — `SELECT DISTINCT township/region/ward/region×township` ၄ ခုသည်
// **request ၏ filter များနှင့် မသက်ဆိုင်ဘဲ** (`is_active=true AND status='available'` သာ)၊
// ပြောင်းလဲမှုလည်း ရှားသည် — သို့သော် ယခင် code က ခေါ်တိုင်း ပြန်တွက်ခဲ့သည်
// (မြေပုံအတွက် `limit=500` ခေါ်ချက်တွင်ပါ အသုံးမပြုဘဲ)။ → 60s TTL memo ဖြင့်
// process တစ်ခုလျှင် ၆၀ စက္ကန့်တစ်ကြိမ်သာ တွက်သည် (listing တစ်ခုလျှင် query ၁၂ ခု → ၄ ခု)။
const FACET_TTL_MS = 60 * 1000;

// 🗺 မြေပုံ view (`view=map`) — SiteMap ၏ marker/popup အတွက် **လိုသော ကော်လံများသာ**
// ယခင် — မြေပုံသည် စာရင်း query ကိုပင် `limit=500` ဖြင့် ခေါ်ခဲ့သဖြင့် မြေပုံ ကြည့်သူတိုင်း
//   (၁) description · polygon · tags · address · area_* · payment_plan … အပါ ကော်လံ ၄၁ ခု × ၅၀၀ တန်း
//   (၂) တန်းတိုင်း correlated subquery ၃ ခု (photos · cover_pos · cover_zoom)
//   (၃) COUNT + facet ၄ ခု
// ကို တစ်ခါတည်း ပေးခဲ့ရသည် — SiteMap က title · ဈေး · နေရာ · ဓာတ်ပုံ · ကိုဩဒိနိတ်သာ သုံးသည်။
// ယခု — marker အတွက် လိုသည့် ကော်လံများသာ (ဘာသာပြန်ရန် i18n ပါ) · COUNT/facet မလုပ် ·
// ၃၀ စက္ကန့် cache (anonymous သာ · URL key → filter တူသူများ query မထပ်)။
const MAP_VIEW_TTL_MS = 30 * 1000;
const mapViewCache = shortCache(MAP_VIEW_TTL_MS, 'properties-map');
const MAP_COLS = `p.id, p.code, p.title, p.purpose, p.type, p.price, p.rent_price, p.currency,
       p.latitude, p.longitude, p.township, p.region, p.ward_village, p.i18n,
       (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
       ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom`;

// cache ကို မြေပုံ view တွင်သာ ခံသည် — စာရင်း view ၏ freshness ကို မထိ
// (admin က အိမ်ခြံမြေ အသစ်ထည့်လျှင် စာရင်းတွင် ချက်ချင်း ပေါ်ရမည် · မြေပုံက marker အကူသာ)
const cacheMapViewOnly = (req, res, next) => (req.query.view === 'map' ? mapViewCache(req, res, next) : next());

// ⚠️ ဤနေရာတွင် `shortCache(…, 'properties')` မ ထည့်ရ — ၎င်းက စာရင်း view ကိုပါ ၃၀ စက္ကန့်
// cache လုပ်သဖြင့် admin က အိမ်ခြံမြေ အသစ်ထည့်လျှင် “Refresh နှိပ်မှ ပေါ်တာ” ဖြစ်သည်
// (test/public-map-view.test.js ⑦ — စာရင်း view ကို cache မ ခံရ)။
router.get('/properties', cacheMapViewOnly, async (req, res) => {
  const { q, type, purpose, township, region, ward, land_type, doc_type, min_price, max_price, featured, exclude_featured, ids, project_status, sort = 'created_at', dir = 'desc', limit = 12, page = 1 } = req.query;
  const where = ["p.is_active = true", "p.status = 'available'"];
  const params = [];
  // ⚖️ Compare page — ?ids=1,2,3 → ဤ id များသာ (နှိုင်းယှဉ်ရန် · active+available အတိုင်း)
  if (ids) {
    const idList = String(ids).split(',').map((s) => parseInt(s, 10)).filter((n) => Number.isInteger(n) && n > 0).slice(0, 20);
    if (idList.length) { where.push(`p.id = ANY($${params.length + 1}::int[])`); params.push(idList); }
  }
  if (q) {
    where.push(`(p.title ILIKE $${params.length+1} OR p.code ILIKE $${params.length+1} OR p.region ILIKE $${params.length+1} OR p.township ILIKE $${params.length+1} OR p.ward_village ILIKE $${params.length+1} OR p.address ILIKE $${params.length+1}
      OR p.description ILIKE $${params.length+1} OR EXISTS (SELECT 1 FROM unnest(p.tags) t WHERE t ILIKE $${params.length+1}))`);
    params.push(`%${q}%`);
  }
  if (type) { where.push(`p.type = $${params.length+1}`); params.push(type); }
  if (purpose) { where.push(`p.purpose = $${params.length+1}`); params.push(purpose); }
  if (land_type) { where.push(`p.land_type = $${params.length+1}`); params.push(land_type); }
  if (doc_type) { where.push(`p.doc_type = $${params.length+1}`); params.push(doc_type); }
  if (township) { where.push(`p.township ILIKE $${params.length+1}`); params.push(`%${township}%`); }
  if (region) { where.push(`p.region ILIKE $${params.length+1}`); params.push(`%${region}%`); }
  if (ward) { where.push(`p.ward_village ILIKE $${params.length+1}`); params.push(`%${ward}%`); }
  // 🆕 New Projects — project_status=pre_sale|under_construction|completed filter
  if (project_status) { where.push(`p.project_status = $${params.length+1}`); params.push(project_status); }
  if (min_price) { where.push(`(COALESCE(p.price,0) >= $${params.length+1})`); params.push(parseFloat(min_price)); }
  if (max_price) { where.push(`(COALESCE(p.price,0) <= $${params.length+1})`); params.push(parseFloat(max_price)); }
  // ⭐ ထိပ်တန်း (Featured) — `featured=1` → သက်ဝင်နေသော စာရင်းများသာ · `exclude_featured=1` →
  // သီးခြား "ထိပ်တန်း စာရင်းများ" strip တွင် ပြထားသောကြောင့် ပင်မ grid ထဲ ထပ်မပြ (dup ရှောင်)
  if (featured === '1') {
    where.push(`(p.featured_until IS NOT NULL AND p.featured_until > now())`);
  }
  if (exclude_featured === '1') {
    where.push(`(p.featured_until IS NULL OR p.featured_until <= now())`);
  }
  const lim = Math.min(parseInt(limit, 10) || 12, 500);
  const off = (Math.max(parseInt(page, 10) || 1, 1) - 1) * lim;
  // ids ဖြင့် ရှာလျှင် count/township/region ဆိုင်ရာ facets မလို — မြင်သာစေရန် flag သာ
  if (ids) { params.limitHint = lim; }

  // 🗺 `view=map` — marker ဆွဲရန် လိုသော ကော်လံများသာ · **query တစ်ခုတည်း**
  // (COUNT နှင့် facet ၄ ခု မလုပ် — SiteMap သည် `items` ကိုသာ သုံးသည်)
  // ⚡ featured (featured_until > now()) အစုကို ရှေးဦး၊ ကျန်ကို created_at/price အစဉ် — query ၂ ခု ခွဲသည်
  // ယခင် `ORDER BY (featured_until IS NOT NULL AND featured_until > now()) DESC` သည် volatile
  // expression ဖြစ်သဖြင့် index ကို sort အတွက် သုံးခွင့် မပြုခဲ့ ⇒ row များလာလျှင် တန်းတိုင်း sort
  // (100k row bench: 57 ms)။ ယခု — အစုနှစ်ခုကို သီးခြား ဆွဲပြီး **ရလဒ် အစဉ် မ ပြောင်းဘဲ** ပေါင်း
  // သဖြင့် `idx_properties_list (is_active, status, created_at DESC)` ကို planner သုံးနိုင်သည်။
  const orderCol = sort === 'price' ? 'p.price' : 'p.created_at';
  const orderDir = dir === 'asc' ? 'ASC' : 'DESC';
  const splitFeatured = featured !== '1' && exclude_featured !== '1';
  const FEAT = ' AND p.featured_until IS NOT NULL AND p.featured_until > now()';
  const NON_FEAT = ' AND (p.featured_until IS NULL OR p.featured_until <= now())';
  const LIST_COLS = `p.id, p.code, p.title, p.type, p.status, p.purpose, p.price, p.rent_price, p.currency,
         p.land_type, p.doc_type,
         p.area_value, p.area_unit, p.dim_length, p.dim_width, p.area_computed, p.area_computed_unit, p.township, p.region, p.address, p.ward_village,
         p.description, p.bedrooms, p.bathrooms, p.floors, p.facing, p.latitude, p.longitude, p.polygon,
         p.polygon_area_acres, p.polygon_area_sqft,         p.tags, p.views, p.updated_at, p.created_at, p.project_status, p.payment_plan,
         p.featured_until, p.i18n,
         (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
         ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom`;
  const pageRows = async (cols, limit, offset) => {
    const sql = (extra, l, o) => `SELECT ${cols} FROM properties p WHERE ${where.join(' AND ')}${extra}
       ORDER BY ${orderCol} ${orderDir}, p.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    if (!splitFeatured) return (await query(sql('', limit, offset), [...params, limit, offset])).rows;
    const need = offset + limit;
    const [feat, rest] = await Promise.all([
      query(sql(FEAT, need, 0), [...params, need, 0]),
      query(sql(NON_FEAT, need, 0), [...params, need, 0]),
    ]);
    return [...feat.rows, ...rest.rows].slice(offset, offset + limit);
  };

  if (req.query.view === 'map') {
    const mapRows = await pageRows(MAP_COLS, lim, off);
    return res.json({ total: mapRows.length, items: localizeRows(mapRows, langOf(req), 'properties') });
  }

  // round-trip နှေးခြင်းကို လျှော့ရန် — query ၅ ခုလုံး parallel (Promise.all) ပြေးသည်
  // (အရင်က count → rows → townships → regions → wardRows ဆင့်ပြေးလို့ listing တစ်ခုတည်းက 5× ကြာခဲ့သည်)
  const [count, rows, townships, regions, wardRows, regionTownshipRows] = await Promise.all([
    q1(`SELECT COUNT(*)::int AS n FROM properties p WHERE ${where.join(' AND ')}`, params),
    pageRows(LIST_COLS, lim, off).then((r) => ({ rows: r })),
    // ရှိပြီးသား အိမ်ခြံမြေဒေတာ + Administration မှ စီမံထားသော စာရင်း နှစ်မျိုးလုံး (ကြိုထည့်ထားသော မြို့နယ်များ မပေါ်ဘဲ မနေစေရန်)
    memoQuery('facets:townships', FACET_TTL_MS, () => query(
      `SELECT DISTINCT township FROM (
         SELECT township FROM properties WHERE is_active=true AND township <> '' AND status='available'
         UNION
         SELECT township FROM locations WHERE township <> ''
       ) t ORDER BY township`)),
    memoQuery('facets:regions', FACET_TTL_MS, () => query(
      `SELECT DISTINCT region FROM (
         SELECT region FROM properties WHERE is_active=true AND region IS NOT NULL AND region <> '' AND status='available'
         UNION
         SELECT region FROM locations WHERE region <> ''
       ) t ORDER BY region`)),
    // ရပ်ကွက်/ကျေးရွာ — flat list + မြို့နယ် → ရပ်ကွက်စာရင်း (မြို့နယ်ရွေးထားလျှင် သက်ဆိုင်ရာ ရပ်ကွက်များသာ ပြရန်)
    memoQuery('facets:wards', FACET_TTL_MS, () => query(
      `SELECT township, ward_village FROM (
         SELECT township, ward_village FROM properties WHERE is_active=true AND status='available' AND ward_village IS NOT NULL AND ward_village <> ''
         UNION
         SELECT township, ward FROM locations WHERE ward IS NOT NULL AND ward <> ''
       ) t ORDER BY township, ward_village`)),
    // ဒေသ → မြို့နယ်စာရင်း (Website မှာ တိုင်းရွေးရင် သက်ဆိုင်ရာ မြို့နယ်များသာ ပြရန် — cascade filter)
    memoQuery('facets:region-township', FACET_TTL_MS, () => query(
      `SELECT region, township FROM (
         SELECT region, township FROM properties WHERE is_active=true AND status='available'
           AND region IS NOT NULL AND region <> '' AND township IS NOT NULL AND township <> ''
         UNION
         SELECT region, township FROM locations WHERE region IS NOT NULL AND region <> '' AND township IS NOT NULL AND township <> ''
       ) t ORDER BY region, township`)),
  ]);
  const allWards = [];
  const wardByTownship = {};
  for (const r of wardRows.rows) {
    const w = r.ward_village;
    if (!allWards.includes(w)) allWards.push(w);
    if (r.township) {
      (wardByTownship[r.township] = wardByTownship[r.township] || []).push(w);
    }
  }
  const townshipByRegion = {};
  for (const r of regionTownshipRows.rows) {
    if (r.region) {
      (townshipByRegion[r.region] = townshipByRegion[r.region] || []).push(r.township);
    }
  }
  res.json({
    total: count.n, items: localizeRows(rows.rows, langOf(req), 'properties'),
    townships: townships.rows.map((r) => r.township), regions: regions.rows.map((r) => r.region),
    wards: allWards, wardByTownship, townshipByRegion,
  });
});

// ---------------- PUBLIC AI SEARCH (Website AI Chat) ----------------
// မြန်မာလို ရိုက်ရုံနဲ့ အိမ်ခြံမြေ ရှာပေးသည် — rule-based parser (အခမဲ့/အကန့်အသတ်မဲ့)
// 🤖 Gemini — **နောက်ဆုံးအဆင့်တွင်သာ** (searchSiteContent ၏ AI step) · rule-based အဖြေမရှိမှသာ ခေါ်သောကြောင့်
//    public traffic အများစုက ဈေးမကုန်ပါ · rate limit + မေးခွန်း cache (chatRag.js) + context မရှိလျှင် မခေါ်
const aiSearchLimit = rateLimit({ windowMs: 60 * 1000, max: 20, keyPrefix: 'aisearch', message: 'ရှာဖွေမှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

// ============ Website အကြောင်းအရာ ရှာဖွေမှု (AI Chat — content answers) ============
// AI ဖြစ်သည့်အတွက် property သာမက — အသိပညာဆောင်းပါး၊ ကြော်ငြာ၊ ဆက်သွယ်ရန်၊
// ကုမ္ပဏီအကြောင်း စသည်တို့ကိုပါ မေးနိုင်သည် — rule-based ဖြင့် အခမဲ့ ဖြေပေးသည်
function excerptText(s, n = 140) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n).trimEnd() + '…' : t;
}
function queryTokens(q) {
  return String(q || '').split(/[\s၊။,!?"']+/).filter((x) => x.length >= 2);
}
// public-safe ဆက်တင်များသာ (secrets မပါ)
async function loadPublicInfo() {
  const { rows } = await query(
    `SELECT key, value FROM settings WHERE key = ANY($1::text[])`,
    [['company_name', 'tagline', 'about', 'phone', 'phone2', 'email', 'address', 'whatsapp', 'viber', 'telegram', 'facebook', 'website']]
  );
  const s = {};
  for (const r of rows) s[r.key] = r.value;
  return s;
}

// 🏷 အိမ်ခြံမြေများတွင် တကယ် အသုံးပြုနေသော tag များ (အက္ခရာ အစီအစဉ်) — AI Chat အဖြေထဲ
//    ဖော်ပြသည့် tag တိုင်း နှိပ်လို့ရရန် (client က /api/public/tags မှ ထို စာရင်းကို ယူသည်)
//    ⚠️ DB မရ/မဖြစ်လျှင် [] — အဖြေက fallback စာသားသို့ ပြန်ကျသည် (bot အလုပ်ရပ် မဖြစ်ရ)
async function loadTagNames(limit = 12) {
  try {
    const { rows } = await query(
      `SELECT DISTINCT unnest(tags) AS tag FROM properties
       WHERE is_active = true AND tags IS NOT NULL AND array_length(tags, 1) > 0
       ORDER BY tag LIMIT $1`, [limit]);
    return rows.map((r) => r.tag);
  } catch { return []; }
}

async function searchSiteContent(q, propertyIntent = false, opts = {}) {
  const out = { answer: null, articles: [], announcements: [] };

  // 0) နှုတ်ဆက်ခြင်း — FAQ/feature ထက် ဦးစားပေး ("hello" article body ကြောင့် မပျက်စေရ)
  if (/^\s*(မင်္ဂလာ|ဟိုင်း|hello|hi\b|ကျေးဇူး|thanks|thank)/.test(q.trim())) {
    out.answer = '👋 မင်္ဂလာပါ! အိမ်ခြံမြေ ရှာဖွေမှု၊ ကုမ္ပဏီ အကြောင်း၊ ဆက်သွယ်ရန် — ဘာမဆို မေးနိုင်ပါတယ်။';
    return out;
  }

  // 1) Admin FAQ — ထည့်ထားသော မေးခွန်း/စာလုံးများနှင့် အကောင်းဆုံး ကိုက်ညီမှုကို ရှာပြီး တိုက်ရိုက် အဖြေ
  //    (FAQ က priority အမြင့်ဆုံး — Admin က ထိန်းချုပ်ထားသော အဖြေများကို ဦးစားပေး)
  try {
    const faqs = await query(
      `SELECT id, question, keywords, answer FROM chatbot_faqs WHERE active = true ORDER BY sort_order ASC, id ASC`);
    if (faqs.rows.length) {
      const tokens = queryTokens(q);
      let best = null, bestScore = 0;
      for (const f of faqs.rows) {
        const hay = `${f.question} ${f.keywords || ''}`.toLowerCase();
        let score = 0;
        for (const tok of tokens) if (hay.includes(tok.toLowerCase())) score++;
        if (score > bestScore) { bestScore = score; best = f; }
      }
      if (best && bestScore > 0) {
        out.answer = `❓ ${best.question}\n\n${best.answer}`;
        out.matchedFaqId = best.id; // 📚 learning log — ဘယ် FAQ က ဖြေသလဲ
        return out;
      }
    }
  } catch { /* optional */ }

  // 1) ဆက်သွယ်ရန် — ဖုန်း/လိပ်စာ/email/contact
  //    "ဘယ်မှာ" ကို property-related context မှာသာ သုံး ("အစားအစာ ဘယ်မှာ" မပါ)
  const contactKeywords = /ဖုန်း|ဆက်သွယ်|လိပ်စာ|email|address|phone|contact|ဘယ်လိုဆက်သွယ်/;
  const whereLocation = /ဘယ်မှာ.*(ရှိ|တည်|ဆက်)|ရုံး.*ဘယ်မှာ|office.*ဘယ်မှာ/;
  if (contactKeywords.test(q) || whereLocation.test(q)) {
    const s = await loadPublicInfo();
    const lines = [];
    if (s.company_name) lines.push(`🏢 ${s.company_name}`);
    if (s.phone) lines.push(`📞 ${s.phone}`);
    if (s.phone2) lines.push(`📞 ${s.phone2}`);
    if (s.email) lines.push(`✉️ ${s.email}`);
    if (s.address) lines.push(`📍 ${s.address}`);
    if (s.whatsapp) lines.push(`💬 WhatsApp: ${s.whatsapp}`);
    if (s.viber) lines.push(`💬 Viber: ${s.viber}`);
    if (s.telegram) lines.push(`💬 Telegram: ${s.telegram}`);
    if (s.facebook) lines.push(`👍 Facebook: ${s.facebook}`);
    out.answer = lines.length > 1
      ? `📞 ${q.includes('ဖုန်း') ? 'ဖုန်းနံပါတ်' : 'ဆက်သွယ်ရန် အချက်အလက်'}:\n${lines.join('\n')}`
      : '📞 ဆက်သွယ်ရန် အချက်အလက် မရရှိနိုင်သေးပါ — မကြာမီ ထည့်သွင်းပေးပါမည်';
    return out; // တိုက်ရိုက် အဖြေ ရှိပြီးသား — ဆောင်းပါး မရော
  }

  // 2) ကုမ္ပဏီ/အကြောင်း — about/tagline ("အကြောင်း" တစ်လုံးတည်းနဲ့ မဖြစ်စေရန်
  //    company-ညွှန်သော စကားလုံး ပါမှသာ — "အခွန် အကြောင်း" ကို ကုမ္ပဏီအဖြေ မပေးရ)
  if (!out.answer && /(umtk|ကုမ္ပဏီ|company|about|ဝန်ဆောင်မှု|အကျိုးဆောင်|ဘာတွေလုပ်ကိုင်|ဘာတွေလုပ်ပါ)/i.test(q)) {
    const s = await loadPublicInfo();
    const story = s.about || s.tagline || '';
    out.answer = story
      ? `🏢 ${s.company_name || 'UMTK Real Estate'} — ${excerptText(story, 220)}`
      : '🏢 အကြောင်း အချက်အလက် မရရှိနိုင်သေးပါ — မကြာမီ ထည့်သွင်းပေးပါမည်';
    return out;
  }

  // 2.5) Built-in Feature Explanations — software feature အကြောင်း မေးရင် ဖြေပေး
  //     Admin FAQ ထက် priority နည်း — FAQ မရှိမှသာ built-in ကို သုံး
  const FEATURE_EXPLANATIONS = [
    { keywords: ['price.badge', 'price badge', 'ဈေး.*badge', '📊', 'ဈေးနှိုင်းယှဉ်', 'price.compare', 'price compare', 'ဈေး.*ပျမ်းမျှ', 'ဈေး.*သက်သာ', 'ဈေး.*မြင့်'],
      answer: '📊 Price Badge ဆိုတာ — ဒီအိမ်ခြံမြေရဲ့ဈေးက တခြားတူညီတဲ့အိမ်ခြံမြေတွေနဲ့ နှိုင်းယှဉ်ပြီး ဘယ်လောက် မျှတလဲ ပြပေးတာပါ။\n\n🟢 သက်သာပါတယ် = ပျမ်းမျှထက် ဈေးပေါတယ် (ကောင်းတယ်!)\n🟡 ညီပါတယ် = ပျမ်းမျှနဲ့ ဈေးတူတယ်\n🔴 မြင့်ပါတယ် = ပျမ်းမျှထက် ဈေးမြင့်တယ်\n\nရပ်ကွက်တူ + typeတူ ရှိတဲ့ အိမ်ခြံမြေတွေနဲ့ပဲ ယှဉ်ပါတယ် — မတူတဲ့နေရာက ဈေးတွေနဲ့ မယှဉ်ပါဘူး။' },
    { keywords: ['lead.attribution', 'lead attribution', 'စွမ်းဆောင်ရည်', 'lead', 'ကြည့်ရှုမှု', 'unique.visitor', 'unique visitor', 'ထူးခြားသော.*ကြည့်', 'ထူးခြား.*visitor', 'conversion', 'ကြည့်.*မေး.*အချိုး'],
      answer: '📈 Lead Attribution ဆိုတာ — ဒီအိမ်ခြံမြေကို ဘယ်လောက်ကြည့်ခံရလဲ၊ ဘယ်နှစ်ယောက်မေးလဲ၊ ဖြစ်သွားလဲ ခြေရာခံပေးတာပါ။\n\n• စုစုပေါင်း ကြည့်ရှုမှု = ဘယ်နှစ်ခါ page ဖွင့်လဲ\n• ထူးခြားသော ကြည့်ရှုသူ = IP dedup — တစ်ယောက်ချင်းစီ (၂၄ နာရီအတွင်း)\n• မေးမြန်းမှု = WhatsApp/Viber/Telegram/Email inquiry\n• ကြည့်→မေး အချိုး = conversion rate\n\nဘယ် marketing channel က ပိုထိရောက်လဲ သိနိုင်ပါတယ်။' },
    { keywords: ['spec.card', 'spec card', 'spec card grid', 'အသေးစိတ်.*card', 'အိပ်ခန်း.*အနံ', 'အလျားအနံ', 'မျက်နှာစာ', 'စာရွက်စာတမ်း.*card'],
      answer: '📋 Spec Cards ဆိုတာ — အိမ်ခြံမြေရဲ့ အသေးစိတ် အချက်အလက်တွေကို card ပုံစံနဲ့ ပြပေးတာပါ။\n\n🛏 အိပ်ခန်း · 🛁 ရေချိုးခန်း · 🏢 အထပ်\n🧭 မျက်နှာမူ · 📐 အလျားအနံ · 📏 မျက်နှာစာ\n📄 စာရွက်စာတမ်း · 🗺 မြေပုံဧရိယာ\n\nField တစ်ခုချင်းစီ ဗလာဖြစ်ရင် မပေါ်ဘဲ ရှောင်ထားပါတယ်။' },
    { keywords: ['mortgage', 'ချေးငွေ', 'အရစ်ကျ', 'တွက်စက်', 'loan', 'installment', 'monthly.payment'],
      answer: '🧮 ချေးငွေ/အရစ်ကျ တွက်စက် ဆိုတာ — အိမ်ခြံမြေဈေးကို ဘဏ်ချေးငွေနဲ့ ဝယ်ရင် လစဉ် ဘယ်လောက်ဆပ်ရမလဲ ခန့်မှန်းပေးတာပါ။\n\n• ငွေသွင်း (%) — ပထမဆုံး ဘယ်လောက်ထည့်မလဲ\n• သက်တမ်း (နှစ်) — ဘယ်နှစ်နှစ် ဆပ်မလဲ\n• အတိုးနှုန်း (%/နှစ်) — ဘဏ်အတိုးနှုန်း\n\nခန့်မှန်းချက်သာဖြစ်ပြီး တကယ့်ဘဏ်ချေးငွေနဲ့ ကွာခြားနိုင်ပါတယ်။' },
    { keywords: ['ad.performance', 'ad performance', 'ad perf', 'ကြော်ငြာ.*စွမ်းဆောင်ရည်', 'ကြော်ငြာ.*performance', 'ဘယ်ကြော်ငြာ', 'ad.*track'],
      answer: '📊 Ad Performance ဆိုတာ — ဘယ်ကြော်ငြာက ဖောက်သည်မေးလာစေလဲ ခြေရာခံပေးတာပါ။\n\n• ဖုန်းနံပါတ် တိုက်ဆိုင်မှု — inquiry ထဲက ဖုန်းနံပါတ်ကို client/transaction နဲ့ တိုက်စစ်\n• ကြော်ငြာ website — Facebook, Google, WhatsApp...\n• Agent name — ဘယ် agent က ကြော်ငြာထားလဲ\n\nFacebook Ad က ပိုထိရောက်ရင် budget ကို အဲ့ဘက် ပိုချထားနိုင်ပါတယ်။' },
    // 🏷 Tags — `answer` က fallback သာ · တကယ့် အဖြေကို အောက်တွင် DB tag စာရင်းဖြင့် တည်ဆောက်သည်
    //    (tagsAnswer.js) — “နှိပ်လို့ရတယ်” ဆိုသည့် tag တိုင်း တကယ် ရှိရမည်
    { key: 'tags', keywords: ['tag', 'tags', 'tag.*search', 'tag.*chip', '🏷', 'label.*search'],
      answer: '🏷 Tags ဆိုတာ — အိမ်ခြံမြေရဲ့ အထူးလက္ခဏာတွေကို မှတ်သားထားတာပါ။\n\nAI Chat Bot မှာ tag chip တွေကို နှိပ်ပြီး ရှာလို့ရပါတယ်။' },
    { keywords: ['polygon', 'မြေပုံ', 'map', 'မြေပုံပေါ်', 'ဧရိယာ.*တွက်', 'area.*compute', 'polygon.*area'],
      answer: '🗺 မြေပုံ ဆိုတာ — အိမ်ခြံမြေ မြေပုံပေါ်မှာ ခြံကွက်ကို ဆွဲပြီး ဧရိယာကို အလိုအလျောက် တွက်ပေးတာပါ။\n\n• Admin Panel → မြေပုံ tab မှာ ခြံကွက်ဆွဲလို့ရပါတယ်\n• ဧရိယာကို acres/ sqft/ sqm နဲ့ ပြပေးပါတယ်\n• Website မှာ visitor တွေကို မြေပုံပေါ်မှာ ကြည့်ခိုင်းလို့ရပါတယ်' },
    { keywords: ['view', 'views', 'ကြည့်ရှု', 'visitor', 'visitor.*track', 'unique.*visitor', 'IP.*hash'],
      answer: '👁 View Tracking ဆိုတာ — အိမ်ခြံမြေ page ကို ဘယ်နှစ်ခါ ကြည့်လဲ ရေတွက်ပေးတာပါ။\n\n• Bot တွေကို ဖယ်ပေးတယ် (Googlebot, Facebook...)\n• IP hash နဲ့ တစ်ယောက်ချင်းစီ ခွဲခြမ်းတယ် (privacy ကောင်း)\n• ၂၄ နာရီအတွင်း ပြန်ကြည့်ရင် count မတိုးဘူး\n• ၃၀ ရက်ကျော် log တွေကို auto-cleanup လုပ်ပေးတယ်' },
    { keywords: ['compare', 'ဈေးနှိုင်း', 'price.*compare', 'ဈေး.*နှိုင်းယှဉ်', 'market.*rate', 'ဈေးကွက်'],
      answer: '⚖️ Price Compare ဆိုတာ — ဒီအိမ်ခြံမြေရဲ့ဈေးကို တခြားတူညီတဲ့အိမ်ခြံမြေတွေနဲ့ နှိုင်းယှဉ်ပေးတာပါ။\n\nရပ်ကွက်တူ + typeတူ ရှိတဲ့ အိမ်ခြံမြေတွေနဲ့ပဲ ယှဉ်ပါတယ် — မတူတဲ့နေရာက ဈေးတွေနဲ့ မယှဉ်ဘူး။ ဒါကြောင့် တိကျပါတယ်။' },
    { keywords: ['confirm.*modal', 'confirm modal', 'အတည်ပြု', 'confirm.*save', 'သိမ်းမည်.*confirm'],
      answer: '✅ Confirm Modal ဆိုတာ — အိမ်ခြံမြေ ထည့်/ပြင်တဲ့အခါ သိမ်းခါနီးမှာ ထည့်ထားတဲ့ data အကုန်ကို card view နဲ့ ပြပြီး Confirm လုပ်ခိုင်းတာပါ။\n\n• Enter နှိပ်ရုံနဲ့ သိမ်းမသွားတော့ဘူး\n• ဖောင်ဖြည့်ထားတာ မှန်လား ပြန်စစ်လို့ရတယ်\n• ပြန်ပြင်ချင်ရင် ပြန်ပြင်လို့ရတယ်' },
    { keywords: ['dark.mode', 'dark mode', 'မှောင်ဘက်', 'mode.*dark', 'theme.*dark', 'အမှောင်'],
      answer: '🌙 Dark Mode ဆိုတာ — Website ကို မှောင်ညိတဲ့ ပုံစံနဲ့ ပြောင်းလို့ရတာပါ။\n\n• ထိပ်ပိုင်း ညာဘက်ထောင့်က 🌙 icon ကို နှိပ်ပြီး ပြောင်းလို့ရပါတယ်\n• Browser ရဲ့ dark mode setting ကိုလည်း အလိုအလျောက် လိုက်ပါတယ်\n• Dark mode မှာလည်း စာတွေ ပြတ်သားစွာ မြင်ရပါတယ်' },
  ];

  if (!out.answer) {
    const qLower = q.toLowerCase();
    for (const feat of FEATURE_EXPLANATIONS) {
      const matched = feat.keywords.some((kw) => {
        try { return new RegExp(kw, 'i').test(qLower) || qLower.includes(kw.toLowerCase()); } catch { return qLower.includes(kw.toLowerCase()); }
      });
      if (matched) {
        // 🏷 Tags အဖြေတွင် တကယ် ရှိသော tag များကို ဖော်ပြသည် (နှိပ်လို့ရသော chip များနှင့် ကိုက်ညီစေရ)
        out.answer = feat.key === 'tags' ? tagsAnswerText(await loadTagNames()) : feat.answer;
        out.featureAnswer = true;
        break;
      }
    }
  }

  // 4.5) 🤖 AI step (last resort) — **propertyIntent early-return မတိုင်မီ** ထားရမယ်
  //      (2026-10-06 live test တွင် တွေ့သော bug — rule-based parser က
  //       "ငှားရန် လျှောက်ဆိုင်တဲ့အခါ ဘယ်ဒေတာတွေကြည့်ရမလဲ" ကို filter အဖြစ် တွယ်သောအခါ
  //       AI step ကျော်သွားပြီး ဘာမှ မဖြေခဲ့ပါ)
  //      · ရလဒ် (rows) ရှိပြီးဆိုလျှင် အိမ်စာရင်းကိုသာ ပြတင်ခတ် (AI မခေါ် — ကုန်စရိတ်)
  //      · ရလဒ် ၀ ခု / မသိတဲ့မေးခွန်း → AI ဖြင့် ရှင်းပြပေး
  //      · သင့် site အချက်အလက် (FAQ · ဆောင်းပါး · ကြော်ငြာ · ကုန်စရိတ် · site အကျဉ်း) ကို context အဖြစ် ပေးပို့
  //      · provider chain — Groq → OpenRouter → Gemini (aiProviders.js) · တစ်ခုမရသေးလျှင် နောက်တစ်ခုသို့ အလိုအလျောက်
  //      · key မရှိ/အချိန်ကုန်/context မရှိ → null → အောက်က နဂရိတ် "မသိ" အဖြေပြန်သည် (feature အလုံး ဆက်လက်အလုပ်လုပ်)
  if (!out.answer && !out.articles.length && !out.announcements.length
    && !(propertyIntent && opts.hasResults)) {
    try {
      const ai = await askBot(q, { lang: opts.lang || 'my' });
      if (ai && ai.answer) {
        out.answer = ai.answer;
        out.aiAnswer = true;
        out.aiProvider = ai.provider;   // ဘယ် provider က ဖြေတာ (log/monitor အတွက်)
      }
    } catch { /* AI step မအလုပ်လုပ်ရင် rule-based အဖြေပြန်ပါသည် */ }
  }

  // property ရည်ရွယ်ချက် ရှင်းရှင်း ရှိလျှင် (အမျိုးအစား/မြို့နယ်/ဈေး …) — ဆောင်းပါး/ကြေညာချက် မရော (အိမ်ခြံမြေ ရလဒ်သာ)
  if (propertyIntent) return out;

  // 3) အသိပညာ ဆောင်းပါးများ — title/body တွင် မေးခွန်း စာလုံးများ ပါမှု အလိုက် ရှာ
  try {
    const arts = await query(
      `SELECT id, title, category, body FROM knowledge WHERE active = true ORDER BY pinned DESC, id DESC`);
    const tokens = queryTokens(q);
    const matched = [];
    for (const a of arts.rows) {
      const hay = `${a.title} ${a.body || ''}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) if (hay.includes(tok.toLowerCase())) score++;
      if (score > 0) matched.push({ a, score });
    }
    matched.sort((x, y) => y.score - x.score || y.a.id - x.a.id);
    out.articles = matched.slice(0, 3).map((m) => ({
      id: m.a.id, title: m.a.title, category: m.a.category || '', excerpt: excerptText(m.a.body, 130),
    }));
  } catch { /* optional */ }

  // 4) ကြော်ငြာ/ကြေညာချက်များ
  try {
    // link/placement ပါ ပို့သည် — AI Chat တွင် ကြော်ငြာ ကတ်ကို နှိပ်လို့ရအောင်
    // (ဖောက်သည် တိုင်ချက် ၂၀၂၆-၁၀-၁၂ — "ကြေညာချက် ကတ်ကို Click လုပ်လို့မရ")
    const anns = await query(`SELECT id, title, message, link, placement FROM announcements WHERE active = true ORDER BY id DESC`);
    const tokens = queryTokens(q);
    const matched = [];
    for (const a of anns.rows) {
      const hay = `${a.title} ${a.message || ''}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) if (hay.includes(tok.toLowerCase())) score++;
      if (score > 0) matched.push({ a, score });
    }
    matched.sort((x, y) => y.score - x.score || y.a.id - x.a.id);
    out.announcements = matched.slice(0, 2).map((m) => ({
      id: m.a.id, title: m.a.title, message: excerptText(m.a.message, 120),
      link: m.a.link || '', placement: m.a.placement || '',
    }));
  } catch { /* optional */ }

  // 5) မသိတဲ့မေးခွန်း — modern fallback with suggestions
  if (!out.answer && !out.articles.length && !out.announcements.length) {
    out.answer = '🤖 ဒီမေးခွန်းကို ဖြေဖို့ ကျွန်တော့်မှာ အဖြေ မရှိသေးပါ။ ဒါပေမယ့် အောက်ပါ အကြောင်းအရာတွေကို မေးနိုင်ပါတယ် —';
    out.suggestions = [
      '🏢 ကုမ္ပဏီအကြောင်း',
      '📞 ဆက်သွယ်ရန်',
      '🏷 Tags ဆိုတာဘာလဲ',
      '📊 Price badge ဆိုတာဘာလဲ',
      '🧮 ချေးငွေ/အရစ်ကျ တွက်စက်',
      'မြေကွက် ရန်ကုန်',
    ];
  }

  return out;
}

router.post('/ai/search', aiSearchLimit, async (req, res) => {
  try {
    const raw = String(req.body.query || '').trim();
    if (!raw) return res.json({ query: raw, count: 0, items: [] });
    const { q, filters } = parseAiQuery(raw);

    // မြို့နယ်/ဒေသ — locations + properties မှ နာမည်များနှင့် ကိုက်ညီမှု ရှာ
    const [locRows, propRows] = await Promise.all([
      query(`SELECT DISTINCT township, region FROM locations WHERE township <> '' OR region <> ''`),
      query(`SELECT DISTINCT township, region FROM properties WHERE is_active = true AND status = 'available'`),
    ]);
    const names = new Set();
    for (const r of [...locRows.rows, ...propRows.rows]) {
      if (r.township) names.add(r.township);
      if (r.region) names.add(r.region);
    }
    const best = bestNameMatch(q, names);
    if (best) {
      const t = locRows.rows.find((r) => r.township === best);
      const rg = propRows.rows.find((r) => r.region === best);
      if (t) filters.township = best;
      else if (rg && !locRows.rows.some((r) => r.township === best)) filters.region = best;
      else filters.township = best;
    }

    // — DB query — filter ရှိမှသာ property search ပြ (filter မရှိရင် အကုန်ပြမည်)
    const hasFilter = filters.type || filters.purpose || filters.township || filters.region ||
      filters.max_price || filters.min_price || filters.bedrooms || (filters.tags && filters.tags.length);
    let rows = [];
    if (hasFilter) {
    const where = ["p.is_active = true", "p.status = 'available'"];
    const params = [];
    const P = (v) => { params.push(v); return `$${params.length}`; };
    if (filters.type) where.push(`p.type = ${P(filters.type)}`);
    if (filters.purpose) where.push(`p.purpose = ${P(filters.purpose)}`);
    if (filters.township) where.push(`p.township = ${P(filters.township)}`);
    if (filters.region) where.push(`p.region = ${P(filters.region)}`);
    if (filters.max_price) where.push(`(p.price IS NOT NULL AND p.price <= ${P(filters.max_price)})`);
    if (filters.min_price) where.push(`(p.price IS NOT NULL AND p.price >= ${P(filters.min_price)})`);
    if (filters.bedrooms) where.push(`p.bedrooms = ${P(filters.bedrooms)}`);
    if (filters.tags && filters.tags.length) {
      where.push(`p.tags && ${P(filters.tags)}`);
    }
    const qResult = await query(
      `SELECT p.id, p.code, p.title, p.type, p.purpose, p.price, p.rent_price, p.currency,
         p.township, p.region, p.area_value, p.area_unit, p.dim_length, p.dim_width, p.polygon_area_acres, p.bedrooms, p.updated_at, p.i18n,
         (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
         ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom
       FROM properties p WHERE ${where.join(' AND ')} ORDER BY p.updated_at DESC LIMIT 12`, params);
    rows = localizeRows(qResult.rows, langOf(req), 'properties');
    } // end hasFilter
    // — Website အကြောင်းအရာ (အသိပညာ/ကြော်ငြာ/ဆက်သွယ်ရန်) — property နှင့် တွဲ ပြန်
    // property ရည်ရွယ်ချက် (အမျိုးအစား/မြို့နယ်/ဈေး …) ရှိလျှင် ဆောင်းပါး/ကြေညာချက် မရော
    const propertyIntent = hasFilter;
    let content = null;
    try { content = await searchSiteContent(q, propertyIntent, { lang: langOf(req), hasResults: rows.length > 0 }); } catch { content = null; }
    // feature explanation ရှိရင် — property results မပြ (feature question ကို property search နဲ့ ရောမပြ)
    // ဒါပေမယ့် filter ရှိရင် (tags/type/...) — feature explanation + property results နှစ်ခုလုံး ပြ
    const contentHit = content && (content.answer || (content.articles && content.articles.length) || (content.announcements && content.announcements.length));
    const featureAnswer = content && content.featureAnswer;
    const items = (contentHit && !propertyIntent) ? [] : (featureAnswer && !hasFilter) ? [] : rows;

    // 📚 Chatbot learning — မေးခွန်းတိုင်း မှတ်တမ်း (အဆင့် ၁ — conversation logging)
    // answered = FAQ နှင့် ကိုက် / content answer ရှိ / feature explanation ရှိ —
    // မကိုက်လျှင် (property search သာ ရှိ) "မဖြေနိုင်" အဖြစ် မှတ် — Admin panel တွင် ပြမည်
    if (raw.length >= 4 && raw.length <= 500) {
      try {
        await q1(
          `INSERT INTO chatbot_logs (question, matched_faq_id, answered)
           VALUES ($1, $2, $3)`,
          [
            raw.slice(0, 500),
            content?.matchedFaqId || null,
            Boolean(content?.answer || featureAnswer),
          ]
        );
      } catch { /* learning log — fail လုပ်လျှင် search ကို မထိခိုက်စေ */ }
    }

    res.json({ query: raw, filters, count: items.length, items, content });
  } catch (e) {
    return sendServerError(res, e, 'public');
  }
});

// ---------------- PUBLIC CHATBOT FAQ (suggested question chips) ----------------
// Website AI chat widget မှာ "ဘာမေးရမလဲ" အဖြစ် ပြရန် — active FAQ မေးခွန်းများ + Admin သတ်မှတ်ထားသော chips
// ("ဆက်သွယ်ရန်" chip ကို client ဘက်တွင် အမြဲ ပထမဆုံး ထည့်ပေးသည်)
router.get('/chatbot-faqs', shortCache(60 * 1000, 'chatbot-faqs'), async (req, res) => {
  try {
    const rows = await query(
      `SELECT id, question, i18n FROM chatbot_faqs WHERE active = true ORDER BY sort_order ASC, id ASC`);
    const chipRow = await q1(`SELECT value FROM settings WHERE key = $1`, ['chatbot_chips']);
    let chips = [];
    try {
      const a = JSON.parse(chipRow?.value || '[]');
      if (Array.isArray(a)) chips = a.map((c) => String(c).trim()).filter(Boolean).slice(0, 12);
    } catch {}
    // 🌐 မေးခွန်း chip များ ဘာသာပြန်
    res.json({ items: localizeRows(rows.rows, langOf(req), 'chatbot_faqs'), chips });
  } catch (e) {
    return sendServerError(res, e, 'public');
  }
});

// ---------------- PUBLIC PROPERTY TAGS (AI Chat chip suggestions) ----------------
// အိမ်ခြံမြေထဲမှ သုံးထားသော tag များကို chip အဖြစ် ပြရန် — AI Chat Bot မှ နှိပ်၍ ရှာနိုင်ရန်
router.get('/tags', shortCache(300 * 1000, 'property-tags'), async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT DISTINCT unnest(tags) AS tag FROM properties
       WHERE is_active = true AND tags IS NOT NULL AND array_length(tags, 1) > 0
       ORDER BY tag`);
    res.json({ items: rows.map((r) => r.tag) });
  } catch (e) {
    return sendServerError(res, e, 'public');
  }
});

// ---------------- PUBLIC TOWNSHIP STATS (price-comparison badge) ----------------
// မြို့နယ်တစ်ခု၏ ပျမ်းမျှ ဈေးနှုန်း/ငှားဈေး — Website detail မှာ "ဒီမြို့နယ် ပျမ်းမျှ…" badge ပြရန်
router.get('/ai/township-stats', shortCache(60 * 1000, 'ai-township-stats'), async (req, res) => {
  try {
    const { township = '' } = req.query;
    const params = [];
    let where = `is_active = true AND price IS NOT NULL AND price > 0`;
    if (township) { where += ` AND township = $${params.length + 1}`; params.push(township); }
    const { rows } = await query(
      `SELECT township,
              COUNT(*)::int AS count,
              ROUND(percentile_cont(0.5) WITHIN GROUP (ORDER BY price)::numeric) AS median_price,
              ROUND(percentile_cont(0.5) WITHIN GROUP (ORDER BY rent_price)::numeric) AS median_rent
       FROM properties WHERE ${where} GROUP BY township`, params);
    res.json({ township, items: rows });
  } catch (e) {
    return sendServerError(res, e, 'public');
  }
});

// ---------------- PUBLIC PRICE COMPARE (detail badge) ----------------
// ဈေးနှိုင်းယှဉ် badge — အမျိုးအစားတူ + အကျယ်အလိုက် (per-sqft) ယှဉ်တွက်သည်
// (တန်ဖိုးခန့်မှန်း tool နှင့် နည်းလမ်းတူ — ပျမ်းမျှ ယူနစ်ဈေး × ဤစာရင်း အကျယ်)
//  မလုံလောက်လျှင်: အမျိုးအစားတူ ပျမ်းမျှ ဈေး → မြို့နယ် ပျမ်းမျှ ဈေး သို့ အဆင့်ဆင့် ဆုတ်
const SQFT_FACTOR = { acres: 43560, sqft: 1, sqm: 10.7639, perches: 272.25, perch: 272.25 };
function toSqft(v, unit) {
  const a = parseFloat(v);
  if (!a || a <= 0) return null;
  const k = SQFT_FACTOR[String(unit || 'acres').toLowerCase()];
  return k ? a * k : null;
}
function median(arr) {
  const nums = arr.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

router.get('/ai/price-compare', async (req, res) => {
  try {
    const id = parseInt(req.query.property_id, 10);
    if (!id) return res.status(400).json({ error: 'property_id required' });
    const p = await q1(
      `SELECT id, township, ward_village, street, type, purpose, price, rent_price, area_value, area_unit, is_active
       FROM properties WHERE id = $1`, [id]);
    if (!p) return res.status(404).json({ error: 'Property not found' });

    const kind = p.purpose === 'rent' ? 'rent' : 'sale';
    const priceCol = kind === 'rent' ? 'rent_price' : 'price';
    const actual = Number(p[priceCol]);
    const targetSqft = toSqft(p.area_value, p.area_unit);
    if (!actual || actual <= 0) return res.json({ ok: false, property_id: id, reason: 'no_price' });

    // 🎯 Tiered comparison — ရပ်ကွက်ထဲမှာသာ ယှဉ်
    // Tag ပါတဲ့ tier တွေက ပိုတိကျ (ထောင့်ကွက်/လမ်းမကြီးကပ်...)
    // Tier 1: ward + street + type + tag (အတိကျဆုံး)
    // Tier 2: ward + street + type
    // Tier 3: ward + type + tag
    // Tier 4: ward + type
    // ward ထဲမှာ မတွေ့ရင် → ဘာမှ မပြ
    const hasTags = p.tags && p.tags.length > 0;
    let basis = null, estimate = null, sample = 0, medPsf = null;

    async function tryCompare(label, whereClause, params) {
      if (estimate != null) return; // ရပြီးသားဆို ထပ်မစစ်နဲ့
      const rows = (await query(
        `SELECT ${priceCol} AS price, area_value, area_unit FROM properties
         WHERE ${whereClause} AND is_active = true AND status = 'available' AND id <> $${params.length}
           AND ${priceCol} IS NOT NULL AND ${priceCol} > 0`, params)).rows;
      if (!rows.length) return;
      const withArea = rows.filter((r) => toSqft(r.area_value, r.area_unit) != null);
      if (withArea.length > 0 && targetSqft) {
        const psfs = withArea.map((r) => Number(r.price) / toSqft(r.area_value, r.area_unit));
        const m = median(psfs);
        if (m) { estimate = m * targetSqft; medPsf = m; basis = label; sample = withArea.length; return; }
      }
      // area မရှိရင် median price ဖြင့်
      const m = median(rows.map((r) => Number(r.price)));
      if (m) { estimate = m; basis = label; sample = rows.length; }
    }

    // Tier 1: ward + street + type + tag
    if (p.ward_village && p.street && hasTags) {
      await tryCompare('ward_street_type_tag',
        'ward_village = $1 AND street = $2 AND type = $3 AND tags && $4',
        [p.ward_village, p.street, p.type, p.tags, id]);
    }
    // Tier 2: ward + street + type
    if (p.ward_village && p.street) {
      await tryCompare('ward_street_type',
        'ward_village = $1 AND street = $2 AND type = $3',
        [p.ward_village, p.street, p.type, id]);
    }
    // Tier 3: ward + type + tag
    if (p.ward_village && hasTags) {
      await tryCompare('ward_type_tag',
        'ward_village = $1 AND type = $2 AND tags && $3',
        [p.ward_village, p.type, p.tags, id]);
    }
    // Tier 4: ward + type
    if (p.ward_village) {
      await tryCompare('ward_type',
        'ward_village = $1 AND type = $2',
        [p.ward_village, p.type, id]);
    }
    // ward ထဲမှာ မတွေ့ရင် → ဘာမှ မပြ

    if (estimate == null) return res.json({ ok: false, property_id: id, reason: 'no_comparables' });

    const diffPct = ((actual - estimate) / estimate) * 100;
    res.json({
      ok: true, property_id: id, township: p.township, ward_village: p.ward_village, street: p.street,
      type: p.type, kind, basis, sample, estimate, actual, diff_pct: diffPct, med_psf: medPsf,
    });
  } catch (e) {
    return sendServerError(res, e, 'public');
  }
});

// ---------------- PUBLIC AGENT PROFILES (Public Marketplace) ----------------
// ပြင်ပ Agent/Company အကောင့်များ — လက်ရှိ တက်ကြွသော စာရင်းရှိသူများသာ စာရင်းတွင် ပေါ်သည်
router.get('/agents', async (req, res) => {
  // 🔍 Filter/sort — q (အမည်/agency ရှာ) · verified=1 · sort = listings|views|newest|name (default listings)
  const { q, verified, sort = 'listings' } = req.query;
  const where = ["u.role = 'agent'", 'u.active = true',
    'EXISTS (SELECT 1 FROM properties p WHERE p.owner_user_id = u.id AND p.is_active = true)'];
  const params = [];
  if (q) {
    where.push(`(u.full_name ILIKE $${params.length + 1} OR u.agency_name ILIKE $${params.length + 1})`);
    params.push(`%${q}%`);
  }
  if (verified === '1') where.push('u.agent_verified = true');
  const SORTS = {
    listings: 'listing_count DESC, u.id',
    views: 'total_views DESC, u.id',
    newest: 'u.created_at DESC, u.id',
    name: 'u.full_name ASC, u.id',
  };
  const orderBy = SORTS[sort] || SORTS.listings;
  const rows = await query(
    `SELECT u.id, u.full_name, u.agency_name, u.agent_verified, u.phone, u.avatar,
            u.plan_tier, u.plan_until, u.plan_id, u.direct_contact, u.featured_limit, u.plan_price_monthly,
            (SELECT COUNT(*)::int FROM properties p WHERE p.owner_user_id = u.id AND p.is_active = true AND p.status = 'available') AS listing_count,
            (SELECT COALESCE(SUM(p.views),0)::int FROM properties p WHERE p.owner_user_id = u.id) AS total_views,
            u.created_at
     FROM users u
     WHERE ${where.join(' AND ')}
     ORDER BY ${orderBy}
     LIMIT 200`,
    params
  );
  const cfg = await getMonetizationConfig();
  for (const a of rows.rows) {
    a.direct_contact = await isEffectivelyPaid(a, cfg);
    a.plan_paid = a.plan_tier === 'paid' && (!a.plan_until || new Date(a.plan_until) > new Date());
    if (!a.direct_contact) a.phone = '';
    delete a.plan_tier; delete a.plan_until; delete a.plan_price_monthly;
  }
  res.json({ items: rows.rows });
});

router.get('/agents/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const agent = await q1(
    `SELECT u.id, u.full_name, u.email, u.phone, u.agency_name, u.agent_verified, u.avatar,
            u.plan_tier, u.plan_until, u.plan_id, u.direct_contact, u.featured_limit, u.plan_price_monthly, u.created_at
     FROM users u WHERE u.id = $1 AND u.role = 'agent' AND u.active = true`, [id]);
  if (!agent) return res.status(404).json({ error: 'Agent not found' });
  const cfg = await getMonetizationConfig();
  agent.direct_contact = await isEffectivelyPaid(agent, cfg);
  if (!agent.direct_contact) { agent.phone = ''; agent.email = ''; }
  delete agent.plan_price_monthly;
  const listings = await query(
    `SELECT p.id, p.code, p.title, p.type, p.status, p.purpose, p.price, p.rent_price, p.currency,
       p.area_value, p.area_unit, p.dim_length, p.dim_width, p.area_computed, p.area_computed_unit, p.township, p.region, p.ward_village,
       p.facing, p.bedrooms, p.bathrooms, p.floors, p.tags, p.updated_at, p.featured_until, p.i18n,
       (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
       ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom
     FROM properties p
     WHERE p.owner_user_id = $1 AND p.is_active = true AND p.status = 'available'
     ORDER BY p.featured_until DESC NULLS LAST, p.updated_at DESC`,
    [id]
  );
  const testimonials = await query(
    `SELECT id, name, role, content, rating, created_at, i18n FROM testimonials WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 10`,
    [id]
  );
  // 🌐 အိမ်ခြံမြေစာရင်းနှင့် ချီးကျူးစာများ ဘာသာပြန်
  const agLang = langOf(req);
  res.json({
    agent,
    listings: localizeRows(listings.rows, agLang, 'properties'),
    testimonials: localizeRows(testimonials.rows, agLang, 'testimonials'),
  });
});

// ---------------- WANTED (ဝယ်လိုသူ စာရင်းများ — Buyer များက လိုချင်သော အိမ်ခြံမြေ တင်နိုင်) ----------------
const wantedLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, keyPrefix: 'wanted', message: 'တင်မှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });
router.post('/wanted', wantedLimit, async (req, res) => {
  const parsed = parseOr400(wantedSchema, req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const b = parsed.value;
  const row = await q1(
    // 🔐 H-1 — `RETURNING *` မသုံး (ကော်လံ အသစ် ထည့်လျှင် default အားဖြင့် ပြင်ပ မယိုစေရ)
    `INSERT INTO wanted_listings (name, phone, email, property_type, purpose, region, township,
       budget_min, budget_max, currency, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING id, client_id, name, phone, email, property_type, purpose, region, township,
       budget_min, budget_max, currency, notes, status, created_at`,
    [b.name, b.phone, b.email, b.property_type, b.purpose, b.region, b.township,
     b.budget_min ?? null, b.budget_max ?? null, b.currency, b.notes]
  );

  // CRM — တင်သူကို Client အဖြစ် အလိုအလျောက် မှတ်တမ်းတင်ခြင်း (lead_source = website · type က purpose အတိုင်း)
  try {
    let clientId = null;
    const phone = (b.phone || '').trim();
    const email = (b.email || '').trim();
    if (phone || email) {
      const existing = await q1(
        `SELECT id FROM clients WHERE (phone <> '' AND phone = $1) OR (email <> '' AND email = $2) LIMIT 1`,
        [phone, email]
      );
      if (existing) {
        clientId = existing.id;
      } else {
        const type = b.purpose === 'rent' ? 'renter' : b.purpose === 'both' ? 'both' : 'buyer';
        const created = await q1(
          `INSERT INTO clients (name, phone, email, type, status, lead_source, notes, created_by)
           VALUES ($1,$2,$3,$4,'new','website',$5,NULL) RETURNING id`,
          [b.name, phone, email, type,
           `Website မှ ဝယ်လိုသည့်စာရင်း — ${b.property_type || ''} ${b.notes || ''}`.trim().slice(0, 500)]
        );
        clientId = created.id;
      }
      await q1('UPDATE wanted_listings SET client_id = $1 WHERE id = $2', [clientId, row.id]);
      row.client_id = clientId;
    }
  } catch (e) {
    // Client ချိတ်ဆက်မှု မအောင်လျှင် တင်ထားသော စာရင်း မပျက်စေရ — log သာ ထားသည်
    console.error('wanted->client link failed:', e.message);
  }

  res.status(201).json({ ok: true, wanted: row, message: 'ဝယ်လိုသည့် စာရင်း တင်ပြီးပါပြီ — အကျိုးဆောင် အဖွဲ့က မကြာမီ ဆက်သွယ်ပါမည်' });
});

// ---------------- PUBLIC LISTING REPORT (🚩 scam/spam သတင်းပို့) ----------------
// Website မှ စာရင်းတစ်ခုကို သတင်းပို့နိုင်သည် — rate-limit (IP ၁ နာရီ ၅ ကြိမ်)
const reportLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, keyPrefix: 'report', message: 'သတင်းပို့မှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

router.post('/properties/:id/report', reportLimit, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) return res.status(404).json({ error: 'Property not found' });
  const prop = await q1('SELECT id FROM properties WHERE id = $1 AND is_active = true', [id]);
  if (!prop) return res.status(404).json({ error: 'Property not found' });
  const parsed = parseOr400(reportSchema, req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const b = parsed.value;
  await q1(
    `INSERT INTO property_reports (property_id, reason, details, reporter_name, reporter_phone)
     VALUES ($1,$2,$3,$4,$5)`,
    [id, b.reason, b.details, b.name, b.phone]
  );
  res.status(201).json({ ok: true, message: 'သတင်းပို့ပြီးပါပြီ — စီမံခန့်ခွဲသူအဖွဲ့က စစ်ဆေးပါမည်' });
});

// ============================================================
//  PUBLIC PROPERTY DETAIL — view counting (unique visitor)
// ============================================================
// 🔐 H-1 — public property payload အတွက် ကော်လံ allow-list (SELECT p.* မသုံး)
// `SELECT p.*` ဖြင့် ဆွဲလျှင် ဝန်ထမ်းထည့်ထားသော ဆက်သွယ်ရန် (owner_phone/agent_phone/
// agent_phone2) နှင့် စနစ်တွင်းသူ (created_by/updated_by, last_editor_name) သည် login
// မလိုသော endpoint မှတဆင့် ယိုထွက်ပြီး paid-plan contact gate (:847) ကိုပါ ကျော်သည်။
// ဤစာရင်းထဲ မပါသော ကော်လံ = public မပေါ် (ကော်လံ အသစ် ထည့်လျှင် ကိုယ်တိုင် ဤစာရင်းသို့
// ထည့်မှ ပေါ်မည် · default က မပေါ်ခြင်း ဖြစ်သည်)။ ဆက်သွယ်ရန်ကို gated `owner` object ဖြင့်သာ ပေးသည်။
const PUBLIC_PROPERTY_COLUMNS = [
  'id', 'code', 'title', 'type', 'status', 'purpose', 'price', 'rent_price', 'currency',
  'area_value', 'area_unit', 'area_computed', 'area_computed_unit', 'description',
  'address', 'township', 'region', 'latitude', 'longitude', 'google_map_url',
  'polygon', 'polygon_area_acres', 'polygon_area_sqft', 'polygon_area_sqm',
  'bedrooms', 'bathrooms', 'floors', 'facing', 'building_name', 'ward_village', 'street',
  'lot_no', 'parcel_no', 'land_type', 'doc_type', 'owner_status',
  'dim_length', 'dim_width', 'frontage_ft', 'price_per_sqft',
  'tags', 'features', 'entry_date',
  'fb_url', 'tiktok_url', 'youtube_url', 'instagram_url', 'linkedin_url', 'x_url',
  'views', 'is_active', 'created_at', 'updated_at',
  'owner_user_id', 'featured_until', 'project_status', 'payment_plan', 'i18n',
];
const PUBLIC_PROPERTY_SELECT = PUBLIC_PROPERTY_COLUMNS.map((c) => `p.${c}`).join(', ');

// 🔐 H-1 — public property detail ထဲ ပို့သော media ကော်လံများ (`SELECT *` မသုံး)။
// `created_by` (စနစ်တွင်းသူ id) နှင့် `data` (DB base64 — payload ကြီးစေသည် · withUrl က ဖျက်ပြီးသား)
// မပါ — client က `url`/`filename`/`cover_pos` များသာ သုံးသည်။
const PUBLIC_PROPERTY_MEDIA_COLUMNS = [
  'id', 'property_id', 'kind', 'filename', 'original_name', 'mime', 'size',
  'caption', 'is_cover', 'cover_pos', 'cover_zoom', 'created_at',
];
const PUBLIC_PROPERTY_MEDIA_SELECT = PUBLIC_PROPERTY_MEDIA_COLUMNS.map((c) => `m.${c}`).join(', ');

router.get('/properties/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const propLang = langOf(req);
  const rawRow = await q1(
    `SELECT ${PUBLIC_PROPERTY_SELECT}
     FROM properties p WHERE p.id = $1 AND p.is_active = true`, [id]);
  if (!rawRow) return res.status(404).json({ error: 'Property not found' });
  // 🌐 ?lang=en|zh — ခေါင်းစဉ်/ဖော်ပြချက်/လိပ်စာ/မြို့နယ် ဘာသာပြန်
  const row = localizeRow(rawRow, propLang, 'properties');
  // 🏪 စာရင်းတင်သူ (portal agent) — ပရိုဖိုင်နှင့် တွဲပေးသည် (verified/အဖွဲ့/ဆက်သွယ်ရန်) —
  // direct contact (paid) ရမှသာ ဖုန်း/email ပြ · မရလျှင် ဗလာ (client က "UMTK မှ တဆင့်" ပြမည်)
  if (row.owner_user_id) {
    try {
      const cfg = await getMonetizationConfig();
      const ow = await q1(
        `SELECT u.id, u.full_name, u.email, u.phone, u.agency_name, u.agent_verified, u.avatar,
                u.plan_tier, u.plan_until, u.plan_id, u.direct_contact, u.featured_limit, u.plan_price_monthly
         FROM users u WHERE u.id = $1 AND u.role = 'agent' AND u.active = true`,
        [row.owner_user_id]
      );
      if (ow) {
        ow.direct_contact = await isEffectivelyPaid(ow, cfg);
        ow.plan_paid = ow.plan_tier === 'paid' && (!ow.plan_until || new Date(ow.plan_until) > new Date());
        if (!ow.direct_contact) { ow.phone = ''; ow.email = ''; }
        delete ow.plan_tier; delete ow.plan_until; delete ow.plan_price_monthly;
        row.owner = ow;
      } else row.owner = null;
    } catch (e) { row.owner = null; } // owner တွဲမအောင်လျှင် page ကို မထိခိုက်စေရ
  }
  // media + related — parallel · views counter ကို fire-and-forget လုပ်သည် (page load ကို မထိခိုက်စေရ)
  const [media, related] = await Promise.all([
    query(`SELECT ${PUBLIC_PROPERTY_MEDIA_SELECT} FROM property_media m WHERE m.property_id = $1 ORDER BY m.is_cover DESC, m.id`, [id]),
    query(
      `SELECT id, title, code, price, rent_price, township, type, purpose, polygon_area_acres, i18n,
         (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
         ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom
       FROM properties p WHERE is_active=true AND status='available' AND township = $1 AND id <> $2
       ORDER BY updated_at DESC LIMIT 4`, [rawRow.township, id]),
  ]);
  // Website ကြည့်ရှုမှု — bot ဖယ် · IP တစ်ခု ၂၄ နာရီအတွင်း ၁ ကြိမ်သာ (unique visitor)
  // fire-and-forget — page load ကို မထိခိုက်စေရန် · response ထဲမှာ DB ထဲက လက်ရှိတန်ဖိုး ပြသည်
  countPropertyView(id, req).catch(() => {});
  res.json({
    property: row,
    // 🔐 F-07 — document (ပိုင်ရှင်/ID/စာချုပ် စာရွက်စာတမ်း) များကို public response ထဲ မပို့တော့ပါ —
    // URL သည် public static မှတဆင့် ရနိုင်သဖြင့် (ယခင်) enumeration လုပ်နိုင်သည်။
    // admin/staff portal မှသာ media (docs အပါ) ရမည် (GET /api/properties/:id)။
    media: withUrlAll(media.rows.filter((m) => m.kind !== 'document')),
    related: localizeRows(related.rows, propLang, 'properties'),
  });
});

// ---------------- PUBLIC SALES STATS (website chart) ----------------
router.get('/stats', shortCache(60 * 1000, 'stats'), async (req, res) => {
  const year = parseInt(req.query.year, 10) || new Date().getFullYear();
  const rows = await query(
    `SELECT TO_CHAR(deal_date,'YYYY-MM') AS period,
       COUNT(*) FILTER (WHERE kind='sale')::int AS sale_count,
       COUNT(*) FILTER (WHERE kind='rent')::int AS rent_count,
       COALESCE(SUM(CASE WHEN kind='sale' THEN COALESCE(price,0) END),0) AS sale_amount,
       COALESCE(SUM(CASE WHEN kind='rent' THEN COALESCE(price,0) END),0) AS rent_amount
     FROM transactions
     WHERE status='completed' AND deal_date IS NOT NULL
       AND EXTRACT(YEAR FROM deal_date) = $1
     GROUP BY 1 ORDER BY period`, [year]);
  const years = await query(
    `SELECT DISTINCT EXTRACT(YEAR FROM deal_date)::int AS y FROM transactions
     WHERE deal_date IS NOT NULL ORDER BY y DESC`);
  const totals = rows.rows.reduce((a, x) => ({
    sale_count: a.sale_count + x.sale_count,
    rent_count: a.rent_count + x.rent_count,
    sale_amount: a.sale_amount + Number(x.sale_amount || 0),
    rent_amount: a.rent_amount + Number(x.rent_amount || 0),
  }), { sale_count: 0, rent_count: 0, sale_amount: 0, rent_amount: 0 });
  res.json({ year, items: rows.rows, totals, years: years.rows.map((r) => r.y) });
});

// ---------------- PUBLIC SUMMARY (login panel — live platform stats) ----------------
// login page ဘယ်ဘက် panel တွင် ပြသမည့် အချက်အလက် — active စာရင်း · မြို့နယ် · အကျိုးဆောင် အရေအတွက်
router.get('/summary', shortCache(60 * 1000, 'summary'), async (req, res) => {
  const [props, towns, agents] = await Promise.all([
    query(`SELECT COUNT(*)::int AS n FROM properties WHERE is_active = true`),
    query(`SELECT COUNT(DISTINCT township)::int AS n FROM properties WHERE is_active = true AND township IS NOT NULL AND township <> ''`),
    query(`SELECT COUNT(*)::int AS n FROM users WHERE role = 'agent' AND active = true`),
  ]);
  res.json({
    properties: props.rows[0]?.n || 0,
    townships: towns.rows[0]?.n || 0,
    agents: agents.rows[0]?.n || 0,
  });
});

// ---------------- PUBLIC LOCATION NAME LABELS (တိုင်း/မြို့နယ်/ရပ်ကွက် နာမည် ဘာသာပြန်) ----------------
// 🌐 နာမည်များသည် ဒေတာ (စစ်ထုတ်သည့် တန်ဖိုး · link) ဖြစ်သဖြင့် တန်ဖိုးကို လုံးဝ မပြောင်း —
// ပြသရာတွင်သာ ပြောင်းနိုင်ရန် { မြန်မာနာမည်: ဘာသာပြန် } map ကို ပြန်သည်။
// client က `labels[raw] || raw` ဖြင့် သုံးသဖြင့် ဘာသာပြန် မဖြည့်ထားသေးသည့် နာမည်များက
// မြန်မာမူရင်းအတိုင်း ပေါ်သည် (ဗလာ မပြပါ)။
router.get('/location-names', shortCache(300 * 1000, 'location-names'), async (req, res) => {
  const lang = langOf(req);
  if (lang === 'my') return res.json({ labels: {} });
  const rows = await query('SELECT region, township, ward, i18n FROM locations');
  res.json({ labels: locationLabels(rows.rows, lang) });
});

// ---------------- PUBLIC REGIONS LIST (website chart dropdown) ----------------
// စာရင်းများ (properties) + လက်စွဲ/နှစ်ဟောင်းစာရင်း (sales_stats) နှစ်ခုလုံးမှ စုသည် —
// ဈေးကွက်စာရင်းမှာသာ ထည့်ထားသော ဒေသကိုပါ ဇယားမှာ ရွေးလို့ရရန်
router.get('/regions', shortCache(300 * 1000, 'regions'), async (req, res) => {
  const rows = await query(
    `SELECT DISTINCT region FROM (
       SELECT region FROM properties
       WHERE is_active = true AND region IS NOT NULL AND region <> ''
       UNION
       SELECT region FROM sales_stats
       WHERE region IS NOT NULL AND region <> ''
     ) r ORDER BY region`);
  res.json({ regions: rows.rows.map((r) => r.region) });
});

// ---------------- PUBLIC REGION TREND (website line chart) ----------------
// Fixed: current year, month granularity, count only (ဒေသ ရွေးလို့ရတယ်၊
// လ/နှစ် + အရေအတွက်/ငွေပမာဏ toggle မပါ).
//   region = ALL  → one line per region (compare regions)
//   region = X    → one line per township inside region X
// လက်စွဲ/နှစ်ဟောင်း စာရင်း (sales_stats) ကိုလဲ ပေါင်းထည့်သည် — township='' ဆိုလျှင်
// ALL mode တွင် ထိုဒေသအတွက်၊ ဒေသရွေးထားလျှင် '(မြို့နယ် မသတ်မှတ်ရသေး)' အဖြစ် ပြသည်
router.get('/region-trend', shortCache(60 * 1000, 'trend'), async (req, res) => {
  const year = parseInt(req.query.year, 10) || new Date().getFullYear();
  const { region } = req.query;
  const isAll = !region || region === 'ALL';
  const groupExpr = isAll
    ? "COALESCE(NULLIF(p.region,''),'(မသိရသေး)')"
    : "COALESCE(NULLIF(p.township,''),'(မသိရသေး)')";
  // ALL mode: မြို့နယ်စာရင်းကို သူ့ဒေသဆီ ပြန်ပေါင်းသည် · ဒေသရွေးထားလျှင် မြို့နယ်လိုက် ပြသည်
  const statLabel = isAll
    ? "ss.region"
    : "COALESCE(NULLIF(ss.township,''), '(မြို့နယ် မသတ်မှတ်ရသေး)')";
  const labelCol = isAll ? 'region' : 'township';
  const params = [year];
  let realWhere = `t.status='completed' AND t.deal_date IS NOT NULL
    AND EXTRACT(YEAR FROM t.deal_date) = $1`;
  if (!isAll) { params.push(region); realWhere += ` AND p.region = $${params.length}`; }
  let statWhere = `ss.year = $${params.length + 1}`;
  params.push(year);
  if (!isAll) { params.push(region); statWhere += ` AND ss.region = $${params.length}`; }
  const rows = await query(
    `SELECT period, ${labelCol}, SUM(cnt)::int AS cnt,
       SUM(sale_count)::int AS sale_count, SUM(rent_count)::int AS rent_count FROM (
       SELECT TO_CHAR(t.deal_date, 'YYYY-MM') AS period,
         ${groupExpr} AS ${labelCol},
         COUNT(*)::int AS cnt,
         COUNT(*) FILTER (WHERE t.kind='sale')::int AS sale_count,
         COUNT(*) FILTER (WHERE t.kind='rent')::int AS rent_count
       FROM transactions t LEFT JOIN properties p ON p.id = t.property_id
       WHERE ${realWhere}
       GROUP BY 1, 2
       UNION ALL
       SELECT TO_CHAR(MAKE_DATE(ss.year, ss.month, 1), 'YYYY-MM') AS period,
         ${statLabel} AS ${labelCol},
         ss.count AS cnt, 0 AS sale_count, 0 AS rent_count
       FROM sales_stats ss
       WHERE ${statWhere}
     ) x GROUP BY 1, 2 ORDER BY period`,
    params
  );
  res.json({ year, scope: isAll ? 'all' : region, items: rows.rows });
});

// ---------------- PUBLIC TESTIMONIAL SUBMISSION (customer reviews) ----------------
// Website မှ ဖောက်သည်များ ကိုယ်တိုင် ချီးကျူးစာ ရေးပို့နိုင်သည် — spam ကာကွယ်ရန် rate limit
// (10/10min) + honeypot (bot များ ဖြည့်တတ်သော ဝှက်ထားသည့် field) — Admin approve ပြီးမှသာ
// လူအများ မြင်ရမည် (public GET က approved=true သာ ပြန်ပေးသည်)
const testimonialLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, keyPrefix: 'testimonial', message: 'ချီးကျူးစာ ပို့မှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

router.post('/testimonials', testimonialLimit, async (req, res) => {
  const b = req.body || {};
  // Honeypot — bot များက ဝှက်ထားသော field ကို ဖြည့်တတ်သည် → အောင်မြင်သယောင် ပြန်ပြ၍ မသိမ်းပါ
  if (b.hp || b.website) return res.status(201).json({ ok: true });
  const parsed = parseOr400(testimonialSchema, b);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const { name, role, content, rating } = parsed.value;
  const row = await q1(
    `INSERT INTO testimonials (name, role, content, rating, approved, sort_order, created_by)
     VALUES ($1,$2,$3,$4,false,0,NULL) RETURNING id`,
    [name.slice(0, 120), role.slice(0, 120), content.slice(0, 2000), rating]
  );
  res.status(201).json({ ok: true, id: row.id, message: 'ချီးကျူးစာ ပေးပို့ပြီးပါပြီ — အတည်ပြုပြီးမှ ပြသပါမည်' });
});

// ---------------- INQUIRY ----------------
router.post('/inquiries', inquiryLimit, optionalUser, async (req, res) => {
  const parsed = parseOr400(inquirySchema, req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const b = parsed.value;
  // 📨 မေးမြန်းချက်ကို ဘယ်သူ စီမံမလဲ (routed_to) — portal agent ၏ စာရင်းပေါ်က မေးမြန်းချက်သည်
  // direct contact (paid) ရရှိသော agent ၏ inbox ထဲသာ တိုက်ရိုက် ဝင်သည် —
  // Free agent (Company မှတဆင့်သာ) စာရင်းမှ မေးမြန်းချက်ကို admin (company) က စီမံသည်။
  // ပိုင်ရှင် မသတ်မှတ်နိုင် / မတွေ့လျှင် → 'company' ဖြင့်သာ ထား (မေးမြန်းချက် မပျက်စေရ)
  let routedTo = 'company';
  if (b.property_id) {
    try {
      const cfg = await getMonetizationConfig();
      const owner = await q1(
        `SELECT u.plan_tier, u.plan_until, u.plan_id, u.direct_contact, u.featured_limit, u.plan_price_monthly FROM users u
         JOIN properties p ON p.owner_user_id = u.id
         WHERE p.id = $1 AND u.role = 'agent' AND u.active = true`,
        [b.property_id]
      );
      if (owner && await isEffectivelyPaid(owner, cfg)) routedTo = 'agent';
    } catch (e) {
      console.error('inquiry routing failed:', e.message);
    }
  }
  // Track C1 — အကောင့်ဝင်ထားသော customer ဆိုလျှင် user_id ချိတ် (/account မှ inquiry history ပြန်ကြည့်နိုင်)
  const row = await q1(
    // 🔐 H-1 — `RETURNING *` မသုံး · `routed_to`/`client_id` ကို အောက်တွင် အသုံးပြုသဖြင့် ပါဝင်ရမည်
    `INSERT INTO inquiries (property_id, name, phone, email, message, user_id, routed_to)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id, property_id, client_id, name, phone, email, message, status, routed_to, created_at`,
    [b.property_id ?? null, b.name, b.phone, b.email, b.message, req.user?.id ?? null, routedTo]
  );

  // CRM — မေးမြန်းလာသူကို Client အဖြစ် အလိုအလျောက် မှတ်တမ်းတင်ခြင်း (lead_source = website)
  // ဖုန်း/အီးမေးလ် တူညီသူ ရှိပြီးသားဆိုလျှင် ထို Client ဆီသို့ ချိတ်ဆက်ပေးသည် (ပွားမလာအောင်)
  try {
    let clientId = null;
    const phone = (b.phone || '').trim();
    const email = (b.email || '').trim();
    if (phone || email) {
      const existing = await q1(
        `SELECT id FROM clients WHERE (phone <> '' AND phone = $1) OR (email <> '' AND email = $2) LIMIT 1`,
        [phone, email]
      );
      if (existing) {
        clientId = existing.id;
      } else {
        const created = await q1(
          `INSERT INTO clients (name, phone, email, type, status, lead_source, notes, created_by)
           VALUES ($1,$2,$3,'buyer','new','website',$4,NULL) RETURNING id`,
          [b.name, phone, email,
           `Website မှ မေးမြန်းချက် — ${b.message || ''}`.slice(0, 500)]
        );
        clientId = created.id;
      }
      await q1('UPDATE inquiries SET client_id = $1 WHERE id = $2', [clientId, row.id]);
      row.client_id = clientId;
    }
  } catch (e) {
    // Client ချိတ်ဆက်မှု မအောင်လျှင် မေးမြန်းချက် မပျက်စေရ — log သာ ထားသည်
    console.error('inquiry->client link failed:', e.message);
  }

  res.status(201).json({ ok: true, inquiry: row });

  // SMTP ဖွင့်ထားလျှင် — မေးမြန်းချက်အသစ် ဝင်ကြောင်း စီမံခန့်ခွဲသူထံ email (fire-and-forget — မေးမြန်းချက်သိမ်းခြင်းကို မထိခိုက်စေရ)
  try {
    let prop = null;
    if (row.property_id) {
      const p = await q1('SELECT title, code FROM properties WHERE id = $1', [row.property_id]);
      if (p) prop = p;
    }
    sendInquiryEmail(row, prop).catch((e) => console.error('inquiry email failed:', e.message));
    // Telegram Bot ဖွင့်ထားလျှင် — ပိုင်ရှင် ဖုန်းထဲသို့ပါ တိုက်ရိုက် အကြောင်းကြားသည်
    sendInquiryTelegram(row, prop).catch((e) => console.error('inquiry telegram failed:', e.message));
  } catch (e) {
    console.error('inquiry email setup failed:', e.message);
  }
});

// ---------------- PROPERTY ALERTS (စာရင်းအသစ် အကြောင်းကြားချက်) ----------------
const alertLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, keyPrefix: 'alert', message: 'အကြောင်းကြားချက် စာရင်းသွင်းမှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

router.post('/alerts', alertLimit, async (req, res) => {
  const parsed = parseOr400(alertSchema, req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const b = parsed.value;
  const row = await createAlert({
    email: b.email, phone: b.phone,
    township: b.township, region: b.region, purpose: b.purpose, type: b.type,
    maxPriceLakh: b.max_price_lakh,
  });
  res.status(201).json({ ok: true, id: row.id, message: 'စာရင်းသွင်းပြီးပါပြီ — ကိုက်ညီသော စာရင်းအသစ် ပေါ်တိုင်း အကြောင်းကြားပါမည်' });
});

// ============================================================
// 🔐 M-3 — unsubscribe ကို **POST ဖြင့်သာ** လုပ်သည် (ယခင် — GET + token → scanner/prefetcher
// ဖွင့်ရုံဖြင့် စာရင်းပယ်ဖျက်ခံရသည် · token က access log/Referer/history ထဲ ကျန်သည်)။
//
// စီစဉ်ချက် —
//  · GET /alerts/unsubscribe?token=… → ဘာမှ မပြောင်းလဲပါ — token ကို **တစ်စက္ကန့်အတွင်း
//    အသုံးပြုနိုင်သော (၆၀ စက္ကန့်) one-time CSRF token** ဖြင့် confirmation page (HTML)
//    render လုပ်ပြီး form (method=POST) ထဲ hidden field အဖြစ် ထည့်ပေးသည်။
//    (page render ချင်း session cookie မထည့်သောကြောင့် re_csrf cookie မရှိ — csrfProtect က
//    cookie-less POST ကို ခွင့်ပြုသည်၊ ထို့ကြောင့် one-time token ဖြင့် ကာကွယ်သည်)
//  · POST /alerts/unsubscribe (application/x-www-form-urlencoded · token + xcsrf) →
//    token မှန် + one-time CSRF မှန်မှ သာ active=false — တစ်ကြိမ်သုံးပြီးသော CSRF token
//    ပြန်သုံးမိလျှင် 403 (replay ပိတ်)
//  · token သည် unsubscribe အောင်မြင်လျှင် `''` ဖြစ်သွားသည် (unsubscribeAlert) — link ထပ်ဖွင့်မိလျှင်
//    "ရှာမတွ့" page ပြသည် (တစ်ကြိမ်တည်း အလုပ်လုပ်သော link)
// ============================================================
const UNSUB_CSRF_TTL_MS = 60 * 1000;
const unsubCsrfTokens = new Map(); // one-time token → issuedAt (process-memory · စာမျက်နှာ ၆၀ စက္ကန့်အတွင်း submit)

function issueUnsubCsrfToken() {
  // အဟောင်းများ သန့်ရှင်းရေး (Map ကြီးမပေါက်စေရန်)
  const now = Date.now();
  for (const [t, at] of unsubCsrfTokens) if (now - at > UNSUB_CSRF_TTL_MS) unsubCsrfTokens.delete(t);
  const tok = crypto.randomBytes(24).toString('hex');
  unsubCsrfTokens.set(tok, now);
  return tok;
}

function consumeUnsubCsrfToken(tok) {
  const at = String(tok || '').length === 48 ? unsubCsrfTokens.get(String(tok)) : undefined;
  if (at === undefined || Date.now() - at > UNSUB_CSRF_TTL_MS) return false;
  unsubCsrfTokens.delete(String(tok)); // one-time — replay ပိတ်
  return true;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function unsubscribePageHtml({ token, csrf, error, done }) {
  const lang = `<!doctype html><html lang="my"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>အကြောင်းကြားချက် ဖြုတ်ခြင်း</title>
<style>body{font-family:system-ui,'Noto Sans Myanmar',Arial,sans-serif;background:#f1f5f9;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}.card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:32px;max-width:420px;text-align:center;box-shadow:0 4px 12px rgba(15,23,42,.06)}h1{font-size:20px;margin:0 0 10px;color:#0f172a}p{color:#475569;font-size:14px;line-height:1.7;margin:0 0 18px}button{background:#1d4ed8;color:#fff;border:0;border-radius:8px;padding:10px 22px;font-size:14px;font-family:inherit;cursor:pointer}button:hover{background:#1e40af}.ok{color:#047857}.err{color:#b91c1c}.muted{font-size:12px;color:#94a3b8;margin-top:14px}</style></head>
<body><div class="card">`;
  if (done) {
    return `${lang}<h1 class="ok">✅ အကြောင်းကြားချက်မှ ဖြုတ်ပြီးပါပြီ</h1><p>ဤ filter အတွက် နောက်ထပ် အကြောင်းကြားချက် မပို့တော့ပါ။</p></div></body></html>`;
  }
  if (error) {
    return `${lang}<h1 class="err">⚠️ ${esc(error)}</h1><p>အကြောင်းကြားချက် ဆက်လက်ရရှိနေပါမည်။ email ထဲမှ link ကို ပြန်ဖွင့်ပါ။</p></div></body></html>`;
  }
  return `${lang}<h1>🔔 အကြောင်းကြားချက် ဖြုတ်မလား?</h1><p>ဤစာရင်းကို ဖြုတ်လျှင် ကိုက်ညီသော အိမ်ခြံမြေ အသစ်များအတွက် အကြောင်းကြားချက် မရတော့ပါ။</p>
<form method="POST" action="/api/public/alerts/unsubscribe">
<input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="xcsrf" value="${esc(csrf)}">
<button type="submit">အကြောင်းကြားချက် ဖြုတ်မည်</button></form>
<p class="muted">မဖြုတ်လိုပါက ဤစာမျက်နှာကို ပိတ်လိုက်ပါ။</p></div></body></html>`;
}

// step 1 — GET: ဘာမှ မပြောင်းလဲစေဘဲ confirmation page ပြသည် (link တွင် token ပါသဖြင့် scanner-safe)
router.get('/alerts/unsubscribe', async (req, res) => {
  const token = String(req.query.token || '').trim();
  if (!token) return res.status(400).json({ error: 'token မရှိပါ' });
  const row = await q1(`SELECT id FROM property_alerts WHERE token = $1 AND active = true`, [token]);
  const csrf = issueUnsubCsrfToken();
  const html = row
    ? unsubscribePageHtml({ token, csrf })
    : unsubscribePageHtml({ error: 'ဒီ link ကို ရှာမတွ့ပါ (သို့မဟုတ် အသုံးပြုပြီးသွားပါပြီ)' });
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(row ? 200 : 404).send(html);
});

// step 2 — POST: တကယ့် ပြောင်းလဲမှု — one-time CSRF + token မှန်မှသာ (express.urlencoded လိုအပ်သည်)
router.post('/alerts/unsubscribe', async (req, res) => {
  const token = String(req.body?.token || '').trim();
  if (!token) return res.status(400).json({ error: 'token မရှိပါ' });
  if (!consumeUnsubCsrfToken(req.body?.xcsrf)) {
    return res.status(403).json({ error: 'စာမျက်နှာ သက်တမ်းကုန်နေပါသည် — email ထဲမှ link ကို ပြန်ဖွင့်ပါ' });
  }
  await unsubscribeAlert(token);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(unsubscribePageHtml({ done: true }));
});

// ---------------- PHOTO DOWNLOAD (logo watermark + contact strip on-the-fly) ----------------
// ဓာတ်ပုံ download လုပ်တဲ့အခါ — (၁) အပေါ်ညာဘက်ထောင့်တွင် Company Logo watermark
// (photo_watermark ဖွင့်ထားမှ) + (၂) အောက်ခြေ contact strip — ဖိုင်ထဲကို ရိုက်သွင်းပေးသည်။
// (upload ချိန်တွင် မရိုက်တော့ပါ — မူရင်းပုံ သန့်သန့် သိမ်း၊ website က client overlay ဖြင့် ပြသည်)
// watermark settings များကို တစ်ကြိမ်တည်း ဖတ်၍ download ရော preview ရော သုံးရန်
async function readPhotoWmSettings() {
  const rows = (await query(
    `SELECT key, value FROM settings WHERE key = ANY($1::text[])`,
    [['photo_watermark', 'photo_watermark_opacity', 'pdf_watermark_font', 'pdf_watermark_opacity']]
  )).rows || [];
  const kv = {};
  for (const r of rows) kv[r.key] = r.value;
  const wmOpacityNum = parseFloat(kv.photo_watermark_opacity);
  const stripOpNum = parseFloat(kv.pdf_watermark_opacity);
  return {
    wmOn: String(kv.photo_watermark ?? '1') !== '0',
    wmOpacity: Number.isFinite(wmOpacityNum) && wmOpacityNum >= 0 && wmOpacityNum <= 1 ? wmOpacityNum : 1,
    stripFont: parseFloat(kv.pdf_watermark_font) > 0 ? parseFloat(kv.pdf_watermark_font) : 56,
    stripOpacity: Number.isFinite(stripOpNum) && stripOpNum >= 0 ? Math.min(1, Math.max(0, stripOpNum)) : 0.14,
  };
}

router.get('/download-photo/:filename', downloadPhotoLimit, async (req, res) => {
  const { filename } = req.params;
  if (!filename || /[\\/\.]{2}|\.\./.test(filename)) return res.status(400).json({ error: 'Invalid filename' });
  const filePath = path.join(UPLOAD_DIR, 'photo', filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Photo not found' });
  try {
    const meta = await sharp(filePath).metadata();
    if (!meta.width || !meta.height) return res.sendFile(filePath);
    const [info, wm] = await Promise.all([getContactInfo(), readPhotoWmSettings()]);
    const composites = await buildPhotoDownloadComposites(meta, info, wm);
    if (!composites.length) return res.sendFile(filePath);
    // 🖼 ပုံအလွန်သေး (1×1 ကဲ့သို့) တွင်လည်း မ ကျစေရ — compositePhotoSafely() က overlay များကို
    // base အတွင်း fit လုပ်ပြီး တစ်ကြိမ်တည်း composite လုပ်သည် (ထပ် ချုံ့သည့် retry မ ရှိ။ 2026-11-20)။
    const result = await compositePhotoSafely(filePath, composites, meta);
    const mime = filename.endsWith('.webp') ? 'image/webp' : filename.endsWith('.png') ? 'image/png' : 'image/jpeg';
    res.set('Content-Type', mime);
    res.set('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(result);
  } catch (e) {
    // 🔐 F-02 — fail-open ပိတ် — error path မှ မူရင်း (watermark မပါ) ဖိုင်ကို ဘယ်တော့မှ မကျွေးပါ။
    // (ယခင်က sharp composite မအောင်လျှင် original ပြန်ပို့သည် — watermark ကာကွယ်မှု ကျော်လွယ်သည်)
    console.error('[download-photo] failed:', e.message);
    return sendServerError(res, e, 'download-photo');
  }
});

// ⚡ Settings ရဲ့ နမူနာ ကြိုကြည့်ရှုမှု — Admin က watermark slider ပြောင်းတာနဲ့ download အစစ်မှာ
// ရမည့် ရလဒ် (ထောင့် logo + အောက်ခြေ contact strip) ကို ချက်ချင်း မြင်ရအောင် sample ပုံပေါ်တွင် ပြသည်။
// (တူညီသော buildPhotoDownloadComposites pipeline ကို သုံး၍ preview == download အစစ်)
const SAMPLE_W = 1200;
const SAMPLE_H = 800;
let sampleBaseCache = null;
function sampleSceneSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SAMPLE_W}" height="${SAMPLE_H}" viewBox="0 0 ${SAMPLE_W} ${SAMPLE_H}">` +
    '<defs>' +
    '<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ec5f7"/><stop offset="1" stop-color="#edf7ff"/></linearGradient>' +
    '<linearGradient id="grass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8ccd70"/><stop offset="1" stop-color="#3d8b41"/></linearGradient>' +
    '</defs>' +
    '<rect width="1200" height="470" fill="url(#sky)"/>' +
    '<circle cx="160" cy="140" r="150" fill="#ffffff" opacity="0.4"/>' +
    '<circle cx="160" cy="140" r="64" fill="#ffe28a"/>' +
    '<rect y="450" width="1200" height="350" fill="url(#grass)"/>' +
    '<path d="M0 520 Q210 400 430 500 T840 495 T1200 470 V560 H0 Z" fill="#aade97" opacity="0.85"/>' +
    '<g stroke="#ffffff" stroke-opacity="0.6" stroke-width="3" fill="none">' +
    '<rect x="90" y="585" width="250" height="160"/><rect x="360" y="585" width="250" height="160"/>' +
    '<rect x="630" y="585" width="250" height="160"/><rect x="900" y="585" width="230" height="160"/>' +
    '</g>' +
    '<g fill="#d8eec4">' +
    '<rect x="150" y="630" width="130" height="80"/><rect x="420" y="645" width="130" height="70"/>' +
    '<rect x="690" y="625" width="130" height="95"/><rect x="950" y="640" width="120" height="75"/>' +
    '</g>' +
    '<circle cx="80" cy="535" r="26" fill="#2e7d32"/><circle cx="80" cy="560" r="30" fill="#256d29"/>' +
    '<circle cx="560" cy="555" r="30" fill="#2e7d32"/><circle cx="1120" cy="530" r="24" fill="#2e7d32"/>' +
    '</svg>';
}
async function getSampleBase() {
  if (sampleBaseCache) return sampleBaseCache;
  sampleBaseCache = await sharp(Buffer.from(sampleSceneSvg())).jpeg({ quality: 90 }).toBuffer();
  return sampleBaseCache;
}
// နမူနာကြည့်ရှုမှု — public (logo/contact info များက website တွင် ပြီးသား public) — cache မလုပ်ရန် no-store
router.get('/photo-watermark-preview', async (req, res) => {
  try {
    const [info, wm] = await Promise.all([getContactInfo(), readPhotoWmSettings()]);
    const base = await getSampleBase();
    const meta = { width: SAMPLE_W, height: SAMPLE_H };
    const composites = await buildPhotoDownloadComposites(meta, info, wm);
    const out = composites.length
      ? await sharp(base).composite(composites).jpeg({ quality: 90 }).toBuffer()
      : base;
    res.set('Content-Type', 'image/jpeg');
    res.set('Cache-Control', 'no-store');
    res.send(out);
  } catch (e) {
    return sendServerError(res, e, 'photo-watermark-preview');
  }
});

export default router;
