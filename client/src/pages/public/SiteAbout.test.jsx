// Integration test — /about စာမျက်နှာ (ယခင် /contact ဒကို ပေါင်းထားသည့်နေရာ)
//
//  ကာကွယ်သည့် အချက် ၃ ခု:
//   ၁။ #contact anchor ရှိသည် — /contact မှ ပြန်ညွှန်းလျှင် (App.jsx) ဤနေရာသို့ တိုက်ရိုက် ကျရောက်ရန်
//   ၂။ မေးမြန်းချက် ဖောင် (အမည်/ဖုန်း/အီးမေးလ်/မက်ဆေ့ချ်) ဤစာမျက်နှာတွင်ပင် ရှိသည် — ဆက်သွယ်ရေး tab ဖျောက်ထား
//      သဖြင့် ဖောင် ပျောက်လျှင် ဆက်သွယ်လမ်းကြောင်း လုံးဝ ဆုံးရှုံးမည်
//   ၃။ ဆက်သွယ်နိုင်သည့် လမ်းကြောင်း မပါဘဲ (ဖုန်း/အီးမေးလ် နှစ်ခုလုံး အလွတ်) ပို့လျှင် **မပို့** — server schema အတိုင်း
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server.js';
import SiteAbout from './SiteAbout.jsx';
import { ToastProvider } from '../../components/Toast.jsx';
import { LangProvider } from '../../context/LangContext.jsx';
import { SettingsProvider } from '../../context/SettingsContext.jsx';

function renderPage() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <SettingsProvider>
          <ToastProvider>
            <SiteAbout />
          </ToastProvider>
        </SettingsProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

// testimonials + brand settings — API ကို msw ဖြင့် အလွတ် ပြန်သည် (deterministic render)
const apiHandler = http.get('/api/settings', () =>
  HttpResponse.json({ settings: { company_name: 'တောင်သာစံ အိမ်ခြံမြေ', phone: '09761899991' } })
);
const testimonialsHandler = http.get('/api/public/testimonials', () =>
  HttpResponse.json({ items: [] })
);

// စာမျက်နှာတွင် ဖောင် ၂ ခု ရှိသည် (ချီးကျူးစာ + မေးမြန်းချက်) — query များကို #contact အပိုင်းအတွင်းသာ ကန့်သတ်သည်
function contactBlock(container) {
  const el = container.querySelector('#contact');
  if (!el) throw new Error('#contact anchor မတွေ့ပါ — /contact မှ ပြန်ညွှန်းလျှင် ကျရောက်မည့် နေရာ ပျောက်နေသည်');
  return within(el);
}

describe('SiteAbout — ဆက်သွယ်ရန် ပေါင်းထားသော စာမျက်နှာ', () => {
  it('renders the contact anchor and the inquiry form (merged from the old /contact page)', async () => {
    server.use(apiHandler, testimonialsHandler);
    const { container } = renderPage();
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy();

    // /contact → /about#contact anchor — App.jsx က ဤ id သို့ ပြန်ညွှန်းသည်
    const contact = contactBlock(container);
    expect(contact.getByRole('heading', { level: 2, name: 'ဆက်သွယ်ရန်' })).toBeTruthy();
    // ဖောင် — ယခင် /contact စာမျက်နှာ၏ field များ
    expect(contact.getByLabelText('အမည် *')).toBeTruthy();
    expect(contact.getByLabelText('ဖုန်း')).toBeTruthy();
    // 📧 အီးမေးလ် = မဖြစ်မနေ (စာ ပြန်ရန် အဓိက လမ်းကြောင်း)
    expect(contact.getByLabelText('အီးမေးလ် *')).toBeTruthy();
    expect(contact.getByLabelText('မက်ဆေ့ချ်')).toBeTruthy();
    expect(contact.getByRole('button', { name: 'ပေးပို့မည်' })).toBeTruthy();
  });

  it('posts the inquiry and swaps the form for a sent confirmation', async () => {
    let body = null;
    server.use(
      apiHandler,
      testimonialsHandler,
      http.post('/api/public/inquiries', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ok: true });
      })
    );
    const user = userEvent.setup();
    const { container } = renderPage();
    await screen.findByRole('heading', { level: 1 });
    const contact = contactBlock(container);

    await user.type(contact.getByLabelText('အမည် *'), 'ဦးမောင်မောင်');
    await user.type(contact.getByLabelText('ဖုန်း'), '09775541222');
    await user.type(contact.getByLabelText('အီးမေးလ် *'), 'maungmaung@example.com');
    await user.type(contact.getByLabelText('မက်ဆေ့ချ်'), 'ဗဟန်းမြို့နယ်မှာ တိုက်ခန်း ရှိလား');
    await user.click(contact.getByRole('button', { name: 'ပေးပို့မည်' }));

    await waitFor(() => expect(body).toBeTruthy());
    expect(body.name).toBe('ဦးမောင်မောင်');
    expect(body.phone).toBe('09775541222');
    expect(body.email).toBe('maungmaung@example.com');

    // ပို့ပြီးလျှင် ဖောင် ပြောက်၍ အောင်မြင်မှု စာသား (ပြန်ပို့မရခြင်း မဖြစ်စေရ)
    expect(await screen.findByRole('button', { name: 'နောက်တစ်ခု ပို့ရန်' })).toBeTruthy();
    expect(screen.queryByLabelText('မက်ဆေ့ချ်')).toBeNull();
  });

  it('does not post without an email (email is required — replies go by email)', async () => {
    const post = vi.fn();
    server.use(
      apiHandler,
      testimonialsHandler,
      http.post('/api/public/inquiries', () => { post(); return HttpResponse.json({ ok: true }); })
    );
    const user = userEvent.setup();
    const { container } = renderPage();
    await screen.findByRole('heading', { level: 1 });
    const contact = contactBlock(container);

    await user.type(contact.getByLabelText('အမည် *'), 'ဒေါ်ခင်');
    await user.click(contact.getByRole('button', { name: 'ပေးပို့မည်' }));

    // inquirySchema — အီးမေးလ် မဖြစ်မနေ
    expect(await screen.findByText(/အီးမေးလ် ထည့်ရပါမည်/)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });
});
