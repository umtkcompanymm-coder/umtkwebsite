// ============================================================
//  🧭 Administration ၏ tab ၂ ခု (⭐ ဖောက်သည်ချီးကျူးစာများ · 🔔 စာရင်းအသစ် အကြောင်းကြားချက်)
//  ကို sidebar စာမျက်နှာ အသစ်များသို့ ရွှေ့ထားသည် —
//   ① AdminPanel တွင် ထို tab များ လုံးဝ မရှိတော့ခြင်း (tab strip မပြည့်စေရ)
//   ② အဟောင်း deep link (?tab=testimonials · ?tab=alerts) သည် စာမျက်နှာ အသစ်သို့ redirect ဖြစ်ခြင်း
//   ③ စာမျက်နှာ အသစ် ၂ ခု တကယ် render ဖြစ်ခြင်း
//  ကို guard အနေနှင့် စစ်သည် (bookmark များ ကျိုးမကျစေရ · tab ပြန်မပေါ်စေရ)။
// ============================================================
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../../test/server.js';
import AdminPanel from '../AdminPanel.jsx';
import Testimonials from '../Testimonials.jsx';
import AlertSubscribers from '../AlertSubscribers.jsx';
import { AuthProvider } from '../../../context/AuthContext.jsx';
import { SettingsProvider } from '../../../context/SettingsContext.jsx';
import { LangProvider } from '../../../context/LangContext.jsx';
import { ToastProvider } from '../../../components/Toast.jsx';
import { ConfirmProvider } from '../../../components/ConfirmDialog.jsx';

// 🪧 redirect စစ်ရန် အစားထိုး (stub) လမ်းကြောင်းများ — စာမျက်နှာ အသစ် ၂ ခုကို တိုတိုင် စမ်းလျှင်
// route များကို ဖြတ်၍ ပေးသည် (route တူတူ ၂ ခု ရှိလျှင် ပထမတစ်ခုသာ ရွေးသဖြင့်)
const STUB_ROUTES = [
  <Route key="stub-t" path="/app/testimonials" element={<div>TESTIMONIALS-PAGE</div>} />,
  <Route key="stub-a" path="/app/alert-subscribers" element={<div>ALERTS-PAGE</div>} />,
];

function renderApp(initialPath, routes = STUB_ROUTES) {
  return render(
    <MemoryRouter initialEntries={[initialPath]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <SettingsProvider>
            <ToastProvider>
              <ConfirmProvider>
                <Routes>
                  <Route path="/app/admin" element={<AdminPanel />} />
                  {routes}
                </Routes>
              </ConfirmProvider>
            </ToastProvider>
          </SettingsProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

const tabTexts = () => Array.from(document.querySelectorAll('.tab')).map((el) => el.textContent);

describe('Administration tab → sidebar စာမျက်နှာ (ရွှေ့ပြီး)', () => {
  it('tab strip တွင် ရွှေ့လိုက်သည့် tab ၂ ခု မရှိတော့ပါ (User/Group/Unit/နေရာစာရင်း ၄ ခုသာ)', async () => {
    renderApp('/app/admin');
    await waitFor(() => expect(tabTexts().length).toBeGreaterThan(0));
    const texts = tabTexts();
    expect(texts.filter((x) => /ဖောက်သည်ချီးကျူးစာများ/.test(x)).length).toBe(0);
    expect(texts.filter((x) => /စာရင်းအသစ် အကြောင်းကြားချက်/.test(x)).length).toBe(0);
    expect(texts.length).toBe(4);
  });

  it('?tab=testimonials (bookmark အဟောင်း) → ⭐ စာမျက်နှာ အသစ်သို့ redirect ဖြစ်သည်', async () => {
    renderApp('/app/admin?tab=testimonials');
    await waitFor(() => expect(screen.getByText('TESTIMONIALS-PAGE')).toBeTruthy());
  });

  it('?tab=alerts (bookmark အဟောင်း) → 🔔 စာမျက်နှာ အသစ်သို့ redirect ဖြစ်သည်', async () => {
    renderApp('/app/admin?tab=alerts');
    await waitFor(() => expect(screen.getByText('ALERTS-PAGE')).toBeTruthy());
  });

  it('?tab=users (မရှိသေးသည့် tab) သည် redirect မဖြစ်ဘဲ AdminPanel ကိုသာ ဆက်ပြသည်', async () => {
    renderApp('/app/admin?tab=users');
    await waitFor(() => expect(screen.getByText('စနစ် စီမံခန့်ခွဲမှု')).toBeTruthy());
    expect(screen.queryByText('TESTIMONIALS-PAGE')).toBeNull();
    expect(screen.queryByText('ALERTS-PAGE')).toBeNull();
  });

  it('⭐ ဖောက်သည်ချီးကျူးစာများ စာမျက်နှာ — စာရင်း + အတည်မပြုရသေးသည့် badge ပြသည်', async () => {
    server.use(
      http.get('/api/testimonials', () => HttpResponse.json({
        items: [{ id: 1, name: 'ဦးမောင်မောင်', role: 'ဝယ်ယူသူ', content: 'ဝန်ဆောင်မှု ကောင်းသည်', rating: 5, approved: false, sort_order: 0 }],
      })),
      http.get('/api/agents', () => HttpResponse.json({ items: [] })),
    );
    renderApp('/app/testimonials', [<Route key="real-t" path="/app/testimonials" element={<Testimonials />} />]);
    await waitFor(() => expect(screen.getByText('ဦးမောင်မောင်')).toBeTruthy());
    expect(document.querySelectorAll('.tab').length).toBe(0); // tab strip မရှိတော့ပါ
    expect(screen.getByText(/အတည်မပြုရသေးသော/)).toBeTruthy();
  });

  it('🔔 စာရင်းအသစ် အကြောင်းကြားချက် စာမျက်နှာ — စာရင်းသွင်းသူများကို ပြသည်', async () => {
    server.use(
      http.get('/api/admin/alerts', () => HttpResponse.json({
        items: [{
          id: 7, email: 'buyer@example.com', phone: null, region: 'ရန်ကုန်', township: 'လှိုင်',
          purpose: 'sale', type: 'house', max_price: 50000000, created_at: '2026-09-01T00:00:00Z',
          last_notified_at: null, active: true,
        }],
      })),
    );
    renderApp('/app/alert-subscribers', [<Route key="real-a" path="/app/alert-subscribers" element={<AlertSubscribers />} />]);
    await waitFor(() => expect(screen.getByText('buyer@example.com')).toBeTruthy());
    expect(screen.getByText(/စာရင်းသွင်းသူများ/)).toBeTruthy();
  });
});
