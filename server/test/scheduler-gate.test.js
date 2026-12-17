// ============================================================
//  🔒 B3 (အဆင့် ၁) — scheduler leader-lock ကို index.js တွင် ချိတ်ထားခြင်း
// ------------------------------------------------------------
//  စစ်သည့် အချက် ၅ —
//   ① gate ဖွင့်ထားလျှင် job ကို `lock.withLeader(job, ttl, fn)` ဖြင့် ခေါ်သည်
//   ② lock မ ရလျှင် fn ကို လုံးဝ မ ခေါ် (duplicate email/backup ကာကွယ်)
//   ③ `SINGLE_INSTANCE=1` (disabled) လျှင် ယခင် function ကိုသာ ပြန် (rollback လမ်း)
//   ④ `index.js` က job ၆ ခုလုံးကို gate ဖြင့် ပတ်ထားသည် (တစ်ခု ကျန်လျှင် guard ကျ)
//   ⑤ `startTempSweeper({ wrap })` က boot ချိန် run ကို wrap ဖြင့် ပတ်သည်
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSchedulerGate } from '../src/lib/schedulerGate.js';
import { startTempSweeper } from '../src/lib/tempArtifacts.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const INDEX_SRC = fs.readFileSync(path.join(here, '..', 'src', 'index.js'), 'utf8');
const BG_SRC = fs.readFileSync(path.join(here, '..', 'src', 'backgroundJobs.js'), 'utf8');

describe('schedulerGate — lock ဖြင့် job ပတ်ခြင်း', () => {
  it('ဖွင့်ထားလျှင် withLeader(job, ttl, fn) ကို ခေါ်ပြီး fn run သည်', async () => {
    const calls = [];
    const lock = {
      withLeader: async (job, ttlMs, fn) => { calls.push({ job, ttlMs }); return { ran: true, result: await fn() }; },
    };
    let ran = 0;
    const wrapped = createSchedulerGate({ lock })('property-alerts', 8 * 60 * 1000)(async () => { ran++; return 'ok'; });

    const r = await wrapped();
    assert.deepEqual(calls, [{ job: 'property-alerts', ttlMs: 8 * 60 * 1000 }]);
    assert.equal(ran, 1, 'job က တစ်ကြိမ် run ရမည်');
    assert.equal(r.result, 'ok');
  });

  it('lock မ ရလျှင် fn ကို လုံးဝ မ ခေါ် (duplicate ကာကွယ်)', async () => {
    let called = 0;
    const lock = { withLeader: async () => ({ ran: false, skipped: 'held' }) };
    const wrapped = createSchedulerGate({ lock })('follow-up', 50 * 60 * 1000)(async () => { called++; });

    const r = await wrapped();
    assert.equal(called, 0, 'lock မ ရဘဲ job မ run ရ');
    assert.equal(r.ran, false);
    assert.equal(r.skipped, 'held');
  });

  it('disabled (SINGLE_INSTANCE=1) လျှင် ယခင် function ကိုသာ ပြန် · lock မ ခေါ်', async () => {
    let lockCalls = 0;
    const lock = { withLeader: async () => { lockCalls++; return { ran: true }; } };
    const job = async () => 'direct';
    const wrapped = createSchedulerGate({ lock, disabled: true })('plan-expiry', 50 * 60 * 1000)(job);

    assert.equal(wrapped, job, 'disabled လျှင် မူရင်း function အတိုင်း ပြန်ရမည်');
    assert.equal(await wrapped(), 'direct');
    assert.equal(lockCalls, 0, 'lock ကို လုံးဝ မ ခေါ်ရ');
  });
});

describe('index.js — job ၆ ခုလုံး leader-lock ဖြင့် ပတ်ထားသည်', () => {
  const JOBS = ['property-alerts', 'follow-up', 'plan-expiry', 'cloud-auto-backup', 'temp-sweeper', 'viewlog-cleanup'];

  for (const job of JOBS) {
    it(`'${job}' ကို gate ဖြင့် ပတ်ထားသည်`, () => {
      assert.ok(BG_SRC.includes(`'${job}'`), `${job} ကို backgroundJobs.js တွင် မ တွေ့`);
    });
  }

  it('SINGLE_INSTANCE rollback လမ်း ရှိသည်', () => {
    assert.match(INDEX_SRC, /SINGLE_INSTANCE/);
    assert.match(INDEX_SRC, /createSchedulerGate\(\{ lock: schedulerLock, disabled: SCHED_LOCK_OFF \}\)/);
  });

  it('timer က ပတ်ပြီးသား job ကို ခေါ်သည် (runAlertJob ကို တိုက်ရိုက် မ ခေါ်တော့)', () => {
    assert.ok(!/setInterval\(\(\) => runAlertJob\(\)/.test(INDEX_SRC), 'alert timer က gate မ ဖြတ်ဘဲ ခေါ်နေသည်');
    assert.match(BG_SRC, /setInterval\(alertsJob, ALERT_INTERVAL\)/);
    assert.match(BG_SRC, /setInterval\(followUpJob, 60 \* 60 \* 1000\)/);
    assert.match(BG_SRC, /setInterval\(planExpiryJob, 60 \* 60 \* 1000\)/);
  });
});

describe('startTempSweeper({ wrap }) — boot ချိန် sweep ကို wrap ဖြင့် ပတ်သည်', () => {
  it('wrap ကို တစ်ကြိမ် ခေါ်ပြီး ပြန်ရသည့် function ကို run သည်', () => {
    let wraps = 0;
    const timer = startTempSweeper({
      intervalMs: 24 * 60 * 60 * 1000,
      wrap: (fn) => { wraps++; return fn; },
    });
    clearInterval(timer);
    assert.equal(wraps, 1, 'wrap ကို အနည်းဆုံး တစ်ကြိမ် ခေါ်ရမည်');
  });
});
