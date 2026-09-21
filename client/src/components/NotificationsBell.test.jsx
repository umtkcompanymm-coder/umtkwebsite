// Regression guard — admin bell (NotificationsBell) သည် website ရဲ့ saved-search
// ("ကိုက်ညီသော စာရင်းများ") အသိပေးချက်များကို ပြန်မပြရ၊ ထို endpoint ကိုလည်း လုံးဝ မခေါ်ရ။
//
// အကြောင်းရင်း: saved search ကို website (Listing.jsx) မှသာ သိမ်းနိုင်သည် — admin/staff
// အကောင့်များအတွက် ထို section က "ကိုက်ညီမှု မရှိသေးပါ" ဗလာ အခြေအနေဖြင့် အမြဲ ပေါ်နေပြီး
// GET /api/saved-searches/notifications ကို ၃၀ စက္ကန့်တိုင်း ခေါ်နေခဲ့သည်။
// ဝယ်သူ/ငှားသူအတွက် CustomerBell (public website layout) တွင် ဆက်ပြသည် — ဤ test က
// admin bell ထဲ ပြန်ရောက်လာခြင်း (copy-paste regression) ကို ဖမ်းသည်။
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import NotificationsBell from './NotificationsBell.jsx';
import { LangProvider } from '../context/LangContext.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';
import { ToastProvider } from './Toast.jsx';

// test တစ်ခုချင်းစီ အလိုက် ပြောင်းနိုင်ရန် (ခွင့်ပြုချက် · မေးမြန်းချက် စာရင်း)
let perms = ['clients.view', 'inquiries.manage'];
let inquiryItems = [];

// api.get ကို spy အနေဖြင့် ထားပြီး ခေါ်လာသည့် path များကို စစ်နိုင်ရန်
const get = vi.fn(async (path) => {
  if (path === '/api/auth/me') {
    return { user: { id: 7, full_name: 'Admin', role: 'admin', permissions: perms } };
  }
  if (String(path).startsWith('/api/clients/follow-ups/due')) {
    return { items: [{ id: 1, title: 'မြေကွက် စာရွက်စာတမ်း စစ်ဆေးရန်', client_id: 3, due_date: '2026-09-14' }] };
  }
  if (String(path).startsWith('/api/admin/inquiries')) return { items: inquiryItems };
  return {};
});

vi.mock('../api.js', () => ({
  api: {
    get: (...args) => get(...args),
    post: vi.fn(async () => ({})),
    put: vi.fn(async () => ({})),
    del: vi.fn(async () => ({})),
  },
  fmtDateTime: (v) => String(v ?? ''),
  fmtDate: (v) => String(v ?? ''),
}));

function renderBell() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <ToastProvider>
            <NotificationsBell />
          </ToastProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

describe('NotificationsBell (admin) — saved-search အသိပေးချက် section', () => {
  beforeEach(() => {
    get.mockClear();
    perms = ['clients.view', 'inquiries.manage'];
    inquiryItems = [];
  });

  it('admin bell တွင် ကိုက်ညီသော စာရင်းများ section မပြရ · endpoint ကိုလည်း မခေါ်ရ', async () => {
    renderBell();

    // bell က Follow-up (နှင့် မေးမြန်းချက်) section များ ပုံမှန် render ဖြစ်ကြောင်း အရင် စစ်
    // ⚠️ ခေါင်းစဉ် "Follow-up" စာသားသည် tab label တွင်လည်း ပေါ်သဖြင့် fetch မပြီးမီ စစ်မိလျှင်
    // "ခေါ်ပြီးသား" ဟု မှားယွင်းစွာ ကောက်ချက် ရနိုင်သည် (flaky) — endpoint တကယ် ခေါ်ကြောင်း စောင့်သည်
    await waitFor(() => expect(screen.getAllByText('Follow-up').length).toBeGreaterThan(0), { timeout: 5000 });
    await waitFor(() => {
      const called = get.mock.calls.map(([p]) => String(p));
      expect(called.some((p) => p.includes('/api/clients/follow-ups/due'))).toBe(true);
    }, { timeout: 5000 });

    // 🔕 saved-search section (ခေါင်းစဉ် + ဗလာ အခြေအနေ စာသား) လုံးဝ မရှိရ
    expect(screen.queryByText('ကိုက်ညီသော စာရင်းများ')).toBeNull();
    expect(screen.queryByText(/ကိုက်ညီမှု မရှိသေးပါ/)).toBeNull();
    expect(screen.queryByText('အားလုံး ဖတ်ပြီး')).toBeNull();

    // 🌐 customer saved-search endpoint ကို လုံးဝ မခေါ်ရ (polling အပါ)
    const paths = get.mock.calls.map(([p]) => String(p));
    expect(paths.some((p) => p.includes('/api/saved-searches'))).toBe(false);
    // ခေါ်ရမည့် endpoint များ ခေါ်ခဲ့ကြောင်း (test က တကယ် render ဖြစ်သည်ဟု ဆိုနိုင်ရန်)
    expect(paths.some((p) => p.includes('/api/clients/follow-ups/due'))).toBe(true);
  });
});

