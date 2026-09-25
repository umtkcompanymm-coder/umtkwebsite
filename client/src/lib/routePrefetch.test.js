// routePrefetch — မြေပုံ route chunk များ ကြိုဆွဲခြင်း (prefetch) guard tests
// ရည်ရွယ်ချက်: link ပေါ် intent (hover/focus/touch) ရောက်ချိန် chunk ဆွဲသည် · ထပ်ဆွဲခြင်း မရှိ ·
// ပြင်ပလင့်/ဖိုင်တွဲ (new tab · download · mailto) များကို မဆွဲ — မလိုအပ်သော bandwidth မကုန်စေရ။
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { normalizePath, prefetchRoute, resetPrefetch, installLinkPrefetch, prefetchOnIdle } from './routePrefetch.js';

// စမ်းသပ်မှုအတွက် ကိုယ်ပိုင် loader table — တကယ့် chunk များ မဆွဲရ (module များ import မလုပ်ရ)
function makeTable() {
  return {
    '/app/map': [vi.fn(() => Promise.resolve()), vi.fn(() => Promise.resolve())],
    '/properties': [vi.fn(() => Promise.resolve())],
  };
}

describe('normalizePath', () => {
  it('အဆုံးမှာ / ပါလျှင် / query / hash များကို ဖြုတ်သည်', () => {
    expect(normalizePath('/app/map/')).toBe('/app/map');
    expect(normalizePath('/app/map?zoom=12&lat=16.8')).toBe('/app/map');
    expect(normalizePath('/properties#list')).toBe('/properties');
    expect(normalizePath('/properties/?page=2')).toBe('/properties');
  });

  it('root နှင့် ရှာမတွေ့သည့် အနေအထားများ မပျက်စေရ', () => {
    expect(normalizePath('/')).toBe('/');
    expect(normalizePath('')).toBe('/');
    expect(normalizePath(undefined)).toBe('/');
  });
});

describe('prefetchRoute', () => {
  beforeEach(() => resetPrefetch());

  it('path တစ်ခုအတွက် loader အားလုံးကို တစ်ခါတည်း စသည်', async () => {
    const table = makeTable();
    expect(prefetchRoute('/app/map', table)).toBe(true);
    expect(table['/app/map'][0]).toHaveBeenCalledTimes(1);
    expect(table['/app/map'][1]).toHaveBeenCalledTimes(1);
    await Promise.resolve();
  });

  it('ဒုတိယအကြိမ် (hover ထပ်ဖြစ်) တွင် ထပ်မဆွဲပါ', () => {
    const table = makeTable();
    prefetchRoute('/app/map', table);
    expect(prefetchRoute('/app/map', table)).toBe(false);
    expect(table['/app/map'][0]).toHaveBeenCalledTimes(1);
  });

  it('trailing slash / query ဖြင့် လာလျှင်လည်း တူညီသော route ဖြစ်သည်', () => {
    const table = makeTable();
    prefetchRoute('/properties', table);
    expect(prefetchRoute('/properties/', table)).toBe(false);
    expect(table['/properties'][0]).toHaveBeenCalledTimes(1);
  });

  it('ကြိုဆွဲရန် မသတ်မှတ်ထားသော path ကို မဆွဲပါ (bandwidth မကုန်စေရ)', () => {
    const table = makeTable();
    expect(prefetchRoute('/app/dashboard', table)).toBe(false);
    expect(prefetchRoute('/about', table)).toBe(false);
  });

  it('loader မအောင်မြင်လျှင် (offline) crash မဖြစ်ပါ', async () => {
    const table = { '/app/map': [vi.fn(() => Promise.reject(new Error('offline'))), vi.fn(() => { throw new Error('sync'); })] };
    expect(() => prefetchRoute('/app/map', table)).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
  });
});

