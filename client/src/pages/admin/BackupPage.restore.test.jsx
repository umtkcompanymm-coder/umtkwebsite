import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const get = vi.fn();
const post = vi.fn();
const upload = vi.fn();
const del = vi.fn();
const put = vi.fn(async () => ({}));

vi.mock('../../api.js', () => ({
  api: {
    get: (...a) => get(...a),
    post: (...a) => post(...a),
    upload: (...a) => upload(...a),
    del: (...a) => del(...a),
    put: (...a) => put(...a),
  },
  downloadWithAuth: vi.fn(async () => {}),
  fmtDateTime: (v) => String(v ?? ''),
  fmtDate: (v) => String(v ?? ''),
  setMoneyUnit: () => {},
  toYmd: (v) => String(v ?? ''),
}));

import BackupPage from './BackupPage.jsx';
import { AuthProvider } from '../../context/AuthContext.jsx';
import { ConfirmProvider } from '../../components/ConfirmDialog.jsx';
import { LangProvider } from '../../context/LangContext.jsx';
import { SettingsProvider } from '../../context/SettingsContext.jsx';
import { ToastProvider } from '../../components/Toast.jsx';

function renderPage() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LangProvider>
        <ToastProvider>
          <AuthProvider>
            <SettingsProvider>
              <ConfirmProvider>
                <BackupPage />
              </ConfirmProvider>
            </SettingsProvider>
          </AuthProvider>
        </ToastProvider>
      </LangProvider>
    </MemoryRouter>
  );
}

function makeFile() {
  return new File(['{"app":"re-app","data":{}}'], 'backup.json', { type: 'application/json' });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  get.mockReset();
  post.mockReset();
  upload.mockReset();
  del.mockReset();
  put.mockClear();
  get.mockImplementation(async (path) => {
    if (path === '/api/auth/me') {
      return { user: { id: 1, full_name: 'Admin', role: 'admin', permissions: ['backup.manage'] } };
    }
    if (path === '/api/backup') {
      return { items: [{ id: 7, filename: 'server-backup.json', created_at: '2026-01-01T00:00:00Z', size: 1024, note: '', creator_name: 'Admin' }] };
    }
    if (path === '/api/backup/reset-preview') return { scopes: {} };
    if (path === '/api/settings') return { settings: {} };
    if (path === '/api/backup/zip-password-status') return { set: true };
    return {};
  });
});

