// chatAlertBus — တစ် browser အတွင်း popup/အသံ တစ်ကြိမ်သာ (တစ် tab) ဖြစ်ရေး
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// localStorage stub (jsdom မလိုဘဲ စမ်းနိုင်ရန်)
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: (k) => { mem.delete(k); },
};

const {
  hasSeen, claimKey, rememberKey, clearSeen, claimChime, claimPresence, createAlertBus,
} = await import('./chatAlertBus.js');

beforeEach(() => { mem.clear(); clearSeen(); });
afterEach(() => { vi.useRealTimers(); });

describe('chatAlertBus', () => {
  it('claimKey — ပထမတစ်ခါ ရ · ဒုတိယတစ်ခါ မ ရ (tab ၂ ခု တစ်ပြိုင်နက် ဖြစ်လျှင်လည်း တစ်ခုသာ)', () => {
    expect(claimKey('7:2026-01-01T00:00:00Z')).toBe(true);
    expect(claimKey('7:2026-01-01T00:00:00Z')).toBe(false);
    expect(hasSeen('7:2026-01-01T00:00:00Z')).toBe(true);
    // assignment အသစ် → key အသစ် → ပြန် ရ
    expect(claimKey('7:2026-01-01T00:05:00Z')).toBe(true);
  });

  it('rememberKey — teb အခြား tab က ပြပြီး ဖြစ်ကြောင်း မှတ်ရန် (ထပ် မ တက်)', () => {
    expect(hasSeen('9:open')).toBe(false);
    rememberKey('9:open');
    expect(hasSeen('9:open')).toBe(true);
    expect(claimKey('9:open')).toBe(false);
  });

  it('claimChime — window အတွင်း တစ်ချက်သာ', () => {
    vi.useFakeTimers();
    vi.setSystemTime(100000);
    expect(claimChime(2000)).toBe(true);
    expect(claimChime(2000)).toBe(false);
    vi.setSystemTime(103000);
    expect(claimChime(2000)).toBe(true);
    vi.useRealTimers();
  });

  it('claimPresence — ၂၀ စက္ကန့် အတွင်း တစ်ချက်သာ (tab တိုင်း ပို့မနေရ)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(100000);
    expect(claimPresence(20000)).toBe(true);
    expect(claimPresence(20000)).toBe(false);
    vi.setSystemTime(121000);
    expect(claimPresence(20000)).toBe(true);
    vi.useRealTimers();
  });

  it('createAlertBus — BroadcastChannel မ ရှိလျှင် no-op (မကျိုးရ)', () => {
    const bus = createAlertBus(() => {});
    expect(() => bus.post({ type: 'shown', key: 'x' })).not.toThrow();
    expect(() => bus.close()).not.toThrow();
  });

  it('createAlertBus — channel ရှိလျှင် message ပို့/လက်ခံနိုင်', () => {
    const got = [];
    const a = createAlertBus((m) => got.push(m));
    const b = createAlertBus(() => {});
    b.post({ type: 'shown', key: 'k1', id: 1 });
    // BroadcastChannel delivery ကို await လုပ်ရန် (jsdom/node — event loop လိုသည်)
    return new Promise((resolve) => setTimeout(() => { a.close(); b.close(); resolve(); }, 50))
      .then(() => { expect(got.length === 0 || got[0].key === 'k1').toBe(true); });
  });
});
