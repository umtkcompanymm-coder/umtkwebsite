// ============================================================
//  📊 Report / dashboard queries — R13 (2026-12-01 · `routes/reports.js` မှ ရွှေ့)
// ------------------------------------------------------------
//  ဘာကြောင့် route ထဲ မ ထားတော့ဘဲ `lib/` ထဲ ထားသည် —
//   ① HTTP/DB မလိုဘဲ **pure function** အနေဖြင့် စမ်းနိုင် (parameter index မှားလျှင်
//      `$3` ရှိပါလျက် param ၂ ခုသာ ပို့ခြင်းကဲ့သို့ အမှားကို unit test က ဖမ်းသည်)
//   ② route က thin ဖြစ် ⇒ ပြင်ရ လွယ် · export/PDF ကဲ့သို့ အခြား နေရာမှ ပြန်သုံးနိုင်
//  ⚠️ SQL စာသားများကို **အတိအကျ** ရွှေ့သည် — logic/column/default မ ပြောင်းရ။
// ============================================================

// ---------------- DASHBOARD SUMMARY (params မလို) ----------------
export const SUMMARY_SQL = {
  properties: `SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status='available')::int AS available,
        COUNT(*) FILTER (WHERE status='sold')::int AS sold,
        COUNT(*) FILTER (WHERE status='rented')::int AS rented,
        COUNT(*) FILTER (WHERE status='withdrawn')::int AS withdrawn,
        COALESCE(SUM(CASE WHEN status='available' THEN COALESCE(price,0) END),0) AS inventory_value
        FROM properties WHERE is_active = true`,
  typeDistribution: `SELECT type, COUNT(*)::int AS n FROM properties WHERE is_active=true GROUP BY type ORDER BY n DESC`,
  statusDistribution: `SELECT status, COUNT(*)::int AS n FROM properties WHERE is_active=true GROUP BY status`,
  purposeDistribution: `SELECT purpose, COUNT(*)::int AS n FROM properties WHERE is_active=true GROUP BY purpose`,
  clients: `SELECT COUNT(*)::int AS total FROM clients WHERE is_active=true`,
  followUps: `SELECT COUNT(*)::int AS pending,
           COUNT(*) FILTER (WHERE due_date < CURRENT_DATE AND status='pending')::int AS overdue
        FROM follow_ups WHERE status='pending'`,
  revenue: `SELECT
         COALESCE(SUM(CASE WHEN kind='sale' AND status='completed' THEN COALESCE(price,0) END),0) AS sale_revenue,
         COALESCE(SUM(CASE WHEN kind='rent' AND status='completed' THEN COALESCE(price,0) END),0) AS rent_revenue,
         COALESCE(SUM(commission),0) AS total_commission,
         COUNT(*) FILTER (WHERE status='completed')::int AS deals_completed
        FROM transactions`,
  recentTransactions: `SELECT t.*, p.title AS property_title, c.name AS client_name,
                  (SELECT '/uploads/photo/' || m.filename FROM client_media m
                    WHERE m.client_id = c.id AND m.kind = 'photo' ORDER BY m.id DESC LIMIT 1) AS client_photo
           FROM transactions t
           LEFT JOIN properties p ON p.id=t.property_id
           LEFT JOIN clients c ON c.id=t.client_id
           ORDER BY t.created_at DESC LIMIT 8`,
};

// ---------------- TIME SERIES ----------------
/** granularity → TO_CHAR format (`day` | `year` | default `month`) */
export function timelineFormat(granularity) {
  return granularity === 'day' ? 'YYYY-MM-DD' : granularity === 'year' ? 'YYYY' : 'YYYY-MM';
}

/**
 * @param {{granularity?: 'day'|'month'|'year', from?: string, to?: string}} opts
 * @returns {{sql: string, params: (string|null)[], granularity: string}}
 */
export function timelineQuery({ granularity = 'month', from, to } = {}) {
  const g = timelineFormat(granularity);
  return {
    sql: `SELECT TO_CHAR(deal_date, $1) AS period,
       COUNT(*) FILTER (WHERE kind='sale')::int AS sale_count,
       COUNT(*) FILTER (WHERE kind='rent')::int AS rent_count,
       COALESCE(SUM(CASE WHEN kind='sale' THEN COALESCE(price,0) END),0) AS sale_amount,
       COALESCE(SUM(CASE WHEN kind='rent' THEN COALESCE(price,0) END),0) AS rent_amount,
       COALESCE(SUM(commission),0) AS commission
     FROM transactions
     WHERE status='completed' AND deal_date IS NOT NULL
       AND ($2::date IS NULL OR deal_date >= $2::date)
       AND ($3::date IS NULL OR deal_date <= $3::date)
     GROUP BY TO_CHAR(deal_date, $1)
     ORDER BY period`,
    params: [g, from || null, to || null],
    granularity: g,
  };
}

