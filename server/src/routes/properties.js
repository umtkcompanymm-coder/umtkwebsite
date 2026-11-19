import { Router } from 'express';
import multer from 'multer';
import { query, q1, pool } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { isAdminRole } from '../../../shared/roles.js';
// 🔐 ownership (2026-10-23) — non-admin က ကိုယ့်ပိုင် property/media ကိုသာ ပြင်/တင်နိုင်
import { canWriteProperty } from '../lib/propertyOwnership.js';
import { logActivity } from '../lib/audit.js';
import { recordPropertyChanges } from '../lib/history.js';
import { computePolygonAreas, formatArea } from '../lib/area.js';
import { getCodePrefix, formatPropertyCode } from '../lib/codegen.js';
import { buildBrandedPdfFile, pdfPageOptions } from '../lib/pdf.js';
import { safeUnlink, streamFileAndDelete } from '../lib/tempArtifacts.js';
import { withUrlAll, PHOTOS_COL, COVER_POS_COL, COVER_ZOOM_COL } from '../lib/media.js';
import { getSmtpConfig, sendMail, escapeHtml } from '../lib/mail.js';
import { readSheet, isBlankCell, xlsxBuffer, xlsxFile, XLSX_MIME } from '../lib/excel.js';
import { verifyUploadContent, verifyUploadSize } from '../middleware/upload.js';
import { hasForeignLetters } from '../lib/myanmarText.js';
import { insertAd } from './ads.js';
import { sendServerError } from '../lib/httpError.js';
import { notifySavedSearchMatches } from '../lib/propertyAlerts.js';
// 🚩 Listing reports (Website 🚩 Report) — admin list query (db-health နှင့် တူညီသော SQL)
import { listPropertyReports } from '../lib/propertyReports.js';
import { insertPropertyRow, codeAssignSql } from '../lib/propertyInsert.js';
// 🗑 ဖျက်ခြင်း ဘေးကင်းရေး — transaction ရှိလျှင် block · စကားဝှက် အတည်ပြု · မီဒီယာ ဖိုင် ရှင်း
import { getDeleteImpact, deletePropertyGuarded, deletePropertyRow } from '../lib/propertyDeletion.js';
// 🌐 Data i18n — ဘာသာပြန် (title/description/address…) ကို i18n JSONB ထဲ သိမ်း (မြန်မာ မထိ)
import { normalizeI18nInput } from '../lib/i18n.js';
// 💰 Excel import — ဈေးနှုန်း (သိန်း/ကျပ်) နှင့် 1 စတုရန်းပေ ဈေး ဖြေရှင်းမှု (pure · test ရှိ)
import { resolvePriceKyat, resolvePerSqft, perSqftOf } from '../lib/importMoney.js';

const router = Router();
router.use(requireAuth);

// ---------------- Online ကြော်ငြာမှတ်တမ်း (property form မှ အများအပြား ထည့်နိုင်ရန်) ----------------
// req.body.ads (array) ကို ဦးစားပေး — မရှိလျှင် flat ad_id/ad_website (အရင်ပုံစံ) ကို list ၁ ခုအဖြစ် ပြောင်း
// row တစ်ခုချင်းစီ — နောက်ဆုံးကြော်ငြာနှင့် အတိအကျတူပါက ထပ်မထည့် (re-save တိုင်း duplicate မဖြစ်စေရန်) ·
// ပြောင်းလဲပါက insertAd က အဟောင်းကို superseded ပြောင်းပြီး မှတ်တမ်းသစ် ထည့်သည် (ဈေးနှုန်းသမိုင်း)
export async function syncPropertyAds(req, propertyId, body, fallback) {
  const list = Array.isArray(body?.ads)
    ? body.ads.filter((a) => a && (a.ad_id || a.ad_website || a.agent_name))
    : [];
  const entries = list.length
    ? list
    : (body?.ad_id || body?.ad_website ? [body] : []);
  const fallbackPrice = fallback?.price ?? null;
  const fallbackCurrency = fallback?.currency || 'MMK';
  const fallbackAgent = fallback?.agent_name || '';
  const fallbackPhone = fallback?.agent_phone || '';

  for (const raw of entries) {
    try {
      // ကြော်ငြာဈေး — သီးသန့် ထည့်ထားလျှင် ၎င်း၊ မထည့်ရလျှင် အိမ်ခြံမြေဈေးကို သုံးမည်
      const price = (raw.ad_price !== undefined && raw.ad_price !== '')
        ? raw.ad_price : fallbackPrice;
      // ဆင်တူ active ကြော်ငြာ (ad_id+website သို့မဟုတ် agent+website) — အတိအကျတူပါက မထည့်
      const keyField = raw.ad_id ? 'ad_id' : 'agent_name';
      const same = await q1(
        `SELECT id FROM ads
         WHERE property_id = $1 AND status = 'active'
           AND LOWER(BTRIM(COALESCE(${keyField}, ''))) = LOWER(BTRIM($2::text))
           AND LOWER(BTRIM(COALESCE(ad_website, ''))) = LOWER(BTRIM(COALESCE($3::text, '')))
           AND COALESCE(price, -1) = COALESCE($4::numeric, -1)
           AND COALESCE(ad_date, '1900-01-01') = COALESCE($5::date, '1900-01-01')
         LIMIT 1`,
        [propertyId, String(raw.ad_id || raw.agent_name || ''), raw.ad_website || '', price ?? null, raw.ad_date || null]
      );
      if (same) continue;
      await insertAd(req, propertyId, {
        ...raw,
        price,
        currency: raw.ad_currency || fallbackCurrency,
        agent_name: fallbackAgent || raw.agent_name || '',
        agent_phone: fallbackPhone || raw.agent_phone || '',
      });
    } catch (e) {
      console.error('[auto-ad] sync failed:', e.message); /* property ကို မပျက်စေရ */
    }
  }
}

// 📐 ဧရိယာ ပြသမှု — စာရင်းသွင်းတုန်း တန်ဖိုးအတိုင်း (ယူနစ် မပြောင်း) — lib/areaDisplay.js
import { areaDisplay } from '../lib/areaDisplay.js';
// 📥 ဧရိယာ ကော်လံ parser — export ဖိုင် ("40×60 ပေ") ကို ပြန်သွင်းတင်သည့်အခါ ဧရိယာ မပျောက်စေရ
import { parseAreaCell } from '../lib/importAreaCell.js';

const PROPERTY_FIELDS = [
  'code', 'title', 'type', 'status', 'purpose', 'price', 'rent_price', 'currency',
  'area_value', 'area_unit', 'description', 'address', 'township', 'region',
  'latitude', 'longitude', 'google_map_url', 'polygon', 'bedrooms', 'bathrooms',
  'floors', 'facing', 'owner_name', 'owner_phone', 'agent_name', 'agent_phone', 'agent_phone2', 'building_name', 'ward_village',
  'street',
  'lot_no', 'parcel_no', 'land_type', 'doc_type', 'owner_status',
  'dim_length', 'dim_width', 'frontage_ft', 'price_per_sqft', 'entry_date',
  'fb_url', 'tiktok_url', 'youtube_url', 'instagram_url', 'linkedin_url', 'x_url',
  'tags', 'features', 'is_active',
  'project_status', 'payment_plan',   // 🆕 New Projects — pre-sale/တည်ဆောက်နေသော project + installment plan
  'i18n',                             // 🌐 English/中文 ဘာသာပြန် (JSONB) — မြန်မာ မူရင်း ကော်လံများ မထိ
];

