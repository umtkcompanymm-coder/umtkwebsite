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
});
