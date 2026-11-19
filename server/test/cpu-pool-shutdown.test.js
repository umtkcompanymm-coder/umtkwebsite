// ============================================================
//  ⚙️ CPU pool — shutdown guard
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် (2026-11-18) — `shutdownCpuPool()` က `workers` array ကို
//  **တိုက်ရိုက်** map လုပ်ပြီး retire လုပ်သဖြင့် (retire က array ထဲမှ splice ဖယ်သည်)
//  ဒုတိယ worker ကျန်ခဲ့သည် → restart/SIGTERM တိုင်း worker thread (နှင့် Chrome)
//  တစ်ခု ကျန်ခဲ့ပြီး memory စုပုံသည်။ ဤ test က — worker ၂ ခု တကယ် ဖွင့်ပြီး
//  shutdown ပြီးနောက် **အားလုံး** ရပ်ကြောင်း စစ်သည်။
//  (ဤဖိုင်ကို သီးခြား process ဖြင့် run သည် — shuttingDown flag က တခြား test ကို မ ထိရ)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { runTask, cpuPoolStats, shutdownCpuPool } from '../src/lib/cpuPool.js';

describe('cpu pool — shutdown', () => {
  it('worker ၂ ခု ဖွင့်ပြီးနောက် shutdown က အားလုံးကို ရပ်ရမည်', async () => {
    await Promise.all(Array.from({ length: 4 }, (_, i) => runTask('cpu.echo', { value: i, delayMs: 60 })));
    assert.ok(cpuPoolStats().workers >= 2, 'worker ၂ ခု မ ဖွင့်ရသေး (test setup)');

    await shutdownCpuPool({ waitMs: 2000 });

    const st = cpuPoolStats();
    assert.equal(st.workers, 0, 'shutdown ပြီးနောက် worker ကျန်နေသည် (thread/Chrome leak)');
    assert.equal(st.busy, 0);
    assert.equal(st.queued, 0);
  });
});
