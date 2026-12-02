// 🧩 public — AI — search · township-stats · price-compare
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1, readQuery } from '../../db.js';
import { PHOTOS_COL, COVER_POS_COL, COVER_ZOOM_COL } from '../../lib/media.js';
import { parseAiQuery, bestNameMatch } from '../../lib/aiParse.js';
import { shortCache } from '../../lib/publicCache.js';
import { sendServerError } from '../../lib/httpError.js';
import { langOf, localizeRows } from '../../lib/i18n.js';
import { aiSearchLimit, median, searchSiteContent, toSqft } from './shared.js';
const router = Router();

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


// ---------------- PUBLIC TOWNSHIP STATS (price-comparison badge) ----------------
// မြို့နယ်တစ်ခု၏ ပျမ်းမျှ ဈေးနှုန်း/ငှားဈေး — Website detail မှာ "ဒီမြို့နယ် ပျမ်းမျှ…" badge ပြရန်
router.get('/ai/township-stats', shortCache(60 * 1000, 'ai-township-stats'), async (req, res) => {
  try {
    const { township = '' } = req.query;
    const params = [];
    let where = `is_active = true AND price IS NOT NULL AND price > 0`;
    if (township) { where += ` AND township = $${params.length + 1}`; params.push(township); }
    const { rows } = await readQuery(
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

export default router;
