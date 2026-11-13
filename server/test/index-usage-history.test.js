// 📊 index အသုံးပြုမှု snapshot နှိုင်းယှဉ်ခြင်း — ဒေတာ များလာချိန် “index မ သုံးရသေး”
// ကို ရှာနိုင်ရန် (2026-11-12)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { diffSnapshots, makeSnapshot, parseHistory } from '../src/lib/indexUsage.js';

const row = (idx, { scans = 0, rows = 100, prim = false, uniq = false } = {}) =>
  ({ tbl: 'properties', idx, scans, rows, size_b: 8192, prim, uniq });

describe('📊 index usage — snapshot နှိုင်းယှဉ်မှု', () => {
  it('makeSnapshot — နံပါတ်များ ကို နံပါတ်အဖြစ် သိမ်း (pg က string ပြန်လျှင်လည်း)', () => {
    const s = makeSnapshot([{ tbl: 't', idx: 'i', scans: '7', rows: '12', size_b: '4096', prim: true }], { at: 'now' });
    assert.deepEqual(s.indexes[0], { tbl: 't', idx: 'i', scans: 7, rows: 12, size_b: 4096, prim: true, uniq: false });
    assert.equal(s.at, 'now');
  });

  it('မှတ်တမ်း မ ရှိလျှင် baseline — နှိုင်းယှဉ်မှု မ လုပ် · error မ ဖြစ်', () => {
    assert.equal(diffSnapshots(null, makeSnapshot([row('a')])).baseline, true);
    assert.equal(diffSnapshots({ indexes: [] }, null).baseline, true);
  });

  it('row တိုးလာပြီး scan မ တိုးသည့် index ကို growingUnused ဟု မှတ်', () => {
    const prev = makeSnapshot([row('idx_a'), row('idx_b', { scans: 5 })]);
    const cur = makeSnapshot([row('idx_a', { rows: 5000 }), row('idx_b', { scans: 9, rows: 5000 })]);
    const d = diffSnapshots(prev, cur, { minRowGrowth: 1000 });
    assert.deepEqual(d.growingUnused.map((r) => r.key), ['properties.idx_a']);
    assert.equal(d.indexes.find((r) => r.key === 'properties.idx_b').dScans, 4);
  });

  it('row တိုးမှု နည်းလျှင် / primary · unique ဖြစ်လျှင် flag မ တပ်', () => {
    const prev = makeSnapshot([row('p', { prim: true }), row('u', { uniq: true }), row('x')]);
    const cur = makeSnapshot([row('p', { prim: true, rows: 9000 }), row('u', { uniq: true, rows: 9000 }), row('x', { rows: 120 })]);
    assert.deepEqual(diffSnapshots(prev, cur, { minRowGrowth: 1000 }).growingUnused, []);
  });

  it('server restart (counter အနုတ်) → dScans null · reset · flag မ တပ်', () => {
    const prev = makeSnapshot([row('i', { scans: 50, rows: 100 })]);
    const cur = makeSnapshot([row('i', { scans: 2, rows: 5000 })]);
    const d = diffSnapshots(prev, cur, { minRowGrowth: 1000 });
    assert.equal(d.indexes[0].reset, true);
    assert.equal(d.indexes[0].dScans, null);
    assert.deepEqual(d.growingUnused, []);
  });

  it('အသစ် ထည့်/ဖျက်လိုက်သည့် index များကို ခွဲပြ', () => {
    const prev = makeSnapshot([row('old')]);
    const cur = makeSnapshot([row('new')]);
    const d = diffSnapshots(prev, cur);
    assert.deepEqual(d.added, ['properties.new']);
    assert.deepEqual(d.removed, ['properties.old']);
  });

  it('parseHistory — JSONL ဖတ် · မမှန်သော လိုင်း ကျော်', () => {
    const text = [
      JSON.stringify(makeSnapshot([row('a')])),
      'not json',
      '{"at":"x"}',
      JSON.stringify(makeSnapshot([row('b')])),
    ].join('\n');
    const out = parseHistory(text);
    assert.equal(out.length, 2);
    assert.equal(out[1].indexes[0].idx, 'b');
  });
});

// 🚨 [dup] သတိပေးချက် စာသား (2026-11-12)
import { alertText, dupsOf } from '../src/lib/indexUsage.js';

describe('🚨 index alert — [dup] သတိပေးချက်', () => {
  it('dupsOf — [dup] ရှိသည့် index များသာ · ဖုံးထားသူ/အရွယ် ပါ', () => {
    const rows = [
      { tbl: 'properties', idx: 'idx_a', dup: 'properties_pkey', size: '16 kB', rows: 10 },
      { tbl: 'properties', idx: 'idx_b', dup: null, size: '8 kB', rows: 10 },
    ];
    const out = dupsOf(rows);
    assert.equal(out.length, 1);
    assert.deepEqual(out[0], { key: 'properties.idx_a', covered_by: 'properties_pkey', size: '16 kB', rows: 10 });
    assert.deepEqual(dupsOf(null), []);
  });

  it('alertText — ခေါင်းစဉ် · dup · growingUnused · လမ်းညွှန် အားလုံး ပါ', () => {
    const text = alertText({
      dups: [{ key: 'properties.idx_a', covered_by: 'properties_pkey', size: '16 kB' }],
      growingUnused: [{ key: 'properties.idx_b', dRows: 5000 }],
      at: '2026-11-12T00:00:00.000Z',
      historyFile: '/tmp/h.jsonl',
    });
    assert.ok(text.includes('[dup] 1 ခု'));
    assert.ok(text.includes('properties.idx_a → properties_pkey'));
    assert.ok(text.includes('scan 0 — 1 ခု'));
    assert.ok(text.includes('idx_b (row +5000)'));
    assert.ok(text.includes('§၅.၁၁'));
    assert.ok(text.includes('/tmp/h.jsonl'));
  });

  it('alertText — dup မ ရှိလျှင် dup အပိုင်း မ ပါ', () => {
    const text = alertText({ dups: [], growingUnused: [], at: 'x' });
    assert.ok(!text.includes('[dup]'));
    assert.ok(!text.includes('scan 0 —'));
  });
});
