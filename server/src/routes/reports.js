import { Router } from 'express';
import { query, q1 } from '../db.js';
import { getSetting } from '../lib/settings.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { buildBrandedPdfFile, pdfPageOptions } from '../lib/pdf.js';
import { safeUnlink, streamFileAndDelete } from '../lib/tempArtifacts.js';
import { getSmtpConfig, sendMail, escapeHtml } from '../lib/mail.js';
import { XLSX_MIME, xlsxFile } from '../lib/excel.js';
import { rateLimit } from '../lib/rateLimit.js';
// 📐 ဧရိယာ ပြသမှု — စာရင်းသွင်းတုန်း တန်ဖိုးအတိုင်း (40×60 ပေ / 2,400 စတုရန်းပေ · ယူနစ် မပြောင်း) — lib/areaDisplay.js
import { areaDisplay } from '../lib/areaDisplay.js';
import { FIELD_LABELS, formatChangeValue } from '../lib/history.js';
import { addPhase } from '../lib/exportTiming.js';
// 📊 R13 — report/dashboard SQL ကို `lib/` သို့ ရွှေ့ပြီး (HTTP/DB မလိုဘဲ စမ်းနိုင်)
import {
  SUMMARY_SQL, BREAKDOWN_SQL, timelineQuery, regionTrendQuery, inventoryReportQuery, reportRowsQuery,
} from '../lib/reportQueries.js';

const router = Router();
router.use(requireAuth, requirePerm('reports.view'));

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

// Shared export dataset (Excel + PDF) — SQL/param တည်ဆောက်မှုကို `lib/reportQueries.js` တွင် စမ်းသည်
async function fetchReportRows(from, to, kind) {
  const { sql, params } = reportRowsQuery({ from, to, kind });
  const rows = await query(sql, params);
  return rows.rows;
}
// ---------------- DASHBOARD SUMMARY ----------------
router.get('/summary', async (req, res) => {
  // SQL များကို `lib/reportQueries.js` (SUMMARY_SQL) မှ — route သည် ခေါ်/ပေါင်းသာ လုပ်သည်
  const [props, typeDist, statusDist, purposeDist, clients, followups, revenue, txnsRecent] = await Promise.all([
    q1(SUMMARY_SQL.properties),
    query(SUMMARY_SQL.typeDistribution),
    query(SUMMARY_SQL.statusDistribution),
    query(SUMMARY_SQL.purposeDistribution),
    q1(SUMMARY_SQL.clients),
    q1(SUMMARY_SQL.followUps),
    q1(SUMMARY_SQL.revenue),
    query(SUMMARY_SQL.recentTransactions),
  ]);
  res.json({
    properties: props,
    type_distribution: typeDist.rows,
    status_distribution: statusDist.rows,
    purpose_distribution: purposeDist.rows,
    clients: clients,
    follow_ups: followups,
    revenue,
    recent_transactions: txnsRecent.rows,
  });
});

// ---------------- TIME SERIES (charts) ----------------
router.get('/timeline', async (req, res) => {
  const { from, to, granularity = 'month' } = req.query;
  const q = timelineQuery({ granularity, from, to });
  const rows = await query(q.sql, q.params);
  res.json({ items: rows.rows, granularity: q.granularity });
});

// ---------------- BREAKDOWNS ----------------
router.get('/breakdown', async (req, res) => {
  // round-trip တစ်ခုစီ နှေးသောကြောင့် — query ၄ ခုကို parallel (Promise.all) ပြေးသည်
  // (SQL များကို `lib/reportQueries.js` — BREAKDOWN_SQL တွင်)
  const [byTownship, byOwner, topProperties, mediaStats] = await Promise.all([
    query(BREAKDOWN_SQL.byTownship),
    query(BREAKDOWN_SQL.byOwner),
    query(BREAKDOWN_SQL.topProperties),
    q1(BREAKDOWN_SQL.mediaStats),
  ]);
  res.json({ by_township: byTownship.rows, by_owner: byOwner.rows, top_properties: topProperties.rows, media_stats: mediaStats });
});

// ---------------- SALES BY LOCATION (township / state-region) ----------------
// Drill-down line chart:
//   scope = region        → one line per township inside that region
//   scope = all (ALL)     → one line per region (compare regions over time)
//   granularity = month | year  (x-axis period)
// လက်စွဲ/နှစ်ဟောင်း စာရင်း (sales_stats) ကိုလဲ ပေါင်းထည့်သည် — ရောင်း/ငှား ခွဲမထား
// (cnt သာ ပေါင်း၊ amount ရှိလျှင် ပေါင်း)၊ ငွေပမာဏ mode တွင် ပါဝင်သည်
router.get('/geo/region-trend', async (req, res) => {
  // R13 — branch တစ်ခုချင်းစီ၏ param အစီအစဉ် ကို `lib/reportQueries.js` (regionTrendQuery) က ထိန်းသည်
  const { region, from, to, source = 'transactions', granularity } = req.query;
  const q = regionTrendQuery({ region, from, to, source, granularity });
  const rows = await query(q.sql, q.params);
  res.json({ scope: q.scope, granularity: q.granularity, source: q.source, items: rows.rows });
});

