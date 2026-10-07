// RevenueMonthTable — render guard tests
// ကာသည့် အချက်များ ·
//  · လအလိုက် ဇယား render ဖြစ် · ယခင်လ ၀ ဖြစ်လျှင် "—" ·
//  · ယခင်လထက် မြင့်/နိမ့်လျှင် ▲/▼ + အရောင်အမှတ်အသား ·
//  · မှတ်တမ်းမရှိတဲ့လ (gap) ကို ၀ ဖြင့် ဖုံးပြီး "ပြထားပါသည်" သတိပေးချက်ပေါ် ·
//  · tfoot စုစုပေါင်းနှိုင် · data မရှိလျှင် empty state
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { LangProvider } from '../context/LangContext.jsx';
import RevenueMonthTable from './RevenueMonthTable.jsx';

afterEach(cleanup);

function mount(props) {
  return render(
    <LangProvider>
      <RevenueMonthTable {...props} />
    </LangProvider>,
  );
}

// period=YYYY-MM · amounts ကို သိန်း×၁၀ (mmk)
const rows2 = [
  { period: '2026-08', sale_amount: 100_000_000, rent_amount: 20_000_000, sale_count: 1, rent_count: 0 },
  { period: '2026-09', sale_amount: 150_000_000, rent_amount: 10_000_000, sale_count: 1, rent_count: 1 },
];

describe('RevenueMonthTable', () => {
  it('လအလိုက် ဇယားကို လက်တွေ့အတိုင်း render ပြသည်', () => {
    mount({ data: rows2 });
    expect(screen.getByText('လအလိုက် ငွေကြေးဇယား')).toBeTruthy();
    expect(screen.getByText('2026-08')).toBeTruthy();
    expect(screen.getByText('2026-09')).toBeTruthy();
    expect(screen.getByText('မှတ်တမ်း')).toBeTruthy(); // th
    expect(screen.getAllByText('စုစုပေါင်း').length).toBeGreaterThanOrEqual(2); // th + tfoot
  });

  it('ပထမဆုံးလကို ယခင်လမရှိသဖြင့် "—" ပြသည် · ယခင်လထက်မြင့်လျှင် ▲ % ပြသည်', () => {
    mount({ data: rows2 });
    // ပထမဆုံးလ — ယခင်လမရှိ → "—" ×၃
    expect(screen.getAllByText('—')).toHaveLength(3);
    // ရောင်းရငွေ 100,000,000 → 150,000,000 = +50%
    const up = screen.getByText(/▲ \+50%/);
    expect(up.textContent).toBe('▲ +50%');
  });

  it('ယခင်လထက် နိမ့်လျှင် ▼ % ပြသည် · ငှား 20,000,000 → 10,000,000 = -50%', () => {
    mount({ data: rows2 });
    const down = screen.getByText(/▼/);
    expect(down.textContent).toBe('▼ -50%');
  });

  it('စုစုပေါင်း ကို tfoot တွင် ပြသည်', () => {
    mount({ data: rows2 });
    const foot = document.querySelector('tfoot');
    expect(foot).toBeTruthy();
    expect(foot.textContent).toContain('2,500 သိန်း'); // ရောင်း = 100M + 150M
    expect(foot.textContent).toContain('300 သိန်း'); // ငှား = 20M + 10M
    expect(foot.textContent).toContain('2,800 သိန်း'); // စုစုပေါင်း
    expect(foot.textContent).toContain('3'); // မှတ်တမ်း ၃ ခု
  });

  it('မှတ်တမ်းမရှိသော လကို ၀ ဖြင့် ဖုံးပြီး သတိပေးချက် ပေါ်သည်', () => {
    mount({ data: [{ period: '2026-06', sale_amount: 50_000_000 }, { period: '2026-09', sale_amount: 20_000_000 }] });
    expect(screen.getByText('2026-07')).toBeTruthy();
    expect(screen.getByText('2026-08')).toBeTruthy();
    expect(screen.getByText(/ပြထားပါသည်/)).toBeTruthy();
    // ဖုံးထားသော လ၏ ရောင်းရငွေက ၀ · လွန်ခဲ့သဖြင့် -100%
    expect(screen.getAllByText(/▼ -100%/).length).toBeGreaterThanOrEqual(1);
  });

  it('data မရှိလျှင် empty state ပြသည်', () => {
    mount({ data: [] });
    expect(screen.getByText('အရောင်း/ငှား မှတ်တမ်း မရှိပါ')).toBeTruthy();
    expect(document.querySelector('tfoot')).toBeNull();
  });

  it('limit=0 → လအားလုံးပြသည် (Reports)', () => {
    mount({ data: rows2, limit: 0 });
    expect(screen.getByText('2026-08')).toBeTruthy();
    expect(screen.getByText('2026-09')).toBeTruthy();
  });
});