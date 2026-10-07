// ============================================================
//  📈 လ အလိုက် ငွေကြေးဇယား — lib/revenueTrend.js
// ------------------------------------------------------------
//  ဤ guard က အောက်ပါအားလုံး အကျော်ချုပ်ပါသည် —
//   ① လည်းကိုးမရှိတဲ့လများ ၀ ဖြင့် ဖုံးခြင်း (gap fill) + ယခင်လနှင့် ပြောင်းလဲမှု % တွက်ခြင်း
//   ② စက်ဝန်တွေ (၀ ယခင်လ · ပထမဆုံးလ · day/year granularity) အတွက် မှားမမှား စစ်ဆေးခြင်း
//   ③ Reports (အစီရင်ခံစာ) တွင် ဇယား component ချိတ်ထားသလို (wiring) — Dashboard တွင် "ဒီလ အခြေအနေ" ကတ်သာ
// ============================================================
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  changePct, currentMonthKey, formatChange, monthIndex, monthKeyFromIndex, monthKeyOf,
  monthSummary, monthlyRevenueRows, normalizeMonths, revenueTotals, trendOf,
} from './revenueTrend.js';

const LIB = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(LIB, '..');
const src = (p) => readFileSync(path.join(SRC, p), 'utf8');

/** `/api/reports/timeline` → items တစ်ခု */
const row = (period, sale_amount, rent_amount, sale_count = 0, rent_count = 0) =>
  ({ period, sale_amount, rent_amount, sale_count, rent_count, commission: 0 });

describe('monthKeyOf / monthIndex — period parsing', () => {
  it('YYYY-MM ကို အတိအလင်း ပြန်ပေးသည်', () => {
    expect(monthKeyOf('2026-09')).toBe('2026-09');
    expect(monthIndex('2026-09')).toBe(2026 * 12 + 8);
  });

  it('YYYY-MM-DD (granularity=day) ကို လအဖြစ် ပြောင်းသည်', () => {
    expect(monthKeyOf('2026-09-14')).toBe('2026-09');
  });

  it('YYYY (granularity=year) · ပျက်စီးသော · လ ၁၃ ကို လက်ခံမက်စေ', () => {
    expect(monthKeyOf('2026')).toBeNull();
    expect(monthKeyOf('2026-13')).toBeNull();
    expect(monthKeyOf('')).toBeNull();
    expect(monthKeyOf(null)).toBeNull();
    expect(monthKeyOf(undefined)).toBeNull();
  });

  it('monthKeyFromIndex round-trip ဖြစ်သည် (နှစ်ကူးကပ်လည်း မှန်)', () => {
    for (const p of ['2026-01', '2026-12', '2027-01', '2025-11']) {
      expect(monthKeyFromIndex(monthIndex(p))).toBe(p);
    }
  });
});

describe('changePct — ယခင်လနှင့် ယှဉ်ခြင်း', () => {
  it('တက်/ကျ ရာဇာကို တွက်သည်', () => {
    expect(changePct(150, 100)).toBe(50);
    expect(changePct(50, 100)).toBe(-50);
    expect(changePct(0, 100)).toBe(-100);
  });

  it('ယခင်လ မရှိ/၀ ဆိုလျှင် null (ကျန် "—")', () => {
    expect(changePct(100, null)).toBeNull();
    expect(changePct(100, undefined)).toBeNull();
    expect(changePct(100, 0)).toBeNull();
  });

  it('trendOf → up/down/flat/null', () => {
    expect(trendOf(5)).toBe('up');
    expect(trendOf(-5)).toBe('down');
    expect(trendOf(0)).toBe('flat');
    expect(trendOf(null)).toBeNull();
  });

  it('formatChange → လက္ခဏာပါ ပိုင်းတစ်ခွဲ တိကျ', () => {
    expect(formatChange(12.34)).toBe('+12.3%');
    expect(formatChange(-8)).toBe('-8%');
    expect(formatChange(0)).toBe('0%');
    expect(formatChange(null)).toBeNull();
  });
});

