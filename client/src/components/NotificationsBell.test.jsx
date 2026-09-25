// Regression guard — admin bell (NotificationsBell) သည် website ရဲ့ saved-search
// ("ကိုက်ညီသော စာရင်းများ") အသိပေးချက်များကို ပြန်မပြရ၊ ထို endpoint ကိုလည်း လုံးဝ မခေါ်ရ။
//
// အကြောင်းရင်း: saved search ကို website (Listing.jsx) မှသာ သိမ်းနိုင်သည် — admin/staff
// အကောင့်များအတွက် ထို section က "ကိုက်ညီမှု မရှိသေးပါ" ဗလာ အခြေအနေဖြင့် အမြဲ ပေါ်နေပြီး
// GET /api/saved-searches/notifications ကို ၃၀ စက္ကန့်တိုင်း ခေါ်နေခဲ့သည်။
// ဝယ်သူ/ငှားသူအတွက် CustomerBell (public website layout) တွင် ဆက်ပြသည် — ဤ test က
// admin bell ထဲ ပြန်ရောက်လာခြင်း (copy-paste regression) ကို ဖမ်းသည်။
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import NotificationsBell from './NotificationsBell.jsx';

// 🔊🖥️ ခွဲဝေခံရချိန် အသံ/Desktop အသိပေးချက် — ဤ test တွင် တကယ် အသံ မဖွင့်/notification မ ထုတ်ရ
// (jsdom တွင် AudioContext/Notification မရှိလျှင်လညျး guard ရှိပြီးသား)။ ခေါ်ခြင်း/မခေါ်ခြင်း
// ကို စစ်ရန်သာ spy ထားသည် — helper ၏ အတွင်းပိုင်း အလုပ်လုပ်ပုံကို browserAlerts.test.js က စစ်သည်။
const alerts = vi.hoisted(() => ({
  alertAssign: vi.fn(),
  alertSupported: vi.fn(() => true),
  desktopEnabled: vi.fn(() => false),
  playChime: vi.fn(() => true),
  primeAudio: vi.fn(),
  primeOnFirstGesture: vi.fn(() => () => {}),
  requestDesktop: vi.fn(async () => 'granted'),
  setDesktopPref: vi.fn(),
  setSoundPref: vi.fn(),
  soundEnabled: vi.fn(() => true),
}));
vi.mock('../lib/browserAlerts.js', () => alerts);
import { LangProvider } from '../context/LangContext.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';
import { ToastProvider } from './Toast.jsx';

// test တစ်ခုချင်းစီ အလိုက် ပြောင်းနိုင်ရန် (ခွင့်ပြုချက် · မေးမြန်းချက် စာရင်း)
let perms = ['clients.view', 'inquiries.manage'];
let inquiryItems = [];
let assignedMeItems = [];

// api.post — ✅ လက်ခံပြီး (accept) ခေါ်မှုကို စစ်နိုင်ရန်
const post = vi.fn(async () => ({}));

// api.get ကို spy အနေဖြင့် ထားပြီး ခေါ်လာသည့် path များကို စစ်နိုင်ရန်
const get = vi.fn(async (path) => {
  if (path === '/api/auth/me') {
    return { user: { id: 7, full_name: 'Admin', role: 'admin', permissions: perms } };
  }
  if (String(path).startsWith('/api/clients/follow-ups/due')) {
    return { items: [{ id: 1, title: 'မြေကွက် စာရွက်စာတမ်း စစ်ဆေးရန်', client_id: 3, due_date: '2026-09-14' }] };
  }
  if (String(path).includes('/api/admin/inquiries/assigned-to-me')) return { items: assignedMeItems };
  if (String(path).startsWith('/api/admin/inquiries')) return { items: inquiryItems };
  return {};
});

