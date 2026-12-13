// Integration test — public /wanted page (ဝယ်လိုသည့် စာရင်း တင်ရန်)
//
//  ကာကွယ်သည့် အချက် ၃ ခု:
//   ၁။ form သည် `POST /api/public/wanted` သို့ ဖောင်တန်ဖိုးများအတိုင်း ပို့သည် (field mapping မှားလျှင် ဖမ်း)
//   ၂။ အမည် မထည့်ဘဲ (server schema ကျ) ပို့လျှင် **မပို့** — toast warning သာ
//   ၃။ ဖုန်း/အီးမေးလ် နှစ်ခုလုံး အလွတ်ဖြစ်လျှင် **မပို့** — ဆက်သွယ်နိုင်မည် မဟုတ်သဖြင့် (server CRM link လည်း မရ)
//   ၄။ ဆက်သွယ်ရေး အချက်အလက် (ဖုန်း/အီးမေးလ်/မက်ဆေ့ချ် လင့်) သည် ဤစာမျက်နှာတွင်ပါ ရှိသည် —
//      header nav မှ “ဆက်သွယ်ရန်” ကို ဖြုတ်လိုက်ပြီး ဤနေရာတွင် ပေါင်းထားသဖြင့်
//      (လင့် ပြတ်သွားလျှင် ဆက်သွယ်ရန် လမ်းကြောင်း ဆုံးရှုံးမည်)။
//  အောင်မြင်လျှင် form နေရာတွင် success panel (ရလဒ် link များနှင့်) ပြသည် — form ပျောက်သည်။
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server.js';
import SiteWanted from './SiteWanted.jsx';
import { ToastProvider } from '../../components/Toast.jsx';
import { LangProvider } from '../../context/LangContext.jsx';
import { SettingsProvider } from '../../context/SettingsContext.jsx';

function renderPage() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <SettingsProvider>
          <ToastProvider>
            <SiteWanted />
          </ToastProvider>
        </SettingsProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

// brand settings — page က company name ကို ပြသည် (API မခေါ်ဘဲ deterministic ဖြစ်ရန်)
const settingsHandler = http.get('/api/settings', () =>
  HttpResponse.json({ settings: { company_name: 'တောင်သာစံ အိမ်ခြံမြေ', phone: '09761899991' } })
);