describe('normalizeMonths — sort · dedupe · gap fill', () => {
  it('လည်းကိုးမရှိတဲ့လများကို ၀ ဖြင့် ဖုံးသည်', () => {
    const rows = normalizeMonths([row('2026-09', 100, 0), row('2026-12', 300, 0)]);
    expect(rows.map((r) => r.period)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
    expect(rows[1]).toMatchObject({ sale: 0, rent: 0, filled: true });
    expect(rows[3].filled).toBe(false);
  });

  it('fillGaps=false ဆိုလျှင် API ပို့တဲ့လများသာ', () => {
    const rows = normalizeMonths([row('2026-09', 100, 0), row('2026-12', 300, 0)], { fillGaps: false });
    expect(rows.map((r) => r.period)).toEqual(['2026-09', '2026-12']);
  });

  it('တူညီသောလ (သို့မဟုတ် day rows) များကို ပေါင်းသည်', () => {
    const rows = normalizeMonths([row('2026-09', 100, 0), row('2026-09', 50, 25), row('2026-09-14', 25, 0)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ period: '2026-09', sale: 175, rent: 25, filled: false });
  });

  it('အချို့ input များ ပျက်စီးနေသော်လည်း မကျရဘူး', () => {
    expect(normalizeMonths(null)).toEqual([]);
    expect(normalizeMonths(undefined)).toEqual([]);
    expect(normalizeMonths([row('2026', 100, 0)])).toEqual([]);
    expect(normalizeMonths([null, { period: 'oops' }])).toEqual([]);
  });

  it('နှစ်ကူးကပ်လည်း အစဉ်လိုက် စီသည်', () => {
    const rows = normalizeMonths([row('2027-01', 10, 0), row('2026-11', 20, 0), row('2026-12', 30, 0)]);
    expect(rows.map((r) => r.period)).toEqual(['2026-11', '2026-12', '2027-01']);
  });
});

describe('monthlyRevenueRows — ဇယား rows + MoM', () => {
  const timeline = [row('2026-08', 100, 100), row('2026-09', 150, 0), row('2026-11', 50, 25)];

  it('ပထမဆုံးလက ယခင်လမရှိသေးသဖြင့် % က null', () => {
    const rows = monthlyRevenueRows(timeline);
    expect(rows[0]).toMatchObject({ period: '2026-08', prevPeriod: null, salePct: null, totalPct: null });
    expect(rows[0].total).toBe(200);
    expect(rows[0].deals).toBe(0);
  });

  it('ယခင်လနှင့် ယှဉ်ပြီး trend ပေါ်သည်', () => {
    const rows = monthlyRevenueRows(timeline);
    const sep = rows.find((r) => r.period === '2026-09');
    expect(sep.salePct).toBe(50);                 // 100 → 150
    expect(sep.saleTrend).toBe('up');
    expect(sep.rentPct).toBe(-100);               // 100 → 0
    expect(sep.rentTrend).toBe('down');
    expect(sep.totalPct).toBe(-25);               // 200 → 150
  });

  it('လည်းကိုးမရှိတဲ့လ (၁၀ခု) က ၀ + filled အမှတ်နဲ့ ထည့်သွင်းသည်', () => {
    const rows = monthlyRevenueRows(timeline);
    const oct = rows.find((r) => r.period === '2026-10');
    expect(oct).toMatchObject({ sale: 0, rent: 0, total: 0, filled: true });
    expect(oct.saleTrend).toBe('down');           // 150 → 0
    expect(oct.rentPct).toBeNull();               // ယခင်လ ၀ → ∞ မဟုတ်ဘူး
  });

  it('limit → နောက်ဆုံး N လသာ', () => {
    const rows = monthlyRevenueRows(timeline, { limit: 2 });
    expect(rows.map((r) => r.period)).toEqual(['2026-10', '2026-11']);
  });

  it('revenueTotals → စုစုပေါင်း (+ filled လကောက်)', () => {
    const rows = monthlyRevenueRows(timeline);
    const totals = revenueTotals(rows);
    expect(totals).toMatchObject({ sale: 300, rent: 125, total: 425, filled: 1 });
    expect(revenueTotals([])).toMatchObject({ sale: 0, rent: 0, total: 0, filled: 0 });
  });

  it('ငွေကြေး မရှိသောလည်း amount key မပျက်ဘဲ rows ပေါ်သည်', () => {
    const rows = monthlyRevenueRows([{ period: '2026-09' }]);
    expect(rows[0]).toMatchObject({ sale: 0, rent: 0, total: 0, deals: 0 });
  });
});

describe('currentMonthKey / monthSummary — Dashboard ကတ်အတွက်', () => {
  it('လကွက်လကနေ key ကို ရေးပေးသည် (local)', () => {
    expect(currentMonthKey(new Date(2026, 8, 15))).toBe('2026-09');
    expect(currentMonthKey(new Date(2026, 0, 1))).toBe('2026-01');   // ဇန်နဝါရီ — ရှေ့သက် လ ၀ ချင်း မဖြစ်
    expect(currentMonthKey(new Date(2026, 11, 31))).toBe('2026-12');
    expect(currentMonthKey('nope')).toBeNull();
  });

  it('နောက်ဆုံးမှတ်တမ်းရှိတဲ့လ ကို အဓိကဂျက်အဖြစ် ပြသည်', () => {
    const s = monthSummary([row('2026-08', 100, 20, 1, 1), row('2026-09', 150, 10, 2, 0)], { now: new Date(2026, 8, 15) });
    expect(s.period).toBe('2026-09');
    expect(s.isCurrentMonth).toBe(true);
    expect(s.total).toBe(160);
    expect(s.deals).toBe(2);
    expect(s.totalPct).toBeCloseTo((160 - 120) / 120 * 100);
    expect(s.dealsPct).toBeCloseTo((2 - 2) / 2 * 100);   // ၀ → 0%
  });

  it('လကွက်လက မှတ်တမ်းမရှသေးလျှင် isCurrentMonth=false · နောက်ဆုံးလ ကိုယ်တိုင်းပြသည်', () => {
    const s = monthSummary([row('2026-08', 100, 0, 1, 0)], { now: new Date(2026, 9, 3) });
    expect(s.period).toBe('2026-08');
    expect(s.isCurrentMonth).toBe(false);
  });

  it('spark bar အတွက် နောက်ဆုံး N လပဲ ပါဝင်သည်', () => {
    const many = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07']
      .map((p) => row(p, 10, 0, 1, 0));
    const s = monthSummary(many, { sparkMonths: 3 });
    expect(s.spark).toHaveLength(3);
    expect(s.spark.map((r) => r.period)).toEqual(['2026-05', '2026-06', '2026-07']);
  });

  it('data မရှိလျှင် null', () => {
    expect(monthSummary([])).toBeNull();
    expect(monthSummary(null)).toBeNull();
    expect(monthSummary([{ period: '2026' }])).toBeNull();   // year granularity ကို မယူ
  });
});

describe('wiring — ဇယားကို UI နှင့်ချိတ်ထားမှု', () => {
  const table = src('components/RevenueMonthTable.jsx');
  const dashboard = src('pages/admin/Dashboard.jsx');
  const reports = src('pages/admin/Reports.jsx');

  it('component က pure helper ကို သုံးသည်', () => {
    expect(table).toContain("from '../lib/revenueTrend.js'");
    expect(table).toContain('monthlyRevenueRows');
    expect(table).toContain('formatChange');
  });

  it('ယခင်လနှင့် ပြောင်းလဲမှု ကို table ထဲတွင် ပြသည်', () => {
    expect(table).toContain('export function RevenueChange(');
    expect(table).toContain('<AmountCell');
    expect(table).toContain('t(\'ယခင်လနှင့် ပြောင်းလဲမှု\')');
  });

  it('Reports (အစီရင်ခံစာ) တွင်သာ ဇယားကို ခေါ်သုံးထားသည် — Dashboard တွင် မဆက်ဖွဲ့စည်းထားခြင်း မရှိ', () => {
    expect(reports).toContain("components/RevenueMonthTable.jsx");
    expect(reports).toContain('<RevenueMonthTable data={timeline} limit={0}');
    expect(dashboard).not.toContain('RevenueMonthTable');
  });

  it('ငွေကြေးစီးဆင်းမှု area chart ကို Reports တွင်သာ ထားထားသည် (နေရာတစ်ခုတည်း)', () => {
    expect(reports).toContain('AreaTimeChart');
    expect(dashboard).not.toContain('AreaTimeChart');
    expect(dashboard).not.toContain('ရောင်း/ငှား ငွေကြေးစီးဆင်းမှု (လအလိုက်)');
  });

  it('Dashboard တွင် နောက်ဆုံးလ + MoM % ကတ်သာသည် (အချိန်ရှိ data တူညီ)', () => {
    expect(dashboard).toContain("components/RevenueMonthSummary.jsx");
    expect(dashboard).toContain('<RevenueMonthSummary data={timeline}');
    expect(dashboard).toContain('/api/reports/timeline?granularity=month');
  });
});