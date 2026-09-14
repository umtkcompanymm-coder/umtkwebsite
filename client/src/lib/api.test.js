// ============================================================
//  api.js error handling — 5xx / network errors များကို user-friendly
//  မြန်မာလို + retry hint ဖြင့် ပြသည် (H-4 နှင့် တွဲ — server က generic
//  'Server error' သာ ပြန်သောကြောင့် client ဘက်မှ ဘာသာပြန်/အစားထိုး)
//  · 5xx (JSON သို့မဟုတ် non-JSON) → Burmese + retry hint
//  · 4xx → server ၏ ရည်ရွယ်ချက်ရှိသော message ကို ဆက်ပြသည်
//  · network failure → Burmese retry message
// ============================================================
import { describe, it, afterEach, expect, vi } from 'vitest';
import { api } from '../api.js';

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