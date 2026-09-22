// 🔐 M-11 — TurnstileBox unit tests
// · config disabled → ဘာမှ မပြ (register form မတား)
// · config enabled → widget render (site key နှင့်) · hidden input ပါ
// · token callback → onToken + hidden input value
// · error callback → retry message + token reset
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, cleanup, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '../test/server.js';
import TurnstileBox from './TurnstileBox.jsx';
import { LangProvider } from '../context/LangContext.jsx';

// jsdom သည် ပြင်ပ script မload — window.turnstile ကို ကြိုတင် စိုက်ထားသည်
// (component က window.turnstile ရှိပြီးသားဆိုလျှင် script load ကို ကျော်သည်)
function mockTurnstile() {
  const captured = {};
  window.turnstile = {
    render: vi.fn((el, opts) => {
      captured.opts = opts;
      return 'widget-id-1';
    }),
    remove: vi.fn(),
  };
  return captured;
}

const renderBox = (onToken) => render(
  <LangProvider>
    <TurnstileBox onToken={onToken} />
  </LangProvider>,
);

describe('TurnstileBox (M-11)', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  afterEach(() => {
    cleanup();
    delete window.turnstile;
  });

  it('renders nothing when the CAPTCHA gate is disabled (backward compatible)', async () => {
    server.use(http.get('/api/auth/captcha-config', () => HttpResponse.json({ enabled: false, siteKey: '' })));
    const { container } = renderBox();
    await waitFor(() => expect(container.querySelector('.turnstile-box')).toBeNull());
    expect(container.innerHTML).toBe('');
  });

  it('falls back to disabled when the config endpoint fails', async () => {
    // api.get သည် GET fail ဖြစ်လျှင် 2s backoff ဖြင့် တစ်ကြိမ် retry လုပ်သည် —
    // နှစ်ကြိမ်လုံး fail မှ disabled ဖြစ်သည် (component က catch ဖြင့် gate-off ကျသည်)
    server.use(http.get('/api/auth/captcha-config', () => HttpResponse.error()));
    const { container } = renderBox();
    await waitFor(() => expect(container.innerHTML).toBe(''), { timeout: 8000 });
  });

  it('renders the widget with the server-provided site key when enabled', async () => {
    const captured = mockTurnstile();
    server.use(http.get('/api/auth/captcha-config', () => HttpResponse.json({
      enabled: true, siteKey: '1x00000000000000000000AA',
    })));
    const { container } = renderBox();
    const box = await waitFor(() => {
      const el = container.querySelector('.turnstile-box');
      expect(el).toBeTruthy();
      return el;
    });
    expect(box.querySelector('input[name="cf-turnstile-response"]')).toBeTruthy();
    await waitFor(() => expect(window.turnstile.render).toHaveBeenCalled());
    expect(captured.opts.sitekey).toBe('1x00000000000000000000AA');
    expect(captured.opts.appearance).toBe('interaction-only');
  });

  it('passes the token to onToken and the hidden input on success', async () => {
    const captured = mockTurnstile();
    server.use(http.get('/api/auth/captcha-config', () => HttpResponse.json({
      enabled: true, siteKey: '1x00000000000000000000AA',
    })));
    const onToken = vi.fn();
    const { container } = renderBox(onToken);
    await waitFor(() => expect(window.turnstile.render).toHaveBeenCalled());

    // Cloudflare callback သည် component ထဲ setState('ready') ကို တိုက်ရိုက် ခေါ်သည် —
    // act() အတွင်း ခေါ်မှသာ React state update ကို test က မြင်သည် (act warning မပေါ်)
    await act(async () => { captured.opts.callback('tok-abc123'); });
    await waitFor(() => expect(onToken).toHaveBeenCalledWith('tok-abc123'));
    expect(container.querySelector('input[name="cf-turnstile-response"]').value).toBe('tok-abc123');
  });

  it('clears the token and shows a retry message on error callback', async () => {
    const captured = mockTurnstile();
    server.use(http.get('/api/auth/captcha-config', () => HttpResponse.json({
      enabled: true, siteKey: '1x00000000000000000000AA',
    })));
    const onToken = vi.fn();
    const { container } = renderBox(onToken);
    await waitFor(() => expect(window.turnstile.render).toHaveBeenCalled());

    // callback နှစ်ခုလုံး setState ခေါ်သည် — act() အတွင်း ခေါ်ရမည် (အပေါ်က test နှင့် တူညီ)
    await act(async () => {
      captured.opts.callback('tok-abc123');
      captured.opts['error-callback']();
    });
    await waitFor(() => expect(onToken).toHaveBeenLastCalledWith(''));
    expect(container.querySelector('input[name="cf-turnstile-response"]').value).toBe('');
    // test UI သည် မြန်မာ default (LangContext) — မြန်မာ message ပေါ်ရမည်
    expect(await screen.findByText(/လူဖြစ်ကြောင်း အတည်ပြုမှု ချိတ်ဆက်မှု/)).toBeTruthy();
  });

  it('removes the widget on unmount', async () => {
    mockTurnstile();
    server.use(http.get('/api/auth/captcha-config', () => HttpResponse.json({
      enabled: true, siteKey: '1x00000000000000000000AA',
    })));
    const { unmount } = renderBox();
    await waitFor(() => expect(window.turnstile.render).toHaveBeenCalled());
    unmount();
    expect(window.turnstile.remove).toHaveBeenCalledWith('widget-id-1');
  });
});
