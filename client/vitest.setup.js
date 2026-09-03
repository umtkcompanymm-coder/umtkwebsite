import { afterAll, afterEach, beforeAll } from 'vitest';
import { server } from './src/test/server.js';

// MSW server — API interception for integration tests
beforeAll(() => server.listen({ onUnhandledRequest: 'bypass' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

// vitest 4 ၏ jsdom environment တွင် global localStorage/sessionStorage မရောက်ရှိ (populateGlobal
// မှ getter က undefined ပြန်သည်) — SettingsContext / LangContext တို့က localStorage ကို
// သုံးသောကြောင့် စမ်းသပ်မှုအတွက် in-memory polyfill ထည့်ပေးသည်။
class MemoryStorage {
  constructor() { this._m = new Map(); }
  get length() { return this._m.size; }
  clear() { this._m.clear(); }
  getItem(k) { return this._m.has(String(k)) ? this._m.get(String(k)) : null; }
  key(i) { return [...this._m.keys()][i] ?? null; }
  removeItem(k) { this._m.delete(String(k)); }
  setItem(k, v) { this._m.set(String(k), String(v)); }
}

for (const name of ['localStorage', 'sessionStorage']) {
  let missing = false;
  try {
    missing = typeof globalThis[name] === 'undefined' || globalThis[name] === null;
  } catch {
    missing = true; // opaque origin — access ကိုယ်တိုင် throw လျှင်လည်း override လုပ်မည်
  }
  if (missing) {
    Object.defineProperty(globalThis, name, {
      value: new MemoryStorage(),
      configurable: true,
      writable: true,
    });
  }
}