describe('installLinkPrefetch — link intent (hover/focus/touch)', () => {
  let cleanup;
  let table;

  beforeEach(() => {
    resetPrefetch();
    table = makeTable();
    cleanup = installLinkPrefetch(document, table);
    document.body.innerHTML = '';
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
  });

  function anchor(href, attrs = {}) {
    const a = document.createElement('a');
    a.setAttribute('href', href);
    for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v);
    // ကလေး element ပေါ် hover ဖြစ်လျှင်လည်း အလုပ်လုပ်ရမည် (pointerover သည် bubble ဖြစ်သည်)
    const span = document.createElement('span');
    a.appendChild(span);
    document.body.appendChild(a);
    return span;
  }

  it('မြေပုံလင့်ပေါ် mouse တင်လျှင် chunk ကြိုဆွဲသည်', () => {
    const inner = anchor('/app/map');
    inner.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(table['/app/map'][0]).toHaveBeenCalledTimes(1);
  });

  it('ကီးဘုတ် focus နှင့် ဖုန်း touch လည်း အလုပ်လုပ်သည်', () => {
    const inner = anchor('/properties');
    inner.dispatchEvent(new Event('focusin', { bubbles: true }));
    inner.dispatchEvent(new Event('touchstart', { bubbles: true }));
    expect(table['/properties'][0]).toHaveBeenCalledTimes(1); // dedupe — တစ်ခါသာ
  });

  it('တူညီသော လင့်ပေါ် ထပ်တင်လျှင် ထပ်မဆွဲပါ', () => {
    const inner = anchor('/app/map/');
    inner.dispatchEvent(new Event('pointerover', { bubbles: true }));
    inner.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(table['/app/map'][0]).toHaveBeenCalledTimes(1);
  });

  it('ပြင်ပလင့် · new tab · download · mailto/tel/hash များကို မဆွဲပါ', () => {
    anchor('https://example.com/app/map').dispatchEvent(new Event('pointerover', { bubbles: true }));
    anchor('/app/map', { target: '_blank' }).dispatchEvent(new Event('pointerover', { bubbles: true }));
    anchor('/app/map', { download: '' }).dispatchEvent(new Event('pointerover', { bubbles: true }));
    anchor('mailto:a@b.c').dispatchEvent(new Event('pointerover', { bubbles: true }));
    anchor('#top').dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(table['/app/map'][0]).not.toHaveBeenCalled();
  });

  it('ကြိုဆွဲရန် မသတ်မှတ်ထားသော လင့်ကို မဆွဲပါ', () => {
    anchor('/app/dashboard').dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(table['/app/map'][0]).not.toHaveBeenCalled();
    expect(table['/properties'][0]).not.toHaveBeenCalled();
  });

  it('cleanup ခေါ်ပြီးနောက် listener များ ဖြုတ်သည်', () => {
    const inner = anchor('/app/map');
    cleanup();
    cleanup = () => {};
    inner.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(table['/app/map'][0]).not.toHaveBeenCalled();
  });
});

// ဖုန်း/တက်ဘလက် — hover မရှိသဖြင့် idle prefetch က အဓိက လမ်းကြောင်း ဖြစ်သည်
describe('prefetchOnIdle — စာမျက်နှာ တည်ငြိမ်ပြီးမှ ကြိုဆွဲ', () => {
  let table;
  beforeEach(() => {
    vi.useFakeTimers();
    resetPrefetch();
    table = makeTable();
  });
  afterEach(() => vi.useRealTimers());

  // jsdom တွင် requestIdleCallback မရှိ — fallback (setTimeout) လမ်းကြောင်းကို စမ်းသည်
  const fakeWin = (connection) => ({ setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, navigator: { connection } });

  it('သတ်မှတ်ထားသည့် အချိန် ကျော်လျှင် chunk စဆွဲသည်', () => {
    prefetchOnIdle('/properties', { delay: 2000, table }, fakeWin(undefined));
    expect(table['/properties'][0]).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(table['/properties'][0]).toHaveBeenCalledTimes(1);
  });

  it('အချိန် မကျော်မီ cleanup ခေါ်လျှင် လုံးဝ မဆွဲပါ (page unmount)', () => {
    const cancel = prefetchOnIdle('/properties', { delay: 2000, table }, fakeWin(undefined));
    cancel();
    vi.advanceTimersByTime(5000);
    expect(table['/properties'][0]).not.toHaveBeenCalled();
  });

  it('Data Saver / 2G ဖြစ်လျှင် လုံးဝ မဆွဲပါ (သုံးစွဲသူဒေတာ မကုန်စေရ)', () => {
    prefetchOnIdle('/properties', { delay: 1000, table }, fakeWin({ saveData: true }));
    prefetchOnIdle('/properties', { delay: 1000, table }, fakeWin({ effectiveType: '2g' }));
    vi.advanceTimersByTime(5000);
    expect(table['/properties'][0]).not.toHaveBeenCalled();
  });

  it('window မရှိလျှင် (SSR/prerender) crash မဖြစ်ပါ', () => {
    expect(() => prefetchOnIdle('/properties', { table }, null)).not.toThrow();
  });
});
