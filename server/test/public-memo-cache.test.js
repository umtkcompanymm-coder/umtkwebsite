// ============================================================
//  ⚡ performance C-1 — `memoQuery` + `invalidateMemo`
// ------------------------------------------------------------
//  `/locations` ၏ DISTINCT query များကို ၆၀s memo ဖြင့် ဖုံးသည် —
//  property အသစ် ထည့်/ပြင်/ဖျက်လျှင် `invalidateMemo('properties:locations')`
//  ကို ခေါ်သဖြင့် ၆၀s stale မ ဖြစ်ရ။ ဤ test က ထို အချက်နှစ်ချက်ကို စစ်သည်:
//  ① TTL အတွင်း loader က တစ်ကြိမ်သာ ပြေး (တစ်ချိန်တည်း ခေါ်သူများလည်း share)
//  ② invalidate ပြီးတာနှင့် loader က ပြန်ပြေး (အသစ်ဆုံး ဒေတာ)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { memoQuery, invalidateMemo } from '../src/lib/publicCache.js';

describe('⚡ C-1 — memoQuery dedupe + invalidateMemo', () => {
  it('TTL အတွင်း loader ၁ ကြိမ်သာ · invalidate ပြီးလျှင် ပြန်ဆွဲ', async () => {
    const key = `test:locations:${process.pid}`;
    let calls = 0;
    const loader = async () => { calls += 1; return { n: calls }; };

    const a = await memoQuery(key, 60_000, loader);
    const b = await memoQuery(key, 60_000, loader);
    assert.equal(calls, 1, 'TTL အတွင်း loader ထပ် ပြေးခဲ့သည်');
    assert.equal(b.n, 1);

    await invalidateMemo(key); // property ပြောင်းလဲမှု → memo ဖျက်

    const c = await memoQuery(key, 60_000, loader);
    assert.equal(calls, 2, 'invalidate ပြီးလည် loader မ ပြေးတော့ပါ');
    assert.equal(c.n, 2);

    await invalidateMemo(key); // test key ကို ရှင်း (နောက် test များကို မ ထိရန်)
    assert.equal(a.n, 1);
  });

  it('local map ထဲ key မ ရှိတဲ့ instance များ၏ Redis memo ကိုလည်း prefix ဖြင့် ဖျက်', async () => {
    // ⚠️ ဤ instance သည် ထို key ကို ကိုယ်တိုင် မ တွက်ရသေးပါ — local `memos` ထဲ မ ရှိ။
    // ယခင် မူအရ ဆိုလျှင် Redis key က ကျန် ⇒ ၆၀s stale။ ယခု prefix SCAN ဖြင့် ဖျက်ရမည်။
    const store = new Map([
      ['cache:memo:properties:locations:base:v', '1'],
      ['cache:memo:properties:locations:managed:v', '1'],
      ['cache:memo:properties:locations:land:v', '1'],
      ['cache:memo:count:abc:v', '1'],
      ['cache:public:x:y', '1'],
    ]);
    const patterns = [];
    const fake = {
      async scan(_cursor, _match, pattern) {
        patterns.push(pattern);
        const head = pattern.split('*')[0];
        const keys = [...store.keys()].filter((k) => k.startsWith(head));
        return ['0', keys];
      },
      async unlink(...keys) { for (const k of keys) store.delete(k); return keys.length; },
    };

    const removed = await invalidateMemo('properties:locations', async () => fake);
    assert.equal(removed, 3, 'Redis ထဲက prefix key ၃ ခု ဖျက်ရမည်');
    assert.equal(store.size, 2, 'ကျန် key ၂ ခု (count · public) မ ထိရ');
    assert.deepEqual(patterns, ['cache:memo:properties:locations*']);
  });
});
