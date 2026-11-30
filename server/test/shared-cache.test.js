// ============================================================
//  sharedCache — Redis (multi-instance) + memory fallback
//
//  B4 (Scalability): cache သည် process တစ်ခုစီတွင် သီးခြားဖြစ်လျှင်
//  instance ၂ ခုတွင် “တစ်ခါပေါ် တစ်ခါမပေါ်” ဖြစ်သည်။ ဤ test က —
//  Redis ရှိလျှင် instance နှစ်ခု တူညီသော cache ကို မြင်ကြောင်း
//  နှင့် Redis ကျ/မရှိလျှင် memory ဖြင့် မ ရပ်ဘဲ ဆက်ကြောင်း စစ်သည်။
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSharedCache } from '../src/lib/sharedCache.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** ioredis ၏ ကျွန်တော် သုံးသည့် အစိတ်အပိုင်းများသာ ပါသော fake */
function fakeRedis() {
  const data = new Map(); // key -> { value, ttl }
  let broken = false;
  const boom = () => { if (broken) throw new Error('redis down'); };
  return {
    data,
    breakIt: () => { broken = true; },
    fixIt: () => { broken = false; },
    async get(k) { boom(); return data.has(k) ? data.get(k).value : null; },
    async set(k, v, ...rest) {
      boom();
      const i = rest.indexOf('PX');
      data.set(k, { value: String(v), ttl: i >= 0 ? Number(rest[i + 1]) : null });
      return 'OK';
    },
    async del(...keys) { boom(); let n = 0; for (const k of keys) if (data.delete(k)) n += 1; return n; },
    async unlink(...keys) { boom(); let n = 0; for (const k of keys) if (data.delete(k)) n += 1; return n; },
    async scan(_cursor, _match, pattern, _count) {
      boom();
      const re = new RegExp('^' + pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\*', '.*') + '$');
      return ['0', [...data.keys()].filter((k) => re.test(k))];
    },
  };
}

test('Redis မရှိ ⇒ memory cache ဖြင့် အလုပ်လုပ် · TTL ကုန်လျှင် miss', async () => {
  let clock = 1000;
  const c = createSharedCache({ ns: 't1', ttlMs: 30_000, getRedis: () => null, now: () => clock });
  assert.equal(await c.get('a'), null);
  await c.set('a', { n: 1 });
  assert.deepEqual(await c.get('a'), { n: 1 });
  clock += 30_001;
  assert.equal(await c.get('a'), null, 'TTL ကုန်ပြီးနောက် မ ပြန်ရ');
});

test('Redis ရှိ ⇒ instance ၂ ခု တူညီသော cache ကို မြင် (B4 ရည်ရွယ်ချက်)', async () => {
  const redis = fakeRedis();
  const getRedis = async () => redis;
  // instance A နှင့် B — module တစ်ခုတည်းကို ခေါ်သော်လည်း memory သီးခြား
  const a = createSharedCache({ ns: 'public:announcements', ttlMs: 30_000, getRedis });
  const b = createSharedCache({ ns: 'public:announcements', ttlMs: 30_000, getRedis });

  await a.set('/api/public/announcements', [{ id: 1, title: 'x' }]);
  assert.deepEqual(await b.get('/api/public/announcements'), [{ id: 1, title: 'x' }]);
  assert.ok(redis.data.has('cache:public:announcements:/api/public/announcements'));
  assert.equal(
    redis.data.get('cache:public:announcements:/api/public/announcements').ttl,
    30_000,
    'TTL ကို Redis PX ဖြင့် သတ်မှတ်ရမည် (process memory အပေါ် မမှီခိုရ)'
  );

  // invalidate (del) ကို A က လုပ်လျှင် B လည်း မ မြင်တော့
  await a.del('/api/public/announcements');
  assert.equal(await b.get('/api/public/announcements'), null);
});

test('Redis op error ⇒ memory ဖြင့် ဆက် (site မ ရပ် · ချက်ချင်း error မ ပစ်)', async () => {
  const redis = fakeRedis();
  redis.breakIt();
  const errs = [];
  const c = createSharedCache({
    ns: 't2',
    ttlMs: 10_000,
    getRedis: async () => redis,
    log: { error: (...a) => errs.push(a.join(' ')) },
  });
  await c.set('k', { v: 2 }); // Redis throw ⇒ catch
  assert.deepEqual(await c.get('k'), { v: 2 }, 'memory မှ ပြန်ရ');
  assert.equal(errs.length, 1, 'error ကို ၁ ကြိမ်သာ log');
});

test('clear() ⇒ ထို namespace ၏ key အားလုံးသာ ဖျက် (SCAN + UNLINK)', async () => {
  const redis = fakeRedis();
  const getRedis = async () => redis;
  const a = createSharedCache({ ns: 'public:knowledge', ttlMs: 60_000, getRedis });
  const other = createSharedCache({ ns: 'public:stats', ttlMs: 60_000, getRedis });
  await a.set('/k/1', [1]);
  await a.set('/k/2', [2]);
  await other.set('/s', [3]);

  const removed = await a.clear();
  assert.equal(removed, 2);
  assert.equal(await a.get('/k/1'), null);
  assert.deepEqual(await other.get('/s'), [3], 'အခြား namespace ကို မ ထိရ');
});

test('publicCache / ipBans သည် sharedCache ကို သုံးသည် (per-process Map သာ မ ဟုတ်)', () => {
  for (const f of ['publicCache.js', 'ipBans.js']) {
    const src = fs.readFileSync(path.join(__dirname, '../src/lib', f), 'utf8');
    assert.match(src, /createSharedCache/, `${f}: Redis-backed shared cache ကို သုံးရမည်`);
  }
});
