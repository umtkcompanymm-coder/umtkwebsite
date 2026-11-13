#!/usr/bin/env node
// ============================================================
//  📊 Index အသုံးပြုမှု audit — "ဒေတာ များလာလျှင် index တွေ တကယ် သုံးလား" ကို ပြန်စစ်ရန်
// ------------------------------------------------------------
//  သုံးပုံ (server/ ထဲမှ) —
//    node scripts/index-usage.mjs                 # လူဖတ်ရ ဇယား
//    node scripts/index-usage.mjs --json          # စက်ဖတ်ရ JSON
//    node scripts/index-usage.mjs --fail-on-unused # row ≥ 1000 ဇယားတွင် scan 0 ပါလျှင် exit 1
//    node scripts/index-usage.mjs --save          # ယခု တိုင်းတာမှုကို မှတ်တမ်း (JSONL) ထဲ ထည့်
//    node scripts/index-usage.mjs --history <f>   # မှတ်တမ်း ဖိုင် အစားထိုး (ပုံသေ — ~/.local/state/umtk/index-usage-history.jsonl)
//    node scripts/index-usage.mjs --alert         # [dup] ပါလျှင် email/log ဖြင့် သတိပေး (+ exit 1)
//    node scripts/index-usage.mjs --alert-test    # သတိပေးချက် လမ်းကြောင်း စမ်း (DB မထိ · exit 0)
//    node scripts/index-usage.mjs --min-growth 500 # “row တိုးလား” ဟု သတ်မှတ်သည့် အနည်းဆုံး row တိုးမှု
//
//  ⏱ ဒေတာ များလာချိန် ပြန်စစ်ရန် — `npm run db:index-watch` (--save ပါ) ကို ရက်သတ္တပတ် တစ်ကြိမ် ပြေးပါ။
//  ယခင် snapshot နှင့် နှိုင်းယှဉ်၍ **row တိုးလာသော်လည်း scan 0** ဖြစ်နေသည့် index များကို ပြမည်။
//
//  ⚠ idx_scan = 0 ဆိုတာ “မလို” ဟု တိုက်ရိုက် မ ဆိုနိုင်ပါ — row နည်းလျှင် planner က
//    seq scan ကို အမြဲ ရွေးသည်။ ထို့ကြောင့် row ကို တွဲပြပြီး [dup] (အခြား index က ဖုံး)
//    ကို သီးခြား မှတ်သည်။ Index ဖျက်ခြင်း စည်းမျဉ်းကို docs/PROJECT-GUIDE.md §၅.၁၁ တွင် ကြည့်ပါ။
// ============================================================
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import { alertText, diffSnapshots, dupsOf, makeSnapshot, markDuplicates, parseHistory } from '../src/lib/indexUsage.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(HERE, '../.env') });

const ARGS = process.argv.slice(2);
const JSON_OUT = ARGS.includes('--json');
const FAIL_UNUSED = ARGS.includes('--fail-on-unused');
const BIG_ROWS = 1000; // ဒီ့အောက် row ဆိုလျှင် scan 0 သည် ပုံမှန်

