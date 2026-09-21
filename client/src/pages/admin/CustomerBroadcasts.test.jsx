// ============================================================
//  📣 CustomerBroadcasts (admin — ဝယ်သူ/ငှားသူ များထံ ကြေညာချက် ပို့ခြင်း) guard
//
//  ဤစာမျက်နှာသည် **လူများထံ ပို့သည်** — မှားလျှင် ပြန်ရုပ်၍ မရပါ။ ထို့ကြောင့် ဤ test က
//   (က) ခေါင်းစဉ် မပါလျှင် ပို့ချက် ပိတ်ထားကြောင်း (ဗလာ ကြေညာချက် မထွက်ရ)၊
//   (ခ) အစပိုင်း 'အားလုံး' audience တွင် လူဦးရေကို server မှ တွက်၍ ပြကြောင်း၊
//   (ဂ) 'ရွေးထားသူများ' ရွေးလျှင် ဖောက်သည် စာရင်း ဆွဲပြီး အမှတ်ခြစ်သည့် id များသာ ပို့ကြောင်း
//       (ids မရွေးဘဲ ပို့လို့ မရရ)၊
//   (ဃ) ပို့သည့်အခါ server သို့ ရောက်သည့် payload တိကျမှု (title · body · link · audience · ids)၊
//   (င) ပို့သည့် မှတ်တမ်း (ရောက်သည်/ဖတ်ပြီး) ပြကြောင်း — တို့ကို လော့ထားသည်။
// ============================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CustomerBroadcasts from './CustomerBroadcasts.jsx';
import { api } from '../../api.js';
import { LangProvider } from '../../context/LangContext.jsx';
import { ToastProvider } from '../../components/Toast.jsx';
import { ConfirmProvider } from '../../components/ConfirmDialog.jsx';

// ဖောက်သည် ၂ ဦး + ပို့ခဲ့သည့် မှတ်တမ်း ၁ ခု
let customers = [
  { id: 7, username: 'aung', full_name: 'အောင်', phone: '09123', email: '', saved_searches: 2 },
  { id: 8, username: 'su', full_name: 'စု', phone: '', email: 'su@x.com', saved_searches: 0 },
];
let history = [{
  id: 3, title: 'စာရင်းအသစ်များ', body: 'x', link: '/properties', audience: 'all', audience_label: 'ဝယ်သူ/ငှားသူ အားလုံး',
  recipients_count: 12, delivered: 12, read_count: 5, created_by_name: 'Admin', created_at: '2026-09-16T07:00:00Z',
}];
// 🧪 စမ်းသပ် အသိပေးချက် (server တွင် သိမ်းထားသည်ဟု ဆောင်) — မူလအတိုင်း မရှိ
let existingTest = null;
const counts = { all: 12, saved_search: 4 };

const get = vi.fn(async (path) => {
  if (String(path).startsWith('/api/announcements/audience-count')) {
    const u = new URL(`http://x${path}`);
    const a = u.searchParams.get('audience');
    const ids = (u.searchParams.get('ids') || '').split(',').filter(Boolean);
    if (a === 'ids') return { audience: 'ids', ids, count: ids.length ? 1 : 0 };
    return { audience: a, ids: [], count: counts[a] ?? 0 };
  }
  if (String(path).startsWith('/api/announcements/recipients')) return { total: customers.length, items: customers };
  if (path === '/api/announcements/sent') return { items: history };
  if (path === '/api/announcements/test') return { notification: existingTest };
  return {};
});

vi.mock('../../api.js', () => ({
  api: {
    get: (...a) => get(...a),
    post: vi.fn(async () => ({ recipients: 7, broadcast: { id: 9 } })),
    put: vi.fn(async () => ({})),
    del: vi.fn(async () => ({})),
  },
  fmtDateTime: (v) => String(v ?? ''),
}));

function renderPage() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <ToastProvider>
          <ConfirmProvider>
            <CustomerBroadcasts />
          </ConfirmProvider>
        </ToastProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

// ⚠️ `getByRole(..., { name: /ပို့မည်/ })` သည် 🧪 "ကျွန်ုပ်ထံ စမ်းပို့မည်" နှင့်လည် ကိုက်သည် —
// အဓိက ပို့ချက် (`.btn-primary`) ကိုသာ တိုက်ရိုက် ရှာသည်
const sendBtn = () => document.querySelector('.btn-primary');
const testBtn = () => screen.getByRole('button', { name: /ကျွန်ုပ်ထံ စမ်းပို့မည်/ });
const radio = (re) => screen.getAllByRole('radio').find((r) => re.test(r.closest('label').textContent));