vi.mock('../api.js', () => ({
  api: {
    get: (...args) => get(...args),
    post: (...args) => post(...args),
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
    assignedMeItems = [];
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

  it('ခွင့်ပြုချက် ၂ မျိုးလုံး ရှိလျှင် tab ၄ ခု ＋ အမျိုးအစားတစ်ခုချင်း၏ အရေအတွက် ပြသည်', async () => {
    renderBell();
    // ⚠️ tab strip က ခွင့်ပြုချက် ရောက်ချင်း ပေါ်သည် — စာရင်း ၂ မျိုးလုံး ဆွဲပြီးမှ အရေအတွက် ပြည့်သည်။
    // အရေအတွက် ၀ ဖြစ်နေချိန် စစ်မိလျှင် "0" ဟု ပြနိုင်သဖြင့် (flaky) — တကယ် ရောက်သည်အထိ စောင့်သည်
    await waitFor(() => expect(tabs().length).toBe(4), { timeout: 5000 });
    await waitFor(() => {
      expect(tabs().map((b) => b.textContent)).toEqual(['အားလုံး2', 'Follow-up1', 'မေးမြန်းချက်1', '👤 ကျွန်ုပ်ထံ ခွဲထား0']);
    }, { timeout: 5000 });
    // မူလအတိုင်း "အားလုံး" ရွေးထားသည်
    expect(tabNamed(/^အားလုံး/).getAttribute('aria-pressed')).toBe('true');
    expect(tabNamed(/^မေးမြန်းချက်/).getAttribute('aria-pressed')).toBe('false');
    // body သည် scroll ဖြစ်နိုင်သဖြင့် tab strip ကို body အပြင်ဘက်တွင် ထားရမည် (scroll လုပ်လျှင် လွင့်မသွားရ)
    expect(document.querySelector('.followup-panel-body .noti-tabs')).toBeNull();
  });

  it('တစ်မျိုးတည်း ရွေးလျှင် ကျန်တစ်မျိုး လုံးဝ မပြရ — "အားလုံး" ပြန်နှိပ်လျှင် ၂ မျိုးလုံး ပြန်ပေါ်သည်', async () => {
    renderBell();
    // tab ၄ ခုက ခွင့်ပြုချက် ရောက်ချင်း ပေါ်သည် — စာရင်း ၂ မျိုးလုံး တကယ် ရောက်သည်အထိ စောင့်ရန်
    await waitFor(() => expect(tabs().length).toBe(4), { timeout: 5000 });
    await waitFor(() => expect(screen.getByText(FOLLOWUP_TITLE)).toBeTruthy(), { timeout: 5000 });
    expect(document.querySelectorAll('.noti-sec').length).toBe(2);

    fireEvent.click(tabNamed(/^မေးမြန်းချက်/));
    await waitFor(() => expect(screen.queryByText(FOLLOWUP_TITLE)).toBeNull());
    expect(document.querySelectorAll('.noti-sec').length, 'section တစ်ခုတည်းသာ ရှိရမည်').toBe(1);
    expect(screen.getByText(INQ_NAME), 'ရွေးထားသည့် section က ပြရမည်').toBeTruthy();

    // 👤 ခွဲထား tab — item မရှိလျှင် ဗလာ အခြေအနေသာ ပြသည် (section တစ်ခုတည်း)
    fireEvent.click(tabNamed(/ခွဲထား/));
    await waitFor(() => expect(screen.queryByText(FOLLOWUP_TITLE)).toBeNull());
    expect(document.querySelectorAll('.noti-sec').length).toBe(1);
    expect(screen.getByText(/ကိုယ့်ထံ ခွဲထားသည့် မေးမြန်းချက် မရှိပါ/)).toBeTruthy();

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

// ============================================================
//  👤 ကျွန်ုပ်ထံ ခွဲထားသည့် မေးမြန်းချက် (assigned-to-me) section —
//  Admin/Manager က ခွဲထားသည့် မေးမြန်းချက်များ ခေါင်းလောင်းထဲ သီးခြား section ဖြင့် ပေါ်ရမည်။
//  · endpoint ခေါ်ခြင်း · item ပေါ်မှု · tab badge အရေအတွက် · count ထဲ ပါဝင်မှု
// ============================================================
describe('NotificationsBell — ကျွန်ုပ်ထံ ခွဲထား (assigned-to-me)', () => {
  const tabs = () => [...document.querySelectorAll('.noti-tab')];
  const tabNamed = (re) => tabs().find((b) => re.test(b.textContent));

  beforeEach(() => {
    get.mockClear();
    perms = ['clients.view', 'inquiries.manage'];
    inquiryItems = [];
    assignedMeItems = [];
  });

  it('endpoint ခေါ်ပြီး ခွဲထားခံရသည့် မေးမြန်းချက်ကို section တစ်ခုအဖြင့် ပြသည်', async () => {
    assignedMeItems = [{ id: 55, name: 'ကိုဇော်', phone: '0978111222', message: 'စမ်းသပ် လွှဲပြောင်းချက်', status: 'new', assigned_at: '2026-09-25T09:00:00Z', created_at: '2026-09-25T08:00:00Z' }];
    renderBell();
    await waitFor(() => {
      const called = get.mock.calls.map(([p]) => String(p));
      expect(called.some((p) => p.includes('/api/admin/inquiries/assigned-to-me'))).toBe(true);
    }, { timeout: 5000 });
    await waitFor(() => expect(screen.getByText(/ကိုဇော်/)).toBeTruthy(), { timeout: 5000 });
    // badge တွင်လည်း ရေတွက်သည်
    await waitFor(() => {
      const assignedTab = tabs().find((b) => b.textContent.includes('ခွဲထား'));
      expect(assignedTab?.textContent).toContain('1');
    }, { timeout: 5000 });
  });

  // ============================================================
  //  ✅ လက်ခံပြီး အတည်ပြုခြင်း + 🧑‍💼 ခွဲပေးသူ (028)
  // ------------------------------------------------------------
  //  ခွဲပေးသူ Admin/Manager သည် “ခွဲပြီးပြီ” ဟု ထင်နေရာမှ တာဝန်ခံ တကယ် လက်ခံမိမမိ သိရန်
  //  (က) item တွင် ခွဲပေးသူ အမည် ပြရမည်၊ (ခ) မလက်ခံရသေးလျှင် ⏳ + လက်ခံခလုတ် ပြရမည်၊
  //  (ဂ) ခလုတ် နှိပ်လျှင် POST /accept ခေါ်ပြီး **detail စာမျက်နှာသို့ မသွားရ** (item သည် Link ဖြစ်သည်)။
  // ============================================================
  it('ခွဲပေးသူ အမည် ပြပြီး ⏳ မလက်ခံရသေး နှင့် လက်ခံခလုတ် ပြသည်', async () => {
    assignedMeItems = [{
      id: 77, name: 'ကိုဇော်', phone: '0978111222', status: 'new',
      assigned_at: '2026-09-25T09:00:00Z', accepted_at: null, assigned_by_name: 'Administrator',
    }];
    renderBell();
    await waitFor(() => expect(screen.getByText(/ကိုဇော်/)).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByText(/Administrator/), 'ဘယ်သူ ခွဲပေးလိုက်လဲ ပြရမည်').toBeTruthy();
    expect(screen.getByText(/မလက်ခံရသေး/)).toBeTruthy();
    expect(screen.getByText(/လက်ခံပြီး အတည်ပြုမည်/)).toBeTruthy();
  });

  it('လက်ခံခလုတ် နှိပ်လျှင် accept endpoint ခေါ်သည် (item သည် Link — detail သို့ မသွားရ)', async () => {
    assignedMeItems = [{
      id: 77, name: 'ကိုဇော်', phone: '0978111222', status: 'new',
      assigned_at: '2026-09-25T09:00:00Z', accepted_at: null, assigned_by_name: 'Administrator',
    }];
    post.mockClear();
    renderBell();
    await waitFor(() => expect(screen.getByText(/လက်ခံပြီး အတည်ပြုမည်/)).toBeTruthy(), { timeout: 5000 });
    fireEvent.click(screen.getByText(/လက်ခံပြီး အတည်ပြုမည်/));
    await waitFor(() => expect(post).toHaveBeenCalled(), { timeout: 5000 });
    expect(post.mock.calls[0][0]).toBe('/api/admin/inquiries/77/accept');
    // လက်ခံပြီးနောက် စာရင်း ပြန်စစ်ရမည် (accepted_at ရောက်လာလျှင် ✅ ပြောင်းပြရန်)
    expect(get.mock.calls.map(([p]) => String(p)).some((p) => p.includes('/api/admin/inquiries/assigned-to-me'))).toBe(true);
  });

  it('လက်ခံပြီးသား ဖြစ်နေလျှင် ✅ ပြပြီး လက်ခံခလုတ် လုံးဝ မပြရ', async () => {
    assignedMeItems = [{
      id: 78, name: 'မြင့်မြင့်', status: 'new',
      assigned_at: '2026-09-25T09:00:00Z', accepted_at: '2026-09-25T09:30:00Z', assigned_by_name: 'Administrator',
    }];
    renderBell();
    await waitFor(() => expect(screen.getByText(/မြင့်မြင့်/)).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByText(/လက်ခံပြီး/)).toBeTruthy();
    expect(screen.queryByText(/လက်ခံပြီး အတည်ပြုမည်/)).toBeNull();
    expect(screen.queryByText(/မလက်ခံရသေး/)).toBeNull();
  });

  it('ခွဲထားခြင်း မရှိလျှင် — tab နှိပ်မှ ဗလာ အခြေအနေ ပြသည် ("အားလုံး" တွင် မပြ — admin မနှောင့်ယှက်ရ)', async () => {
    renderBell();
    await waitFor(() => {
      const called = get.mock.calls.map(([p]) => String(p));
      expect(called.some((p) => p.includes('/api/admin/inquiries/assigned-to-me'))).toBe(true);
    }, { timeout: 5000 });
    // item မရှိ → "အားလုံး" တွင် section လုံးဝ မပြ (empty section က မနှောင့်ယှက်စေရန်)
    expect(screen.queryByText(/ကိုယ့်ထံ ခွဲထားသည့် မေးမြန်းချက် မရှိပါ/)).toBeNull();
    // 👤 tab နှိပ်လျှင်မှ ဗလာ အခြေအနေ ပြသည်
    fireEvent.click(tabNamed(/ခွဲထား/));
    await waitFor(() => expect(screen.getByText(/ကိုယ့်ထံ ခွဲထားသည့် မေးမြန်းချက် မရှိပါ/)).toBeTruthy(), { timeout: 5000 });
  });
});

// ============================================================
//  🔊🖥️ အသံ + Desktop အသိပေးချက် — ခွဲဝေခံရချိန် မျက်နှာပြင် မကြည့်နေလည်း သိရစေရန်
// ------------------------------------------------------------
//  ဤ test က ဖမ်းသည့် အချက်များ —
//   (က) 🔊/🖥️ ခလုတ် strip ပေါ်ပြီး မူလအခြေအနေ (အသံ ဖွင့် · Desktop ပိတ်) မှန်ကြောင်း၊
//   (ခ) ခလုတ် နှိပ်လျှင် ဆက်တင် တကယ် သိမ်းကြောင်း (Desktop မှာ permission ပါ တောင်းကြောင်း)၊
//   (ဂ) ⚠️ ပထမဆုံး load (seed) တွင် alert လုံးဝ မထွက်ရ — ရှိပြီးသား ခွဲထားမှုများအတွက်
//       page reload တိုင်း အသံ/notification ထွက်လျှင် အလွန် နှောင့်ယှက်မည်၊ **id အသစ်** ရောက်မှသာ ထွက်ရ။
// ============================================================
describe('NotificationsBell — အသံ · Desktop အသိပေးချက်', () => {
  const prefBtns = () => [...document.querySelectorAll('.noti-pref-btn')];

  beforeEach(() => {
    get.mockClear();
    Object.values(alerts).forEach((f) => f.mockClear?.());
    perms = ['clients.view', 'inquiries.manage'];
    inquiryItems = [];
    assignedMeItems = [];
  });

  it('panel တွင် 🔊/🖥️ strip ပြပြီး မူလအတိုင်း အသံ ဖွင့် · Desktop ပိတ် ဖြစ်သည်', async () => {
    renderBell();
    await waitFor(() => expect(document.querySelector('.noti-alert-prefs')).toBeTruthy(), { timeout: 5000 });
    const btns = prefBtns();
    expect(btns.length).toBe(2);
    expect(btns[0].getAttribute('aria-pressed'), 'အသံ — မူလအတိုင်း ဖွင့်').toBe('true');
    expect(btns[1].getAttribute('aria-pressed'), 'Desktop — မူလအတိုင်း ပိတ် (permission ကို ကိုယ်တိုင် ရွေးရမည်)').toBe('false');
  });

  it('အသံ ခလုတ် — ပိတ်လျှင် ဆက်တင် သိမ်းသည် · ပြန်ဖွင့်လျှင် နမူနာ chime ဖွင့်ပြသည်', async () => {
    renderBell();
    await waitFor(() => expect(prefBtns().length).toBe(2), { timeout: 5000 });
    fireEvent.click(prefBtns()[0]);
    expect(alerts.setSoundPref).toHaveBeenCalledWith(false);
    await waitFor(() => expect(prefBtns()[0].getAttribute('aria-pressed')).toBe('false'));
    fireEvent.click(prefBtns()[0]);
    expect(alerts.setSoundPref).toHaveBeenLastCalledWith(true);
    expect(alerts.playChime, 'ဖွင့်ချိန် အသံ မှန်/မမှန် ချက်ချင်း သိရန် နမူနာ chime').toHaveBeenCalled();
  });

  it('Desktop ခလုတ် — permission တောင်းပြီး ရလျှင် ဖွင့်သည် (ပိတ်ထားလျှင် permission မ တောင်းရ)', async () => {
    renderBell();
    await waitFor(() => expect(prefBtns().length).toBe(2), { timeout: 5000 });
    fireEvent.click(prefBtns()[1]);
    await waitFor(() => expect(alerts.requestDesktop).toHaveBeenCalled(), { timeout: 5000 });
    await waitFor(() => expect(alerts.setDesktopPref).toHaveBeenCalledWith(true));
    expect(prefBtns()[1].getAttribute('aria-pressed')).toBe('true');
  });

  it('ခွဲထားမှု အသစ် (id အသစ်) ရောက်မှသာ alertAssign ခေါ်သည် — ပထမဆုံး load တွင် မခေါ်ရ', async () => {
    assignedMeItems = [{ id: 55, name: 'ကိုဇော်', phone: '0978111222', status: 'new', assigned_at: '2026-09-25T09:00:00Z' }];
    renderBell();
    await waitFor(() => {
      const called = get.mock.calls.map(([p]) => String(p));
      expect(called.some((p) => p.includes('/api/admin/inquiries/assigned-to-me'))).toBe(true);
    }, { timeout: 5000 });
    // seed — ရှိပြီးသား ခွဲထားမှုအတွက် အသံ/Desktop/notification လုံးဝ မထွက်ရ (reload တိုင်း နှောင့်ယှက်မည်)
    expect(alerts.alertAssign).not.toHaveBeenCalled();

    // Inquiries စာမျက်နှာမှ ခွဲဝေလိုက်ချိန် dispatch လုပ်သည့် event — id အသစ် ပါလာသည်
    assignedMeItems = [
      { id: 99, name: 'ဒေါ်မြင့်', phone: '0997000111', status: 'new', assigned_at: '2026-09-25T10:00:00Z' },
      ...assignedMeItems,
    ];
    await act(async () => { window.dispatchEvent(new Event('inquiries-changed')); });
    await waitFor(() => expect(alerts.alertAssign).toHaveBeenCalledTimes(1), { timeout: 5000 });
    const arg = alerts.alertAssign.mock.calls[0][0];
    expect(arg.title).toContain('မေးမြန်းချက် အသစ်');
    expect(arg.body, 'notification စာတွင် အမည်/ဖုန်း ပါရမည်').toContain('ဒေါ်မြင့်');
    expect(typeof arg.onClick, 'notification နှိပ်လျှင် ထို မေးမြန်းချက် detail သို့ သွားရန် callback').toBe('function');
  });
});
