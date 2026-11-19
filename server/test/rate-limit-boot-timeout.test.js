// ============================================================
//  Rate-limit store — boot ကို ဆွဲမ ထားစေရ guard
//
//  ပြဿနာ — `index.js` သည် `await warmRateLimitStore()` ကို `app.listen` မတိုင်မီ ခေါ်သည်။
//  Redis host မရ / DNS ဆွဲထားလျှင် ioredis default connect timeout (10s) အထိ စောင့်ပြီး
//  ထို အချိန်တစ်ခုလုံး site လုံးဝ မ တက်။
//
//  စစ်သည့်အချက် —
//    (၁) `withConnectTimeout()` က မ ပြီးဆုံးသော promise ကို သတ်မှတ်ချိန်တွင် reject
//    (၂) ပြီးဆုံးသော promise ကို မဖြတ်တောက် (resolve passthrough)
//    (၃) timeout တန်ဖိုး default 2000ms · env ဖြင့် ချိန်နိုင် · သဘာဝတန်ဖိုး အတွင်း
//    (၄) တကယ့် boot — မရောက်နိုင်သော Redis host ဖြင့် warm လုပ်လျှင် သတ်မှတ်ချိန်
//        (၂ စက္ကန့် အောက်) အတွင်း ပြန်ပြီး memory backend ဖြင့် ဆက် (child process ဖြင့်)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REDIS_CONNECT_TIMEOUT_MS,
  rateLimitBackend,
  warmRateLimitStore,
  withConnectTimeout,
} from '../src/lib/rateLimitStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(__dirname, '..');

describe('rate-limit — connect timeout guard', () => {
  it('withConnectTimeout က မ ပြီးဆုံးသော promise ကို သတ်မှတ်ချိန်တွင် reject လုပ်သည်', async () => {
    const t0 = Date.now();
    await assert.rejects(
      () => withConnectTimeout(new Promise(() => {}), 120, 'redis'),
      /redis connect timeout \(120ms\)/
    );
    const dt = Date.now() - t0;
    assert.ok(dt >= 100 && dt < 800, `timeout သည် ~120ms ဖြစ်ရမည် — ရသည် ${dt}ms`);
  });

  it('ပြီးဆုံးပြီးသား promise ကို ဖြတ်မတောက် (resolve passthrough)', async () => {
    assert.equal(await withConnectTimeout(Promise.resolve('ok'), 1000), 'ok');
    await assert.rejects(() => withConnectTimeout(Promise.reject(new Error('boom')), 1000), /boom/);
  });

  it('timeout default 2000ms ဖြစ်ပြီး သဘာဝတန်ဖိုး အတွင်း (env ဖြင့် ချိန်နိုင်)', () => {
    assert.equal(REDIS_CONNECT_TIMEOUT_MS, 2000, 'RATE_LIMIT_REDIS_TIMEOUT_MS မထားလျှင် 2000ms ဖြစ်ရမည်');
    assert.ok(REDIS_CONNECT_TIMEOUT_MS >= 100 && REDIS_CONNECT_TIMEOUT_MS <= 30_000);
  });

  it('Redis host မရလျှင် warm က timeout အတွင်း ပြန်ပြီး memory backend ဖြင့် ဆက်သည်', () => {
    // 192.0.2.1 = TEST-NET-1 (ဘယ်တော့မှ မ ဖြေဆို) — boot ဆွဲထားသည့် အခြေအနေကို အတု
    const script = `
      const m = await import('./src/lib/rateLimitStore.js');
      const t0 = Date.now();
      await m.warmRateLimitStore();
      const dt = Date.now() - t0;
      console.log(JSON.stringify({ dt, backend: m.rateLimitBackend() }));
      process.exit(0);
    `;
    const t0 = Date.now();
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: SERVER_DIR,
      timeout: 15_000,
      encoding: 'utf8',
      env: {
        ...process.env,
        DOTENV_NO_OVERRIDE: '1',              // .env က ဤတန်ဖိုးများကို လွှမ်းမိုးမ နေစေရ
        REDIS_URL: 'redis://192.0.2.1:6390',   // မ ရောက်နိုင်သော host
        RATE_LIMIT_REDIS_TIMEOUT_MS: '600',
        PDF_WARM: '0',
      },
    });
    const elapsed = Date.now() - t0;
    assert.equal(r.status, 0, `child process ကျ — stderr: ${(r.stderr || '').slice(0, 400)}`);
    const line = (r.stdout || '').trim().split('\n').filter((l) => l.startsWith('{')).pop();
    assert.ok(line, `JSON ရလဒ် မ တွေ့ရ — stdout: ${(r.stdout || '').slice(0, 300)}`);
    const { dt, backend } = JSON.parse(line);
    assert.equal(backend, 'memory', 'Redis မရလျှင် memory backend ဖြင့် ဆက်ရမည်');
    assert.ok(dt < 3000, `warm() သည် timeout (600ms) + slack အတွင်း ပြန်ရမည် — ရသည် ${dt}ms`);
    assert.ok(elapsed < 12_000, `boot ဆွဲထားသည် — ${elapsed}ms`);
  });

  it('current process — warm() ကို ထပ်ခေါ်လျှင်လည်း မ ဆွဲထား (idempotent · bounded)', async () => {
    const t0 = Date.now();
    await warmRateLimitStore();
    const dt = Date.now() - t0;
    assert.ok(dt < REDIS_CONNECT_TIMEOUT_MS + 1500, `warm() ${dt}ms ကြာသည် — timeout ကျော်နေသည်`);
    assert.ok(['memory', 'redis'].includes(rateLimitBackend()));
  });
});
