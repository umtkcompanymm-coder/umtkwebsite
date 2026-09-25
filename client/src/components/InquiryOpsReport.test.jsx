// ============================================================
//  📊 InquiryOpsReport — Reports → 📨 မေးမြန်းချက် အလုပ်အတွက် tab
// ------------------------------------------------------------
//  ဤ guard က ဖမ်းသည့် အချက်များ —
//   (က) endpoint `/api/admin/inquiries/report` ကို ကာလ (from/to) နှင့်တကွ ခေါ်ကြောင်း
//       (server api-sync guard သည် path/method ကို စစ်ပြီးသား — ဤနေရာတွင် ကာလ param စစ်သည်)၊
//   (ခ) server မှ ပြန်လာသည့် field အမည်များ (summary.channels.staff.daily) ကို UI က တကယ် ဖတ်ကြောင်း —
//       server တွင် ကော်လံအမည် ပြောင်းလျှင် (သို့) UI တွင် typo ဖြစ်လျှင် "—" များ ကျန်နေမည်။
//   (ဂ) မိနစ် → နာရီ/ရက် ပြောင်းပြမှု (fmtMins) မှန်ကြောင်း — နံပါတ်ကြီးများ ရှုပ်မနေစေရ။
// ============================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import InquiryOpsReport, { fmtMins } from './InquiryOpsReport.jsx';
import { LangProvider } from '../context/LangContext.jsx';

// recharts ကို jsdom တွင် ဆွဲရန် မလိုအပ် — chart နေရာတွင် marker သာ
vi.mock('./Charts.jsx', () => ({ SimpleBarChart: () => <div data-testid="daily-chart" /> }));

const REPORT = {
  range: { from: '2026-03-25', to: '2026-09-25' },
  summary: {
    total: 12, company: 9, agent: 3, new: 4, contacted: 3, closed: 5,
    assigned: 8, accepted: 6, pending_accept: 2, unassigned: 4, backlog: 2,
    avg_accept_min: 200, replied: 7, avg_first_reply_min: 30,
  },
  channels: [
    { routed_to: 'company', total: 9, new: 3, contacted: 2, closed: 4, assigned: 8, accepted: 6, pending_accept: 2, avg_accept_min: 200, replied: 6, avg_first_reply_min: 30 },
    { routed_to: 'agent', total: 3, new: 1, contacted: 1, closed: 1, assigned: 0, accepted: 0, pending_accept: 0, avg_accept_min: null, replied: 1, avg_first_reply_min: 45 },
  ],
  staff: [
    { user_id: 1, name: 'Administrator', assigned: 8, accepted: 6, pending_accept: 2, closed: 4, avg_accept_min: 200, replies: 7, avg_first_reply_min: 25, accept_rate: 75 },
  ],
  daily: [
    { d: '2026-09-24', total: 2, company: 1, agent: 1 },
    { d: '2026-09-25', total: 3, company: 3, agent: 0 },
  ],
};

const get = vi.fn(async () => REPORT);
vi.mock('../api.js', () => ({
  api: { get: (...a) => get(...a) },
}));

const renderReport = () => render(<LangProvider><InquiryOpsReport /></LangProvider>);

describe('InquiryOpsReport — အစီရင်ခံစာ တန်ဖိုးများ', () => {
  beforeEach(() => { get.mockClear(); });

  it('endpoint ကို ကာလ (from/to) နှင့် ခေါ်ပြီး ခြုံငုံ ကိန်းများ ပြသည်', async () => {
    renderReport();
    await waitFor(() => expect(screen.getByText(/Administrator/)).toBeTruthy(), { timeout: 5000 });
    const url = String(get.mock.calls[0][0]);
    expect(url).toContain('/api/admin/inquiries/report?');
    expect(url).toMatch(/from=\d{4}-\d{2}-\d{2}/);
    expect(url).toMatch(/to=\d{4}-\d{2}-\d{2}/);

    expect(screen.getByText(/12/), 'total ပြရမည်').toBeTruthy();
    // 200 မိနစ် → ၃ နာရီ ၂၀ မိနစ်
    expect(screen.getAllByText(/3 .*20/).length).toBeGreaterThan(0);
  });

  it('လမ်းကြောင်း ၂ ခု (Company · Agent) နှင့် ဝန်ထမ်း တစ်ဦးချင်း တန်းများ ပြသည်', async () => {
    renderReport();
    await waitFor(() => expect(screen.getByText(/Administrator/)).toBeTruthy(), { timeout: 5000 });
    expect(screen.getAllByText(/🏢 Company/).length, 'Company / Agent channel များ ပြရမည်').toBeGreaterThan(0);
    expect(screen.getAllByText(/🏪 Agent/).length).toBeGreaterThan(0);
    // လမ်းကြောင်း တန်း ၂ ခု + ဝန်ထမ်း တန်း ၁ ခု — accept rate 75% (ခွဲခံရ ၈ အနက် လက်ခံ ၆)
    expect(screen.getAllByText(/75%/).length).toBeGreaterThan(0);
    // ဝန်ထမ်း၏ ပျမ်းမျှ ပထမ ဖြေဆိုချိန် = ၂၅ မိနစ် (channel များ၏ ၃၀/၄၅ နှင့် မတူ — တန်ဖိုး တကယ် ဖတ်ကြောင်း)
    expect(screen.getByText(/25 မိနစ်/)).toBeTruthy();
    expect(screen.getByTestId('daily-chart')).toBeTruthy();
  });

  it('ဗလာ အခြေအနေ — မေးမြန်းချက် မရှိလျှင် စာသားဖြင့် ပြသည် (chart/table ဗလာ မထားရ)', async () => {
    get.mockResolvedValueOnce({
      range: { from: null, to: null },
      summary: { total: 0, company: 0, agent: 0, new: 0, contacted: 0, closed: 0, assigned: 0, accepted: 0, pending_accept: 0, unassigned: 0, backlog: 0, avg_accept_min: null, replied: 0, avg_first_reply_min: null },
      channels: [], staff: [], daily: [],
    });
    renderReport();
    await waitFor(() => expect(screen.getAllByText(/ဤကာလအတွင်း မေးမြန်းချက် မရှိပါ/).length).toBeGreaterThan(0), { timeout: 5000 });
    expect(screen.getByText(/ဤကာလအတွင်း ခွဲဝေမှု မရှိပါ/)).toBeTruthy();
    expect(screen.queryByTestId('daily-chart')).toBeNull();
  });
});

describe('fmtMins — မိနစ် → ဖတ်လွယ်သော ကြာချိန်', () => {
  const t = (k) => k; // LangProvider မပါဘဲ key အတိုင်း ပြန်သည်
  it('မိနစ် · နာရီ · ရက် အဆင့်ဆင့် ပြောင်းပြသည်', () => {
    expect(fmtMins(0, t)).toBe('0 မိနစ်');
    expect(fmtMins(45, t)).toBe('45 မိနစ်');
    expect(fmtMins(60, t)).toBe('1 နာရီ 0 မိနစ်');
    expect(fmtMins(200, t)).toBe('3 နာရီ 20 မိနစ်');
    expect(fmtMins(3000, t)).toBe('2 ရက် 2 နာရီ'); // 3000 min = 50h = 2d 2h
  });
  it('တန်ဖိုး မရှိလျှင် — ပြသည် (NaN မထုတ်ရ)', () => {
    expect(fmtMins(null, t)).toBe('—');
    expect(fmtMins(undefined, t)).toBe('—');
    expect(fmtMins('abc', t)).toBe('—');
  });
});