router.get('/geo', async (req, res) => {
  const { from, to } = req.query;
  const where = `t.status='completed' AND t.deal_date IS NOT NULL
    AND ($1::date IS NULL OR t.deal_date >= $1::date)
    AND ($2::date IS NULL OR t.deal_date <= $2::date)`;
  const params = [from || null, to || null];
  // Year-comparison rows (township/region × year) — always ALL years, so the user can see
  // "which township sold best in which year" at a glance regardless of the date filter.
  const yearWhere = `t.status='completed' AND t.deal_date IS NOT NULL`;
  const [byTownship, byRegion, years, byTownshipYear, byRegionYear, regions, byTownshipMonth, byRegionMonth] = await Promise.all([
    query(
    `SELECT COALESCE(NULLIF(p.township,''),'(မသိရသေး)') AS label,
       COUNT(*) FILTER (WHERE t.kind='sale')::int AS sale_count,
       COUNT(*) FILTER (WHERE t.kind='rent')::int AS rent_count,
       COUNT(*)::int AS total,
       COALESCE(SUM(CASE WHEN t.kind='sale' THEN COALESCE(t.price,0) END),0) AS sale_amount,
       COALESCE(SUM(CASE WHEN t.kind='rent' THEN COALESCE(t.price,0) END),0) AS rent_amount
     FROM transactions t LEFT JOIN properties p ON p.id = t.property_id
     WHERE ${where}
     GROUP BY 1 ORDER BY total DESC, sale_amount DESC LIMIT 15`, params),
    query(
      `SELECT COALESCE(NULLIF(p.region,''),'(မသိရသေး)') AS label,
       COUNT(*) FILTER (WHERE t.kind='sale')::int AS sale_count,
       COUNT(*) FILTER (WHERE t.kind='rent')::int AS rent_count,
       COUNT(*)::int AS total,
       COALESCE(SUM(CASE WHEN t.kind='sale' THEN COALESCE(t.price,0) END),0) AS sale_amount,
       COALESCE(SUM(CASE WHEN t.kind='rent' THEN COALESCE(t.price,0) END),0) AS rent_amount
       FROM transactions t LEFT JOIN properties p ON p.id = t.property_id
       WHERE ${where}
       GROUP BY 1 ORDER BY total DESC, sale_amount DESC LIMIT 12`, params),
    query(
      `SELECT DISTINCT y FROM (
         SELECT EXTRACT(YEAR FROM deal_date)::int AS y FROM transactions WHERE deal_date IS NOT NULL
         UNION
         SELECT year AS y FROM sales_stats
       ) t ORDER BY y DESC`),
    query(
      `SELECT label, year, SUM(total)::int AS total, SUM(sale_count)::int AS sale_count,
         SUM(rent_count)::int AS rent_count, SUM(sale_amount) AS sale_amount,
         SUM(rent_amount) AS rent_amount, SUM(total_amount) AS total_amount
       FROM (
         SELECT COALESCE(NULLIF(p.township,''),'(မသိရသေး)') AS label,
          EXTRACT(YEAR FROM t.deal_date)::int AS year,
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE t.kind='sale')::int AS sale_count,
          COUNT(*) FILTER (WHERE t.kind='rent')::int AS rent_count,
          COALESCE(SUM(CASE WHEN t.kind='sale' THEN COALESCE(t.price,0) END),0) AS sale_amount,
          COALESCE(SUM(CASE WHEN t.kind='rent' THEN COALESCE(t.price,0) END),0) AS rent_amount,
          COALESCE(SUM(COALESCE(t.price,0)),0) AS total_amount
         FROM transactions t LEFT JOIN properties p ON p.id = t.property_id
         WHERE ${yearWhere}
         GROUP BY 1, 2
         UNION ALL
         SELECT ss.township AS label, ss.year AS year,
          ss.count::int AS total, 0 AS sale_count, 0 AS rent_count,
          0 AS sale_amount, 0 AS rent_amount, COALESCE(ss.amount,0) AS total_amount
         FROM sales_stats ss
         WHERE COALESCE(ss.township,'') <> '' -- မြို့နယ်မရှိသော manual စာရင်း (ဒေသအဆင့်သာ) — မြို့နယ်ဇယားထဲ မဝင်ရ
       ) x GROUP BY 1, 2`),
    query(
      `SELECT label, year, SUM(total)::int AS total, SUM(sale_count)::int AS sale_count,
         SUM(rent_count)::int AS rent_count, SUM(sale_amount) AS sale_amount,
         SUM(rent_amount) AS rent_amount, SUM(total_amount) AS total_amount
       FROM (
         SELECT COALESCE(NULLIF(p.region,''),'(မသိရသေး)') AS label,
          EXTRACT(YEAR FROM t.deal_date)::int AS year,
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE t.kind='sale')::int AS sale_count,
          COUNT(*) FILTER (WHERE t.kind='rent')::int AS rent_count,
          COALESCE(SUM(CASE WHEN t.kind='sale' THEN COALESCE(t.price,0) END),0) AS sale_amount,
          COALESCE(SUM(CASE WHEN t.kind='rent' THEN COALESCE(t.price,0) END),0) AS rent_amount,
          COALESCE(SUM(COALESCE(t.price,0)),0) AS total_amount
         FROM transactions t LEFT JOIN properties p ON p.id = t.property_id
         WHERE ${yearWhere}
         GROUP BY 1, 2
         UNION ALL
         SELECT ss.region AS label, ss.year AS year,
          ss.count::int AS total, 0 AS sale_count, 0 AS rent_count,
          0 AS sale_amount, 0 AS rent_amount, COALESCE(ss.amount,0) AS total_amount
         FROM sales_stats ss
       ) x GROUP BY 1, 2`),
    query(
      `SELECT DISTINCT region FROM (
         SELECT region FROM properties
         WHERE is_active = true AND region IS NOT NULL AND region <> ''
         UNION
         SELECT region FROM sales_stats
         WHERE region IS NOT NULL AND region <> ''
       ) r ORDER BY region`),
    // လအလိုက် (label × year × month) — heatmap ရဲ့ tooltip အတွက် အသေးစိတ်
    query(
      `SELECT label, year, month, SUM(total)::int AS total, SUM(sale_count)::int AS sale_count,
         SUM(rent_count)::int AS rent_count, SUM(total_amount) AS total_amount
       FROM (
         SELECT COALESCE(NULLIF(p.township,''),'(မသိရသေး)') AS label,
          EXTRACT(YEAR FROM t.deal_date)::int AS year,
          EXTRACT(MONTH FROM t.deal_date)::int AS month,
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE t.kind='sale')::int AS sale_count,
          COUNT(*) FILTER (WHERE t.kind='rent')::int AS rent_count,
          COALESCE(SUM(COALESCE(t.price,0)),0) AS total_amount
         FROM transactions t LEFT JOIN properties p ON p.id = t.property_id
         WHERE ${yearWhere}
         GROUP BY 1, 2, 3
         UNION ALL
         SELECT COALESCE(NULLIF(ss.township,''),'(မသိရသေး)') AS label, ss.year AS year, ss.month AS month,
          ss.count::int AS total, 0 AS sale_count, 0 AS rent_count, COALESCE(ss.amount,0) AS total_amount
         FROM sales_stats ss
         WHERE COALESCE(ss.township,'') <> '' -- မြို့နယ်မရှိသော manual စာရင်း — မြို့နယ်ဇယားထဲ မဝင်ရ
       ) x GROUP BY 1, 2, 3`),
    query(
      `SELECT label, year, month, SUM(total)::int AS total, SUM(sale_count)::int AS sale_count,
         SUM(rent_count)::int AS rent_count, SUM(total_amount) AS total_amount
       FROM (
         SELECT COALESCE(NULLIF(p.region,''),'(မသိရသေး)') AS label,
          EXTRACT(YEAR FROM t.deal_date)::int AS year,
          EXTRACT(MONTH FROM t.deal_date)::int AS month,
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE t.kind='sale')::int AS sale_count,
          COUNT(*) FILTER (WHERE t.kind='rent')::int AS rent_count,
          COALESCE(SUM(COALESCE(t.price,0)),0) AS total_amount
         FROM transactions t LEFT JOIN properties p ON p.id = t.property_id
         WHERE ${yearWhere}
         GROUP BY 1, 2, 3
         UNION ALL
         SELECT ss.region AS label, ss.year AS year, ss.month AS month,
          ss.count::int AS total, 0 AS sale_count, 0 AS rent_count, COALESCE(ss.amount,0) AS total_amount
         FROM sales_stats ss
       ) x GROUP BY 1, 2, 3`),
  ]);
  res.json({
    by_township: byTownship.rows, by_region: byRegion.rows,
    years: years.rows.map((r) => r.y),
    by_township_year: byTownshipYear.rows, by_region_year: byRegionYear.rows,
    by_township_month: byTownshipMonth.rows, by_region_month: byRegionMonth.rows,
    regions: regions.rows.map((r) => r.region),
  });
});