describe('BackupPage restore confirmation compatibility', () => {
  it('uploaded restore receives 409 and shows confirmation UI', async () => {
    const err = new Error('Restore confirmation required');
    err.status = 409;
    err.data = { confirmationToken: 'token-upload', requiredConfirmation: 'RESTORE' };
    upload.mockRejectedValueOnce(err);

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /📥 Restore/ }));
    const input = await waitFor(() => document.querySelector('input[type="file"]'));
    fireEvent.change(input, { target: { files: [makeFile()] } });
    fireEvent.click(screen.getByRole('button', { name: /Restore လုပ်ရန်/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Restore စတင်မည်/ }));
    await waitFor(() => expect(upload).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByPlaceholderText('RESTORE')).toBeTruthy());
    expect(screen.getByRole('button', { name: /ဟုတ်ကဲ့၊ Restore လုပ်မည်/ }).disabled).toBe(true);
  });

  it('uploaded confirmation is disabled until exact RESTORE is typed', async () => {
    const err = new Error('Restore confirmation required');
    err.status = 409;
    err.data = { confirmationToken: 'token-upload-2', requiredConfirmation: 'RESTORE' };
    upload.mockRejectedValueOnce(err);

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /📥 Restore/ }));
    const input = await waitFor(() => document.querySelector('input[type="file"]'));
    fireEvent.change(input, { target: { files: [makeFile()] } });
    fireEvent.click(screen.getByRole('button', { name: /Restore လုပ်ရန်/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Restore စတင်မည်/ }));
    const typed = await screen.findByPlaceholderText('RESTORE');
    fireEvent.change(typed, { target: { value: 'restore' } });
    expect(screen.getByRole('button', { name: /ဟုတ်ကဲ့၊ Restore လုပ်မည်/ }).disabled).toBe(true);
    fireEvent.change(typed, { target: { value: 'RESTORE' } });
    expect(screen.getByRole('button', { name: /ဟုတ်ကဲ့၊ Restore လုပ်မည်/ }).disabled).toBe(false);
  });

  it('sends the correct confirmation request for uploaded backup', async () => {
    const err = new Error('Restore confirmation required');
    err.status = 409;
    err.data = { confirmationToken: 'token-upload-3', requiredConfirmation: 'RESTORE' };
    upload.mockRejectedValueOnce(err);
    post.mockResolvedValueOnce({ ok: true, message: 'restored' });

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /📥 Restore/ }));
    const input = await waitFor(() => document.querySelector('input[type="file"]'));
    fireEvent.change(input, { target: { files: [makeFile()] } });
    fireEvent.click(screen.getByRole('button', { name: /Restore လုပ်ရန်/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Restore စတင်မည်/ }));
    const typed = await screen.findByPlaceholderText('RESTORE');
    fireEvent.change(typed, { target: { value: 'RESTORE' } });
    fireEvent.click(screen.getByRole('button', { name: /ဟုတ်ကဲ့၊ Restore လုပ်မည်/ }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    const call = post.mock.calls.find((c) => String(c[0]).includes('/restore/confirm'));
    expect(call[0]).toBe('/api/backup/restore/confirm');
    expect(call[1]).toMatchObject({ confirmationToken: 'token-upload-3', confirmationText: 'RESTORE' });
  });

  it('wrong typed text does not send a confirmation request', async () => {
    const err = new Error('Restore confirmation required');
    err.status = 409;
    err.data = { confirmationToken: 'token-upload-4', requiredConfirmation: 'RESTORE' };
    upload.mockRejectedValueOnce(err);

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /📥 Restore/ }));
    const input = await waitFor(() => document.querySelector('input[type="file"]'));
    fireEvent.change(input, { target: { files: [makeFile()] } });
    fireEvent.click(screen.getByRole('button', { name: /Restore လုပ်ရန်/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Restore စတင်မည်/ }));
    const typed = await screen.findByPlaceholderText('RESTORE');
    fireEvent.change(typed, { target: { value: 'WRONG' } });
    const btn = screen.getByRole('button', { name: /ဟုတ်ကဲ့၊ Restore လုပ်မည်/ });
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(post).not.toHaveBeenCalled();
  });

  it('cancellation does not send a confirmation request', async () => {
    const err = new Error('Restore confirmation required');
    err.status = 409;
    err.data = { confirmationToken: 'token-upload-5', requiredConfirmation: 'RESTORE' };
    upload.mockRejectedValueOnce(err);

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /📥 Restore/ }));
    const input = await waitFor(() => document.querySelector('input[type="file"]'));
    fireEvent.change(input, { target: { files: [makeFile()] } });
    fireEvent.click(screen.getByRole('button', { name: /Restore လုပ်ရန်/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Restore စတင်မည်/ }));
    await screen.findByPlaceholderText('RESTORE');
    fireEvent.click(screen.getByRole('button', { name: /မလုပ်တော့ပါ/ }));
    expect(post).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByPlaceholderText('RESTORE')).toBeNull());
  });

  it('expired or invalid token is handled safely', async () => {
    const err = new Error('Restore confirmation required');
    err.status = 409;
    err.data = { confirmationToken: 'token-expired', requiredConfirmation: 'RESTORE' };
    upload.mockRejectedValueOnce(err);
    const confirmErr = new Error('Invalid or expired restore confirmation token');
    confirmErr.status = 400;
    confirmErr.data = { error: 'Invalid or expired restore confirmation token' };
    post.mockRejectedValueOnce(confirmErr);

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /📥 Restore/ }));
    const input = await waitFor(() => document.querySelector('input[type="file"]'));
    fireEvent.change(input, { target: { files: [makeFile()] } });
    fireEvent.click(screen.getByRole('button', { name: /Restore လုပ်ရန်/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Restore စတင်မည်/ }));
    const typed = await screen.findByPlaceholderText('RESTORE');
    fireEvent.change(typed, { target: { value: 'RESTORE' } });
    fireEvent.click(screen.getByRole('button', { name: /ဟုတ်ကဲ့၊ Restore လုပ်မည်/ }));
    await waitFor(() => expect(screen.queryByPlaceholderText('RESTORE')).toBeNull());
  });

  it('network failure does not show success', async () => {
    const err = new Error('Restore confirmation required');
    err.status = 409;
    err.data = { confirmationToken: 'token-network', requiredConfirmation: 'RESTORE' };
    upload.mockRejectedValueOnce(err);
    const networkErr = new Error('အင်တာနက် ချိတ်ဆက်မှု ပြဿနာရှိသည်');
    networkErr.status = undefined;
    post.mockRejectedValueOnce(networkErr);

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /📥 Restore/ }));
    const input = await waitFor(() => document.querySelector('input[type="file"]'));
    fireEvent.change(input, { target: { files: [makeFile()] } });
    fireEvent.click(screen.getByRole('button', { name: /Restore လုပ်ရန်/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Restore စတင်မည်/ }));
    const typed = await screen.findByPlaceholderText('RESTORE');
    fireEvent.change(typed, { target: { value: 'RESTORE' } });
    fireEvent.click(screen.getByRole('button', { name: /ဟုတ်ကဲ့၊ Restore လုပ်မည်/ }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    // Token remains available after a network failure.
    expect(screen.getByPlaceholderText('RESTORE')).toBeTruthy();
  });

  it('existing server backup restore receives 409 and shows confirmation UI', async () => {
    const err = new Error('Restore confirmation required');
    err.status = 409;
    err.data = { confirmationToken: 'token-row', requiredConfirmation: 'RESTORE' };
    post.mockRejectedValueOnce(err);

    renderPage();
    const restoreBtn = await screen.findByRole('button', { name: 'Restore' });
    fireEvent.click(restoreBtn);
    const ack = await screen.findByRole('checkbox');
    fireEvent.click(ack);
    fireEvent.click(screen.getByRole('button', { name: /ဟုတ်ကဲ့၊ Restore လုပ်မည်/ }));
    await waitFor(() => expect(screen.getByPlaceholderText('RESTORE')).toBeTruthy());
  });

  it('sends the correct confirmation request for existing backup', async () => {
    const err = new Error('Restore confirmation required');
    err.status = 409;
    err.data = { confirmationToken: 'token-row-2', requiredConfirmation: 'RESTORE' };
    post
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce({ ok: true, message: 'restored' });

    renderPage();
    const restoreBtn = await screen.findByRole('button', { name: 'Restore' });
    fireEvent.click(restoreBtn);
    const ack = await screen.findByRole('checkbox');
    fireEvent.click(ack);
    fireEvent.click(screen.getByRole('button', { name: /ဟုတ်ကဲ့၊ Restore လုပ်မည်/ }));
    const typed = await screen.findByPlaceholderText('RESTORE');
    fireEvent.change(typed, { target: { value: 'RESTORE' } });
    fireEvent.click(screen.getByRole('button', { name: /ဟုတ်ကဲ့၊ Restore လုပ်မည်/ }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    const confirmCall = post.mock.calls.find((c) => String(c[0]).includes('/restore/confirm'));
    expect(confirmCall[0]).toBe('/api/backup/7/restore/confirm');
    expect(confirmCall[1]).toMatchObject({ confirmationToken: 'token-row-2', confirmationText: 'RESTORE' });
  });

  it('success is displayed only after confirmed backend success', async () => {
    const err = new Error('Restore confirmation required');
    err.status = 409;
    err.data = { confirmationToken: 'token-success', requiredConfirmation: 'RESTORE' };
    upload.mockRejectedValueOnce(err);
    post.mockResolvedValueOnce({ ok: true, message: 'done' });

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /📥 Restore/ }));
    const input = await waitFor(() => document.querySelector('input[type="file"]'));
    fireEvent.change(input, { target: { files: [makeFile()] } });
    fireEvent.click(screen.getByRole('button', { name: /Restore လုပ်ရန်/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Restore စတင်မည်/ }));
    const typed = await screen.findByPlaceholderText('RESTORE');
    fireEvent.change(typed, { target: { value: 'RESTORE' } });
    fireEvent.click(screen.getByRole('button', { name: /ဟုတ်ကဲ့၊ Restore လုပ်မည်/ }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByPlaceholderText('RESTORE')).toBeNull());
  });
});