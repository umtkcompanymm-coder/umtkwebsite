// Integration test — AdminPanel page with MSW
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../../test/server.js';
import AdminPanel from '../AdminPanel.jsx';
import { AuthProvider } from '../../../context/AuthContext.jsx';
import { SettingsProvider } from '../../../context/SettingsContext.jsx';
import { LangProvider } from '../../../context/LangContext.jsx';
import { ToastProvider } from '../../../components/Toast.jsx';
import { ConfirmProvider } from '../../../components/ConfirmDialog.jsx';

function renderAdminPanel() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <SettingsProvider>
            <ToastProvider>
              <ConfirmProvider>
                <AdminPanel />
              </ConfirmProvider>
            </ToastProvider>
          </SettingsProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

describe('AdminPanel — integration', () => {
  it('renders the Administration heading (မြန်မာ — 2026-09-23 တွင် ဘာသာပြန်)', async () => {
    renderAdminPanel();
    await waitFor(() => {
      expect(screen.getByText('စနစ် စီမံခန့်ခွဲမှု')).toBeTruthy();
    }, { timeout: 5000 });
  });

  it('shows tab buttons for admin user', async () => {
    renderAdminPanel();
    await waitFor(() => {
      expect(screen.getByText(/User များ/)).toBeTruthy();
      expect(screen.getByText(/User အဖွဲ့များ/)).toBeTruthy();
    }, { timeout: 5000 });
  });

  it('shows all admin tabs for admin role', async () => {
    renderAdminPanel();
    await waitFor(() => {
      expect(screen.getByText(/User များ/)).toBeTruthy();
      expect(screen.getByText(/User အဖွဲ့များ/)).toBeTruthy();
      expect(screen.getByText(/အီးမေးလ်/)).toBeTruthy();
      expect(screen.getByText(/Unit စာရင်း/)).toBeTruthy();
      expect(screen.getByText(/နေရာစာရင်း/)).toBeTruthy();
    }, { timeout: 5000 });
  });

  it('shows limited tabs for staff user', async () => {
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({
        user: {
          id: 2, username: 'staff', full_name: 'Staff User', role: 'staff',
          permissions: ['dashboard', 'properties.view', 'clients.view'],
        },
      })),
    );

    renderAdminPanel();

    await waitFor(() => {
      expect(screen.getByText('စနစ် စီမံခန့်ခွဲမှု')).toBeTruthy();
    }, { timeout: 5000 });

    // Staff should NOT see admin-only tab buttons
    // (description text also contains these words, so match only .tab elements)
    const tabButtons = document.querySelectorAll('.tab');
    const tabTexts = Array.from(tabButtons).map(t => t.textContent);
    // Tab buttons should only have 'User များ' (basic), not 'User အဖွဲ့များ' or 'အီးမေးလ်'
    expect(tabTexts.filter(t => /User အဖွဲ့များ/.test(t)).length).toBe(0);
    expect(tabTexts.filter(t => /အီးမေးလ်/.test(t)).length).toBe(0);
    expect(tabTexts.filter(t => /Unit စာရင်း/.test(t)).length).toBe(0);
  });
});
