// ============================================================
//  📉 AreaTimeChart — string chart data guard (Y-axis clip bug)
// ------------------------------------------------------------
//  ဘာကာလဲ — Reports → “ငွေကြေးစီးဆင်းမှု” ဇယားတွင် ရောင်းရငွေ line ထောင်တက်သွားရင်
//  မမြင်ရ (2026-10-21 အသုံးပြုသူ တိုင်ချက် · screenshot)။ အကြောင်းရင်း — PostgreSQL
//  NUMERIC (SUM price) ကို node-pg က string အဖြစ် ပြန်သဖြင့် recharts Y-axis `auto`
//  domain (lodash max) က lexicographic နှိုင်းယှဉ် — "4000000000" > "18550000000" →
//  axis max 4 ဘီလီယံမှာ ရပ်ပြီး 18.55 ဘီလီယံ point က chart အပေါ် ထွက်ကာ clip (ပျောက်)။
//
//  ဤ test က **UI level** တွင် ပြန်စစ်သည် — backend အဟောင်း (string ဒေတာ) ကနေ
//  လာသည့် data ဖြင့်ပင် area path အားလုံး chart အတွင်း (y ∈ [0, height]) ရှိရမည် —
//  အဓိပ္ပာယ် = ဈေးအကြီးဆုံးလ point သည် axis domain အတွင်း ကျန်ခဲ့သည် (clip မခံရ)။
//  coercion (`lib/chartData.js` → `toNumericRows`) ကို ဖယ်ရှားလျှင် path y က 0 ထက်
//  ငယ် (negative — chart အပေါ်) ထွက်၍ test FAIL ဖြစ်မည်။
//
//  ResponsiveContainer က jsdom တွင် offsetWidth=0 ဖြစ်၍ child chart ကို
//  width/height မပေး — mock ဖြင့် အရွယ်ပေးကာ recharts path/axis ကို တကယ် render စေသည်။
// ============================================================
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { render } from '@testing-library/react';
import { LangProvider } from '../context/LangContext.jsx';
import { AreaTimeChart } from './Charts.jsx';

vi.mock('recharts', async (orig) => {
  const actual = await orig();
  const MockContainer = ({ children }) => {
    const child = React.Children.only(children);
    return React.cloneElement(child, { width: 600, height: 300 });
  };
  return { ...actual, ResponsiveContainer: MockContainer };
});

// screenshot (2026-10-21) ရှိ data — NUMERIC column ကို node-pg ပြန်သည့် string ပုံစံ
const shotData = [
  { period: '2026-09', sale_amount: '4000000000', rent_amount: '0', sale_count: 12, rent_count: 0 },
  { period: '2026-10', sale_amount: '18550000000', rent_amount: '25000000', sale_count: 25, rent_count: 1 },
];

// Reports.jsx “ငွေကြေးစီးဆင်းမှု” ဇယား၏ series ပုံစံ (ရောင်း + ငှား ၂ ခု)
const twoSeries = [
  { key: 'sale_amount', name: 'ရောင်းရငွေ', color: 'var(--brand-600)' },
  { key: 'rent_amount', name: 'ငှားရငွေ', color: 'var(--accent)' },
];

const renderChart = (data) => render(
  <LangProvider>
    <div style={{ width: 600, height: 300 }}>
      <AreaTimeChart data={data} series={twoSeries} />
    </div>
  </LangProvider>,
);

/** area path (`.recharts-area-area`) ထဲက y coordinate အားလုံး */
const areaPathYs = (container, index = 0) => {
  const path = container.querySelectorAll('.recharts-area-area')[index];
  const d = path?.getAttribute('d') || '';
  return [...d.matchAll(/-?[\d.]+,-?[\d.]+/g)].map((m) => Number(m[0].split(',')[1]));
};

describe('AreaTimeChart — ဈေးကြီးဆုံးလ ထောင်တက် clip (string chart data)', () => {
  it('string ဒေတာ (backend အဟောင်း) ဖြင့် — area path အားလုံး chart အတွင်း (y ≥ 0)', () => {
    const { container } = renderChart(shotData);
    // sanity — chart တကယ် render ဖြစ် (axis + area path ရှိ)
    expect(container.querySelectorAll('.recharts-yAxis').length).toBe(1);
    const saleYs = areaPathYs(container, 0);
    expect(saleYs.length).toBeGreaterThan(2, 'sale area path coordinate ရှိရမည်');
    // bug (coercion မရှိ) ဆိုလျှင် 2026-10 point y က 0 ထက်ငယ် (chart အပေါ် ထွက် clip) —
    // ယခု အားလုံး [0, 300] အတွင်း = ဈေးကြီးဆုံးလ point မဆုံးရှုံ့
    const min = Math.min(...saleYs);
    const max = Math.max(...saleYs);
    expect(min).toBeGreaterThanOrEqual(0);
    expect(max).toBeLessThanOrEqual(300);
    // ဈေးကြီးဆုံးလ (18.55 ဘီလီယံ) point သည် 0 နား မဟုတ်ဘဲ chart ထိပ်နား ရောက်ရမည်
    // (axis က 60,000 သိန်း (4ဘီလီယံ) အထိသာ ချဲ့ထားလျှင် y=0 ဖြစ်ပြီး ပျောက်သည်)
    expect(min).toBeLessThan(300);
  });

  it('number ဒေတာ (root fix နောက် API) ဖြင့် — area path အားလုံး chart အတွင်း', () => {
    const numeric = shotData.map((r) => ({
      ...r, sale_amount: Number(r.sale_amount), rent_amount: Number(r.rent_amount),
    }));
    const { container } = renderChart(numeric);
    const saleYs = areaPathYs(container, 0);
    expect(saleYs.length).toBeGreaterThan(2);
    expect(Math.min(...saleYs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...saleYs)).toBeLessThanOrEqual(300);
  });

  it('ငှားရငွေ line (2.5 ကုန်း — axis အောက်ခြေ) လည်း chart အတွင်း', () => {
    const { container } = renderChart(shotData);
    const rentYs = areaPathYs(container, 1);
    expect(rentYs.length).toBeGreaterThan(2);
    const min = Math.min(...rentYs);
    const max = Math.max(...rentYs);
    expect(min).toBeGreaterThanOrEqual(0);
    expect(max).toBeLessThanOrEqual(300);
    // 2.5 ကုန်းသည် 18.55 ဘီလီယံ axis တွင် အောက်ခြေနား (≈300) — ထို့ကြောင့် chart အပေါ် မထွက်
    expect(max).toBeGreaterThan(250);
  });
});
