// ============================================================
//  🔑 API Keys Hub (SettingsTab → 🔑 API Keys) — Behavioral tests
//
//  Hub ရဲ့ အဓိက ကတိများ —
//   1. key/password အားလုံး (Gemini · Telegram · Email/SMTP · MEGA · Maps) ကို တစ်နေရာတည်းမှ ထည့်/သိမ်း/စမ်းနိုင်
//   2. 🔐 သိမ်းထားပြီးသား secret များကို DOM ထဲ ပြန်မပြရ (•••••••• သာ) — မရိုက်ဘဲ သိမ်းလျှင် လုံးဝ မပို့ရ
//   3. "ဖျက်မည်" (🗑) ကသာ __CLEAR__ sentinel ဖြင့် ရှင်းသည် (ဗလာ = မထိ)
//   4. Row တိုင်း သက်ဆိုင်ရာ test endpoint (gemini/telegram/email/mega) ကို မှန်ကန်စွာ ခေါ်ရ
// ============================================================
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// api.js ကို spy ဖြင့် အစားထိုး — မည်သည့် endpoint ခေါ်သည် / ဘာ body ပို့သည်ကို စစ်ရန်
const get = vi.fn();
const put = vi.fn(async () => ({}));
const post = vi.fn(async () => ({ message: '✅ ok' }));

const STORED = {
  smtp_enabled: '1',
  notify_email: 'owner@example.com',
  company_name: 'UMTK',
  gemini_api_key: 'STORED-GEMINI-KEY',
  gemini_model: 'gemini-2.5-flash',
  tg_token: 'STORED-TG-TOKEN',
  tg_chat_id: '-100123',
  mail_api: '',
  mail_api_key: 'STORED-MAIL-KEY',
  smtp_host: 'smtp.gmail.com',
  smtp_port: '587',
  smtp_user: 'owner@example.com',
  smtp_pass: 'STORED-SMTP-PASS',
  mega_email: 'backup@example.com',
  mega_password: 'STORED-MEGA-PASS',
  google_maps_api_key: '',
};

vi.mock('../../api.js', () => ({
  api: {
    get: (...a) => get(...a),
    put: (...a) => put(...a),
    post: (...a) => post(...a),
    del: vi.fn(async () => ({})),
  },
  fmtDateTime: (v) => String(v ?? ''),
  fmtDate: (v) => String(v ?? ''),
  setMoneyUnit: () => {},
  toYmd: (v) => String(v ?? ''),
}));

import { ApiKeysTab } from './AdminPanel.jsx';
import { SettingsProvider } from '../../context/SettingsContext.jsx';
import { LangProvider } from '../../context/LangContext.jsx';
import { ToastProvider } from '../../components/Toast.jsx';
import { AuthProvider } from '../../context/AuthContext.jsx';

function renderHub() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <ToastProvider>
          <AuthProvider>
            <SettingsProvider>
              <ApiKeysTab />
            </SettingsProvider>
          </AuthProvider>
        </ToastProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

// row ခေါင်းစဉ် (button) ကို နှိပ်၍ ဖွင့်
async function openRow(nameRe) {
  const btn = await screen.findByRole('button', { name: nameRe });
  fireEvent.click(btn);
  return btn;
}

