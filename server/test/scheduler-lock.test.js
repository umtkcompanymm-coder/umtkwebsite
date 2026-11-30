// ============================================================
//  schedulerLock — Redis မ လိုဘဲ အပြုအမူ စစ်သည် (`src/lib/schedulerLock.js`)
// ------------------------------------------------------------
//  `createSchedulerLock({ getRedis })` ဖြင့် client ကို **inject** လုပ်နိုင်သဖြင့်
//  Redis server မ လိုပါ။ fake တွင် `SET … PX … NX` နှင့် Lua script နှစ်ခု
//  (compare-and-delete / pexpire) ကို တကယ့် semantics ဖြင့် အတုယူထားသည်။
//  ℹ️ `index.js` နှင့် ချိတ်ထားခြင်းကို `test/scheduler-gate.test.js` က စစ်သည် —
//  ဤ ဖိုင်က lock ၏ acquire/release/TTL semantics ကိုသာ စစ်သည်။
// ============================================================
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createSchedulerLock } from '../src/lib/schedulerLock.js';

/** နာရီ အတု — TTL ကုန်ခြင်းကို လက်ဖြင့် တွန်းသည် (sleep မ လိုရ) */
function fakeClock(start = 1_700_000_000_000) {
  const c = { t: start, now() { return c.t; }, advance(ms) { c.t += ms; } };
  return c;
}

/** Redis အတု — PX/NX SET + release/renew Lua (script ကို identity ဖြင့် ခွဲသည်) */
class FakeRedis {
  constructor(clock) {
    this.clock = clock;
    this.store = new Map(); // key → { v, until }
    this.setCalls = [];
    this.down = false;
  }
  _purge() {
    for (const [k, v] of this.store) if (v.until <= this.clock.t) this.store.delete(k);
  }
  async set(k, v, ...flags) {
    if (this.down) throw new Error('ECONNRESET');
    this._purge();
    const px = flags.indexOf('PX');
    const ttl = px >= 0 ? Number(flags[px + 1]) : null;
    const nx = flags.includes('NX');
    this.setCalls.push({ k, ttl, nx });
    if (nx && this.store.has(k)) return null; // NX ကျ — lock ရှိပြီး
    this.store.set(k, { v, until: ttl ? this.clock.t + ttl : Infinity });
    return 'OK';
  }
  // script ကို **ကိုယ်တိုင်** အတုယူသည် — module ၏ constant ကို တိုက်မချိတ်ရ။
  // (တိုက်ချိတ်ထားလျှင် real script မှ token တိုက်ချက် ဖျက်သွားသည့် bug ကို
  //  fake ကပါ လိုက်လုပ်ပြီး စမ်းသပ်ချက် မ ဖမ်းမိတော့ပါ — mutation ဖြင့် စစ်ထားသည်။)
  // ⇒ script ထဲ `get` ပါမှ token တိုက်သည်; မ ပါလျှင် တိုက်မ တိုက်မ ဖျက်သည့် ABA အတုဖြစ်လာသည်။
  async eval(script, _numKeys, k, ...args) {
    if (this.down) throw new Error('ECONNRESET');
    this._purge();
    const cur = this.store.get(k);
    if (/pexpire/i.test(script)) {
      if (!/get/i.test(script)) throw new Error('renew သည် token မ တိုက်ခဲ့ — guard က ဖမ်းရမည်');
      if (cur && cur.v === args[0]) { cur.until = this.clock.t + Number(args[1]); return 1; }
      return 0;
    }
    if (!/del/i.test(script)) throw new Error('unknown script');
    if (/get/i.test(script)) {
      if (cur && cur.v === args[0]) { this.store.delete(k); return 1; }
      return 0;
    }
    if (cur) { this.store.delete(k); return 1; } // token တိုက်ချက် မပါ — ဘယ်သူ၏ lock မဆို ဖျက်သည်
    return 0;
  }
}

function quietLog() {
  const warns = [];
  return { warns, log: { warn: (m) => warns.push(m), error: (m) => warns.push(m) } };
}

/** fake ကို မျှဝေသည့် lock နှစ်ခု (instance ၂ ခု ကို အတုယူသည်) */
function pair(clock, extra = {}) {
  const redis = new FakeRedis(clock);
  const { warns, log } = quietLog();
  const mk = (instanceId) => createSchedulerLock({
    getRedis: async () => redis,
    now: clock.now,
    log,
    instanceId,
    env: {},
    ...extra,
  });
  return { redis, warns, A: mk('inst-a'), B: mk('inst-b') };
}

