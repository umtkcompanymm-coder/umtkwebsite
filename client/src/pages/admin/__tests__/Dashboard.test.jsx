// Integration test — Dashboard page with MSW
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from '../Dashboard.jsx';
import { AuthProvider } from '../../../context/AuthContext.jsx';
import { SettingsProvider } from '../../../context/SettingsContext.jsx';
import { LangProvider } from '../../../context/LangContext.jsx';
import { ToastProvider } from '../../../components/Toast.jsx';

function renderDashboard() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <SettingsProvider>
            <ToastProvider>
              <Dashboard />
            </ToastProvider>
          </SettingsProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

describe('Dashboard — integration', () => {
  it('renders Dashboard heading after auth + data load', async () => {
    renderDashboard();
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    }, { timeout: 5000 });
  });

  it('has accessible heading for screen readers', async () => {
    renderDashboard();
    await waitFor(() => {
      const heading = screen.getByRole('heading', { name: 'Dashboard' });
      expect(heading.tagName).toBe('H1');
    }, { timeout: 5000 });
  });
});
