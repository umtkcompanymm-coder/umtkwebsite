// ============================================================
//  🧩 properties router — မျှဝေ helper (R9 split · 2026-12-01)
// ------------------------------------------------------------
//  ကုဒ် လိုင်းများကို `routes/properties.js` မှ **အတိအကျ ရွှေ့သည်** —
//  handler logic · SQL · default များကို မ ပြင်ရ။ ခွဲပြီး ဖိုင်များ —
//  `index.js` (တပ်ဆင်သူ) · `list.js` · `importExport.js` · `crud.js` · `reports.js`
// ============================================================

import multer from 'multer';
import { query, q1 } from '../../db.js';
import { getSetting, setSetting } from '../../lib/settings.js';
import { requirePerm } from '../../lib/permissions.js';
import { logActivity } from '../../lib/audit.js';
import { computePolygonAreas } from '../../lib/area.js';
import { buildBrandedPdfFile, pdfPageOptions } from '../../lib/pdf.js';
import { hasForeignLetters } from '../../lib/myanmarText.js';
import { insertAd } from '../ads.js';
import { normalizeI18nInput } from '../../lib/i18n.js';
import { resolvePriceKyat } from '../../lib/importMoney.js';
import { areaDisplay } from '../../lib/areaDisplay.js';

// ---------------- helpers · constants (route အားလုံး သုံးသည်) ----------------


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
// 📥 ဧရိယာ ကော်လံ parser — export ဖိုင် ("40×60 ပေ") ကို ပြန်သွင်းတင်သည့်အခါ ဧရိယာ မပျောက်စေရ

