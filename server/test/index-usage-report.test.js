// 📊 admin panel — index trend အစီရင်ခံ (buildIndexReport · markDuplicates) — DB/FS မလို
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndexReport } from '../src/lib/indexTrend.js';
import { makeSnapshot, markDuplicates } from '../src/lib/indexUsage.js';

const row = (tbl, idx, { scans = 0, rows = 100, cols = ['id'], prim = false, uniq = false, size_b = 16384 } = {}) => ({
  tbl, idx, scans, rows, size_b, size: '16 kB', cols, predicate: null, prim, uniq, nkey: cols.length,
});

describe('📊 index trend report', () => {
  it('markDuplicates — ရှေ့ဆုံးကော်လံ ဖုံးထားသည့် index ကို dup · scan 0 ကို unused', () => {
    const rows = markDuplicates([
      row('properties', 'properties_pkey', { prim: true, cols: ['id'] }),
      row('properties', 'idx_a', { cols: ['status'], rows: 5000 }),
      row('properties', 'idx_a_extra', { cols: ['status', 'created_at'], rows: 5000 }),
    ]);
    const a = rows.find((r) => r.idx === 'idx_a');
    assert.equal(a.dup, 'idx_a_extra');
    assert.equal(a.flag, 'dup');
    const pkey = rows.find((r) => r.idx === 'properties_pkey');
    assert.equal(pkey.unused, false); // primary ကို unused မ မှတ်
  });

  it('buildIndexReport — summary · tables · trend (scan တိုးမှု · growing-unused)', () => {
    const prev = makeSnapshot([
      row('properties', 'idx_a', { scans: 10, rows: 100, cols: ['status'] }),
      row('properties', 'idx_b', { scans: 0, rows: 100, cols: ['township'] }),
      row('old', 'idx_old', { scans: 1, rows: 10, cols: ['x'] }),
    ], { at: '2026-11-01T00:00:00.000Z' });
    const cur = [
      row('properties', 'idx_a', { scans: 40, rows: 5000, cols: ['status'] }),
      row('properties', 'idx_b', { scans: 0, rows: 5000, cols: ['township'] }), // row တိုး · scan 0
    ];
    const rep = buildIndexReport(cur, { snapshots: [prev], source: '/tmp/h.jsonl', minRowGrowth: 1000, now: '2026-11-12T00:00:00.000Z' });
    assert.equal(rep.summary.tables, 1);
    assert.equal(rep.summary.indexes, 2);
    assert.equal(rep.summary.scanned, 1);
    assert.equal(rep.summary.growing_unused, 1);
    assert.equal(rep.trend.baseline, false);
    assert.equal(rep.trend.since, '2026-11-01T00:00:00.000Z');
    assert.deepEqual(rep.trend.top[0], { key: 'properties.idx_a', d_scans: 30, d_rows: 4900 });
    assert.deepEqual(rep.trend.growing_unused.map((g) => g.key), ['properties.idx_b']);
    assert.deepEqual(rep.trend.removed, ['old.idx_old']);
    assert.equal(rep.history.count, 1);
    assert.equal(rep.history.source, '/tmp/h.jsonl');
    const a = rep.tables[0].indexes.find((i) => i.idx === 'idx_a');
    assert.equal(a.d_scans, 30);
    assert.equal(a.d_rows, 4900);
  });

  it('buildIndexReport — history မ ရှိ → baseline · crash မ ဖြစ်', () => {
    const rep = buildIndexReport([row('t', 'i')], { snapshots: [], source: null });
    assert.equal(rep.trend.baseline, true);
    assert.deepEqual(rep.trend.top, []);
    assert.deepEqual(rep.trend.growing_unused, []);
    assert.equal(rep.history.count, 0);
    assert.equal(rep.summary.indexes, 1);
    assert.equal(buildIndexReport([], {}).summary.indexes, 0);
  });
});
