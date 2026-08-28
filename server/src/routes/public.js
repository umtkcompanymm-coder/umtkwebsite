import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { query, q1 } from '../db.js';
import { getTokenFromReq, getSecret } from '../middleware/auth.js';
import { sendInquiryEmail, sendInquiryTelegram, SMTP_PRIVATE_KEYS } from '../lib/mail.js';
import { createAlert, unsubscribeAlert } from '../lib/propertyAlerts.js';
import { rateLimit } from '../lib/rateLimit.js';
import { withUrlAll, PHOTOS_COL, COVER_POS_COL } from '../lib/media.js';
import { parseAiQuery, bestNameMatch } from '../lib/aiParse.js';
import { shortCache } from '../lib/publicCache.js';
import { countPropertyView, countKnowledgeView } from '../lib/views.js';
import { getMonetizationConfig, isEffectivelyPaid } from '../lib/monetization.js';
import { buildContactStripSvg, getContactInfo, getLogoBuffer, buildPhotoWatermarkComposite } from '../lib/images.js';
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
  const rows = await query('SELECT key, value FROM settings');
  const s = {};
  for (const r of rows.rows) s[r.key] = r.value;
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
    `SELECT t.id, t.name, t.role, t.content, t.rating, t.agent_id, t.created_at, a.name AS agent_name
     FROM testimonials t LEFT JOIN agents a ON a.id = t.agent_id
     WHERE t.approved = true${agentId ? ' AND t.agent_id = $1' : ''}
     ORDER BY t.sort_order DESC, t.id DESC`,
    agentId ? [agentId] : []
  );
  res.json({ items: rows.rows });
});

