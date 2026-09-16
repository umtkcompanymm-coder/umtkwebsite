// ============================================================
//  🔔 CustomerBell (ဝယ်သူ/ငှားသူ website ခေါင်းလောင်း) — အမျိုးအစား filter tab guard
//
//  Admin ခေါင်းလောင်း panel (NotificationsBell) နှင့် တူညီသော filter tab များကို website ရဲ့
//  CustomerBell တွင်လည်း ထည့်ထားသည်။ ဤ test က — 
//   (က) \"အသစ်\" (မဖတ်ရသေး) tab သည် မဖတ်ရသေး အရေအတွက် ရှိမှသာ ပေါ်ကြောင်း၊ ရွေးလျှင် မဖတ်ရသေး
//       အသိပေးချက်များ သာ ပြကြောင်း (စာရင်းရှည်လျှင် ရောမနေစေရ)၊
//   (ခ) \"အားလုံး ဖတ်ပြီး\" နှိပ်လိုက်လျှင် \"အသစ်\" tab ပျောက်သွားပြီး \"အားလုံး\" သို့ အလိုအလျောက်
//       ပြန်ကျကြောင်း (ဗလာ tab ထဲ ကျန်မနေရ)၊
//   (ဂ) အမျိုးအစား (customer_notifications.type) ၂ မျိုးအထက် ပါလာမှသာ အမျိုးအစား tab ပေါ်ကြောင်း
//       (ယခု new_listing_match သာ ရှိသဖြင့် dead tab မပေါ်စေရ)၊
//   (ဃ) panel အတွင်း နှိပ်လျှင် panel မပိတ်ရ (panel သည် createPortal ဖြင့် document.body သို့
//       ရောက်သဖြင့် မူလက wrapRef ထဲ မပါ — tab/\"ဖတ်ပြီး\" နှိပ်တိုင်း ပိတ်သွားခဲ့သည်) — တို့ကို လော့ထားသည်။
// ============================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import CustomerBell from './CustomerBell.jsx';
import { api } from '../api.js';
import { LangProvider } from '../context/LangContext.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';

// test တစ်ခုချင်းစီ အလိုက် ပြောင်းနိုင်ရန်
let items = [];
let marked = false;

const get = vi.fn(async (path) => {
  if (path === '/api/auth/me') {
    return { user: { id: 5, full_name: 'Customer', role: 'customer', permissions: [] } };
  }
  if (String(path).startsWith('/api/saved-searches/notifications')) {
    const list = items.map((n) => (marked ? { ...n, read_at: '2026-09-16T09:00:00Z' } : n));
    return { items: list, unread: list.filter((n) => !n.read_at).length };
  }
  return {};
});

vi.mock('../api.js', () => ({
  api: {
    get: (...args) => get(...args),
    post: vi.fn(async () => { marked = true; return {}; }),
    put: vi.fn(async () => ({})),
    del: vi.fn(async () => ({})),
  },
}));

// လမ်းကြောင်း ပြောင်းသွားသလား စစ်ရန် — လက်ရှိ pathname ကို ပြသော probe (MemoryRouter ထဲ)
function PathProbe() {
  const { pathname, search } = useLocation();
  return <div data-testid="path">{pathname + search}</div>;
}

