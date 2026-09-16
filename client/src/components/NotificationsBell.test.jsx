// Regression guard — admin bell (NotificationsBell) သည် website ရဲ့ saved-search
// ("ကိုက်ညီသော စာရင်းများ") အသိပေးချက်များကို ပြန်မပြရ၊ ထို endpoint ကိုလည်း လုံးဝ မခေါ်ရ။
//
// အကြောင်းရင်း: saved search ကို website (Listing.jsx) မှသာ သိမ်းနိုင်သည် — admin/staff
// အကောင့်များအတွက် ထို section က "ကိုက်ညီမှု မရှိသေးပါ" ဗလာ အခြေအနေဖြင့် အမြဲ ပေါ်နေပြီး
// GET /api/saved-searches/notifications ကို ၃၀ စက္ကန့်တိုင်း ခေါ်နေခဲ့သည်။
// ဝယ်သူ/ငှားသူအတွက် CustomerBell (public website layout) တွင် ဆက်ပြသည် — ဤ test က
// admin bell ထဲ ပြန်ရောက်လာခြင်း (copy-paste regression) ကို ဖမ်းသည်။
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import NotificationsBell from './NotificationsBell.jsx';
import { LangProvider } from '../context/LangContext.jsx';
import { AuthProvider } from '../context/AuthContext.jsx';
import { ToastProvider } from './Toast.jsx';

// api.get ကို spy အနေဖြင့် ထားပြီး ခေါ်လာသည့် path များကို စစ်နိုင်ရန်
const get = vi.fn(async (path) => {
  if (path === '/api/auth/me') {
    return {
      user: {
        id: 7, full_name: 'Admin', role: 'admin',
        permissions: ['clients.view', 'inquiries.manage'],
      },
    };
  }
  if (String(path).startsWith('/api/clients/follow-ups/due')) {
    return { items: [{ id: 1, title: 'မြေကွက် စာရွက်စာတမ်း စစ်ဆေးရန်', client_id: 3, due_date: '2026-09-14' }] };
  }
  if (String(path).startsWith('/api/admin/inquiries')) return { items: [] };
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
  beforeEach(() => { get.mockClear(); });

  it('admin bell တွင် ကိုက်ညီသော စာရင်းများ section မပြရ · endpoint ကိုလည်း မခေါ်ရ', async () => {
    renderBell();

    // bell က Follow-up (နှင့် မေးမြန်းချက်) section များ ပုံမှန် render ဖြစ်ကြောင်း အရင် စစ်
    // (timeout ကို ပိုရှည်ထားသည် — suite တစ်ခုလုံး တပြိုင်နက် run ချိန် CPU ပြည့်နေလျှင် 1s မလုံင့်နိုင်)
    await waitFor(() => expect(screen.getAllByText('Follow-up').length).toBeGreaterThan(0), { timeout: 5000 });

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
