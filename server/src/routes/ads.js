import { Router } from 'express';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity } from '../lib/audit.js';
import { buildPdfFile, fmtMoney, brandingPdfFields, pdfPageOptions } from '../lib/pdf.js';
import { safeUnlink, streamFileAndDelete } from '../lib/tempArtifacts.js';
import { getBranding } from '../lib/branding.js';
import { xlsxFile, XLSX_MIME } from '../lib/excel.js';
// 📐 ဧရိယာ ပြသမှု — စာရင်းသွင်းတုန်း တန်ဖိုးအတိုင်း (ယူနစ် မပြောင်း · 'sqft' → 'စတုရန်းပေ') — lib/areaDisplay.js
import { areaDisplay } from '../lib/areaDisplay.js';

// (fmtAreaNum — ကျန်ရှိသည့် နေရာများအတွက် ထားသည် — အသစ် ရေးသင့်သည့်အခါ areaDisplay ကို သုံးပါ)
function fmtAreaNum(v) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  if (!isFinite(n)) return '—';
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}
import { getSmtpConfig, sendMail, escapeHtml } from '../lib/mail.js';

const router = Router();
router.use(requireAuth);

const AD_FIELDS = ['ad_id', 'ad_website', 'agent_name', 'agent_phone', 'price', 'currency', 'ad_date', 'status', 'note'];

function pickAd(body) {
  const out = {};
  for (const f of AD_FIELDS) {
    if (body[f] !== undefined) out[f] = body[f] === '' && f !== 'status' ? '' : body[f];
  }
  if (out.price !== undefined && (out.price === '' || out.price === null)) out.price = null;
  if (out.ad_date !== undefined && out.ad_date === '') out.ad_date = null;
  if (out.currency !== undefined) out.currency = String(out.currency || 'MMK').toUpperCase();
  return out;
}

