// Integration test — Public Listing (/properties) ဈေးနှုန်း dropdown
//
//  ကာကွယ်သည့် အချက်:
//   ၁။ ဈေးအနည်းဆုံး/အများဆုံး は number input မဟုတ် — dropdown (SearchableSelect) ဖြစ်ရမည်
//   ၂။ dropdown တွင် ရွေးလိုက်လျှင် API သို့ ကျပ် (သိန်း × 100000) အဖြစ် ပို့ရမည် —
//      URL param `min_price`/`max_price` (သိန်း) contract မပြောင်းပါ
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server.js';
import Listing from './Listing.jsx';
import { LangProvider } from '../../context/LangContext.jsx';
import { AuthProvider } from '../../context/AuthContext.jsx';
import { ToastProvider } from '../../components/Toast.jsx';

function renderPage() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <ToastProvider>
            <Listing />
          </ToastProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

describe('Listing — ဈေးနှုန်း dropdown', () => {
  it('renders min/max price dropdowns (not number inputs) and sends lakh→kyat on select', async () => {
    const seen = [];
    server.use(http.get('/api/public/properties', ({ request }) => {
      const u = new URL(request.url);
      seen.push({ min: u.searchParams.get('min_price'), max: u.searchParams.get('max_price') });
      return HttpResponse.json({
        items: [], total: 0, townships: [], regions: [], wards: [], wardByTownship: {}, townshipByRegion: {},
      });
    }));
    const user = userEvent.setup();
    renderPage();

    // trigger စာသား — တန်ဖိုး မရွေးရသေးလျှင် placeholder (ဈေးအနည်းဆုံး/အများဆုံး (သိန်း)) · menu ထဲမှာ emptyLabel (ဈေးနှုန်း (မှ)/(အတွင်း)) ရှိသည်
    const minTrigger = await screen.findByText('ဈေးအနည်းဆုံး (သိန်း)', { exact: true }, { timeout: 5000 });
    const maxTrigger = screen.getByText('ဈေးအများဆုံး (သိန်း)', { exact: true });
    // 🔢 ဈေး number input မရှိရ (အခြား number input များ ရှိနိုင်သော်လည်း sf-price ထဲတွင်တော့ dropdown သာ)
    expect(document.querySelector('.sf-price input[type="number"]')).toBeFalsy();
    expect(document.querySelector('.sf-price .searchable-select')).toBeTruthy();

    await user.click(minTrigger);
    // menu ထဲတွင် emptyLabel + step စာရင်း ရှိရမည်
    expect(await screen.findByText('ဈေးနှုန်း (မှ)', { exact: true })).toBeTruthy();
    const opt = await screen.findByText('1,000 (သိန်း)');
    await user.click(opt);

    await waitFor(() => {
      expect(seen.some((s) => s.min === '100000000')).toBe(true); // 1000 သိန်း × 100000
    });

    // အများဆုံး dropdown — အမြင့်ဆုံး step တွင် "နှင့်အထက်" ပါရမည်
    await user.click(maxTrigger);
    const top = await screen.findByText('100,000 (သိန်း) နှင့်အထက်');
    await user.click(top);
    await waitFor(() => {
      expect(seen.some((s) => s.max === '10000000000')).toBe(true); // 100000 သိန်း × 100000
    });
  }, 20000);
});
