// Integration test — Login page with MSW
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server.js';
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
