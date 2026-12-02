// ============================================================
//  🔁 Read replica router — unit test (DB မ လို · fake pool)
// ------------------------------------------------------------
//  စစ်သည် — ① replica မ ရှိလျှင် ယခင် အပြုအမူ အတိအကျ (primary သာ)
//  ② SELECT ⇒ replica · INSERT/UPDATE/DELETE ⇒ primary
//  ③ lock/ရေးမှု ပါ SELECT (`FOR UPDATE`) · data-modifying CTE · `/* primary */`
//     ⇒ primary (replica တွင် ရေးလို့ မ ရ / လက်ရှိ ဒေတာ လိုသည်)
//  ④ replica ကျ ⇒ **primary ဖြင့် ဆက်** (fail-open) + log ၁ ကြိမ်သာ (throttle)
//  ⑤ `q1` က ပထမဆုံး row · ⑥ db.js wiring (readQuery/readQ1/replicaPool · READ_REPLICA=0)
// ============================================================
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readRouteSource } from './routeSource.js';
import { fileURLToPath } from 'node:url';
import { createReadRouter, isReadOnlyStatement } from '../src/lib/readReplica.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, '..', 'src');

/** ခေါ်ခဲ့သည့် SQL များကို မှတ်သည့် fake pool */
function fakePool(name, { failWith = null, rows = [{ ok: true }] } = {}) {
  const calls = [];
  return {
    name,
    calls,
    async query(text, params) {
      calls.push({ text, params });
      if (failWith) throw failWith;
      return { rows, rowCount: rows.length };
    },
  };
}

describe('createReadRouter — replica မ ရှိလျှင် ယခင် အတိုင်း', () => {
  test('SELECT ပါ primary သို့ · mode = primary', async () => {
    const primary = fakePool('primary');
    const r = createReadRouter({ primary, replica: null });
    await r.query('SELECT 1 FROM properties LIMIT 1');
    assert.equal(primary.calls.length, 1);
    assert.equal(r.info.mode, 'primary');
  });
});

describe('createReadRouter — replica ရှိလျှင် ဖတ်မှု ခွဲခြား', () => {
  test('SELECT ⇒ replica', async () => {
    const primary = fakePool('primary');
    const replica = fakePool('replica');
    const r = createReadRouter({ primary, replica });
    await r.query('SELECT id FROM properties WHERE is_active = true LIMIT 10', [1]);
    assert.equal(replica.calls.length, 1);
    assert.equal(primary.calls.length, 0);
    assert.deepEqual(replica.calls[0].params, [1]);
    assert.equal(r.info.mode, 'replica');
    assert.equal(r.info.stats.read, 1);
  });

  test('ရေးမှု (INSERT/UPDATE/DELETE) ⇒ primary', async () => {
    const primary = fakePool('primary');
    const replica = fakePool('replica');
    const r = createReadRouter({ primary, replica });
    for (const sql of [
      "INSERT INTO properties (code) VALUES ('X') RETURNING id",
      'UPDATE properties SET price = 1 WHERE id = $1',
      'DELETE FROM properties WHERE id = $1',
      'WITH x AS (INSERT INTO activity_logs (action) VALUES ($1) RETURNING id) SELECT * FROM x',
      'SELECT * FROM properties WHERE id = $1 FOR UPDATE',
      'SELECT * FROM properties /* primary */ LIMIT 1',
    ]) {
      await r.query(sql);
    }
    assert.equal(replica.calls.length, 0, 'replica သို့ ရေးမှု မ ရောက်ရ');
    assert.equal(primary.calls.length, 6);
  });

  test('q1 — ပထမဆုံး row ကို replica မှ ပြန်', async () => {
    const primary = fakePool('primary');
    const replica = fakePool('replica', { rows: [{ id: 7 }, { id: 8 }] });
    const r = createReadRouter({ primary, replica });
    const row = await r.q1('SELECT id FROM properties ORDER BY id LIMIT 2');
    assert.deepEqual(row, { id: 7 });
  });
});

describe('createReadRouter — replica ကျလျှင် fail-open', () => {
  test('error ⇒ primary ဖြင့် ရလဒ် ပြန် · fallback ကိန်း တင်', async () => {
    const primary = fakePool('primary', { rows: [{ from: 'primary' }] });
    const replica = fakePool('replica', { failWith: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) });
    const logs = [];
    const r = createReadRouter({ primary, replica, log: (m) => logs.push(m) });
    const res = await r.query('SELECT id FROM properties LIMIT 1');
    assert.deepEqual(res.rows, [{ from: 'primary' }]);
    assert.equal(r.info.stats.fallback, 1);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /read-replica/);
  });

  test('log throttle — ၆၀ စက္ကန့်အတွင်း ၁ ကြိမ်သာ (နောက်ကျ ပြန် ထွက်)', async () => {
    const primary = fakePool('primary');
    const replica = fakePool('replica', { failWith: new Error('timeout') });
    const logs = [];
    let clock = 1_000_000;
    const r = createReadRouter({ primary, replica, log: (m) => logs.push(m), now: () => clock });
    await r.query('SELECT 1');
    await r.query('SELECT 2');
    assert.equal(logs.length, 1, 'throttle အတွင်း ထပ် မ log ရ');
    clock += 61_000;
    await r.query('SELECT 3');
    assert.equal(logs.length, 2);
    assert.equal(r.info.stats.fallback, 3);
  });
});

describe('isReadOnlyStatement — အမျိုးအစား ခွဲခြားမှု', () => {
  test('ဖတ်မှု သာ', () => {
    for (const sql of ['SELECT 1', '  select * from x', 'WITH a AS (SELECT 1) SELECT * FROM a', 'TABLE properties', 'VALUES (1)']) {
      assert.equal(isReadOnlyStatement(sql), true, sql);
    }
  });
  test('ရေးမှု / lock / အလွတ် ⇒ မ ဟုတ်', () => {
    for (const sql of ['', '  ', 'INSERT INTO x VALUES (1)', 'update x set a=1', 'SELECT * FROM x FOR SHARE', 'WITH d AS (DELETE FROM x RETURNING 1) SELECT * FROM d', 'EXPLAIN SELECT 1']) {
      assert.equal(isReadOnlyStatement(sql), false, sql);
    }
  });
});

describe('wiring — db.js · routes/public.js', () => {
  const db = fs.readFileSync(path.join(SRC, 'db.js'), 'utf8');
  // 🧩 R10 — `routes/public.js` → `routes/public/*.js` ⇒ ပေါင်းဖတ်သည်
  const pub = readRouteSource('public');

  test('db.js — replica pool + readQuery/readQ1/readReplicaInfo export', () => {
    assert.match(db, /DATABASE_REPLICA_URL/);
    assert.match(db, /export const replicaPool/);
    assert.match(db, /export const readQuery/);
    assert.match(db, /export const readQ1/);
    assert.match(db, /export const readReplicaInfo/);
    assert.match(db, /READ_REPLICA === '0'/, 'rollback switch ရှိရမည်');
    assert.match(db, /createReadRouter\(\{ primary: pool, replica: replicaPool \}\)/);
  });

  test('public.js — cache ရှိသော ဖတ်မှုများ readQuery သုံးသည် (write မ ဟုတ်)', () => {
    assert.match(pub, /import \{[^}]*readQuery[^}]*\} from '(?:\.\.\/)+db\.js'/);
    const uses = pub.match(/readQuery\(/g) || [];
    assert.ok(uses.length >= 4, `readQuery ခေါ်ချက် ${uses.length} ခု — အနည်းဆုံး ၄ လို`);
  });
});
