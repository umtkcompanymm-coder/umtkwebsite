// Regression test — 💰 တွက်စက် (/loan-calculator?price=…&currency=…&tab=…)
//
//  ကာကွယ်သည့် bug: query ကို mount အချိန်သာ ဖတ်ခဲ့လို့ SPA navigation ဖြင့်
//  (စာရင်း အသေးစိတ်မှ “ဤဈေးနှင့် တွက်ရန်” လင့် → /loan-calculator?price=…)
//  ရောက်လာချိန် component ပြန် render မဖြစ်ဘဲ ဈေးဟောင်း ကျန်နေခဲ့သည်။
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import LoanCalculator from './LoanCalculator.jsx';
import { LangProvider } from '../../context/LangContext.jsx';
import { ToastProvider } from '../../components/Toast.jsx';

vi.mock('../../api.js', () => ({
  api: { get: vi.fn(async () => ({})), post: vi.fn(async () => ({})) },
  setMoneyUnit: vi.fn(),
  formatMMKAmount: (n) => String(n),
}));

// စာရင်း အသေးစိတ်မှ လင့်ကို တုပရန် — လင့်နှိပ်သည်နှင့် တူညီသော route သို့ query အသစ်ဖြင့် ရောက်သည်
function LinkLike() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate('/loan-calculator?price=1200000000&currency=MMK&tab=loan')}>
      other listing
    </button>
  );
}

function renderPage(entries = ['/loan-calculator?price=650000000']) {
  return render(
    <MemoryRouter initialEntries={entries} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <ToastProvider>
          <Routes>
            <Route path="/loan-calculator" element={<><LinkLike /><LoanCalculator /></>} />
          </Routes>
        </ToastProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

describe('LoanCalculator — URL query မှ ဖြည့်သည့် တန်ဖိုးများ', () => {
  // ⚠️ ဈေးကို "သိန်း" ဖြင့် ပြသည် (default ယူနစ်) — 650,000,000 ကျပ် = 6,500 သိန်း
  // (သုည များစွာ ရိုက်ရခြင်း မှားတတ်သဖြင့် 2026-12-11 တွင် ယူနစ် ထည့်ပြီး default သိန်း ဖြစ်သည်)
  it('prefills the price from the query on first load (သိန်း ဖြင့် ပြ)', () => {
    renderPage();
    expect(screen.getByLabelText('အိမ်ခြံမြေဈေး').value).toBe('6,500');
  });

  it('re-applies the query when a client-side link arrives with a new price', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByLabelText('အိမ်ခြံမြေဈေး').value).toBe('6,500');

    await user.click(screen.getByRole('button', { name: 'other listing' }));

    // query အသစ်အတိုင်း ဈေး ပြောင်းရမည် (မပြောင်းလျှင် ဈေးဟောင်းဖြင့် တွက်နေမည် — မှားသော အဖြေ)
    await waitFor(() => expect(screen.getByLabelText('အိမ်ခြံမြေဈေး').value).toBe('12,000'));
  });

  it('သိန်း 100 ရိုက်လျှင် ကျပ် 10,000,000 အဖြစ် တွက် (သုည များစွာ ရိုက်ရန် မလို)', async () => {
    const user = userEvent.setup();
    renderPage(['/loan-calculator']);
    const input = screen.getByLabelText('အိမ်ခြံမြေဈေး');
    await user.clear(input);
    await user.type(input, '100');
    // ရိုက်ထားသည့် တန်ဖိုး ကျပ် အပြည့်အစုံကို hint တွင် ပြရမည်
    expect(screen.getByText(/10,000,000/)).toBeTruthy();
  });
});