describe('CustomerBroadcasts (admin) — လက်ခံသူ ရွေး၍ ကြေညာချက် ပို့ခြင်း', () => {
  beforeEach(() => {
    get.mockClear();
    api.post.mockClear();
    api.del.mockClear();
    existingTest = null;
    counts.all = 12;
    counts.saved_search = 4;
    history = [{
      id: 3, title: 'စာရင်းအသစ်များ', body: 'x', link: '/properties', audience: 'all', audience_label: 'ဝယ်သူ/ငှားသူ အားလုံး',
      recipients_count: 12, delivered: 12, read_count: 5, created_by_name: 'Admin', created_at: '2026-09-16T07:00:00Z',
    }];
  });

  it('ခေါင်းစဉ် မပါလျှင် ပို့ချက် ပိတ်ထားသည် (ဗလာ ကြေညာချက် မထွက်ရ)', async () => {
    renderPage();
    await waitFor(() => expect(get.mock.calls.some(([p]) => String(p).includes('/audience-count'))).toBe(true));
    expect(sendBtn().disabled).toBe(true);

    // ခေါင်းစဉ် ထည့်လျှင် ပွင့်လာသည် — ပို့မည့် လူဦးရေကိုပါ ခလုတ်တွင် ပြသည် (12)
    fireEvent.change(screen.getByPlaceholderText(/ဥပမာ/), { target: { value: 'စာရင်းအသစ်များ' } });
    await waitFor(() => expect(sendBtn().disabled).toBe(false));
    expect(sendBtn().textContent).toContain('12');
  });

  it('ဖောက်သည် အကောင့် မရှိသေးလျှင် အကြောင်းရင်း ပြသည် (ခလုတ် မှိန်နေရုံ မထားရ)', async () => {
    counts.all = 0;
    renderPage();
    await waitFor(() => expect(get.mock.calls.some(([p]) => String(p).includes('audience-count'))).toBe(true));
    expect(screen.getByText(/ခေါင်းစဉ် ထည့်ရပါမည်/)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/ဥပမာ/), { target: { value: 'စာရင်းအသစ်များ' } });
    // “ဘာကြောင့် ပို့မရ” ကို ရှင်းရှင်းလင်းလင်း ပြရမည် (ခေါင်းစဉ်လည် ပြည့်ပြီးသား)
    await waitFor(() => expect(screen.getByText(/အကောင့် မရှိသေးသဖြင့် ပို့စရာ မရှိပါ/)).toBeTruthy());
    expect(sendBtn().disabled).toBe(true);
  });

  it('မူလအတိုင်း "အားလုံး" — လူဦးရေကို server မှ တွက်ပြသည် · အမျိုးအစားအလိုက် ပြောင်းလျှင် ပြန်တွက်', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/ဖွင့်ထားသော အကောင့် အားလုံးထံ/)).toBeTruthy());
    await waitFor(() => expect(sendBtn().textContent).toContain('12'));

    fireEvent.click(radio(/ရှာဖွေမှု သိမ်းထားသူများ/));
    await waitFor(() => expect(sendBtn().textContent).toContain('4'));
    const last = [...get.mock.calls].reverse().find(([p]) => String(p).includes('audience-count'))[0];
    expect(String(last)).toContain('audience=saved_search');
  });

  it('"ရွေးထားသူများ" — ဖောက်သည် စာရင်း ဆွဲပြီး အမှတ်ခြစ်သည့် id များသာ ပို့သည် (မရွေးဘဲ ပို့လို့မရ)', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/ဖွင့်ထားသော အကောင့် အားလုံးထံ/)).toBeTruthy());

    fireEvent.click(radio(/ရွေးထားသူများ/));
    await waitFor(() => expect(screen.getByText('အောင်')).toBeTruthy());
    expect(screen.getByText('စု')).toBeTruthy();
    expect(get.mock.calls.some(([p]) => String(p).includes('/recipients'))).toBe(true);
    fireEvent.change(screen.getByPlaceholderText(/အမည် · ဖုန်း/), { target: { value: 'အောင်' } });
    await waitFor(() => expect(get.mock.calls.some(([p]) => String(p).includes('q='))).toBe(true));

    // မရွေးရသေးလျှင် ပို့မရ (လူဦးရေ 0) ＋ ဘာကြောင့် ပို့မရသည်ကို ပြရမည် (ခလုတ် မှိန်နေရုံ မထားရ)
    fireEvent.change(screen.getByPlaceholderText(/ဥပမာ/), { target: { value: 'စာရင်းအသစ်များ' } });
    await waitFor(() => expect(sendBtn().disabled).toBe(true));
    expect(screen.getByText(/လက်ခံသူ အနည်းဆုံး တစ်ဦး ရွေးပါ/)).toBeTruthy();

    // အောင် ကို ရွေးလျှင် လူဦးရေ 1 → ပို့နိုင်သည်
    const rows = [...document.querySelectorAll('.cust-bell-item, label')].filter((el) => el.querySelector('input[type="checkbox"]'));
    fireEvent.click(rows.find((el) => el.textContent.includes('အောင်')).querySelector('input[type="checkbox"]'));
    await waitFor(() => expect(sendBtn().disabled).toBe(false));
    expect(sendBtn().textContent).toContain('1');
  });

  it('ပို့သည့်အခါ payload တိကျသည် (title · body · link · audience · ids · label)', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/ဖွင့်ထားသော အကောင့် အားလုံးထံ/)).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText(/ဥပမာ/), { target: { value: 'စာရင်းအသစ်များ ထပ်တိုးပါပြီ' } });
    fireEvent.change(screen.getByPlaceholderText(/ဝယ်သူများ သိထားသင့်/), { target: { value: 'စာရင်းအသစ် ၅ ခု' } });
    fireEvent.change(screen.getByPlaceholderText(/properties/), { target: { value: '/properties?purpose=rent' } });

    fireEvent.click(radio(/ရွေးထားသူများ/));
    await waitFor(() => expect(screen.getByText('အောင်')).toBeTruthy());
    const rows = [...document.querySelectorAll('label')].filter((el) => el.querySelector('input[type="checkbox"]'));
    fireEvent.click(rows.find((el) => el.textContent.includes('အောင်')).querySelector('input[type="checkbox"]'));
    await waitFor(() => expect(sendBtn().disabled).toBe(false));

    fireEvent.click(sendBtn());
    // လူများထံ ပို့ခြင်း — အတည်ပြု dialog ဖြင့် မေးရမည် (ပြန်ရုပ်၍ မရ)
    await waitFor(() => expect(screen.getByText(/ပို့ပြီးလျှင် ပြန်ရုပ်၍ မရပါ။/)).toBeTruthy());
    expect(api.post, 'အတည်ပြုမခံရသေးလျှင် မပို့ရ').not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^ပို့မည်$/ }));

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const [path, body] = api.post.mock.calls[0];
    expect(path).toBe('/api/announcements/send');
    expect(body).toMatchObject({
      title: 'စာရင်းအသစ်များ ထပ်တိုးပါပြီ',
      body: 'စာရင်းအသစ် ၅ ခု',
      link: '/properties?purpose=rent',
      audience: 'ids',
      ids: [7],
    });
    expect(body.audience_label).toContain('1');
  });

  it('ပို့ခဲ့သည့် မှတ်တမ်း — ရောက်သည်/ဖတ်ပြီး အရေအတွက် ပြသည်', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText('စာရင်းအသစ်များ')).toBeTruthy());
    const row = screen.getByText('စာရင်းအသစ်များ').closest('tr');
    expect(row.textContent).toContain('12');
    expect(row.textContent).toContain('5 / 12');
    expect(row.textContent).toContain('Admin');
  });

  it('🧪 "ကျွန်ုပ်ထံ စမ်းပို့မည်" — ဖောက်သည် ၀ ဖြစ်လည် ပို့နိုင်ပြီး server မှ ပြန်ရသည့် ကြေညာချက်ကို ပြသည်', async () => {
    counts.all = 0; // ဖောက်သည် မရှိသေးသကဲ့သို့ (dev DB) — တကယ့် ပို့ချက် မှိန်နေမည်
    renderPage();
    await waitFor(() => expect(get.mock.calls.some(([p]) => String(p).includes('audience-count'))).toBe(true));

    expect(testBtn().disabled, 'ခေါင်းစဉ် မပါသေးလျှင် ပိတ်').toBe(true);
    expect(sendBtn().disabled, 'တကယ့် ပို့ချက် မှိန်နေရမည်').toBe(true);

    fireEvent.change(screen.getByPlaceholderText(/ဥပမာ/), { target: { value: 'စမ်းသပ် ခေါင်းစဉ်' } });
    await waitFor(() => expect(testBtn().disabled).toBe(false));
    // ဖောက်သည် ၀ ဖြစ်သည့် အကြောင်းနှင့် — 🧪 ဖြင့် စစ်ကြည့်ရန် အကြံပြုချက် ပေါ်ရမည်
    await waitFor(() => expect(screen.getByText(/အကောင့် မရှိသေးသဖြင့် ပို့စရာ မရှိပါ/)).toBeTruthy());
    expect(screen.getByText(/ကိုယ့်ထံ စမ်းပို့၍ စစ်ကြည့်နိုင်သည်/)).toBeTruthy();

    // server မှ တကယ်သိမ်းထားသည့် (normalize လုပ်ပြီး ပြန်လာသည့်) payload — စာမျက်နှာက ၎င်းကို ပြရမည်
    api.post.mockImplementationOnce(async () => ({
      notification: { id: 5, type: 'announcement', created_at: '2026-09-16T10:00:00Z', read_at: null,
        payload: { test: true, title: 'server မှ ပြန်လာသည့် ခေါင်းစဉ်', body: 'server မှ စာသား', link: '/wanted' } },
    }));
    fireEvent.click(testBtn());
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/announcements/test', expect.objectContaining({ title: 'စမ်းသပ် ခေါင်းစဉ်' })));

    // ဖောက်သည်ထံ မရောက်ကြောင်း · server မှ ပြန်ရသည့် အကြောင်းအရာ · ဖတ်မထားကြောင်း ပြရမည်
    await waitFor(() => expect(screen.getByText(/စမ်းသပ် အသိပေးချက် — သင့်အကောင့်ထံသာ/)).toBeTruthy());
    expect(document.body.textContent).toContain('server မှ ပြန်လာသည့် ခေါင်းစဉ်');
    expect(document.body.textContent).toContain('မဖတ်ရသေး');
    // မှတ်တမ်း ဇယားကို မထိရ (ဖောက်သည်ထံ မရောက်သဖြင့် sent မခေါ်ရ)
    expect(api.post.mock.calls.some(([p]) => p === '/api/announcements/send')).toBe(false);
  });

  it('🧪 စမ်းသပ် အသိပေးချက်ကို စာမျက်နှာ ပြန်ဖွင့်ချိန်လည် ပြပြီး "ရှင်းမည်" ဖြင့် ဖျက်သည်', async () => {
    existingTest = { id: 7, type: 'announcement', created_at: '2026-09-16T09:30:00Z', read_at: '2026-09-16T09:40:00Z',
      payload: { test: true, title: 'အရင် စမ်းထားသည့် ခေါင်းစဉ်', body: 'b', link: '' } };
    renderPage();
    await waitFor(() => expect(screen.getByText(/အရင် စမ်းထားသည့် ခေါင်းစဉ်/)).toBeTruthy());
    expect(document.body.textContent).toContain('ဖတ်ပြီး'); // read_at ရှိသဖြင့်

    fireEvent.click(screen.getByRole('button', { name: 'ရှင်းမည်' }));
    await waitFor(() => expect(api.del).toHaveBeenCalledWith('/api/announcements/test'));
    await waitFor(() => expect(screen.queryByText(/အရင် စမ်းထားသည့် ခေါင်းစဉ်/)).toBeNull());
  });

  it('ဖောက်သည် မြင်ရမည့် ပုံစံကို ပို့မီ ကြိုတင်ပြသည် (ခေါင်းစဉ်/စာသား/လင့်)', async () => {
    renderPage();
    await waitFor(() => expect(screen.getByText(/ဖောက်သည် ခေါင်းလောင်းထဲ မြင်ရမည့် ပုံစံ/)).toBeTruthy());
    const box = screen.getByText(/ဖောက်သည် ခေါင်းလောင်းထဲ မြင်ရမည့် ပုံစံ/).closest('.field');
    fireEvent.change(screen.getByPlaceholderText(/ဥပမာ/), { target: { value: 'အသိပေးချက်' } });
    await waitFor(() => expect(box.textContent).toContain('📢 အသိပေးချက်'));
    expect(box.textContent, 'လင့် မထည့်သေးလျှင် လမ်းညွှန် မပြရ').not.toContain('ကြည့်ရန်');
    fireEvent.change(screen.getByPlaceholderText(/properties/), { target: { value: 'https://example.com' } });
    await waitFor(() => expect(box.textContent).toContain('ကြည့်ရန်'));
  });
});