// ---------------- PROPERTY INVENTORY REPORT ----------------
router.get('/properties', async (req, res) => {
  // R13 — filter → WHERE/param တည်ဆောက်မှုကို `lib/reportQueries.js` (inventoryReportQuery) တွင်
  const { sql, params } = inventoryReportQuery(req.query);
  const rows = await query(sql, params);
  const items = rows.rows.map((r) => ({
    ...r,
    entry_date: r.entry_date ? fmtYmd(r.entry_date) : '',
    updated_at: r.updated_at ? fmtYmd(r.updated_at) : '',
  }));
  res.json({ items });
});

// ---------------- AGENT PERFORMANCE REPORT ----------------
router.get('/agents', async (req, res) => {
  const rows = await query(
    `SELECT COALESCE(NULLIF(a.name,''), '(မသတ်မှတ်ရသေး)') AS name,
       COALESCE(NULLIF(a.phone,''), '') AS phone,
       (SELECT COUNT(*)::int FROM properties p2 WHERE p2.is_active=true AND p2.agent_name = a.name) AS listings,
       COUNT(DISTINCT t.id) FILTER (WHERE t.status='completed') AS deals,
       COUNT(DISTINCT t.id) FILTER (WHERE t.status='completed' AND t.kind='sale') AS sales,
       COUNT(DISTINCT t.id) FILTER (WHERE t.status='completed' AND t.kind='rent') AS rentals,
       COALESCE(SUM(t.price) FILTER (WHERE t.status='completed'), 0) AS revenue,
       COALESCE(SUM(t.commission) FILTER (WHERE t.status='completed'), 0) AS commission,
       (SELECT COUNT(*)::int FROM ads ad WHERE ad.agent_name = a.name) AS ads
     FROM agents a
     LEFT JOIN transactions t ON t.agent_name = a.name
     GROUP BY a.id
     ORDER BY deals DESC, revenue DESC`
  );
  res.json({ items: rows.rows });
});

// ---------------- CLIENT CRM REPORT ----------------
router.get('/clients', async (req, res) => {
  const rows = await query(
    `SELECT c.id, c.name, c.phone, c.type, c.lead_source AS source, c.status,
       COUNT(DISTINCT t.id) FILTER (WHERE t.status='completed') AS deals,
       COALESCE(SUM(t.price) FILTER (WHERE t.status='completed'), 0) AS revenue,
       (SELECT COUNT(*)::int FROM follow_ups f WHERE f.client_id = c.id AND f.status='pending') AS pending_followups,
       (SELECT COUNT(*)::int FROM follow_ups f2 WHERE f2.client_id = c.id AND f2.status='pending' AND f2.due_date < CURRENT_DATE) AS overdue_followups
     FROM clients c
     LEFT JOIN transactions t ON t.client_id = c.id
     WHERE c.is_active = true
     GROUP BY c.id
     ORDER BY deals DESC, revenue DESC
     LIMIT 100`
  );
  res.json({ items: rows.rows });
});

// ---------------- ADS / MARKET REPORT ----------------
router.get('/ads', async (req, res) => {
  // Filter — from/to (ရက်အပိုင်းအခြား) · q (website / agent / note / အိမ်ခြံမြေ ခေါင်းစဉ် / မြို့နယ် / ကုဒ်) —
  // chart (trend) ရော table (items) ရော filter အတိုင်း လိုက်ပြသည်
  const { from, to, q } = req.query;
  const w = ['1=1'];
  const p = [];
  if (from) { p.push(from); w.push(`a.ad_date >= $${p.length}`); }
  if (to) { p.push(to); w.push(`a.ad_date <= $${p.length}`); }
  if (q) {
    p.push(`%${q}%`);
    w.push(`(a.ad_website ILIKE $${p.length} OR a.agent_name ILIKE $${p.length} OR a.note ILIKE $${p.length}
       OR p.title ILIKE $${p.length} OR p.township ILIKE $${p.length} OR p.code ILIKE $${p.length})`);
  }
  const whereSql = w.join(' AND ');
  const rows = await query(
    `SELECT COALESCE(NULLIF(a.ad_website,''), '(မသတ်မှတ်ရသေး)') AS website,
       COUNT(*)::int AS ads,
       COUNT(*) FILTER (WHERE a.status='active')::int AS active_ads,
       COUNT(*) FILTER (WHERE a.status='superseded')::int AS superseded_ads,
       MIN(a.ad_date) AS first_date,
       MAX(a.ad_date) AS last_date,
       COALESCE(AVG(a.price) FILTER (WHERE a.price IS NOT NULL), 0) AS avg_price,
       MAX(a.price) FILTER (WHERE a.price IS NOT NULL) AS max_price,
       COUNT(DISTINCT a.property_id)::int AS properties
     FROM ads a LEFT JOIN properties p ON p.id = a.property_id
     WHERE ${whereSql}
     GROUP BY 1
     ORDER BY ads DESC`,
    p
  );
  // ဈေးနှုန်းလမ်းကြောင်း — Website တစ်ခုစီ၏ လအလိုက် ပျမ်းမျှ ကြော်ငြာဈေး (price-trend line chart အတွက်)
  const trend = await query(
    `SELECT to_char(a.ad_date, 'YYYY-MM') AS period,
            COALESCE(NULLIF(a.ad_website,''), '(မသတ်မှတ်ရသေး)') AS website,
            ROUND(AVG(a.price))::float8 AS avg_price,
            COUNT(*)::int AS n
     FROM ads a LEFT JOIN properties p ON p.id = a.property_id
     WHERE ${whereSql} AND a.price IS NOT NULL AND a.ad_date IS NOT NULL
     GROUP BY 1, 2
     ORDER BY 1, 2`,
    p
  );
  const items = rows.rows.map((r) => ({
    ...r,
    first_date: r.first_date ? fmtYmd(r.first_date) : '',
    last_date: r.last_date ? fmtYmd(r.last_date) : '',
  }));
  res.json({ items, trend: trend.rows });
});