export function pickProperty(body) {
  const out = {};
  for (const f of PROPERTY_FIELDS) {
    if (body[f] !== undefined) out[f] = body[f];
  }
  // 🌐 i18n — မသိသော ဘာသာ/အကွက် ကျပြီး လုံခြုံသော shape သို့ ပြောင်း။
  // shape မမှန်လျှင် အကွက်ကို ဖြုတ် — ဘာသာပြန် အဟောင်း ကို မတော်တဆ ဖျက်မပစ်ရ (undefined = မထိ)
  if (out.i18n !== undefined) {
    const tr = normalizeI18nInput(out.i18n, 'properties');
    if (tr.ok) out.i18n = tr.value;
    else delete out.i18n;
  }
  // normalize types — '' ကို null သို့ ပြောင်း (numeric column တွင် '' ထည့်၍မရ)
  const numOr = (v, dflt) => (v === undefined || v === null || v === '') ? dflt : (parseFloat(v) || dflt);
  if (out.price !== undefined) out.price = numOr(out.price, 0);
  if (out.rent_price !== undefined) out.rent_price = numOr(out.rent_price, 0);
  for (const f of ['latitude', 'longitude']) {
    if (out[f] !== undefined) out[f] = numOr(out[f], null);
  }
  if (out.area_value !== undefined) out.area_value = numOr(out.area_value, 0);
  for (const f of ['bedrooms', 'bathrooms', 'floors']) {
    if (out[f] !== undefined) out[f] = (out[f] === undefined || out[f] === null || out[f] === '') ? 0 : (parseInt(out[f], 10) || 0);
  }
  for (const f of ['dim_length', 'dim_width', 'frontage_ft', 'price_per_sqft']) {
    if (out[f] !== undefined) out[f] = numOr(out[f], null);
  }
  if (out.tags !== undefined && Array.isArray(out.tags) === false && typeof out.tags === 'string') {
    out.tags = out.tags.split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (out.features !== undefined && typeof out.features === 'string') {
    try { out.features = JSON.parse(out.features); } catch { out.features = {}; }
  }
  if (out.polygon !== undefined && typeof out.polygon === 'string') {
    try { out.polygon = JSON.parse(out.polygon); } catch { out.polygon = null; }
  }
  // Data သွင်းသည့်နေ့ — ဗလာဆိုလျှင် null
  if (out.entry_date !== undefined && (out.entry_date === '' || out.entry_date === null)) out.entry_date = null;
  return out;
}

// After save: compute polygon areas and store them
export async function applyPolygonAreas(id, polygon) {
  if (!polygon) return;
  const c = computePolygonAreas(polygon);
  await q1(
    `UPDATE properties SET polygon_area_acres=$1, polygon_area_sqft=$2, polygon_area_sqm=$3, area_computed=$4, area_computed_unit='acres' WHERE id=$5`,
    [c.acres, c.sqft, c.sqm, c.acres, id]
  );
}

// ---------- DUPLICATE DETECTION ----------
// code သည် auto-generated (PR-0001…) ဖြစ်လို့ code နှင့်သာ ကာကွယ်၍မရ — နေရာဒေသ အချက်အလက်များဖြင့် စစ်သည်:
//   (၁) အိမ်/အကွက်အမှတ် (lot_no) ရှိလျှင် → တိုင်း + မြို့နယ် + ရပ်ကွက် + lot_no + အကျယ်အဝန်း (ဖြည့်ထားသော field အကုန် တူရမည်)
//   (၂) lot_no မရှိလျှင် → တိုင်း + မြို့နယ် + ရပ်ကွက် + အကျယ်အဝန်း + လိပ်စာ (အနည်းဆုံး ၂ ခု ရှိမှ စစ်နိုင်သည်)
//
// ⚠️ **ဈေးကွဲစာရင်း (2026-09-24)** — နေရာ (တိုင်း/မြို့နယ်/ရပ်ကွက်/လမ်း/အိမ်အမှတ်) တူသော်လည်း
// **ဈေးနှုန်း မတူ** (သို့) **စာရွက်စာတမ်း အမျိုးအစား မတူ** လျှင် duplicate **မမှတ်ပါ** —
// ဒေသတူ ဈေးကွဲ (ဥပမာ — နေရာတူ ဈေးအသစ် ပြန်စစ်ချက်) သည် သီးသန့် စာရင်းအသစ် အနေဖြင့် ထည့်ခွင့် ရှိရမည်။
// · price/doc_type နှစ်ဖက်လုံး ဖြည့်ထားမှ နှိုင်းယှဉ်သည် (ဖြည့်မထားလျှင် အရင်အတိုင်း စစ်သည်)
// · currency မတူလျှင်လည်း (MMK ↔ USD) ဈေးကွဲဟု မှတ်သည် — ဒေသတူ ဈေးကွဲ
export async function findDuplicateProperty(f, excludeId = null, ownerOnly = null) {
  const norm = (s) => (s === undefined || s === null ? '' : String(s).trim().toLowerCase());
  const num = (v) => (v === undefined || v === null || v === '' ? null : parseFloat(v));
  const conds = [];
  const params = [];
  // ဈေးနှုန်း/စာရွက်စာတမ်း မတူလျှင် duplicate မမှတ်ရန် — WHERE ထဲ **ဈေးတူရမည်** ကန့်သတ်ချက် ထည့်သည်
  // (ဈေးကွဲလျှင် row ရှာမတွေ့ → duplicate မဟုတ် → အသစ်ထည့်ခွင့်)
  const isRent = norm(f.purpose) === 'rent';
  const newPrice = isRent ? num(f.rent_price) : num(f.price);
  const priceCol = isRent ? 'rent_price' : 'price';
  const newCurrency = norm(f.currency) || 'mmk';
  if (newPrice !== null && newPrice !== 0) {
    params.push(newCurrency);
    conds.push(`LOWER(BTRIM(COALESCE(p.currency, 'mmk'))) = LOWER(BTRIM($${params.length}))`);
    params.push(newPrice);
    conds.push(`COALESCE(p.${priceCol}, 0) = $${params.length}::numeric`);
  }
  const newDoc = norm(f.doc_type);
  if (newDoc) {
    params.push(newDoc);
    conds.push(`LOWER(BTRIM(COALESCE(p.doc_type, ''))) = LOWER(BTRIM($${params.length}))`);
  }
  const pushText = (col, v) => {
    const s = norm(v);
    if (!s) return;
    params.push(s);
    conds.push(`LOWER(BTRIM(COALESCE(p.${col}, ''))) = LOWER(BTRIM($${params.length}))`);
  };
  // ဧရိယာ နှိုင်းယှဉ်မှု — ယူနစ်မတူညီလျှင်လည်း (ဥပမာ ဧကနှင့် စတုရန်းပေ) ကိုက်ညီစေရန် နှစ်ဖက်လုံး ဧကအဖြစ် ပြောင်းသည်
  const toAcres = (v, unit) => {
    const n = num(v);
    if (n === null || !isFinite(n)) return null;
    switch (String(unit || '').toLowerCase()) {
      case 'sqft': return n / 43560;
      case 'sqm': return n / 4046.8564224;
      case 'perches': return n / 160;
      default: return n; // acres / အခြား
    }
  };
  const pushArea = (v) => {
    const acres = toAcres(v, f.area_unit);
    if (acres === null) return;
    params.push(acres);
    conds.push(`ABS(COALESCE(
        CASE p.area_unit
          WHEN 'acres' THEN p.area_value
          WHEN 'sqft' THEN p.area_value / 43560
          WHEN 'sqm' THEN p.area_value / 4046.8564224
          WHEN 'perches' THEN p.area_value / 160
          ELSE p.area_value END, 0) - $${params.length}::numeric) < 0.005`);
  };

  // ဒေသ ကိုက်ညီမှု ကန့်သတ်ချက်များ (ဈေး/doc_type မပါ — အောက်တွင် သီးသန့် ရေတွက်သည်)
  const geoStart = conds.length;
  if (norm(f.lot_no)) {
    // (၁) lot_no ပါ — lot_no + နောက်ထပ် အနည်းဆုံး ၁ ခု (ဥပမာ မြို့နယ်/ဧရိယာ) ရှိမှ စစ်သည်
    pushText('region', f.region);
    pushText('township', f.township);
    pushText('ward_village', f.ward_village);
    pushText('lot_no', f.lot_no);
    pushArea(f.area_value);
    if (conds.length - geoStart < 2) return null; // lot_no တစ်ခုတည်း — မြို့နယ်ကွဲချိန် မှားမရှာစေရန်
  } else {
    // (၂) lot_no မပါ — တိုင်း/မြို့နယ်/ရပ်ကွက်/ဧရိယာ/လိပ်စာ အနည်းဆုံး ၃ ခု ရှိမှ စစ်သည်
    // (မြို့နယ်+တိုင်း ၂ ခုတည်းဖြင့် မစစ် — ထိုမြို့နယ်ရှိ အခြားစာရင်းများကို မှားပိတ်နိုင်သည်)
    pushText('region', f.region);
    pushText('township', f.township);
    pushText('ward_village', f.ward_village);
    pushText('address', f.address);
    pushArea(f.area_value);
    if (conds.length - geoStart < 3) return null; // သတ်မှတ်ချက် မလုံလောက် — မစစ်နိုင်
  }
  if (conds.length === 0) return null;
  if (excludeId) { params.push(parseInt(excludeId, 10)); conds.push(`p.id <> $${params.length}`); }
  // Public Marketplace — agent က ကိုယ့်စာရင်းများကြားတွင်သာ duplicate စစ်သည် (internal စာရင်းများနှင့် မထိခိုက်)
  if (ownerOnly) { params.push(parseInt(ownerOnly, 10)); conds.push(`p.owner_user_id = $${params.length}`); }
  const row = await q1(
    `SELECT p.id, p.code, p.title, p.region, p.township, p.ward_village, p.lot_no, p.area_value
     FROM properties p WHERE ${conds.join(' AND ')} ORDER BY p.updated_at DESC LIMIT 1`,
    params
  );
  return row || null;
}

export const dupMsg = (d) =>
  `တူညီသော စာရင်း ရှိနေပြီးသားပါ — ${d.code || '#' + d.id} (${d.title || ''}) · ${[d.region, d.township, d.ward_village].filter(Boolean).join('၊ ') || 'နေရာမှတ်တမ်း'}`;

// ဧရိယာ filter — ရိုက်ထည့်ထားသော ဧရိယာ (area_value) ကို ယူနစ်အလိုက် ဧက အဖြစ် ပြောင်း၍ နှိုင်းယှဉ်သည်
// (မြေပုံတွက်ချက်မှု area_computed မရှိမှသာ နောက်ဆက်တွဲအနေဖြင့် သုံးသည်)
const AREA_ACRES_SQL = `COALESCE(
    CASE p.area_unit
      WHEN 'acres' THEN p.area_value
      WHEN 'sqft' THEN p.area_value / 43560
      WHEN 'sqm' THEN p.area_value / 4046.8564224
      WHEN 'perches' THEN p.area_value / 160
      ELSE p.area_value END,
    p.area_computed, 0)`;

// ⚠️ ဧရိယာ မကိုက်ညီ filter — dim_length×dim_width (စတုရန်းပေ) နှင့် area_value (ယူနစ်အလိုက်
// စတုရန်းပေ အဖြစ် ပြောင်း) ကွာဟမှု 1% (အနည်းဆုံး 1 စတုရန်းပေ) ကျော်လျှင် “မကိုက်ညီ” ဟု မှတ်သည်။
// ⚠️ client/src/lib/areaMismatch.js နှင့် ကိန်းဂဏန်းများ တူညီရမည် — server/test/area-display.test.js က စစ်သည်
const AREA_SQFT_SQL = `(CASE p.area_unit
      WHEN 'acres' THEN p.area_value * 43560
      WHEN 'sqft' THEN p.area_value
      WHEN 'sqm' THEN p.area_value * 10.763910416709722
      WHEN 'perches' THEN p.area_value * 272.25
      WHEN 'hectares' THEN p.area_value * 107639.10416709722
      ELSE NULL END)`;
const AREA_MISMATCH_SQL = `(p.dim_length > 0 AND p.dim_width > 0 AND p.area_value > 0
      AND ${AREA_SQFT_SQL} IS NOT NULL
      AND ABS(p.dim_length * p.dim_width - ${AREA_SQFT_SQL}) > GREATEST(p.dim_length * p.dim_width * 0.01, 1))`;

// ---------------- LIST ----------------
router.get('/', requirePerm('properties.view'), async (req, res) => {
  const { q, type, status, purpose, township, ward, agent, min_price, max_price, min_area, max_area,
          area_mismatch, page = 1, per_page = 20, sort = 'created_at', dir = 'desc', client = 0, land_type, doc_type } = req.query;
  const where = ['1=1'];
  const params = [];

  if (client === '1') where.push('p.client_count > 0');

  if (q) {
    where.push(`(p.title ILIKE $${params.length + 1} OR p.code ILIKE $${params.length + 1} OR p.region ILIKE $${params.length + 1}
      OR p.township ILIKE $${params.length + 1} OR p.ward_village ILIKE $${params.length + 1} OR p.address ILIKE $${params.length + 1}
      OR p.owner_name ILIKE $${params.length + 1} OR p.description ILIKE $${params.length + 1}
      OR EXISTS (SELECT 1 FROM unnest(p.tags) t WHERE t ILIKE $${params.length + 1}))`);
    params.push(`%${q}%`);
  }
  const add = (cond, val) => { where.push(cond); params.push(val); };
  if (type) add(`p.type = $${params.length + 1}`, type);
  // virtual status values — available_sale / available_rent → status + purpose combined filter
  if (status === 'available_sale') { add(`p.status = $${params.length + 1}`, 'available'); add(`p.purpose = $${params.length + 1}`, 'sale'); }
  else if (status === 'available_rent') { add(`p.status = $${params.length + 1}`, 'available'); add(`p.purpose = $${params.length + 1}`, 'rent'); }
  else if (status) add(`p.status = $${params.length + 1}`, status);
  if (purpose) add(`p.purpose = $${params.length + 1}`, purpose);
  if (land_type) add(`p.land_type = $${params.length + 1}`, land_type);
  if (doc_type) add(`p.doc_type = $${params.length + 1}`, doc_type);
  if (township) add(`p.township ILIKE $${params.length + 1}`, `%${township}%`);
  if (ward) add(`p.ward_village ILIKE $${params.length + 1}`, `%${ward}%`);
  if (agent) add(`p.agent_name ILIKE $${params.length + 1}`, `%${agent}%`);
  if (min_price) add(`(COALESCE(p.price,0) >= $${params.length + 1})`, parseFloat(min_price));
  if (max_price) add(`(COALESCE(p.price,0) <= $${params.length + 1})`, parseFloat(max_price));
  if (min_area) add(`(${AREA_ACRES_SQL} >= $${params.length + 1})`, parseFloat(min_area));
  if (max_area) add(`(${AREA_ACRES_SQL} <= $${params.length + 1})`, parseFloat(max_area));
  // ⚠️ ဧရိယာ မကိုက်ညီ — dims နှင့် area_value မကိုက်သော စာရင်းများသာ
  if (area_mismatch === '1') where.push(AREA_MISMATCH_SQL);

  const whereSql = where.join(' AND ');
  const allowedSorts = ['created_at', 'updated_at', 'price', 'area_value', 'title', 'views', 'township', 'ward_village'];
  const sortCol = allowedSorts.includes(sort) ? sort : 'created_at';
  const dirSql = dir === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(parseInt(per_page, 10) || 20, 500);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;

  const count = await q1(
    `SELECT COUNT(*)::int AS n FROM properties p WHERE ${whereSql}`,
    params
  );

  const rows = await query(
    `SELECT p.*, u.full_name AS creator_name,
       COALESCE((SELECT full_name FROM users WHERE id = p.updated_by), (SELECT full_name FROM users WHERE id = p.created_by), '') AS last_editor_name,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.property_id = p.id) AS transaction_count,
       (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
       ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom
     FROM properties p
     LEFT JOIN users u ON u.id = p.created_by
     WHERE ${whereSql}
     ORDER BY p.${sortCol} ${dirSql}
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  res.json({
    total: count.n,
    page: parseInt(page, 10) || 1,
    per_page: limit,
    items: rows.rows,
  });
});

// ---------------- LOCATIONS (existing values for datalists) ----------------
// အိမ်ခြံမြေဒေတာမှ ရသော စာရင်း + Administration မှ စီမံထားသော locations စာရင်း နှစ်မျိုးလုံး ပေါင်းပြသည်
// ⭐ Agent (Portal) များလည်း ဒီ list ကို ရယူနိုင် (PropertyForm တစ်ခုတည်း သုံးစေရန်) — staff များမှာ properties.view လို
const locationsGuard = (req, res, next) => (req.user?.role === 'agent' ? next() : requirePerm('properties.view')(req, res, next));
router.get('/locations', locationsGuard, async (req, res) => {
  const rows = await query(
    `SELECT DISTINCT region, township, ward_village FROM properties
     WHERE (region IS NOT NULL AND region <> '')
        OR (township IS NOT NULL AND township <> '')
        OR (ward_village IS NOT NULL AND ward_village <> '')
     ORDER BY 1, 2, 3`
  );
  const managed = await query(
    `SELECT DISTINCT region, township, ward FROM locations
     WHERE region <> '' OR township <> '' OR ward <> ''`
  );
  const regions = new Set();
  const townships = new Set();
  const wards = new Set();
  const landTypes = new Set();
  // cascade filter (တိုင်း → မြို့နယ် → ရပ်ကွက်) အတွက် mapping
  const townshipsByRegion = new Map();
  const wardsByTownship = new Map();
  const addT = (region, township) => { if (region && township) { if (!townshipsByRegion.has(region)) townshipsByRegion.set(region, new Set()); townshipsByRegion.get(region).add(township); } };
  const addW = (township, ward) => { if (township && ward) { if (!wardsByTownship.has(township)) wardsByTownship.set(township, new Set()); wardsByTownship.get(township).add(ward); } };
  for (const r of rows.rows) {
    if (r.region) regions.add(r.region);
    if (r.township) townships.add(r.township);
    if (r.ward_village) wards.add(r.ward_village);
    addT(r.region, r.township);
    addW(r.township, r.ward_village);
  }
  for (const r of managed.rows) {
    if (r.region) regions.add(r.region);
    if (r.township) townships.add(r.township);
    if (r.ward) wards.add(r.ward);
    addT(r.region, r.township);
    addW(r.township, r.ward);
  }
  const lt = await query(`SELECT DISTINCT land_type FROM properties WHERE land_type IS NOT NULL AND land_type <> '' ORDER BY 1`);
  for (const r of lt.rows) if (r.land_type) landTypes.add(r.land_type);
  const sortMy = (a, b) => a.localeCompare(b, 'my');
  const mapObj = (m) => Object.fromEntries([...m.entries()].map(([k, v]) => [k, [...v].sort(sortMy)]));
  res.json({
    regions: [...regions].sort(sortMy),
    townships: [...townships].sort(sortMy),
    wards: [...wards].sort(sortMy),
    landTypes: [...landTypes].sort(sortMy),
    townshipsByRegion: mapObj(townshipsByRegion),
    wardsByTownship: mapObj(wardsByTownship),
  });
});

// ---------------- SEARCH TERMS (existing values for key-search datalist) ----------------
router.get('/search-terms', requirePerm('properties.view'), async (req, res) => {
  const cap = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 10), 500);
  // SQL တွင် ကန့်သတ် — ဇယားတစ်ခုလုံး စကင်လုပ်နေခြင်းကို ရှောင်သည်
  // (JS cap သည် အတူတူပင် — အသစ်ဆုံး cap ခုမှ ဖတ်သည်နှင့် တူညီ)
  const rows = await query(
    `SELECT title, code, owner_name, township FROM properties
     ORDER BY updated_at DESC LIMIT $1`,
    [cap]
  );
  const titles = new Set();
  const codes = new Set();
  const owners = new Set();
  const townships = new Set();
  for (const r of rows.rows) {
    if (r.title) titles.add(r.title);
    if (r.code) codes.add(r.code);
    if (r.owner_name) owners.add(r.owner_name);
    if (r.township) townships.add(r.township);
  }
  // key search (q) က title/code/township/owner_name ကို ရှာသည် — အားလုံးကို စာရင်းတစ်ခုတည်းတွင် စုပြီး အသစ်ဆုံးမှ စသည်
  const all = new Set();
  [...codes, ...titles, ...townships, ...owners].forEach((t) => { if (t) all.add(t); });
  res.json({ terms: [...all].slice(0, cap) });
});

// ---------------- SIMILAR (ဆင်တူစာရင်း — Online ကြော်ငြာများ ထပ်နေမှု ကာကွယ်ရန်) ----------------
// မြို့နယ် + ရပ်ကွက် + လမ်း + အိမ်အမှတ် ဖြင့် ရှာပြီး — စာရင်းအသစ်ထည့်ခါနီး "ဒါ တူတူပဲလား?" ကြည့်ရန်
router.post('/similar', requirePerm('properties.view'), async (req, res) => {
  const { township, ward_village, street, lot_no, exclude_id } = req.body || {};
  const t = String(township || '').trim();
  const w = String(ward_village || '').trim();
  const st = String(street || '').trim();
  const lot = String(lot_no || '').trim();
  const items = [];
  if (!t && !w && !st && !lot) return res.json({ items });

  // (က) အိမ်အမှတ် (lot_no) အတိအကျ တူ — သေချာသော တွဲ (lot_no တစ်ခုတည်း ဖြင့်လည်း)
  if (lot) {
    const r = await query(
      `SELECT p.id, p.code, p.title, p.township, p.ward_village, p.street, p.lot_no, p.price, p.currency, p.status, p.purpose
       FROM properties p
       WHERE LOWER(BTRIM(COALESCE(p.lot_no,''))) = LOWER(BTRIM($1))
         AND p.id <> COALESCE($2::int, 0)
       ORDER BY p.updated_at DESC LIMIT 10`,
      [lot, exclude_id ? parseInt(exclude_id, 10) : null]
    );
    for (const x of r.rows) items.push({ ...x, match: 'lot', reason: 'အိမ်/အကွက်အမှတ် တူညီ' });
  }
  // (ခ) မြို့နယ် + ရပ်ကွက် + လမ်း တူ — ဖြစ်နိုင်ခြေ တွဲ (lot_no မပါသော ကြော်ငြာများ)
  if (t && (w || st)) {
    const conds = [`LOWER(BTRIM(COALESCE(p.township,''))) = LOWER(BTRIM($1))`];
    const params = [t, exclude_id ? parseInt(exclude_id, 10) : null];
    if (w) { conds.push(`LOWER(BTRIM(COALESCE(p.ward_village,''))) = LOWER(BTRIM($${params.length + 1}))`); params.push(w); }
    if (st) { conds.push(`LOWER(BTRIM(COALESCE(p.street,''))) = LOWER(BTRIM($${params.length + 1}))`); params.push(st); }
    const r = await query(
      `SELECT p.id, p.code, p.title, p.township, p.ward_village, p.street, p.lot_no, p.price, p.currency, p.status, p.purpose
       FROM properties p
       WHERE ${conds.join(' AND ')} AND p.id <> COALESCE($2::int, 0)
       ORDER BY p.updated_at DESC LIMIT 10`,
      params
    );
    for (const x of r.rows) {
      if (items.some((i) => i.id === x.id)) continue;
      items.push({ ...x, match: 'location', reason: 'မြို့နယ်/ရပ်ကွက်/လမ်း တူညီ' });
    }
  }
  res.json({ items });
});

// ---------------- COMPARE ----------------
router.get('/compare', requirePerm('properties.view'), async (req, res) => {
  const ids = String(req.query.ids || '').split(',').map((s) => parseInt(s, 10)).filter(Boolean);
  if (!ids.length) return res.json({ items: [] });
  const rows = await query(
    `SELECT p.*,
       COALESCE((SELECT full_name FROM users WHERE id = p.updated_by), (SELECT full_name FROM users WHERE id = p.created_by), '') AS last_editor_name,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.property_id = p.id) AS transaction_count,
       (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
       ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom
     FROM properties p WHERE p.id = ANY($1::int[])`,
    [ids]
  );
  res.json({ items: rows.rows });
});

// ---------------- IMPORT (xlsx / csv) ----------------
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
// ဖိုင်တစ်ခု၏ headers + နမူနာ rows — client မှာ App field ↔ Excel column ရွေးရန်
router.post('/import/preview', requirePerm('properties.import'), upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'File is required' });
  let parsed;
  try {
    parsed = await readSheet(file.buffer);
  } catch (e) {
    return res.status(400).json({ error: 'File could not be read. Use .xlsx or .csv' });
  }
  // header မရှိသော ကော်လံများ (__colN) ကို mapping dropdown မှာ မပေါ်စေရန် ဖယ်ထုတ်သည်
  const headers = (parsed.rows.length ? Object.keys(parsed.rows[0]) : parsed.headerRow.map(String)).filter((h) => !h.startsWith('__col'));
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('__col')));
  res.json({ headers, sample: parsed.rows.slice(0, 3).map(clean), totalRows: parsed.rows.length });
});

router.post('/import', requirePerm('properties.import'), upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'File is required' });
  // mapping — { AppField: 'ExcelColumn' } JSON (client မှ ပို့သည်) — မပါလျှင် နာမည်မျိုးစုံ auto-detect
  let mapping = null;
  try { mapping = req.body?.mapping ? JSON.parse(req.body.mapping) : null; } catch { mapping = null; }
  let rows = [];
  try {
    rows = (await readSheet(file.buffer)).rows;
  } catch (e) {
    return res.status(400).json({ error: 'File could not be read. Use .xlsx or .csv' });
  }
  const created = [];
  const errors = [];
  const duplicates = []; // ထပ်နေလို့ မတင်ခဲ့သော row များ (result summary တွင် သီးခြား ပြမည်)
  let autoTitleCount = 0; // ခေါင်းစဉ် ဗလာဖြစ်၍ အလိုအလျောက် ဖန်တီးပေးခဲ့သော အရေအတွက်
  let priceLakhRows = 0; // "ဈေးနှုန်း" ကော်လံကို သိန်းအဖြစ် ဖတ်ပြီး ကျပ် ပြောင်းခဲ့သော row အရေအတွက်
  const prefix = await getCodePrefix();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    // mapping ပါလျှင် — App field → Excel column အတိုင်း ဖတ်သည် (မြေပုံဆွဲမထားသော field → ဗလာ)
    // mapping မပါလျှင် — နာမည်မျိုးစုံ (အင်္ဂလိပ်/မြန်မာ) auto-detect
    const pick = (f, aliases) => {
      if (mapping) {
        const col = mapping[f];
        // function (ဥပမာ 'constructor' ကဲ့သို့) သို့မဟုတ် ရှိမရှိ စစ် — cell ဒေတာသာ လက်ခံမည်
        const v = col && typeof r[col] !== 'function' ? r[col] : undefined;
        return v !== undefined && v !== null ? v : '';
      }
      for (const a of aliases) {
        const v = r[a];
        if (v !== undefined && v !== null && v !== '') return v;
      }
      return '';
    };
    const pickNum = (f, aliases) => numOrNull(pick(f, aliases));
    // Date — Excel serial number / JS Date / string (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY) → 'YYYY-MM-DD'
    const pickDate = (f, aliases) => {
      const v = pick(f, aliases);
      if (v === undefined || v === null || v === '') return null;
      if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
      if (typeof v === 'number' && isFinite(v) && v > 10000 && v < 60000) {
        // Excel serial date (epoch 1899-12-30) → UTC date parts (timezone မပြောင်းရန်)
        const d = new Date(Math.round((v - 25569) * 86400 * 1000));
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      }
      const s = String(v).trim();
      let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
      if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      const d = new Date(s);
      return isNaN(d) ? null : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    // Defense-in-depth — readSheet မှာလည်း စစ်ထားပြီးဖြစ်သော်လည်း၊
    // ဒီနေရာတွင်လည်း (၁) ဗလာတန်း နှင့် (၂) header မရှိသော ကော်လံများ၌သာ
    // အကြောင်းအရာ ရှိသော တန်းများကို ကျော်မည်။
    const rowKeys = Object.keys(r); // __excelRow သည် non-enumerable ဖြစ်၍ Object.keys တွင် မပါ
    const hasData = rowKeys.some((k) => !isBlankCell(r[k]));
    if (!hasData) continue; // အကြောင်းအရာ လုံးဝမပါသော တန်း
    if (rowKeys.length > 0 && rowKeys.every((k) => k.startsWith('__col'))) continue; // header မရှိသော ကော်လံ၌သာ အကြောင်းအရာ ရှိသော တန်း
    // title ဗလာဖြစ်နေလျှင် — row ထဲမှ ရှိသော ဒေတာများမှ အလိုအလျောက် ဖန်တီးပေးသည်
    // (ဥပမာ: 'မြောက်ဒဂုံ 3.5 RC အရောင်း' = မြို့နယ် + အမျိုးအစား + ရည်ရွယ်ချက်)
    // ဒါကြောင့် ဒေတာရှိသော်လည်း ခေါင်းစဉ်မထည့်ထားသော စာရင်းများ import လုပ်နိုင်သည်။
    let title = pick('title', ['title', 'Title', 'ခေါင်းစဉ်']);
    const wasAutoTitled = !title;
    if (!title) {
      const rawType = pick('type', ['type', 'အမျိုးအစား']);
      const parts = [
        pick('township', ['township', 'မြို့နယ်']) || pick('region', ['region']),
        rawType,
        purposeLabel(pick('purpose', ['purpose', 'ရည်ရွယ်ချက်'])),
      ].filter(Boolean);
      title = parts.join(' ') || 'အိမ်ခြံမြေ';
    }
    // 🆕 project_status mapping — မြန်မာ/အင်္ဂလိပ် စာလုံးများကို canonical value သို့ ပြောင်း (မသိပါက '' ထား)
    const mapProjectStatus = (v) => {
      const s = String(v || '').trim().toLowerCase();
      if (!s) return '';
      if (['pre_sale', 'pre-sale', 'presale', 'ကြိုတင်အရောင်း'].includes(s)) return 'pre_sale';
      if (['under_construction', 'under construction', 'constructing', 'တည်ဆောက်နေဆဲ'].includes(s)) return 'under_construction';
      if (['completed', 'done', 'finished', 'ပြီးစီးပြီး'].includes(s)) return 'completed';
      return '';
    };
    const currency = (String(pick('currency', ['currency', 'ငွေကြေး']) || 'MMK').toUpperCase()) || 'MMK';
    // ကြေးနှုန်း · ဧရိယာ · ယူနစ် — 1 စတုရန်းပေ ဈေး auto တွက်ရန် အရင် ဆွဲထုတ်သည်
    // 🆕 "ဈေးနှုန်း" ကော်လံသည် သိန်းဖြင့် ရေးထားလျှင် (MMK · 1 သိန်းအောက်) — မှတ်မိပြီး
    // ကျပ် (×100,000) ပြောင်းသည် ⇒ 1sqft ဈေး မှန်ကန်စွာ တွက်နိုင်သည် (lib/importMoney.js)
    const priceRes = importPrice(pick, currency);
    const price = priceRes.price;
    if (priceRes.lakhDetected) priceLakhRows++;
    // 📐 ဧရိယာ — ကော်လံထဲမှာ export စာသား ("40×60 ပေ" · "2,400 စတုရန်းပေ") ပါလျှင်
    // တန်ဖိုး+ယူနစ်+အလျားအနံ အဖြစ် ခွဲထုတ်သည် (ယခင် — "40×60 ပေ" ကို parseFloat
    // လုပ်သည့်အစား 40 ဟု အလိုအလျောက်ယူသွားသဖြင့် ဧရိယာ မှားစားမှု ဖြစ်နိုင်သည်)
    const rawAreaCell = pick('area_value', ['area_value', 'ဧရိယာ']);
    const parsedArea = parseAreaCell(rawAreaCell, mapUnit);
    const areaValue = parsedArea ? parsedArea.value : null;
    // ယူနစ်ကို canonical (acres/sqft/sqm/perches) သို့ ပြောင်း — Excel တွင် 'စတုရန်းပေ' ရေးထားလည် ကိုက်သည်
    // (သီးသန့် 'area_unit' ကော်လံရှိလျှင် အဲဒါက ဦးစွာ — မရှိမှ ဧရိယာစာသားထဲမှ ယူနစ်ကို ယူသည်)
    const areaUnit = mapUnit(pick('area_unit', ['area_unit', 'ယူနစ်'])) || parsedArea?.unit || 'acres';
    const dimLength = pickNum('dim_length', ['dim_length']) ?? parsedArea?.dim_length ?? null;
    const dimWidth = pickNum('dim_width', ['dim_width']) ?? parsedArea?.dim_width ?? null;
    // 🆕 Excel တွင် 1sqft ဈေး ကော်လံ မပါ/ဗလာဖြစ်လျှင် ဈေး ÷ ဧရိယာ ဖြင့် အလိုအလျောက် တွက်သည်
    // (ယခင် — import လုပ်ပြီးလျှင် ဤအကွက် ဗလာကျန်ခဲ့သဖြင့် ဖောင်တွင် ယူနစ်/ဈေး ပြန်ရွေးမှ ပေါ်လာသည်)
    // ကော်လံ ပါလျှင် — ကျပ်/သိန်း ကွာဟမှုကို resolvePerSqft က ဖြေရှင်းသည် (0.94 သိန်း → 94,000 ကျပ်)
    const pricePerSqft = resolvePerSqft({
      explicit: pick('price_per_sqft', PER_SQFT_ALIASES),
      computed: perSqftOf(price, areaValue, areaUnit, mapUnit),
      currency,
    });
    const body = {
      title,
      code: pick('code', ['code', 'ကုဒ်']),
      type: mapType(pick('type', ['type', 'အမျိုးအစား']) || 'land'),
      status: mapStatus(pick('status', ['status', 'အခြေအနေ']) || 'available'),
      purpose: mapPurpose(pick('purpose', ['purpose', 'ရည်ရွယ်ချက်']) || 'sale'),
      price,
      rent_price: pickNum('rent_price', ['rent_price', 'ငှားဈေး']),
      currency,
      area_value: areaValue,
      area_unit: areaUnit,
      description: pick('description', ['description', 'ဖော်ပြချက်']),
      address: pick('address', ['address', 'လိပ်စာ']),
      township: pick('township', ['township', 'မြို့နယ်']),
      region: pick('region', ['region']),
      bedrooms: pickNum('bedrooms', ['bedrooms']),
      bathrooms: pickNum('bathrooms', ['bathrooms']),
      floors: pickNum('floors', ['floors']),
      facing: pick('facing', ['facing']),
      owner_name: pick('owner_name', ['owner_name', 'ပိုင်ရှင်အမည်']),
      owner_phone: pick('owner_phone', ['owner_phone', 'ပိုင်ရှင်ဖုန်း']),
      agent_name: pick('agent_name', ['agent_name', 'အကျိုးဆောင်အမည်']),
      agent_phone: pick('agent_phone', ['agent_phone', 'အကျိုးဆောင်ဖုန်း']),
      // ဒုတိယ ဆက်သွယ်ရန် နံပါတ် — Excel/CSV import တွင်လည်း ပါစေ (Social Post Import နည်းတူ)
      agent_phone2: pick('agent_phone2', ['agent_phone2', 'အကျိုးဆောင်ဖုန်း ၂', 'အကျိုးဆောင်ဖုန်း၂', 'ဖုန်း ၂']),
      building_name: pick('building_name', ['building_name', 'အဆောက်အဦးအမည်']),
      ward_village: pick('ward_village', ['ward_village', 'ရပ်ကွက်/ကျေးရွာ']),
      street: pick('street', ['street', 'လမ်း']),
      lot_no: pick('lot_no', ['lot_no', 'အကွက်အမှတ်']),
      parcel_no: pick('parcel_no', ['parcel_no', 'မြေကွက်အမှတ်']),
      land_type: pick('land_type', ['land_type', 'မြေအမျိုးအစား']),
      doc_type: pick('doc_type', ['doc_type', 'စာရွက်စာတမ်းအမျိုးအစား']),
      owner_status: pick('owner_status', ['owner_status']),
      dim_length: dimLength,
      dim_width: dimWidth,
      frontage_ft: pickNum('frontage_ft', ['frontage_ft']),
      price_per_sqft: pricePerSqft,
      latitude: pickNum('latitude', ['latitude']),
      longitude: pickNum('longitude', ['longitude']),
      tags: String(pick('tags', ['tags']) || '').split(',').map((s) => s.trim()).filter(Boolean),
      entry_date: pickDate('entry_date', ['entry_date', 'entry date', 'Data သွင်းသည့်နေ့', 'နေ့']),
      // 🆕 New Projects — pre_sale / under_construction / completed (မြန်မာလိုလား လင့်ခ် စစ်သည်)
      project_status: mapProjectStatus(pick('project_status', ['project_status', 'Project အခြေအနေ'])),
      payment_plan: pick('payment_plan', ['payment_plan', 'အရစ်ကျ စနစ်', 'အရစ်ကျ']),
    };
    // နေရာတူ စာရင်း ရှိပြီးသားလား — တိုင်း/မြို့နယ်/ရပ်ကွက်/lot_no/ဧရိယာ/လိပ်စာဖြင့် စစ်ပြီး ထပ်နေသော row ကို ကျော်သည်
    const dupRow = await findDuplicateProperty(body);
    if (dupRow) {
      // ⏭️ Duplicate — error မဟုတ် (ဒေတာ အဆင်ပြေသည် — ရှိပြီးသား ဖြစ်နေသည်) — summary တွင် သီးခြား ရေတွက်ပြမည်
      duplicates.push({ row: r.__excelRow ?? i + 2, code: dupRow.code || `#${dupRow.id}`, title: dupRow.title || '' });
      continue;
    }
    // 🔑 Code တူညီပြီးသားလား — code သည် UNIQUE constraint ရှိသဖြင့် အရင်စစ် (duplicate အဖြစ် သတ်မှတ် — error မဖြစ်စေ)
    if (body.code) {
      const codeDup = await q1('SELECT id, code, title FROM properties WHERE LOWER(BTRIM(code)) = LOWER(BTRIM($1))', [body.code]);
      if (codeDup) {
        duplicates.push({ row: r.__excelRow ?? i + 2, code: codeDup.code || `#${codeDup.id}`, title: codeDup.title || '' });
        continue;
      }
    }
    try {
      const ins = await q1(
        `INSERT INTO properties (code, title, type, status, purpose, price, rent_price, currency, area_value, area_unit,
          description, address, township, region, bedrooms, bathrooms, floors, facing, owner_name, owner_phone,
          agent_name, agent_phone, building_name, ward_village, lot_no, parcel_no, land_type, doc_type, owner_status,
          dim_length, dim_width, frontage_ft, price_per_sqft, latitude, longitude,      tags, entry_date, project_status, payment_plan, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40) RETURNING id, code, title, entry_date`,
        [body.code || null, title, body.type, body.status, body.purpose, body.price, body.rent_price, body.currency,
         body.area_value, body.area_unit, body.description, body.address, body.township, body.region,
         body.bedrooms, body.bathrooms, body.floors, body.facing, body.owner_name, body.owner_phone,
         body.agent_name, body.agent_phone,
         body.building_name, body.ward_village, body.lot_no, body.parcel_no, body.land_type, body.doc_type, body.owner_status,
         body.dim_length, body.dim_width, body.frontage_ft, body.price_per_sqft,
         body.latitude, body.longitude, body.tags, body.entry_date, body.project_status, body.payment_plan, req.user.id]
      );
      // Data သွင်းသည့်နေ့ ထည့်လိုက်လျှင် — Last Update ကို ထိုနေ့မှ စတွက်ရန် (form နှင့် တူညီ)
      if (ins.entry_date) {
        // entry_date သည် ယနေ့/အနာဂတ် (မြန်မာစံတော်ချိန်) ဖြစ်လျှင် updated_at = now() — အခုမှ ထည့်လိုက်သော စာရင်း
        // ကို "နာရီအနည်းငယ်ခန့်က" ဟု မပြစေရန် · အတိတ်ရက်ဖြစ်မှသာ ထိုနေ့ သန်းခေါင်ယံမှ စတွက်ရန် (နောက်ကြောင်းပြန် data သွင်းရန်)
        const upd = await q1(
          `UPDATE properties SET updated_at =
             CASE WHEN $1::date < (now() AT TIME ZONE 'Asia/Yangon')::date
                  THEN $1::date AT TIME ZONE 'Asia/Yangon'
                  ELSE now() END
           WHERE id = $2 RETURNING updated_at`,
          [ins.entry_date, ins.id]
        );
        if (upd) ins.updated_at = upd.updated_at;
      }
      // လမ်း — INSERT ပြီးနောက် သီးခြား UPDATE (param နံပါတ်များ မရွေ့စေရန်)
      if (body.street) {
        await q1('UPDATE properties SET street = $1 WHERE id = $2', [body.street, ins.id]);
      }
      if (!ins.code) {
        const code = formatPropertyCode(prefix, ins.id);
        await q1('UPDATE properties SET code=$1 WHERE id=$2', [code, ins.id]);
        ins.code = code;
      }
      created.push(ins);
      if (wasAutoTitled) autoTitleCount++; // အောင်မြင်စွာ ထည့်ပြီးမှသာ အရေအတွက် မြှင့်သည်
    } catch (e) {
      errors.push({ row: r.__excelRow ?? i + 2, message: e.message });
    }
  }
  await logActivity(req.user, 'import_properties', 'property', null, { created: created.length, duplicates: duplicates.length, errors: errors.length, autoTitled: autoTitleCount });
  res.json({ ok: true, created: created.length, duplicates, duplicatesCount: duplicates.length, errors, autoTitled: autoTitleCount, priceLakhRows });
});