describe('schedulerLock — leader election', () => {
  test('instance ၂ ခု မှ တစ်ခုတည်း lock ရသည် (SET NX)', async () => {
    const clock = fakeClock();
    const { A, B } = pair(clock);
    const a = await A.acquire('alert', 60_000);
    const b = await B.acquire('alert', 60_000);
    assert.equal(a.ok, true);
    assert.equal(a.backend, 'redis');
    assert.equal(b.ok, false);
    assert.equal(b.reason, 'held');
  });

  test('TTL ကို Redis PX (ms) ဖြင့် ပေးသည် — Date.now မသိမ်းရ', async () => {
    const clock = fakeClock();
    const { A, redis } = pair(clock);
    await A.acquire('alert', 8 * 60_000);
    assert.deepEqual(redis.setCalls[0], { k: 'sched:lock:alert', ttl: 480_000, nx: true });
  });

  test('owner မ ဟုတ်သူ release လုပ်လျှင် မ ဖျက် (ABA ကာကွယ်)', async () => {
    const clock = fakeClock();
    const { A, B, redis } = pair(clock);
    const a = await A.acquire('alert', 60_000);
    assert.equal(await B.release('alert', 'inst-b:alert:forged'), false);
    assert.equal(redis.store.has('sched:lock:alert'), true);
    assert.equal(await A.release('alert', a.token), true);
    assert.equal(redis.store.has('sched:lock:alert'), false);
  });

  test('release ပြီးနောက် အခြား instance က ရသည်', async () => {
    const clock = fakeClock();
    const { A, B } = pair(clock);
    const a = await A.acquire('alert', 60_000);
    await A.release('alert', a.token);
    assert.equal((await B.acquire('alert', 60_000)).ok, true);
  });

  test('TTL ကုန်လျှင် lock လွတ်သည် (instance ကျသွားသည့် case)', async () => {
    const clock = fakeClock();
    const { A, B } = pair(clock);
    assert.equal((await A.acquire('alert', 5_000)).ok, true);
    assert.equal((await B.acquire('alert', 5_000)).reason, 'held');
    clock.advance(5_001);
    assert.equal((await B.acquire('alert', 5_000)).ok, true);
  });

  test('job တစ်ခုချင်း lock ခွဲထားသည် — တစ်ခု ကိုင်ထားလျှင် ကျန်တာ မ ပိတ်', async () => {
    const clock = fakeClock();
    const { A, B } = pair(clock);
    assert.equal((await A.acquire('alert', 60_000)).ok, true);
    assert.equal((await B.acquire('plan-expiry', 60_000)).ok, true);
  });

  test('renew သည် owner သာ TTL ဆက်တိုးနိုင်', async () => {
    const clock = fakeClock();
    const { A, redis } = pair(clock);
    const a = await A.acquire('backup', 10_000);
    clock.advance(9_000);
    assert.equal(await A.renew('backup', 'someone-else', 10_000), false);
    assert.equal(await A.renew('backup', a.token, 30_000), true);
    clock.advance(9_000); // မူလ TTL ကုန်ချိန် ကျော်ပြီ
    assert.equal(redis.store.has('sched:lock:backup'), true);
  });

  test('withLeader — fn ကို တစ်ကြိမ်တည်း run ပြီး lock ပြန်လွှတ်', async () => {
    const clock = fakeClock();
    const { A, B, redis } = pair(clock);
    let n = 0;
    const fn = async () => { n++; return 'done'; };
    const ra = await A.withLeader('alert', 60_000, fn);
    const rb = await B.withLeader('alert', 60_000, fn);
    // A က release ပြီးမှ B run ဖြစ်သဖြင့် တစ်ကြိမ်စီ — second သည် lock လွတ်ပြီး ဖြစ်နေသည်
    assert.equal(ra.ran, true);
    assert.equal(ra.result, 'done');
    assert.equal(rb.ran, true);
    assert.equal(n, 2);
    assert.equal(redis.store.size, 0, 'lock ကျန်ခဲ့လျှင် TTL ကုန်သည်အထိ ပိတ်နေမည်');
  });

  test('withLeader — တစ်ချိန်တည်း ခေါ်လျှင် တစ်ခုတည်း run', async () => {
    const clock = fakeClock();
    const { A, B } = pair(clock);
    let n = 0;
    const fn = async () => { n++; return 'x'; };
    const [ra, rb] = await Promise.all([
      A.withLeader('alert', 60_000, fn),
      B.withLeader('alert', 60_000, fn),
    ]);
    assert.equal(n, 1);
    assert.ok([ra.ran, rb.ran].filter(Boolean).length === 1, 'တစ်ခုတည်း ran=true ဖြစ်ရမည်');
    const skipped = ra.ran ? rb : ra;
    assert.equal(skipped.skipped, 'held');
  });

  test('fn ကျလျှင်ပင် lock လွှတ်သည် (finally)', async () => {
    const clock = fakeClock();
    const { A, B } = pair(clock);
    const r = await A.withLeader('alert', 60_000, async () => { throw new Error('boom'); });
    assert.equal(r.ran, true);
    assert.match(r.error.message, /boom/);
    assert.equal((await B.acquire('alert', 60_000)).ok, true);
  });
});

