// 📊 admin — Index အသုံးပြုမှု trend စာမျက်နှာ (api mock · server မလို)
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { LangProvider } from '../../context/LangContext.jsx';

vi.mock('../../api.js', () => ({
  api: { get: vi.fn() },
  fmtDateTime: (s) => `DT:${s}`,
}));

const { api } = await import('../../api.js');
const { default: IndexUsagePage } = await import('./IndexUsagePage.jsx');

const renderPage = () => render(
  <LangProvider><IndexUsagePage /></LangProvider>,
);

const report = {
  at: '2026-11-12T00:00:00.000Z',
  min_row_growth: 100,
  big_rows: 1000,
  summary: { tables: 2, indexes: 5, total_size_b: 2097152, dups: 1, unused_on_big: 0, scanned: 2, growing_unused: 1 },
  tables: [
    {
      table: 'properties', rows: 5000, size_b: 1048576,
      indexes: [{ idx: 'idx_props_status', scans: 40, rows: 5000, size: '16 kB', size_b: 16384, cols: ['status'], prim: false, uniq: false, dup: null, unused: false, d_scans: 30, d_rows: 4900 }],
    },
  ],
  trend: {
    baseline: false,
    since: '2026-11-01T00:00:00.000Z',
    top: [{ key: 'properties.idx_props_status', d_scans: 30, d_rows: 4900 }],
    growing_unused: [{ key: 'properties.idx_never_used', d_rows: 1500, size_b: 32768, scans: 0 }],
    added: [], removed: [],
  },
  history: { count: 4, earliest: '2026-11-01T00:00:00.000Z', latest: '2026-11-12T00:00:00.000Z', source: '/var/lib/umtk/index-usage-history.jsonl' },
};

beforeEach(() => { api.get.mockResolvedValue(report); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('IndexUsagePage — 📊 trend စာမျက်နှာ', () => {
  it('API ကို ခေါ်၍ အနှစ်ချုပ် · ဖတ်မှု တိုးမှု · တန်း တိုးလာသော်လည်း ဖတ်မှု 0 ကို ပြ', async () => {
    renderPage();
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(api.get.mock.calls[0][0]).toMatch(/^\/api\/admin\/index-usage\?minGrowth=/);
    // ခေါင်းစဉ် + အနှစ်ချုပ် တန်ဖိုးများ
    expect(await screen.findByText(/အညွှန်း အသုံးပြုမှု/)).toBeTruthy();
    const body = document.body.textContent;
    expect(body).toMatch(/တန်း တိုးလာသော်လည်း ဖတ်မှု 0/);
    // ⚠ သတိပေးချက် — အညွှန်း အမည် + တန်း တိုးမှု
    expect(body).toMatch(/properties\.idx_never_used/);
    expect(body).toMatch(/တန်း \+1500/);
    // 📈 ဖတ်မှု တိုးမှု ဇယား
    expect(body).toMatch(/properties\.idx_props_status/);
    expect(body).toMatch(/\+30/);
    // snapshot အခြေအနေ
    expect(body).toMatch(/DT:2026-11-01T00:00:00.000Z/);
  });

  it('snapshot မ ရှိလျှင် trend အစား ရှင်းလင်းသည့် စာသား ပြ', async () => {
    api.get.mockResolvedValue({
      ...report,
      trend: { ...report.trend, baseline: true, top: [], growing_unused: [] },
      history: { count: 0, earliest: null, latest: null, source: null },
    });
    renderPage();
    await screen.findByText(/အညွှန်း အသုံးပြုမှု/);
    expect(document.body.textContent).toMatch(/snapshot မ ရှိသေးပါ/);
  });

  it('အမှား ပြန်လျှင် role=alert ဖြင့် ပြ (crash မ ဖြစ်)', async () => {
    api.get.mockRejectedValue(new Error('permission denied'));
    renderPage();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/permission denied/);
  });
});
