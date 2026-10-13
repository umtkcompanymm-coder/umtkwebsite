// 🔄 ပြန်ရောင်းရန် — ရောင်းပြီး (status='sold') အိမ်ခြံမြေ အသေးစိတ် page တွင်
// "ပြန်ရောင်းရန်" ခလုတ် ပေါ်ပြီး · နှိပ်လျှင် ဈေးနှုန်းအသစ် မေးကာ
// PUT /api/properties/:id သို့ { status:'available', purpose:'sale', price:<ကျပ်>, reset_last_update:true }
// ပို့ကြောင်း အာမခံသည် (ဝယ်သွားသူ ပြန်ရောင်းချင်သည့် အခြေအနေ — UMTK-0022 ကဲ့သို့)။
//
// ဘာကာလဲ — status ကို available ပြန်လုပ်ခြင်းဖြင့် public စာရင်း (status='available' သာ ဆွဲသည်)
// နှင့် ယခင် share link များတွင် "ရောင်းရန်" ပြန်ပေါ်လာမည်။ ဈေးကိုပါ တစ်ခါတည်း ပြောင်းနိုင်ရမည်
// (ဝယ် 1500 → ပြန်ရောင်း 2000 ကဲ့သို့)။
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../../test/server.js';
import PropertyDetail from '../PropertyDetail.jsx';
import { AuthProvider } from '../../../context/AuthContext.jsx';
import { SettingsProvider } from '../../../context/SettingsContext.jsx';
import { LangProvider } from '../../../context/LangContext.jsx';
import { ToastProvider } from '../../../components/Toast.jsx';
import { ConfirmProvider } from '../../../components/ConfirmDialog.jsx';

// ရောင်းပြီး စာရင်း — ဈေးသည် ကျပ် 150,000,000 (= သိန်း 1500 · ဝယ်ခဲ့သည့် ဈေး)
const soldProp = {
  id: 22, code: 'UMTK-0022', title: 'Demo Paid Listing', type: 'land',
  status: 'sold', purpose: 'sale', price: 150000000, rent_price: null, currency: 'MMK',
  is_active: true, views: 7,
  region: 'ရန်ကုန်', township: 'မြောက်ဒဂုံ', ward_village: 'အမှတ်(၂၉)', street: 'သစ်တောလမ်း',
  created_at: '2026-09-01T03:00:00.000Z', updated_at: '2026-09-10T03:00:00.000Z',
  tags: [], features: {},
};

let putBody = null;

function renderDetail(prop = soldProp) {
  putBody = null;
  server.use(
    // detail endpoint — media/history/transactions/ads အားလုံး ပြန်ရမှ page render ဖြစ်သည်
    http.get(`/api/properties/${prop.id}`, () =>
      HttpResponse.json({ property: prop, media: [], history: [], transactions: [], ads: [] })),
    // ပြန်တင်ချိန် server သို့ ပို့သော body ကို ဖမ်းသည်
    http.put(`/api/properties/${prop.id}`, async ({ request }) => {
      putBody = await request.json();
      return HttpResponse.json({ property: { ...prop, ...putBody } });
    }),
  );
  return render(
    <MemoryRouter initialEntries={[`/app/properties/${prop.id}`]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/app/properties/:id" element={(
          <LangProvider>
            <AuthProvider>
              <SettingsProvider>
                <ToastProvider>
                  <ConfirmProvider>
                    <PropertyDetail />
                  </ConfirmProvider>
                </ToastProvider>
              </SettingsProvider>
            </AuthProvider>
          </LangProvider>
        )} />
      </Routes>
    </MemoryRouter>,
  );
}

const relistButton = () => screen.queryByRole('button', { name: /ပြန်ရောင်းရန်/ });
const waitLoaded = () => waitFor(() => expect(screen.getByText('Demo Paid Listing')).toBeTruthy(), { timeout: 5000 });

describe('PropertyDetail — ရောင်းပြီး စာရင်း ပြန်တင်ခြင်း (ပြန်ရောင်းရန်)', () => {
  it('status=sold ဖြစ်လျှင် ပြန်ရောင်းရန် ခလုတ် ပေါ်သည်', async () => {
    renderDetail();
    await waitLoaded();
    expect(relistButton()).toBeTruthy();
  });

  it('status=available ဖြစ်လျှင် ပြန်ရောင်းရန် ခလုတ် မပေါ် (ရောင်းပြီးမှသာ လိုသည်)', async () => {
    renderDetail({ ...soldProp, status: 'available' });
    await waitLoaded();
    expect(relistButton()).toBeNull();
  });

  it('ခလုတ်နှိပ် → modal တွင် ဈေးဟောင်း (သိန်း) ကြိုဖြည့် ပြီး · ဈေးအသစ် ထည့်လျှင် status=available + ဈေးအသစ် (ကျပ်) ပို့သည်', async () => {
    renderDetail();
    await waitLoaded();

    fireEvent.click(relistButton());
    const input = await screen.findByPlaceholderText('ဥပမာ 1500');
    // ဈေးဟောင်း ကျပ် 150,000,000 → သိန်း 1500 (comma ဖြင့်) ကြိုဖြည့်ထားသည်
    expect(input.value).toBe('1,500');

    // ပြန်ရောင်းချင်သည့် ဈေးအသစ် — သိန်း 2000 (= ကျပ် 200,000,000)
    fireEvent.input(input, { target: { value: '2,000' } });
    fireEvent.click(screen.getByRole('button', { name: 'ပြန်တင်မည်' }));

    await waitFor(() => expect(putBody).toBeTruthy(), { timeout: 5000 });
    expect(putBody.status).toBe('available');
    expect(putBody.purpose).toBe('sale');
    expect(putBody.price).toBe(200000000);
    // Last Update ကို ပြန်တင်ချိန်အဖြစ် အသစ်သတ်မှတ် (website တွင် အသစ်ဖြစ်စေရန်)
    expect(putBody.reset_last_update).toBe(true);
  });

  it('ဈေး မထည့်ဘဲ ပြန်တင်လျှင် server သို့ မပို့ဘဲ သတိပေးသည် (ဈေးအဟောင်းဖြင့် တိတ်တဆိတ် မတင်စေရ)', async () => {
    renderDetail();
    await waitLoaded();

    fireEvent.click(relistButton());
    const input = await screen.findByPlaceholderText('ဥပမာ 1500');
    fireEvent.input(input, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'ပြန်တင်မည်' }));

    await waitFor(() => expect(screen.getByText('ဈေးနှုန်း ထည့်ပါ')).toBeTruthy(), { timeout: 5000 });
    expect(putBody).toBeNull();
  });
});
