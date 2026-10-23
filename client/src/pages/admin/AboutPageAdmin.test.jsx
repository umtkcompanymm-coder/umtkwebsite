// ============================================================
//  🎨 About (Admin) — "ဘာကြောင့် ရွေးချယ်သင့်သလဲ" အိုင်ကွန် picker tests
//
//  အသုံးပြုသူ တိုင်ချက် ၂ ခုကို လော့ထားသည် —
//   (က) ရွေးစရာ emoji စာရင်းတွင် 📌 🤝 ⏰ ✅ (နှင့် ⏱️) မပါဘဲ ရွေးလို့ မရခဲ့ခြင်း၊
//   (ခ) `<details>` ဖြင့် လုပ်ထားသဖြင့် panel တစ်ခုချင်း သီးခြား ပွင့်နေ၍
//       အပေါ်တစ်ခု ဖွင့်ထားပြီး အောက်တစ်ခု ဖွင့်လျှင် အပေါ်က မပိတ်ခဲ့ခြင်း —
//       ယခု တစ်ချိန်တည်း တစ်ခုသာ ဖွင့်ရမည်။
// ============================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const get = vi.fn();
const put = vi.fn(async () => ({}));

const SETTINGS = {
  about: 'UMTK Real Estate အကြောင်း',
  about_trust: JSON.stringify([
    { icon: '✅', title: 'လိုင်စင်ရ ဝန်ဆောင်မှု', text: 'တရားဝင် မှတ်ပုံတင်ထားသည်' },
    { icon: '🤝', title: 'ပွင့်လင်းသော ဈေးနှုန်း', text: 'ဈေးနှုန်း ပွင့်လင်းစွာ ဖော်ပြသည်' },
  ]),
};

// SettingsContext ကို ဖတ်သဖြင့် api.js ၏ helper များပါ လိုသည် (မဟုတ်လျှင် setMoneyUnit မရှိ၍ ကျ)
vi.mock('../../api.js', () => ({
  api: {
    get: (...a) => get(...a),
    put: (...a) => put(...a),
    post: vi.fn(async () => ({})),
    del: vi.fn(async () => ({})),
  },
  fmtDateTime: (v) => String(v ?? ''),
  fmtDate: (v) => String(v ?? ''),
  setMoneyUnit: () => {},
  toYmd: (v) => String(v ?? ''),
}));

import AboutPageAdmin from './AboutPageAdmin.jsx';
import { SettingsProvider } from '../../context/SettingsContext.jsx';
import { LangProvider } from '../../context/LangContext.jsx';
import { ToastProvider } from '../../components/Toast.jsx';
import { AuthProvider } from '../../context/AuthContext.jsx';
import { ConfirmProvider } from '../../components/ConfirmDialog.jsx';
import { KNOWLEDGE_COVERS } from '../../lib/knowledgeCategories.js';

function renderPage() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <ToastProvider>
          <AuthProvider>
            <SettingsProvider>
              <ConfirmProvider>
                <AboutPageAdmin />
              </ConfirmProvider>
            </SettingsProvider>
          </AuthProvider>
        </ToastProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

// "ပြောင်းမည်" ခလုတ်များ (row တစ်ခုလျှင် တစ်ခု) — SettingsProvider load ပြီးမှ ပေါ်သည်
async function triggers() {
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'ပြောင်းမည်' }).length).toBe(2));
  return screen.getAllByRole('button', { name: 'ပြောင်းမည်' });
}

describe('About (Admin) — အိုင်ကွန် picker', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    get.mockReset();
    put.mockClear();
    get.mockImplementation(async (path) => {
      if (path === '/api/auth/me') {
        return { user: { id: 1, full_name: 'Admin', role: 'admin', permissions: ['settings.manage'] } };
      }
      if (path === '/api/settings') return { settings: { ...SETTINGS } };
      return {};
    });
  });

  it('ရွေးစရာ စာရင်းတွင် 📌 🤝 ⏰ ✅ ⏱️ ပါသည်', () => {
    const icons = KNOWLEDGE_COVERS.map((c) => c.icon);
    for (const e of ['📌', '🤝', '⏰', '✅', '⏱️']) expect(icons).toContain(e);
  });

  it('ဖွင့်ထားသည့် panel တစ်ခုသာ ရှိသည် — အောက်တစ်ခု ဖွင့်လျှင် အပေါ်က ပိတ်သည်', async () => {
    renderPage();
    const [first, second] = await triggers();

    // ဖွင့်မထားချိန် — emoji ခလုတ် လုံးဝ မရှိ
    expect(screen.queryByRole('button', { name: '📌' })).toBeNull();

    fireEvent.click(first);
    expect(first.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getAllByRole('button', { name: '📌' }).length).toBe(1);

    // ဒုတိယ row ကို ဖွင့် — ပထမ panel ပိတ်သွားရမည် (emoji grid တစ်ခုသာ ကျန်)
    fireEvent.click(second);
    expect(second.getAttribute('aria-expanded')).toBe('true');
    expect(first.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getAllByRole('button', { name: '📌' }).length).toBe(1);
  });

  it('emoji ရွေးလျှင် အိုင်ကွန် ပြောင်းပြီး panel ပိတ်သည်', async () => {
    renderPage();
    const [, second] = await triggers();

    fireEvent.click(second);
    fireEvent.click(screen.getByRole('button', { name: '📌' }));

    // panel ပိတ် — 📌 သည် tile (စာသား) အဖြစ်သာ ကျန်
    expect(screen.queryByRole('button', { name: '📌' })).toBeNull();
    expect(second.getAttribute('aria-expanded')).toBe('false');
    // 📌 သည် tile (စာသား) အဖြစ်သာ ကျန် · Website preview တွင်ပါ ပေါ်သဖြင့်
    // စာသားဖြင့် မဟုတ်ဘဲ editor row ကို တိုက်ရိုက် စစ်သည်
    const rows = document.querySelectorAll('.trust-editor-row');
    expect(rows[1].textContent).toContain('📌');
    // ပထမ row ၏ အိုင်ကွန် မပြောင်း
    expect(rows[0].textContent).toContain('✅');
  });

  it('Esc နှိပ်လျှင် panel ပိတ်သည်', async () => {
    renderPage();
    const [first] = await triggers();

    fireEvent.click(first);
    expect(screen.getAllByRole('button', { name: '📌' }).length).toBe(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: '📌' })).toBeNull();
    expect(first.getAttribute('aria-expanded')).toBe('false');
  });
});