// ---------------- PROPERTY TIMELINE REPORT ----------------
// အိမ်ခြံမြေတစ်ခုချင်းစီ၏ သမိုင်းကြောင်း — Data သွင်းနေ့ · Last Update · ဈေးနှုန်းပြောင်းလဲမှုများ (property_history) ·
// အရောင်း/ငှား မှတ်တမ်းများ (transactions) · ကြော်ငြာဈေးသမိုင်း (ads) — အကုန် ရက်စွဲအလိုက် စီထားသည်
// `kind` — ဖြစ်ရပ် အမျိုးအစား စစ်ထုတ်မှု (entry | change | deal | ad)
// Timeline tab မှ ဇယား badge (ပြင်ဆင်မှု ၄ ခု · ရောင်း/ငှား ၂ ကြိမ် …) ကို နှိပ်လျှင်
// ထို အမျိုးအစား၏ ဖြစ်ရပ်များသာ ပြရန် ခေါ်သည်။ `counts` ကို **စစ်ထုတ်မီ** အားလုံးအပေါ် တွက်ပေးသည် —
// စစ်ထုတ်ထားချိန် တွင် ကျန်ကတ် များ သုည ဖြစ်မသွားစေရ။
const TIMELINE_KINDS = ['entry', 'change', 'deal', 'ad'];

router.get('/property-timeline', async (req, res) => {
  const { property_id, q, kind, limit = 500 } = req.query;
  const kindWanted = TIMELINE_KINDS.includes(kind) ? kind : '';

  // ၁) အိမ်ခြံမြေစာရင်း (timeline ရှိသော အိမ်ခြံမြေများ ရွေးရန် + အကျဉ်း)
  const pWhere = ['1=1'];
  const pParams = [];
  if (q) { pWhere.push(`(p.title ILIKE $${pParams.length+1} OR p.code ILIKE $${pParams.length+1} OR p.township ILIKE $${pParams.length+1})`); pParams.push(`%${q}%`); }
  const propRows = await query(
    `SELECT p.id, p.code, p.title, p.type, p.status, p.purpose, p.currency, p.price, p.township, p.region,
       p.entry_date, p.updated_at, p.views,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.property_id = p.id AND t.status='completed') AS deals,
       (SELECT COUNT(*)::int FROM property_history h WHERE h.property_id = p.id) AS changes,
       (SELECT COUNT(*)::int FROM ads a WHERE a.property_id = p.id) AS ad_count
     FROM properties p WHERE ${pWhere.join(' AND ')} ORDER BY p.updated_at DESC`,
    pParams
  );

  // ၂) property_history — ပြောင်းလဲမှုတိုင်း (ဈေး/အခြေအနေ/ခေါင်းစဉ် ...)
  let hWhere = '1=1';
  const hParams = [];
  if (property_id) { hWhere = `ph.property_id = $1`; hParams.push(parseInt(property_id, 10)); }
  const histRows = await query(
    `SELECT ph.*, p.code, p.title, p.township, p.region
     FROM property_history ph LEFT JOIN properties p ON p.id = ph.property_id
     WHERE ${hWhere} ORDER BY ph.changed_at DESC LIMIT $${hParams.length + 1}`,
    [...hParams, parseInt(limit, 10) || 500]
  );

  // ၃) transactions — အရောင်း/ငှား ဖြစ်ရပ်များ
  let tWhere = "t.status = 'completed'";
  const tParams = [];
  if (property_id) { tWhere += ` AND t.property_id = $${tParams.length + 1}`; tParams.push(parseInt(property_id, 10)); }
  const txnRows = await query(
    `SELECT t.id, t.property_id, t.kind, t.deal_date, t.price, t.currency, t.commission, t.notes,
       p.code, p.title, p.township, p.region, c.name AS client_name
     FROM transactions t
     LEFT JOIN properties p ON p.id = t.property_id
     LEFT JOIN clients c ON c.id = t.client_id
     WHERE ${tWhere} ORDER BY t.deal_date DESC NULLS LAST, t.id DESC`,
    tParams
  );

  // ၄) ads — ကြော်ငြာဈေးနှုန်းသမိုင်း (ဈေးပြောင်းလဲမှု နောက်တစ်မျိုး)
  let aWhere = '1=1';
  const aParams = [];
  if (property_id) { aWhere = `a.property_id = $1`; aParams.push(parseInt(property_id, 10)); }
  const adRows = await query(
    `SELECT a.id, a.property_id, a.ad_id, a.ad_website, a.agent_name, a.ad_date, a.price, a.currency, a.status,
       p.code, p.title, p.township, p.region
     FROM ads a LEFT JOIN properties p ON p.id = a.property_id
     WHERE ${aWhere} ORDER BY a.ad_date DESC NULLS LAST, a.id DESC`,
    aParams
  );

  // ၅) ဖြစ်ရပ်အားလုံးကို ရက်စွဲအလိုက် ပေါင်းစည်း
  // event: { date, kind, detail, by, code, title }
  // kind: entry(Data သွင်း) | change(ပြင်ဆင်) | deal(ရောင်း/ငှား) | ad(ကြော်ငြာ)
  const events = [];
  const props = {};
  for (const p of propRows.rows) props[p.id] = p;

  // entry events — Data သွင်းသည့်နေ့ (entry_date) မရှိလျှင် created_at မသုံးနိုင်သောကြောင့် updated_at ဖြင့် ခန့်မှန်း
  // property_id ရွေးထားလျှင် ထိုအိမ်ခြံမြေတစ်ခုတည်း၏ entry event သာ ထည့်သည် (ကျန်စာရင်းများ၏ entry များ မရောမဝင်ရန်)
  const entryProps = property_id
    ? propRows.rows.filter((p) => p.id === parseInt(property_id, 10))
    : propRows.rows;
  for (const p of entryProps) {
    const day = p.entry_date || p.updated_at || null;
    if (day) {
      events.push({
        date: day, kind: 'entry', code: p.code, title: p.title,
        detail: 'စာရင်းအသစ် ထည့်သွင်း', by: '—', property_id: p.id, township: p.township, region: p.region,
      });
    }
  }
  for (const h of histRows.rows) {
    const label = FIELD_LABELS[h.field] || h.field;
    const oldV = formatChangeValue(h.field, h.old_value);
    const newV = formatChangeValue(h.field, h.new_value);
    events.push({
      date: h.changed_at, kind: 'change', code: h.code, title: h.title,
      detail: `${label}: ${oldV} → ${newV}`, by: h.username || '—',
      property_id: h.property_id, township: h.township, region: h.region, field: h.field,
    });
  }
  for (const t of txnRows.rows) {
    events.push({
      date: t.deal_date, kind: 'deal', code: t.code, title: t.title,
      detail: `${t.kind === 'sale' ? '🟢 ရောင်းချမှု' : '🔵 ငှားရမ်းမှု'} — ${t.price != null ? Number(t.price).toLocaleString() + ' ' + (t.currency || 'MMK') : ''}${t.client_name ? ` (${t.client_name})` : ''}`,
      by: '—', property_id: t.property_id, township: t.township, region: t.region, kind2: t.kind, price: t.price, currency: t.currency, client: t.client_name,
    });
  }
  for (const a of adRows.rows) {
    events.push({
      date: a.ad_date, kind: 'ad', code: a.code, title: a.title,
      detail: `📣 ကြော်ငြာ (${a.ad_website || '—'}${a.ad_id ? ' · ' + a.ad_id : ''}) — ${a.price != null ? Number(a.price).toLocaleString() + ' ' + (a.currency || 'MMK') : 'ဈေးမဖော်ပြ'}${a.agent_name ? ` · ${a.agent_name}` : ''}`,
      by: a.agent_name || '—', property_id: a.property_id, township: a.township, region: a.region,
      website: a.ad_website, ad_id: a.ad_id, price: a.price, currency: a.currency,
    });
  }

  // date string → sortable timestamp (entry_date က YYYY-MM-DD၊ ကျန် က full timestamp)
  const ts = (e) => {
    const d = new Date(e.date);
    return Number.isNaN(d.getTime()) ? 0 : d.getTime();
  };
  events.sort((a, b) => ts(b) - ts(a));

  // အမျိုးအစား အလိုက် အရေအတွက် — စစ်ထုတ်မီ အားလုံးအပေါ် (ကတ်များ သုည မဖြစ်စေရ)
  const counts = { entry: 0, change: 0, deal: 0, ad: 0, total: events.length };
  for (const e of events) if (e.kind in counts) counts[e.kind] += 1;
  const shown = kindWanted ? events.filter((e) => e.kind === kindWanted) : events;

  res.json({
    properties: propRows.rows.map((p) => ({
      id: p.id, code: p.code, title: p.title, type: p.type, status: p.status,
      township: p.township, region: p.region, price: p.price, currency: p.currency,
      entry_date: p.entry_date ? fmtYmd(p.entry_date) : '', updated_at: p.updated_at ? fmtYmd(p.updated_at) : '',
      deals: p.deals, changes: p.changes, ad_count: p.ad_count, views: p.views,
    })),
    events: shown.slice(0, parseInt(limit, 10) || 500),
    counts,
  });
});

