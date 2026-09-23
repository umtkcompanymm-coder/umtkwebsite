// ============================================================
//  api.js error handling — 5xx / network errors များကို user-friendly
//  မြန်မာလို + retry hint ဖြင့် ပြသည် (H-4 နှင့် တွဲ — server က generic
//  'Server error' သာ ပြန်သောကြောင့် client ဘက်မှ ဘာသာပြန်/အစားထိုး)
//  · 5xx (JSON သို့မဟုတ် non-JSON) → Burmese + retry hint
//  · 4xx → server ၏ ရည်ရွယ်ချက်ရှိသော message ကို ဆက်ပြသည်
//  · network failure → Burmese retry message
// ============================================================
import { describe, it, afterEach, expect, vi } from 'vitest';
import { api, formDataBytes, uploadTimeoutMs } from '../api.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const SERVER_MSG = 'ဆာဗာ အမှားတစ်ခု ဖြစ်ပွားခဲ့သည် — ခဏစောင့်ပြီး ထပ်ကြိုးစားကြည့်ပါ';

// fetch Response အစားထိုး — Response global ကို မမှီခိုဘဲ ရိုးရှင်းသော object
const jsonRes = (status, body, contentType = 'application/json') => ({
  status,
  headers: { get: (n) => (String(n).toLowerCase() === 'content-type' ? contentType : null) },
  json: async () => body,
});

async function errMsg(fn) {
  try { await fn(); return null; } catch (e) { return e.message; }
}

