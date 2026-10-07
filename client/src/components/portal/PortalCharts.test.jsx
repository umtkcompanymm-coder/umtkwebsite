// PortalCharts — render guard tests (Agent Portal Dashboard)
// ကာသည့် အချက်များ ·
//  · ဒီလ ဂျက် ၄ ခု (views · inquiries · listings · deals) + MoM % ·
//  · လအလိုက် / အခြေအနေ / မြို့နယ် ဇယား ခေါင်းစဉ်များ ·
//  · မြို့နယ် ဒေတာမရှိလျှင် အဲဒီ chart မပေါ် ·
//  · အချက်အလက်မရှသေးလျှင် empty state
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LangProvider } from '../../context/LangContext.jsx';
import PortalCharts from './PortalCharts.jsx';

// recharts ကို jsdom တွင် ဆွဲရန် မလိုအပ် (ResizeObserver မရှိ) — chart နေရာတွင် marker သာ
vi.mock('../Charts.jsx', () => ({
  GroupedBarChart: () => <div data-testid="trend-chart" />,
  SimpleBarChart: () => <div data-testid="township-chart" />,
  DonutChart: () => <div data-testid="status-donut" />,
  barChartHeight: () => 200,
}));

afterEach(cleanup);

function mount(props) {
  return render(
    <MemoryRouter>
      <LangProvider>
        <PortalCharts {...props} />
      </LangProvider>
    </MemoryRouter>,
  );
}

const analytics = {
  items: [
    { period: '2026-09', views: 100, inquiries: 4, listings: 2, deals: 1 },
    { period: '2026-10', views: 150, inquiries: 6, listings: 1, deals: 2 },
  ],
  by_status: [{ status: 'available', n: 3 }, { status: 'sold', n: 1 }],
  by_township: [{ label: 'ရန်ကုန်', n: 3 }, { label: 'မြို့လယ်', n: 1 }],
};

describe('PortalCharts', () => {
  it('ဒီလ ဂျက် ၄ ခု ကို ပြသည် (ကိုယ့် data သာ)', () => {
    mount({ data: analytics });
    expect(screen.getByText('ဒီလ ငွေကြေးအခြေအနေ')).toBeTruthy();
    // ဒီလ = လကွက်လက · views 150 · inquiries 6 · listings 1 · deals 2
    expect(screen.getByText('150')).toBeTruthy();
    expect(screen.getByText('6')).toBeTruthy();
    expect(screen.getByTestId('trend-chart')).toBeTruthy();
    expect(screen.getByTestId('status-donut')).toBeTruthy();
  });

  it('ယခင်လနှင့် ပြောင်းလဲမှု % ပြသည် (views 100 → 150 = +50%)', () => {
    mount({ data: analytics });
    expect(screen.getAllByText('▲ +50%').length).toBe(2);   // views · inquiries
    expect(screen.getByText('▼ -50%')).toBeTruthy();       // listings 2 → 1
    expect(screen.getByText('▲ +100%')).toBeTruthy();      // deals 1 → 2
  });

  it('ဇယား ခေါင်းစဉ် ၃ ခု ပြသည်', () => {
    mount({ data: analytics });
    expect(screen.getByText('လအလိုက် ကြည့်ရှုမှု နှင့် မေးမြန်းချက်')).toBeTruthy();
    expect(screen.getByText('စာရင်း အခြေအနေ ဖြန့်ဖြူးမှု')).toBeTruthy();
    expect(screen.getByText('မြို့နယ်အလိုက် စာရင်း အရေအတွက်')).toBeTruthy();
    expect(screen.getByTestId('township-chart')).toBeTruthy();
  });

  it('မြို့နယ် ဒေတာမရှိလျှင် အဲဒီ chart မပြသည်', () => {
    mount({ data: { ...analytics, by_township: [] } });
    expect(screen.queryByText('မြို့နယ်အလိုက် စာရင်း အရေအတွက်')).toBeNull();
  });

  it('အချက်အလက်မရှသေးလျှင် empty state ပြသည်', () => {
    mount({ data: { items: [], by_status: [], by_township: [] } });
    expect(screen.getByText(/ကိုယ့်စာရင်း ဇယားများ/)).toBeTruthy();
    expect(screen.getByText('အချက်အလက် မရှိသေးပါ')).toBeTruthy();
  });

  it('data မရှိလျှင်လည်း မဖျက်ခြင်း (graceful)', () => {
    mount({ data: null });
    expect(screen.getByText('အချက်အလက် မရှိသေးပါ')).toBeTruthy();
  });
});