// ---------------- TRANSACTION LOG (JSON for tab) ----------------
router.get('/export-data', rateLimit({ windowMs: 60 * 1000, max: 10 }), async (req, res) => {
  const { from, to, kind } = req.query;
  const rows = await fetchReportRows(from, to, kind);
  res.json({ items: rows.map((r) => ({
    ...r,
    deal_date: r.deal_date ? fmtYmd(r.deal_date) : '',
  })) });
});

// ---------------- REPORT EXPORT (Excel) ----------------
// tab: transactions | properties | agents | clients | ads
async function fetchTabRows(tab, req) {
  const { from, to, kind } = req.query;
  if (tab === 'properties') {
    const { q, type, status, purpose, region, township, agent } = req.query;
    const where = ['p.is_active = true'];
    const params = [];
    if (q) { where.push(`(p.title ILIKE $${params.length+1} OR p.code ILIKE $${params.length+1} OR p.township ILIKE $${params.length+1})`); params.push(`%${q}%`); }
    if (type) { where.push(`p.type = $${params.length+1}`); params.push(type); }
    if (status) { where.push(`p.status = $${params.length+1}`); params.push(status); }
    if (purpose) { where.push(`p.purpose = $${params.length+1}`); params.push(purpose); }
    if (region) { where.push(`p.region ILIKE $${params.length+1}`); params.push(`%${region}%`); }
    if (township) { where.push(`p.township ILIKE $${params.length+1}`); params.push(`%${township}%`); }
    if (agent) { where.push(`p.agent_name ILIKE $${params.length+1}`); params.push(`%${agent}%`); }
    const rows = await query(
      `SELECT p.code, p.title, p.type, p.status, p.purpose, p.currency, p.price, p.rent_price,
         p.area_value, p.area_unit, p.dim_length, p.dim_width, p.polygon_area_acres,
         p.township, p.region, p.agent_name, p.entry_date, p.updated_at, p.views,
         (SELECT COUNT(*)::int FROM transactions t WHERE t.property_id = p.id AND t.status='completed') AS deals,
         (SELECT COUNT(*)::int FROM property_media m WHERE m.property_id = p.id) AS media_count
       FROM properties p WHERE ${where.join(' AND ')} ORDER BY p.updated_at DESC`, params);
    return rows.rows.map((r) => ({
      code: r.code, title: r.title, type: r.type, status: r.status, purpose: r.purpose, currency: r.currency,
      price: r.price, rent_price: r.rent_price,
      // ဧရိယာ — စာရင်းသွင်းတုန်း တန်ဖိုးအတိုင်း (40×60 ပေ · 2,400 စတုရန်းပေ · 0.5 ဧက)
      // (ယခင် area_value + area_unit raw key 'sqft' ဖြင့် ပြခဲ့သည် — ပြောင်းလဲတွက်ချက်ခြင်း မလုပ်ပါ)
      'ဧရိယာ': areaDisplay(r, ''),
      township: r.township, region: r.region, agent_name: r.agent_name,
      entry_date: r.entry_date ? fmtYmd(r.entry_date) : '', updated_at: r.updated_at ? fmtYmd(r.updated_at) : '',
      views: r.views, deals: r.deals, media_count: r.media_count,
    }));
  }
  if (tab === 'agents') {
    const rows = await query(
      `SELECT COALESCE(NULLIF(a.name,''), '(မသတ်မှတ်ရသေး)') AS name, COALESCE(NULLIF(a.phone,''), '') AS phone,
         (SELECT COUNT(*)::int FROM properties p2 WHERE p2.is_active=true AND p2.agent_name = a.name) AS listings,
         COUNT(DISTINCT t.id) FILTER (WHERE t.status='completed') AS deals,
         COUNT(DISTINCT t.id) FILTER (WHERE t.status='completed' AND t.kind='sale') AS sales,
         COUNT(DISTINCT t.id) FILTER (WHERE t.status='completed' AND t.kind='rent') AS rentals,
         COALESCE(SUM(t.price) FILTER (WHERE t.status='completed'), 0) AS revenue,
         COALESCE(SUM(t.commission) FILTER (WHERE t.status='completed'), 0) AS commission,
         (SELECT COUNT(*)::int FROM ads ad WHERE ad.agent_name = a.name) AS ads
       FROM agents a LEFT JOIN transactions t ON t.agent_name = a.name
       GROUP BY a.id ORDER BY deals DESC, revenue DESC`);
    return rows.rows;
  }
  if (tab === 'clients') {
    const rows = await query(
      `SELECT c.name, c.phone, c.type, c.lead_source AS source, c.status,
         COUNT(DISTINCT t.id) FILTER (WHERE t.status='completed') AS deals,
         COALESCE(SUM(t.price) FILTER (WHERE t.status='completed'), 0) AS revenue,
         (SELECT COUNT(*)::int FROM follow_ups f WHERE f.client_id = c.id AND f.status='pending') AS pending_followups,
         (SELECT COUNT(*)::int FROM follow_ups f2 WHERE f2.client_id = c.id AND f2.status='pending' AND f2.due_date < CURRENT_DATE) AS overdue_followups
       FROM clients c LEFT JOIN transactions t ON t.client_id = c.id
       WHERE c.is_active = true GROUP BY c.id ORDER BY deals DESC, revenue DESC LIMIT 100`);
    return rows.rows;
  }
  if (tab === 'ads') {
    const rows = await query(
      `SELECT COALESCE(NULLIF(ad_website,''), '(မသတ်မှတ်ရသေး)') AS website,
         COUNT(*)::int AS ads, COUNT(*) FILTER (WHERE status='active')::int AS active_ads,
         COUNT(*) FILTER (WHERE status='superseded')::int AS superseded_ads,
         MIN(ad_date) AS first_date, MAX(ad_date) AS last_date,
         COALESCE(AVG(price) FILTER (WHERE price IS NOT NULL), 0) AS avg_price,
         MAX(price) FILTER (WHERE price IS NOT NULL) AS max_price,
         COUNT(DISTINCT property_id)::int AS properties
       FROM ads GROUP BY 1 ORDER BY ads DESC`);
    return rows.rows.map((r) => ({
      website: r.website, ads: r.ads, active_ads: r.active_ads, superseded_ads: r.superseded_ads,
      first_date: r.first_date ? fmtYmd(r.first_date) : '', last_date: r.last_date ? fmtYmd(r.last_date) : '',
      avg_price: r.avg_price, max_price: r.max_price, properties: r.properties,
    }));
  }
  // default — transactions
  return fetchReportRows(from, to, kind);
}