describe('API Keys Hub — တစ်နေရာတည်းမှ ထည့်/သိမ်း/စမ်း', () => {
  beforeEach(() => {
    // SettingsProvider တွင် short-TTL cache ရှိသည် — test တစ်ခုနှင့် တစ်ခု ကူးစက်ခြင်း ရှောင်
    localStorage.clear();
    sessionStorage.clear();
    get.mockReset();
    put.mockClear();
    post.mockClear();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    get.mockImplementation(async (path) => {
      if (path === '/api/auth/me') {
        return { user: { id: 1, full_name: 'Admin', role: 'admin', permissions: ['settings.manage'] } };
      }
      if (path === '/api/settings') return { settings: { ...STORED } };
      return {};
    });
  });

  it('integration ၅ ခုလုံး ပြပြီး သတ်မှတ်ပြီး/မသတ်မှတ်ရသေး badge မှန်သည်', async () => {
    renderHub();
    await waitFor(() => expect(screen.getByText(/AI — Gemini/)).toBeTruthy());
    for (const name of [/AI — Gemini/, /Telegram Bot/, /Email \(SMTP \/ Mail API\)/, /MEGA \(Cloud Backup\)/, /Google Maps API Key/]) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    // key ရှိပြီးသား ၄ ခု → သတ်မှတ်ပြီး (Gemini row က default ဖွင့်ထားသည်)
    expect(screen.getAllByText('✅ သတ်မှတ်ပြီး').length).toBe(4);
    expect(screen.getAllByText('⚠️ မသတ်မှတ်ရသေး').length).toBe(1); // Maps key ဗလာ
  });

  it('🔐 သိမ်းထားပြီးသား secret များသည် DOM ထဲ လုံးဝ မပေါ်ရ (•••••••• သာ) · input ဗလာ', async () => {
    renderHub();
    await waitFor(() => expect(screen.getByText(/AI — Gemini/)).toBeTruthy());

    // Gemini row (default ဖွင့်) — input ဗလာ + ဖုံးပြသည့် placeholder
    const geminiInput = document.querySelector('input[type=password]');
    expect(geminiInput.value).toBe('');
    expect(geminiInput.placeholder).toContain('••••••••');
    expect(document.body.textContent).not.toContain('STORED-GEMINI-KEY');

    // Telegram row ဖွင့်လျှင်လည်း အလားတူ
    await openRow(/Telegram Bot/);
    await waitFor(() => expect(document.querySelectorAll('input[type=password]').length).toBe(1));
    expect(document.querySelectorAll('input[type=password]')[0].value).toBe('');
    for (const secret of ['STORED-TG-TOKEN', 'STORED-SMTP-PASS', 'STORED-MAIL-KEY', 'STORED-MEGA-PASS']) {
      expect(document.body.textContent, `${secret} သည် DOM ထဲ မပေါ်ရ`).not.toContain(secret);
    }
    // non-secret အကွက်များတွင်တော့ သိမ်းထားသည့် တန်ဖိုး ပြသည် (chat id)
    expect(screen.getByDisplayValue('-100123')).toBeTruthy();
  });

  it('💾 ရိုက်ပြီးမှ သိမ်း — ရိုက်ထားသော secret + non-secret တန်ဖိုးများသာ ပို့သည် (မရိုက်သော key မပါ)', async () => {
    renderHub();
    await openRow(/Telegram Bot/);
    const input = document.querySelector('input[type=password]');
    fireEvent.change(input, { target: { value: '123456:NEW-TOKEN' } });
    fireEvent.click(screen.getByRole('button', { name: /သိမ်းမည်/ }));

    await waitFor(() => expect(put).toHaveBeenCalled());
    const [path, body] = put.mock.calls[0];
    expect(path).toBe('/api/settings');
    expect(body.tg_token).toBe('123456:NEW-TOKEN');
    expect(body.tg_chat_id).toBe('-100123');
    // မရိုက်ထားသော secret များ လုံးဝ မပါရ — သိမ်းထားပြီးသား တန်ဖိုး မထိစေရ
    expect(Object.keys(body)).not.toContain('smtp_pass');
    expect(Object.keys(body)).not.toContain('gemini_api_key');
  });

  it('မရိုက်ဘဲ 💾 နှိပ်လျှင် မပို့ရ (ခလုတ် disabled) — မတော်တဆ သိမ်းခြင်း ရှောင်', async () => {
    renderHub();
    await openRow(/MEGA \(Cloud Backup\)/);
    const saveBtn = screen.getByRole('button', { name: /သိမ်းမည်/ });
    expect(saveBtn.disabled).toBe(true);
    expect(put).not.toHaveBeenCalled();
  });

  it('🗑 ဖျက်မည် — __CLEAR__ sentinel ဖြင့်သာ ရှင်းသည် (ဗလာနှင့် မတူ)', async () => {
    renderHub();
    await openRow(/MEGA \(Cloud Backup\)/);
    const trash = screen.getByTitle(/တန်ဖိုးကို ရှင်းမည်/);
    fireEvent.click(trash);
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][1]).toEqual({ mega_password: '__CLEAR__' });
  });

  it('🔒 admin မဟုတ်သူ (manager) — server က secret မပြသဖြင့် badge ကို မှားမပြရ', async () => {
    // manager — settings.manage ရှိသော်လည်း server က secret များကို '' အဖြစ်သာ ပေးသည်
    get.mockImplementation(async (path) => {
      if (path === '/api/auth/me') {
        return { user: { id: 2, full_name: 'Manager', role: 'manager', permissions: ['settings.manage'] } };
      }
      if (path === '/api/settings') {
        const masked = { ...STORED };
        for (const k of ['gemini_api_key', 'tg_token', 'mail_api_key', 'smtp_pass', 'mega_password']) masked[k] = '';
        return { settings: masked };
      }
      return {};
    });
    renderHub();
    await waitFor(() => expect(screen.getByText(/AI — Gemini/)).toBeTruthy());
    // "မသတ်မှတ်ရသေး" ဟု လုံးဝ မပြရ — မဟုတ်လျှင် key ရှိပါလျက် ပြန်ရိုက်မိနိုင်
    expect(screen.queryByText('⚠️ မသတ်မှတ်ရသေး')).toBeNull();
    expect(screen.getAllByText('🔒 Admin သာ မြင်ရ').length).toBe(5);
  });

  it('🔌 စမ်းသပ်မည် — row တိုင်း သက်ဆိုင်ရာ endpoint ကို ခေါ်သည်', async () => {
    renderHub();
    // Telegram → /api/settings/test-telegram (chat id ပါ ပို့)
    await openRow(/Telegram Bot/);
    fireEvent.click(screen.getByRole('button', { name: /စမ်းသပ်မည်/ }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][0]).toBe('/api/settings/test-telegram');
    expect(post.mock.calls[0][1].tg_chat_id).toBe('-100123');
    expect(post.mock.calls[0][1].tg_token).toBeUndefined(); // မရိုက်လျှင် — server က သိမ်းထားပြီးသားကို သုံးမည်

    post.mockClear();
    await openRow(/MEGA \(Cloud Backup\)/);
    fireEvent.click(screen.getByRole('button', { name: /စမ်းသပ်မည်/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/settings/test-mega', expect.any(Object)));
    expect(post.mock.calls[0][1].mega_email).toBe('backup@example.com');

    post.mockClear();
    await openRow(/Email \(SMTP \/ Mail API\)/);
    fireEvent.click(screen.getByRole('button', { name: /စမ်းသပ်မည်/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/settings/test-email', expect.any(Object)));
  });
});