// ---------------- BREAKDOWNS (params မလို) ----------------
export const BREAKDOWN_SQL = {
  byTownship: `SELECT COALESCE(NULLIF(township,''),'(unknown)') AS label, COUNT(*)::int AS n,
         COALESCE(SUM(CASE WHEN status='available' THEN COALESCE(price,0) END),0) AS value
       FROM properties WHERE is_active=true GROUP BY 1 ORDER BY n DESC`,
  byOwner: `SELECT COALESCE(NULLIF(owner_name,''),'(no owner)') AS label, COUNT(*)::int AS n
       FROM properties WHERE is_active=true GROUP BY 1 ORDER BY n DESC LIMIT 10`,
  topProperties: `SELECT p.id, p.code, p.title, p.township, p.ward_village, p.type,
         (SELECT COUNT(*)::int FROM transactions t WHERE t.property_id=p.id) AS deals,
         p.views,
         COALESCE(SUM(CASE WHEN t.status='completed' THEN t.price END),0) AS realized_value
       FROM properties p LEFT JOIN transactions t ON t.property_id = p.id
       WHERE p.is_active=true
       GROUP BY p.id ORDER BY deals DESC, views DESC LIMIT 10`,
  mediaStats: `SELECT (SELECT COUNT(*)::int FROM property_media) AS media_files,
         (SELECT COUNT(*)::int FROM property_media WHERE kind='photo') AS photos,
         (SELECT COUNT(*)::int FROM property_media WHERE kind='video') AS videos,
         (SELECT COUNT(*)::int FROM property_media WHERE kind='document') AS documents`,
};

// ---------------- SHARED EXPORT DATASET (Excel + PDF) ----------------
/**
 * @param {{from?: string, to?: string, kind?: string}} opts
 * @returns {{sql: string, params: string[]}}
 */
export function reportRowsQuery({ from, to, kind } = {}) {
  const where = ["t.status = 'completed'"];
  const params = [];
  if (from) { where.push(`t.deal_date >= $${params.length + 1}`); params.push(from); }
  if (to) { where.push(`t.deal_date <= $${params.length + 1}`); params.push(to); }
  if (kind) { where.push(`t.kind = $${params.length + 1}`); params.push(kind); }

  return {
    sql: `SELECT t.id, t.kind, t.deal_date, p.code, p.title, p.type, p.township, p.region, c.name AS client,
       t.price, t.currency, t.commission, t.commission_pct, t.status, t.notes
     FROM transactions t
     LEFT JOIN properties p ON p.id = t.property_id
     LEFT JOIN clients c ON c.id = t.client_id
     WHERE ${where.join(' AND ')} ORDER BY t.deal_date`,
    params,
  };
}

// ---------------- SALES BY LOCATION (drill-down line chart) ----------------
/**
 * scope = region → region တစ်ခုအတွင်း township လိုက် · scope = ALL → region လိုက်
 * source = transactions | market | all (transactions + sales_stats) · granularity = month | year
 *
 * ⚠️ branch တစ်ခုချင်းစီအတွက် **params အစီအစဉ် မတူ** (ရင်းမြစ်နှင့် ကိုက်ညီရန်) —
 * ဤ function သည် ထို အစီအစဉ်ကို တစ်နေရာတည်းတွင် ထိန်းသည်။
 *
 * @param {{region?: string, from?: string, to?: string, source?: 'transactions'|'market'|'all', granularity?: 'month'|'year'}} opts
 * @returns {{sql: string, params: (string|null)[], scope: string, granularity: 'month'|'year', source: string}}
 */