// Timeline rows for export — flatten events to [code, title, date, kind, detail, by]
async function fetchTimelineRows(req) {
  const { property_id } = req.query;
  let hWhere = '1=1', tWhere = "t.status = 'completed'", aWhere = '1=1';
  const hParams = [], tParams = [], aParams = [];
  if (property_id) {
    const pid = parseInt(property_id, 10);
    hWhere = 'ph.property_id = $1'; hParams.push(pid);
    tWhere += ` AND t.property_id = $1`; tParams.push(pid);
    aWhere = 'a.property_id = $1'; aParams.push(pid);
  }
  const [histRows, txnRows, adRows] = await Promise.all([
    query(`SELECT ph.*, p.code, p.title, p.township, p.region FROM property_history ph LEFT JOIN properties p ON p.id = ph.property_id WHERE ${hWhere} ORDER BY ph.changed_at ASC`, hParams),
    query(`SELECT t.*, p.code, p.title, p.township, p.region, c.name AS client_name FROM transactions t LEFT JOIN properties p ON p.id = t.property_id LEFT JOIN clients c ON c.id = t.client_id WHERE ${tWhere} ORDER BY t.deal_date ASC`, tParams),
    query(`SELECT a.*, p.code, p.title, p.township, p.region FROM ads a LEFT JOIN properties p ON p.id = a.property_id WHERE ${aWhere} ORDER BY a.ad_date ASC`, aParams),
  ]);

  const out = [];
  if (!property_id) {
    const propRows = await query(`SELECT id, code, title, township, region, entry_date, updated_at FROM properties WHERE is_active = true`);
    for (const p of propRows.rows) {
      const day = p.entry_date || p.updated_at;
      if (day) out.push({ code: p.code, title: p.title, date: fmtYmd(day), kind: 'Data သွင်း', detail: 'စာရင်းအသစ် ထည့်သွင်း', by: '' });
    }
  } else {
    const p = await q1(`SELECT code, title, entry_date, updated_at FROM properties WHERE id = $1`, [parseInt(property_id, 10)]);
    if (p) {
      const day = p.entry_date || p.updated_at;
      if (day) out.push({ code: p.code, title: p.title, date: fmtYmd(day), kind: 'Data သွင်း', detail: 'စာရင်းအသစ် ထည့်သွင်း', by: '' });
    }
  }
  for (const h of histRows.rows) {
    out.push({
      code: h.code, title: h.title, date: h.changed_at ? fmtYmd(h.changed_at) : '',
      kind: 'ပြင်ဆင်', detail: `${FIELD_LABELS[h.field] || h.field}: ${formatChangeValue(h.field, h.old_value)} → ${formatChangeValue(h.field, h.new_value)}`, by: h.username || '',
    });
  }
  for (const t of txnRows.rows) {
    out.push({
      code: t.code, title: t.title, date: t.deal_date ? fmtYmd(t.deal_date) : '',
      kind: t.kind === 'sale' ? 'ရောင်း' : 'ငှား',
      detail: `${t.kind === 'sale' ? 'ရောင်းချမှု' : 'ငှားရမ်းမှု'}${t.price != null ? ' — ' + Number(t.price).toLocaleString() + ' ' + (t.currency || 'MMK') : ''}${t.client_name ? ` (${t.client_name})` : ''}`, by: '',
    });
  }
  for (const a of adRows.rows) {
    out.push({
      code: a.code, title: a.title, date: a.ad_date ? fmtYmd(a.ad_date) : '',
      kind: 'ကြော်ငြာ',
      detail: `${a.ad_website || '—'}${a.ad_id ? ' · ' + a.ad_id : ''} — ${a.price != null ? Number(a.price).toLocaleString() + ' ' + (a.currency || 'MMK') : 'ဈေးမဖော်ပြ'}`, by: a.agent_name || '',
    });
  }
  out.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
  return out;
}

