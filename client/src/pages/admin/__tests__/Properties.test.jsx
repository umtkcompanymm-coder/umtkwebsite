// Integration test — Properties page with MSW
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../../test/server.js';
import Properties from '../Properties.jsx';
import { AuthProvider } from '../../../context/AuthContext.jsx';
import { SettingsProvider } from '../../../context/SettingsContext.jsx';
import { LangProvider } from '../../../context/LangContext.jsx';
import { ToastProvider } from '../../../components/Toast.jsx';
import { ConfirmProvider } from '../../../components/ConfirmDialog.jsx';

function renderProperties() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <SettingsProvider>
            <ToastProvider>
              <ConfirmProvider>
                <Properties />
              </ConfirmProvider>
            </ToastProvider>
          </SettingsProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

describe('Properties page — integration', () => {
  it('loads and displays property list', async () => {
    renderProperties();
    await waitFor(() => {
      expect(screen.getAllByText(/လှိုင် အိမ်ကြီး/).length).toBeGreaterThan(0);
    }, { timeout: 5000 });
  });

  it('displays property codes', async () => {
    renderProperties();
    await waitFor(() => {
      expect(screen.getAllByText('UMTK-001').length).toBeGreaterThan(0);
    }, { timeout: 5000 });
  });

  it('displays multiple properties', async () => {
    renderProperties();
    await waitFor(() => {
      expect(screen.getAllByText('UMTK-001').length).toBeGreaterThan(0);
      expect(screen.getAllByText('UMTK-002').length).toBeGreaterThan(0);
      expect(screen.getAllByText('UMTK-003').length).toBeGreaterThan(0);
    }, { timeout: 5000 });
  });

  it('does not render the purpose filter dropdown', async () => {
    renderProperties();
    await waitFor(() => {
      expect(screen.getAllByText('UMTK-001').length).toBeGreaterThan(0);
    }, { timeout: 5000 });
    expect(screen.queryByText('ရည်ရွယ်ချက်')).toBeNull();
    expect(screen.queryByText('ရည်ရွယ်ချက်အားလုံး')).toBeNull();
  });

  it('renders the price-min/max dropdowns (not number inputs) and sends lakh→kyat on select', async () => {
    const seen = [];
    server.use(http.get('/api/properties', ({ request }) => {
      const u = new URL(request.url);
      seen.push({ min: u.searchParams.get('min_price'), max: u.searchParams.get('max_price') });
      return HttpResponse.json({ items: [], total: 0, page: 1, per_page: 15 });
    }));
    const user = userEvent.setup();
    renderProperties();
    // စာရင်း ဗလာဖြစ်စေ trigger များ ပေါ်လာခြင်းဖြင့် page render ပြီးကြောင်း စောင့်သည်
    const minTrigger = await screen.findByText('ဈေး အနည်းဆုံး', { exact: true }, { timeout: 5000 });
    // number input မရှိရ — dropdown trigger နှစ်ခု (ဈေးအနည်းဆုံး / ဈေးအများဆုံး) ရှိရမည်
    expect(document.querySelector('input[type="number"]')).toBeFalsy();
    const maxTrigger = screen.getByText('ဈေး အများဆုံး', { exact: true });
    await user.click(minTrigger);
    const opt = await screen.findByText('1,000 (သိန်း)');
    await user.click(opt);
    await waitFor(() => {
      expect(seen.some((s) => s.min === '100000000')).toBe(true); // 1000 သိန်း × 100000
    });
    expect(maxTrigger).toBeTruthy();
  }, 20000);
});

// ---------------------------------------------------------------------------
// ⚖️ Compare — ကွက် အစားထိုးခြင်း (swap · လမ်း ခ)
// ဒီဇိုင်း — docs/ADMIN-COMPARE-SWAP-UX.md
//   R2 အနည်းဆုံး ၂ ခု · R4 ၄ ပြည့်ချိန် ⇄ ဖြင့် လဲ · R5 တိတ်ဆိတ် no-op တားမြစ်
//   R6 ကွက် အစဉ် = column အစဉ် (server အစဉ် မမှီခိုရ) · R8 ပြန်ထားရန်
// ---------------------------------------------------------------------------

const swapProps = () => [1, 2, 3, 4, 5].map((n) => ({
  id: n,
  code: `UMTK-00${n}`,
  title: `စမ်းသပ် စာရင်း ${n}`,
  type: 'house', purpose: 'sale', status: 'available',
  price: 10000000 * n, rent_price: null, currency: 'MMK',
  township: 'လှိုင်', region: 'ရန်ကုန်', ward_village: `အမှတ်(${n})`,
  area_value: 100 * n, area_unit: 'sqft', bedrooms: n, bathrooms: 1, floors: 1, facing: 'တောင်',
  owner_name: '—', transaction_count: 0, tags: [], photos: [], views: n,
  created_at: '2026-08-20T10:00:00Z', updated_at: '2026-08-25T14:30:00Z',
}));

function swapListHandler(props) {
  return http.get('/api/properties', () =>
    HttpResponse.json({ items: props, total: props.length, page: 1, per_page: 15 }));
}

// server ၏ `WHERE id = ANY($1::int[])` တွင် ORDER BY မရှိ (server/src/routes/properties.js) —
// ဤ handler သည် ရည်ရွယ်ချက်ရှိရှိ **ပြောင်းပြန်** ပြန်ပေးလို့ client က ကွက် အစဉ် ပြန်စီသည် ဟုတ်/မဟုတ် စမ်းသည် (R6)
function swapCompareHandler(props, { omit = [] } = {}) {
  return http.get('/api/properties/compare', ({ request }) => {
    const ids = (new URL(request.url).searchParams.get('ids') || '')
      .split(',').filter(Boolean).map(Number);
    const items = ids.filter((id) => !omit.includes(id))
      .map((id) => props.find((p) => p.id === id)).filter(Boolean);
    return HttpResponse.json({ items: items.reverse() });
  });
}