describe('schedulerLock — Redis မရ / မ ရှိသည့် case', () => {
  test('REDIS_URL မ ရှိလျှင် memory mode — job run သည် (single instance)', async () => {
    const clock = fakeClock();
    let ran = 0;
    const lock = createSchedulerLock({ env: {}, now: clock.now, instanceId: 'solo' });
    const r = await lock.withLeader('alert', 60_000, async () => { ran++; });
    assert.equal(r.ran, true);
    assert.equal(r.backend, 'memory');
    assert.equal(lock.backend, 'memory');
    assert.equal(ran, 1);
  });

  test('redis မရ + default (skip) ⇒ fn ကို မ ခေါ် (fail-closed) · warn ၁ ကြိမ်သာ', async () => {
    const clock = fakeClock();
    const { warns, log } = quietLog();
    const lock = createSchedulerLock({
      getRedis: async () => { throw new Error('connect timeout (2000ms)'); },
      now: clock.now,
      log,
      env: {},
      instanceId: 'inst-a',
    });
    let ran = 0;
    const fn = async () => { ran++; };
    const r1 = await lock.withLeader('alert', 60_000, fn);
    const r2 = await lock.withLeader('alert', 60_000, fn); // throttle အတွင်း
    assert.equal(r1.ran, false);
    assert.equal(r1.skipped, 'error');
    assert.equal(r2.ran, false);
    assert.equal(ran, 0, 'duplicate မ ဖြစ်စေရ — fn လုံးဝ မ run');
    assert.equal(warns.length, 1, 'warn ကို တစ်မိနစ်လျှင် ၁ ကြိမ်သာ');
    assert.match(warns[0], /sched-lock/);
  });

  test('SCHED_LOCK_FAIL=run ⇒ ချိတ်မရလျှင်ပင် run (ယခု အပြုအမူ ပြန်)', async () => {
    const clock = fakeClock();
    const { warns, log } = quietLog();
    const lock = createSchedulerLock({
      getRedis: async () => { throw new Error('ECONNREFUSED'); },
      now: clock.now,
      log,
      env: { SCHED_LOCK_FAIL: 'run' },
      instanceId: 'inst-a',
    });
    let ran = 0;
    const r = await lock.withLeader('alert', 60_000, async () => { ran++; });
    assert.equal(r.ran, true);
    assert.equal(r.backend, 'unavailable-run');
    assert.equal(ran, 1);
    assert.equal(lock.failMode, 'run');
    assert.match(warns[0], /SCHED_LOCK_FAIL=run/);
  });

  test('SET ကိုယ်တိုင် ကျလျှင် skip · release ကျလျှင် crash မ ဖြစ်', async () => {
    const clock = fakeClock();
    const redis = new FakeRedis(clock);
    const { warns, log } = quietLog();
    const lock = createSchedulerLock({
      getRedis: async () => redis,
      now: clock.now,
      log,
      env: {},
      instanceId: 'inst-a',
    });
    redis.down = true;
    const r = await lock.withLeader('alert', 60_000, async () => {});
    assert.equal(r.ran, false);
    assert.equal(r.skipped, 'error');
    assert.equal(await lock.release('alert', 'tok'), false);
    assert.equal(await lock.renew('alert', 'tok', 5_000), false);
    assert.ok(warns.length >= 1);
  });

  test('memory mode တွင် release/renew — token တိုက်သည်', async () => {
    const clock = fakeClock();
    const lock = createSchedulerLock({ env: {}, now: clock.now, instanceId: 'solo' });
    const a = await lock.acquire('alert', 60_000);
    assert.equal(await lock.release('alert', 'other'), false);
    assert.equal(await lock.renew('alert', a.token, 1_000), true);
    assert.equal(await lock.release('alert', a.token), true);
  });
});
