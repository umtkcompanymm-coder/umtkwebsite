// ============================================================
//  🌐 api.js — `?lang=` တပ်ခြင်း (query string ပါသော public endpoint များ)
// ------------------------------------------------------------
//  ယခင် PUBLIC_API_RE သည် `public/[^?]*$` ဖြစ်၍ query ပါသော
//  `/api/public/properties?…` (အသုံးအများဆုံး) တွင် ?lang= မတပ်မိခဲ့ပါ —
//  server က မြန်မာမူရင်း ပြန်သဖြင့် DB ဘာသာပြန် ဒေတာ ဘာသာစကား မလိုက်ခဲ့ပါ။
//  ဤ test သည် ထို ပြန်မဖြစ်စေရန် ချုပ်ထားသည်။
// ============================================================
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from './api.js';
import { resetTranslator, setTranslator } from './lib/i18nRuntime.js';

const identity = (text) => text;

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: async () => ({ items: [] }),
  })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetTranslator();
});

it('query ပါသော public endpoint များတွင်လည်း ?lang= တပ်သည်', async () => {
  setTranslator(identity, 'en');
  await api.get('/api/public/properties?limit=9');
  await api.get('/api/public/agents?q=a');
  await api.get('/api/public/regions');
  await api.get('/api/settings');

  const urls = fetch.mock.calls.map((c) => c[0]);
  expect(urls[0]).toBe('/api/public/properties?limit=9&lang=en');
  expect(urls[1]).toBe('/api/public/agents?q=a&lang=en');
  expect(urls[2]).toBe('/api/public/regions?lang=en');
  expect(urls[3]).toBe('/api/settings?lang=en');
});

it('မြန်မာ (default) နှင့် non-public path တွင် ?lang= မတပ်ပါ', async () => {
  setTranslator(identity, 'my');
  await api.get('/api/public/properties?limit=9');
  setTranslator(identity, 'en');
  await api.get('/api/app/properties?limit=9');

  expect(fetch.mock.calls[0][0]).toBe('/api/public/properties?limit=9');
  expect(fetch.mock.calls[1][0]).toBe('/api/app/properties?limit=9');
});
