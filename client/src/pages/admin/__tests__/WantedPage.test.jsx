// Integration test — Admin Wanted page multi-match + mail send (§047)
//   1။ detail modal တွင် စာရင်း တစ်ခုထက်ပို တွဲနိုင်ပြီး chip စာရင်း ပြသည်
//   2။ ✉️ Mail ပို့မည် ခလုတ် → POST /api/admin/wanted/:id/email ကို ခေါ်သည်
//   3။ Mail modal တွင် လက်ခံသူ email / ခေါင်းစဉ် / မက်ဆေ့ချ် ထည့်နိုင်သည်
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { LangProvider } from '../../../context/LangContext.jsx';
import { AuthProvider } from '../../../context/AuthContext.jsx';
import { SettingsProvider } from '../../../context/SettingsContext.jsx';
import { ToastProvider } from '../../../components/Toast.jsx';
import { ConfirmProvider } from '../../../components/ConfirmDialog.jsx';
import WantedPage from '../WantedPage.jsx';

const WANTED = {
  id: 42,
  name: 'Buyer Tester',
  phone: '09998887777',
  email: 'buyer@example.com',
  property_type: 'house',
  purpose: 'sale',
  region: 'ရန်ကုန်',
  township: 'မရမ်းကုန်း',
  budget_min: null,
  budget_max: null,
  currency: 'MMK',
  notes: '',
  status: 'new',
  matched_property_id: null,
  matched_properties: [],
  created_at: '2026-12-15T10:00:00.000Z',
  updated_at: '2026-12-15T10:00:00.000Z',
};
const PROPS = [
  { id: 101, code: 'PR-0101', title: 'Match House One', township: 'မရမ်းကုန်း' },
  { id: 102, code: 'PR-0102', title: 'Match House Two', township: 'မရမ်းကုန်း' },
];

const patches = [];
const mails = [];

const server = setupServer(
  http.get('*/api/settings', () => HttpResponse.json({ company_name: 'UMTK Test' })),
  http.get('*/api/admin/wanted', () => HttpResponse.json({ total: 1, items: [WANTED] })),
  http.get('*/api/properties', () => HttpResponse.json({ total: PROPS.length, items: PROPS })),
  http.patch('*/api/admin/wanted/:id', async ({ request }) => {
    const body = await request.clone().json().catch(() => ({}));
    patches.push(body);
    return HttpResponse.json({ wanted: { ...WANTED, ...body } });
  }),
  http.post('*/api/admin/wanted/:id/email', async ({ request }) => {
    const body = await request.clone().json().catch(() => ({}));
    mails.push(body);
    return HttpResponse.json({ ok: true, message: 'Email ကို buyer@example.com သို့ ပို့ပြီးပါပြီ (2 ခု)', count: 2 });
  }),
);
beforeAll(() => server.listen({ onUnhandledRequest: 'bypass' }));
afterEach(() => { server.resetHandlers(); patches.length = 0; mails.length = 0; });
afterAll(() => server.close());

function renderWanted() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <SettingsProvider>
            <ToastProvider>
              <ConfirmProvider>
                <WantedPage />
              </ConfirmProvider>
            </ToastProvider>
          </SettingsProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>,
  );
}

describe('WantedPage — multi-match + mail', () => {
  it('detail modal တွင် စာရင်း ၂ ခု တွဲပြီး chip ပြသည် · Mail modal ဖွင့်၍ ပို့သည်', async () => {
    renderWanted();
    // ဇယားတွင် ဝယ်လိုသူ ပေါ်လာသည်
    const buyerBtn = await screen.findByRole('button', { name: 'Buyer Tester' }, { timeout: 20000 });
    fireEvent.click(buyerBtn);

    // modal ဖွင့်ပြီး — Match dropdown ရှိ
    expect(await screen.findByText('ကိုက်ညီသော စာရင်းများ (Match)')).toBeTruthy();

    // စာရင်း တစ်ခု ရွေးထည့်ပါ (SearchableSelect trigger)
    const picker = screen.getByText('စာရင်း ရွေးထည့်ပါ');
    fireEvent.click(picker);
    const opt1 = await screen.findByRole('option', { name: /PR-0101 — Match House One/ });
    fireEvent.click(opt1);
    // chip ပေါ်လာရမည်
    expect(await screen.findByText(/PR-0101 — Match House One/)).toBeTruthy();

    // ဒုတိယ စာရင်း ထပ်ထည့်ပါ
    fireEvent.click(screen.getByText('စာရင်း ရွေးထည့်ပါ'));
    const opt2 = await screen.findByRole('option', { name: /PR-0102 — Match House Two/ });
    fireEvent.click(opt2);
    expect(await screen.findByText(/PR-0102 — Match House Two/)).toBeTruthy();
    expect(patches.some((b) => Array.isArray(b.matched_properties) && b.matched_properties.includes(101) && b.matched_properties.includes(102))).toBe(true);

    // ✉️ Mail ပို့မည် ခလုတ် (modal အတွင်း — table row က icon button နှင့် txt/label ကွဲပြား)
    const mailBtns = screen.getAllByRole('button', { name: /Mail ပို့မည်/ });
    fireEvent.click(mailBtns[mailBtns.length - 1]);

    // Mail modal — လက်ခံသူ email (ဝယ်လိုသူ၏ email prefill) + ခေါင်းစဉ် + မက်ဆေ့ချ်
    expect(await screen.findByText('လက်ခံသူ Email')).toBeTruthy();
    const emailInput = document.querySelector('input[type="email"]');
    expect(emailInput?.value).toBe('buyer@example.com');
    expect(screen.getByText(/တွဲထားသော စာရင်းများ/)).toBeTruthy();

    // ပို့မည် နှိပ်ပါ → POST /api/admin/wanted/42/email
    fireEvent.click(screen.getByRole('button', { name: 'ပို့မည်' }));
    // mail request ရောက်လာကြောင်း စောင့်ပါ (toast / modal ပိတ်ခြင်း)
    await waitFor(() => expect(mails.length).toBe(1), { timeout: 20000 });
  }, 30000);
});
