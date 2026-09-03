// Integration test — Properties page with MSW
import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Properties from '../Properties.jsx';
import { AuthProvider } from '../../../context/AuthContext.jsx';
import { SettingsProvider } from '../../../context/SettingsContext.jsx';
import { LangProvider } from '../../../context/LangContext.jsx';
import { ToastProvider } from '../../../components/Toast.jsx';
import { ConfirmProvider } from '../../../components/ConfirmDialog.jsx';

function renderProperties() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <AuthProvider>
          <SettingsProvider>
            <ToastProvider>
              <ConfirmProvider>
                <Properties />
              </ConfirmProvider>
            </ToastProvider>
          </SettingsProvider>
        </AuthProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

describe('Properties page — integration', () => {
  it('loads and displays property list', async () => {
    renderProperties();
    await waitFor(() => {
      expect(screen.getAllByText(/လှိုင် အိမ်ကြီး/).length).toBeGreaterThan(0);
    }, { timeout: 5000 });
  });

  it('displays property codes', async () => {
    renderProperties();
    await waitFor(() => {
      expect(screen.getAllByText('UMTK-001').length).toBeGreaterThan(0);
    }, { timeout: 5000 });
  });

  it('displays multiple properties', async () => {
    renderProperties();
    await waitFor(() => {
      expect(screen.getAllByText('UMTK-001').length).toBeGreaterThan(0);
      expect(screen.getAllByText('UMTK-002').length).toBeGreaterThan(0);
      expect(screen.getAllByText('UMTK-003').length).toBeGreaterThan(0);
    }, { timeout: 5000 });
  });
});