const SQL = `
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

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('❌ DATABASE_URL မ တွေ့ပါ — server/.env ကို စစ်ပါ');
  process.exit(2);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
const { rows } = await client.query(SQL);
await client.end();
// ---------------- 📈 မှတ်တမ်း (history) — တစ်ကြိမ်ချင်း မ ကြည့်ဘဲ ကာလအလိုက် ပြောင်းလဲမှု သိရန် ----------------
const argOf = (flag, fallback) => {
  const i = ARGS.indexOf(flag);
  return i >= 0 && ARGS[i + 1] ? ARGS[i + 1] : fallback;
};
const SAVE = ARGS.includes('--save');
// ⚠ မှတ်တမ်းကို **deploy က မ ဖျက်သည့်** နေရာတွင် သိမ်းသည် — deploy က app folder ကို အစားထိုးသဖြင့်
// app ထဲ (data/) ထားလျှင် တင်တိုင်း ပျောက်မည်။ `UMTK_INDEX_HISTORY` (သို့) `--history <file>` ဖြင့် ပြောင်းနိုင်။
const DEFAULT_HISTORY = process.env.UMTK_INDEX_HISTORY || path.join(
  process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'),
  'umtk', 'index-usage-history.jsonl',
);
const HISTORY_PATH = path.resolve(process.env.UMTK_INDEX_HISTORY || argOf('--history', DEFAULT_HISTORY));
const MIN_GROWTH = Number(argOf('--min-growth', 100)) || 100;
const readHistory = () => {
  try { return parseHistory(fs.readFileSync(HISTORY_PATH, 'utf8')); } catch { return []; }
};
const history = readHistory();
const snapshot = makeSnapshot(rows);
const trend = diffSnapshots(history[history.length - 1] || null, snapshot, { minRowGrowth: MIN_GROWTH });
if (SAVE) {
  try {
    fs.mkdirSync(path.dirname(HISTORY_PATH), { recursive: true });
    fs.appendFileSync(HISTORY_PATH, JSON.stringify(snapshot) + String.fromCharCode(10));
  } catch (e) {
    console.error('⚠ မှတ်တမ်း မ သိမ်းနိုင်ပါ — ' + e.message);
  }
}


// [dup]/[unused] အမှတ်အသား — `lib/indexUsage.js` (admin panel API နှင့် အတူတူ)
markDuplicates(rows);

const byTable = new Map();
for (const r of rows) {
  if (!byTable.has(r.tbl)) byTable.set(r.tbl, []);
  byTable.get(r.tbl).push(r);
}

const bigUnused = rows.filter((r) => r.unused && !r.dup && r.rows >= BIG_ROWS);

// ---------------- 🚨 --alert — [dup] (သို့) row တိုးလာသော်လည်း scan 0 တွေ့လျှင် သတိပေး ----------------
//  ပို့ပုံ အစဉ် — email (settings: notify_email / smtp) → မ ရလျှင် log ဖိုင် + console (cron log ထဲ ကျန်)
const ALERT = ARGS.includes('--alert');
// 🧪 `--alert-test` — DB မထိဘဲ သတိပေးချက် လမ်းကြောင်း (email/log) အလုပ်လုပ်သလား စစ်ရန်
const ALERT_TEST = ARGS.includes('--alert-test');
const ALERT_LOG = path.join(path.dirname(HISTORY_PATH), 'index-usage-alerts.log');
let alertExit = 0;
if (ALERT || ALERT_TEST) {
  const dups = ALERT_TEST
    ? [{ key: 'demo.demo_idx', covered_by: 'demo.demo_pkey', size: '16 kB', rows: 0 }]
    : dupsOf(rows);
  const grew = ALERT_TEST
    ? [{ key: 'demo.demo_grew', dRows: 1234 }]
    : (trend.baseline ? [] : trend.growingUnused.map((r) => ({ key: r.key, dRows: r.dRows })));
  // 🔎 cron log တွင် ရှာလွယ်ရန် တစ်ကြိမ်တည်း တူညီသည့် အမှတ် အသား (2026-11-12 တောင်းဆိုချက် —
  //    "သတိပေးချက် တွေ့နိုင်အောင်") · `grep '\[ALERT\]' /var/log/realestate-index-usage.log`
  if (ALERT && !ALERT_TEST) {
    console.log('[ALERT] at=' + snapshot.at + ' dup=' + dups.length + ' growing-unused=' + grew.length
      + (grew.length ? ' keys=' + grew.map((r) => r.key + '(+' + r.dRows + ')').join(',') : ''));
  }
  if (dups.length || grew.length) {
    const text = alertText({ dups, growingUnused: grew, at: snapshot.at, historyFile: HISTORY_PATH });
    const subject = (ALERT_TEST ? '[UMTK][TEST] ' : '[UMTK] ') + 'index သတိပေးချက် — [dup] ' + dups.length + ' · scan 0 ' + grew.length;
    let delivered = 'log-only';
    try {
      const { getSmtpConfig, sendMail, escapeHtml } = await import('../src/lib/mail.js');
      const { query } = await import('../src/db.js');
      const cfg = await getSmtpConfig();
      if (cfg) {
        const rs = await query("SELECT key, value FROM settings WHERE key IN ('notify_email','smtp_user')");
        const map = Object.fromEntries((rs.rows || []).map((r) => [r.key, r.value]));
        const to = String(map.notify_email || '').trim() || cfg?.auth?.user || cfg?.fromEmail || '';
        if (to) {
          await sendMail(cfg, { to, subject, text, html: '<pre style="font:13px/1.6 ui-monospace,monospace">' + escapeHtml(text) + '</pre>' });
          delivered = 'email:' + to;
        }
      }
    } catch (e) {
      console.error('⚠ သတိပေးချက် email ပို့မရ — ' + e.message);
    }
    try {
      fs.mkdirSync(path.dirname(ALERT_LOG), { recursive: true });
      fs.appendFileSync(ALERT_LOG, JSON.stringify({ at: snapshot.at, dups, grew, delivered }) + String.fromCharCode(10));
    } catch { /* log မ ရေးနိုင်လည်း ဆက် */ }
    console.log('');
    console.log('🚨 သတိပေးချက် (' + delivered + ')');
    console.log(text);
    alertExit = ALERT_TEST ? 0 : (dups.length ? 1 : 0);
    try { const { pool } = await import('../src/db.js'); await pool.end(); } catch { /* pool မ ရှိ */ }
  }
}

if (JSON_OUT) {
  console.log(JSON.stringify({
    tables: [...byTable.entries()].map(([tbl, list]) => ({
      table: tbl, rows: Number(list[0].rows),
      indexes: list.map(({ tbl: _t, ...rest }) => ({ ...rest, rows: Number(rest.rows), size_b: Number(rest.size_b), scans: Number(rest.scans) })),
    })),
    unused_on_big_tables: bigUnused.map((r) => `${r.tbl}.${r.idx}`),
    threshold_rows: BIG_ROWS,
    snapshot_at: snapshot.at,
    history_file: HISTORY_PATH,
    trend,
  }, null, 2));
  process.exit((FAIL_UNUSED && bigUnused.length ? 1 : 0) || alertExit);
}

const totalB = rows.reduce((n, r) => n + Number(r.size_b), 0);
const mb = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} kB`);
console.log('📊 Index အသုံးပြုမှု (pg_stat_user_indexes · စုစုပေါင်း ပြန်စတင်ချိန်မှ စ၍)');
console.log(`   ဇယား ${byTable.size} ခု · index ${rows.length} ခု · စုစုပေါင်း ${mb(totalB)}`);