router.get('/announcements', shortCache(60 * 1000, 'announcements'), async (req, res) => {
  const placement = req.query.placement ? String(req.query.placement).slice(0, 40) : null;
  const params = [];
  let where = 'active = true';
  if (placement) { where += ` AND placement = $${params.length + 1}`; params.push(placement); }
  const rows = await query(
    `SELECT id, title, message, link, image, video, placement, sort_order, created_at
     FROM announcements WHERE ${where}
     ORDER BY placement, sort_order, id DESC`, params);
  res.json({ items: rows.rows });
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
    `SELECT id, title, body, post_type, excerpt, interviewee, sort_order, category, pinned, cover_emoji, cover_color, views, created_at
     FROM knowledge WHERE ${where}
     ORDER BY pinned DESC, created_at DESC, id DESC`, params
  );
  const items = await Promise.all((rows.rows || []).map(async (a) => {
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
router.get('/properties', async (req, res) => {
  const { q, type, purpose, township, region, ward, land_type, doc_type, min_price, max_price, sort = 'created_at', dir = 'desc', limit = 12, page = 1 } = req.query;
  const where = ["p.is_active = true", "p.status = 'available'"];
  const params = [];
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
  if (min_price) { where.push(`(COALESCE(p.price,0) >= $${params.length+1})`); params.push(parseFloat(min_price)); }
  if (max_price) { where.push(`(COALESCE(p.price,0) <= $${params.length+1})`); params.push(parseFloat(max_price)); }
  const lim = Math.min(parseInt(limit, 10) || 12, 500);
  const off = (Math.max(parseInt(page, 10) || 1, 1) - 1) * lim;
  // Render (cloud DB) round-trip နှေးခြင်းကို လျှော့ရန် — query ၅ ခုလုံး parallel (Promise.all) ပြေးသည်
  // (အရင်က count → rows → townships → regions → wardRows ဆင့်ပြေးလို့ listing တစ်ခုတည်းက 5× ကြာခဲ့သည်)
  const [count, rows, townships, regions, wardRows, regionTownshipRows] = await Promise.all([
    q1(`SELECT COUNT(*)::int AS n FROM properties p WHERE ${where.join(' AND ')}`, params),
    query(
      `SELECT p.id, p.code, p.title, p.type, p.status, p.purpose, p.price, p.rent_price, p.currency,
         p.land_type, p.doc_type,
         p.area_value, p.area_unit, p.area_computed, p.area_computed_unit, p.township, p.region, p.address, p.ward_village,
         p.description, p.bedrooms, p.bathrooms, p.floors, p.facing, p.latitude, p.longitude, p.polygon,
         p.polygon_area_acres, p.polygon_area_sqft, p.tags, p.views, p.updated_at, p.created_at,
         COALESCE((SELECT full_name FROM users WHERE id = p.updated_by), (SELECT full_name FROM users WHERE id = p.created_by), '') AS last_editor_name,
         (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
         ${COVER_POS_COL()} AS cover_pos
       FROM properties p WHERE ${where.join(' AND ')}
       ORDER BY p.${sort === 'price' ? 'price' : 'created_at'} ${dir === 'asc' ? 'ASC' : 'DESC'}
       LIMIT $${params.length+1} OFFSET $${params.length+2}`,
      [...params, lim, off]
    ),
    // ရှိပြီးသား အိမ်ခြံမြေဒေတာ + Administration မှ စီမံထားသော စာရင်း နှစ်မျိုးလုံး (ကြိုထည့်ထားသော မြို့နယ်များ မပေါ်ဘဲ မနေစေရန်)
    query(
      `SELECT DISTINCT township FROM (
         SELECT township FROM properties WHERE is_active=true AND township <> '' AND status='available'
         UNION
         SELECT township FROM locations WHERE township <> ''
       ) t ORDER BY township`),
    query(
      `SELECT DISTINCT region FROM (
         SELECT region FROM properties WHERE is_active=true AND region IS NOT NULL AND region <> '' AND status='available'
         UNION
         SELECT region FROM locations WHERE region <> ''
       ) t ORDER BY region`),
    // ရပ်ကွက်/ကျေးရွာ — flat list + မြို့နယ် → ရပ်ကွက်စာရင်း (မြို့နယ်ရွေးထားလျှင် သက်ဆိုင်ရာ ရပ်ကွက်များသာ ပြရန်)
    query(
      `SELECT township, ward_village FROM (
         SELECT township, ward_village FROM properties WHERE is_active=true AND status='available' AND ward_village IS NOT NULL AND ward_village <> ''
         UNION
         SELECT township, ward FROM locations WHERE ward IS NOT NULL AND ward <> ''
       ) t ORDER BY township, ward_village`),
    // ဒေသ → မြို့နယ်စာရင်း (Website မှာ တိုင်းရွေးရင် သက်ဆိုင်ရာ မြို့နယ်များသာ ပြရန် — cascade filter)
    query(
      `SELECT region, township FROM (
         SELECT region, township FROM properties WHERE is_active=true AND status='available'
           AND region IS NOT NULL AND region <> '' AND township IS NOT NULL AND township <> ''
         UNION
         SELECT region, township FROM locations WHERE region IS NOT NULL AND region <> '' AND township IS NOT NULL AND township <> ''
       ) t ORDER BY region, township`),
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
    total: count.n, items: rows.rows,
    townships: townships.rows.map((r) => r.township), regions: regions.rows.map((r) => r.region),
    wards: allWards, wardByTownship, townshipByRegion,
  });
});

// ---------------- PUBLIC AI SEARCH (Website AI Chat) ----------------
// မြန်မာလို ရိုက်ရုံနဲ့ အိမ်ခြံမြေ ရှာပေးသည် — rule-based parser (အခမဲ့/အကန့်အသတ်မဲ့)
// Gemini မသုံး — public ဖြစ်လို့ daily quota ကုန်စေရန် ရှောင်သည် · spam ကာကွယ်ရန် rate limit ထားသည်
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

async function searchSiteContent(q, propertyIntent = false) {
  const out = { answer: null, articles: [], announcements: [] };

  // 0) Admin FAQ — ထည့်ထားသော မေးခွန်း/စာလုံးများနှင့် အကောင်းဆုံး ကိုက်ညီမှုကို ရှာပြီး တိုက်ရိုက် အဖြေ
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
        return out;
      }
    }
  } catch { /* optional */ }

  // 1) ဆက်သွယ်ရန် — ဖုန်း/လိပ်စာ/email/contact
  if (/ဖုန်း|ဆက်သွယ်|လိပ်စာ|email|address|phone|contact|ဘယ်မှာ|ဘယ်လိုဆက်သွယ်/.test(q)) {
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
    const anns = await query(`SELECT id, title, message FROM announcements WHERE active = true ORDER BY id DESC`);
    const tokens = queryTokens(q);
    const matched = [];
    for (const a of anns.rows) {
      const hay = `${a.title} ${a.message || ''}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) if (hay.includes(tok.toLowerCase())) score++;
      if (score > 0) matched.push({ a, score });
    }
    matched.sort((x, y) => y.score - x.score || y.a.id - x.a.id);
    out.announcements = matched.slice(0, 2).map((m) => ({ id: m.a.id, title: m.a.title, message: excerptText(m.a.message, 120) }));
  } catch { /* optional */ }

  // 5) နှုတ်ဆက်ခြင်း
  if (!out.answer && !out.articles.length && !out.announcements.length && /မင်္ဂလာ|ဟိုင်း|hello|hi\b|ကျေးဇူး/.test(q)) {
    out.answer = '👋 မင်္ဂလာပါ! အိမ်ခြံမြေ ရှာဖွေမှု၊ ကုမ္ပဏီ အကြောင်း၊ ဆက်သွယ်ရန် — ဘာမဆို မေးနိုင်ပါတယ်။';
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

    // — DB query — (website: active + available သာ · အများဆုံး 12 ခု)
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
    const { rows } = await query(
      `SELECT p.id, p.code, p.title, p.type, p.purpose, p.price, p.rent_price, p.currency,
         p.township, p.region, p.area_value, p.area_unit, p.bedrooms, p.updated_at,
         (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
         ${COVER_POS_COL()} AS cover_pos
       FROM properties p WHERE ${where.join(' AND ')} ORDER BY p.updated_at DESC LIMIT 12`, params);
    // — Website အကြောင်းအရာ (အသိပညာ/ကြော်ငြာ/ဆက်သွယ်ရန်) — property နှင့် တွဲ ပြန်
    // property ရည်ရွယ်ချက် (အမျိုးအစား/မြို့နယ်/ဈေး …) ရှိလျှင် ဆောင်းပါး/ကြေညာချက် မရော
    const propertyIntent = Boolean(filters.type || filters.purpose || filters.township || filters.region || filters.max_price || filters.min_price || filters.bedrooms);
    let content = null;
    try { content = await searchSiteContent(q, propertyIntent); } catch { content = null; }
    // တိုက်ရိုက် အဖြေ/ဆောင်းပါး ရှိပြီးသား ဆိုလျှင် — စာရင်းမဲ့ generic property dump (အကုန်ပြ) ကို မပြ
    const contentHit = content && (content.answer || (content.articles && content.articles.length) || (content.announcements && content.announcements.length));
    const items = contentHit && !propertyIntent ? [] : rows;

    res.json({ query: raw, filters, count: items.length, items, content });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---------------- PUBLIC CHATBOT FAQ (suggested question chips) ----------------
// Website AI chat widget မှာ "ဘာမေးရမလဲ" အဖြစ် ပြရန် — active FAQ မေးခွန်းများ + Admin သတ်မှတ်ထားသော chips
// ("ဆက်သွယ်ရန်" chip ကို client ဘက်တွင် အမြဲ ပထမဆုံး ထည့်ပေးသည်)
router.get('/chatbot-faqs', shortCache(60 * 1000, 'chatbot-faqs'), async (req, res) => {
  try {
    const rows = await query(
      `SELECT id, question FROM chatbot_faqs WHERE active = true ORDER BY sort_order ASC, id ASC`);
    const chipRow = await q1(`SELECT value FROM settings WHERE key = $1`, ['chatbot_chips']);
    let chips = [];
    try {
      const a = JSON.parse(chipRow?.value || '[]');
      if (Array.isArray(a)) chips = a.map((c) => String(c).trim()).filter(Boolean).slice(0, 12);
    } catch {}
    res.json({ items: rows.rows, chips });
  } catch (e) {
    res.status(500).json({ error: e.message });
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
    res.status(500).json({ error: e.message });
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
      `SELECT id, township, type, purpose, price, rent_price, area_value, area_unit, is_active
       FROM properties WHERE id = $1`, [id]);
    if (!p) return res.status(404).json({ error: 'Property not found' });

    const kind = p.purpose === 'rent' ? 'rent' : 'sale';
    const priceCol = kind === 'rent' ? 'rent_price' : 'price';
    const actual = Number(p[priceCol]);
    const targetSqft = toSqft(p.area_value, p.area_unit);
    if (!actual || actual <= 0) return res.json({ ok: false, property_id: id, reason: 'no_price' });

    // 1) အမျိုးအစားတူ + မြို့နယ် — ယူနစ်ဈေး (per-sqft) ဖြင့် ယှဉ်
    const sameType = await query(
      `SELECT ${priceCol} AS price, area_value, area_unit FROM properties
       WHERE township = $1 AND type = $2 AND is_active = true AND status = 'available' AND id <> $3
         AND ${priceCol} IS NOT NULL AND ${priceCol} > 0`,
      [p.township, p.type, id]);
    const withArea = sameType.rows.filter((r) => toSqft(r.area_value, r.area_unit) != null);

    let basis = null, estimate = null, sample = 0, medPsf = null;
    if (withArea.length > 0 && targetSqft) {
      const psfs = withArea.map((r) => Number(r.price) / toSqft(r.area_value, r.area_unit));
      medPsf = median(psfs);
      if (medPsf) { estimate = medPsf * targetSqft; basis = 'type_area'; sample = withArea.length; }
    }
    if (estimate == null && sameType.rows.length) {
      estimate = median(sameType.rows.map((r) => Number(r.price)));
      basis = 'type'; sample = sameType.rows.length;
    }
    if (estimate == null) {
      const all = await query(
        `SELECT ${priceCol} AS price FROM properties
         WHERE township = $1 AND is_active = true AND status = 'available'
           AND ${priceCol} IS NOT NULL AND ${priceCol} > 0`,
        [p.township]);
      if (all.rows.length) { estimate = median(all.rows.map((r) => Number(r.price))); basis = 'township'; sample = all.rows.length; }
    }
    if (estimate == null) return res.json({ ok: false, property_id: id, reason: 'no_comparables' });

    const diffPct = ((actual - estimate) / estimate) * 100;
    res.json({
      ok: true, property_id: id, township: p.township, type: p.type, kind, basis,
      sample, estimate, actual, diff_pct: diffPct, med_psf: medPsf,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ---------------- PUBLIC FEATURED (ထိပ်တန်း ကြော်ငြာ) ----------------
// Website ရှေ့မျက်နှာစာ အတွက် — လက်ရှိ featured (featured_until အနာဂတ်) + available + active စာရင်းများကို
// သက်တမ်း နီးကပ်လာ (လက်ကျန် ရက်နည်း → ရက်များသော) စဉ်ဖြင့် ပြန်သည် (နေရာယူထားသော ကြော်ငြာများကို ထိပ်ဆုံးပြရန်)
// "အားလုံးကြည့်ရန်" ကတ္တားတွင် featured စာရင်းများကို ရှေ့ဆုံး ပြသလိုလျှင် "/api/public/properties?featured=1" သုံးနိုင်သည်
router.get('/properties/featured', async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 6, 50);
  const rows = await query(
    `SELECT p.id, p.code, p.title, p.type, p.status, p.purpose, p.price, p.rent_price, p.currency,
       p.land_type, p.doc_type, p.area_value, p.area_unit, p.area_computed, p.area_computed_unit,
       p.township, p.region, p.ward_village, p.facing, p.bedrooms, p.bathrooms, p.floors, p.tags, p.updated_at,
       p.featured_until,
       (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
       ${COVER_POS_COL()} AS cover_pos
     FROM properties p
     WHERE p.is_active = true AND p.status = 'available'
       AND p.featured_until IS NOT NULL AND p.featured_until > now()
     ORDER BY p.featured_until ASC
     LIMIT $1`, [limit]
  );
  res.json({ items: rows.rows });
});

// ---------------- PUBLIC AGENT PROFILES (Public Marketplace) ----------------
// ပြင်ပ Agent/Company အကောင့်များ — လက်ရှိ တက်ကြွသော စာရင်းရှိသူများသာ စာရင်းတွင် ပေါ်သည်
// ဤ list က monetization mode/agent plan ပေါ် မူတည်၍ ချက်ချင်း ပြောင်းရသောကြောင့် မကက်ရှ်ပါ
// (60s cache ကြောင့် paid mode ပြောင်းပြီးမှ အဟောင်း phone ပေါက်နေမည်)
router.get('/agents', async (req, res) => {
  const rows = await query(
    `SELECT u.id, u.full_name, u.agency_name, u.agent_verified, u.phone, u.avatar,
            u.plan_tier, u.plan_until,
            (SELECT COUNT(*)::int FROM properties p WHERE p.owner_user_id = u.id AND p.is_active = true AND p.status = 'available') AS listing_count,
            (SELECT COALESCE(SUM(p.views),0)::int FROM properties p WHERE p.owner_user_id = u.id) AS total_views,
            u.created_at
     FROM users u
     WHERE u.role = 'agent' AND u.active = true
       AND EXISTS (SELECT 1 FROM properties p WHERE p.owner_user_id = u.id AND p.is_active = true)
     ORDER BY listing_count DESC, u.id
     LIMIT 200`
  );
  // Monetization — free agent ၏ ဖုန်းကို directory တွင် မပြ (paid မှသာ)
  const cfg = await getMonetizationConfig();
  for (const a of rows.rows) {
    a.direct_contact = isEffectivelyPaid(a, cfg);
    // plan_paid — လစဉ်ကြေး အမှန်တကယ် ပေးထားမှသာ true (free mode တွင် အားလုံး direct ဖြစ်သော်လည်း လစဉ်ကြေး ပေးထားသည်ဟု မဆိုလို)
    a.plan_paid = a.plan_tier === 'paid' && (!a.plan_until || new Date(a.plan_until) > new Date());
    if (!a.direct_contact) a.phone = '';
    delete a.plan_tier; delete a.plan_until;
  }
  res.json({ items: rows.rows });
});

router.get('/agents/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const agent = await q1(
    `SELECT u.id, u.full_name, u.email, u.phone, u.agency_name, u.agent_verified, u.avatar,
            u.plan_tier, u.plan_until, u.created_at
     FROM users u WHERE u.id = $1 AND u.role = 'agent' AND u.active = true`, [id]);
  if (!agent) return res.status(404).json({ error: 'Agent not found' });
  // Monetization — agent ၏ ဖုန်း/အီးမေးလ်ကို ဖောက်သည်က တိုက်ရိုက် မြင်ခွင့်ရှိမရှိ
  const cfg = await getMonetizationConfig();
  agent.direct_contact = isEffectivelyPaid(agent, cfg);
  // Monetization — free agent ၏ ဖုန်း/အီးမေးလ်ကို ဖောက်သည်က မမြင်ရ
  if (!agent.direct_contact) { agent.phone = ''; agent.email = ''; }
  const listings = await query(
    `SELECT p.id, p.code, p.title, p.type, p.status, p.purpose, p.price, p.rent_price, p.currency,
       p.area_value, p.area_unit, p.area_computed, p.area_computed_unit, p.township, p.region, p.ward_village,
       p.facing, p.bedrooms, p.bathrooms, p.floors, p.tags, p.updated_at,
       (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
       ${COVER_POS_COL()} AS cover_pos
     FROM properties p
     WHERE p.owner_user_id = $1 AND p.is_active = true AND p.status = 'available'
     ORDER BY p.featured_until DESC NULLS LAST, p.updated_at DESC`,
    [id]
  );
  const testimonials = await query(
    `SELECT id, name, role, content, rating, created_at FROM testimonials WHERE agent_id = $1 ORDER BY created_at DESC LIMIT 10`,
    [id]
  );
  res.json({ agent, listings: listings.rows, testimonials: testimonials.rows });
});

// ---------------- PUBLIC PROPERTY DETAIL ----------------
// ============================================================
//  PUBLIC PROPERTY DETAIL — view counting (unique visitor)
// ============================================================
router.get('/properties/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) return res.status(404).json({ error: 'Property not found' });
  const row = await q1(
    `SELECT p.*,
       COALESCE((SELECT full_name FROM users WHERE id = p.updated_by), (SELECT full_name FROM users WHERE id = p.created_by), '') AS last_editor_name
     FROM properties p WHERE p.id = $1 AND p.is_active = true`, [id]);
  if (!row) return res.status(404).json({ error: 'Property not found' });
  // Monetization — စာရင်းပိုင်ရှင် (ပြင်ပ agent) ရှိလျှင် တိုက်ရိုက် ဆက်သွယ်ခွင့်ရှိမရှိ ထည့်ပေးသည်
  // (owner info ပါ — paid agent ကို ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်၊ free agent ကို Company မှတဆင့်)
  let owner = null;
  let directContact = false;
  if (row.owner_user_id) {
    const cfg = await getMonetizationConfig();
    const o = await q1(
      `SELECT id, full_name, phone, email, agency_name, agent_verified, avatar, plan_tier, plan_until
       FROM users WHERE id = $1 AND active = true`, [row.owner_user_id]);
    if (o) {
      directContact = isEffectivelyPaid(o, cfg);
      owner = {
        id: o.id, name: o.full_name,
        // Monetization — တိုက်ရိုက် ဆက်သွယ်ခွင့်မရှိသော (free) agent ၏ ဖုန်း/အီးမေးလ်ကို ဖောက်သည်ကို မပေါက်စေရ
        phone: directContact ? (o.phone || '') : '',
        email: directContact ? (o.email || '') : '',
        agency: o.agency_name || '', verified: !!o.agent_verified, avatar: o.avatar || '',
      };
    }
  }
  row.direct_contact = directContact;
  row.owner = owner;
  // media + related — parallel (Render round-trip နှေးခြင်း လျှော့ရန်) · views counter ကို fire-and-forget လုပ်သည် (page load ကို မထိခိုက်စေရ)
  const [media, related] = await Promise.all([
    query(`SELECT * FROM property_media WHERE property_id = $1 ORDER BY is_cover DESC, id`, [id]),
    query(
      `SELECT id, title, code, price, rent_price, township, type, purpose, polygon_area_acres,
         (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
         ${COVER_POS_COL()} AS cover_pos
       FROM properties p WHERE is_active=true AND status='available' AND township = $1 AND id <> $2
       ORDER BY updated_at DESC LIMIT 4`, [row.township, id]),
  ]);
  // Website ကြည့်ရှုမှု — bot ဖယ် · IP တစ်ခု ၂၄ နာရီအတွင်း ၁ ကြိမ်သာ (unique visitor)
  // fire-and-forget — page load ကို မထိခိုက်စေရန် · response ထဲမှာ DB ထဲက လက်ရှိတန်ဖိုး ပြသည်
  countPropertyView(id, req).catch(() => {});
  res.json({ property: row, media: withUrlAll(media.rows), related: related.rows });
});

// ---------------- PUBLIC LISTING REPORT (🚩 scam/spam သတင်းပို့) ----------------
// Website မှ စာရင်းတစ်ခုကို သတင်းပို့နိုင်သည် — rate-limit (IP ၁ နာရီ ၅ ကြိမ်) ·
// admin မှ /app/reports တွင် ကြည့်၍ ဖြေရှင်း (resolve) သို့မဟုတ် စာရင်း ဖျက် (takedown) လုပ်သည်
const reportLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, keyPrefix: 'report', message: 'သတင်းပို့မှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

router.post('/properties/:id/report', reportLimit, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) return res.status(404).json({ error: 'Property not found' });
  const prop = await q1('SELECT id FROM properties WHERE id = $1 AND is_active = true', [id]);
  if (!prop) return res.status(404).json({ error: 'Property not found' });
  const b = req.body || {};
  const reason = String(b.reason || '').trim();
  if (!reason) return res.status(400).json({ error: 'အကြောင်းရင်း ရွေးပါ' });
  await q1(
    `INSERT INTO property_reports (property_id, reason, details, reporter_name, reporter_phone)
     VALUES ($1,$2,$3,$4,$5)`,
    [id, reason.slice(0, 100), String(b.details || '').trim().slice(0, 2000),
     String(b.name || '').trim().slice(0, 100), String(b.phone || '').trim().slice(0, 50)]
  );
  res.status(201).json({ ok: true, message: 'သတင်းပို့ပြီးပါပြီ — စီမံခန့်ခွဲသူအဖွဲ့က စစ်ဆေးပါမည်' });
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
  const name = String(b.name || '').trim();
  const content = String(b.content || '').trim();
  if (!name) return res.status(400).json({ error: 'အမည် ထည့်ပါ' });
  if (!content) return res.status(400).json({ error: 'ချီးကျူးစာ ထည့်ပါ' });
  const rating = Math.max(1, Math.min(5, parseInt(b.rating, 10) || 5));
  const row = await q1(
    `INSERT INTO testimonials (name, role, content, rating, approved, sort_order, created_by)
     VALUES ($1,$2,$3,$4,false,0,NULL) RETURNING id`,
    [name.slice(0, 120), String(b.role || '').trim().slice(0, 120), content.slice(0, 2000), rating]
  );
  res.status(201).json({ ok: true, id: row.id, message: 'ချီးကျူးစာ ပေးပို့ပြီးပါပြီ — အတည်ပြုပြီးမှ ပြသပါမည်' });
});

// ---------------- INQUIRY ----------------
router.post('/inquiries', inquiryLimit, async (req, res) => {
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ error: 'အမည် ထည့်ရပါမည်' });
  if (!b.phone && !b.email) return res.status(400).json({ error: 'ဖုန်းနံပါတ် သို့မဟုတ် အီးမေးလ် ထည့်ရပါမည်' });
  // Monetization — စာရင်းပိုင်ရှင် (agent) က တိုက်ရိုက် ဆက်သွယ်ခွင့်ရှိသူ မဟုတ်လျှင်
  // မေးမြန်းချက်ကို Company (UMTK) မှတဆင့်သာ လက်ခံပြီး agent ၏ inbox ထဲ မပေါက်စေရ
  let routedTo = 'agent';
  try {
    const pid = b.property_id ? parseInt(b.property_id, 10) : null;
    if (pid) {
      const ownerRow = await q1(
        `SELECT u.id, u.plan_tier, u.plan_until FROM properties p
         JOIN users u ON u.id = p.owner_user_id AND u.active = true
         WHERE p.id = $1`, [pid]);
      if (ownerRow) {
        const cfg = await getMonetizationConfig();
        if (!isEffectivelyPaid(ownerRow, cfg)) routedTo = 'company';
      }
    }
  } catch (e) {
    console.error('inquiry routing failed:', e.message);
  }
  const row = await q1(
    `INSERT INTO inquiries (property_id, name, phone, email, message, routed_to) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [b.property_id ? parseInt(b.property_id, 10) : null, b.name, b.phone || '', b.email || '', b.message || '', routedTo]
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

// ---------------- WANTED LISTING (ဝယ်လိုသူ လိုအပ်ချက်စာရင်း) ----------------
// Buyer များက လိုချင်သော အိမ်ခြံမြေကို တင်နိုင်သည် — agents များက admin မှ ကြည့်၍ ကိုက်ညီသော စာရင်းနှင့် တွဲ/ဆက်သွယ်နိုင်
const wantedLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, keyPrefix: 'wanted', message: 'တင်မှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });
router.post('/wanted', wantedLimit, async (req, res) => {
  const b = req.body || {};
  if (!b.name) return res.status(400).json({ error: 'အမည် ထည့်ရပါမည်' });
  if (!b.phone && !b.email) return res.status(400).json({ error: 'ဖုန်းနံပါတ် သို့မဟုတ် အီးမေးလ် ထည့်ရပါမည်' });
  const purpose = ['sale', 'rent', 'both'].includes(b.purpose) ? b.purpose : 'sale';
  const currency = String(b.currency || 'MMK').toUpperCase().slice(0, 5) || 'MMK';
  const row = await q1(
    `INSERT INTO wanted_listings (name, phone, email, property_type, purpose, region, township,
       budget_min, budget_max, currency, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [b.name, b.phone || '', b.email || '', b.property_type || '', purpose, b.region || '', b.township || '',
     b.budget_min != null && b.budget_min !== '' ? Number(b.budget_min) : null,
     b.budget_max != null && b.budget_max !== '' ? Number(b.budget_max) : null,
     currency, b.notes || '']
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
        const type = purpose === 'rent' ? 'renter' : purpose === 'both' ? 'both' : 'buyer';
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

// ---------------- PROPERTY ALERTS (စာရင်းအသစ် အကြောင်းကြားချက်) ----------------
const alertLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 10, keyPrefix: 'alert', message: 'အကြောင်းကြားချက် စာရင်းသွင်းမှု များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ' });

router.post('/alerts', alertLimit, async (req, res) => {
  const b = req.body || {};
  const email = String(b.email || '').trim();
  const phone = String(b.phone || '').trim();
  if (!email && !phone) return res.status(400).json({ error: 'အီးမေးလ် သို့မဟုတ် ဖုန်းနံပါတ် ထည့်ရပါမည်' });
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'အီးမေးလ် ပုံစံ မမှန်ပါ' });
  const row = await createAlert({
    email, phone,
    township: b.township, region: b.region, purpose: b.purpose, type: b.type,
    maxPriceLakh: b.max_price_lakh,
  });
  res.status(201).json({ ok: true, id: row.id, message: 'စာရင်းသွင်းပြီးပါပြီ — ကိုက်ညီသော စာရင်းအသစ် ပေါ်တိုင်း အကြောင်းကြားပါမည်' });
});

// unsubscribe — link တွင် token ပါသော်လည်း GET ဖြင့် ဖွင့်ရုံပဲ
router.get('/alerts/unsubscribe', async (req, res) => {
  const token = String(req.query.token || '').trim();
  if (!token) return res.status(400).json({ error: 'token မရှိပါ' });
  await unsubscribeAlert(token);
  res.json({ ok: true, message: 'အကြောင်းကြားချက်မှ ဖြုတ်ပြီးပါပြီ' });
});

// ---------------- PHOTO DOWNLOAD (logo watermark + contact strip on-the-fly) ----------------
// ဓာတ်ပုံ download လုပ်တဲ့အခါ — (၁) အပေါ်ညာဘက်ထောင့်တွင် Company Logo watermark
// (photo_watermark ဖွင့်ထားမှ) + (၂) အောက်ခြေ contact strip — ဖိုင်ထဲကို ရိုက်သွင်းပေးသည်။
// (upload ချိန်တွင် မရိုက်တော့ပါ — မူရင်းပုံ သန့်သန့် သိမ်း၊ website က client overlay ဖြင့် ပြသည်)
router.get('/download-photo/:filename', async (req, res) => {
  try {
    const { filename } = req.params;
    if (!filename || /[\\/\.]{2}|\.\./.test(filename)) return res.status(400).json({ error: 'Invalid filename' });
    const filePath = path.join(UPLOAD_DIR, 'photo', filename);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Photo not found' });
    const info = await getContactInfo();
    const wmRow = await q1(`SELECT value FROM settings WHERE key = 'photo_watermark'`);
    const wmOn = !wmRow || wmRow.value !== '0';
    const hasContact = !!(info.company || info.phones.length || info.email || info.website);
    if (!wmOn && !hasContact) {
      // watermark ရော contact info ပါ မလိုအပ်ရင် မူရင်းပုံ ပြန်ပေး
      return res.sendFile(filePath);
    }
    const meta = await sharp(filePath).metadata();
    if (!meta.width || !meta.height) return res.sendFile(filePath);
    const composites = [];
    if (wmOn) {
      const logoBuf = await getLogoBuffer();
      const wm = await buildPhotoWatermarkComposite(meta, logoBuf);
      if (wm && wm.length) composites.push(...wm);
    }
    if (hasContact) {
      const { svg, stripH } = buildContactStripSvg(meta.width, info);
      const strip = await sharp(Buffer.from(svg)).png().toBuffer();
      composites.push({ input: strip, left: 0, top: Math.max(0, meta.height - stripH) });
    }
    if (!composites.length) return res.sendFile(filePath);
    const result = await sharp(filePath).composite(composites).toBuffer();
    const mime = filename.endsWith('.webp') ? 'image/webp' : filename.endsWith('.png') ? 'image/png' : 'image/jpeg';
    res.set('Content-Type', mime);
    res.set('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(result);
  } catch (e) {
    console.error('[download-photo] failed:', e.message);
    res.sendFile(path.join(UPLOAD_DIR, 'photo', req.params.filename));
  }
});

export default router;