// ---------------- EXPORT ----------------
// DATE ကို YYYY-MM-DD (local timezone) အဖြစ် ဖော်မတ်ရန် — toISOString က UTC ဖြစ်၍ မြန်မာ (UTC+6:30) တွင် တစ်ရက် နောက်ပြန်ကျတတ်သည်
function fmtYmd(d) {
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  const dt = typeof d === 'string' ? new Date(d) : new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Export/Email များ အတွက် ဘုံ filter + sort ဆောက်လုပ်မှု — list (GET /api/properties) နှင့် တူညီသော စည်းမျဉ်း
function buildPropFilter(src) {
  const { q, type, status, purpose, region, township, ward, agent, min_price, max_price, min_area, max_area, area_mismatch, land_type, doc_type, sort = 'created_at', dir = 'desc' } = src;
  const where = ['1=1'];
  const params = [];
  if (q) { where.push(`(p.title ILIKE $${params.length+1} OR p.code ILIKE $${params.length+1} OR p.township ILIKE $${params.length+1})`); params.push(`%${q}%`); }
  if (type) { where.push(`p.type = $${params.length+1}`); params.push(type); }
  // virtual status values — available_sale / available_rent → status + purpose combined filter
  if (status === 'available_sale') { where.push(`p.status = $${params.length+1} AND p.purpose = $${params.length+2}`); params.push('available', 'sale'); }
  else if (status === 'available_rent') { where.push(`p.status = $${params.length+1} AND p.purpose = $${params.length+2}`); params.push('available', 'rent'); }
  else if (status) { where.push(`p.status = $${params.length+1}`); params.push(status); }
  if (purpose) { where.push(`p.purpose = $${params.length+1}`); params.push(purpose); }
  if (land_type) { where.push(`p.land_type = $${params.length+1}`); params.push(land_type); }
  if (doc_type) { where.push(`p.doc_type = $${params.length+1}`); params.push(doc_type); }
  if (region) { where.push(`p.region ILIKE $${params.length+1}`); params.push(`%${region}%`); }
  if (township) { where.push(`p.township ILIKE $${params.length+1}`); params.push(`%${township}%`); }
  if (ward) { where.push(`p.ward_village ILIKE $${params.length+1}`); params.push(`%${ward}%`); }
  if (agent) { where.push(`p.agent_name ILIKE $${params.length+1}`); params.push(`%${agent}%`); }
  if (min_price) { where.push(`(COALESCE(p.price,0) >= $${params.length+1})`); params.push(parseFloat(min_price)); }
  if (max_price) { where.push(`(COALESCE(p.price,0) <= $${params.length+1})`); params.push(parseFloat(max_price)); }
  if (min_area) { where.push(`(${AREA_ACRES_SQL} >= $${params.length+1})`); params.push(parseFloat(min_area)); }
  if (max_area) { where.push(`(${AREA_ACRES_SQL} <= $${params.length+1})`); params.push(parseFloat(max_area)); }
  // ⚠️ ဧရိယာ မကိုက်ညီ — list (GET /api/properties) နှင့် တူညီသော စည်းမျဉ်း (Excel/PDF export လည်း လိုက်နာသည်)
  if (area_mismatch === '1') where.push(AREA_MISMATCH_SQL);
  // List (GET /api/properties) နှင့် တူညီသော sort စည်းမျဉ်း — export က လက်ရှိစာရင်း အစီအစဉ်အတိုင်း ထွက်သည်
  const allowedSorts = ['created_at', 'updated_at', 'price', 'area_value', 'title', 'views', 'township', 'ward_village'];
  const sortCol = allowedSorts.includes(sort) ? sort : 'created_at';
  const dirSql = dir === 'asc' ? 'ASC' : 'DESC';
  return { where, params, sortCol, dirSql };
}

// Properties PDF — download (export/pdf) ရော email ရော နှစ်နေရာမှာ သုံးရန် ခွဲထုတ်
// PDF ထဲ ပါမည့် ကော်လံများ — client မှ `cols` (ကော်မာ ခွဲထားသော key စာရင်း) ဖြင့် ရွေးနိုင်သည်
const PDF_COLUMNS = [
  { key: 'code', header: 'ကုဒ်', width: 52 },
  { key: 'title', header: 'ခေါင်းစဉ်', width: 92 },
  { key: 'type', header: 'အမျိုးအစား', width: 52, align: 'center' },
  { key: 'status', header: 'အခြေအနေ', width: 52, align: 'center' },
  { key: 'purpose', header: 'ရည်ရွယ်ချက်', width: 48, align: 'center' },
  { key: 'township', header: 'မြို့နယ်', width: 52 },
  { key: 'region', header: 'တိုင်း/ဒေသ', width: 52 },
  { key: 'ward', header: 'ရပ်ကွက်', width: 52 },
  { key: 'area', header: 'ဧရိယာ', width: 56 },
  { key: 'price', header: 'ဈေးနှုန်း', width: 68, money: true, align: 'right' },
  { key: 'views', header: 'ကြည့်ရှုမှု', width: 44, align: 'center' },
  { key: 'agent_name', header: 'အကျိုးဆောင်', width: 64 },
  { key: 'agent_phone', header: 'အကျိုးဆောင် ဖုန်း', width: 64 },
  { key: 'owner_name', header: 'ပိုင်ရှင်', width: 64 },
  { key: 'owner_phone', header: 'ပိုင်ရှင် ဖုန်း', width: 64 },
  { key: 'transaction_count', header: 'အရောင်းအဝယ်', width: 48, align: 'center' },
  { key: 'entry_date', header: 'Data သွင်းနေ့', width: 56, align: 'center' },
  { key: 'updated_at', header: 'Last Update', width: 56, align: 'center' },
];
const DEFAULT_PDF_COLS = ['code', 'title', 'type', 'status', 'township', 'area', 'price', 'agent_name', 'transaction_count', 'entry_date', 'updated_at'];
const PDF_COL_KEYS = new Set(PDF_COLUMNS.map((c) => c.key));

async function buildPropertiesPdf(src, user) {
  const { where, params, sortCol, dirSql } = buildPropFilter(src);
  const rows = await query(
    `SELECT p.*, (SELECT COUNT(*)::int FROM transactions t WHERE t.property_id = p.id) AS transaction_count
     FROM properties p WHERE ${where.join(' AND ')} ORDER BY p.${sortCol} ${dirSql}`,
    params
  );
  // ရွေးထားသော ကော်လံများ (မရွေးပါက မူလ ၁၁ ခု) — client ၏ အစီအစဉ်အတိုင်း ထိန်းသည်
  const cols = String(src.cols || '').split(',').map((s) => s.trim()).filter((k) => PDF_COL_KEYS.has(k));
  const columns = PDF_COLUMNS.filter((c) => (cols.length ? cols.includes(c.key) : DEFAULT_PDF_COLS.includes(c.key)));

  // branding (ကုမ္ပဏီ/logo/ငွေယူနစ်) ကို buildBrandedPdfFile က query တစ်ခုတည်းဖြင့် ဆွဲပေးသည်
  // PDF ကို disk ပေါ်သို့ တိုက်ရိုက် ရေးသည် — RAM ထဲ buffer မစု (caller က ဖျက်ရမည်)
  const pdfPath = await buildBrandedPdfFile({
    ...pdfPageOptions(src), // ?format=Legal&landscape=1 — မပေးလျှင် A4 · Portrait
    title: 'အိမ်ခြံမြေ စာရင်း (Properties)',
    subtitle: `စုစုပေါင်း ${rows.rows.length} ခု`,
    user: user.full_name,
    generatedAt: new Date(),
    columns,
    rows: rows.rows.map((r) => ({
      ...r,
      type: { house: 'အိမ်', land: 'မြေ', condo: 'ကွန်ဒို', farm: 'လယ်ယာ', shop: 'ဆိုင်', office: 'ရုံး' }[r.type] || r.type,
      status: { available: 'ရောင်းရန်', sold: 'ရောင်းပြီး', rented: 'ငှားပြီး', withdrawn: 'ပြန်ရုတ်' }[r.status] || r.status,
      purpose: { sale: 'ရောင်း', rent: 'ငှား', both: 'နှစ်မျိုး' }[r.purpose] || r.purpose || '—',
      region: r.region || '—',
      ward: r.ward_village || '—',
      views: r.views ?? 0,
      agent_phone: r.agent_phone || '—',
      agent_phone2: r.agent_phone2 || '',
      owner_name: r.owner_name || '—',
      owner_phone: r.owner_phone || '—',
      // ဧရိယာ — စာရင်းသွင်းတုန်း တန်ဖိုး + ယူနစ် အတိုင်း ('2,400 စတုရန်းပေ' · '0.5 ဧက')
      // (ယခင် — `${area_value} ${area_unit}` raw key 'sqft' ဖြင့် ပြခဲ့သည်)
      area: areaDisplay(r, '—'),
      entry_date: r.entry_date ? fmtYmd(r.entry_date) : '—',
      updated_at: r.updated_at ? fmtYmd(r.updated_at) : '—',
    })),
    totals: [{ col: 0, label: `စုစုပေါင်း ${rows.rows.length} ခု` }],
  });

  return { path: pdfPath, rows };
}

router.get('/export', requirePerm('properties.export'), async (req, res) => {
  const { where, params, sortCol, dirSql } = buildPropFilter(req.query);
  const rows = await query(
    `SELECT * FROM properties p WHERE ${where.join(' AND ')} ORDER BY p.${sortCol} ${dirSql}`,
    params
  );
  const data = rows.rows.map((r) => ({
    code: r.code, title: r.title, type: r.type, status: r.status, purpose: r.purpose,
    price: r.price,
    // သိန်းကော်လံကို ပြန်တင်သွင်းရာတွင် ဒေတာမပျက်စေရန် — MMK ဖြစ်ပြီး သိန်းလုံးတန်ဖိုး (100,000 ၏ အဆ) ဖြစ်မှသာ ထည့်သည်
    price_lakh: r.currency === 'MMK' && r.price != null && Number(r.price) % 100000 === 0 ? Number(r.price) / 100000 : '',
    rent_price: r.rent_price, currency: r.currency,
    area_value: r.area_value, area_unit: r.area_unit, polygon_area_acres: r.polygon_area_acres,
    township: r.township, region: r.region, address: r.address, bedrooms: r.bedrooms,
    bathrooms: r.bathrooms, floors: r.floors,    facing: r.facing, owner_name: r.owner_name,
    owner_phone: r.owner_phone, agent_name: r.agent_name, agent_phone: r.agent_phone,
    agent_phone2: r.agent_phone2,
    building_name: r.building_name, ward_village: r.ward_village, street: r.street,
    lot_no: r.lot_no, parcel_no: r.parcel_no, land_type: r.land_type, doc_type: r.doc_type,
    owner_status: r.owner_status, dim_length: r.dim_length, dim_width: r.dim_width,
    frontage_ft: r.frontage_ft, price_per_sqft: r.price_per_sqft,
    latitude: r.latitude, longitude: r.longitude,
    description: r.description, tags: (r.tags || []).join(', '), entry_date: r.entry_date ? fmtYmd(r.entry_date) : '',
    created_at: r.created_at ? fmtYmd(r.created_at) : '', updated_at: r.updated_at ? fmtYmd(r.updated_at) : '',
  }));

  // disk ပေါ် ရေးပြီး stream ပို့သည် — xlsx buffer ကို RAM ထဲ မစု (ပို့ပြီးချင်း ဖျက်သည်)
  const xlsxPath = await xlsxFile({ sheets: [{ name: 'Properties', rows: data }] });
  await streamFileAndDelete(res, xlsxPath, { filename: `properties_export_${Date.now()}.xlsx`, contentType: XLSX_MIME });
});

router.get('/template', requirePerm('properties.import'), async (req, res) => {
  const example = {
    code: 'PR-0001', title: 'ဥပမာ အိမ်', type: 'house', status: 'available', purpose: 'sale',
    price: 500000000, price_lakh: 5000, rent_price: '', currency: 'MMK', area_value: 0.5, area_unit: 'acres',
    township: 'ဗိုလ်တထောင်', region: 'ရန်ကုန်', address: 'လိပ်စာ', bedrooms: 3, bathrooms: 2,
    floors: 2, facing: 'တောင်', owner_name: 'ဦးမောင်မောင်', owner_phone: '09123456789',
    agent_name: 'ဦးကျော်ကျော် (အကျိုးဆောင်)', agent_phone: '09222223333', agent_phone2: '',
    building_name: 'ဥပမာ အဆောက်အဦးအမည်', ward_village: 'ဥပမာ ရပ်ကွက်', street: 'ကျန်စစ်သားလမ်း', lot_no: 'Lot 45',
    parcel_no: 'မြေကွက် 12', land_type: 'မြို့မြေ', doc_type: 'ဂရမ်', owner_status: 'alive',
    dim_length: 40, dim_width: 60, frontage_ft: 40, price_per_sqft: 250000,
    latitude: 16.77, longitude: 96.16, tags: 'ထောင့်ကွက်, ကားပါကင်', description: 'ဖော်ပြချက်',
    entry_date: '2026-08-07',
  };
  // second sheet: field guide (အင်္ဂလိပ် column name + မြန်မာ အဓိပ္ပါယ်)
  const guide = [
    ['ကော်လံအမည် (Column)', 'အဓိပ္ပါယ်', 'ဥပမာ'],
    ['title', 'ခေါင်းစဉ် (မဖြစ်မနေ)', 'ဥပမာ အိမ်'],
    ['code', 'ကုဒ် (မထည့်ပါက အလိုအလျောက်)', 'PR-0001'],
    ['type', 'အမျိုးအစား: house / land / condo / farm / shop / office', 'house'],
    ['status', 'အခြေအနေ: available / sold / rented / withdrawn', 'available'],
    ['purpose', 'ရည်ရွယ်ချက်: sale / rent / both', 'sale'],
    ['price', 'ဈေးနှုန်း (ကျပ်) — သိန်းဖြင့် ရေးထားလျှင် (1 သိန်း = 100,000 အောက်) အလိုအလျောက် ×100,000 ပြောင်းပေးသည်', '500000000'],
    ['price_lakh', 'ဈေးနှုန်း (သိန်း) — ဤကော်လံဖြည့်ပါက price ကို မဖြည့်ပါနှင့်။ သိန်း 1500 = ကျပ် 150,000,000', '5000'],
    ['rent_price', 'ငှားဈေး', '1500000'],
    ['currency', 'ငွေကြေး: MMK / USD / THB / SGD', 'MMK'],
    ['area_value', 'ဧရိယာ ပမာဏ', '0.5'],
    ['area_unit', 'ယူနစ်: acres / sqft / sqm / perches (ဧက / စတုရန်းပေ / စတုရန်းမီတာ — မြန်မာလိုလည် ရသည်)', 'acres'],
    ['township', 'မြို့နယ်', 'ဗိုလ်တထောင်'],
    ['region', 'တိုင်း/ပြည်နယ်', 'ရန်ကုန်'],
    ['address', 'လိပ်စာ', 'လိပ်စာ'],
    ['bedrooms', 'အိပ်ခန်း', '3'],
    ['bathrooms', 'ရေချိုးခန်း', '2'],
    ['floors', 'အထပ်', '2'],
    ['facing', 'မျက်နှာမူ', 'တောင်'],
    ['owner_name', 'ပိုင်ရှင်အမည်', 'ဦးမောင်မောင်'],
    ['owner_phone', 'ပိုင်ရှင်ဖုန်း', '09123456789'],
    ['agent_name', 'အကျိုးဆောင် အမည်', 'ဦးကျော်ကျော်'],
    ['agent_phone', 'အကျိုးဆောင် ဖုန်း', '09222223333'],
    ['building_name', 'အဆောက်အဦး/အိမ်/ကွင်းအမည်', 'ဥပမာ အဆောက်အဦးအမည်'],
    ['ward_village', 'ရပ်ကွက်/ကျေးရွာ', 'ဥပမာ ရပ်ကွက်'],
    ['street', 'လမ်း (Online ကြော်ငြာများ နှိုင်းယှဉ်ရန်)', 'ကျန်စစ်သားလမ်း'],
    ['lot_no', 'အိမ်/ကွင်း/အကွက်အမှတ်', 'Lot 45'],
    ['parcel_no', 'ဦးပိုင်/မြေကွက်အမှတ်', 'မြေကွက် 12'],
    ['land_type', 'မြေအမျိုးအစား', 'မြို့မြေ'],
    ['doc_type', 'စာရွက်စာတမ်းအမျိုးအစား', 'ဂရမ်'],
    ['owner_status', 'ပိုင်ရှင်: alive / deceased', 'alive'],
    ['dim_length', 'အလျား (ပေ)', '40'],
    ['dim_width', 'အနံ (ပေ)', '60'],
    ['frontage_ft', 'မျက်နှာစာ ပေအကျယ်', '40'],
    ['price_per_sqft', '1 sqft ဈေးနှုန်း (ကျပ် · သိန်းဖြင့်လည် ရသည် — ဈေး ÷ ဧရိယာ နှင့် နှိုင်းယှဉ်ပြီး ဆုံးဖြတ်သည်) — မထည့်ပါက ဈေးနှုန်း ÷ ဧရိယာဖြင့် အလိုအလျောက် တွက်ပေးသည်', '250000'],
    ['latitude', 'လတ္တီကျု', '16.77'],
    ['longitude', 'လောင်ဂျီကျု', '96.16'],
    ['tags', 'Tags (ကော်မာ ခြား)', 'ထောင့်ကွက်, ကားပါကင်'],
    ['description', 'ဖော်ပြချက်', 'ဖော်ပြချက်'],
    ['entry_date', 'Data သွင်းသည့်နေ့ (YYYY-MM-DD) — Last Update တွက်ချက်ရာတွင် အသုံးပြုမည်။ မထည့်ပါက ယနေ့နေ့စွဲဖြင့် သတ်မှတ်သည်', '2026-08-07'],
  ];
  const buf = await xlsxBuffer({
    sheets: [
      { name: 'Template', rows: [example] },
      { name: 'လမ်းညွှန်', rows: guide, colWidths: [24, 46, 30] },
    ],
  });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="import_template.xlsx"');
  res.send(buf);
});

// ---------------- EXPORT PDF ----------------
router.get('/export/pdf', requirePerm('properties.export'), async (req, res) => {
  const { path: pdfPath } = await buildPropertiesPdf(req.query, req.user);
  // disk မှ stream ပို့ပြီး ပို့ပြီးချင်း ဖျက်သည် (client ကြားဖြတ်ရပ်လည်း ဖျက်သည်)
  await streamFileAndDelete(res, pdfPath, { filename: `properties_${Date.now()}.pdf`, contentType: 'application/pdf' });
});

// ---------------- EXPORT EMAIL (Properties PDF → email) ----------------
router.post('/email', requirePerm('properties.export'), async (req, res) => {
  const { recipient, to: toParam, ...filters } = req.body || {};
  const cfg = await getSmtpConfig();
  if (!cfg) return res.status(400).json({ error: 'SMTP မဖွင့်ရသေးပါ — Administration → ဆက်တင်မှ အီးမေးလ် ဖွင့်ပါ' });
  const to = String(recipient || toParam || '').trim() || cfg.auth.user;
  if (!to) return res.status(400).json({ error: 'လက်ခံမည့် email ထည့်ပါ' });

  const { path: pdfPath, rows } = await buildPropertiesPdf(filters, req.user);
  const company = (await q1(`SELECT value FROM settings WHERE key='company_name'`))?.value || 'အိမ်ခြံမြေစနစ်';
  try {
    await sendMail(cfg, {
      to,
      subject: `🏠 အိမ်ခြံမြေ အစီရင်ခံစာ — ${company} (${rows.rows.length} ခု)`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
        <div style="background:#14532d;color:#fff;padding:16px 22px"><b>🏠 ${escapeHtml(company)} — အိမ်ခြံမြေ အစီရင်ခံစာ</b></div>
        <div style="padding:20px">
          <p style="margin-top:0">အိမ်ခြံမြေ စုစုပေါင်း: <b>${rows.rows.length} ခု</b> · အသေးစိတ် အစီရင်ခံစာကို PDF ဖိုင်တွဲ (attachment) တွင် ပူးတွဲထားပါသည်။</p>
          <p>စာရင်းဝင်အားလုံး — ရွေးထားသော ကော်လံများဖြင့် (မူလ — ကုဒ်၊ ခေါင်းစဉ်၊ အမျိုးအစား၊ အခြေအနေ၊ မြို့နယ်၊ ဧရိယာ၊ ဈေးနှုန်း၊ အကျိုးဆောင်၊ Data သွင်းနေ့၊ Last Update)။</p>
        </div>
        <div style="background:#f8fafc;padding:10px 22px;color:#64748b;font-size:12px">${escapeHtml(req.user.full_name || req.user.username)} မှ ${new Date().toLocaleString()} တွင် ပို့လိုက်ပါသည်။</div>
      </div>`,
      // content (buffer) မဟုတ်တော့ဘဲ path — nodemailer က disk မှ တိုက်ရိုက် stream ဖတ်သည်
      attachments: [{ filename: `properties_${Date.now()}.pdf`, path: pdfPath }],
    });
    res.json({ ok: true, message: `အိမ်ခြံမြေ အစီရင်ခံစာ PDF ကို ${to} သို့ ပို့ပြီးပါပြီ` });
  } catch (e) {
    res.status(400).json({ error: `Email ပို့၍မရပါ: ${e.message}` });
  } finally {
    safeUnlink(pdfPath); // ပို့ပြီး/ကျပြီးချင်း temp PDF ကို ဖျက်သည်
  }
});

// ============================================================
//  🚩 Listing reports (scam/spam ကာကွယ်ရေး)
//  Website 🚩 Report ခလုတ်မှ ဝင်လာသော သတင်းပို့ချက်များကို
//  admin မှ ကြည့် → ဖြေရှင်း (resolve) သို့မဟုတ် စာရင်း ဖျက် (takedown)
//  (/:id route ရှေ့တွင် ထားရမည် — 'reports' ကို id အဖြစ် မဖတ်စေရန်)
// ============================================================
router.get('/reports', requirePerm('properties.edit'), async (req, res) => {
  const status = req.query.status === 'resolved' ? 'resolved' : 'open';
  // query ကို lib/propertyReports.js မှ — `/api/admin/db-health` (ops စစ်ဆေးမှု) ကလည်း
  // အတိအကျ တူညီသော SQL ကို သုံးသည် (route ကျိုးလျှင် health check က ချက်ချင်း ပြမည်)
  const items = await listPropertyReports(status);
  const openCount = await q1(`SELECT COUNT(*)::int AS n FROM property_reports WHERE status = 'open'`);
  res.json({ items, open_count: openCount.n });
});

router.patch('/reports/:id', requirePerm('properties.edit'), async (req, res) => {
  const { status } = req.body || {};
  if (status !== 'resolved' && status !== 'open') return res.status(400).json({ error: 'status မမှန်ပါ' });
  const row = await q1(
    `UPDATE property_reports SET status = $1, resolved_by = $2, resolved_at = now()
     WHERE id = $3 RETURNING *`,
    [status, status === 'resolved' ? req.user.id : null, parseInt(req.params.id, 10)]
  );
  if (!row) return res.status(404).json({ error: 'Report not found' });
  await logActivity(req.user, 'property_report_resolve', 'property', row.property_id, { report_id: row.id, status });
  res.json({ report: row });
});

// takedown — report ကို resolve လုပ်ပြီး စာရင်းကို ဖျက်သည် (scam အတည်ပြုလျှင်)
router.delete('/reports/:id', requirePerm('properties.edit'), async (req, res) => {
  const row = await q1(`SELECT * FROM property_reports WHERE id = $1`, [parseInt(req.params.id, 10)]);
  if (!row) return res.status(404).json({ error: 'Report not found' });
  const prop = await q1(`SELECT id, code, title FROM properties WHERE id = $1`, [row.property_id]);
  let deleted = false;
  let hidden = false;
  if (prop) {
    // 🚩 အရောင်းအဝယ် မှတ်တမ်း ရှိလျှင် မ ဖျက် — Website မှ ဖျောက်သာ (ကော်မရှင်/ဒေတာ မ ပျောက်စေရ)
    if ((await getDeleteImpact(prop.id)).can_delete) {
      await deletePropertyRow(req, prop, 'property_report_takedown');
      deleted = true;
    } else {
      await q1('UPDATE properties SET is_active = false, updated_at = now(), updated_by = $2 WHERE id = $1', [prop.id, req.user.id]);
      hidden = true;
    }
  }
  await q1(`UPDATE property_reports SET status = 'resolved', resolved_by = $1, resolved_at = now() WHERE id = $2`,
    [req.user.id, row.id]);
  await logActivity(req.user, 'property_report_takedown', 'property', row.property_id, {
    report_id: row.id, code: prop?.code || '', title: prop?.title || '', deleted, hidden,
  });
  res.json({ ok: true, property_deleted: deleted, property_hidden: hidden });
});

// ---------------- GET ONE ----------------
router.get('/:id', requirePerm('properties.view'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) return res.status(404).json({ error: 'Not found' });
  const row = await q1(
    `SELECT p.*, u.full_name AS creator_name,
       COALESCE((SELECT full_name FROM users WHERE id = p.updated_by), (SELECT full_name FROM users WHERE id = p.created_by), '') AS last_editor_name,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.property_id = p.id) AS transaction_count,
       -- 🚩 ဤစာရင်းအပေါ် ဖောက်သည် တိုင်ချက် (ဖြေရှင်းရန် ကျန်) — PropertyDetail badge/link အတွက်
       (SELECT COUNT(*)::int FROM property_reports r WHERE r.property_id = p.id AND r.status = 'open') AS open_report_count
     FROM properties p LEFT JOIN users u ON u.id = p.created_by WHERE p.id = $1`, [id]);
  if (!row) return res.status(404).json({ error: 'Property not found' });

  const media = withUrlAll((await query('SELECT * FROM property_media WHERE property_id = $1 ORDER BY is_cover DESC, id', [id])).rows);
  const ads = (await query(
    `SELECT a.*, u.full_name AS creator_name
     FROM ads a LEFT JOIN users u ON u.id = a.created_by
     WHERE a.property_id = $1 ORDER BY a.ad_date DESC NULLS LAST, a.id DESC`, [id])).rows;
  const history = (await query(
    `SELECT ph.* FROM property_history ph WHERE ph.property_id = $1 ORDER BY ph.changed_at DESC LIMIT 100`, [id])).rows;
  const txns = (await query(
    `SELECT t.*, c.name AS client_name, u.full_name AS creator_name,
       (SELECT COUNT(*)::int FROM transaction_media tm WHERE tm.transaction_id = t.id) AS media_count
     FROM transactions t
     LEFT JOIN clients c ON c.id = t.client_id
     LEFT JOIN users u ON u.id = t.created_by
     WHERE t.property_id = $1 ORDER BY t.deal_date DESC NULLS LAST, t.id DESC`, [id])).rows;
  const followUps = (await query(
    `SELECT f.*, c.name AS client_name FROM follow_ups f LEFT JOIN clients c ON c.id = f.client_id WHERE f.property_id = $1 ORDER BY f.due_date`, [id])).rows;

  // Admin panel မှ ကြည့်ခြင်းကို website ကြည့်ရှုမှုအဖြစ် မရေတွက်ပါ (unique visitor စနစ်နှင့် မသက်ဆိုင်)
  res.json({ property: row, media, ads, history, transactions: txns, follow_ups: followUps });
});

// ---------------- LEAD ATTRIBUTION (📈 ဘယ်ကလာလဲ — views + inquiries + conversion) ----------------
// အိမ်ခြံမြေတစ်ခုချင်းစီ၏ စွမ်းဆောင်ရည် — ကြည့်ရှုမှု · မေးမြန်းမှု · ဖြစ်သွားသော အရောင်း
router.get('/:id/lead-stats', requirePerm('properties.view'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) return res.status(404).json({ error: 'Not found' });
  const views = await q1(
    `SELECT COUNT(*)::int AS total, COUNT(DISTINCT ip_hash)::int AS unique_visitors,
            COUNT(*) FILTER (WHERE viewed_at > now() - interval '30 days')::int AS last30
     FROM property_view_log WHERE property_id = $1`, [id]);
  const inq = await q1(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS last30
     FROM inquiries WHERE property_id = $1`, [id]);
  const txn = await q1(
    `SELECT COUNT(*)::int AS total FROM transactions WHERE property_id = $1 AND status = 'completed'`, [id]);
  const recentInquiries = (await query(
    `SELECT id, name, phone, email, message, status, created_at FROM inquiries
     WHERE property_id = $1 ORDER BY created_at DESC LIMIT 20`, [id])).rows;
  const conv = views.total > 0 ? Math.round((inq.total / views.total) * 1000) / 10 : 0;
  res.json({
    views: views.total, unique_visitors: views.unique_visitors, views_last30: views.last30,
    inquiries: inq.total, inquiries_last30: inq.last30,
    transactions: txn.total,
    conversion_pct: conv, // ကြည့်မှု → မေးမြန်းမှု %
    recent_inquiries: recentInquiries,
  });
});

// ---------------- VIEW HISTORY (admin chart) ----------------
router.get('/:id/view-history', requirePerm('properties.view'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) return res.status(404).json({ error: 'Not found' });
  const days = Math.min(parseInt(req.query.days, 10) || 30, 90);
  const rows = await query(
    `SELECT (viewed_at AT TIME ZONE 'UTC'::text)::date AS date, COUNT(*)::int AS views
     FROM property_view_log
     WHERE property_id = $1 AND viewed_at > now() - ($2 || ' days')::interval
     GROUP BY 1 ORDER BY 1`, [id, String(days)]);
  res.json({ property_id: id, days, items: rows.rows.map((r) => ({ date: r.date, views: r.views })) });
});

// ---------------- CREATE ----------------
// အကျိုးဆောင်သစ် — အိမ်ခြံမြေစာရင်းထည့်တုန်း တစ်ခါတည်း ထည့်ချင်လျှင် (agents.manage မလို)
// body.new_agent_name (နှင့် new_agent_phone) ပါလာလျှင် — agents ဇယားတွင် မရှိသေးပါက အသစ်ထည့်၊
// ပြီးလျှင် body.agent_name / body.agent_phone ကို ဖြည့်ပေး (စာရင်းထည့်ချိန် ရွေးထားသော agent ရှိပါက မထိ)
export async function applyNewAgent(req, raw) {
  const name = String(raw?.new_agent_name || '').trim();
  if (!name || String(raw.agent_name || '').trim()) return raw; // agent ရွေးပြီးသား သို့မဟုတ် နာမည်မပါ → မလို
  const phone = String(raw?.new_agent_phone || '').trim();
  const existing = await q1('SELECT id, phone FROM agents WHERE LOWER(name) = LOWER($1)', [name]);
  if (!existing) {
    const ins = await q1(
      `INSERT INTO agents (name, phone, active, created_by) VALUES ($1, $2, true, $3) RETURNING id, name, phone`,
      [name, phone, req.user.id]
    );
    await logActivity(req.user, 'add_agent', 'agents', ins.id, { name, via: 'property_form' });
  } else if (phone && phone !== (existing.phone || '')) {
    // ရှိပြီးသား အကျိုးဆောင်နာမည် ဖြစ်သော်လည်း ဖုန်းအသစ် ရိုက်ထည့်လာလျှင် — စနစ်စာရင်းမှာပါ ပြင်ပေး
    await q1('UPDATE agents SET phone = $1 WHERE id = $2', [phone, existing.id]);
    await logActivity(req.user, 'update_agent', 'agents', existing.id, { name, via: 'property_form' });
  }
  raw.agent_name = name;
  raw.agent_phone = phone || existing?.phone || '';
  return raw;
}

// dropdown အသစ်များ — အိမ်ခြံမြေစာရင်းထည့်တုန်း တစ်ခါတည်း ထည့်ချင်လျှင် (settings.manage မလို)
// body.new_type / new_land_type / new_doc_type / new_owner_status ပါလာလျှင် —
// dropdown_options ၏ သက်ဆိုင်ရာစာရင်းတွင် မရှိသေးပါက ထည့်ပေးသည်
// (Properties filter / public dropdown များတွင်ပါ ပေါ်စေရန် · admin မှ ဖျက်နိုင်သည်)
const DROPDOWN_DEFAULTS = {
  property_types: ['house', 'land', 'condo', 'farm', 'shop', 'office', 'other'],
  land_types: ['လယ်မြေ', 'ယာမြေ', 'ဥယျာဉ်မြေ', 'ရပ်ရွာမြေ', 'မြို့မြေ', 'စက်မှုမြေ', 'စီးပွားရေးမြေ', 'အခြား'],
  doc_types: ['ဂရမ်', 'ပါမစ်', 'စာချုပ်စာတမ်း', 'အမြဲတမ်းမြေစာချုပ်', 'ဌာနခွဲခွင့်ပြုချက်', 'အမွေစာချုပ်', 'ပြောင်းရွှေ့စာချုပ်', 'အခြား'],
  owner_statuses: ['alive', 'deceased'],
  currencies: ['MMK', 'USD', 'THB', 'SGD', 'EUR', 'JPY'],
};
// form field → dropdown_options key
const NEW_OPT_KEYS = { type: 'property_types', land_type: 'land_types', doc_type: 'doc_types', owner_status: 'owner_statuses', currency: 'currencies' };
function optionEntryKeys(entry) {
  const s = String(entry).trim();
  if (!s) return [];
  if (s.includes(':')) {
    const [k, ...rest] = s.split(':');
    return [k.trim().toLowerCase(), rest.join(':').trim().toLowerCase()];
  }
  return [s.toLowerCase()];
}
// မြို့နယ်/တိုင်း/ရပ်ကွက်သစ် — body.new_region / new_township / new_ward_village ပါလာလျှင် locations ဇယားထဲ ထည့်ပေးသည်
// (Administration → နေရာစာရင်း နှင့် အတူတူ — /api/properties/locations မှ ဤဇယားကိုပါ ဖတ်သည်၊
//  ထို့ကြောင့် form dropdown / filter / public website အားလုံးတွင် ပေါ်သည်)
export async function applyNewLocation(req, raw) {
  const region = String(raw?.new_region || '').trim();
  const township = String(raw?.new_township || '').trim();
  const ward = String(raw?.new_ward_village || '').trim();
  // နေရာနာမည်များကို မြန်မာစာဖြင့်သာ ထည့်နိုင်ရန် — အင်္ဂလိပ် အက္ခရာ ပါလျှင် ငြင်းပယ်သည် (error handler က 400 ပြန်သည်)
  for (const [label, val] of [['တိုင်း/ပြည်နယ်', region], ['မြို့နယ်', township], ['ရပ်ကွက်/ကျေးရွာ', ward]]) {
    if (val && hasForeignLetters(val)) {
      const err = new Error(`${label} နာမည်ကို မြန်မာစာဖြင့်သာ ထည့်ပါ — English စာလုံး မသုံးပါနှင့်`);
      err.status = 400;
      throw err;
    }
  }
  if (region && String(raw.region || '').trim() === region) {
    await q1(
      `INSERT INTO locations (region, township, ward) VALUES ($1, '', '')
       ON CONFLICT (region, township, ward) DO NOTHING`,
      [region]
    );
  }
  if (township && String(raw.township || '').trim() === township) {
    await q1(
      `INSERT INTO locations (region, township, ward) VALUES ($1, $2, '')
       ON CONFLICT (region, township, ward) DO NOTHING`,
      [String(raw.region || '').trim(), township]
    );
  }
  if (ward && String(raw.ward_village || '').trim() === ward) {
    await q1(
      `INSERT INTO locations (region, township, ward) VALUES ($1, $2, $3)
       ON CONFLICT (region, township, ward) DO NOTHING`,
      [String(raw.region || '').trim(), String(raw.township || '').trim(), ward]
    );
  }
  return raw;
}

export async function applyNewOptions(req, raw) {
  for (const [field, listKey] of Object.entries(NEW_OPT_KEYS)) {
    const name = String(raw?.[`new_${field}`] || '').trim();
    if (!name || String(raw[field] || '').trim() !== name) continue; // form တန်ဖိုးနှင့် တူမှသာ ထည့်
    const key = name.toLowerCase();
    const defaults = DROPDOWN_DEFAULTS[listKey] || [];
    if (defaults.some((d) => optionEntryKeys(d).includes(key))) continue; // မူရင်းစာရင်းထဲ ရှိ → မထည့်
    const row = await q1(`SELECT value FROM settings WHERE key = 'dropdown_options'`);
    let custom = {};
    if (row?.value) { try { custom = JSON.parse(row.value); } catch { custom = {}; } }
    const list = Array.isArray(custom[listKey]) ? custom[listKey] : [];
    if (list.some((t) => optionEntryKeys(t).includes(key))) continue; // စနစ်စာရင်းထဲ ရှိပြီးသား → မထည့်
    custom[listKey] = [...list, name];
    await q1(
      `INSERT INTO settings (key, value) VALUES ('dropdown_options', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [JSON.stringify(custom)]
    );
    await logActivity(req.user, 'update_settings', 'settings', null, { keys: ['dropdown_options'], [listKey]: name, via: 'property_form' });
  }
  return raw;
}

router.post('/', requirePerm('properties.create'), async (req, res) => {
  const raw = await applyNewLocation(req, await applyNewOptions(req, await applyNewAgent(req, req.body || {})));
  const body = pickProperty(raw);
  if (!body.title) return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });
  // နေရာတူ စာရင်း ရှိပြီးသားလား — တိုင်း/မြို့နယ်/ရပ်ကွက်/lot_no/ဧရိယာ/လိပ်စာဖြင့် စစ် (code သည် auto-generated မို့ code တည်းကို အားကိုးမရ)
  const dup = await findDuplicateProperty(body);
  if (dup) return res.status(409).json({ error: dupMsg(dup) });
  // INSERT — lib/propertyInsert.js · autoCode: false (code ကို အောက်တွင် updated_at နှင့် SQL တစ်ကြောင်းတည်း ပေါင်းသည်)
  // 🔐 ownership (2026-10-23) — non-admin က ဖန်တီးသည့် စာရင်း၏ ပိုင်ရှင် ကိုယ်တိုင် ဖြစ်
  // (နောက်ပိုင်း ပြင်ဆင်း/media ခွင့်အတွက်) · admin က ဖန်တီးလျှင် company စာရင်း — owner NULL (ယခင်အတိုင်း)
  const row = await insertPropertyRow(body, {
    createdBy: req.user.id,
    ownerUserId: isAdminRole(req.user.role) ? null : req.user.id,
    autoCode: false,
  });
  // Post-insert ပြုပြင်မှုများ — code + updated_at ကို query တစ်ခုတည်းဖြင့် ပြုလုပ်သည် (round-trip လျှော့ရန်)
  // code prefix ကို settings မှ SQL တွင်ပင် ရယူ၍ code ကို ဖော်မတ်သည် (getCodePrefix query မလို)
  const sets = [];
  const pv = [];
  if (!row.code) {
    sets.push(codeAssignSql(pv.length + 1));
    pv.push(row.id);
  }
  // Data သွင်းသည့်နေ့ ထည့်လိုက်လျှင် — Last Update ကို ထိုနေ့မှ စတွက်ရန် updated_at ကို ထိုနေ့အတိုင်း သတ်မှတ်ပေး
  if (row.entry_date) {
    // entry_date သည် ယနေ့/အနာဂတ် (မြန်မာစံတော်ချိန်) ဖြစ်လျှင် updated_at = now() — အခုမှ ထည့်လိုက်သော
    // စာရင်းကို "နာရီအနည်းငယ်ခန့်က" ဟု မပြစေရန် · အတိတ်ရက်ဖြစ်မှသာ ထိုနေ့ သန်းခေါင်ယံမှ စတွက်ရန်
    sets.push(`updated_at = CASE WHEN $${pv.length + 1}::date < (now() AT TIME ZONE 'Asia/Yangon')::date
                                 THEN $${pv.length + 1}::date AT TIME ZONE 'Asia/Yangon'
                                 ELSE now() END`);
    pv.push(row.entry_date);
  }
  if (sets.length) {
    const upd = await q1(`UPDATE properties SET ${sets.join(', ')} WHERE id = $${pv.length + 1} RETURNING code, updated_at`, [...pv, row.id]);
    if (upd) {
      if (upd.code) row.code = upd.code;
      if (upd.updated_at) row.updated_at = upd.updated_at;
    }
  }
  if (body.polygon) await applyPolygonAreas(row.id, body.polygon);
  // Online ကြော်ငြာ အချက်အလက် ပါလာလျှင် — ကြော်ငြာမှတ်တမ်းများ တစ်ခါတည်း ထည့်ပေးမည် (ဈေးနှုန်းသမိုင်း အတွက်)
  // (ads array — website/ရက်/ဈေး မတူသော ကြော်ငြာ အများအပြား ထည့်နိုင်သည်)
  await syncPropertyAds(req, row.id, req.body || {}, { price: row.price, currency: row.currency, agent_name: row.agent_name, agent_phone: row.agent_phone });
  await logActivity(req.user, 'create_property', 'property', row.id, { code: row.code, title: row.title });
  // 🔔 Saved-search matching — ကိုက်ညီသော saved searches ရှင်များထံ in-app notification (best-effort · response မနှောင့်)
  notifySavedSearchMatches(row).catch(() => {});
  res.status(201).json({ property: row });
});

// ---------------- UPDATE ----------------
router.put('/:id', requirePerm('properties.edit'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = await q1('SELECT * FROM properties WHERE id = $1', [id]);
  if (!existing) return res.status(404).json({ error: 'Property not found' });
  // 🔐 ownership (2026-10-23) — non-admin သည် ကိုယ့်ပိုင် စာရင်းကိုသာ ပြင်နိုင် (admin အားလုံး)
  if (!canWriteProperty(req.user, existing)) {
    return res.status(403).json({ error: 'ဤအိမ်ခြံမြေ စာရင်းကို ပြင်ဆင်ခွင့် မရှိပါ — ကိုယ့်ပိုင်စာရင်းကိုသာ ပြင်နိုင်ပါသည် (admin က အားလုံး ပြင်နိုင်သည်)' });
  }

  const raw = await applyNewLocation(req, await applyNewOptions(req, await applyNewAgent(req, req.body || {})));
  const body = pickProperty(raw);
  if (body.title === undefined) body.title = existing.title;
  if (!body.title) return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });
  // ပြင်ဆင်သည့်အခါ ကိုယ့်စာရင်း မှလွဲ၍ နေရာတူ စာရင်း ရှိနေလျှင် မသိမ်းပေး
  const dup = await findDuplicateProperty(body, id);
  if (dup) return res.status(409).json({ error: dupMsg(dup) });

  const keys = Object.keys(body);
  // reset_last_update — client မှ မေးခွန်းအတည်ပြုချက် (true) ရှိမှ updated_at ကို now() သို့ ပြန်သတ်မှတ်မည်
  // (မပါလျှင် Last Update က Data သွင်းသည့်နေ့မှ ဆက်တွက်နေမည်)
  const resetLastUpdate = req.body && (req.body.reset_last_update === true || req.body.reset_last_update === '1' || req.body.reset_last_update === 1);
  const setSql = keys.map((k, i) => `${k} = $${i + 1}`).join(', ');
  // Last Update အချိန် သတ်မှတ်ချက်:
  //  - reset_last_update=true  → now() (အခုပြင်ဆင်ချိန်မှ စ)
  //  - entry_date ပြောင်းလိုက်သည် → ထိုနေ့အသစ်မှ စ
  //  - နှစ်ခုလုံး မရှိ → updated_at ကို မထိ (Data သွင်းသည့်နေ့မှ ဆက်တွက်)
  let updateTail = '';
  let tailParams = [];
  if (resetLastUpdate) updateTail = ', updated_at = now()';
  else if (body.entry_date !== undefined && body.entry_date !== null && body.entry_date !== '') {
    // entry_date သည် ယနေ့/အနာဂတ် (မြန်မာစံတော်ချိန်) ဖြစ်လျှင် updated_at = now() — အခုမှ ပြင်လိုက်သော
    // စာရင်းကို "နာရီအနည်းငယ်ခန့်က" ဟု မပြစေရန် · အတိတ်ရက်ဖြစ်မှသာ ထိုနေ့ သန်းခေါင်ယံမှ စတွက်ရန်
    updateTail = `, updated_at = CASE WHEN $${keys.length + 2}::date < (now() AT TIME ZONE 'Asia/Yangon')::date
                                      THEN $${keys.length + 2}::date AT TIME ZONE 'Asia/Yangon'
                                      ELSE now() END`;
    tailParams = [body.entry_date];
  }
  // id placeholder က tailParams ရှိ/မရှိပေါ် မူတည်ပြီး ရှေ့ရွေ့နိုင်သည် ($N+2 / $N+3)
  const idPlaceholder = keys.length + 1 + tailParams.length + 1;
  const row = await q1(
    `UPDATE properties SET ${setSql}, updated_by = $${keys.length + 1}${updateTail} WHERE id = $${idPlaceholder} RETURNING *`,
    [...keys.map((k) => body[k]), req.user.id, ...tailParams, id]
  );
  if (body.polygon) await applyPolygonAreas(id, body.polygon);
  // polygon ကို ရှင်းလိုက်လျှင် ဟောင်းနေသော မြေပုံဧရိယာ တန်ဖိုးများပါ ရှင်းပေးရန်
  // (မရှင်းလျှင် အသေးစိတ်စာမျက်နှာတွင် "မြေပုံတွက်ချက်" ဧရိယာ အဟောင်း ဆက်ပြနေမည်)
  else if (body.polygon === null) {
    await q1(
      `UPDATE properties SET polygon_area_acres=NULL, polygon_area_sqft=NULL, polygon_area_sqm=NULL, area_computed=NULL, area_computed_unit=NULL WHERE id=$1`,
      [id]
    );
  }

  // Online ကြော်ငြာ — အချက်အလက် ပါလာပြီး ယခင် active ကြော်ငြာနှင့် ကွဲလျှင် မှတ်တမ်းအသစ် ထည့်မည်
  // (ဥပမာ: iMyanmar House 32000 → 32200 ဈေးနှုန်း/ရက် ပြောင်းလဲ → timeline တွင် မှတ်တမ်းသစ် ပေါ်မည် ·
  //  မပြောင်းလဲပါက duplicate မထည့်ဘဲ ခေါင်/ပြန်သိမ်းသည့်အခါ ထပ်မထပ်စေရန်)
  await syncPropertyAds(req, id, req.body || {}, { price: row.price, currency: row.currency, agent_name: row.agent_name, agent_phone: row.agent_phone });

  await recordPropertyChanges(id, existing, row, req.user);
  await logActivity(req.user, 'update_property', 'property', id, { code: row.code });
  res.json({ property: row });
});

// ---------------- TOGGLE ACTIVE (အရောင်း ဖွင့်/ပိတ်) ----------------
// is_active = false ဆိုလျှင် Website (Customer View) မှာ မပြတော့ — ဒေတာကတော့ စနစ်ထဲမှာ ရှိနေမည်
router.patch('/:id/active', requirePerm('properties.edit'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = await q1('SELECT * FROM properties WHERE id = $1', [id]);
  if (!existing) return res.status(404).json({ error: 'Property not found' });
  // 🔐 ownership (2026-10-23) — non-admin သည် ကိုယ့်ပိုင် စာရင်းကိုသာ ပြင်နိုင် (admin အားလုံး)
  if (!canWriteProperty(req.user, existing)) {
    return res.status(403).json({ error: 'ဤအိမ်ခြံမြေ စာရင်းကို ပြင်ဆင်ခွင့် မရှိပါ — ကိုယ့်ပိုင်စာရင်းကိုသာ ပြင်နိုင်ပါသည် (admin က အားလုံး ပြင်နိုင်သည်)' });
  }

  // body.is_active ပါလာလျှင် ထိုအတိုင်း၊ မပါလျှင် ပြောင်းပြန် (toggle)
  const next = req.body && typeof req.body.is_active === 'boolean' ? req.body.is_active : !existing.is_active;
  const row = await q1(
    `UPDATE properties SET is_active = $1, updated_by = $2, updated_at = now() WHERE id = $3 RETURNING *`,
    [next, req.user.id, id]
  );

  await recordPropertyChanges(id, existing, row, req.user);
  await logActivity(req.user, 'update_property', 'property', id, { code: row.code, is_active: next });
  res.json({ property: row });
});

// ⭐ ထိပ်တန်း (Featured) — Admin ဘက်မှ သတ်မှတ်/ဖြုတ် (agent portal ၏ feature endpoint နှင့် တူ)
// Admin အတွက် plan featured_limit မစစ် (admin က အပြည့်အဝ ထားနိုင်သည်) — agent ဘက်ကသာ limit စစ်သည်
router.patch('/:id/featured', requirePerm('properties.edit'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = await q1('SELECT * FROM properties WHERE id = $1', [id]);
  if (!existing) return res.status(404).json({ error: 'Property not found' });
  // 🔐 ownership (2026-10-23) — non-admin သည် ကိုယ့်ပိုင် စာရင်းကိုသာ ပြင်နိုင် (admin အားလုံး)
  if (!canWriteProperty(req.user, existing)) {
    return res.status(403).json({ error: 'ဤအိမ်ခြံမြေ စာရင်းကို ပြင်ဆင်ခွင့် မရှိပါ — ကိုယ့်ပိုင်စာရင်းကိုသာ ပြင်နိုင်ပါသည် (admin က အားလုံး ပြင်နိုင်သည်)' });
  }
  const rawUntil = req.body?.featured_until;
  // ဖြုတ်ရန် — null / '' / 'null' → featured ပြုတ်
  if (rawUntil === null || rawUntil === undefined || rawUntil === '' || String(rawUntil).toLowerCase() === 'null') {
    const row = await q1('UPDATE properties SET featured_until = NULL, updated_by = $2, updated_at = now() WHERE id = $1 RETURNING *', [id, req.user.id]);
    await recordPropertyChanges(id, existing, row, req.user);
    await logActivity(req.user, 'unfeature_property', 'property', id, { code: row.code });
    return res.json({ property: row, featured_until: null });
  }
  const until = new Date(rawUntil);
  if (Number.isNaN(until.getTime())) return res.status(400).json({ error: 'featured_until ရက်စွဲ မမှန်ပါ' });
  if (until <= new Date()) return res.status(400).json({ error: 'ထိပ်တန်း ရက်စွဲသည် အနာဂတ် ဖြစ်ရမည်' });
  const row = await q1('UPDATE properties SET featured_until = $1, updated_by = $2, updated_at = now() WHERE id = $3 RETURNING *', [until, req.user.id, id]);
  await recordPropertyChanges(id, existing, row, req.user);
  await logActivity(req.user, 'feature_property', 'property', id, { code: row.code, featured_until: until.toISOString() });
  res.json({ property: row, featured_until: until });
});

// ---------------- DELETE ----------------
// 🗑 ဖျက်ခင့် ကိန်းဂဏန်း — သတိပေးချက် ပြရန် (transaction · inquiry · photo/video/document · can_delete)
router.get('/:id/delete-impact', requirePerm('properties.delete'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!await q1('SELECT id FROM properties WHERE id = $1', [id])) return res.status(404).json({ error: 'Property not found' });
  res.json(await getDeleteImpact(id));
});

// 🗑 ဖျက်ခြင်း — စည်းမျဉ်း အားလုံး `deletePropertyGuarded` (lib/propertyDeletion.js) တွင်
router.delete('/:id', requirePerm('properties.delete'), async (req, res) => {
  const row = await q1('SELECT * FROM properties WHERE id = $1', [parseInt(req.params.id, 10)]);
  if (!row) return res.status(404).json({ error: 'Property not found' });
  return deletePropertyGuarded(req, res, row, { requireCode: true });
});

// ---------------- MERGE (ထပ်နေသော စာရင်းများ ပေါင်းစည်းခြင်း) ----------------
// User က ထပ်နေသော စာရင်းဟု သတ်မှတ်ထားသော အိမ်ခြံမြေများကို တစ်ခုတည်း ဖြစ်အောင် ပေါင်းမည်။
// - ချိတ်ဆက်မှတ်တမ်းအားလုံး (ဓာတ်ပုံ/ဗီဒီယို · ဈေးနှုန်းသမိုင်း · ကြော်ငြာမှတ်တမ်း · ရောင်း/ငှားမှတ်တမ်း ·
//   မေးမြန်းချက်များ · Client ချိတ်ဆက်မှု) ကို အဓိကစာရင်းသို့ ရွှေ့မည် (ဘာမှ မပျောက်စေရ)
// - fields မှာ client က တစ်ကွက်ချင်း ရွေးထားသော တန်ဖိုးများ (ဘယ်စာရင်းမှ ယူမည်) ကို ပို့သည်
// - tags/features ပေါင်းစည်း · views ပေါင်းစုသည်
const MERGEABLE_COLUMNS = [
  'title', 'type', 'status', 'purpose', 'price', 'rent_price', 'currency',
  'area_value', 'area_unit', 'dim_length', 'dim_width', 'frontage_ft', 'price_per_sqft',
  'description', 'address', 'township', 'region', 'ward_village', 'street', 'lot_no', 'parcel_no',
  'land_type', 'doc_type', 'owner_status', 'owner_name', 'owner_phone', 'agent_name', 'agent_phone',
  'building_name', 'bedrooms', 'bathrooms', 'floors', 'facing', 'latitude', 'longitude', 'google_map_url',
  'entry_date', 'fb_url', 'tiktok_url', 'youtube_url', 'instagram_url', 'linkedin_url', 'x_url', 'is_active',
];
const MERGE_NUM_COLUMNS = ['price', 'rent_price', 'area_value', 'dim_length', 'dim_width', 'frontage_ft', 'price_per_sqft', 'latitude', 'longitude', 'bedrooms', 'bathrooms', 'floors', 'views'];

router.post('/merge', requirePerm('properties.delete'), async (req, res) => {
  const primaryId = parseInt(req.body.primary_id, 10);
  const mergeIds = [...new Set((req.body.merge_ids || []).map((x) => parseInt(x, 10)).filter((x) => x && x !== primaryId))];
  if (!primaryId || mergeIds.length === 0) {
    return res.status(400).json({ error: 'ပေါင်းစည်းရန် အိမ်ခြံမြေ အနည်းဆုံး ၂ ခု ရွေးပါ' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const pRes = await client.query('SELECT * FROM properties WHERE id = $1 FOR UPDATE', [primaryId]);
    const primary = pRes.rows[0];
    if (!primary) return res.status(404).json({ error: 'အဓိကစာရင်း မတွေ့ပါ' });
    const mRes = await client.query('SELECT * FROM properties WHERE id = ANY($1::int[])', [mergeIds]);
    const merges = mRes.rows;
    if (merges.length !== mergeIds.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'ပေါင်းစည်းရန် ရွေးထားသော စာရင်းအချို့ မတွေ့ပါ' });
    }

    // ၁) Scalar fields — client ရွေးထားသော တန်ဖိုးများ (fields) ကို ဦးစားပေးမည်
    const fields = (req.body.fields && typeof req.body.fields === 'object' && !Array.isArray(req.body.fields)) ? req.body.fields : {};
    const updates = {};
    for (const col of MERGEABLE_COLUMNS) {
      if (fields[col] !== undefined) updates[col] = fields[col];
    }
    const isEmpty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && v && Object.keys(v).length === 0);
    // server-side fill — client မရွေးသော ကော်လံများတွင် အဓိကစာရင်း ဗလာဖြစ်နေလျှင် mergee မှ ဖြည့်မည်
    for (const col of MERGEABLE_COLUMNS) {
      if (updates[col] !== undefined) continue;
      if (!isEmpty(primary[col])) continue;
      for (const m of merges) {
        if (!isEmpty(m[col])) { updates[col] = m[col]; break; }
      }
    }
    // numeric normalization ('' → null · '1,500' → 1500)
    for (const c of MERGE_NUM_COLUMNS) {
      if (updates[c] !== undefined) {
        const n = parseFloat(String(updates[c]).replace(/,/g, ''));
        updates[c] = isNaN(n) ? null : n;
      }
    }
    // tags/features — union (ပေါင်းစည်း)
    updates.tags = [...new Set([...(primary.tags || []), ...merges.flatMap((m) => m.tags || [])])];
    const feats = { ...(primary.features || {}) };
    for (const m of merges) Object.assign(feats, m.features || {});
    updates.features = feats;
    // views — ပေါင်းစုသည်
    updates.views = (Number(primary.views) || 0) + merges.reduce((s, m) => s + (Number(m.views) || 0), 0);
    // polygon/area — အဓိကတွင် polygon မရှိလျှင် mergee မှ ယူမည်
    if (!primary.polygon) {
      for (const m of merges) {
        if (m.polygon) {
          updates.polygon = m.polygon;
          for (const c of ['polygon_area_acres', 'polygon_area_sqft', 'polygon_area_sqm', 'area_computed', 'area_computed_unit']) updates[c] = m[c];
          break;
        }
      }
    }

    // UPDATE အဓိကစာရင်း
    const setKeys = Object.keys(updates);
    if (setKeys.length) {
      const setSql = setKeys.map((k, i) => `${k} = $${i + 1}`).join(', ');
      const updParams = setKeys.map((k) => updates[k]);
      await client.query(
        `UPDATE properties SET ${setSql}, updated_at = now(), updated_by = $${updParams.length + 1} WHERE id = $${updParams.length + 2}`,
        [...updParams, req.user.id, primaryId]
      );
    }

    // ၂) ချိတ်ဆက်မှတ်တမ်းများ — mergee → primary သို့ ရွှေ့မည် (ဘာမှ မပျောက်စေရ)
    //    clients ဇယားတွင် property_id မရှိ (preferred_townships သာ) — follow_ups မှာတော့ ရှိသည်
    for (const m of merges) {
      for (const t of ['property_media', 'property_history', 'ads', 'transactions', 'inquiries', 'follow_ups']) {
        await client.query(`UPDATE ${t} SET property_id = $1 WHERE property_id = $2`, [primaryId, m.id]);
      }
    }
    // ads — အတိအကျတူညီသော မှတ်တမ်းများ (ad_id+website+ရက်+ဈေး) ထပ်နေပါက id ငယ်သော တစ်ခုသာ ထားမည်
    await client.query(
      `DELETE FROM ads a USING ads b
       WHERE a.property_id = $1 AND b.property_id = $1 AND a.id > b.id
         AND LOWER(BTRIM(COALESCE(a.ad_id, ''))) = LOWER(BTRIM(COALESCE(b.ad_id, '')))
         AND LOWER(BTRIM(COALESCE(a.ad_website, ''))) = LOWER(BTRIM(COALESCE(b.ad_website, '')))
         AND COALESCE(a.ad_date, '1900-01-01') = COALESCE(b.ad_date, '1900-01-01')
         AND COALESCE(a.price, -1) = COALESCE(b.price, -1)`,
      [primaryId]
    );

    // ၃) ပေါင်းစည်းကြောင်း မှတ်တမ်း — property_history (field='merge') တွင် မှတ်မည်
    //    (ဘယ်စာရင်းတွေ ပေါင်းခဲ့သည် — code နှင့် id — နောက်ပိုင်း စစ်ဆေးနိုင်ရန်)
    const mergedCodes = merges.map((m) => m.code).filter(Boolean);
    await client.query(
      `INSERT INTO property_history (property_id, field, old_value, new_value, changed_by, username)
       VALUES ($1, 'merge', $2::jsonb, $3::jsonb, $4, $5)`,
      [primaryId, JSON.stringify({ merged: mergedCodes, ids: mergeIds }), JSON.stringify({ into: primary.code }), req.user.id, req.user.username]
    );

    // ၄) mergee စာရင်းများ ဖျက်မည် (ချိတ်ဆက်မှတ်တမ်းများကို အထက်တွင် ရွှေ့ပြီးဖြစ်သည်)
    await client.query('DELETE FROM properties WHERE id = ANY($1::int[])', [mergeIds]);

    await client.query('COMMIT');
    await logActivity(req.user, 'merge_property', 'property', primaryId, { into: primary.code, merged: mergedCodes });
    const fresh = await q1('SELECT * FROM properties WHERE id = $1', [primaryId]);
    res.json({ ok: true, property: fresh, merged: mergedCodes });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    return sendServerError(res, e, 'merge-properties');
  } finally {
    client.release();
  }
});

// ---------- helpers ----------
function numOrNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = parseFloat(String(v).replace(/,/g, ''));
  return isNaN(n) ? null : n;
}
// ဈေးနှုန်း — price (ကျပ်) သို့မဟုတ် price_lakh (သိန်း) ဖြင့် ထည့်နိုင်သည်။
// သိန်း 1 = ကျပ် 100,000 — ဥပမာ price_lakh=1500 → price=150,000,000 (MMK)
// USD/THB/SGD ကဲ့သို့ ငွေကြေးများအတွက်မူ တန်ဖိုးအတိုင်း သိမ်းသည် (PropertyForm နှင့် ကိုက်ညီ)
function importPrice(pick, currency) {
  return resolvePriceKyat({
    price: pick('price', ['price', 'ဈေးနှုန်း']),
    priceLakh: pick('price_lakh', ['price_lakh', 'ဈေးနှုန်း(သိန်း)']),
    currency,
  });
}
function mapType(t) {
  const s = String(t).toLowerCase();
  if (s.includes('house') || s.includes('အိမ်')) return 'house';
  if (s.includes('condo') || s.includes('ကွန်ဒို')) return 'condo';
  if (s.includes('farm') || s.includes('လယ်') || s.includes('စိုက်')) return 'farm';
  if (s.includes('shop') || s.includes('ဆိုင်')) return 'shop';
  if (s.includes('office') || s.includes('ရုံး')) return 'office';
  return 'land';
}
function mapStatus(s) {
  const v = String(s).toLowerCase();
  if (v.includes('sold') || v.includes('ရောင်း')) return 'sold';
  if (v.includes('rent') || v.includes('ငှား')) return 'rented';
  if (v.includes('withdraw') || v.includes('ပြန်')) return 'withdrawn';
  return 'available';
}
function mapPurpose(s) {
  const v = String(s).toLowerCase();
  if (v.includes('rent') || v.includes('ငှား')) return 'rent';
  if (v.includes('both') || v.includes('နှစ်')) return 'both';
  return 'sale';
}
// ဧရိယာ ယူနစ် — Excel တွင် မြန်မာ/အင်္ဂလိပ် ရောနှော ရေးထားနိုင်သည် ('စတုရန်းပေ' · 'sq.ft' · 'Sq Ft')
// ထို့ကြောင့် canonical key (acres / sqft / sqm / perches) သို့ ပြောင်းသည် — ဖောင်ရွေးချယ်မှု (AREA_UNITS)၊
// ဧရိယာ filter နှင့် ထပ်နေမှု စစ်ဆေးခြင်း (toAcres/CASE) တို့ အလုပ်လုပ်ရန် လိုသည်။
// ⚠️ မပြောင်းလျှင် 'စတုရန်းပေ' ကို ဧက ဟု မှားယူသည် (ထို CASE များတွင် default = acres ဖြစ်နေသည်)။
// မသိသော ယူနစ်ကို မူရင်းအတိုင်း ပြန် (ဒေတာ မဖျောက် — Admin က ဖောင်တွင် ပြန်ရွေးနိုင်သည်)
const UNIT_ALIASES = [
  ['acres', ['acres', 'acre', 'ဧက']],
  ['sqft', ['sqft', 'sq ft', 'sqt', 'square feet', 'square foot', 'sq feet', 'စတုရန်းပေ']],
  ['sqm', ['sqm', 'sq m', 'square meter', 'square meters', 'square metre', 'စတုရန်းမီတာ']],
  ['perches', ['perches', 'perch', 'ပေစတုရန်း', 'ပေစတူရန်း', 'ပါချ်']],
  ['hectares', ['hectares', 'hectare', 'ဟက်တာ']],
];
function mapUnit(u) {
  const raw = String(u ?? '').trim();
  if (!raw) return '';
  // နှိုင်းယှဉ်ရန် ပုံစံ — lowercase · အစက်များ ဖယ် · ကွက်လပ် ညိှ ('sq. ft.' → 'sq ft')
  const key = raw.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
  for (const [canonical, aliases] of UNIT_ALIASES) {
    if (aliases.includes(key)) return canonical;
  }
  // 'စတုရန်းပေ (sqft)' ကဲ့သို့ အပိုစာသား ပါလျှင် — စာသားထဲ ပါ/မပါ စစ်သည်
  for (const [canonical, aliases] of UNIT_ALIASES) {
    if (aliases.some((a) => key.includes(a))) return canonical;
  }
  return raw;
}
// 1 စတုရန်းပေ ဈေး ကော်လံ အမည်မျိုးစုံ — Admin mapping တွင် မရွေးထားလျှင် auto-detect
// (ဤ ဇယားများတွင် '1Sft Rate' သည် မြန်မာ့အလေ့အကျင့်အတိုင်း **သိန်း** ဖြင့် ရေးထားတတ်သည် —
//  resolvePerSqft က ဈေး ÷ ဧရိယာ နှင့် နှိုင်းယှဉ်ပြီး ကျပ်/သိန်း ဆုံးဖြတ်သည်)
const PER_SQFT_ALIASES = [
  'price_per_sqft', '1Sft Rate', '1sft rate', '1 Sft Rate', '1 Sqft Rate', '1sqft rate',
  '1SftRate', '1 sqft ဈေး', '1sqft ဈေး', '1 စတုရန်းပေ ဈေး', 'တစ်စတုရန်းပေ ဈေး',
];
// ရည်ရွယ်ချက်အတွက် မြန်မာလို ခေါင်းစဉ်တိုတို — auto-title ဖန်တီးရာတွင် သုံးသည်
function purposeLabel(s) {
  const v = String(s || '').toLowerCase();
  // 'both' / 'နှစ်' ကို 'rent'/'ငှား' မတိုင်မီ စစ်ရမည် — 'ရောင်း/ငှား' ကဲ့သို့ ပေါင်းစပ်တန်ဖိုးများ
  // 'ငှား' နှင့် လည်း ကိုက်နေ၍ ရှေ့ဆုံး branch တွင် အမှားမကျစေရန်
  if (v.includes('both') || v.includes('နှစ်')) return 'ရောင်း/ငှား';
  if (v.includes('rent') || v.includes('ငှား')) return 'အငှား';
  if (v.includes('sale') || v.includes('ရောင်း')) return 'အရောင်း';
  return s ? String(s).trim() : '';
}

export default router;