describe('⚖️ Compare — swap UX', () => {
  // ဇယား ခေါင်းစီး ကုဒ်များ (column အစဉ်) — ရွေးထားသည့် ကွက် အစဉ် အတိုင်း ရှိရမည်
  const codes = () => [...document.querySelectorAll('.compare-table thead .mono')].map((el) => el.textContent);
  const compareBtn = (n) => screen.getByRole('button', { name: new RegExp(`နှိုင်းယှဉ်ရန် \\(${n}\\)`) });

  async function pickFour(user) {
    await screen.findByLabelText(/UMTK-001/, {}, { timeout: 5000 });
    for (const c of ['UMTK-001', 'UMTK-002', 'UMTK-003', 'UMTK-004']) {
      await user.click(screen.getByLabelText(new RegExp(c)));
    }
  }

  it('ကွက် ၄ ခု ပြည့်နေချိန် ၅ ခုမြောက် နှိပ်လျှင် တိတ်ဆိတ် no-op မဖြစ် — hint ပြ (R5)', async () => {
    const props = swapProps();
    server.use(swapListHandler(props), swapCompareHandler(props));
    const user = userEvent.setup();
    renderProperties();
    await pickFour(user);

    expect(compareBtn(4)).toBeTruthy();
    await user.click(screen.getByLabelText(/UMTK-005/));

    await waitFor(() => expect(screen.getByText(/ကွက် ပြည့်နေသည်/)).toBeTruthy());
    expect(compareBtn(4)).toBeTruthy(); // ကွက် အရေအတွက် မပြောင်း
    expect(screen.getByLabelText(/UMTK-005/).checked).toBe(false);
  });

  it('ကွက် ၁ ခုသာ ရွေးလျှင် “နှိုင်းယှဉ်ရန်” disabled (R2)', async () => {
    const props = swapProps();
    server.use(swapListHandler(props), swapCompareHandler(props));
    const user = userEvent.setup();
    renderProperties();
    await screen.findByLabelText(/UMTK-001/, {}, { timeout: 5000 });

    await user.click(screen.getByLabelText(/UMTK-001/));
    expect(compareBtn(1).disabled).toBe(true);
  });

  it('modal ထဲ ⇄ ဖြင့် ကွက် အစဉ် မပြောင်းဘဲ အစားထိုးသည် (R6)', async () => {
    const props = swapProps();
    server.use(swapListHandler(props), swapCompareHandler(props));
    const user = userEvent.setup();
    renderProperties();
    await pickFour(user);

    await user.click(compareBtn(4));
    // server က ပြောင်းပြန် ပြန်ပေးသော်လည်း ရွေးသည့် အစဉ် အတိုင်း ပြရမည်
    await waitFor(() => expect(codes()).toEqual(['UMTK-001', 'UMTK-002', 'UMTK-003', 'UMTK-004']));

    // ကွက် ၂ ၏ ⇄ → picker ဖွင့်
    await user.click(screen.getAllByLabelText('ဤကွက်ကို အစားထိုးရန်')[1]);
    await waitFor(() => expect(screen.getByText(/ကွက် အမှတ် 2 —/)).toBeTruthy());

    // စာမျက်နှာမှ မရွေးရသေးသည့် UMTK-005 ကို ရွေး
    await user.click(screen.getByRole('button', { name: /UMTK-005/ }));

    await waitFor(() => expect(codes()).toEqual(['UMTK-001', 'UMTK-005', 'UMTK-003', 'UMTK-004']));
    // toast နှင့် aria-live နှစ်ခုလုံးတွင် ကြေညာချက် ပါသည်
    await waitFor(() => expect(screen.getAllByText(/အစားထိုးလိုက်ပြီ/).length).toBeGreaterThan(0));
  });

  it('“ပြန်ထားရန်” ဖြင့် မူလ ကွက် နေရာ အတိအကျ ပြန်ရသည် (R8)', async () => {
    const props = swapProps();
    server.use(swapListHandler(props), swapCompareHandler(props));
    const user = userEvent.setup();
    renderProperties();
    await pickFour(user);
    await user.click(compareBtn(4));
    await waitFor(() => expect(codes()).toHaveLength(4));

    await user.click(screen.getAllByLabelText('ဤကွက်ကို အစားထိုးရန်')[0]);
    await user.click(screen.getByRole('button', { name: /UMTK-005/ }));
    await waitFor(() => expect(codes()).toEqual(['UMTK-005', 'UMTK-002', 'UMTK-003', 'UMTK-004']));

    await user.click(screen.getByRole('button', { name: /ပြန်ထားရန်/ }));
    await waitFor(() => expect(codes()).toEqual(['UMTK-001', 'UMTK-002', 'UMTK-003', 'UMTK-004']));
    await waitFor(() => expect(screen.getAllByText(/ပြန်ထားပြီးပါပြီ/).length).toBeGreaterThan(0));
  });

  it('ရွေးထားသော စာရင်း မတွေ့တော့လျှင် ကွက် အလွတ် column ဖြင့် ဆက် ပြသည် (R6)', async () => {
    const props = swapProps();
    server.use(swapListHandler(props), swapCompareHandler(props, { omit: [2] }));
    const user = userEvent.setup();
    renderProperties();
    await pickFour(user);

    await user.click(compareBtn(4));
    await waitFor(() => expect(codes()).toEqual(['UMTK-001', '—', 'UMTK-003', 'UMTK-004']));
    await waitFor(() => expect(screen.getByText(/ရွေးထားသော စာရင်း အချို့ မတွေ့ပါ/)).toBeTruthy());
  });
});