// ကြော်ငြာတစ်ခု ထည့်ရန် — တူညီသော ကြော်ငြာ (ad_id + website သို့မဟုတ် agent + website) ရှိပြီးသားဆိုလျှင်
// အဟောင်းကို status='superseded' ပြောင်းပြီး စာရင်းအသစ်ထည့်သည် (ဈေးနှုန်းသမိုင်း ဖြစ်စေရန်)
export async function insertAd(req, propertyId, raw) {
  const ad = pickAd(raw || {});
  if (!ad.ad_id && !ad.ad_website && !ad.agent_name) return null; // ad အချက်အလက် မပါ → မလို
  ad.property_id = propertyId;
  if (!ad.price && raw?.price === undefined) ad.price = null;
  if (ad.currency === undefined || ad.currency === '') ad.currency = 'MMK';
  if (!ad.ad_date) ad.ad_date = null;
  if (!ad.status) ad.status = 'active';

  // ဆင်တူ ကြော်ငြာဟောင်း ရှာရန် — ad_id+website သို့မဟုတ် agent_name+agent_phone+website တူလျှင် ထိုကြော်ငြာ၏ အပ်ဒိတ်ဟု ယူဆမည်
  const key = ad.ad_id ? `LOWER(BTRIM(ad_id)) = LOWER(BTRIM($1))` : `LOWER(BTRIM(agent_name)) = LOWER(BTRIM($1))`;
  const same = await q1(
    `SELECT id FROM ads
     WHERE property_id = $3 AND ${key} AND LOWER(BTRIM(COALESCE(ad_website,''))) = LOWER(BTRIM(COALESCE($2::text,'')))
       AND status <> 'removed'
     ORDER BY id DESC LIMIT 1`,
    [String(ad.ad_id || ad.agent_name || ''), ad.ad_website || '', propertyId]
  );
  if (same) {
    await q1(`UPDATE ads SET status = 'superseded' WHERE id = $1 AND status <> 'removed'`, [same.id]);
  }

  const cols = ['property_id', 'ad_id', 'ad_website', 'agent_name', 'agent_phone', 'price', 'currency', 'ad_date', 'status', 'note', 'created_by'];
  const vals = [ad.property_id, ad.ad_id || '', ad.ad_website || '', ad.agent_name || '', ad.agent_phone || '',
    ad.price, ad.currency, ad.ad_date, ad.status, ad.note || '', req.user.id];
  const row = await q1(
    `INSERT INTO ads (${cols.join(', ')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
    vals
  );
  await logActivity(req.user, 'add_ad', 'ads', row.id, { property_id: row.property_id, agent: row.agent_name, price: row.price, ad_date: row.ad_date });
  return row;
}

// ---------------- LIST (property တစ်ခု၏ ကြော်ငြာများ) ----------------
router.get('/', requirePerm('properties.view'), async (req, res) => {
  const propertyId = parseInt(req.query.property_id, 10);
  if (!propertyId) return res.status(400).json({ error: 'property_id လိုအပ်သည်' });
  const rows = await query(
    `SELECT a.*, u.full_name AS creator_name
     FROM ads a LEFT JOIN users u ON u.id = a.created_by
     WHERE a.property_id = $1 ORDER BY a.ad_date DESC NULLS LAST, a.id DESC`,
    [propertyId]
  );
  res.json({ items: rows.rows });
});

// ---------------- AD PERFORMANCE (📊 ဘယ်ကြော်ငြာက လူမေးလာစေလဲ) ----------------
// ကြော်ငြာတစ်ခုချင်းစီအတွက် — မေးမြန်းချက် အရေအတွက် (ဖုန်းနံပါတ် တိုက်ဆိုင်မှုဖြင့် ခန့်မှန်း)
function normPhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('959')) d = '9' + d.slice(3); // 959xxxxxxxxx → 09xxxxxxxxx
  return d;
}
router.get('/performance', requirePerm('properties.view'), async (req, res) => {
  const propertyId = parseInt(req.query.property_id, 10);
  if (!propertyId) return res.status(400).json({ error: 'property_id လိုအပ်သည်' });
  const ads = (await query(
    `SELECT id, ad_id, ad_website, agent_name, agent_phone, ad_date, status
     FROM ads WHERE property_id = $1 AND status <> 'removed'
     ORDER BY ad_date DESC NULLS LAST, id DESC`, [propertyId])).rows;
  // ဖုန်းနံပါတ်အားလုံး (ads + property) စုပြီး — မေးမြန်းချက်တွေက ဒီအိမ်ခြံမြေကို မေးလာလား စစ်
  const prop = await q1(`SELECT owner_phone, agent_phone FROM properties WHERE id = $1`, [propertyId]);
  const phones = new Set();
  for (const a of ads) if (a.agent_phone) phones.add(normPhone(a.agent_phone));
  if (prop?.owner_phone) phones.add(normPhone(prop.owner_phone));
  if (prop?.agent_phone) phones.add(normPhone(prop.agent_phone));
  const inqs = (await query(
    `SELECT id, name, phone, email, created_at FROM inquiries WHERE property_id = $1 ORDER BY created_at DESC`, [propertyId])).rows;
  const byPhone = new Map();
  for (const q of inqs) {
    const np = normPhone(q.phone);
    if (!np) continue;
    const k = [...phones].find((x) => np === x || np.endsWith(x) || x.endsWith(np));
    if (k) byPhone.set(k, (byPhone.get(k) || 0) + 1);
  }
  const items = ads.map((a) => ({
    id: a.id, ad_id: a.ad_id, ad_website: a.ad_website, agent_name: a.agent_name,
    agent_phone: a.agent_phone, ad_date: a.ad_date, status: a.status,
    inquiries: byPhone.get(normPhone(a.agent_phone)) || 0,
  }));
  res.json({
    items,
    total_inquiries: inqs.length,
    matched_inquiries: [...byPhone.values()].reduce((s, n) => s + n, 0),
  });
});

// ---------------- PRICE HISTORY (ကြော်ငြာများ + အိမ်ခြံမြေ ဈေးနှုန်းပြောင်းလဲမှု ပေါင်းစပ်) ----------------
// ရက်စွဲအလိုက် ဈေးနှုန်း timeline — website/Admin နှစ်ဖက်စလုံး ပြရန်
router.get('/price-history/:propertyId', requirePerm('properties.view'), async (req, res) => {
  const pid = parseInt(req.params.propertyId, 10);
  if (!pid) return res.status(400).json({ error: 'property_id လိုအပ်သည်' });
  const ads = (await query(
    `SELECT id, ad_id, ad_website, agent_name, agent_phone, price, currency, ad_date, status, note, created_at
     FROM ads WHERE property_id = $1 ORDER BY ad_date DESC NULLS LAST, id DESC`, [pid])).rows;
  // အိမ်ခြံမြေ ဈေးနှုန်း ပြောင်းလဲမှုများ (property_history — field='price')
  const priceChanges = (await query(
    `SELECT id, old_value, new_value, username, changed_at
     FROM property_history WHERE property_id = $1 AND field = 'price' ORDER BY changed_at DESC`, [pid])).rows;
  // ပေါင်းစည်း — ရက်စွဲမရှိသော ad များကို နောက်ဆုံးတွင် ထည့်သည်
  const entries = [
    ...ads.map((a) => ({ kind: 'ad', ...a })),
    ...priceChanges.map((h) => {
      // property_history က field တစ်ခုချင်းစီ၏ တန်ဖိုး (scalar) ကိုသာ JSONB အဖြစ် သိမ်းသည်
      let oldP = null, newP = null;
      try { oldP = h.old_value != null ? Number(h.old_value) : null; } catch {}
      try { newP = h.new_value != null ? Number(h.new_value) : null; } catch {}
      return { id: `h${h.id}`, kind: 'price_change', old_price: oldP, new_price: newP, price: newP,
        username: h.username, ad_date: h.changed_at ? String(h.changed_at).slice(0, 10) : null,
        created_at: h.changed_at, agent_name: '', status: 'history' };
    }),
  ].sort((a, b) => {
    // numeric timestamp — String(Date) ကို localeCompare လုပ်လျှင် နေ့စွဲ ရောတတ်သည်
    const t = (x) => { const d = x.ad_date || x.created_at || x.changed_at; if (!d) return 0; const dt = new Date(d); return isNaN(dt) ? 0 : dt.getTime(); };
    return t(b) - t(a);
  });
  res.json({ items: entries });
});

// ---------------- MARKET WATCH (ဈေးကွက် စောင့်ကြည့်မှတ်တမ်း) ----------------
// အိမ်ခြံမြေအားလုံး၏ ကြော်ငြာမှတ်တမ်းများကို တစ်နေရာတည်း ဇယားပြ —
// "ဒီမြေကွက်ကို ဘယ်အကျိုးဆောင်က ဘယ်နေ့က ဘယ်ဈေးခေါ်ထားလဲ" ကြည့်ရန်
// dim_length/dim_width/polygon_area_acres — ဧရိယာ စာရင်းသွင်းတုန်း တန်ဖိုးအတိုင်း ပြန်ပြရန် (client areaText / server areaDisplay နှင့် တူညီ)
const MARKET_SELECT = `a.*, p.code AS property_code, p.title AS property_title, p.type, p.land_type, p.region, p.township, p.ward_village, p.street, p.lot_no, p.parcel_no, p.address, p.area_value, p.area_unit, p.dim_length, p.dim_width, p.polygon_area_acres`;

// filter များ (township/agent/website/from/to/status) ကို WHERE clause အဖြစ် ပြောင်း — export နှင့် အတူတူ ဖြစ်ရန်
function marketWhere(queryObj) {
  const { type, land_type, region, township, ward, lot, area, address, agent, website, from, to, status } = queryObj;
  const where = ['1=1'];
  const params = [];
  const add = (cond, val) => { where.push(cond); params.push(val); };
  if (type) add(`p.type = $${params.length + 1}`, type);
  // dropdown မှ ရွေးထားသော တန်ဖိုးများ — substring မဟုတ်ဘဲ အတိအကျ ကိုက်ညီရန်
  if (land_type) add(`p.land_type = $${params.length + 1}`, land_type);
  if (region) add(`p.region = $${params.length + 1}`, region);
  if (township) add(`p.township = $${params.length + 1}`, township);
  if (ward) add(`p.ward_village = $${params.length + 1}`, ward);
  // free-text အကွက်များ — substring ရှာရန် (lot/area/address အားလုံးကို တစ်ခုတည်းသော search box မှ ရှာနိုင်ရန်)
  if (lot) add(`p.lot_no ILIKE $${params.length + 1}`, `%${lot}%`);
  if (area) add(`(p.area_value::text ILIKE $${params.length + 1} OR p.area_unit ILIKE $${params.length + 1} OR p.polygon_area_acres::text ILIKE $${params.length + 1})`, `%${area}%`);
  if (address) add(`(p.address ILIKE $${params.length + 1} OR p.street ILIKE $${params.length + 1} OR p.lot_no ILIKE $${params.length + 1} OR p.parcel_no ILIKE $${params.length + 1} OR p.area_value::text ILIKE $${params.length + 1} OR p.area_unit ILIKE $${params.length + 1})`, `%${address}%`);
  if (agent) add(`a.agent_name ILIKE $${params.length + 1}`, `%${agent}%`);
  if (website) add(`a.ad_website ILIKE $${params.length + 1}`, `%${website}%`);
  if (from) add(`a.ad_date >= $${params.length + 1}::date`, from);
  if (to) add(`a.ad_date <= $${params.length + 1}::date`, to);
  if (status) add(`a.status = $${params.length + 1}`, status);
  return { where: where.join(' AND '), params };
}

// ဈေးနှုန်း သတိပေးချက် — ယခင်ကြော်ငြာဈေးနှင့် နှိုင်းယှဉ်၍ ပြောင်းလဲမှု % တွက်ပြီး threshold ထက် ကျော်လွန်ပါက alert flag ထည့်သည်
function withPriceAlert(rows, thresholdPct) {
  const th = Number.isFinite(Number(thresholdPct)) && Number(thresholdPct) > 0 ? Number(thresholdPct) : 10;
  return rows.map((r) => {
    const prev = r.prev_price != null ? Number(r.prev_price) : null;
    const cur = r.price != null ? Number(r.price) : null;
    let changePct = null;
    let alert = null;
    if (prev != null && cur != null && prev > 0) {
      changePct = ((cur - prev) / prev) * 100;
      // သတိပေးချက်က လက်ရှိတက်နေသော (active) ကြော်ငြာများအတွက်သာ — superseded (သမိုင်း) များကို မပြ
      if (Math.abs(changePct) >= th && r.status === 'active') alert = changePct > 0 ? 'up' : 'down';
    }
    return {
      ...r,
      prev_price: prev,
      change_pct: changePct != null ? Math.round(changePct * 10) / 10 : null,
      alert,
    };
  });
}

router.get('/market', requirePerm('properties.view'), async (req, res) => {
  const { where, params } = marketWhere(req.query);
  const rows = await query(
    `SELECT ${MARKET_SELECT},
       LAG(a.price) OVER (PARTITION BY a.property_id ORDER BY a.ad_date ASC NULLS LAST, a.id ASC) AS prev_price
     FROM ads a JOIN properties p ON p.id = a.property_id
     WHERE ${where}
     ORDER BY a.ad_date DESC NULLS LAST, a.id DESC
     LIMIT 500`,
    params
  );
  const thRow = await q1(`SELECT value FROM settings WHERE key = 'price_alert_pct'`);
  const items = withPriceAlert(rows.rows, thRow?.value);
  res.json({ items, alert_threshold: thRow?.value || 10 });
});

// ရက်စွဲကို YYYY-MM-DD (local timezone) အဖြစ် — toISOString/UTC slice က မြန်မာ (UTC+6:30) တွင် တစ်ရက် နောက်ပြန်ကျတတ်သည်
function fmtYmd(d) {
  if (!d) return '';
  const s = String(d);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? '' : `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}
// မြေကွက်အလိုက် စုပြီး timeline အဖြစ် ပြောင်းရန် (Page ရဲ့ grouped view နှင့် တူညီအောင်)
function groupByProperty(rows) {
  const groups = new Map();
  const orphans = [];
  for (const a of rows) {
    if (a.property_id) {
      if (!groups.has(a.property_id)) groups.set(a.property_id, []);
      groups.get(a.property_id).push(a);
    } else {
      orphans.push(a);
    }
  }
  const out = [...groups.values()].map((ads) => {
    ads.sort((x, y) => new Date(x.ad_date) - new Date(y.ad_date) || x.id - y.id);
    return { prop: ads[0], ads };
  });
  for (const o of orphans) out.push({ prop: o, ads: [o] });
  return out;
}

// timeline string — ရက် · အကျိုးဆောင် (ဖုန်း) · Website/ID · ဈေး (ပြောင်းလဲမှုနှင့်အတူ)
function timelineText(g, moneyUnit) {
  return g.ads.map((a, i) => {
    const prev = i > 0 ? g.ads[i - 1].price : null;
    const curr = a.price;
    let chg = '';
    if (prev != null && curr != null && prev !== 0) {
      const pct = Math.round(((curr - prev) / prev) * 1000) / 10;
      if (pct !== 0) chg = ` ${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%`;
    }
    const site = [a.ad_website, a.ad_id].filter(Boolean).join('/');
    const st = a.status === 'superseded' ? ' (အစားထိုးပြီး)' : '';
    const price = fmtMoney(a.price, a.currency, moneyUnit);
    return `${fmtYmd(a.ad_date)} ${a.agent_name || ''}${a.agent_phone ? ` (${a.agent_phone})` : ''} ${site} ${price}${chg}${st}`.trim();
  }).map((line, i) => (i === 0 ? line : '→ ' + line))
    .join('\n'); // \n — Excel နှင့် PDF နှစ်ခုလုံးမှာ ကြော်ငြာတစ်ခုစီ သီးခြားလိုင်း · → ဖြင့် အစဉ်အလိုက် ပြ
}

// ---------------- MARKET EXPORT (Excel) ----------------
router.get('/market/export', requirePerm('properties.export'), async (req, res) => {
  const { where, params } = marketWhere(req.query);
  const rows = await query(
    `SELECT ${MARKET_SELECT}
     FROM ads a JOIN properties p ON p.id = a.property_id
     WHERE ${where}
     ORDER BY a.ad_date DESC NULLS LAST, a.id DESC`, params
  );
  const b = await getBranding();
  const moneyUnit = b.moneyUnit || 'lakh';
  const data = groupByProperty(rows.rows).map((g) => {
    const p = g.prop;
    const last = g.ads[g.ads.length - 1];
    return {
      'ကုဒ်': p.property_code || '',
      'အမှတ်': [p.lot_no, p.parcel_no].filter(Boolean).join(' · '),
      'နေရာ': [p.region, p.township, p.ward_village, p.street].filter(Boolean).join('၊ '),
      'မြေအမျိုးအစား': p.land_type || '',
      'ဧရိယာ': areaDisplay(p, ''),
      'လက်ရှိဈေး': fmtMoney(last.price, last.currency, moneyUnit),
      'ကြော်ငြာမှတ်တမ်း': timelineText(g, moneyUnit),
    };
  });
  const TL_WCH = 120; // ကြော်ငြာမှတ်တမ်း ကော်လံ အကျယ် (characters)
  // ရှည်လျားသော ဈေးနှုန်းမှတ်တမ်းကို ဖတ်ရလွယ်အောင် —
  // ကြော်ငြာတစ်ခုစီကို \n ဖြင့် သီးခြားလိုင်း ခွဲပြီး (Excel က \n ကို line-break အဖြစ် မူလပင်ပြ) —
  // row height ကို လိုင်းအရေအတွက်အတိုင်း အလိုအလျောက် ချိန်ပေးသည်
  // NOTE: !rows က 0-based — index 0 က header row၊ index 1 မှစ၍ data rows
  const estimateLines = (s) => {
    const str = String(s || '');
    if (!str) return 1;
    // \n တစ်ခုစီ = လိုင်းတစ်ခု · လိုင်းရှည်နေလျှင် ကော်လံအကျယ် (TL_WCH) အတိုင်း ထပ်ခွဲ
    // 0.65 factor — မြန်မာစာလုံးများက ASCII ထက် ကျယ်သောကြောင့် ပိုလုံခြုံအောင် သုံးသည် (အောက်ဆုံးလိုင်း မဖြတ်စေရန်)
    return str.split('\n').reduce((n, seg) => n + Math.max(1, Math.ceil(seg.length / (TL_WCH * 0.65))), 0);
  };
  // disk ပေါ် ရေးပြီး stream ပို့သည် — xlsx buffer ကို RAM ထဲ မစု (ပို့ပြီးချင်း ဖျက်သည်)
  const xlsxPath = await xlsxFile({
    sheets: [{
      name: 'ကြော်ငြာမှတ်တမ်း',
      rows: data,
      colWidths: [16, 18, 40, 18, 14, 16, TL_WCH],
      wrapText: true,
      rowHeights: [24, ...data.map((row) => Math.max(20, estimateLines(row['ကြော်ငြာမှတ်တမ်း']) * 15 + 8))],
    }],
  });
  await streamFileAndDelete(res, xlsxPath, { filename: `ads_market_${Date.now()}.xlsx`, contentType: XLSX_MIME });
});

// ---------------- MARKET EXPORT (PDF) — download ရော email ရော နှစ်နေရာမှာ သုံးရန် ခွဲထုတ် ----------------
async function buildMarketPdf(src, user) {
  const { where, params } = marketWhere(src);
  const rows = await query(
    `SELECT ${MARKET_SELECT}
     FROM ads a JOIN properties p ON p.id = a.property_id
     WHERE ${where}
     ORDER BY a.ad_date DESC NULLS LAST, a.id DESC`, params
  );
  const b = await getBranding();
  const grouped = groupByProperty(rows.rows);
  const moneyUnit = b.moneyUnit || 'lakh';
  // PDF ကို disk ပေါ်သို့ တိုက်ရိုက် ရေးသည် — RAM ထဲ buffer မစု (caller က ဖျက်ရမည်)
  const pdfPath = await buildPdfFile({
    ...pdfPageOptions(src), // ?format=Legal&landscape=1 — မပေးလျှင် A4 · Portrait
    ...brandingPdfFields(b), // branding payload — lib/pdf.js တွင် တစ်နေရာတည်း
    moneyUnit,
    title: 'ကြော်ငြာမှတ်တမ်း (ဈေးကွက် စောင့်ကြည့်)',
    subtitle: `မြေကွက် ${grouped.length} ခု · ကြော်ငြာစုစုပေါင်း ${rows.rows.length} ခု`,
    user: user.full_name || user.username,
    generatedAt: new Date(),
    columns: [
      { header: 'ကုဒ်', width: 62, key: 'property_code' },
      { header: 'အမှတ်', width: 70, key: 'lot' },
      { header: 'နေရာ', width: 130, key: 'location' },
      { header: 'မြေအမျိုးအစား', width: 60, key: 'land_type', align: 'center' },
      { header: 'ဧရိယာ', width: 60, key: 'area', align: 'center' },
      { header: 'လက်ရှိဈေး', width: 80, key: 'last_price', align: 'right' },
      { header: 'ဈေးနှုန်းမှတ်တမ်း', width: 300, key: 'timeline' },
    ],
    rows: grouped.map((g) => {
      const p = g.prop;
      const last = g.ads[g.ads.length - 1];
      return {
        property_code: p.property_code || '—',
        lot: [p.lot_no, p.parcel_no].filter(Boolean).join(' · ') || '—',
        location: [p.region, p.township, p.ward_village, p.street].filter(Boolean).join('၊ ') || '—',
        land_type: p.land_type || '—',
        area: areaDisplay(p, '—'),
        last_price: fmtMoney(last.price, last.currency, moneyUnit),
        timeline: timelineText(g, moneyUnit),
      };
    }),
    totals: [{ col: 0, label: `မြေကွက် ${grouped.length} ခု · ကြော်ငြာစုစုပေါင်း ${rows.rows.length} ခု` }],
  });
  return { path: pdfPath, rows, grouped };
}

router.get('/market/export/pdf', requirePerm('properties.export'), async (req, res) => {
  const { path: pdfPath } = await buildMarketPdf(req.query, req.user);
  // disk မှ stream ပို့ပြီး ပို့ပြီးချင်း ဖျက်သည် (client ကြားဖြတ်ရပ်လည်း ဖျက်သည်)
  await streamFileAndDelete(res, pdfPath, { filename: `ads_market_${Date.now()}.pdf`, contentType: 'application/pdf' });
});

router.post('/market/email', requirePerm('properties.export'), async (req, res) => {
  const { recipient, ...filters } = req.body || {};
  const cfg = await getSmtpConfig();
  if (!cfg) return res.status(400).json({ error: 'SMTP မဖွင့်ရသေးပါ — Administration → ဆက်တင်မှ အီးမေးလ် ဖွင့်ပါ' });
  const to = String(recipient || '').trim() || cfg.auth.user;
  if (!to) return res.status(400).json({ error: 'လက်ခံမည့် email ထည့်ပါ' });
  const { path: pdfPath, rows, grouped } = await buildMarketPdf(filters, req.user);
  const company = (await q1(`SELECT value FROM settings WHERE key='company_name'`))?.value || 'အိမ်ခြံမြေစနစ်';
  try {
    await sendMail(cfg, {
      to,
      subject: `📡 ကြော်ငြာမှတ်တမ်း — ${company} (မြေကွက် ${grouped.length} ခု)`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
        <div style="background:#14532d;color:#fff;padding:16px 22px"><b>📡 ${escapeHtml(company)} — ကြော်ငြာမှတ်တမ်း (ဈေးကွက် စောင့်ကြည့်)</b></div>
        <div style="padding:20px">
          <p style="margin-top:0">မြေကွက်: <b>${grouped.length} ခု</b> · ကြော်ငြာစုစုပေါင်း: <b>${rows.rows.length} ခု</b> — ဈေးနှုန်းမှတ်တမ်း အပါအဝင် PDF ကို ဖိုင်တွဲ (attachment) တွင် ပူးတွဲထားပါသည်။</p>
        </div>
        <div style="background:#f8fafc;padding:10px 22px;color:#64748b;font-size:12px">${escapeHtml(req.user.full_name || req.user.username)} မှ ${new Date().toLocaleString()} တွင် ပို့လိုက်ပါသည်။</div>
      </div>`,
      // content (buffer) မဟုတ်တော့ဘဲ path — nodemailer က disk မှ တိုက်ရိုက် stream ဖတ်သည်
      attachments: [{ filename: `ads_market_${Date.now()}.pdf`, path: pdfPath }],
    });
    res.json({ ok: true, message: `ကြော်ငြာမှတ်တမ်း PDF ကို ${to} သို့ ပို့ပြီးပါပြီ` });
  } catch (e) {
    res.status(400).json({ error: `Email ပို့၍မရပါ: ${e.message}` });
  } finally {
    safeUnlink(pdfPath); // ပို့ပြီး/ကျပြီးချင်း temp PDF ကို ဖျက်သည်
  }
});

// ---------------- CREATE ----------------
router.post('/', requirePerm('properties.edit'), async (req, res) => {
  const propertyId = parseInt(req.body?.property_id, 10);
  if (!propertyId) return res.status(400).json({ error: 'property_id လိုအပ်သည်' });
  const row = await insertAd(req, propertyId, req.body || {});
  if (!row) return res.status(400).json({ error: 'ကြော်ငြာ အချက်အလက် မပါပါ — ad_id / website / agent အမည် အနည်းဆုံး တစ်ခုထည့်ပါ' });
  res.status(201).json({ ad: row });
});

// ---------------- UPDATE ----------------
router.put('/:id', requirePerm('properties.edit'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = await q1('SELECT * FROM ads WHERE id = $1', [id]);
  if (!existing) return res.status(404).json({ error: 'ကြော်ငြာ မတွေ့ပါ' });
  const body = pickAd(req.body || {});
  const keys = Object.keys(body);
  if (!keys.length) return res.json({ ad: existing });
  const row = await q1(
    `UPDATE ads SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')} WHERE id = $${keys.length + 1} RETURNING *`,
    [...keys.map((k) => body[k]), id]
  );
  await logActivity(req.user, 'update_ad', 'ads', id, { property_id: row.property_id, price: row.price, ad_date: row.ad_date });
  res.json({ ad: row });
});

// ---------------- DELETE ----------------
router.delete('/:id', requirePerm('properties.edit'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = await q1('SELECT * FROM ads WHERE id = $1', [id]);
  if (!row) return res.status(404).json({ error: 'ကြော်ငြာ မတွေ့ပါ' });
  await q1('DELETE FROM ads WHERE id = $1', [id]);
  await logActivity(req.user, 'delete_ad', 'ads', id, { property_id: row.property_id });
  res.json({ ok: true });
});

export default router;
