// 🔄 ရောင်း/ငှား ရွေးချယ်မှု — SiteLineChart ၏ `purposes` prop က
// ဇယားတွင် **ရွေးထားသည့် လိုင်းများသာ** ဆွဲကြောင်း အာမခံသည်။
//
// ဘာကာလဲ — Homepage ဇယားတွင် ယခင် "ရောင်း/ငှား" ခလုတ်တစ်ခုတည်းဖြင့် လိုင်း ၂ ခု (ရောင်း+ငှား)
// အမြဲ ပေါင်းပြခဲ့သည် (ဒေသ ၄ ခုဆိုလျှင် လိုင်း ၈ ခု → ရှုပ်သည်)။ ယခု ရောင်း · ငှား · နှစ်ခုလုံး
// ရွေးနိုင်သဖြင့် တစ်ခုချင်း ကြည့်နိုင်သည်။ နှစ်ခုလုံး ပိတ်လို့မရ (ဇယား အလွတ် မဖြစ်စေရ)။
import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import SiteLineChart from './SiteLineChart.jsx';

// jsdom တွင် ResizeObserver မရှိပါ — component က ဇယား အကျယ် တိုင်းရန် သုံးသည်
// (legend သည် အကျယ်နှင့် မဆိုင် — အမြဲ render ဖြစ်သဖြင့် စမ်းသပ်ရန် လုံလောက်သည်)
beforeAll(() => {
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  }
});

const data = [
  { period: '2026-01', region: 'ရန်ကုန်', township: 'လှိုင်', cnt: 3, sale_count: 2, rent_count: 1 },
  { period: '2026-02', region: 'ရန်ကုန်', township: 'လှိုင်', cnt: 5, sale_count: 1, rent_count: 4 },
  { period: '2026-01', region: 'မန္တလေး', township: 'ချမ်းအေးသာစံ', cnt: 2, sale_count: 2, rent_count: 0 },
];

function legendText(purposes) {
  const { container } = render(
    <SiteLineChart data={data} mode="purpose" labelKey="region" purposes={purposes} />,
  );
  return container.textContent;
}

describe('SiteLineChart — ရောင်း/ငှား တစ်ခုချင်း ရွေးခြင်း (purposes)', () => {
  it('purposes=["sale"] — ရောင်းလိုင်းသာ ပြ · ငှားလိုင်း မပါ', () => {
    const txt = legendText(['sale']);
    expect(txt).toContain('ရောင်း — ရန်ကုန်');
    expect(txt).not.toContain('ငှား — ရန်ကုန်');
  });

  it('purposes=["rent"] — ငှားလိုင်းသာ ပြ · ရောင်းလိုင်း မပါ', () => {
    const txt = legendText(['rent']);
    expect(txt).toContain('ငှား — ရန်ကုန်');
    expect(txt).not.toContain('ရောင်း — ရန်ကုန်');
  });

  it('နှစ်ခုလုံး ရွေးလျှင် (default) — ရောင်း + ငှား နှစ်လိုင်းလုံး ပြ', () => {
    const txt = legendText(['sale', 'rent']);
    expect(txt).toContain('ရောင်း — ရန်ကုန်');
    expect(txt).toContain('ငှား — ရန်ကုန်');
  });

  it('နှစ်ခုလုံး ပိတ်လို့ရသော်လည်း ဇယား အလွတ် မဖြစ်ရ — နှစ်လိုင်းလုံး ပြန်ပြသည် (safety)', () => {
    const txt = legendText([]);
    expect(txt).toContain('ရောင်း — ရန်ကုန်');
    expect(txt).toContain('ငှား — ရန်ကုန်');
  });
});
