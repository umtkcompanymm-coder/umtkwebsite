// Regression tests — ErrorBoundary auto-reload:
// deploy အသစ်ပြီးနောက် chunk နာမည်များ ပြောင်းသွား၍ tab အဟောင်းက နာမည်ဟောင်း chunk ဆွဲရင်
// စာမျက်နှာ error screen မပြဘဲ တစ်ကြိမ် auto-reload လုပ်ပြီး ပြန်ကောင်းရမည်။
// Loop မဖြစ်ရန် sessionStorage guard (eb-auto-reloaded) ဖြင့် တစ်ကြိမ်သာ လုပ်ရမည် —
// ပြန်ဖြစ်လျှင် "အသစ်ပြန်ဖွင့်ရန်" ခလုတ်ပါသော screen ပြရမည်။
// ဤစာမေးပွဲများက အဲ့ဒီ အပြုအမူတွေ ပြန်မပျက်အောင် ကာကွယ်ပေးသည်။
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ErrorBoundary, { isChunkLoadError } from './ErrorBoundary.jsx';

// Error ပစ်တတ်သော child — error boundary ကို စမ်းရန်
function Boom({ message }) {
  throw new Error(message);
}

const CHUNK_MSG = 'Failed to fetch dynamically imported module: http://localhost/assets/Listing-abc123.js';
const CHUNK_MSG_2 = 'Loading chunk 12 failed. (error: http://localhost/assets/foo.js)';
const CHUNK_MSG_3 = 'ChunkLoadError: Loading chunk 34 failed.';
// 🧱 SPA fallback က /assets/*.js အစား index.html (text/html) ပြန်လျှင် browser က ဤစာသားကို ပေးသည်
// (ယခင် regex က မ မှတ်မိသဖြင့် “ဆာဗာ ပျက်/ပြန်စရန်” screen ကို ခဏ ပေါ်စေခဲ့သည်)
const CHUNK_MSG_MIME = 'Failed to load module script: Expected a JavaScript module script but the server '
  + 'responded with a MIME type of "text/html". Strict MIME type checking is enforced for module scripts.';

function mockLocationReload() {
  const reload = vi.fn();
  Object.defineProperty(window, 'location', {
    value: { ...window.location, reload },
    writable: true,
    configurable: true,
  });
  return reload;
}

function mockCaches() {
  const caches = { keys: vi.fn(async () => ['re-app-v4', 'other']), delete: vi.fn(async () => true) };
  Object.defineProperty(window, 'caches', { value: caches, configurable: true });
  return caches;
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => { /* React boundary errors — silent */ });
  sessionStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  delete window.location; // mockLocationReload က defineProperty လုပ်ထားသောကြောင့် ပြန်ဖျက်
  delete window.caches;
  sessionStorage.clear();
});

describe('isChunkLoadError — chunk vs အခြား errors', () => {
  it('recognizes the real chunk-load error messages', () => {
    expect(isChunkLoadError(new Error(CHUNK_MSG))).toBe(true);
    expect(isChunkLoadError(new Error(CHUNK_MSG_2))).toBe(true);
    expect(isChunkLoadError(new Error(CHUNK_MSG_3))).toBe(true);
    expect(isChunkLoadError(new Error(CHUNK_MSG_MIME))).toBe(true);
  });

  it('does NOT treat ordinary runtime / network errors as chunk errors', () => {
    expect(isChunkLoadError(new Error('Network request failed'))).toBe(false);
    expect(isChunkLoadError(new Error('Something went wrong'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});

describe('ErrorBoundary — auto-reload behavior', () => {
  it('renders children normally when there is no error', () => {
    render(<ErrorBoundary><div>ပုံမှန် content</div></ErrorBoundary>);
    expect(screen.getByText('ပုံမှန် content')).toBeTruthy();
  });

  it('chunk error ဖြစ်စဉ် (auto-reload မလုပ်မီ) “ဆာဗာ ပျက်” screen ကို မ ပြရ — skeleton သာ', () => {
    const reload = mockLocationReload();
    render(<ErrorBoundary><Boom message={CHUNK_MSG_MIME} /></ErrorBoundary>);
    expect(reload).toHaveBeenCalledTimes(1);
    // ထိတ်လန့်စေသည့် heading/ခလုတ် မ ပေါ်ရ
    expect(screen.queryByRole('heading', { name: 'စာမျက်နှာ ဖွင့်၍မရပါ' })).toBeNull();
    expect(screen.queryByRole('button', { name: '🔄 ပြန်လည်စစ်ဆေးရန်' })).toBeNull();
  });

  it('chunk-load error → auto-reload အတိအကျ တစ်ကြိမ်သာ + guard မှတ်သည်', () => {
    const reload = mockLocationReload();
    render(<ErrorBoundary><Boom message={CHUNK_MSG} /></ErrorBoundary>);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('eb-auto-reloaded')).toBe('1');
  });

  it('loop guard — eb-auto-reloaded ရှိပြီးသားဆိုလျှင် ထပ်မဖွင့်၊ ခလုတ်ပါ screen ပြသည်', () => {
    const reload = mockLocationReload();
    sessionStorage.setItem('eb-auto-reloaded', '1');
    render(<ErrorBoundary><Boom message={CHUNK_MSG} /></ErrorBoundary>);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'စာမျက်နှာ အသစ်ပြန်ဖွင့်ရန် လိုပါသည်' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '🔄 အသစ်ပြန်ဖွင့်ရန်' })).toBeTruthy();
  });

  it('non-chunk error → auto-reload မလုပ်ဘဲ error screen ပြသည်', () => {
    const reload = mockLocationReload();
    render(<ErrorBoundary><Boom message="Network request failed" /></ErrorBoundary>);
    expect(reload).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('eb-auto-reloaded')).toBeNull();
    expect(screen.getByRole('heading', { name: 'စာမျက်နှာ ဖွင့်၍မရပါ' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '🔄 ပြန်လည်စစ်ဆေးရန်' })).toBeTruthy();
  });

  it('retry button — cache ရှင်းပြီး ပြန်ဖွင့်သည်', async () => {
    const reload = mockLocationReload();
    const caches = mockCaches();
    // guard ရှိပြီးသား → screen ပေါ်သည် → ခလုတ် နှိပ်ရန်
    sessionStorage.setItem('eb-auto-reloaded', '1');
    render(<ErrorBoundary><Boom message={CHUNK_MSG} /></ErrorBoundary>);
    const btn = screen.getByRole('button', { name: '🔄 အသစ်ပြန်ဖွင့်ရန်' });
    btn.click();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(caches.delete).toHaveBeenCalledWith('re-app-v4');
    expect(caches.delete).toHaveBeenCalledWith('other');
  });
});
