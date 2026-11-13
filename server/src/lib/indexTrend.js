// ============================================================
//  📊 Index အသုံးပြုမှု — admin panel အတွက် အစီရင်ခံ (snapshot ဖိုင်ဖတ် + နှိုင်းယှဉ်)
// ------------------------------------------------------------
//  `scripts/index-usage.mjs` ကို ဆာဗာပေါ်တွင် မ ပြေးဘဲ browser မှ ကြည့်နိုင်ရန် —
//  လက်ရှိ pg_stat_user_indexes ကို query ၍ သိမ်းထားသည့် history (JSONL) နှင့် နှိုင်းယှဉ်သည်။
//  ⚠ ဖတ်ရုံသာ — DB ကို မ ပြောင်း၊ history ဖိုင်ကိုလည်း မ ရေး။
// ============================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { diffSnapshots, makeSnapshot, markDuplicates, parseHistory } from './indexUsage.js';

/** index · ဇယား · scan · row · အရွယ် — script ၏ query အတိုင်း (ဖတ်ရုံ) */
export const INDEX_STATS_SQL = `
  SELECT c.relname AS tbl,
         i.relname AS idx,
         pg_get_expr(ix.indpred, ix.indrelid) AS predicate,
         ix.indisunique AS uniq,
         ix.indisprimary AS prim,
         ix.indnkeyatts AS nkey,
         COALESCE(s.idx_scan, 0) AS scans,
         COALESCE(s.idx_tup_read, 0) AS tuples_read,
         pg_relation_size(i.oid) AS size_b,
         pg_size_pretty(pg_relation_size(i.oid)) AS size,
         COALESCE(t.n_live_tup, 0)::bigint AS rows,
         COALESCE((SELECT array_agg(a.attname::text ORDER BY k.ord)
                     FROM unnest(string_to_array(ix.indkey::text, ' ')::int[]) WITH ORDINALITY AS k(attnum, ord)
                     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
                    WHERE k.ord <= ix.indnkeyatts), ARRAY[]::text[]) AS cols
    FROM pg_index ix
    JOIN pg_class i ON i.oid = ix.indexrelid
    JOIN pg_class c ON c.oid = ix.indrelid
    LEFT JOIN pg_stat_user_indexes s ON s.indexrelid = ix.indexrelid
    LEFT JOIN pg_stat_user_tables t ON t.relid = c.oid
   WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
   ORDER BY c.relname, i.relname`;

/**
 * history ဖိုင် ရှာမည့် နေရာများ (အစဉ်လိုက်) —
 * cron (root) က ရေးသည့် ဖိုင်ကို app (re-app user) က ဖတ်နိုင်ရန် `/var/lib/umtk` ကို ဦးစားပေးသည်။
 */
export function defaultHistoryPaths() {
  const home = os.homedir();
  const stateDir = process.env.XDG_STATE_HOME || path.join(home, '.local', 'state');
  return [
    process.env.UMTK_INDEX_HISTORY,
    '/var/lib/umtk/index-usage-history.jsonl',
    path.join(stateDir, 'umtk', 'index-usage-history.jsonl'),
  ].filter(Boolean);
}

/** ဖတ်နိုင်သည့် ပထမဆုံး history ဖိုင် → { snapshots, source } (မ ရလျှင် ဗလာ) */
export function readIndexHistory(paths = defaultHistoryPaths()) {
  for (const p of paths) {
    try {
      const text = fs.readFileSync(p, 'utf8');
      const snapshots = parseHistory(text);
      return { snapshots, source: p };
    } catch { /* မ ရှိ/မ ဖတ်နိုင် — နောက် ဖိုင် */ }
  }
  return { snapshots: [], source: null };
}

/**
 * admin panel အတွက် အစီရင်ခံ တည်ဆောက်သည် (pure — DB/FS မ လို)။
 * @param {Array<object>} rows INDEX_STATS_SQL ရလဒ်
 * @param {{ snapshots?:Array, source?:string|null, minRowGrowth?:number, bigRows?:number, now?:string }} opts
 */
export function buildIndexReport(rows, { snapshots = [], source = null, minRowGrowth = 100, bigRows = 1000, now } = {}) {
  const list = markDuplicates((rows || []).map((r) => ({
    ...r,
    scans: Number(r.scans) || 0,
    rows: Number(r.rows) || 0,
    size_b: Number(r.size_b) || 0,
  })));
  const snapshot = makeSnapshot(list, now ? { at: now } : {});
  const prev = snapshots.length ? snapshots[snapshots.length - 1] : null;
  const trend = diffSnapshots(prev, snapshot, { minRowGrowth });

  // ဇယား အလိုက် စုစည်း
  const byTable = new Map();
  for (const r of list) {
    if (!byTable.has(r.tbl)) byTable.set(r.tbl, []);
    byTable.get(r.tbl).push({
      idx: r.idx, scans: r.scans, rows: r.rows, size: r.size, size_b: r.size_b,
      cols: r.cols || [], predicate: r.predicate, prim: !!r.prim, uniq: !!r.uniq,
      dup: r.dup || null, unused: !!r.unused,
    });
  }
  const tables = [...byTable.entries()].map(([table, indexes]) => ({
    table,
    rows: indexes[0]?.rows || 0,
    size_b: indexes.reduce((n, i) => n + i.size_b, 0),
    indexes: indexes.sort((a, b) => b.scans - a.scans),
  })).sort((a, b) => b.size_b - a.size_b);

  const delta = new Map((trend.indexes || []).map((r) => [r.key, r]));
  const withDelta = tables.map((t) => ({
    ...t,
    indexes: t.indexes.map((i) => {
      const d = delta.get(`${t.table}.${i.idx}`);
      return { ...i, d_scans: d && !d.reset && !d.added ? d.dScans : null, d_rows: d && !d.added ? d.dRows : null };
    }),
  }));

  const scanned = (trend.indexes || []).filter((r) => (r.dScans || 0) > 0).length;
  return {
    at: snapshot.at,
    min_row_growth: minRowGrowth,
    big_rows: bigRows,
    summary: {
      tables: tables.length,
      indexes: list.length,
      total_size_b: list.reduce((n, r) => n + r.size_b, 0),
      dups: list.filter((r) => r.dup).length,
      unused_on_big: list.filter((r) => r.unused && !r.dup && r.rows >= bigRows).length,
      scanned,
      growing_unused: (trend.growingUnused || []).length,
    },
    tables: withDelta,
    trend: {
      baseline: !!trend.baseline,
      since: trend.since || null,
      top: (trend.indexes || [])
        .filter((r) => (r.dScans || 0) > 0)
        .sort((a, b) => b.dScans - a.dScans)
        .slice(0, 15)
        .map((r) => ({ key: r.key, d_scans: r.dScans, d_rows: r.dRows })),
      growing_unused: (trend.growingUnused || []).map((r) => ({
        key: r.key, d_rows: r.dRows, size_b: r.size_b, scans: r.scans,
      })),
      added: trend.added || [],
      removed: trend.removed || [],
    },
    history: {
      count: snapshots.length,
      earliest: snapshots.length ? snapshots[0].at : null,
      latest: prev ? prev.at : null,
      source,
    },
  };
}
