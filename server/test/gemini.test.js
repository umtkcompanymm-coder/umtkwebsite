// ============================================================
// 🔐 M-3 — Gemini API key ကို URL query (?key=) မှာ မပို့တော့ဘဲ
// x-goog-api-key header ဖြင့် ပို့ကြောင်း စစ်ဆေးသော unit test
// (global fetch ကို stub လုပ်ထားသည် — အပြင်သို့ အမှန်တကယ် မခေါ်ပါ)
// Run: npm test (test/gemini.test.js ပါ)
// ============================================================

// ⚠️ gemini.js / db.js import မလုပ်မီ — DB မလိုအောင် env key ကို သေချာ သုံးစေရန်
// (db.js က dotenv.config() ကို ခေါ်သော်လည်း ရှိပြီးသား env ကို override မလုပ်ပါ —
//  ဤတန်ဖိုးများကို ထားလျှင် DB query က connection-refused → loadOnce catch → env fallback)
process.env.GEMINI_API_KEY = 'gemini-unit-test-key-abcdef123456';
process.env.GEMINI_MODEL = 'gemini-2.5-flash';
process.env.DATABASE_URL = 'postgres://nouser:wrong@127.0.0.1:1/nowhere';

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const { geminiText, testGeminiConnection, resetGeminiCache } = await import('../src/lib/gemini.js');

// ဖမ်းယူထားသော fetch call များ — { url, headers, body }
const captures = [];
const realFetch = globalThis.fetch;

function stubFetch() {
  globalThis.fetch = async (url, opts) => {
    captures.push({ url: String(url), headers: opts?.headers || {}, body: opts?.body });
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ခန့်မှန်းချက် mock' }] } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };
}

beforeEach(() => { captures.length = 0; stubFetch(); });
afterEach(() => { globalThis.fetch = realFetch; });

describe('M-3 — Gemini key via x-goog-api-key header (not URL query)', () => {
  it('geminiText sends key in header, NOT in URL query', async () => {
    resetGeminiCache(); // env key ကို ပြန်ဖတ်ရန် cache ရှင်း
    const out = await geminiText('ဤစာကို ခေါင်းစဉ်ပေးပါ', { system: 'test system' });
    assert.equal(out, 'ခန့်မှန်းချက် mock', 'mocked Gemini response text returned');
    assert.equal(captures.length, 1, 'exactly one fetch call');
    const { url, headers } = captures[0];
    // URL ထဲ key/query မပါရ
    assert.ok(!url.includes('?'), `URL must not contain a query string — got: ${url}`);
    assert.ok(!url.toLowerCase().includes('key='), `key must not appear in URL — got: ${url}`);
    // header ထဲ key ပါရ
    assert.equal(headers['x-goog-api-key'], process.env.GEMINI_API_KEY, 'header carries the env key');
    assert.equal(headers['Content-Type'], 'application/json');
  });

  it('testGeminiConnection sends the form key in header, NOT in URL', async () => {
    const r = await testGeminiConnection('form-key-xyz-123', 'gemini-2.5-flash');
    assert.equal(r.ok, true, 'successful mock connection');
    assert.equal(captures.length, 1);
    const { url, headers } = captures[0];
    assert.ok(!url.includes('?'), `URL must not contain a query string — got: ${url}`);
    assert.equal(headers['x-goog-api-key'], 'form-key-xyz-123', 'form key sent via header');
  });

  it('testGeminiConnection error path — header still used, key still absent from URL', async () => {
    globalThis.fetch = async (url, opts) => {
      captures.push({ url: String(url), headers: opts?.headers || {} });
      return new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 403 });
    };
    const r = await testGeminiConnection('bad-key-000', 'gemini-2.5-flash');
    assert.equal(r.ok, false, '403 must surface as failure');
    assert.equal(captures.length, 1);
    const { url, headers } = captures[0];
    assert.ok(!url.includes('?'), `no query string on error path either — got: ${url}`);
    assert.equal(headers['x-goog-api-key'], 'bad-key-000', 'header used on error path too');
  });
});