describe('SiteWanted — public wanted-listing page', () => {
  it('renders the dedicated page (not a Contact-page section) with the form', async () => {
    server.use(settingsHandler);
    renderPage();
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy();
    expect(screen.getByLabelText('အမည် *')).toBeTruthy();
    expect(screen.getByLabelText('ဖုန်း')).toBeTruthy();
    // page ခွဲဖြစ်ကြောင်း — ကိုယ်ပိုင် URL မှ link များ ရှိသည်
    expect(screen.getByRole('button', { name: /ဝယ်လိုသည့် စာရင်း တင်မည်/ })).toBeTruthy();
  });

  it('posts the filled values to /api/public/wanted and swaps the form for the success panel', async () => {
    let body = null;
    server.use(
      settingsHandler,
      http.post('/api/public/wanted', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ok: true, message: 'ဝယ်လိုသည့် စာရင်း တင်ပြီးပါပြီ — အကျိုးဆောင် အဖွဲ့က မကြာမီ ဆက်သွယ်ပါမည်' });
      })
    );
    const user = userEvent.setup();
    renderPage();

    await user.type(await screen.findByLabelText('အမည် *'), 'ဦးမောင်မောင်');
    await user.type(screen.getByLabelText('ဖုန်း'), '09775541222');
    await user.type(screen.getByLabelText('မြို့နယ်'), 'ဗဟန်း');
    // 💰 ဘတ်ဂျက်ကို သိန်း ဖြင့် ရိုက်ထည့်သည် — ပို့လိုက်သော တန်ဖိုးသည် ကျပ် (×100,000) ဖြစ်ရမည်
    await user.type(screen.getByLabelText(/ဘတ်ဂျက် \(အနိမ့်\)/), '100');
    await user.type(screen.getByLabelText(/ဘတ်ဂျက် \(အမြင့်\)/), '1000');
    await user.click(screen.getByRole('button', { name: /ဝယ်လိုသည့် စာရင်း တင်မည်/ }));

    await waitFor(() => expect(body).toBeTruthy());
    expect(body.name).toBe('ဦးမောင်မောင်');
    expect(body.phone).toBe('09775541222');
    expect(body.township).toBe('ဗဟန်း');
    expect(body.purpose).toBe('sale');
    expect(body.currency).toBe('MMK');
    expect(String(body.budget_min)).toBe('10000000');
    expect(String(body.budget_max)).toBe('100000000');

    // success panel — form ပျောက်၍ လမ်းညွှန် link များ ကျန်သည်
    // (စာသားကို text match ဖြင့် မရှာပါ — toast တွင် အလားတူ စာသား ရှိနေသဖြင့် "multiple elements" ဖြစ်သည်)
    expect(await screen.findByRole('link', { name: 'လက်ရှိ စာရင်းများ ကြည့်ရန်' })).toBeTruthy();
    expect(screen.queryByLabelText('အမည် *')).toBeNull();
    expect(screen.getByRole('button', { name: 'နောက်တစ်ခု တင်ရန်' })).toBeTruthy();
  });

  it('carries the contact block itself (contact is merged into this page)', async () => {
    server.use(settingsHandler);
    renderPage();
    await screen.findByRole('heading', { level: 1 });
    // settings မှ ဖုန်းနံပါတ် — SocialLinks က tel: link အဖြစ် ဆွဲပေးသည် (ဆိုရှယ်/အီးမေးလ် မထည့်ထားလျှင် မပေါ်)
    expect(await screen.findByRole('link', { name: /09761899991/ })).toBeTruthy();
    // မက်ဆေ့ချ် ပုံစံ (/contact) သို့ လင့် — form အပြည့်အစုံ လိုသူများအတွက်
    // ဆက်သွယ်ရန် ဖောင် — /about (“ဆက်သွယ်ရန်” အပိုင်း) ထဲ ပေါင်းထားသည့် anchor
    expect(screen.getByRole('link', { name: 'မက်ဆေ့ချ် ပေးပို့ရန်' }).getAttribute('href')).toBe('/about#contact');
  });

  it('does not post when the name is missing (schema guard)', async () => {
    const post = vi.fn();
    server.use(settingsHandler, http.post('/api/public/wanted', () => { post(); return HttpResponse.json({ ok: true }); }));
    const user = userEvent.setup();
    renderPage();

    await user.type(await screen.findByLabelText('ဖုန်း'), '09775541222');
    await user.click(screen.getByRole('button', { name: /ဝယ်လိုသည့် စာရင်း တင်မည်/ }));

    expect(await screen.findByText(/အမည် ထည့်ရပါမည်/)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('does not post when neither phone nor email is given (no way to reach the buyer)', async () => {
    const post = vi.fn();
    server.use(settingsHandler, http.post('/api/public/wanted', () => { post(); return HttpResponse.json({ ok: true }); }));
    const user = userEvent.setup();
    renderPage();

    await user.type(await screen.findByLabelText('အမည် *'), 'ဒေါ်ခင်');
    await user.click(screen.getByRole('button', { name: /ဝယ်လိုသည့် စာရင်း တင်မည်/ }));

    // wantedSchema ၏ refine — ဖုန်း/အီးမေးလ် အနည်းဆုံး တစ်ခု လိုသည် (ဆက်သွယ်နိုင်ရန်)
    expect(await screen.findByText(/ဖုန်းနံပါတ် သို့မဟုတ် အီးမေးလ် ထည့်ရပါမည်/)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });
});