export const PROPERTY_FIELDS = [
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
export const AREA_ACRES_SQL = `COALESCE(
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
export const AREA_SQFT_SQL = `(CASE p.area_unit
      WHEN 'acres' THEN p.area_value * 43560
      WHEN 'sqft' THEN p.area_value
      WHEN 'sqm' THEN p.area_value * 10.763910416709722
      WHEN 'perches' THEN p.area_value * 272.25
      WHEN 'hectares' THEN p.area_value * 107639.10416709722
      ELSE NULL END)`;
export const AREA_MISMATCH_SQL = `(p.dim_length > 0 AND p.dim_width > 0 AND p.area_value > 0
      AND ${AREA_SQFT_SQL} IS NOT NULL
      AND ABS(p.dim_length * p.dim_width - ${AREA_SQFT_SQL}) > GREATEST(p.dim_length * p.dim_width * 0.01, 1))`;

// ---------------- LOCATIONS (existing values for datalists) ----------------
// အိမ်ခြံမြေဒေတာမှ ရသော စာရင်း + Administration မှ စီမံထားသော locations စာရင်း နှစ်မျိုးလုံး ပေါင်းပြသည်
// ⭐ Agent (Portal) များလည်း ဒီ list ကို ရယူနိုင် (PropertyForm တစ်ခုတည်း သုံးစေရန်) — staff များမှာ properties.view လို
export const locationsGuard = (req, res, next) => (req.user?.role === 'agent' ? next() : requirePerm('properties.view')(req, res, next));

// ---------------- IMPORT (xlsx / csv) ----------------
export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// ---------------- EXPORT ----------------
// DATE ကို YYYY-MM-DD (local timezone) အဖြစ် ဖော်မတ်ရန် — toISOString က UTC ဖြစ်၍ မြန်မာ (UTC+6:30) တွင် တစ်ရက် နောက်ပြန်ကျတတ်သည်
export function fmtYmd(d) {
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
  const dt = typeof d === 'string' ? new Date(d) : new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Export/Email များ အတွက် ဘုံ filter + sort ဆောက်လုပ်မှု — list (GET /api/properties) နှင့် တူညီသော စည်းမျဉ်း
export function buildPropFilter(src) {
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
export const PDF_COLUMNS = [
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
export const DEFAULT_PDF_COLS = ['code', 'title', 'type', 'status', 'township', 'area', 'price', 'agent_name', 'transaction_count', 'entry_date', 'updated_at'];
export const PDF_COL_KEYS = new Set(PDF_COLUMNS.map((c) => c.key));

export async function buildPropertiesPdf(src, user) {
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
export const DROPDOWN_DEFAULTS = {
  property_types: ['house', 'land', 'condo', 'farm', 'shop', 'office', 'other'],
  land_types: ['လယ်မြေ', 'ယာမြေ', 'ဥယျာဉ်မြေ', 'ရပ်ရွာမြေ', 'မြို့မြေ', 'စက်မှုမြေ', 'စီးပွားရေးမြေ', 'အခြား'],
  doc_types: ['ဂရမ်', 'ပါမစ်', 'စာချုပ်စာတမ်း', 'အမြဲတမ်းမြေစာချုပ်', 'ဌာနခွဲခွင့်ပြုချက်', 'အမွေစာချုပ်', 'ပြောင်းရွှေ့စာချုပ်', 'အခြား'],
  owner_statuses: ['alive', 'deceased'],
  currencies: ['MMK', 'USD', 'THB', 'SGD', 'EUR', 'JPY'],
};
// form field → dropdown_options key
export const NEW_OPT_KEYS = { type: 'property_types', land_type: 'land_types', doc_type: 'doc_types', owner_status: 'owner_statuses', currency: 'currencies' };
export function optionEntryKeys(entry) {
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
    const rawOptions = await getSetting('dropdown_options');
    let custom = {};
    if (rawOptions) { try { custom = JSON.parse(rawOptions); } catch { custom = {}; } }
    const list = Array.isArray(custom[listKey]) ? custom[listKey] : [];
    if (list.some((t) => optionEntryKeys(t).includes(key))) continue; // စနစ်စာရင်းထဲ ရှိပြီးသား → မထည့်
    custom[listKey] = [...list, name];
    await setSetting('dropdown_options', JSON.stringify(custom));
    await logActivity(req.user, 'update_settings', 'settings', null, { keys: ['dropdown_options'], [listKey]: name, via: 'property_form' });
  }
  return raw;
}

// ---------------- MERGE (ထပ်နေသော စာရင်းများ ပေါင်းစည်းခြင်း) ----------------
// User က ထပ်နေသော စာရင်းဟု သတ်မှတ်ထားသော အိမ်ခြံမြေများကို တစ်ခုတည်း ဖြစ်အောင် ပေါင်းမည်။
// - ချိတ်ဆက်မှတ်တမ်းအားလုံး (ဓာတ်ပုံ/ဗီဒီယို · ဈေးနှုန်းသမိုင်း · ကြော်ငြာမှတ်တမ်း · ရောင်း/ငှားမှတ်တမ်း ·
//   မေးမြန်းချက်များ · Client ချိတ်ဆက်မှု) ကို အဓိကစာရင်းသို့ ရွှေ့မည် (ဘာမှ မပျောက်စေရ)
// - fields မှာ client က တစ်ကွက်ချင်း ရွေးထားသော တန်ဖိုးများ (ဘယ်စာရင်းမှ ယူမည်) ကို ပို့သည်
// - tags/features ပေါင်းစည်း · views ပေါင်းစုသည်
export const MERGEABLE_COLUMNS = [
  'title', 'type', 'status', 'purpose', 'price', 'rent_price', 'currency',
  'area_value', 'area_unit', 'dim_length', 'dim_width', 'frontage_ft', 'price_per_sqft',
  'description', 'address', 'township', 'region', 'ward_village', 'street', 'lot_no', 'parcel_no',
  'land_type', 'doc_type', 'owner_status', 'owner_name', 'owner_phone', 'agent_name', 'agent_phone',
  'building_name', 'bedrooms', 'bathrooms', 'floors', 'facing', 'latitude', 'longitude', 'google_map_url',
  'entry_date', 'fb_url', 'tiktok_url', 'youtube_url', 'instagram_url', 'linkedin_url', 'x_url', 'is_active',
];
export const MERGE_NUM_COLUMNS = ['price', 'rent_price', 'area_value', 'dim_length', 'dim_width', 'frontage_ft', 'price_per_sqft', 'latitude', 'longitude', 'bedrooms', 'bathrooms', 'floors', 'views'];

// ---------- helpers ----------
export function numOrNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = parseFloat(String(v).replace(/,/g, ''));
  return isNaN(n) ? null : n;
}
// ဈေးနှုန်း — price (ကျပ်) သို့မဟုတ် price_lakh (သိန်း) ဖြင့် ထည့်နိုင်သည်။
// သိန်း 1 = ကျပ် 100,000 — ဥပမာ price_lakh=1500 → price=150,000,000 (MMK)
// USD/THB/SGD ကဲ့သို့ ငွေကြေးများအတွက်မူ တန်ဖိုးအတိုင်း သိမ်းသည် (PropertyForm နှင့် ကိုက်ညီ)
export function importPrice(pick, currency) {
  return resolvePriceKyat({
    price: pick('price', ['price', 'ဈေးနှုန်း']),
    priceLakh: pick('price_lakh', ['price_lakh', 'ဈေးနှုန်း(သိန်း)']),
    currency,
  });
}
export function mapType(t) {
  const s = String(t).toLowerCase();
  if (s.includes('house') || s.includes('အိမ်')) return 'house';
  if (s.includes('condo') || s.includes('ကွန်ဒို')) return 'condo';
  if (s.includes('farm') || s.includes('လယ်') || s.includes('စိုက်')) return 'farm';
  if (s.includes('shop') || s.includes('ဆိုင်')) return 'shop';
  if (s.includes('office') || s.includes('ရုံး')) return 'office';
  return 'land';
}
export function mapStatus(s) {
  const v = String(s).toLowerCase();
  if (v.includes('sold') || v.includes('ရောင်း')) return 'sold';
  if (v.includes('rent') || v.includes('ငှား')) return 'rented';
  if (v.includes('withdraw') || v.includes('ပြန်')) return 'withdrawn';
  return 'available';
}
export function mapPurpose(s) {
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
export const UNIT_ALIASES = [
  ['acres', ['acres', 'acre', 'ဧက']],
  ['sqft', ['sqft', 'sq ft', 'sqt', 'square feet', 'square foot', 'sq feet', 'စတုရန်းပေ']],
  ['sqm', ['sqm', 'sq m', 'square meter', 'square meters', 'square metre', 'စတုရန်းမီတာ']],
  ['perches', ['perches', 'perch', 'ပေစတုရန်း', 'ပေစတူရန်း', 'ပါချ်']],
  ['hectares', ['hectares', 'hectare', 'ဟက်တာ']],
];
export function mapUnit(u) {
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
export const PER_SQFT_ALIASES = [
  'price_per_sqft', '1Sft Rate', '1sft rate', '1 Sft Rate', '1 Sqft Rate', '1sqft rate',
  '1SftRate', '1 sqft ဈေး', '1sqft ဈေး', '1 စတုရန်းပေ ဈေး', 'တစ်စတုရန်းပေ ဈေး',
];
// ရည်ရွယ်ချက်အတွက် မြန်မာလို ခေါင်းစဉ်တိုတို — auto-title ဖန်တီးရာတွင် သုံးသည်
export function purposeLabel(s) {
  const v = String(s || '').toLowerCase();
  // 'both' / 'နှစ်' ကို 'rent'/'ငှား' မတိုင်မီ စစ်ရမည် — 'ရောင်း/ငှား' ကဲ့သို့ ပေါင်းစပ်တန်ဖိုးများ
  // 'ငှား' နှင့် လည်း ကိုက်နေ၍ ရှေ့ဆုံး branch တွင် အမှားမကျစေရန်
  if (v.includes('both') || v.includes('နှစ်')) return 'ရောင်း/ငှား';
  if (v.includes('rent') || v.includes('ငှား')) return 'အငှား';
  if (v.includes('sale') || v.includes('ရောင်း')) return 'အရောင်း';
  return s ? String(s).trim() : '';
}

