// Integration test — Login page with MSW
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server.js';
// resend countdown ကို 1s လျှော့ — real-time 30s စောင့်စရာ မလို (fake timers သည် MSW fetch နှင့် မကိုက်)
vi.mock('../../lib/otpResend.js', () => ({ OTP_RESEND_SECONDS: 1 }));
import Login from '../Login.jsx';
import { AuthProvider } from '../../context/AuthContext.jsx';
import { SettingsProvider } from '../../context/SettingsContext.jsx';
import { LangProvider } from '../../context/LangContext.jsx';

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <SettingsProvider>
            <Login />
          </SettingsProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

describe('Login page — integration', () => {
  it('renders login form when not authenticated', async () => {
    // Override to return unauthenticated
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ user: null })),
    );
    renderLogin();
    await waitFor(() => {
      expect(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i)).toBeTruthy();
    });
  });

  it('successful login with correct credentials', async () => {
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ user: null })),
    );
    const user = userEvent.setup();
    renderLogin();

    await waitFor(() => {
      expect(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i)).toBeTruthy();
    });

    await user.type(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i), 'admin');
    await user.type(screen.getByLabelText('စကားဝှက်'), 'admin123');
    await user.click(screen.getByRole('button', { name: /ဝင်မည်/i }));

    // After successful login, form should disappear (Navigate to /app)
    await waitFor(() => {
      expect(screen.queryByLabelText(/အသုံးပြုသူအမည်/i)).toBeNull();
    });
  });

  it('shows error message on failed login', async () => {
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ user: null })),
    );
    const user = userEvent.setup();
    renderLogin();

    await waitFor(() => {
      expect(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i)).toBeTruthy();
    });

    await user.type(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i), 'admin');
    await user.type(screen.getByLabelText('စကားဝှက်'), 'wrongpassword');
    await user.click(screen.getByRole('button', { name: /ဝင်မည်/i }));

    await waitFor(() => {
      expect(screen.getByText(/စကားဝှက် မမှန်ပါ/i)).toBeTruthy();
    });
  });

  it('resend button appears with countdown and resends a new code', async () => {
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ user: null })),
      http.post('/api/auth/login', () => HttpResponse.json({ otp_required: true, method: 'sms', username: 'sms.user@example.com' })),
      http.post('/api/auth/resend-otp', () => HttpResponse.json({ ok: true, method: 'sms' })),
    );
    const user = userEvent.setup();
    renderLogin();

    await waitFor(() => {
      expect(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i)).toBeTruthy();
    });
    await user.type(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i), 'sms.user@example.com');
    await user.type(screen.getByLabelText('စကားဝှက်'), 'smspass123');
    await user.click(screen.getByRole('button', { name: /ဝင်မည်/i }));

    // OTP screen — resend countdown ပြသည် (30s) — ခလုတ် မရှိသေး
    expect(screen.getByText(/Code ပြန်ပို့ရန်/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /ပြန်ပို့မည်/i })).toBeNull();

    // countdown (1s mock) ကုန် — resend ခလုတ် ဖွင့် + နှိပ်
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /ပြန်ပို့မည်/i })).toBeTruthy();
    });
    await user.click(screen.getByRole('button', { name: /ပြန်ပို့မည်/i }));

    // success msg — SMS ပြန်ပို့ပြီး + countdown ပြန်စ
    expect(await screen.findByText(/Code ပြန်ပို့ပြီးပါပြီ — SMS ကို စစ်ပါ/i)).toBeTruthy();
    expect(screen.getByText(/Code ပြန်ပို့ရန်/i)).toBeTruthy();
  });

  it('shows SMS⇄Email switch buttons from alt_methods and switching updates labels', async () => {
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ user: null })),
      http.post('/api/auth/login', () => HttpResponse.json({ otp_required: true, method: 'sms', username: 'sw.user@example.com', alt_methods: ['sms', 'email'] })),
      http.post('/api/auth/resend-otp', () => HttpResponse.json({ ok: true, method: 'email' })),
    );
    const user = userEvent.setup();
    renderLogin();

    await waitFor(() => {
      expect(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i)).toBeTruthy();
    });
    await user.type(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i), 'sw.user@example.com');
    await user.type(screen.getByLabelText('စကားဝှက်'), 'swpass1234');
    await user.click(screen.getByRole('button', { name: /ဝင်မည်/i }));

    // OTP screen (sms) — "Email ဖြင့် ပြန်ပို့မည်" switch ခလုတ် ပြသည် (SMS ကိုယ့်ဘက် ခလုတ် မပြ)
    expect(await screen.findByLabelText('📱 ဖုန်းနံပါတ်သို့ SMS ပို့ထားသော Code (6 လုံး)')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Email ဖြင့် ပြန်ပို့မည်/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /SMS ဖြင့် ပြန်ပို့မည်/i })).toBeNull();

    // switch → email — label ပြောင်း + success msg + အခြားဘက် ခလုတ် ပေါ်လာ
    // (login ပြီး 1s countdown ကုန်မှ enabled ဖြစ်သည်)
    const switchBtn = screen.getByRole('button', { name: /Email ဖြင့် ပြန်ပို့မည်/i });
    await waitFor(() => expect(switchBtn.disabled).toBe(false));
    await user.click(switchBtn);
    expect(await screen.findByText(/Code ပြန်ပို့ပြီးပါပြီ — inbox ကို စစ်ပါ/i)).toBeTruthy();
    expect(screen.getByText(/Email သို့ ပို့ထားသော Code/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /SMS ဖြင့် ပြန်ပို့မည်/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Email ဖြင့် ပြန်ပို့မည်/i })).toBeNull();
  });

  it('register flow submits agent register without a captcha token when gate is off (M-11)', async () => {
    let capturedBody = null;
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ user: null })),
      // 🔐 M-11 — gate ပိတ် (keys မချိတ်ရသေး) — register က CAPTCHA token မပါ အောင်ရမည်
      http.post('/api/auth/register', async ({ request: req }) => {
        capturedBody = await req.json();
        return HttpResponse.json({ user: { id: 9, username: 'gateoff@example.com', role: 'agent', full_name: 'Gate Off' } });
      }),
      http.get('/api/auth/captcha-config', () => HttpResponse.json({ enabled: false, siteKey: '' })),
    );
    const user = userEvent.setup();
    renderLogin();

    // register mode — ပင်မ form အောက်မှ link
    await waitFor(() => expect(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i)).toBeTruthy());
    await user.click(screen.getByRole('button', { name: /အကောင့်အသစ် ဖွင့်မည်/i }));

    // 🎭 unified register — Agent type (default = agent · ဦးစားပေး) — customer သို့ မပြောင်းဘဲ ဆက်

    // Step 1 — name + Email + phone (+password) · 🏪 agent အကောင့်တွင် email + ဖုန်း နှစ်ခုလုံး လို
    await user.type(screen.getByLabelText(/အမည် \(အပြည့်အစုံ\)/i), 'မောင်မောင်');
    await user.type(screen.getByLabelText(/^Email/), 'gateoff.agent@example.com');
    await user.type(screen.getByLabelText(/^ဖုန်းနံပါတ်/), '09775541222'); // login identifier label ('Email · ဖုန်းနံပါတ် · Username') နှင့် မရှောင်ကွဲစေရ
    await user.type(screen.getByLabelText(/စကားဝှက် \(အနည်းဆုံး 8 လုံး\)/i), 'regpass123');
    await user.click(screen.getByRole('button', { name: /ဆက်မည်/i }));

    // Step 2 — submit (agency optional)
    await user.click(screen.getByRole('button', { name: /အကောင့်ဖွင့်ပြီး ဝင်မည်/i }));

    await waitFor(() => expect(capturedBody).toBeTruthy());
    expect(capturedBody.full_name).toBe('မောင်မောင်');
    expect(capturedBody.email).toBe('gateoff.agent@example.com');
    expect(capturedBody.phone).toBe('09775541222');
    // gate off — widget မရှိ၊ token field မပါ (undefined — server က မစစ်တော့)
    expect(capturedBody['cf-turnstile-response']).toBeUndefined();
  });

  it('handles network error gracefully', async () => {
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ user: null })),
      http.post('/api/auth/login', () => HttpResponse.error()),
    );
    const user = userEvent.setup();
    renderLogin();

    await waitFor(() => {
      expect(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i)).toBeTruthy();
    });

    await user.type(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i), 'admin');
    await user.type(screen.getByLabelText('စကားဝှက်'), 'admin123');
    await user.click(screen.getByRole('button', { name: /ဝင်မည်/i }));

    await waitFor(() => {
      expect(screen.getByText(/error|အမှား|ချိတ်ဆက်မှု/i)).toBeTruthy();
    });
  });

  it('🔑 OTP — ကျန် ကြိုးစားခွင့် ၃/၃ ကို ကြိုတင် ပြ · မှားတိုင်း လျော့ · ၃ ကြိမ်ပြည့်လျှင် ကုဒ် ပျက်စာ ပြ + ခလုတ် ပိတ်', async () => {
    let tries = 0;
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ user: null })),
      http.post('/api/auth/login', () => HttpResponse.json({
        otp_required: true, method: 'email', username: 'otp.left@example.com',
        otp_attempts_left: 3, otp_max_attempts: 3,
      })),
      http.post('/api/auth/verify-otp', () => {
        tries += 1;
        // ၃ ကြိမ်မြောက် — server က ကုဒ် ဖျက် (code_reset) + ကျန် 0
        if (tries >= 3) {
          return HttpResponse.json({ error: 'Code မမှန်ပါ — ပြန်စမ်းပါ', code_reset: true, otp_attempts_left: 0 }, { status: 401 });
        }
        return HttpResponse.json({ error: 'Code မမှန်ပါ — ပြန်စမ်းပါ', otp_attempts_left: 3 - tries }, { status: 401 });
      }),
    );
    const user = userEvent.setup();
    renderLogin();

    await waitFor(() => expect(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i)).toBeTruthy());
    await user.type(screen.getByLabelText(/Email · ဖုန်းနံပါတ် · Username/i), 'otp.left@example.com');
    await user.type(screen.getByLabelText('စကားဝှက်'), 'otpleft123');
    await user.click(screen.getByRole('button', { name: /ဝင်မည်/i }));

    // OTP screen — ကြိုတင် ၃/၃ ပြ (မှားမှီကတည်းက သိစေ)
    expect(await screen.findByText(/3\/3/)).toBeTruthy();

    const otpInput = () => screen.getByLabelText(/Email သို့ ပို့ထားသော Code/i);
    const typeCode = async () => { await user.type(otpInput(), '123456'); await user.click(screen.getByRole('button', { name: /အတည်ပြုမည်/i })); };

    await typeCode();
    expect(await screen.findByText(/2\/3/)).toBeTruthy(); // မှား ၁ → ကျန် ၂

    await typeCode();
    expect(await screen.findByText(/1\/3/)).toBeTruthy(); // မှား ၂ → ကျန် ၁

    await typeCode();
    // မှား ၃ → ကုဒ် ပျက် · “ကုဒ် အသစ် တောင်းပါ” ပြ · အတည်ပြု ခလုတ် ပိတ်
    expect(await screen.findByText(/ကုဒ် ပျက်သွားပြီ/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /အတည်ပြုမည်/i }).disabled).toBe(true);
    expect(screen.queryByText(/0\/3/)).toBeNull();
  });
});
