// ============================================================
// 🔔 ChatAlerts — popup logic (regression lock)
// ------------------------------------------------------------
//  refactor တစ်ခုက အောက်ပါ အပြုအမူများကို **တိတ်တဆိတ်** မ ပျက်စေရ —
//   · ရင်းမြစ် = `GET /api/live-chat/alerts` သာ (inbox filter/list ကို မ မှီခို)
//   · dedupe key = `<thread id>:<assigned_at>` (open = `<id>:open`)
//   · ပြန်လွှဲ/ခေါ်ယူ ခံရလျှင် (assigned_at အသစ်) popup ပြန် တက်
//   · chime — popup တက်သည့် tick တွင် တစ်ချက် သာ (unread တိုး + popup ထပ် မ မြည်)
//   · accept/release · အခြား tab (BroadcastChannel/localStorage) · အခွင့်အရေး
//
//  Run:  cd client && npx vitest run src/components/ChatAlerts.test.jsx
// ============================================================
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ChatAlerts from './ChatAlerts.jsx';

let me = { id: 1, role: 'admin', permissions: ['chat.manage'] };
const navigateSpy = vi.fn();
const toastSpy = vi.fn();
const chimeSpy = vi.fn();
const desktopSpy = vi.fn();
const get = vi.fn();
const post = vi.fn(async () => ({ ok: true }));

vi.mock('../api.js', () => ({ api: { get: (...a) => get(...a), post: (...a) => post(...a) } }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ user: me }) }));
vi.mock('../context/LangContext.jsx', () => ({ useLang: () => ({ t: (s) => s }) }));
vi.mock('./Toast.jsx', () => ({ useToast: () => ({ toast: toastSpy }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => navigateSpy }));
vi.mock('../lib/browserAlerts.js', () => ({
  playChime: (...a) => chimeSpy(...a),
  showDesktop: (...a) => desktopSpy(...a),
  primeOnFirstGesture: () => () => {},
}));

// 📡 jsdom တွင် BroadcastChannel မ ရှိသဖြင့် fake
class FakeBC {
  static instances = [];
  constructor(name) { this.name = name; this.onmessage = null; this.sent = []; FakeBC.instances.push(this); }
  postMessage(msg) { this.sent.push(msg); }
  close() { this.closed = true; }
}

const T1 = '2026-11-16T10:00:00.000Z';
const T2 = '2026-11-16T10:05:00.000Z';

const mineAlert = (over = {}) => ({
  id: 5, assigned_at: T1, visitor_name: 'ဦးမောင်မောင်', visitor_phone: '09771234567',
  last_body: 'အရှေ့ဒဂုံ အိမ် ဈေးနှုန်း မေးချင်ပါတယ်', ...over,
});
const openAlert = (over = {}) => ({
  id: 7, assigned_at: null, visitor_name: 'ဒေါ်ခင်', visitor_phone: '09770000000',
  last_body: 'မြေကွက် ရှိပါသလား', ...over,
});
const payload = (over = {}) => ({ mine: [], open: [], unread_total: 0, waiting: 0, staff_online: true, ...over });

const popup = () => screen.queryByRole('dialog', { name: 'စကားပြောခန်း အသစ်' });
const seenKeys = () => {
  try { return JSON.parse(localStorage.getItem('umtk:chat:popupSeen') || '[]'); } catch { return []; }
};

// နောက် poll တစ်ခု မောင်း (visibilitychange → poll)
const pollOnce = async () => {
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await waitFor(() => expect(get).toHaveBeenCalled());
  await act(async () => { await Promise.resolve(); });
};
const renderAlerts = async () => {
  const r = render(<ChatAlerts />);
  await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
  return r;
};
// chime ၂.၅ စက္ကန့် window ကျော်ရန် — Date သာ ရွှေ့ (timers ကို မ ထိ)
const advanceClock = (ms = 4000) => vi.setSystemTime(new Date(Date.now() + ms));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-16T10:00:00.000Z'));
  localStorage.clear();
  FakeBC.instances = [];
  globalThis.BroadcastChannel = FakeBC;
  me = { id: 1, role: 'admin', permissions: ['chat.manage'] };
  navigateSpy.mockClear(); toastSpy.mockClear(); chimeSpy.mockClear(); desktopSpy.mockClear();
  get.mockReset(); post.mockReset();
  get.mockResolvedValue(payload());
  post.mockResolvedValue({ ok: true });
});
afterEach(() => { vi.useRealTimers(); });

