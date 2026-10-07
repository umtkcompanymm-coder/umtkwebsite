// ============================================================
//  📈 လ အလိုက် ငွေကြေး ဇယား + ယခင်လနှင့် ယှဉ်ခြင်း (pure)
// ------------------------------------------------------------
//  ရည်ရွယ်ချက် — `/api/reports/timeline` က **လည်းကိုးမှတ်တမ်းရှိတဲ့လများကိုသာ**
//  ပြန်ပေးသလို့ — လည်းကိုးမရှိတဲ့လ (၄ခု၊ ၅ခု …) chart မှာ လုံးဝပျောက်နေပြီး
//  "ဒီနေ့တော့ လက ဘာလောက်ပြောင်းလဲလဲ" ဆိုတာ မကြည့်ရတော့ဘူး။ ဤ helper က
//   ① လည်းကိုးမရှိတဲ့လများကို **၀ ဖြင့် ဖုံး**ပြီး (gap fill)
//   ② ယခင်လနှင့် **ပြောင်းလဲမှု %** တွက်ပေးတယ် (MoM)
//  ဇယားဆိုရင် `components/RevenueMonthTable.jsx` က သုံးပါတယ်။
//
//  pure functions — JSX/စာသား မပါဘဲ တွက်ချက်ခြင်းသာ။ စမ်းသပ်လွယ်ပါတယ်။
// ============================================================

/** တန်ဖိုး → နံပါတ် (NaN/undefined = 0) */
function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * period → လ key ('YYYY-MM')။
 *  · 'YYYY-MM'   (granularity=month) → အတိအလင်း ပြန်ပေး
 *  · 'YYYY-MM-DD'(granularity=day)   → လအဖြစ် ပြောင်းပေး (day rows များ လအလိုက် ပေါင်းမည်)
 *  · 'YYYY'      (granularity=year)  · ပျက်စီးနေသော string → null (ဇယားမဖွင့်)
 */
export function monthKeyOf(period) {
  const s = String(period || '').trim();
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(s);
  if (!m) return null;
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  return `${m[1]}-${m[2]}`;
}

/**
 * period 'YYYY-MM' → လ index (ဥပမာ 2026-09 → 2026*12+8)။ မမှန်ကန်မှန်ဆိုလျှင် null
 */
export function monthIndex(period) {
  const key = monthKeyOf(period);
  if (!key) return null;
  const y = Number(key.slice(0, 4));
  const mo = Number(key.slice(5, 7));
  return y * 12 + (mo - 1);
}

/** လ index → 'YYYY-MM' (round-trip လုပ်ရန်) */
export function monthKeyFromIndex(i) {
  const y = Math.floor(i / 12);
  const mo = (i % 12) + 1;
  return `${y}-${String(mo).padStart(2, '0')}`;
}

/**
 * ပြောင်းလဲမှု % — ယခင်လ မရှိ/၀ ဆိုလျှင် **null** (ကျန် "—" ပြရန်)။
 * ယခင်လ ၀ ဖြစ်လျှင် ရာဇာ ∞ ဖြစ်လို့ % မဖွက်ခင််း မဟုတ်ဘူး။
 */
export function changePct(current, prev) {
  if (prev === null || prev === undefined) return null;
  const c = num(current);
  const p = num(prev);
  if (p === 0) return null;
  return ((c - p) / Math.abs(p)) * 100;
}

/** % → 'up' | 'down' | 'flat' | null */
export function trendOf(pct) {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return null;
  if (pct > 0) return 'up';
  if (pct < 0) return 'down';
  return 'flat';
}

/**
 * % → ပြသနိုင်သော စာကြောင်း (ဥပမာ '+12.5%' · '-8.3%' · '0%')။
 * null (ယခင်လမရှိ/၀) ဆိုလျှင် null — UI က '—' ပြသည်။
 */
