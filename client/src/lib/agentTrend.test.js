// ============================================================
//  📊 agentTrend.js — Agent Portal လအလိုက် ချိုင့်အပြောင်းများ + wiring guard
// ------------------------------------------------------------
//  ကာသည့် အချက်များ ·
//   ① လကွက်လကအထိ နောက်ဆုံး N လ window ကို ၀ ဖြင့် ဖုံး (အချိန်မရှတဲ့လတိုင်း) ·
//   ② ယခင်လနှင့် % (views · inquiries · listings · deals) ·
//   ③ window အပြင် period / ပျက်စီးနေသော input များ မရောက်စေရ ·
//   ④ Portal dashboard က ဤ helper + agent-scoped endpoint ကို ခေါ်သုံးထားသလို (wiring)
// ============================================================
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { agentMonthRows, agentMonthSummary, monthWindow } from './agentTrend.js';

const LIB = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(LIB, '..');
const src = (p) => readFileSync(path.join(SRC, p), 'utf8');

// ၂၀၂၆-၁၀ (local) — window အဆုံးအတိုင်း ရွေးထားရန်
const NOW = new Date(2026, 9, 15);

describe('monthWindow — လကွက်လကအထိ နောက်ဆုံး N လ', () => {
  it('လကွက်လက အထိ အဆုံးနှစ်ဆုံးပြီး အစဉ်လိုက်', () => {
    expect(monthWindow(3, NOW)).toEqual(['2026-08', '2026-09', '2026-10']);
  });

  it('နှစ်ကူးကပ်လည်း မှန်ကန် (ဇန်နဝါရီပြန်မရောက်)', () => {
    expect(monthWindow(2, new Date(2026, 0, 10))).toEqual(['2025-12', '2026-01']);
  });

  it('၂၄ လထက် များးလို့ မယူ · ၀/NaN ကို ၁၂ အဖြစ် သုံး', () => {
    expect(monthWindow(99, NOW)).toHaveLength(24);
    expect(monthWindow(0, NOW)).toHaveLength(12);
    expect(monthWindow('abc', NOW)).toHaveLength(12);
  });
});

describe('agentMonthRows — window ဖြည့်ခြင်း + MoM %', () => {
  const items = [
    { period: '2026-09', views: 100, inquiries: 4, listings: 2, deals: 1 },
    { period: '2026-10', views: 150, inquiries: 6, listings: 1, deals: 2 },
  ];

  it('မှတ်တမ်းမရှသော လများကို ၀ ဖြင့် ဖုံးပြီး filled အမှတ်အသားထည့်သည်', () => {
    const rows = agentMonthRows(items, { months: 3, now: NOW });
    expect(rows.map((r) => r.period)).toEqual(['2026-08', '2026-09', '2026-10']);
    expect(rows[0]).toMatchObject({ views: 0, inquiries: 0, listings: 0, deals: 0, filled: true });
    expect(rows[2].filled).toBe(false);
  });

  it('ယခင်လနှင့် % ကို တွက်သည်', () => {
    const rows = agentMonthRows(items, { months: 2, now: NOW });
    expect(rows[1].viewsPct).toBeCloseTo(50);        // 100 → 150
    expect(rows[1].inquiriesPct).toBeCloseTo(50);     // 4 → 6
    expect(rows[1].viewsTrend).toBe('up');
    expect(rows[1].prevPeriod).toBe('2026-09');
  });

  it('ပထမဆုံးလက % မရှိ (null → UI "—")', () => {
    const rows = agentMonthRows(items, { months: 2, now: NOW });
    expect(rows[0].viewsPct).toBeNull();
    expect(rows[0].viewsTrend).toBeNull();
    expect(rows[0].prevPeriod).toBeNull();
  });

  it('window အပြင် period နှင့် ပျက်စီးနေသော input များကို မယူသည်', () => {
    const rows = agentMonthRows([...items, { period: '2019-01', views: 999 }, { period: 'nope', views: 5 }, null],
      { months: 2, now: NOW });
    expect(rows).toHaveLength(2);
    expect(rows.some((r) => r.views === 999)).toBe(false);
    expect(rows.reduce((a, r) => a + r.views, 0)).toBe(250);
  });

  it('မရှိသော လ များကို ၀ အဖြစ် သုံးသည် (null/undefined/NaN)', () => {
    const rows = agentMonthRows([{ period: '2026-10', views: null, inquiries: undefined }], { months: 1, now: NOW });
    expect(rows[0]).toMatchObject({ views: 0, inquiries: 0 });
  });

  it('agentMonthSummary → နောက်ဆုံးလ + isCurrentMonth', () => {
    const rows = agentMonthRows(items, { months: 2, now: NOW });
    expect(agentMonthSummary(rows, NOW)).toMatchObject({ period: '2026-10', isCurrentMonth: true, views: 150 });
    expect(agentMonthSummary(rows, new Date(2026, 11, 1))).toMatchObject({ period: '2026-10', isCurrentMonth: false });
    expect(agentMonthSummary([], NOW)).toBeNull();
  });
});

describe('wiring — Portal chart ကို ချိတ်ထားမှု', () => {
  const charts = src('components/portal/PortalCharts.jsx');
  const dashboard = src('pages/portal/PortalDashboard.jsx');
  // ⚠️ ဖိုင်သည် CRLF — အောက်က assertion များသည် `\n` ဖြင့် ရေးထားသဖြင့် အရင် normalize လုပ်ရသည်
  //    (မလုပ်လျှင် Windows တွင် test ကျသည် — route မှာ owner_user_id ရှိပါလျက်)
  const agentRoute = readFileSync(path.resolve(SRC, '..', '..', 'server', 'src', 'routes', 'agent.js'), 'utf8')
    .replace(/\r\n/g, '\n');

  it('PortalCharts က pure helper ကို သုံးသည်', () => {
    expect(charts).toContain("from '../../lib/agentTrend.js'");
    expect(charts).toContain('agentMonthRows');
    expect(charts).toContain('agentMonthSummary');
  });

  it('Portal Dashboard က PortalCharts ကို ခေါ်သုံးထားသည်', () => {
    expect(dashboard).toContain("components/portal/PortalCharts.jsx");
    expect(dashboard).toContain('<PortalCharts data={analytics}');
    expect(dashboard).toContain('/api/agent/stats/analytics');
  });

  it('server endpoint က agent-scoped သာ (owner_user_id) — ကမ္ဘာ့စုစုပေါင်း မပါ', () => {
    expect(agentRoute).toContain("router.get('/stats/analytics'");
    // လအလိုက်အလိုက် query အားလုံးက owner_user_id = $1 ဖြင့် ကန့်သတ်ထားရ
    expect(agentRoute).toContain('WITH own AS (SELECT id, created_at FROM properties WHERE owner_user_id = $1)');
    expect(agentRoute).toContain('SELECT status, COUNT(*)::int AS n FROM properties WHERE owner_user_id = $1 GROUP BY status');
    expect(agentRoute).toContain('FROM properties WHERE owner_user_id = $1');
    expect(agentRoute).toMatch(/FROM properties WHERE owner_user_id = \$1\s+GROUP BY 1/);
  });
});