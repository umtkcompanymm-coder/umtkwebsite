// RevenueMonthSummary — render guard tests (Dashboard ကတ်)
// ကာသည့် အချက်များ ·
//  · နောက်ဆုံးမှတ်တမ်းရှိတဲ့လကို အဓိကဂျက်အဖြစ် ပြသည် ·
//  · ယခင်လနှင့် ပြောင်းလဲမှု % (▲/▼) · ပထမဆုံးလမှာ "—" ·
//  · ဒီလမှာမဟုတ်သောလ ဖြစ်လျှင် "နောက်ဆုံး မှတ်တမ်းလ" အမှတ်အသား ·
//  · spark bar နောက်ဆုံး N လပဲ · data မရှိလျှင် empty state
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LangProvider } from '../context/LangContext.jsx';
import RevenueMonthSummary from './RevenueMonthSummary.jsx';

afterEach(cleanup);

function mount(props) {
  return render(
    <MemoryRouter>
      <LangProvider>
        <RevenueMonthSummary {...props} />
      </LangProvider>
    </MemoryRouter>,
  );
}

// ၂၀၂၆-၀၈ → ၂၀၂၆-၀၉ · ရောင်း +၅၀% · ငှား -၅၀% · စုစုပေါင်း ၁၂၀၀ → ၁၆၀၀
const rows2 = [
  { period: '2026-08', sale_amount: 100_000_000, rent_amount: 20_000_000, sale_count: 1, rent_count: 1 },
  { period: '2026-09', sale_amount: 150_000_000, rent_amount: 10_000_000, sale_count: 2, rent_count: 0 },
];

describe('RevenueMonthSummary', () => {
  it('နောက်ဆုံးမှတ်တမ်းရှိတဲ့လကို အဓိကဂျက်အဖြစ် ပြသည်', () => {
    mount({ data: rows2 });
    expect(screen.getByText('ဒီလ ငွေကြေးအခြေအနေ')).toBeTruthy();
    expect(screen.getByText('2026-09')).toBeTruthy();
    // ရောင်း 1,500 သိန်း · ငှား 100 သိန်း · စုစုပေါင်း 1,600 သိန်း
    expect(screen.getByText('1,500 သိန်း')).toBeTruthy();
    expect(screen.getByText('100 သိန်း')).toBeTruthy();
    expect(screen.getByText('1,600 သိန်း')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy(); // မှတ်တမ်း
  });

  it('ယခင်လနှင့် ပြောင်းလဲမှု % ပြသည် (+50 / -50)', () => {
    mount({ data: rows2 });
    expect(screen.getByText('▲ +50%')).toBeTruthy();
    expect(screen.getByText('▼ -50%')).toBeTruthy();
    // စုစုပေါင်း 1,200 → 1,600 = +33.3%
    expect(screen.getByText('▲ +33.3%')).toBeTruthy();
  });

  it('ယခင်လမရှသောလ (ပထမဆုံးလ) တွင် % အစား "—" ပြသည်', () => {
    mount({ data: [{ period: '2026-09', sale_amount: 150_000_000 }] });
    expect(screen.getAllByText('—')).toHaveLength(4);   // ဂျက် ၄ ခုစလုံး
  });

  it('ဒီလမဟုတ်သောလ ဖြစ်လျှင် "နောက်ဆုံး မှတ်တမ်းလ" ဟု အမှတ်အသားပြသည်', () => {
    mount({ data: [{ period: '2020-01', sale_amount: 10_000_000 }] });
    expect(screen.getByText('နောက်ဆုံး မှတ်တမ်းလ')).toBeTruthy();
    expect(screen.queryByText('ဒီလ')).toBeNull();
  });

  it('spark bar ကို နောက်ဆုံး N လပဲ ဆွဲပြသည်', () => {
    mount({ data: rows2, sparkMonths: 2 });
    const bars = [...document.querySelectorAll('[title]')].filter((el) => /^\d{4}-\d{2} · /.test(el.getAttribute('title')));
    expect(bars).toHaveLength(2);
  });

  it('"အစီရင်ခံစာ" ခလုတ် ပါဝင်သည်', () => {
    mount({ data: rows2 });
    expect(screen.getByText(/အစီရင်ခံစာ/)).toBeTruthy();
  });

  it('data မရှိလျှင် empty state ပြသည်', () => {
    mount({ data: [] });
    expect(screen.getByText('အရောင်း/ငှား မှတ်တမ်း မရှိပါ')).toBeTruthy();
  });
});