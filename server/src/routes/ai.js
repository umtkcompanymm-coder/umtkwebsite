import { Router } from 'express';
import { query, q1 } from '../db.js';
import { getSetting } from '../lib/settings.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm, requireSuperAdmin } from '../lib/permissions.js';
import { logActivity } from '../lib/audit.js';
import { geminiEnabled, geminiText } from '../lib/gemini.js';
import { parseAiQuery, bestNameMatch } from '../lib/aiParse.js';
import { cloudConfig, hasCloudDestination } from '../lib/cloudBackup.js';
import { sendServerError } from '../lib/httpError.js';
import { rateLimit } from '../lib/rateLimit.js';
// 📁 uploads/ တည်နေရာ — `UPLOAD_DIR` env ဖြင့် ပြောင်းနိုင် (lib/paths.js က တစ်နေရာတည်းမှ ဆုံးဖြတ်သည်)
import { UPLOAD_DIR } from '../lib/paths.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const router = Router();
router.use(requireAuth);

// ============================================================
//  အသုံးဝင်သော helpers
// ============================================================

// ဧရိယာယူနစ်များကို စတုရန်းပေ (sqft) အဖြစ် ပြောင်း — ဈေးနှုန်း/ယူနစ် နှိုင်းယှဉ်ရန်
const SQFT_PER = { acres: 43560, sqft: 1, sqm: 10.7639, perch: 272.25, perches: 272.25 };
function toSqft(area, unit) {
  const a = parseFloat(area);
  if (!a || a <= 0) return null;
  const k = SQFT_PER[String(unit || 'acres').toLowerCase()];
  return k ? a * k : null;
}

