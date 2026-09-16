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
  it('prefills the price from the query on first load', () => {
    renderPage();
    expect(screen.getByLabelText('အိမ်ခြံမြေဈေး').value).toBe('650000000');
  });

  it('re-applies the query when a client-side link arrives with a new price', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByLabelText('အိမ်ခြံမြေဈေး').value).toBe('650000000');

    await user.click(screen.getByRole('button', { name: 'other listing' }));

    // query အသစ်အတိုင်း ဈေး ပြောင်းရမည် (မပြောင်းလျှင် ဈေးဟောင်းဖြင့် တွက်နေမည် — မှားသော အဖြေ)
    await waitFor(() => expect(screen.getByLabelText('အိမ်ခြံမြေဈေး').value).toBe('1200000000'));
  });
});