function renderBell() {
  return render(
    <MemoryRouter initialEntries={['/favorites']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <CustomerBell />
          <Routes>
            <Route path="*" element={<PathProbe />} />
          </Routes>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

// tab ပုံစံ/component သည် admin ခေါင်းလောင်းနှင့် မျှဝေ (NotiTabs → `.noti-tab`)
const tabLabels = () => [...document.querySelectorAll('.noti-tab')].map((b) => b.textContent);
const tabNamed = (re) => [...document.querySelectorAll('.noti-tab')].find((b) => re.test(b.textContent));
const panel = () => document.querySelector('.cust-bell-panel');
const bell = () => document.querySelector('.cust-bell');
// ⚠️ item ၏ ခေါင်းစဉ်တွင် emoji ('🏠 …') တစ်တန်းတည်း ပါသဖြင့် — စာသားအလိုက် တိတိကျကျ မဟုတ်ဘဲ
// regex ဖြင့် ရှာသည် (RTL က element တစ်ခုလုံး၏ စာသားကို စစ်သည်)

describe('CustomerBell (website) — အမျိုးအစား filter tab', () => {
  beforeEach(() => {
    get.mockClear();
    marked = false;
    items = [
      { id: 1, type: 'new_listing_match', read_at: '2026-09-16T08:00:00Z', payload: { property_id: 11, title: 'ရန်ကုန် အိမ်အသစ်' } },
      { id: 2, type: 'new_listing_match', payload: { property_id: 12, title: 'မန္တလေး ခြံအသစ်' } },
    ];
  });

  it('မဖတ်ရသေး ရှိလျှင် "အားလုံး" + "အသစ်" tab ပေါ်သည် · "အသစ်" ရွေးလျှင် မဖတ်ရသေးများ သာ ပြသည်', async () => {
    renderBell();
    await waitFor(() => expect(screen.getByText(/ရန်ကုန် အိမ်အသစ်/)).toBeTruthy());
    // အမျိုးအစား တစ်မျိုးတည်းသာ ဖြစ်သဖြင့် အမျိုးအစား tab အပိုမပေါ်ရ
    expect(tabLabels()).toEqual(['အားလုံး2', 'အသစ်1']);

    fireEvent.click(tabNamed(/^အသစ်/));
    await waitFor(() => expect(screen.queryByText(/ရန်ကုန် အိမ်အသစ်/)).toBeNull());
    expect(screen.getByText(/မန္တလေး ခြံအသစ်/), 'မဖတ်ရသေးသည် သာ ကျန်ရမည်').toBeTruthy();

    fireEvent.click(tabNamed(/^အားလုံး/));
    await waitFor(() => expect(screen.getByText(/ရန်ကုန် အိမ်အသစ်/)).toBeTruthy());
  });

  it('"အားလုံး ဖတ်ပြီး" နှိပ်လျှင် "အသစ်" tab ပျောက်ပြီး "အားလုံး" သို့ အလိုအလျောက် ပြန်ကျသည်', async () => {
    renderBell();
    await waitFor(() => expect(screen.getByText(/ရန်ကုန် အိမ်အသစ်/)).toBeTruthy());
    fireEvent.click(tabNamed(/^အသစ်/));
    await waitFor(() => expect(screen.queryByText(/ရန်ကုန် အိမ်အသစ်/)).toBeNull());

    fireEvent.click(screen.getByText(/အားလုံး ဖတ်ပြီး အမှတ်အသား/));
    // မဖတ်ရသေး မရှိတော့လျှင် "အသစ်" tab လည်း မလိုတော့ — ရွေးစရာ တစ်ခုတည်း ကျန်သဖြင့် strip ကိုယ်တိုင် ပျောက်သည်
    await waitFor(() => expect(screen.queryByText(/အားလုံး ဖတ်ပြီး အမှတ်အသား/)).toBeNull());
    expect(tabLabels(), 'dead single tab မကျန်ရ').toEqual([]);
    expect(screen.getByText(/ရန်ကုန် အိမ်အသစ်/), 'ဗလာ filter ထဲ ကျန်မနေရ — အားလုံး ပြန်ပြရမည်').toBeTruthy();
    expect(screen.getByText(/မန္တလေး ခြံအသစ်/)).toBeTruthy();
  });

  it('အမျိုးအစား ၂ မျိုး ပါလာလျှင် အမျိုးအစား tab များ အလိုအလျောက် ပေါ်သည် (လင့် မပါသော အသိပေးချက်ကို ဖတ်ပြီး အမှတ်အသား သာ)', async () => {
    items = [
      { id: 1, type: 'new_listing_match', read_at: '2026-09-16T08:00:00Z', payload: { property_id: 11, title: 'ရန်ကုန် အိမ်အသစ်' } },
      { id: 2, type: 'announcement', payload: { title: 'ဈေးနှုန်း သတိပေးချက်' } },
    ];
    renderBell();
    await waitFor(() => expect(screen.getByText(/ရန်ကုန် အိမ်အသစ်/)).toBeTruthy());
    expect(tabLabels()).toEqual(['အားလုံး2', 'အသစ်1', 'ကိုက်ညီသော စာရင်းများ1', 'ကြေညာချက်1']);

    // လင့် မပါသော အသိပေးချက် — လမ်းညွှန်စာသား မပြရ ＋ လမ်းကြောင်းလည် မပြောင်းရ (ဗလာ /properties/ မရောက်ရ)
    const ann = screen.getByText(/ဈေးနှုန်း သတိပေးချက်/).closest('.cust-bell-item');
    expect(ann.textContent).not.toContain('ကြည့်ရန်');
    api.post.mockClear();
    fireEvent.click(ann);
    await waitFor(() => expect(screen.getByText(/ရန်ကုန် အိမ်အသစ်/)).toBeTruthy());
    expect(screen.getByTestId('path').textContent, 'လင့် မပါလျှင် နေရာမရွေ့ရ').toBe('/favorites');
    // ဖတ်လိုက်ကြောင်း မှတ်သည် (ဖောက်သည် ရှင်းပြီးသား — ခေါင်းလောင်း badge လျော့ရ)
    expect(api.post.mock.calls.some(([p, b]) => p === '/api/saved-searches/notifications/read' && JSON.stringify(b) === JSON.stringify({ ids: [2] }))).toBe(true);
  });

  it('📣 admin ကြေညာချက် — ခေါင်းစဉ် + စာသား ပြပြီး လင့် ပါလျှင် နှိပ်လျှင် ရောက်သည် (ဖတ်ပြီး အမှတ်အသားပါ)', async () => {
    items = [{
      id: 9, type: 'announcement',
      payload: { broadcast_id: 3, title: 'စာရင်းအသစ်များ ထပ်တိုးပါပြီ', body: 'ဝယ်လိုသူများ အတွက် စာရင်းအသစ် ၅ ခု', link: '/properties?purpose=rent' },
    }];
    renderBell();
    await waitFor(() => expect(screen.getByText(/စာရင်းအသစ်များ ထပ်တိုးပါပြီ/)).toBeTruthy());
    // ခေါင်းစဉ် 📢 · စာသားနှစ်တန်း · လင့်ရှိသဖြင့် 'ကြည့်ရန် →' လမ်းညွှန် ပေါ်ရမည်
    const ann = screen.getByText(/စာရင်းအသစ်များ ထပ်တိုးပါပြီ/).closest('.cust-bell-item');
    expect(ann.textContent).toContain('📢');
    expect(ann.textContent).toContain('ဝယ်လိုသူများ အတွက် စာရင်းအသစ် ၅ ခု');
    expect(ann.textContent).toContain('ကြည့်ရန်');
    expect(ann.getAttribute('role')).toBe('button');

    api.post.mockClear();
    fireEvent.click(ann);
    await waitFor(() => expect(screen.getByTestId('path').textContent).toBe('/properties?purpose=rent'));
    expect(api.post.mock.calls.some(([p, b]) => p === '/api/saved-searches/notifications/read' && JSON.stringify(b) === JSON.stringify({ ids: [9] }))).toBe(true);
  });

  it('📣 ပြင်ပ http(s) လင့် — tab အသစ်ဖြင့် ဖွင့်သည် (အတွင်း လမ်းကြောင်း မဟုတ်သဖြင့် SPA မရွေ့ရ)', async () => {
    items = [{ id: 10, type: 'announcement', payload: { title: 'ပြင်ပ လင့်', link: 'https://example.com/news' } }];
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    renderBell();
    await waitFor(() => expect(screen.getByText(/ပြင်ပ လင့်/)).toBeTruthy());
    fireEvent.click(screen.getByText(/ပြင်ပ လင့်/).closest('.cust-bell-item'));
    expect(open).toHaveBeenCalledWith('https://example.com/news', '_blank', expect.stringContaining('noopener'));
    expect(screen.getByTestId('path').textContent).toBe('/favorites');
    open.mockRestore();
  });

  it('panel အတွင်း (tab) နှိပ်လျှင် panel မပိတ်ရ · အပြင်ဘက် နှိပ်လျှင် ပိတ်သည်', async () => {
    renderBell();
    await waitFor(() => expect(screen.getByText(/ရန်ကုန် အိမ်အသစ်/)).toBeTruthy());

    fireEvent.click(bell()); // ခေါင်းလောင်း → ဖွင့်
    await waitFor(() => expect(panel().classList.contains('show')).toBe(true));

    fireEvent.mouseDown(tabNamed(/^အသစ်/));
    expect(panel().classList.contains('show'), 'panel အတွင်း နှိပ်လျှင် မပိတ်ရ').toBe(true);

    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(panel().classList.contains('show')).toBe(false));
  });
});