for (const [tbl, list] of byTable) {
  const nRows = Number(list[0].rows);
  const sizeB = list.reduce((n, r) => n + Number(r.size_b), 0);
  const note = nRows < BIG_ROWS ? ` · row < ${BIG_ROWS} ⇒ scan 0 က ပုံမှန်` : '';
  console.log(`\n── ${tbl} — row ${nRows} · index ${list.length} ခု · ${mb(sizeB)}${note}`);
  for (const r of list.sort((a, b) => Number(b.scans) - Number(a.scans))) {
    const kind = r.prim ? ' [pkey]' : r.uniq ? ' [unique]' : '';
    const tag = kind + (r.dup ? ` [dup → ${r.dup}]` : '')
      + (!r.dup && r.unused ? (nRows >= BIG_ROWS ? ' [⚠ မ သုံးရသေး]' : ' [scan 0]') : '');
    const cols = r.cols.join(', ') + (r.predicate ? ` WHERE ${r.predicate}` : '');
    console.log(`   ${String(r.scans).padStart(7)}  ${r.size.padStart(8)}  ${r.idx}${tag}`);
    console.log(`   ${' '.repeat(7)}  ${' '.repeat(8)}  └ ${cols}`);
  }
}

const dupCount = rows.filter((r) => r.dup).length;
// 📈 ယခင် မှတ်တမ်းနှင့် နှိုင်းယှဉ်ချက်
console.log(trend.baseline
  ? '📈 မှတ်တမ်း — ပထမ တိုင်းတာမှု (နှိုင်းယှဉ်ရန် ယခင် snapshot မ ရှိ)'
  : '📈 မှတ်တမ်း — ' + trend.since + ' မှ စ၍ (row တိုးမှု ≥ ' + MIN_GROWTH + ' ကို ကြည့်)');
if (!trend.baseline) {
  const used = trend.indexes.filter((r) => (r.dScans || 0) > 0).sort((a, b) => b.dScans - a.dScans);
  console.log('   ဤကာလအတွင်း သုံးခဲ့သည့် index ' + used.length + ' ခု');
  for (const r of used.slice(0, 10)) {
    console.log('   · ' + r.key + ' — scan +' + r.dScans + (r.dRows > 0 ? ' · row +' + r.dRows : ''));
  }
  if (trend.growingUnused.length) {
    console.log('   ⚠ row တိုးလာသော်လည်း scan 0 (' + trend.growingUnused.length + ' ခု) — ဖျက်ရန် စဉ်းစားပါ:');
    trend.growingUnused.forEach((r) => console.log('     · ' + r.key + ' (row +' + r.dRows + ' · ' + Math.round(r.size_b / 1024) + ' kB)'));
  } else {
    console.log('   ✓ row တိုးလာသော်လည်း scan 0 ဖြစ်နေသည့် index မ ရှိ');
  }
  if (trend.added.length) console.log('   အသစ် — ' + trend.added.join(', '));
  if (trend.removed.length) console.log('   ဖျက်ခံရ — ' + trend.removed.join(', '));
}
const relHistory = path.relative(process.cwd(), HISTORY_PATH);
console.log('   မှတ်တမ်း ဖိုင် — ' + (relHistory.startsWith('..') ? HISTORY_PATH : relHistory) + (SAVE ? '' : ' (သိမ်းရန် --save ထည့်ပါ)'));
console.log('');

console.log(`\nအနှစ်ချုပ် — ထပ်နေ [dup] ${dupCount} ခု · row ≥ ${BIG_ROWS} တွင် မ သုံးရသေး ${bigUnused.length} ခု`);
if (bigUnused.length) {
  console.log('   ဖျက်ခင် စစ်ရန် — docs/PROJECT-GUIDE.md §၅.၁၁ “index ဖျက်ခြင်း စည်းမျဉ်း”');
  bigUnused.forEach((r) => console.log(`   · ${r.tbl}.${r.idx} (row ${r.rows})`));
}
process.exit((FAIL_UNUSED && bigUnused.length ? 1 : 0) || alertExit);