router.get('/export', async (req, res) => {
  const { tab = 'transactions' } = req.query;
  // ⏱️ `data` = DB မှ export row များ ဆွဲချိန် (Server-Timing)
  const td = performance.now();
  let rows;
  if (tab === 'timeline') rows = await fetchTimelineRows(req);
  else rows = await fetchTabRows(tab, req);
  addPhase('data', performance.now() - td);
  const sheetNames = { transactions: 'Transactions', properties: 'Properties', agents: 'Agents', clients: 'Clients', ads: 'Ads', timeline: 'Timeline' };
  // disk ပေါ် ရေးပြီး stream ပို့သည် — xlsx buffer ကို RAM ထဲ မစု (ပို့ပြီးချင်း ဖျက်သည်)
  const xlsxPath = await xlsxFile({ sheets: [{ name: sheetNames[tab] || 'Report', rows }] });
  await streamFileAndDelete(res, xlsxPath, { filename: `report_${tab}_${Date.now()}.xlsx`, contentType: XLSX_MIME });
});

// ---------------- REPORT EXPORT (PDF) ----------------
// PDF build ကို download ရော email ရော နှစ်နေရာမှာ သုံးရန် ခွဲထုတ်
const TYPE_LABELS = { house: 'အိမ်', land: 'မြေ', condo: 'ကွန်ဒို', farm: 'လယ်ယာ', shop: 'ဆိုင်', office: 'ရုံး' };
const STATUS_LABELS = { available: 'ရောင်းရန်', sold: 'ရောင်းပြီး', rented: 'ငှားပြီး', withdrawn: 'ပြန်ရုတ်' };
const PURPOSE_LABELS = { sale: 'ရောင်း', rent: 'ငှား', both: 'နှစ်မျိုး' };

async function buildReportPdf(req, from, to, kind, tab = 'transactions', pageSrc = {}) {
  // ⏱️ `data` = DB မှ export row များ ဆွဲချိန် (Server-Timing)
  const td = performance.now();
  const rows = tab === 'timeline' ? await fetchTimelineRows(req) : await fetchTabRows(tab, req);
  addPhase('data', performance.now() - td);

  const period = from || to
    ? `${from ? 'မှ ' + from : ''} ${to ? 'ထိ ' + to : ''}`.trim()
    : 'အားလုံး';

  const sum = (f) => rows.reduce((a, r) => a + (Number(r[f]) || 0), 0);
  const titles = {
    transactions: 'အရောင်း/ငှား အစီရင်ခံစာ',
    properties: 'အိမ်ခြံမြေ စာရင်း အစီရင်ခံစာ',
    agents: 'အကျိုးဆောင် စွမ်းဆောင်ရည် အစီရင်ခံစာ',
    clients: 'Client CRM အစီရင်ခံစာ',
    ads: 'ကြော်ငြာ/ဈေးကွက် အစီရင်ခံစာ',
    timeline: 'အိမ်ခြံမြေ Timeline အစီရင်ခံစာ',
  };

  let columns = [];
  let pdfRows = rows;
  let totals = [];

  if (tab === 'properties') {
    columns = [
      { header: 'ကုဒ်', width: 52, key: 'code' },
      { header: 'ခေါင်းစဉ်', width: 90, key: 'title' },
      { header: 'အမျိုးအစား', width: 50, key: 'type', align: 'center' },
      { header: 'အခြေအနေ', width: 50, key: 'status', align: 'center' },
      { header: 'မြို့နယ်', width: 52, key: 'township' },
      { header: 'ဧရိယာ', width: 62, key: 'area' },
      { header: 'ဈေးနှုန်း', width: 64, key: 'price', money: true, align: 'right' },
      { header: 'အကျိုးဆောင်', width: 64, key: 'agent_name' },
      { header: 'Data သွင်းနေ့', width: 56, key: 'entry_date', align: 'center' },
      { header: 'Last Update', width: 56, key: 'updated_at', align: 'center' },
      { header: 'အရောင်း/အဝယ်', width: 44, key: 'deals', align: 'center' },
    ];
    pdfRows = rows.map((r) => ({
      ...r,
      type: TYPE_LABELS[r.type] || r.type || '—',
      status: STATUS_LABELS[r.status] || r.status || '—',
      area: r['ဧရိယာ'] || areaDisplay(r, '—'),
      price: r.price ?? '',
    }));
    totals = [{ col: 0, label: `စုစုပေါင်း ${rows.length} ခု` }];
  } else if (tab === 'agents') {
    columns = [
      { header: 'အကျိုးဆောင်', width: 90, key: 'name' },
      { header: 'ဖုန်း', width: 70, key: 'phone' },
      { header: 'စာရင်း', width: 44, key: 'listings', align: 'center' },
      { header: 'အရောင်း', width: 48, key: 'sales', align: 'center' },
      { header: 'ငှား', width: 44, key: 'rentals', align: 'center' },
      { header: 'ကြိမ်ရေ', width: 48, key: 'deals', align: 'center' },
      { header: 'ဝင်ငွေ', width: 74, key: 'revenue', money: true, align: 'right' },
      { header: 'ကော်မရှင်', width: 66, key: 'commission', money: true, align: 'right' },
      { header: 'ကြော်ငြာ', width: 44, key: 'ads', align: 'center' },
    ];
    totals = [
      { col: 0, label: `အကျိုးဆောင် ${rows.length} ဦး` },
      { col: 5, label: `${sum('deals')} ကြိမ်` },
      { col: 6, label: sum('revenue').toLocaleString() },
      { col: 7, label: sum('commission').toLocaleString() },
    ];
  } else if (tab === 'clients') {
    columns = [
      { header: 'အမည်', width: 90, key: 'name' },
      { header: 'ဖုန်း', width: 72, key: 'phone' },
      { header: 'အမျိုးအစား', width: 52, key: 'type' },
      { header: 'လာရင်း', width: 52, key: 'source' },
      { header: 'ကြိမ်ရေ', width: 48, key: 'deals', align: 'center' },
      { header: 'ဝင်ငွေ', width: 76, key: 'revenue', money: true, align: 'right' },
      { header: 'Follow-up', width: 54, key: 'pending_followups', align: 'center' },
      { header: 'ကျော်လွန်', width: 50, key: 'overdue_followups', align: 'center' },
    ];
    totals = [
      { col: 0, label: `Client ${rows.length} ဦး` },
      { col: 4, label: `${sum('deals')} ကြိမ်` },
      { col: 5, label: sum('revenue').toLocaleString() },
    ];
  } else if (tab === 'ads') {
    columns = [
      { header: 'Website', width: 100, key: 'website' },
      { header: 'ကြော်ငြာ', width: 48, key: 'ads', align: 'center' },
      { header: 'Active', width: 48, key: 'active_ads', align: 'center' },
      { header: 'အိမ်ခြံမြေ', width: 52, key: 'properties', align: 'center' },
      { header: 'စတင်ရက်', width: 56, key: 'first_date', align: 'center' },
      { header: 'နောက်ဆုံး', width: 56, key: 'last_date', align: 'center' },
      { header: 'ပျမ်းမျှဈေး', width: 70, key: 'avg_price', money: true, align: 'right' },
      { header: 'အမြင့်ဆုံး', width: 70, key: 'max_price', money: true, align: 'right' },
    ];
    totals = [{ col: 0, label: `Website ${rows.length} ခု` }, { col: 1, label: `${sum('ads')} ခု` }];
  } else if (tab === 'timeline') {
    columns = [
      { header: 'ရက်', width: 56, key: 'date', align: 'center' },
      { header: 'ကုဒ်', width: 56, key: 'code' },
      { header: 'ခေါင်းစဉ်', width: 88, key: 'title' },
      { header: 'အမျိုးအစား', width: 64, key: 'kind', align: 'center' },
      { header: 'အသေးစိတ်', width: 160, key: 'detail' },
      { header: 'ပြုလုပ်သူ', width: 64, key: 'by' },
    ];
    totals = [{ col: 0, label: `ဖြစ်ရပ် ${rows.length} ခု` }];
  } else {
    columns = [
      { header: 'စဉ်', width: 28, key: 'id', align: 'center' },
      { header: 'ရက်', width: 54, key: 'deal_date', date: true },
      { header: 'အမျိုးအစား', width: 48, key: 'kind', align: 'center' },
      { header: 'ကုဒ်', width: 54, key: 'code' },
      { header: 'ခေါင်းစဉ်', width: 88, key: 'title' },
      { header: 'မြို့နယ်', width: 56, key: 'township' },
      { header: 'Client', width: 54, key: 'client' },
      { header: 'ငွေပမာဏ', width: 72, key: 'price', money: true, align: 'right' },
      { header: 'ကော်မရှင်', width: 48, key: 'commission', money: true, align: 'right' },
    ];
    pdfRows = rows.map((r) => ({ ...r, kind: r.kind === 'sale' ? 'ရောင်း' : 'ငှား' }));
    totals = [
      { col: 0, label: `စုစုပေါင်း ${rows.length} ကြိမ်` },
      { col: 7, label: `${sum('price').toLocaleString()} ${rows[0]?.currency || 'MMK'}` },
      { col: 8, label: sum('commission').toLocaleString() },
    ];
  }

  // branding (ကုမ္ပဏီ/logo/ငွေယူနစ်) ကို buildBrandedPdfFile က query တစ်ခုတည်းဖြင့် ဆွဲပေးသည်
  // PDF ကို disk ပေါ်သို့ တိုက်ရိုက် ရေးသည် — RAM ထဲ buffer မစု (caller က ဖျက်ရမည်)
  const pdfPath = await buildBrandedPdfFile({
    ...pdfPageOptions(pageSrc), // ?format=Legal&landscape=1 — မပေးလျှင် A4 · Portrait
    title: titles[tab] || 'အစီရင်ခံစာ',
    subtitle: `ကာလ: ${period}`,
    user: req.user.full_name,
    generatedAt: new Date(),
    columns,
    rows: pdfRows,
    totals,
  });

  return { path: pdfPath, rows, period };
}