describe('ChatAlerts — popup logic', () => {
  it('ရင်းမြစ် — `/api/live-chat/alerts` သာ (inbox filter/list ကို မ မှီခို)', async () => {
    get.mockResolvedValue(payload({ mine: [mineAlert()], unread_total: 1 }));
    await renderAlerts();
    await waitFor(() => expect(popup()).toBeTruthy());
    const paths = get.mock.calls.map((c) => c[0]);
    expect(paths.every((p) => p === '/api/live-chat/alerts')).toBe(true);
    expect(paths.some((p) => String(p).includes('/threads'))).toBe(false);
  });

  it('dedupe key `<id>:<assigned_at>` — ပြပြီးသား assignment ကို ထပ် မ တက်', async () => {
    get.mockResolvedValue(payload({ mine: [mineAlert()] }));
    await renderAlerts();
    await waitFor(() => expect(popup()).toBeTruthy());
    expect(popup().textContent).toContain('ဦးမောင်မောင်');
    expect(seenKeys()).toContain(`5:${T1}`);

    fireEvent.click(screen.getByRole('button', { name: 'ပိတ်မည်' }));
    expect(popup()).toBeNull();
    await pollOnce();
    expect(popup()).toBeNull();
    expect(chimeSpy).toHaveBeenCalledTimes(1);
  });

  it('ပြန်လွှဲ/ခေါ်ယူ ခံရလျှင် (assigned_at အသစ်) popup ပြန် တက်', async () => {
    get.mockResolvedValue(payload({ mine: [mineAlert()] }));
    await renderAlerts();
    await waitFor(() => expect(popup()).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'ပိတ်မည်' }));

    advanceClock();
    get.mockResolvedValue(payload({ mine: [mineAlert({ assigned_at: T2 })] }));
    await pollOnce();

    await waitFor(() => expect(popup()).toBeTruthy());
    expect(seenKeys()).toEqual(expect.arrayContaining([`5:${T1}`, `5:${T2}`]));
    expect(chimeSpy).toHaveBeenCalledTimes(2);   // assignment အသစ် = အသံ အသစ်
  });

  it('open-mode (မ ခွဲရသေး) — `<id>:open` key · 🔔 လိုင်း · လွှဲ ခလုတ် မ ပါ', async () => {
    get.mockResolvedValue(payload({ open: [openAlert()] }));
    await renderAlerts();
    await waitFor(() => expect(popup()).toBeTruthy());

    expect(seenKeys()).toContain('7:open');
    expect(popup().textContent).toContain('အွန်လိုင်း ဝန်ထမ်း တစ်ဦး လက်ခံရန် လိုသည်');
    expect(popup().textContent).not.toMatch(/\d+s/);
    expect(screen.getByRole('button', { name: 'လက်ခံမည်' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'မအားပါ — လွှဲမည်' })).toBeNull();
  });

  it('mine-mode — ၉၀ စက္ကန့် countdown · `မအားပါ — လွှဲမည်` → release(busy)', async () => {
    get.mockResolvedValue(payload({ mine: [mineAlert()] }));
    await renderAlerts();
    await waitFor(() => expect(popup()).toBeTruthy());
    expect(popup().textContent).toContain('90s');

    fireEvent.click(screen.getByRole('button', { name: 'မအားပါ — လွှဲမည်' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith(
      '/api/live-chat/threads/5/assign', { assign: false, reason: 'busy' },
    ));
    expect(popup()).toBeNull();
  });

  it('လက်ခံ — server assign ခေါ် · ခန်း ဖွင့်ရန် `/app/chat?thread=<id>`', async () => {
    get.mockResolvedValue(payload({ mine: [mineAlert()] }));
    await renderAlerts();
    await waitFor(() => expect(popup()).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'လက်ခံမည်' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/live-chat/threads/5/assign', { assign: true }));
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/app/chat?thread=5'));
  });

  it('chime — popup တက်သည့် tick တွင် တစ်ချက် သာ (unread တိုးလည်း ထပ် မ မြည်)', async () => {
    get.mockResolvedValue(payload({ mine: [mineAlert()], unread_total: 1 }));
    await renderAlerts();
    await waitFor(() => expect(popup()).toBeTruthy());
    expect(chimeSpy).toHaveBeenCalledTimes(1);   // fresh alert + unread 0→1 ဖြစ်လည်း ၁ ချက်

    advanceClock();
    get.mockResolvedValue(payload({ mine: [mineAlert()], unread_total: 1 }));  // မ ပြောင်း
    await pollOnce();
    expect(chimeSpy).toHaveBeenCalledTimes(1);

    // ခန်း အသစ် မ ပါဘဲ စာ အသစ် သာ (unread တိုး) → popup မ တက်, အသံ တစ်ချက်
    advanceClock();
    get.mockResolvedValue(payload({ mine: [mineAlert()], unread_total: 2 }));
    await pollOnce();
    expect(chimeSpy).toHaveBeenCalledTimes(2);
    expect(popup()).toBeTruthy();
  });

  it('တစ် tick တွင် ခန်း ၂ ခု — popup တစ်ခု သာ (ကျန်ကို မှတ်သာ · နောက် မ တက်)', async () => {
    get.mockResolvedValue(payload({ mine: [mineAlert()], open: [openAlert()] }));
    await renderAlerts();
    await waitFor(() => expect(popup()).toBeTruthy());
    expect(popup().textContent).toContain('ဦးမောင်မောင်');
    expect(seenKeys()).toEqual(expect.arrayContaining([`5:${T1}`, '7:open']));
    expect(chimeSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'ပိတ်မည်' }));
    advanceClock();
    await pollOnce();
    expect(popup()).toBeNull();
  });

  it('အခြား tab က ပြပြီးသား key (localStorage) → popup မ တက်', async () => {
    localStorage.setItem('umtk:chat:popupSeen', JSON.stringify([`5:${T1}`]));
    get.mockResolvedValue(payload({ mine: [mineAlert()], unread_total: 1 }));
    await renderAlerts();
    await act(async () => { await Promise.resolve(); });
    expect(popup()).toBeNull();
    expect(chimeSpy).not.toHaveBeenCalled();
  });

  it('BroadcastChannel — ပြလျှင် ကျန် tab ကို အကြောင်းကြား · ကျန် tab ပြလျှင် ပိတ်', async () => {
    get.mockResolvedValue(payload({ mine: [mineAlert()] }));
    await renderAlerts();
    await waitFor(() => expect(popup()).toBeTruthy());

    const ch = FakeBC.instances[0];
    expect(ch.sent).toEqual([{ type: 'shown', key: `5:${T1}`, id: 5 }]);

    await act(async () => { ch.onmessage({ data: { type: 'shown', key: `5:${T1}`, id: 5 } }); });
    expect(popup()).toBeNull();
  });

  it('အခွင့်အရေး — `chat.manage` မ ရှိလျှင် poll/heartbeat မ လုပ် · popup မ တက်', async () => {
    me = { id: 2, role: 'staff', permissions: [] };
    render(<ChatAlerts />);
    await act(async () => { await Promise.resolve(); });
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(popup()).toBeNull();
  });
});
