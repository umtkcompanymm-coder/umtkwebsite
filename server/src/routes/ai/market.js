// ⚙️ routes/ai/market.js — ai.js မှ ခွဲထုတ် (2026-12-02)
import { Router } from 'express';
import { PURPOSE_LABELS, TYPE_LABELS, geminiEnabled, geminiText, lakh, median, query, requirePerm, sendServerError, toSqft } from './shared.js';

const router = Router();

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