router.get('/export/pdf', rateLimit({ windowMs: 60 * 1000, max: 5 }), async (req, res) => {
  const { from, to, kind, tab = 'transactions' } = req.query;
  const { path: pdfPath } = await buildReportPdf(req, from, to, kind, tab, req.query);
  // disk မှ stream ပို့ပြီး ပို့ပြီးချင်း ဖျက်သည် (client ကြားဖြတ်ရပ်လည်း ဖျက်သည်)
  await streamFileAndDelete(res, pdfPath, { filename: `report_${tab}_${Date.now()}.pdf`, contentType: 'application/pdf' });
});

// ---------------- REPORT EMAIL (monthly report → email) ----------------
router.post('/email', rateLimit({ windowMs: 60 * 1000, max: 5 }), async (req, res) => {
  const { from, to: toParam, kind, recipient, tab = 'transactions' } = req.body || {};
  const cfg = await getSmtpConfig();
  if (!cfg) return res.status(400).json({ error: 'SMTP မဖွင့်ရသေးပါ — Administration → ဆက်တင်မှ အီးမေးလ် ဖွင့်ပါ' });
  const to = String(recipient || toParam || '').trim() || cfg.auth.user;
  if (!to) return res.status(400).json({ error: 'လက်ခံမည့် email ထည့်ပါ' });

  const { path: pdfPath, rows, period } = await buildReportPdf(req, from, toParam, kind, tab, req.body || {});
  const company = (await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်';
  const sum = (f) => rows.reduce((a, r) => a + (Number(r[f]) || 0), 0);
  try {
    await sendMail(cfg, {
      to,
      subject: `📊 အစီရင်ခံစာ — ${company} (${period})`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
        <div style="background:#14532d;color:#fff;padding:16px 22px"><b>📊 ${escapeHtml(company)} — အစီရင်ခံစာ</b></div>
        <div style="padding:20px">
          <p style="margin-top:0">ကာလ: <b>${escapeHtml(period)}</b></p>
          <p>အရောင်း/ငှား အကြိမ်ရေ: <b>${rows.length}</b> · စုစုပေါင်း: <b>${sum('price').toLocaleString()} ${rows[0]?.currency || 'MMK'}</b> · ကော်မရှင်: <b>${sum('commission').toLocaleString()}</b></p>
          <p>အသေးစိတ် အစီရင်ခံစာကို PDF ဖိုင်တွဲ (attachment) တွင် ပူးတွဲထားပါသည်။</p>
        </div>
        <div style="background:#f8fafc;padding:10px 22px;color:#64748b;font-size:12px">${escapeHtml(req.user.full_name || req.user.username)} မှ ${new Date().toLocaleString()} တွင် ပို့လိုက်ပါသည်။</div>
      </div>`,
      // content (buffer) မဟုတ်တော့ဘဲ path — nodemailer က disk မှ တိုက်ရိုက် stream ဖတ်သည်
      attachments: [{ filename: `report_${Date.now()}.pdf`, path: pdfPath }],
    });
    res.json({ ok: true, message: `အစီရင်ခံစာ PDF ကို ${to} သို့ ပို့ပြီးပါပြီ` });
  } catch (e) {
    res.status(400).json({ error: `Email ပို့၍မရပါ: ${e.message}` });
  } finally {
    safeUnlink(pdfPath); // ပို့ပြီး/ကျပြီးချင်း temp PDF ကို ဖျက်သည်
  }
});

export default router;