export function regionTrendQuery({ region, from, to, source = 'transactions', granularity } = {}) {
  const isAll = !region || region === 'ALL';
  const isYear = granularity === 'year';
  const g = isYear ? 'YYYY' : 'YYYY-MM';
  const groupExpr = isAll
    ? "COALESCE(NULLIF(p.region,''),'(မသိရသေး)')"
    : "COALESCE(NULLIF(p.township,''),'(မသိရသေး)')";
  // ALL mode: မြို့နယ်စာရင်းကို သူ့ဒေသဆီ ပြန်ပေါင်းသည် · ဒေသရွေးထားလျှင် မြို့နယ်လိုက် ပြသည်
  const statLabel = isAll
    ? 'ss.region'
    : "COALESCE(NULLIF(ss.township,''), '(မြို့နယ် မသတ်မှတ်ရသေး)')";
  const labelCol = isAll ? 'region' : 'township';

  let inner;
  let params;

  if (source === 'market') {
    // ဈေးကွက်စာရင်း (sales_stats) သာ — $1 format · $2/$3 ရက်စွဲ · $4 ဒေသ
    params = [g, from || null, to || null];
    let sw = `($2::date IS NULL OR MAKE_DATE(ss.year, ss.month, 1) >= $2::date)
      AND ($3::date IS NULL OR MAKE_DATE(ss.year, ss.month, 1) <= $3::date)`;
    if (!isAll) { params.push(region); sw += ' AND ss.region = $4'; }
    inner = `SELECT TO_CHAR(MAKE_DATE(ss.year, ss.month, 1), $1) AS period,
         ${statLabel} AS ${labelCol},
         ss.count AS cnt, 0 AS sale_count, 0 AS rent_count,
         COALESCE(ss.amount,0) AS amount
       FROM sales_stats ss
       WHERE ${sw}`;
  } else {
    // အရောင်း/ငှား မှတ်တမ်း (transactions) — $1/$2 ရက်စွဲ · $3 format · $4 ဒေသ
    params = [from || null, to || null, g];
    let rw = `t.status='completed' AND t.deal_date IS NOT NULL
      AND ($1::date IS NULL OR t.deal_date >= $1::date)
      AND ($2::date IS NULL OR t.deal_date <= $2::date)`;
    if (!isAll) { params.push(region); rw += ' AND p.region = $4'; }
    const txnSelect = `SELECT TO_CHAR(t.deal_date, $3) AS period,
         ${groupExpr} AS ${labelCol},
         COUNT(*)::int AS cnt,
         COUNT(*) FILTER (WHERE t.kind='sale')::int AS sale_count,
         COUNT(*) FILTER (WHERE t.kind='rent')::int AS rent_count,
         COALESCE(SUM(COALESCE(t.price,0)),0) AS amount
       FROM transactions t LEFT JOIN properties p ON p.id = t.property_id
       WHERE ${rw}
       GROUP BY 1, 2`;
    if (source === 'all') {
      // နှစ်မျိုးပေါင်း — market select ရဲ့ param တွေကို transactions ရဲ့နောက်က နေရာတွေနဲ့ တွဲထည့်သည်
      const d1 = params.length + 1;
      const d2 = params.length + 2; // 4/5 (ALL) သို့မဟုတ် 5/6 (ဒေသရွေး)
      params.push(from || null, to || null);
      let sw = `($${d1}::date IS NULL OR MAKE_DATE(ss.year, ss.month, 1) >= $${d1}::date)
        AND ($${d2}::date IS NULL OR MAKE_DATE(ss.year, ss.month, 1) <= $${d2}::date)`;
      if (!isAll) { params.push(region); sw += ` AND ss.region = $${params.length}`; }
      const marketSelect = `SELECT TO_CHAR(MAKE_DATE(ss.year, ss.month, 1), $3) AS period,
           ${statLabel} AS ${labelCol},
           ss.count AS cnt, 0 AS sale_count, 0 AS rent_count,
           COALESCE(ss.amount,0) AS amount
         FROM sales_stats ss
         WHERE ${sw}`;
      inner = `${txnSelect} UNION ALL ${marketSelect}`;
    } else {
      inner = txnSelect; // transactions (default)
    }
  }

  return {
    sql: `SELECT period, ${labelCol}, SUM(cnt)::int AS cnt,
       SUM(sale_count)::int AS sale_count, SUM(rent_count)::int AS rent_count,
       SUM(amount) AS amount,
       -- တစ်ကွက်ဈေး (ဈေးကွက်စာရင်းအတွက် = amount/count · အရောင်းမှတ်တမ်းအတွက် = ပျမ်းမျှဈေး)
       COALESCE(ROUND(SUM(amount) / NULLIF(SUM(cnt), 0)), 0) AS price
       FROM (
       ${inner}
     ) x GROUP BY 1, 2 ORDER BY period LIMIT 5000`,
    params,
    scope: isAll ? 'all' : region,
    granularity: isYear ? 'year' : 'month',
    source,
  };
}

// ---------------- PROPERTY INVENTORY REPORT ----------------
/**
 * @param {{q?: string, type?: string, status?: string, purpose?: string, region?: string, township?: string, agent?: string}} filters
 * @returns {{sql: string, params: string[]}}
 */
export function inventoryReportQuery({ q, type, status, purpose, region, township, agent } = {}) {
  const where = ['p.is_active = true'];
  const params = [];
  if (q) { where.push(`(p.title ILIKE $${params.length + 1} OR p.code ILIKE $${params.length + 1} OR p.township ILIKE $${params.length + 1})`); params.push(`%${q}%`); }
  if (type) { where.push(`p.type = $${params.length + 1}`); params.push(type); }
  if (status) { where.push(`p.status = $${params.length + 1}`); params.push(status); }
  if (purpose) { where.push(`p.purpose = $${params.length + 1}`); params.push(purpose); }
  if (region) { where.push(`p.region ILIKE $${params.length + 1}`); params.push(`%${region}%`); }
  if (township) { where.push(`p.township ILIKE $${params.length + 1}`); params.push(`%${township}%`); }
  if (agent) { where.push(`p.agent_name ILIKE $${params.length + 1}`); params.push(`%${agent}%`); }

  return {
    sql: `SELECT p.id, p.code, p.title, p.type, p.status, p.purpose, p.currency,
       p.price, p.rent_price, p.area_value, p.area_unit, p.dim_length, p.dim_width,
       p.polygon_area_acres, p.township, p.region, p.agent_name,
       p.entry_date, p.updated_at, p.views,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.property_id = p.id AND t.status='completed') AS deals,
       (SELECT COUNT(*)::int FROM property_media m WHERE m.property_id = p.id) AS media_count
     FROM properties p WHERE ${where.join(' AND ')} ORDER BY p.updated_at DESC`,
    params,
  };
}