// ============================================================
//  🔀 အမျိုးအစား filter tab — Follow-up နှင့် Website မေးမြန်းချက် ရောမနေစေရန်
//
//  စာရင်း ရှည်လာချိန် (သို့) item အမြင့် မတူချိန် section ၂ ခု အပေါ်အောက် ရောယှက်နေသလို ထင်ရသည် —
//  panel ထဲတွင် tab ဖြင့် တစ်မျိုးတည်း ရွေးကြည့်နိုင်သည်။ ဤ test က —
//   (က) ခွင့်ပြုချက် ၂ မျိုးလုံး ရှိလျှင် tab ၃ ခု (အားလုံး · Follow-up · မေးမြန်းချက်) ပေါ်ကြောင်း၊
//   (ခ) တစ်မျိုးတည်း ရွေးလျှင် ကျန်တစ်မျိုး၏ item လုံးဝ မပြကြောင်း (ရောမနေစေရ)၊
//   (ဂ) ခွင့်ပြုချက် တစ်မျိုးတည်းသာ ရှိလျှင် tab မလိုကြောင်း (ရွေးစရာ မရှိ) — သုံးချက်လုံးကို လော့ထားသည်။
// ============================================================
describe('NotificationsBell — အမျိုးအစား filter tab', () => {
  const FOLLOWUP_TITLE = 'မြေကွက် စာရွက်စာတမ်း စစ်ဆေးရန်';
  const INQ_NAME = 'ဒေါ်စန်းစန်း';
  const tabs = () => [...document.querySelectorAll('.noti-tab')];
  const tabNamed = (re) => tabs().find((b) => re.test(b.textContent));

  beforeEach(() => {
    perms = ['clients.view', 'inquiries.manage'];
    inquiryItems = [{ id: 9, name: INQ_NAME, created_at: '2026-09-16T08:00:00Z' }];
  });

  it('ခွင့်ပြုချက် ၂ မျိုးလုံး ရှိလျှင် tab ၃ ခု ＋ အမျိုးအစားတစ်ခုချင်း၏ အရေအတွက် ပြသည်', async () => {
    renderBell();
    // ⚠️ tab strip က ခွင့်ပြုချက် ရောက်ချင်း ပေါ်သည် — စာရင်း ၂ မျိုးလုံး ဆွဲပြီးမှ အရေအတွက် ပြည့်သည်။
    // အရေအတွက် ၀ ဖြစ်နေချိန် စစ်မိလျှင် "0" ဟု ပြနိုင်သဖြင့် (flaky) — တကယ် ရောက်သည်အထိ စောင့်သည်
    await waitFor(() => expect(tabs().length).toBe(3), { timeout: 5000 });
    await waitFor(() => {
      expect(tabs().map((b) => b.textContent)).toEqual(['အားလုံး2', 'Follow-up1', 'မေးမြန်းချက်1']);
    }, { timeout: 5000 });
    // မူလအတိုင်း "အားလုံး" ရွေးထားသည်
    expect(tabNamed(/^အားလုံး/).getAttribute('aria-pressed')).toBe('true');
    expect(tabNamed(/^မေးမြန်းချက်/).getAttribute('aria-pressed')).toBe('false');
    // body သည် scroll ဖြစ်နိုင်သဖြင့် tab strip ကို body အပြင်ဘက်တွင် ထားရမည် (scroll လုပ်လျှင် လွင့်မသွားရ)
    expect(document.querySelector('.followup-panel-body .noti-tabs')).toBeNull();
  });

  it('တစ်မျိုးတည်း ရွေးလျှင် ကျန်တစ်မျိုး လုံးဝ မပြရ — "အားလုံး" ပြန်နှိပ်လျှင် ၂ မျိုးလုံး ပြန်ပေါ်သည်', async () => {
    renderBell();
    // tab ၃ ခုက ခွင့်ပြုချက် ရောက်ချင်း ပေါ်သည် — စာရင်း ၂ မျိုးလုံး တကယ် ရောက်သည်အထိ စောင့်ရန်
    await waitFor(() => expect(tabs().length).toBe(3), { timeout: 5000 });
    await waitFor(() => expect(screen.getByText(FOLLOWUP_TITLE)).toBeTruthy(), { timeout: 5000 });
    expect(document.querySelectorAll('.noti-sec').length).toBe(2);

    fireEvent.click(tabNamed(/^မေးမြန်းချက်/));
    await waitFor(() => expect(screen.queryByText(FOLLOWUP_TITLE)).toBeNull());
    expect(document.querySelectorAll('.noti-sec').length, 'section တစ်ခုတည်းသာ ရှိရမည်').toBe(1);
    expect(screen.getByText(INQ_NAME), 'ရွေးထားသည့် section က ပြရမည်').toBeTruthy();

    fireEvent.click(tabNamed(/^အားလုံး/));
    await waitFor(() => expect(screen.getByText(FOLLOWUP_TITLE)).toBeTruthy());
    expect(document.querySelectorAll('.noti-sec').length).toBe(2);
  });

  it('ခွင့်ပြုချက် တစ်မျိုးတည်းသာ ရှိလျှင် tab မပြပါ (ရွေးစရာ မရှိ) ＋ section က ပုံမှန် ပြသည်', async () => {
    perms = ['clients.view'];
    renderBell();
    await waitFor(() => expect(screen.getByText(FOLLOWUP_TITLE)).toBeTruthy(), { timeout: 5000 });
    expect(tabs().length).toBe(0);
    expect(document.querySelectorAll('.noti-sec').length).toBe(1);
  });
});