describe('api error handling — 5xx/network → Burmese + retry hint', () => {
  it('500 JSON { error: "Server error" } → friendly Burmese message (raw English not shown)', async () => {
    globalThis.fetch = async () => jsonRes(500, { error: 'Server error' });
    const msg = await errMsg(() => api.get('/api/properties'));
    expect(msg).toBe(SERVER_MSG);
    expect(msg).not.toContain('Server error');
    expect(msg).toContain('ထပ်ကြိုးစား');
  });

  it('5xx non-JSON (proxy/HTML error page) → same friendly Burmese message', async () => {
    globalThis.fetch = async () => jsonRes(503, '<html>Bad Gateway</html>', 'text/html');
    const msg = await errMsg(() => api.get('/api/properties'));
    expect(msg).toBe(SERVER_MSG);
  });

  it('4xx keeps the server\u2019s intentional validation message', async () => {
    globalThis.fetch = async () => jsonRes(400, { error: 'ထည့်သွင်းမှု မမှန်ပါ' });
    const msg = await errMsg(() => api.get('/api/properties'));
    expect(msg).toBe('ထည့်သွင်းမှု မမှန်ပါ');
  });

  it('network failure (fetch TypeError) → Burmese retry message', async () => {
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    const msg = await errMsg(() => api.get('/api/properties'));
    expect(msg).toBe('အင်တာနက် ချိတ်ဆက်မှု ပြဿနာရှိသည် — ဆက်သွယ်မှု ပြန်ရပြီးမှ ထပ်စမ်းကြည့်ပါ');
  });

  it('upload (XHR) 500 → friendly Burmese message too', async () => {
    globalThis.fetch = async () => jsonRes(200, {}); // ensureCsrf() အတွက်
    class FakeXHR {
      constructor() { this.upload = {}; }
      open() {}
      setRequestHeader() {}
      withCredentials = false;
      send() {
        setTimeout(() => {
          this.status = 500;
          this.responseText = JSON.stringify({ error: 'Server error' });
          this.onload && this.onload();
        }, 0);
      }
      abort() {}
    }
    // jsdom တွင် XMLHttpRequest သည် read-only getter — vi.stubGlobal ဖြင့် အစားထိုးသည်
    vi.stubGlobal('XMLHttpRequest', FakeXHR);
    try {
      const p = api.uploadProgress('/api/media/1', new FormData(), () => {});
      await expect(p).rejects.toThrow(SERVER_MSG);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// ============================================================
//  📤 upload timeout — ဖိုင် အရွယ်အစား အလိုက် (2026-09-23)
//  အရင် — 90s ပုံသေ ⇒ 100MB+ PDF များ ကွန်ရက် 2 Mbps တွင် ဖြတ်ခံရပြီး ဖိုင် လုံးဝ မရောက်ခဲ့
// ============================================================
describe('uploadTimeoutMs — ဖိုင် အရွယ်အစား အလိုက်', () => {
  it('သေးငယ်သော ဖိုင် → အနိမ့်ဆုံး 90s (မူလ အတိုင်း)', () => {
    expect(uploadTimeoutMs(0)).toBe(90000);
    expect(uploadTimeoutMs(1024)).toBe(90000);
    expect(uploadTimeoutMs(5 * 1024 * 1024)).toBe(90000);
  });

  it('99MB PDF → 90s ထက် များစွာ (≥ 10 မိနစ်) — 100MB ဖိုင် ဖြတ်မခံရရန်', () => {
    const t = uploadTimeoutMs(99 * 1024 * 1024);
    expect(t).toBeGreaterThan(600000);
    expect(t).toBeLessThanOrEqual(20 * 60 * 1000);
  });

  it('အလွန်ကြီးသော ဖိုင် → အများဆုံး 20 မိနစ်', () => {
    expect(uploadTimeoutMs(5 * 1024 * 1024 * 1024)).toBe(20 * 60 * 1000);
  });
});

describe('formDataBytes — FormData ထဲက ဖိုင်များ၏ စုစုပေါင်း', () => {
  it('ဖိုင် မပါလျှင် 0 · ဖိုင်များ ရှိလျှင် စုစုပေါင်း bytes', () => {
    expect(formDataBytes(new FormData())).toBe(0);
    const fd = new FormData();
    fd.append('kind', 'document');
    fd.append('file', new File([new Uint8Array(1000)], 'a.pdf', { type: 'application/pdf' }));
    fd.append('file', new File([new Uint8Array(500)], 'b.pdf', { type: 'application/pdf' }));
    expect(formDataBytes(fd)).toBe(1500);
  });
});

describe('uploadProgress — progress ရှိသရွေ့ မဖြတ်ရ (idle timeout)', () => {
  const mkFake = (xhrs) => class {
    constructor() { this.upload = {}; xhrs.push(this); }
    open() {}
    setRequestHeader() {}
    send() {}
    abort() { this.aborted = true; this.onabort && this.onabort(); }
    done(status, body) { this.status = status; this.responseText = body; this.onload(); }
  };
  const progress = (xhr, loaded, total) => xhr.upload.onprogress({ lengthComputable: true, loaded, total });
  // XHR ဖန်တီးပြီး arm ဖြစ်သည်အထိ စောင့် (ensureCsrf/guard promises ပြီးဆုံးရန်)
  const waitFor = async (xhrs, n = 1, tries = 60) => {
    for (let i = 0; i < tries && xhrs.length < n; i++) await vi.advanceTimersByTimeAsync(1);
    return xhrs[n - 1];
  };

  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('ကြီးသော ဖိုင် (300MB) + progress ရှိသရွေ့ — 90s ကျော်လျှင်လည် မရပ် (အရင် ကုဒ်တွင် aborted)', async () => {
    vi.useFakeTimers();
    globalThis.fetch = async () => jsonRes(200, {});
    const xhrs = [];
    vi.stubGlobal('XMLHttpRequest', mkFake(xhrs));

    const fd = new FormData();
    fd.append('file', new File([new Uint8Array(1)], 'big.pdf', { type: 'application/pdf' }));
    Object.defineProperty(fd.get('file'), 'size', { value: 300 * 1024 * 1024 });

    let settled = false;
    const p = api.uploadProgress('/api/knowledge/1/files', fd, () => {}).then(() => { settled = true; }, () => { settled = true; });
    const xhr = await waitFor(xhrs);

    // 100s တိုင်း progress — စုစုပေါင်း 5 မိနစ်ခန့် (90s ကို ကျော်လွန်သည်)
    for (let i = 0; i < 3; i++) { progress(xhr, (i + 1) * 10, 30); await vi.advanceTimersByTimeAsync(100000); }
    expect(settled).toBe(false); // 🔴 90s ပုံသေ timeout ဖြစ်နေလျှင် ဤနေရာတွင် aborted ဖြစ်ပြီးသား
    expect(xhr.aborted).not.toBe(true);

    xhr.done(200, JSON.stringify({ ok: true }));
    await p;
    expect(settled).toBe(true);
  });

  it('တိုးတက်မှု လုံးဝ မရှိလျှင် idle timeout ဖြင့် ရပ် (တင်နေရင်း ရပ်သွားမှု ဖမ်းရန်)', async () => {
    vi.useFakeTimers();
    globalThis.fetch = async () => jsonRes(200, {});
    const xhrs = [];
    vi.stubGlobal('XMLHttpRequest', mkFake(xhrs));

    const fd = new FormData();
    fd.append('file', new File([new Uint8Array(1)], 'small.pdf', { type: 'application/pdf' }));
    // ချက်ချင်း handler တပ် — မဟုတ်လျှင် timer လှုပ်ချိန် (handler မတပ်ရသေးမီ) unhandled rejection ဖြစ်သည်
    const p = api.uploadProgress('/api/knowledge/1/files', fd, () => {}).catch((e) => e);
    const xhr = await waitFor(xhrs);

    await vi.advanceTimersByTimeAsync(95000); // 90s → ရပ်ရမည်
    expect(xhr.aborted).toBe(true);
    const err = await p;
    expect(String(err && err.message)).toMatch(/တိုးတက်မှု မရှိတော့ပါ/);
  });
});