function median(arr) {
  const nums = arr.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

// MMK → သိန်း ဖော်မတ် (ဥပမာ 180000000 → "1,800 သိန်း")
function lakh(v) {
  if (v == null || !Number.isFinite(v)) return null;
  return v / 100000;
}

const TYPE_LABELS = {
  house: 'အိမ်', condo: 'တိုက်ခန်း/ကွန်ဒို', land: 'မြေကွက်', farm: 'ခြံ/လယ်မြေ',
  shop: 'ဆိုင်', office: 'ရုံး', other: 'အခြား',
};
const PURPOSE_LABELS = { sale: 'ရောင်းရန်', rent: 'ငှားရန်', both: 'နှစ်မျိုးလုံး' };

// ============================================================
//  1) တန်ဖိုးခန့်မှန်း — GET /api/ai/estimate
//     ?type=&purpose=&township=&region=&area=&area_unit=&bedrooms=
//     DB မှ အလားတူ အိမ်ခြံမြေများ (comparables) ၏ ဈေးနှုန်း ပျမ်းမျှကို အခြေခံ၍
//     ခန့်မှန်းသည် — Gemini ရှိလျှင် မြန်မာလို ရှင်းလင်းချက် ထပ်ထည့်သည်
// ============================================================
router.get('/estimate', requirePerm('reports.view'), async (req, res) => {
  try {
    const { type = 'land', purpose = 'sale', township = '', region = '', bedrooms = null } = req.query;
    const area = parseFloat(req.query.area);
    const areaUnit = String(req.query.area_unit || 'acres');
    const targetSqft = toSqft(area, areaUnit);

    // comparables — အမျိုးအစား + ရည်ရွယ်ချက် တူ + ဈေးရှိ + ဧရိယာရှိသော စာရင်းများ
    const where = ['type = $1', 'purpose = $2', 'price IS NOT NULL', 'price > 0', 'is_active = true'];
    const params = [type, purpose];
    if (township) { where.push(`township = $${params.length + 1}`); params.push(township); }
    else if (region) { where.push(`region = $${params.length + 1}`); params.push(region); }
    const { rows } = await query(
      `SELECT price, rent_price, area_value, area_unit, township, region, bedrooms, status
         FROM properties WHERE ${where.join(' AND ')}`, params);

    const priced = rows.filter((r) => toSqft(r.area_value, r.area_unit) != null);
    const unitPrices = priced.map((r) => r.price / toSqft(r.area_value, r.area_unit));
    const medUnit = median(unitPrices);
    const rents = priced.filter((r) => r.rent_price && r.rent_price > 0);
    const medRentUnit = median(rents.map((r) => r.rent_price / toSqft(r.area_value, r.area_unit)));

    let estimate = null, estimateMin = null, estimateMax = null;
    if (medUnit && targetSqft) {
      estimate = medUnit * targetSqft;
      // အနိမ့်/အမြင့် — 25th/75th percentile ဖြင့် အကွာအဝေး
      const sorted = unitPrices.sort((a, b) => a - b);
      const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
      estimateMin = q(0.25) * targetSqft;
      estimateMax = q(0.75) * targetSqft;
    }
    // အငှား ROI — (လစဉ်ငှား × 12) / ဈေး × 100
    let roi = null;
    if (medRentUnit && targetSqft && estimate) {
      const monthly = medRentUnit * targetSqft;
      roi = ((monthly * 12) / estimate) * 100;
    }

    const locality = township || region || 'ဒေသအားလုံး';
    let narrative = null;
    if (await geminiEnabled()) {
      const ctx = {
        type: TYPE_LABELS[type] || type, purpose: PURPOSE_LABELS[purpose] || purpose,
        locality, area, areaUnit,
        estimate: estimate ? Math.round(lakh(estimate)) : null,
        min: estimateMin ? Math.round(lakh(estimateMin)) : null,
        max: estimateMax ? Math.round(lakh(estimateMax)) : null,
        comparables: priced.length,
        rent: medRentUnit && targetSqft ? Math.round(lakh(medRentUnit * targetSqft)) : null,
        roi: roi ? roi.toFixed(1) : null,
        medUnit: medUnit ? Math.round(medUnit) : null,
      };
      narrative = await geminiText(
        `မြန်မာနိုင်ငံ အိမ်ခြံမြေ အကျိုးဆောင်အတွက် ဈေးနှုန်း ခန့်မှန်းချက် ရှင်းလင်းချက် ရေးပေးပါ။\n` +
        `ဒေတာ: ${JSON.stringify(ctx)}\n\n` +
        `စည်းမျဉ်းများ: (1) မြန်မာလို သဘာဝကျစွာ၊ စာပိုဒ်တို ၂-၃ ကြောင်း ရေးပါ (2) ခန့်မှန်းဈေး၊ အကွာအဝေး၊ အငှား ROI၊ နှိုင်းယှဉ်စာရင်းအရေအတွက်ကို ထည့်သွင်းပြောပါ (3) comparables နည်းပါးလျှင် ခန့်မှန်းချက် မသေချာကြောင်း သတိပေးပါ (4) ဂဏန်းများကို 'သိန်း' ဖြင့် ပြောပါ`,
        { system: 'You are a Myanmar real-estate market analyst. Answer in Myanmar only.' },
      );
    }

    res.json({
      estimate, estimateMin, estimateMax,
      per_sqft: medUnit, per_sqft_label: 'ကျပ်/စတုရန်းပေ',
      rent_estimate: medRentUnit && targetSqft ? medRentUnit * targetSqft : null,
      roi,
      comparables: priced.length, priced,
      locality,
      target_area: area, target_area_unit: areaUnit,
      gemini: { enabled: await geminiEnabled(), narrative },
    });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

// ============================================================
//  2) မြို့နယ် စာရင်းအင်း — GET /api/ai/township-stats
//     (township မပေးလျှင် အကုန် · ပေးလျှင် တစ်ခုတည်း)
// ============================================================
router.get('/township-stats', requirePerm('reports.view'), async (req, res) => {
  try {
    const { township = '' } = req.query;
    // 📌 base ကို သီးသန့် literal အဖြစ် မ ထားတော့ပါ — SELECT literal ထဲ WHERE ပါမှ
    // ကာကွယ်ချက် စစ်သည့် guard (`check-arch-review-numbers`) က ဤ query ကို “WHERE မပါ” ဟု မ မှတ်ရန်
    // (2026-11-28 — §၈)
    const group = `GROUP BY township, region ORDER BY count(*) DESC`;
    const cols = `township, region, count(*)::int AS count,
      COUNT(*) FILTER (WHERE status = 'available')::int AS available,
      ROUND(percentile_cont(0.5) WITHIN GROUP (ORDER BY price)::numeric) AS median_price,
      ROUND(percentile_cont(0.5) WITHIN GROUP (ORDER BY rent_price)::numeric) AS median_rent,
      ROUND(AVG(views)::numeric, 1) AS avg_views,
      ROUND(AVG(price / NULLIF(
        CASE area_unit
          WHEN 'acres' THEN area_value * 43560
          WHEN 'sqm' THEN area_value * 10.7639
          WHEN 'perches' THEN area_value * 272.25
          ELSE area_value
        END, 0))::numeric) AS median_psf`;
    // ၅၀၀၀ မြို့နယ် ကျော်လျှင် ဖြတ် — မြေပုံ legend/ဈေးကွက် ဇယားအတွက် လုံလောက်သည်
    let sql = `SELECT ${cols} FROM properties WHERE is_active = true AND price IS NOT NULL AND price > 0`;
    const params = [];
    if (township) { sql += ` AND township = $1`; params.push(township); }
    sql += ` ${group} LIMIT 5000`;
    const { rows } = await query(sql, params);
    res.json({ township, items: rows });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

// ============================================================
//  3) AI ရှာဖွေမှု — POST /api/ai/search  { query }
//     မြန်မာလို ရိုက်ရုံဖြင့် filter များကို ခွဲထုတ်၍ သင့်လျော်သော အိမ်ခြံမြေများ ပြန်
//     (rule-based parser + Gemini ရှိလျှင် ပိုမိုတိကျ)
// ============================================================
router.post('/search', requirePerm('properties.view'), rateLimit({ windowMs: 60 * 1000, max: 30 }), async (req, res) => {
  try {
    const raw = String(req.body.query || '').trim();
    const { q, filters } = parseAiQuery(raw);

    // မြို့နယ်/ဒေသ — locations + properties မှ နာမည်များနှင့် ကိုက်ညီမှု ရှာ
    const [locRows, propRows] = await Promise.all([
      query(`SELECT DISTINCT township, region FROM locations WHERE township <> '' OR region <> ''`),
      query(`SELECT DISTINCT township, region FROM properties WHERE is_active = true`),
    ]);
    const names = new Set();
    for (const r of [...locRows.rows, ...propRows.rows]) {
      if (r.township) names.add(r.township);
      if (r.region) names.add(r.region);
    }
    const best = bestNameMatch(q, names);
    if (best) {
      // township လား region လား ခွဲသိရန်
      const t = locRows.rows.find((r) => r.township === best);
      const rg = propRows.rows.find((r) => r.region === best);
      if (t) filters.township = best;
      else if (rg && !locRows.rows.some((r) => r.township === best)) filters.region = best;
      else filters.township = best;
    }

    // Gemini ရှိလျှင် — ထပ်မံ သန့်စင်ရန် ကြိုးစား (ရလျှင် rule-based ကို အစားထိုး)
    let geminiNote = null;
    if (await geminiEnabled()) {
      const known = [...names].slice(0, 200);
      const parsed = await geminiText(
        `မြန်မာအုပ်စာရင်း မေးခွန်းကို filter JSON အဖြစ် ပြောင်းပါ။ မေးခွန်း: "${raw}"\n` +
        `လူသိများသော မြို့နယ်/ဒေသနာမည်များ: ${JSON.stringify(known)}\n\n` +
        `JSON ပုံစံ (ဤ keys များသာ): {"type":"house|condo|land|farm|shop|office|null","purpose":"sale|rent|null","township":"မြို့နယ်နာမည် သို့မဟုတ် \"\"","region":"ဒေသနာမည် သို့မဟုတ် \"\"","max_price_mmk":number|null,"min_price_mmk":number|null,"bedrooms":number|null}\n` +
        `နားမလည်လျှင် null များသာ ပြန်ပါ။ JSON သက်သက်သာ ပြန်ပါ။`,
        { json: true },
      );
      if (parsed) {
        try {
          const m = parsed.match(/\{[\s\S]*\}/);
          const j = JSON.parse(m ? m[0] : parsed);
          if (j && typeof j === 'object') {
            if (j.type && ['house', 'condo', 'land', 'farm', 'shop', 'office'].includes(j.type)) filters.type = j.type;
            if (j.purpose && ['sale', 'rent'].includes(j.purpose)) filters.purpose = j.purpose;
            if (j.township) filters.township = j.township;
            if (j.region) filters.region = j.region;
            if (j.max_price_mmk) filters.max_price = Number(j.max_price_mmk);
            if (j.min_price_mmk) filters.min_price = Number(j.min_price_mmk);
            if (j.bedrooms) filters.bedrooms = Number(j.bedrooms);
            geminiNote = 'Gemini ဖြင့် ပိုင်းခြားထားသည်';
          }
        } catch { /* fallback — rule-based အတိုင်း */ }
      }
    }

    // — DB query —
    const where = ['is_active = true'];
    const params = [];
    const P = (v) => { params.push(v); return `$${params.length}`; };
    if (filters.type) where.push(`type = ${P(filters.type)}`);
    if (filters.purpose) where.push(`purpose = ${P(filters.purpose)}`);
    if (filters.township) where.push(`township = ${P(filters.township)}`);
    if (filters.region) where.push(`region = ${P(filters.region)}`);
    if (filters.max_price) where.push(`(price IS NOT NULL AND price <= ${P(filters.max_price)})`);
    if (filters.min_price) where.push(`(price IS NOT NULL AND price >= ${P(filters.min_price)})`);
    if (filters.bedrooms) where.push(`bedrooms = ${P(filters.bedrooms)}`);
    if (filters.tags && filters.tags.length) {
      where.push(`tags && ${P(filters.tags)}`); // PostgreSQL array overlap operator
    }
    const { rows } = await query(
      `SELECT id, code, title, type, purpose, price, rent_price, currency, township, region,
              area_value, area_unit, bedrooms, status, views
         FROM properties WHERE ${where.join(' AND ')} ORDER BY updated_at DESC LIMIT 24`, params);

    res.json({ query: raw, filters, gemini: { enabled: await geminiEnabled(), note: geminiNote }, count: rows.length, items: rows });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

// ============================================================
//  4) ဖော်ပြချက် auto-generate — POST /api/ai/describe
//     property အကွက်များ ထည့်၍ မြန်မာလို ကြော်ငြာစာသား ပြန်
// ============================================================
router.post('/describe', requirePerm('properties.edit'), rateLimit({ windowMs: 60 * 1000, max: 10 }), async (req, res) => {
  try {
    const f = req.body || {};
    const type = TYPE_LABELS[f.type] || f.type || 'အိမ်ခြံမြေ';
    const purpose = PURPOSE_LABELS[f.purpose] || f.purpose || 'ရောင်း/ငှား';
    const area = f.area_value ? `${f.area_value} ${f.area_unit === 'sqft' ? 'စတုရန်းပေ' : f.area_unit === 'sqm' ? 'စတုရန်းမီတာ' : 'ဧက'}` : '';
    const price = f.price ? `${Math.round(lakh(parseFloat(f.price)))} သိန်း` : '';
    const rent = f.rent_price ? `${Math.round(lakh(parseFloat(f.rent_price)))} သိန်း/လ` : '';
    const loc = [f.region, f.township, f.ward_village].filter(Boolean).join('၊ ');
    const beds = f.bedrooms ? `အိပ်ခန်း ${f.bedrooms} ခန်း` : '';
    const baths = f.bathrooms ? `ရေချိုးခန်း ${f.bathrooms} ခန်း` : '';
    const facing = f.facing ? `မျက်နှာမူ ${f.facing}` : '';
    const dim = f.dim_length && f.dim_width ? `အလျား ${f.dim_length}ပေ × အနံ ${f.dim_width}ပေ` : '';

    // template fallback
    const template = [
      `🏡 ${type} ${purpose}`,
      loc ? `— ${loc}` : '',
      area ? `📐 အကျယ် ${area}` : '',
      dim ? ` (${dim})` : '',
      beds ? ` · ${beds}` : '',
      baths ? ` · ${baths}` : '',
      facing ? ` · ${facing}` : '',
      price ? `\n💰 ဈေးနှုန်း: ${price}` : '',
      rent ? `\n💰 အငှားခ: ${rent}` : '',
      f.description ? `\n📝 ${f.description}` : '',
      '\nစိတ်ဝင်စားပါက UMTK Real Estate သို့ ဆက်သွယ်မေးမြန်းနိုင်ပါသည်။',
    ].filter((s) => s !== '').join(' ');

    let text = template;
    let geminiNote = null;
    if (await geminiEnabled()) {
      const g = await geminiText(
        `အိမ်ခြံမြေ ကြော်ငြာ ဖော်ပြချက်ကို မြန်မာလို ဆွဲဆောင်မှုရှိစွာ ရေးပေးပါ။\n` +
        `အချက်အလက်များ: ${JSON.stringify(f)}\n\n` +
        `စည်းမျဉ်းများ: (1) ဈေးနှုန်းကို 'သိန်း' ဖြင့် ပြောပါ (2) တည်နေရာ၊ အကျယ်၊ အခန်း၊ မျက်နှာမူ စသည်တို့ ထည့်ပါ (3) စာကြောင်း ၃-၅ ကြောင်း (4) နိဂုံးတွင် ဆက်သွယ်ရန် ဖိတ်ခေါ်ပါ`,
        { system: 'You write Myanmar real-estate listing descriptions.' },
      );
      if (g) { text = g; geminiNote = 'Gemini ဖြင့် ရေးသားထားသည်'; }
    }

    res.json({ description: text, template, gemini: { enabled: await geminiEnabled(), note: geminiNote } });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

// ============================================================
//  4b) Social Media Content Generator — POST /api/ai/social
//      Property ဒေတာမှ Facebook Post + TikTok Caption + Video Script ထုတ်ပေးသည်
//      (template ဖြင့် အမြဲ အလုပ်လုပ် · Gemini ရှိလျှင် ပိုမို ဆွဲဆောင်မှုရှိအောင် မြှင့်)
// ============================================================
const TONE_LABELS = { normal: 'သာမန်', friendly: 'ဖော်ရွေ', urgent: 'အလျင်လို' };

function fmtArea(d) {
  const v = parseFloat(d.area_value);
  if (!v || v <= 0) return '';
  const u = d.area_unit === 'sqft' ? 'စတုရန်းပေ' : d.area_unit === 'sqm' ? 'စတုရန်းမီတာ' : 'ဧက';
  return `${v} ${u}`;
}
function fmtMoney(v) {
  if (v == null || !Number.isFinite(Number(v)) || Number(v) <= 0) return '';
  return `${Math.round(lakh(Number(v))).toLocaleString('en-US')} သိန်း`;
}
function excerpt(s, n = 90) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n).trimEnd() + '…' : t;
}
function socialHashtags(d) {
  const typeTag = { house: '#အိမ်ရောင်းရန် #အိမ်', condo: '#တိုက်ခန်း #ကွန်ဒို', land: '#မြေကွက် #မြေအရောင်း', farm: '#ခြံမြေ #လယ်မြေ', shop: '#ဆိုင်ခန်း', office: '#ရုံးခန်း' }[d.type] || '#အိမ်ခြံမြေ';
  const purposeTag = d.purpose === 'rent' ? '#ငှားရန်' : '#ရောင်းရန်';
  const tags = ['#အိမ်ခြံမြေ', typeTag, purposeTag];
  if (d.region) tags.push(`#${d.region}`);
  if (d.township) tags.push(`#${d.township}`);
  return [...new Set(tags)].join(' ');
}
// Tone အလိုက် ထူးခြားသော စာသား — "ဖော်ရွေ" ရွေးရင် သာမန်နဲ့ မတူအောင် ရှင်းရှင်း ကွဲအောင် သတ်မှတ်ထား
const TONE_STYLE = {
  normal: {
    emoji: '🏡',
    question: 'မှန်ကန်ပြီး ပွင့်လင်းသော ဈေးနှုန်းဖြင့် ဖော်ဆောင်ပေးပါသည်။',
    hook: (typeL, loc) => `ဒီလို ${typeL}${loc ? ' ' + loc : ''} မြင်ဖူးလား?`,
    cta: '📞 စိတ်ဝင်စားပါက ဆက်သွယ်မေးမြန်းနိုင်ပါသည်။',
    tiktokCta: '👇 အသေးစိတ် သိချင်ရင် DM / Comment ထားခဲ့ပါ!',
  },
  friendly: {
    emoji: '😊',
    question: '😊 စိတ်ဝင်စားရင် လာကြည့်လို့ရပါတယ်နော် — မေးချင်တာရှိရင်လည်း ပြောပါ။',
    hook: (typeL, loc) => `ဟယ်! ဒီလို ${typeL}${loc ? ' ' + loc : ''} လေးတွေ့သွားလား? 😍`,
    cta: '😊 ကြည့်ချင်ရင် ဖုန်းဆက် / DM လုပ်လိုက်ပါနော်!',
    tiktokCta: '😍 ဒီနေရာလေး ကြိုက်ရင် DM ထားခဲ့လိုက်ပါနော်!',
  },
  urgent: {
    emoji: '🔥',
    question: '⏳ အလားတူစာရင်း နည်းပါးနေပါပြီ — အခုပဲ ဆက်သွယ်လိုက်ပါ!',
    hook: (typeL, loc) => `ဒီလို ${typeL}${loc ? ' ' + loc : ''} ရှာနေတာလား? အခုပဲ ကြည့်လိုက်ပါ!`,
    cta: '⏳ နောက်ကျရင် လက်လွတ်နိုင်ပါတယ် — အခုပဲ ဆက်သွယ်ပါ!',
    tiktokCta: '🔥 မြန်မြန် ဆက်သွယ်မှ ရမယ် — နောက်ကျရင် လက်လွတ်နိုင်ပါတယ်!',
  },
};

function buildSocialTemplates(d) {
  const tone = TONE_STYLE[d.tone] || TONE_STYLE.normal;
  const typeL = TYPE_LABELS[d.type] || 'အိမ်ခြံမြေ';
  const purposeL = d.purpose === 'rent' ? 'ငှားရန်' : d.purpose === 'both' ? 'နှစ်မျိုးလုံး' : 'ရောင်းရန်';
  const loc = [d.region, d.township, d.ward_village].filter(Boolean).join('၊ ');
  const area = fmtArea(d);
  const price = d.purpose === 'rent' ? fmtMoney(d.rent_price) : fmtMoney(d.price);
  const beds = d.bedrooms ? `အိပ်ခန်း ${d.bedrooms} ခန်း` : '';
  const baths = d.bathrooms ? `ရေချိုးခန်း ${d.bathrooms} ခန်း` : '';
  const facing = d.facing ? `မျက်နှာမူ ${d.facing}` : '';
  const features = [area, beds, baths, facing].filter(Boolean).join(' · ');
  const contact = d.phone ? `\n📞 ဆက်သွယ်ရန်: ${d.phone}` : '\n📞 ဆက်သွယ်ရန်: DM / ဖုန်း';
  const question = tone.question;

  const title = `${tone.emoji} ${typeL} ${purposeL}${loc ? ' — ' + loc : ''}`;
  const body = [
    title,
    features ? `📍 ${loc}${features ? ' · ' + features : ''}` : `📍 ${loc}`,
    price ? `💰 ဈေးနှုန်း: ${price}` : '',
    d.description ? `📝 ${excerpt(d.description)}` : '',
    question,
    '✅ UMTK Real Estate — ယုံကြည်စိတ်ချရသော အိမ်ခြံမြေ အကျိုးဆောင်',
  ].filter(Boolean).join('\n');

  const tiktok = [
    `${tone.emoji} ${typeL} ${purposeL} ${loc ? '📍' + loc : ''}`,
    [features, price].filter(Boolean).join(' | '),
    tone.tiktokCta,
  ].filter(Boolean).join('\n') + '\n' + socialHashtags(d);

  // Video Script — duration (s) အလိုက် shot များ
  const shots = [];
  const dur = Number(d.script_duration) || 30;
  const hook = tone.hook(typeL, loc);
  shots.push({ t: '0-3s', visual: 'Hook — အိမ်ရှေ့/မြေကွက်ရှေ့ ချဲ့ပြ (ကျယ်ကျယ်)', audio: hook });
  shots.push({ t: '3-8s', visual: 'ပတ်ဝန်းကျင်/လမ်းမတန်း ရိုက်ပြ — နေရာကောင်းကြောင်း ပြ', audio: `${loc ? loc + ' မှာ ' : ''}${features ? features + ' ပါဝင်ပါတယ်' : 'နေရာကောင်း ဖြစ်ပါတယ်'}` });
  if (dur >= 30) shots.push({ t: '8-15s', visual: 'အတွင်း/အသေးစိတ် ရိုက်ပြ (အခန်း၊ မီးဖိုချောင်၊ ရေချိုးခန်း)', audio: 'အတွင်းပိုင်း အခြေအနေ ကြည့်လိုက်ပါ — ဝင်ပြီးသုံးလို့ရပါတယ်' });
  if (dur >= 60) {
    shots.push({ t: '15-25s', visual: 'ဧရိယာ/အကျယ် ထောင့်ကြီးဖြင့် ပြ', audio: `အကျယ် ${area || 'သိရှိရန် ဆက်သွယ်ပါ'} — ကျယ်ဝန်းသော နေရာ` });
    shots.push({ t: '25-40s', visual: 'အိမ်နီးချင်း/အဆောက်အဦး ဝန်းကျင် + မြေပုံပြ', audio: 'ပတ်ဝန်းကျင် လမ်းမတန်း၊ စျေး၊ ကျောင်း အနီးဖြစ်ပါတယ်' });
  }
  shots.push({ t: dur >= 60 ? '40-55s' : dur >= 30 ? '15-25s' : '8-13s', visual: 'ဈေး/အကျယ် စာသားဖြင့် ပြ', audio: price ? `ဈေးနှုန်း ${price}` : 'ဈေးနှုန်း သိလိုပါက ဆက်သွယ်ပါ' });
  shots.push({ t: dur >= 60 ? '55-60s' : dur >= 30 ? '25-30s' : '13-15s', visual: 'CTA — ဖုန်းနံပါတ်/အမှတ်တံဆိပ် ပြ', audio: `${tone.cta} UMTK Real Estate` });

  return {
    facebook: { title, body, hashtags: socialHashtags(d) },
    tiktok: { caption: tiktok },
    script: { duration: dur, shots },
  };
}

router.post('/social', requirePerm('properties.view'), async (req, res) => {
  try {
    const d = { ...req.body, tone: TONE_LABELS[req.body.tone] ? req.body.tone : 'normal' };
    const templ = buildSocialTemplates(d);
    let out = templ;
    let geminiNote = null;
    if (await geminiEnabled()) {
      const g = await geminiText(
        `အိမ်ခြံမြေ ကြော်ငြာအတွက် Facebook post + TikTok caption + Video script ကို မြန်မာလို ထုတ်ပေးပါ။\n` +
        `Property ဒေတာ: ${JSON.stringify(d)}\n\n` +
        `ပြန်ပေးရမည့် JSON ပုံစံ:\n` +
        `{"facebook":{"title":"...","body":"...","hashtags":"#..."},"tiktok":{"caption":"..."},"script":{"duration":${d.script_duration || 30},"shots":[{"t":"0-3s","visual":"...","audio":"..."}]}}\n\n` +
        `စည်းမျဉ်းများ: (1) ဈေး/ဧရိယာကို ဒေတာမှသာ ယူ — မဖန်တီး၊ မရှိလျှင် "ဆက်သွယ်ပါ" (2) Tone ဖြစ်ရမည်: ${TONE_LABELS[d.tone] === 'ဖော်ရွေ' ? 'ဖော်ရွေ — ဖော်ရွေစွာ စကားပြောသလို၊ "နော်" "လေး" သုံးပြီး ဖိတ်ခေါ်သော လေသံ' : TONE_LABELS[d.tone] === 'အလျင်လို' ? 'အလျင်လို — ဈေးကောင်းမြန်မြန်ရမည်၊ နောက်ကျရင် လက်လွတ်မည် ဆိုသော အရေးတကြီး လေသံ' : 'သာမန် — တည်ငြိမ် ရှင်းလင်းသော အသိပေးချက်'} (3) hashtags မြန်မာလို (4) ဂဏန်းများ 'သိန်း/ဧက/ပေ' ဖြင့် (5) script shots က ${d.script_duration || 30} စက္ကန့်နှင့် ကိုက်ညီအောင် (6) JSON သက်သက်သာ ပြန်`,
        { json: true, system: 'You write Myanmar real-estate social media content. Do not invent facts.' },
      );
      if (g) {
        try {
          const m = g.match(/\{[\s\S]*\}/);
          const j = JSON.parse(m ? m[0] : g);
          if (j && (j.facebook || j.tiktok || j.script)) {
            out = {
              facebook: j.facebook || templ.facebook,
              tiktok: j.tiktok || templ.tiktok,
              script: j.script || templ.script,
            };
            geminiNote = 'Gemini ဖြင့် ရေးသားထားသည်';
          }
        } catch { /* fallback — template အတိုင်း */ }
      }
    }
    res.json({ ...out, gemini: { enabled: await geminiEnabled(), note: geminiNote } });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

// ============================================================
//  4c) Script Studio — ယေဘုယျ ကြော်ငြာ/ဗီဒီယို Script ထုတ်လုပ်သူ
//      POST /api/ai/script-studio
//      { script_type, topic, duration, tone, language, brand, phone, details }
//      Facebook/TikTok/YouTube/Radio/Company Promotion/Real Estate — professional script
//      (template ဖြင့် အမြဲ အလုပ်လုပ် · Gemini ရှိလျှင် professional level ဖြင့် ပြန်ရေး)
// ============================================================
const SCRIPT_TYPES = ['facebook', 'tiktok', 'youtube', 'radio', 'company', 'realestate'];
const TYPE_META = {
  facebook: { label: 'Facebook Advertisement', lang: 'my' },
  tiktok: { label: 'TikTok / Reels', lang: 'my' },
  youtube: { label: 'YouTube Video', lang: 'my' },
  radio: { label: 'Radio / ကြော်ငြာ Voice-over', lang: 'my' },
  company: { label: 'Company Promotion', lang: 'my' },
  realestate: { label: 'Real Estate Advertisement', lang: 'my' },
};
const TONES_MM = ['professional', 'friendly', 'urgent', 'luxury', 'casual'];
const TONE_META = {
  professional: { icon: '👔', d: 'Professional — ယုံကြည်စိတ်ချရပြီး တည်ငြိမ် ကျွမ်းကျင်သော လေသံ' },
  friendly: { icon: '😊', d: 'Friendly — ဖော်ရွေပြီး နွေးထွေးသော စကားပြောလေသံ' },
  urgent: { icon: '🔥', d: 'Urgent — အရေးတကြီး ဖိတ်ခေါ်သော လေသံ' },
  luxury: { icon: '👑', d: 'Luxury — မြင့်မြတ် ဂုဏ်ယူဖွယ် စတိုင်' },
  casual: { icon: '🎉', d: 'Casual — ပေါ့ပါး ရယ်ရွှင်ဖွယ် လေသံ' },
};
// script_type အုပ်စု — output shape ကွဲသည်
const SOCIAL_TYPES = new Set(['facebook', 'tiktok']);
const STORY_TYPES = new Set(['youtube', 'radio', 'company', 'realestate']);
// tone နာမည် (မြန်မာ) — ကြော်ငြာ စာသားထဲ ထည့်ရန်
function toneName(t) { return (TONE_META[t] || TONE_META.professional).icon + ' ' + t; }  // topic → မြန်မာလို ကြော်ငြာခေါင်းစဉ် ဖော်မတ် (topic ထဲ purpose ပါနေလျှင် ထပ်မထည့်)
function topicTitle(topic, purpose) {
  const t = String(topic || '').trim();
  if (!t) return 'UMTK Real Estate — ယုံကြည်စိတ်ချရသော ဝန်ဆောင်မှု';
  // topic ထဲ purpose ပါခြင်း — နောက်ဆုံးစကားလုံး (သို့) "— နေရာ" ရှေ့မှာ ပါနေလျှင်
  const hasPurpose = /(?:ရောင်းရန်|ငှားရန်)\s*(?:$|[\s—])/.test(t) || /^[^—]*(?:ရောင်းရန်|ငှားရန်)[\s—]/.test(t);
  if (!hasPurpose && purpose === 'sale') return `🔥 ${t} ရောင်းရန် — အခုပဲ စုံစမ်းပါ`;
  if (!hasPurpose && purpose === 'rent') return `🏠 ${t} ငှားရန် — နေရာကောင်း ရှားပါးသည်`;
  return `✨ ${t}`;
}

// Hook လိုင်း — tone + topic ပေါ် မူတည် (topic ရှည်လွန်းလျှင် ကောင်းသော အပိုင်း ဖြတ်သည်)
function buildHook(topic, tone) {
  const t = String(topic || '').trim() || 'ဒီကမ်းလှမ်းချက်';
  // topic ထဲက "— နေရာ" အပိုင်း ဖယ် — hook မှာ နေရာကြောင်းကြောင်း ထပ်မနေရန်
  const short = t.split(/\s*—\s*/)[0].trim() || t;
  // ရှည်သော topic တွင် နောက်ဆုံး "…ရောင်းရန်/…ငှားရန်" ကို ဖြတ်ပြီး နာမ်ပိုင်းသာ ထား
  const nice = short.replace(/\s*(?:ရောင်းရန်|ငှားရန်)\s*$/, '').trim() || short;
  const subject = nice.length > 40 ? nice.slice(0, 40).trimEnd() + '…' : nice;
  const h = {
    professional: `ထိပ်တန်း အိမ်ခြံမြေ ဝန်ဆောင်မှုက ${subject} အတွက် အထူးအခွင့်အရေး တစ်ခုကို ယူဆောင်လာပါပြီ။`,
    friendly: `ဟယ်… ${subject} ရှာနေတာလား? ဒီဟာက ခင်ဗျားအတွက်ပဲနော်! 😍`,
    urgent: `⏳ ${subject} ရရှိနိုင်တဲ့ ဈေးနှုန်းက နောက်ဆုံး ရက်အနည်းငယ်ပဲ လိုပါတော့တယ်!`,
    luxury: `ဘဝရဲ့ နောက်တစ်ဆင့်ကို တက်လှမ်းဖို့ — ${subject} က သင့်ကို စောင့်ကြိုနေပါတယ်။`,
    casual: `ခင်ဗျားတို့ ${subject} ကြားဖူးကြလား? ကြားဖူးရင် ပြန်ပြောပြဖို့ လိုမယ်နော်!`,
  }[tone] || `ဒီ ${subject} လေးကို ကြည့်လိုက်ပါဦး —`;
  return h;
}

// CTA — tone + brand
function buildCta(tone, brand, phone) {
  const b = String(brand || '').trim() || 'UMTK Real Estate';
  const c = {
    professional: `အသေးစိတ် သိရှိလိုပါက ${b} သို့ ယနေ့ပဲ ဆက်သွယ်မေးမြန်းနိုင်ပါတယ်။${phone ? ` ဖုန်း: ${phone}` : ''}`,
    friendly: `စိတ်ဝင်စားရင် ${b} ကို DM / ဖုန်းဆက်ပြီး မေးကြည့်လိုက်ပါနော်!${phone ? ` 📞 ${phone}` : ''}`,
    urgent: `📞 အခုပဲ ${b} ကို ဆက်သွယ်လိုက်ပါ — နောက်ကျရင် လက်လွတ်နိုင်ပါတယ်!${phone ? ` (${phone})` : ''}`,
    luxury: `${b} မှ သင့်အတွက် သီးသန့် ကမ်းလှမ်းချက် — ဆက်သွယ်စုံစမ်းရန် ကြိုဆိုပါတယ်။${phone ? ` ${phone}` : ''}`,
    casual: `ကြိုက်ရင် ${b} ကို ပြောလိုက်ရုံပါပဲ — ကျွန်တော်တို့ ကူညီဖို့ အသင့်ပါ!`,
  }[tone] || `${b} သို့ ဆက်သွယ်ပါ။`;
  return c;
}

// ကြာချိန် → (အစပိုင်း ကဏ္ဍအရေအတွက် · အဆုံးသတ်) — script beat များ ဖြန့်ရန်
function buildBeats(d) {
  const dur = Number(d.duration) || 30;
  const topic = String(d.topic || '').trim() || 'ဒီအခွင့်အရေး';
  const tone = TONE_META[d.tone] ? d.tone : 'professional';
  const brand = String(d.brand || '').trim() || 'UMTK Real Estate';
  const hook = buildHook(topic, tone);
  // beat တစ်ခုစီ၏ အချိန်အပိုင်းအခြား (s)
  const mk = (a, b) => ({
    t: `${a}-${b}s`,
    visual: '', audio: '', // အောက်တွင် ဖြည့်မည်
  });
  const n = 5; // beat ၅ ပိုင်း: hook → ပြသ → အကျိုးကျေးဇူး → ယုံကြည်မှု → CTA
  const seg = Math.round(dur / n);
  const shots = [];
  for (let i = 0; i < n; i++) shots.push(mk(i * seg, Math.min((i + 1) * seg, dur)));
  const parts = [
    { v: 'အနီးကပ် — စိတ်ဝင်စားဖွယ် အခိုက်အတန့် / ထုတ်ကုန်ကို ပထမဆုံး မြင်ကွင်း', a: hook },
    { v: 'ကျယ်ပြန့်သော ရိုက်ချက် — နေရာ/အသေးစိတ် ပတ်ဝန်းကျင်ကို ပြ', a: `${topic} ရဲ့ ထူးခြားချက်တွေကို အနီးကပ် ကြည့်လိုက်ပါ — အခုမှ ဒီလို အခွင့်အရေးမျိုး ရှားပါတယ်။` },
    { v: 'သုံးစွဲသူ မြင်ကွင်း / အားသာချက် ဖော်ပြ', a: 'အကျိုးအမြတ် တစ်ခုချင်းစီက ခင်ဗျားရဲ့ ဘဝကို ပိုကောင်းအောင် ပြောင်းလဲပေးနိုင်ပါတယ် — ဒါက ရင်းနှီးမြှုပ်နှံမှု အကောင်းဆုံး နေရာပါ။' },
    { v: 'ယုံကြည်မှု — ဖောက်သည် ထောက်ခံချက် / နာမည် ပြသချက်', a: `${brand} ရဲ့ အတွေ့အကြုံရင့် အဖွဲ့သားတွေက ခြေလှမ်းတိုင်းမှာ အတူ ရှိပါတယ် — စိတ်ချယုံကြည်စွာ ဆက်သွယ်လို့ရပါတယ်။` },
    { v: 'CTA — ဖုန်း/အမှတ်တံဆိပ် ပြသချက်', a: buildCta(tone, brand, d.phone) },
  ];
  return shots.map((s, i) => ({ ...s, visual: parts[i].v, audio: parts[i].a }));
}

function buildStudioTemplates(d) {
  const type = String(d.script_type || 'facebook');
  const t = String(d.topic || '').trim() || 'အိမ်ခြံမြေ ရင်းနှီးမြှုပ်နှံမှု';
  const tone = TONE_META[d.tone] ? d.tone : 'professional';
  const brand = String(d.brand || '').trim() || 'UMTK Real Estate';
  const purpose = d.purpose === 'rent' ? 'rent' : d.purpose === 'sale' ? 'sale' : '';
  // topic ထဲ purpose (ရောင်းရန်/ငှားရန်) ပါနေလျှင် ခေါင်းစဉ် နှစ်ခါမထပ်စေရန် ဖယ်သည်
  const bare = t.replace(/\s*(ရောင်းရန်|ငှားရန်)\s*$/g, '').trim();
  const title = topicTitle(bare || t, purpose);
  const hook = buildHook(t, tone);
  const cta = buildCta(tone, brand, d.phone);
  // Myanmar စာလုံး (ဗျည်း/သရ/သင်္ကေတ) — 1040-1049 မှာ ဂဏန်းများသာ ဖြစ်၍ ဖယ်သည်
  const hasLetter = (w) => /[\u1000-\u103F\u1050-\u109Fa-zA-Z]/.test(w);
  const cleanTag = (w) => '#' + w.replace(/[^\u1000-\u109F0-9a-zA-Z]/g, '');
  const topicTags = String(t).split(/[\s၊။,]+/).slice(0, 3).map((w) => w.trim())
    .filter((w) => hasLetter(w)) // ဂဏန်းသက်သက် (ဥပမာ ၂၄၆၀) မပါ — စာလုံးပါမှသာ tag
    .map(cleanTag);
  const hashes = ['#အိမ်ခြံမြေ', '#ရင်းနှီးမြှုပ်နှံမှု', purpose === 'rent' ? '#ငှားရန်' : purpose === 'sale' ? '#ရောင်းရန်' : '#အခွင့်အရေး', ...topicTags].filter(Boolean);
  const hashtags = [...new Set(hashes)].join(' ');
  const contact = d.phone ? `\n📞 ${d.phone}` : '';

  // --- ပုံစံ ၁: Social (Facebook / TikTok) ---
  if (SOCIAL_TYPES.has(type)) {
    // hook က သီးခြားလိုင်း — narration ထဲ မထည့် (UI က hook ကို ခေါင်းစီးအနေဖြင့် ပြသည်)
    const why = '✅ ပွင့်လင်းမြင်သာသော ဈေးနှုန်း · ယုံကြည်စိတ်ချရသော ဝန်ဆောင်မှု · နေရာကောင်းများကို ဦးစားပေး ရွေးချယ်ပေးပါသည်။';
    const intro = `✨ ${t} — အခုပဲ ဒီအခွင့်အရေးကို လက်လွတ်မခံပါနဲ့။`;
    if (type === 'tiktok') {
      // TikTok caption — အတိုချုံး (hook ကို UI က သီးခြားပြ၍ ထပ်မထည့်) · CTA (DM/comment)
      const caption = `${intro}\n\n${why}\n\n📩 အသေးစိတ်သိချင်ရင် DM / Comment ထားခဲ့ပါ — ${brand}${contact}`;
      return { title, hook, narration: caption, hashtags, shots: [], cta: caption.slice(caption.lastIndexOf('📩')) };
    }
    const narration = `${intro}\n${why}\n\n${cta + contact}`;
    return { title, hook, narration, hashtags, shots: [], cta: cta + contact };
  }

  // --- ပုံစံ ၂: Storyboard (YouTube / Radio / Company / Real Estate) ---
  const shots = buildBeats({ ...d, tone });
  // narration — ပုံပြင်ပုံစံ (hook + beats + cta)
  const narration = shots.map((s) => `🎬 [${s.t}] ${s.audio}`).join('\n');
  return { title, hook, narration, hashtags, shots, cta };
}

router.post('/script-studio', requirePerm('properties.view'), rateLimit({ windowMs: 60 * 1000, max: 10 }), async (req, res) => {
  try {
    const d = { ...req.body };
    // validation — မသိသော တန်ဖိုးများကို default ပြန်
    if (!SCRIPT_TYPES.includes(d.script_type)) d.script_type = 'facebook';
    if (!TONES_MM.includes(d.tone)) d.tone = 'professional';
    const lang = d.language === 'en' ? 'en' : 'my';
    const dur = Math.max(5, Math.min(600, Number(d.duration) || 30));
    d.duration = dur;

    const templ = buildStudioTemplates(d);
    let out = templ;
    let geminiNote = null;
    if (await geminiEnabled()) {
      const meta = TYPE_META[d.script_type] || TYPE_META.facebook;
      const toneDesc = (TONE_META[d.tone] || TONE_META.professional).d;
      const purposeHint = d.purpose === 'rent' ? 'ငှားရန်' : d.purpose === 'sale' ? 'ရောင်းရန်' : '';
      const g = await geminiText(
        `Professional ${meta.label} script တစ်ခုကို ${lang === 'en' ? 'English' : 'မြန်မာလို'} ရေးပေးပါ။\n` +
        `အကြောင်းအရာ (topic): "${d.topic || ''}"\n` +
        `လိုအပ်ချက်များ: ${purposeHint || 'အထွေထွေ'} · ${toneDesc} · ကြာချိန် ${dur} စက္ကန့်\n` +
        `အမှတ်တံဆိပ်: ${d.brand || 'UMTK Real Estate'}${d.phone ? ` · ဖုန်း: ${d.phone}` : ''}\n` +
        (d.details ? `အသေးစိတ်: ${d.details}\n` : '') +
        `\nပြန်ပေးရမည့် JSON ပုံစံ (ဤ keys များသာ):\n` +
        `{"title":"...","hook":"...","narration":"...","shots":[{"t":"0-3s","visual":"...","audio":"..."}],"hashtags":"#...","cta":"..."}\n` +
        `စည်းမျဉ်းများ: (1) ${lang === 'en' ? 'Write in fluent English' : 'သဘာဝကျသော မြန်မာလို ရေးပါ'} (2) Hook က ပထမ ၃ စက္ကန့်အတွင်း စိတ်ဝင်စားမှု ဖမ်းစားရမည် (3) ${dur} စက္ကန့် စကားပြောနှုန်းနှင့် ကိုက်ညီသော အလျား (4) ဂဏန်း/ဈေးများ မဖန်တီးပါနှင့် (5) script_type=${meta.label} နှင့် ကိုက်ညီသော ဖွဲ့စည်းပုံ (6) shots က ${dur} စက္ကန့်ကို ပိုင်းဖြတ်ပြီး visual+audio တွဲပေးပါ (7) JSON သက်သက်သာ ပြန်`,
        { json: true, system: `You are a professional advertising copywriter for ${meta.label} in Myanmar. Do not invent prices or false facts.` },
      );
      if (g) {
        try {
          const m = g.match(/\{[\s\S]*\}/);
          const j = JSON.parse(m ? m[0] : g);
          if (j && (j.narration || j.shots || j.title)) {
            out = {
              title: j.title || templ.title,
              hook: j.hook || templ.hook,
              narration: j.narration || templ.narration,
              shots: Array.isArray(j.shots) && j.shots.length ? j.shots : templ.shots,
              hashtags: j.hashtags || templ.hashtags,
              cta: j.cta || templ.cta,
            };
            geminiNote = 'Gemini ဖြင့် ရေးသားထားသည်';
          }
        } catch { /* fallback — template အတိုင်း */ }
      }
    }
    res.json({ ...out, gemini: { enabled: await geminiEnabled(), note: geminiNote } });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

// ============================================================
//  5) စနစ်ကျန်းမာရေး — GET /api/ai/health
//     DB / uploads / backup / disk / memory — 0-100 ရမှတ်
// ============================================================
router.get('/health', requirePerm('dashboard'), async (req, res) => {
  try {
    const checks = [];
    // DB
    try {
      const t0 = Date.now();
      const { rows } = await query(`SELECT 1 AS ok LIMIT 1`);
      const ms = Date.now() - t0;
      const ok = rows.length === 1;
      checks.push({ key: 'db', label: 'ဒေတာဘေ့စ် (PostgreSQL)', ok, detail: ok ? `${ms}ms` : 'connection failed', score: ok ? 25 : 0 });
    } catch (e) { checks.push({ key: 'db', label: 'ဒေတာဘေ့စ် (PostgreSQL)', ok: false, detail: e.message, score: 0 }); }
    // Uploads
    try {
      const up = UPLOAD_DIR;
      const exists = fs.existsSync(up);
      let files = 0, size = 0;
      if (exists) {
        const walk = (d) => {
          for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) walk(p);
            else { const s = fs.statSync(p); files++; size += s.size; }
          }
        };
        walk(up);
      }
      const ok = exists;
      checks.push({
        key: 'uploads', label: 'ဖိုင်များ (uploads)', ok,
        detail: ok ? `${files} ဖိုင် · ${(size / 1048576).toFixed(1)} MB` : 'uploads folder မရှိ',
        score: ok ? (files > 0 ? 20 : 15) : 0,
      });
    } catch (e) { checks.push({ key: 'uploads', label: 'ဖိုင်များ (uploads)', ok: false, detail: e.message, score: 0 }); }
    // Backup — server-stored backups မဟောင်းတော့ပါ (cloud-first ဒီဇိုင်း — server မှာ မသိမ်း)။
    // ☁️ cloud (Telegram/MEGA) သို့ ပို့မှု အခြေအနေကို အဓိက စစ်သည် · server-stored (အဟောင်း) ကို fallback သာ
    try {
      const [cfg, st] = await Promise.all([cloudConfig(), getSetting('cloud_status')]);
      let lastOk = false, lastFail = '', lastAt = null;
      try {
        const j = JSON.parse(st || '{}');
        if (j.telegram?.ok) { lastOk = true; lastAt = j.telegram.at; }
        else if (j.mega?.ok) { lastOk = true; lastAt = j.mega.at; }
        else if (j.telegram?.ok === false) lastFail = String(j.telegram.error || '');
        else if (j.mega?.ok === false) lastFail = String(j.mega.error || '');
      } catch {}
      const ageDays = lastAt ? (Date.now() - new Date(lastAt).getTime()) / 86400000 : null;
      let ok, detail, score;
      if (hasCloudDestination(cfg)) {
        if (lastOk) {
          ok = true;
          detail = `☁️ cloud သို့ ${Math.round(ageDays * 10) / 10} ရက်က ပို့ပြီး (${new Date(lastAt).toISOString().slice(0, 10)})`;
          score = ageDays !== null && ageDays <= 7 ? 15 : 8;
        } else if (lastFail) {
          ok = false;
          detail = `☁️ cloud ပို့မှု မအောင်ပါ — ${lastFail.slice(0, 60)}`;
          score = 0;
        } else {
          ok = true; // ဖွင့်ထားပြီး ပထမဆုံး backup စောင့်ဆိုင်း — နီ/နီ မဟုတ်
          detail = '☁️ cloud backup ဖွင့်ထားသည် — ပထမဆုံး backup စောင့်ဆိုင်း';
          score = 8;
        }
      } else {
        // cloud မဖွင့်ထား — အဟောင်း server-stored backups ရှိလျှင် အဲဒါကို စစ်
        const { rows } = await query(`SELECT created_at FROM backups ORDER BY created_at DESC LIMIT 1`);
        if (rows.length) {
          const d = (Date.now() - new Date(rows[0].created_at).getTime()) / 86400000;
          ok = d <= 7;
          detail = `${Math.round(d * 10) / 10} ရက်က (${rows[0].created_at.toISOString().slice(0, 10)})`;
          score = d <= 7 ? 15 : 8;
        } else {
          ok = false;
          detail = 'backup မသတ်မှတ်ရသေး — ☁️ Cloud Backup ဖွင့်ပါ (Telegram/MEGA)';
          score = 0;
        }
      }
      checks.push({ key: 'backup', label: 'Backup', ok, detail, score });
    } catch (e) { checks.push({ key: 'backup', label: 'Backup', ok: false, detail: e.message, score: 0 }); }
    // Disk
    try {
      const free = os.freemem(), total = os.totalmem();
      const memPct = ((total - free) / total) * 100;
      const ok = memPct < 90;
      checks.push({
        key: 'memory', label: 'မှတ်ဉာဏ် (RAM)', ok,
        detail: `${Math.round(memPct)}% သုံးနေ`,
        score: memPct < 80 ? 15 : memPct < 90 ? 8 : 0,
      });
    } catch (e) { checks.push({ key: 'memory', label: 'မှတ်ဉာဏ် (RAM)', ok: false, detail: e.message, score: 0 }); }
    // Data sanity
    try {
      const { rows } = await query(`SELECT COUNT(*)::int AS c FROM properties WHERE is_active = true`);
      const { rows: med } = await query(`SELECT COUNT(*)::int AS c FROM property_media LIMIT 1`);
      checks.push({
        key: 'data', label: 'ဒေတာ အခြေအနေ', ok: true,
        detail: `${rows[0].c} အိမ်ခြံမြေ · ${med[0].c} ဓာတ်ပုံ/ဖိုင်`,
        score: 25,
      });
    } catch (e) { checks.push({ key: 'data', label: 'ဒေတာ အခြေအနေ', ok: false, detail: e.message, score: 0 }); }

    const score = Math.round(checks.reduce((s, c) => s + c.score, 0));
    const status = score >= 80 ? 'good' : score >= 50 ? 'warn' : 'bad';
    res.json({ score, status, uptime_s: Math.round(process.uptime()), checks });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

// ============================================================
//  5b) ဒေတာ ခိုင်မာမှု စစ်ဆေးချက် (Data Integrity Audit) — GET /api/ai/integrity
//      Video ထဲက "Database integrity audit + self-healing" ပုံစံ — ဒေတာ အရည်အသွေး ချွတ်ယွင်းချက်များ ရှာပြသည်
//      (FK cascade ကြောင့် orphan ကိုးကားချက် မရှိ — ဒါကြောင့် cover မရှိ/နှစ်ထပ်၊ ဖိုင်ပျောက်၊ ဈေးမမှန် စသည် စစ်သည်)
// ============================================================
router.get('/integrity', requirePerm('reports.view'), async (req, res) => {
  try {
    const UPLOADS = UPLOAD_DIR;
    const issues = [];

    // 1) ဓာတ်ပုံရှိသော်လည်း မူလပုံ (cover) မသတ်မှတ်ထားသော စာရင်း
    const noCover = await q1(
      `SELECT COUNT(DISTINCT p.id)::int AS n FROM properties p
       WHERE EXISTS (SELECT 1 FROM property_media m WHERE m.property_id = p.id AND m.kind = 'photo')
         AND NOT EXISTS (SELECT 1 FROM property_media m2 WHERE m2.property_id = p.id AND m2.is_cover)`);
    issues.push({ key: 'no_cover', label: 'မူလပုံ (cover) မသတ်မှတ်ရသေးသော စာရင်း', count: noCover.n, fixable: true, sev: noCover.n ? 'warn' : 'ok' });

    // 2) မူလပုံ နှစ်ခုထက် ပိုသတ်မှတ်ထားသော စာရင်း
    const multiCover = await q1(
      `SELECT COUNT(*)::int AS n FROM (
         SELECT property_id FROM property_media WHERE is_cover GROUP BY property_id HAVING COUNT(*) > 1
       ) x`);
    issues.push({ key: 'multi_cover', label: 'မူလပုံ နှစ်ခုထက် ပိုသတ်မှတ်ထားသော စာရင်း', count: multiCover.n, fixable: true, sev: multiCover.n ? 'warn' : 'ok' });

    // 3) ဖိုင်အမည် ရှိသော်လည်း disk ပေါ်မှာ ဖိုင်မရှိ (ပျက်နေ) — ပုံပျက်နေမည်
    const mediaRows = await query(`SELECT id, kind, filename FROM property_media WHERE filename <> ''`);
    let brokenFiles = 0;
    for (const m of mediaRows.rows) {
      const fp = path.join(UPLOADS, String(m.kind || 'photo'), m.filename);
      if (!fs.existsSync(fp)) brokenFiles++;
    }
    issues.push({ key: 'broken_file', label: 'ဖိုင်ပျောက်ဆုံးနေသော မီဒီယာ (ပုံမပြနိုင်)', count: brokenFiles, fixable: true, sev: brokenFiles ? 'warn' : 'ok' });

    // 4) ဈေးနှုန်း မမှန်သော စာရင်း (အနုတ် သို့မဟုတ် ဧရိယာမရှိဘဲ ဈေးရှိ)
    const badPrice = await q1(
      `SELECT COUNT(*)::int AS n FROM properties
       WHERE price < 0 OR rent_price < 0 OR area_value < 0
          OR (price IS NOT NULL AND price > 0 AND (area_value IS NULL OR area_value <= 0))`);
    issues.push({ key: 'bad_price', label: 'ဈေး/ဧရိယာ မမှန်သော စာရင်း', count: badPrice.n, fixable: false, sev: badPrice.n ? 'warn' : 'ok' });

    // 5) ကုဒ်နံပါတ် ထပ်နေသော စာရင်း
    const dupCode = await q1(
      `SELECT COUNT(*)::int AS n FROM (SELECT code FROM properties WHERE code <> '' GROUP BY code HAVING COUNT(*) > 1) x`);
    issues.push({ key: 'dup_code', label: 'ကုဒ်နံပါတ် ထပ်နေသော အုပ်စု', count: dupCode.n, fixable: false, sev: dupCode.n ? 'warn' : 'ok' });

    // 6) ခေါင်းစဉ် ဗလာဖြစ်နေသော စာရင်း
    const emptyTitle = await q1(`SELECT COUNT(*)::int AS n FROM properties WHERE title IS NULL OR trim(title) = ''`);
    issues.push({ key: 'empty_title', label: 'ခေါင်းစဉ် မရှိသော စာရင်း', count: emptyTitle.n, fixable: false, sev: emptyTitle.n ? 'warn' : 'ok' });

    // 7) active စာရင်းဖြစ်သော်လည်း ပုံလုံးဝမရှိ
    const noMedia = await q1(
      `SELECT COUNT(*)::int AS n FROM properties p
       WHERE p.is_active = true AND NOT EXISTS (SELECT 1 FROM property_media m WHERE m.property_id = p.id)`);
    issues.push({ key: 'no_media', label: 'ပုံလုံးဝမရှိသော active စာရင်း', count: noMedia.n, fixable: false, sev: noMedia.n ? 'info' : 'ok' });

    // 8) ဒေတာသွင်းသည့်နေ့ (entry_date) မရှိ
    const noEntry = await q1(`SELECT COUNT(*)::int AS n FROM properties WHERE entry_date IS NULL`);
    issues.push({ key: 'no_entry_date', label: 'Data သွင်းသည့်နေ့ မရှိသော စာရင်း', count: noEntry.n, fixable: false, sev: noEntry.n ? 'info' : 'ok' });

    // 9) မေးမြန်းချက် — Client နှင့် မချိတ်ရသေးသော စာရင်း (CRM)
    const unlinkedInq = await q1(`SELECT COUNT(*)::int AS n FROM inquiries WHERE client_id IS NULL`);
    issues.push({ key: 'unlinked_inquiry', label: 'Client မချိတ်ရသေးသော မေးမြန်းချက်', count: unlinkedInq.n, fixable: false, sev: unlinkedInq.n ? 'info' : 'ok' });

    // 10) orphan မီဒီယာ (FK cascade ရှိသော်လည်း နှစ်ခါ စစ် — import များတွင် ဖြစ်နိုင်)
    const orphan = await q1(
      `SELECT COUNT(*)::int AS n FROM property_media m
       WHERE NOT EXISTS (SELECT 1 FROM properties p WHERE p.id = m.property_id)`);
    issues.push({ key: 'orphan_media', label: 'ပိုင်ရှင်မရှိသော (orphan) မီဒီယာ', count: orphan.n, fixable: true, sev: orphan.n ? 'warn' : 'ok' });

    const bad = issues.filter((i) => i.sev === 'warn').reduce((s, i) => s + i.count, 0);
    const score = Math.max(0, 100 - bad * 4);
    res.json({ score, total_issues: bad, issues });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

//  ဒေတာ Self-Healing — POST /api/ai/integrity/repair
//  ဘေးကင်းသော အလိုအလျောက် ပြုပြင်ချက်များသာ (ဒေတာ ဖျက်မှု မပြုလုပ်ပါ —
//  orphan မီဒီယာ (ပိုင်ရှင်မရှိ) နှင့် ဖိုင်ပျောက်နေသော စာရင်းကလွဲ၍)
//
// 🔐 H-5 — **ဆူပါ အက်ဒမင် သီးသန့်** (ယခင် `reports.view` = ဖတ်ခွင့် ဖြင့်သာ ကာထားခဲ့သည် —
//    ဤ endpoint က UPDATE + DELETE (write op) လုပ်သဖြင့် ဖတ်ခွင့်ထက် ပိုလွတ်ဟု
//    ခွင့်ပြုချက် မမျှခဲ့ပါ: `properties.edit` ဖြင့် ပုံမှန် media delete လုပ်နိုင်သော်လည်း
//    ဤ endpoint က DB-wide (property အားလုံး) ဖျက်/ပြင်နိုင်သည်။ superadmin သီးသန့် +
//    audit log ထည့်သည် — ဘယ်သူ ပြင်ခဲ့သည်ကို ခြေရာခံနိုင်ရန်)။
router.post('/integrity/repair', requireSuperAdmin, async (req, res) => {
  try {
    const fixed = {};
    // 1) မူလပုံ မရှိသော စာရင်း — ပထမဆုံး ဓာတ်ပုံကို မူလပုံ သတ်မှတ်ပေး
    const noCover = await q1(
      `SELECT p.id FROM properties p
       WHERE EXISTS (SELECT 1 FROM property_media m WHERE m.property_id = p.id AND m.kind = 'photo')
         AND NOT EXISTS (SELECT 1 FROM property_media m2 WHERE m2.property_id = p.id AND m2.is_cover)`);
    const { rows: noCoverRows } = await query(
      `SELECT DISTINCT p.id FROM properties p
       WHERE EXISTS (SELECT 1 FROM property_media m WHERE m.property_id = p.id AND m.kind = 'photo')
         AND NOT EXISTS (SELECT 1 FROM property_media m2 WHERE m2.property_id = p.id AND m2.is_cover)`);
    let noCoverFixed = 0;
    for (const r of noCoverRows) {
      const first = await q1(`SELECT id FROM property_media WHERE property_id = $1 AND kind = 'photo' ORDER BY is_cover DESC, id ASC LIMIT 1`, [r.id]);
      if (first) {
        await query(`UPDATE property_media SET is_cover = true WHERE id = $1`, [first.id]);
        noCoverFixed++;
      }
    }
    fixed.no_cover = noCoverFixed;

    // 2) မူလပုံ နှစ်ထပ် — ပထမဆုံးတစ်ခုသာ ထား၊ ကျန်တာ ဖြုတ်
    const { rows: multiRows } = await query(
      `SELECT property_id FROM property_media WHERE is_cover GROUP BY property_id HAVING COUNT(*) > 1`);
    let multiFixed = 0;
    for (const r of multiRows) {
      const { rows: covers } = await query(
        `SELECT id FROM property_media WHERE property_id = $1 AND is_cover ORDER BY id ASC`, [r.property_id]);
      const keep = covers.shift();
      if (keep && covers.length) {
        await query(`UPDATE property_media SET is_cover = false WHERE id = ANY($1)`, [covers.map((c) => c.id)]);
        multiFixed++;
      }
    }
    fixed.multi_cover = multiFixed;

    // 3) ဖိုင်ပျောက်နေသော မီဒီယာ — စာရင်းထဲမှ ဖယ်ရှား (ပုံပျက် မကျန်စေရန်)
    const UPLOADS = UPLOAD_DIR;
    const mediaRows = await query(`SELECT id, kind, filename FROM property_media WHERE filename <> ''`);
    const brokenIds = [];
    for (const m of mediaRows.rows) {
      const fp = path.join(UPLOADS, String(m.kind || 'photo'), m.filename);
      if (!fs.existsSync(fp)) brokenIds.push(m.id);
    }
    if (brokenIds.length) {
      await query(`DELETE FROM property_media WHERE id = ANY($1)`, [brokenIds]);
    }
    fixed.broken_file = brokenIds.length;

    // 4) orphan မီဒီယာ — ပိုင်ရှင်မရှိသော စာရင်း ဖျက်
    const { rows: orphRows } = await query(
      `SELECT m.id FROM property_media m
       WHERE NOT EXISTS (SELECT 1 FROM properties p WHERE p.id = m.property_id)`);
    if (orphRows.length) {
      await query(`DELETE FROM property_media WHERE id = ANY($1)`, [orphRows.map((r) => r.id)]);
    }
    fixed.orphan_media = orphRows.length;

    // 🔐 ပြင်ဆင်မှု အကုန်ကို audit log တွင် မှတ် (ဘယ်သူ · ဘာပြင်ခဲ့သည်)
    await logActivity(req.user, 'ai.integrity.repair', 'system', null, { fixed });

    res.json({ ok: true, fixed });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

// စစ်ဆေးချက် တစ်ခုချင်းစီ၏ ပြဿနာရှိသော စာရင်းအသေးစိတ် — GET /api/ai/integrity/:key
// (Panel ထဲက item ကို နှိပ်လျှင် — နာမည်/ကုဒ်/ဈေး စာရင်း + အသေးစိတ်စာမျက်နှာ သွားရန် id)
router.get('/integrity/:key', requirePerm('reports.view'), async (req, res) => {
  try {
    const UPLOADS = UPLOAD_DIR;
    const { key } = req.params;
    // property စာရင်းများ — panel အတွက် လိုအပ်သော ကော်လံများသာ (အားလုံး တစ်ပုံစံတည်း)
    const propRows = (sql, params = []) => query(sql, params).then((r) => r.rows.map((p) => ({
      id: p.id, title: p.title, code: p.code, price: p.price, rent_price: p.rent_price,
      area_value: p.area_value, area_unit: p.area_unit, township: p.township, is_active: p.is_active,
    })));
    const P = 'p.id, p.title, p.code, p.price, p.rent_price, p.area_value, p.area_unit, p.township, p.is_active';
    let label = '';
    let rows = [];
    switch (key) {
      case 'no_cover':
        label = 'မူလပုံ (cover) မသတ်မှတ်ရသေးသော စာရင်း';
        rows = await propRows(
          `SELECT DISTINCT ${P} FROM properties p
           WHERE EXISTS (SELECT 1 FROM property_media m WHERE m.property_id = p.id AND m.kind = 'photo')
             AND NOT EXISTS (SELECT 1 FROM property_media m2 WHERE m2.property_id = p.id AND m2.is_cover)`);
        break;
      case 'multi_cover':
        label = 'မူလပုံ နှစ်ခုထက် ပိုသတ်မှတ်ထားသော စာရင်း';
        rows = await propRows(
          `SELECT ${P} FROM properties p
           WHERE p.id IN (SELECT property_id FROM property_media WHERE is_cover GROUP BY property_id HAVING COUNT(*) > 1)`);
        break;
      case 'broken_file': {
        label = 'ဖိုင်ပျောက်ဆုံးနေသော မီဒီယာ (ပုံမပြနိုင်)';
        const media = await query(
          `SELECT m.property_id, m.kind, m.filename FROM property_media m JOIN properties p ON p.id = m.property_id WHERE m.filename <> ''`);
        const brokenProps = new Set();
        for (const m of media.rows) {
          const fp = path.join(UPLOADS, String(m.kind || 'photo'), m.filename);
          if (!fs.existsSync(fp)) brokenProps.add(m.property_id);
        }
        if (brokenProps.size) {
          rows = await propRows(`SELECT ${P} FROM properties p WHERE p.id = ANY($1)`, [[...brokenProps]]);
        }
        break;
      }
      case 'bad_price':
        label = 'ဈေး/ဧရိယာ မမှန်သော စာရင်း';
        rows = await propRows(
          `SELECT ${P} FROM properties p
           WHERE price < 0 OR rent_price < 0 OR area_value < 0
              OR (price IS NOT NULL AND price > 0 AND (area_value IS NULL OR area_value <= 0))`);
        break;
      case 'dup_code':
        label = 'ကုဒ်နံပါတ် ထပ်နေသော အုပ်စု';
        rows = await propRows(
          `SELECT ${P} FROM properties p
           WHERE p.code IN (SELECT code FROM properties WHERE code <> '' GROUP BY code HAVING COUNT(*) > 1)
           ORDER BY p.code`);
        break;
      case 'empty_title':
        label = 'ခေါင်းစဉ် မရှိသော စာရင်း';
        rows = await propRows(
          `SELECT ${P} FROM properties p WHERE title IS NULL OR trim(title) = ''`);
        break;
      case 'no_media':
        label = 'ပုံလုံးဝမရှိသော active စာရင်း';
        rows = await propRows(
          `SELECT ${P} FROM properties p
           WHERE p.is_active = true AND NOT EXISTS (SELECT 1 FROM property_media m WHERE m.property_id = p.id)`);
        break;
      case 'no_entry_date':
        label = 'Data သွင်းသည့်နေ့ မရှိသော စာရင်း';
        rows = await propRows(`SELECT ${P} FROM properties p WHERE entry_date IS NULL`);
        break;
      case 'unlinked_inquiry':
        label = 'Client မချိတ်ရသေးသော မေးမြန်းချက်';
        rows = (await query(
          `SELECT id, name, phone, message, created_at FROM inquiries WHERE client_id IS NULL ORDER BY created_at DESC`
        )).rows.map((r) => ({ type: 'inquiry', ...r }));
        break;
      case 'orphan_media':
        label = 'ပိုင်ရှင်မရှိသော (orphan) မီဒီယာ';
        rows = (await query(
          `SELECT id, kind, filename, property_id FROM property_media m
           WHERE NOT EXISTS (SELECT 1 FROM properties p WHERE p.id = m.property_id) ORDER BY id`
        )).rows.map((r) => ({ type: 'media', ...r }));
        break;
      default:
        return res.status(400).json({ error: 'မသိသော စစ်ဆေးချက်' });
    }
    res.json({ key, label, count: rows.length, rows });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

// ============================================================
//  6) ဈေးကွက် ခွဲခြမ်းစိတ်ဖြာ — GET /api/ai/market?region=
//     မြို့နယ်အလိုက် supply / demand / median ဈေး
// ============================================================
router.get('/market', requirePerm('reports.view'), async (req, res) => {
  try {
    const { region = '' } = req.query;
    const where = ['is_active = true'];
    const params = [];
    if (region) { where.push(`region = $1`); params.push(region); }
    const { rows } = await query(
      `SELECT p.township,
              COUNT(*)::int AS supply,
              ROUND(AVG(p.views)::numeric, 1) AS avg_views,
              ROUND(percentile_cont(0.5) WITHIN GROUP (ORDER BY p.price)::numeric) AS median_price,
              ROUND(percentile_cont(0.5) WITHIN GROUP (ORDER BY p.rent_price)::numeric) AS median_rent,
              COUNT(DISTINCT t.id) FILTER (WHERE t.status = 'completed' AND t.deal_date > now() - interval '90 days')::int AS demand_90d,
              COUNT(*) FILTER (WHERE p.status <> 'available')::int AS closed
         FROM properties p
         LEFT JOIN transactions t ON t.property_id = p.id
         WHERE ${where.join(' AND ')}
         GROUP BY p.township ORDER BY supply DESC`, params);
    // demand proxy = 90 ရက် အတွင်း အရောင်း/အငှား ပြီးစီးမှု + ကြည့်ရှုမှု ပျမ်းမျှ
    const items = rows.map((r) => {
      const demand = Number(r.demand_90d || 0) + (Number(r.avg_views || 0) / 50);
      const ratio = r.supply > 0 ? demand / r.supply : 0;
      let level = 'မျှတ';
      let color = '#64748b';
      if (ratio >= 0.8) { level = 'ဝယ်လိုအား မြင့်'; color = '#16a34a'; }
      else if (ratio <= 0.2) { level = 'ရောင်းလိုအား များ'; color = '#dc2626'; }
      return {
        township: r.township, supply: Number(r.supply), avg_views: Number(r.avg_views || 0),
        median_price: r.median_price ? Number(r.median_price) : null,
        median_rent: r.median_rent ? Number(r.median_rent) : null,
        demand_90d: Number(r.demand_90d || 0), closed: Number(r.closed || 0),
        demand_score: Math.round(ratio * 100) / 100, level, color,
      };
    });
    res.json({ region, items });
  } catch (e) {
    return sendServerError(res, e, 'ai');
  }
});

export default router;
