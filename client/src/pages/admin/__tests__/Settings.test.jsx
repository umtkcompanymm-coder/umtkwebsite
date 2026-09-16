// Integration test — Settings page with MSW
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SettingsPage from '../SettingsPage.jsx';
import { AuthProvider } from '../../../context/AuthContext.jsx';
import { SettingsProvider } from '../../../context/SettingsContext.jsx';
import { LangProvider } from '../../../context/LangContext.jsx';
import { ToastProvider } from '../../../components/Toast.jsx';
import { ConfirmProvider } from '../../../components/ConfirmDialog.jsx';

function renderSettings() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <SettingsProvider>
            <ToastProvider>
              <ConfirmProvider>
                <SettingsPage />
              </ConfirmProvider>
            </ToastProvider>
          </SettingsProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

describe('Settings page — integration', () => {
  it('renders settings page title', async () => {
    renderSettings();
    await waitFor(() => {
      expect(screen.getByText(/စနစ် ဆက်တင်များ/i)).toBeTruthy();
    }, { timeout: 5000 });
  });

  it('renders settings description', async () => {
    renderSettings();
    await waitFor(() => {
      expect(screen.getByText(/အမှတ်တံဆိပ်/i)).toBeTruthy();
    }, { timeout: 5000 });
  });

  it('renders brand/logo section', async () => {
    renderSettings();
    await waitFor(() => {
      expect(screen.getByText(/ကုမ္ပဏီ/i)).toBeTruthy();
    }, { timeout: 5000 });
  });

  it('renders within admin layout structure', async () => {
    const { container } = renderSettings();
    await waitFor(() => {
      expect(screen.getByText(/စနစ် ဆက်တင်များ/i)).toBeTruthy();
    }, { timeout: 5000 });
    // Should have the standard page structure
    expect(container.querySelector('.row-between')).not.toBeNull();
  });
});