export function formatChange(pct) {
  if (pct === null || pct === undefined || Number.isNaN(Number(pct))) return null;
  const n = Number(pct);
  const v = Math.round(n * 10) / 10;
  const sign = v > 0 ? '+' : '';
  return `${sign}${v.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
}

/**
 * timeline rows → လအလိုက်အလိုက် normalize (sort · duplicate ပေါင်း · gap fill)
 * @param {Array} rows — [{ period:'2026-09' (သို့မဟုတ် '2026-09-14'), sale_amount, rent_amount, sale_count, rent_count, commission }]
 * @param {boolean} fillGaps — ပထမဆုံးလနောက်ဆုံးလအထိ မရှိတဲ့လများကို ၀ ဖြင့် ဖုံးမည်။ default true
 * @returns {Array} — [{ period, sale, rent, saleCount, rentCount, commission, filled }]
 */
export function normalizeMonths(rows, { fillGaps = true } = {}) {
  const byPeriod = new Map();
  for (const r of rows || []) {
    const key = r ? monthKeyOf(r.period) : null;
    if (!key) continue;                          // year granularity / ပျက်စီးနေသော period များ မသုံး
    const cur = {
      period: key,                                // day rows များ လအဖြစ် ပြောင်းပြီး ပေါင်းမည်
      sale: num(r.sale_amount),
      rent: num(r.rent_amount),
      saleCount: num(r.sale_count),
      rentCount: num(r.rent_count),
      commission: num(r.commission),
      filled: false,
    };
    const prev = byPeriod.get(cur.period);
    if (prev) {                     // တူညီသောလ နှစ်ကြိမ်ရှိပါက ပေါင်းထား (API မလည်မှတ်ပေးသော်လည်း ကာကွယ်ခြင်း)
      prev.sale += cur.sale;
      prev.rent += cur.rent;
      prev.saleCount += cur.saleCount;
      prev.rentCount += cur.rentCount;
      prev.commission += cur.commission;
    } else {
      byPeriod.set(cur.period, cur);
    }
  }
  const sorted = [...byPeriod.values()].sort((a, b) => monthIndex(a.period) - monthIndex(b.period));
  if (!fillGaps || sorted.length < 2) return sorted;

  // ပထမဆုံးလနောက် နောက်ဆုံးလ — အလျားအလိုက် မရှိတဲ့လများကို ၀ ဖြင့် ဖုံး
  const out = [];
  const last = monthIndex(sorted[sorted.length - 1].period);
  for (let i = monthIndex(sorted[0].period); i <= last; i++) {
    const key = monthKeyFromIndex(i);
    out.push(byPeriod.get(key) || { period: key, sale: 0, rent: 0, saleCount: 0, rentCount: 0, commission: 0, filled: true });
  }
  return out;
}

/**
 * လအလိုက် ငွေကြေး ဇယား rows — ယခင်လနှင့် ပြောင်းလဲမှု % ပါဝင်
 * @param {Array} timeline — API `/api/reports/timeline` → `items`
 * @param {object} [opts] — { fillGaps?:boolean=true, limit?:number=0 (0 = အားလုံး) }
 * @returns {Array} — [{ period, sale, rent, total, deals, prevPeriod, salePct, rentPct, totalPct, saleTrend, rentTrend, totalTrend, filled }]
 */
export function monthlyRevenueRows(timeline, { fillGaps = true, limit = 0 } = {}) {
  const months = normalizeMonths(timeline, { fillGaps });
  const rows = months.map((m, i) => {
    const prev = i > 0 ? months[i - 1] : null;
    const total = m.sale + m.rent;
    const prevTotal = prev ? prev.sale + prev.rent : null;
    const salePct = prev ? changePct(m.sale, prev.sale) : null;
    const rentPct = prev ? changePct(m.rent, prev.rent) : null;
    const totalPct = prev ? changePct(total, prevTotal) : null;
    const deals = m.saleCount + m.rentCount;
    const prevDeals = prev ? prev.saleCount + prev.rentCount : null;
    const dealsPct = prev ? changePct(deals, prevDeals) : null;
    return {
      ...m,
      total,
      deals,
      prevPeriod: prev ? prev.period : null,
      salePct, rentPct, totalPct, dealsPct,
      saleTrend: trendOf(salePct),
      rentTrend: trendOf(rentPct),
      totalTrend: trendOf(totalPct),
      dealsTrend: trendOf(dealsPct),
    };
  });
  if (limit > 0 && rows.length > limit) return rows.slice(-limit);   // နောက်ဆုံး N လ
  return rows;
}

/**
 * လကွက်လကနေ (ဒီလ) key → 'YYYY-MM'။ local timezone အတိုင်း (deal_date နှင့် ကိုက်ညီအောင်)
 * @param {Date|string|number} [now] — default = new Date()
 */
export function currentMonthKey(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * လအလိုက် ဇယား rows → **နောက်ဆုံးမှတ်တမ်းရှိတဲ့လ** တစ်ခုကို အဓိကဂျက်အဖြစ် (Dashboard ကတ်)
 * @param {Array} timeline — `/api/reports/timeline` → `items`
 * @param {object} [opts] — { now?:Date, sparkMonths?:number=6 }
 * @returns {object|null} — { period, isCurrentMonth, sale, rent, total, deals, *Pct/*Trend, spark:[…] } · data မရှိလျှင် null
 */
export function monthSummary(timeline, { now = new Date(), sparkMonths = 6 } = {}) {
  const rows = monthlyRevenueRows(timeline, { fillGaps: true, limit: 0 });
  if (!rows.length) return null;
  const cur = rows[rows.length - 1];
  const nowPeriod = currentMonthKey(now);
  return {
    ...cur,
    nowPeriod,
    // ဒီလမှာ မှတ်တမ်း မရှိသေးလျှင် နောက်ဆုံးမှတ်တမ်းလ ကို အဓိကဂျက်အဖြစ် ပြသည်
    isCurrentMonth: nowPeriod ? cur.period === nowPeriod : true,
    spark: rows.slice(-Math.max(1, sparkMonths)),
  };
}

/** ဇယား rows → စုစုပေါင်း (footer row) */
export function revenueTotals(rows) {
  return (rows || []).reduce((a, r) => ({
    sale: a.sale + num(r.sale),
    rent: a.rent + num(r.rent),
    total: a.total + num(r.total),
    deals: a.deals + num(r.deals),
    filled: a.filled + (r.filled ? 1 : 0),
  }), { sale: 0, rent: 0, total: 0, deals: 0, filled: 0 });
}