// ============================================================
//  📊 Agent Portal — ကိုယ့်စာရင်း လအလိုက် ချိုင့်အပြောင်း (pure)
// ------------------------------------------------------------
//  `/api/agent/stats/analytics` က **မှတ်တမ်းရှိတဲ့လများကိုသာ** ပေးပါတယ် —
//  ဒီလထဲမှာ အချိန်မရှိသေးလျှင် ဇယားပေါ်လာမည်။ ဤ helper က
//   ① လကွက်လက အထိ နောက်ဆုံး N လကို ၀ ဖြင့် ဖုံး (window အလိုက် အစဉ်လိုက်)
//   ② ယခင်လနှင့် ပြောင်းလဲမှု % ကို တွက် (views / inquiries / listings / deals)
//  ငွေပမာဏမဟုတ်သဖြင့် `revenueTrend.js` ကို မသုံးဘဲ လက်တွေ့အလိုက်လုပ်ထားသည်။
// ============================================================
import { changePct, currentMonthKey, monthIndex, monthKeyFromIndex, trendOf } from './revenueTrend.js';

/** ဇယားများအတွက် တွက်ချက်မည့် metric များ (server နဲ့ တူညီသည်) */
export const AGENT_METRICS = ['views', 'inquiries', 'listings', 'deals'];

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * လကွက်လက အထိ နောက်ဆုံး n လ — အစဉ်လိုက် (အချိန်မရှိတဲ့လပါ ပါဝင်)
 * @returns {string[]} ['2026-03', …, '2026-10']
 */
export function monthWindow(n = 12, now = new Date()) {
  const end = monthIndex(currentMonthKey(now));
  if (end === null) return [];
  const count = Math.max(1, Math.min(24, Math.floor(num(n)) || 12));
  return Array.from({ length: count }, (_, i) => monthKeyFromIndex(end - (count - 1) + i));
}

/**
 * API items → window အတိုင်းး ဖြည့်ပြီး MoM % ပါတဲ့ rows
 * @param {Array} items — [{ period:'YYYY-MM', views, inquiries, listings, deals }]
 * @param {object} [opts] — { months?:number=12, now?:Date }
 * @returns {Array} [{ period, views, inquiries, listings, deals, prevPeriod, viewsPct, inquiriesPct, listingsPct, dealsPct, *Trend, filled }]
 */
export function agentMonthRows(items, { months = 12, now = new Date() } = {}) {
  const keys = monthWindow(months, now);
  const byPeriod = new Map();
  for (const it of items || []) {
    const key = String(it?.period || '');
    if (!keys.includes(key)) continue;            // window အပြင် period များ ပစ်နေ
    byPeriod.set(key, it);
  }
  const rows = keys.map((period) => {
    const it = byPeriod.get(period) || {};
    const row = { period };
    for (const m of AGENT_METRICS) row[m] = num(it[m]);
    row.filled = !byPeriod.has(period);
    return row;
  });
  return rows.map((r, i) => {
    const prev = i > 0 ? rows[i - 1] : null;
    const out = { ...r, prevPeriod: prev ? prev.period : null };
    for (const m of AGENT_METRICS) {
      const pct = prev ? changePct(r[m], prev[m]) : null;
      out[`${m}Pct`] = pct;
      out[`${m}Trend`] = trendOf(pct);
    }
    return out;
  });
}

/** နောက်ဆုံးလ (ဒီလ) အတွက် summary — rows မရှိလျှင် null */
export function agentMonthSummary(rows, now = new Date()) {
  const list = rows || [];
  if (!list.length) return null;
  const cur = list[list.length - 1];
  const nowPeriod = currentMonthKey(now);
  return { ...cur, nowPeriod, isCurrentMonth: nowPeriod ? cur.period === nowPeriod : true };
}