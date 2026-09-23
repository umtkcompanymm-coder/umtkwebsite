// ============================================================
//  🌐 Data i18n fill — `npm run i18n:fill`
// ------------------------------------------------------------
//  `data/i18n-translations.json` (glossary) ကို ဖတ်ပြီး ဇယား တစ်ခုစီ၏ `i18n` JSONB ထဲ
//  EN/中文 ဘာသာပြန် ဖြည့်သည်။ **မြန်မာမူရင်း ကော်လံများ (title/description/…) ကို လုံးဝ မထိ။**
//
//  လုံခြုံရေး —
//    · default = **dry-run** (ဘာကိုမှ မ UPDATE) — `--apply` ဖြင့်သာ တကယ် ရေးသည်
//    · `--apply` လုပ်လျှင် ရေးမည့် row များ၏ **i18n အဟောင်း တန်ဖိုး** ကို
//      `data/i18n-backup-<timestamp>.json` ထဲ အရင် သိမ်းသည် (လိုအပ်လျှင် ပြန်ထည့်နိုင်)
//    · ရှိပြီးသား ဘာသာပြန် (en/zh) ကို မဖျက် — လွတ်နေသည့် အကွက်သာ ဖြည့်သည် (idempotent)
//    · Admin CRUD တောင်းခံမှုများတွင် `?lang=` မပါသဖြင့် admin ဖောင်သည် မြန်မာမူရင်း ကိုသာ ဖတ်သည် —
//      ဤ ဖည့်ခြင်းကြောင့် admin တည်းဖြတ်မှု ဘေးထွက်ဆိုးကျိုး မရှိ (website `?lang=` သာ ဘာသာပြန် မြင်)
//
//  Flags —
//    --apply          တကယ် ရေး (မပါလျှင် dry-run)
//    --table=name     ဇယား တစ်ခုတည်း
//    --json           machine-readable JSON
//    --no-backup      `--apply` နှင့်တွဲ — backup ဖိုင် မရေးရ
//
//  ⚠️ glossary ထဲ မရှိသေးသည့် မြန်မာစာ ရှိလျှင် "unmatched" အဖြစ် ပြသည် — ထို စာသားကို
//     `data/i18n-translations.json` ထဲ ထည့်ပြီး ပြန် run ပါ။ production DB တွင်လည်း ဤ script ကို
//     တူတူ run နိုင်သည် (id မဟုတ်ဘဲ **စာသား** ဖြင့် ကိုက်သဖြင့် ဇယား/DB အသီးသီး ပြန်သုံးနိုင်)။
// ============================================================
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { CANONICAL_SETTINGS, TRANSLATABLE } from '../src/lib/i18n.js';
import { planFills, summarizePlan, validateGlossary } from '../src/lib/i18nFill.js';

const DATA_DIR = path.join(import.meta.dirname, '..', 'data');
const GLOSSARY_FILE = path.join(DATA_DIR, 'i18n-translations.json');

const argv = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const hit = argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const eq = hit.indexOf('=');
  return eq < 0 ? true : hit.slice(eq + 1);
};
const APPLY = Boolean(flag('apply'));
const AS_JSON = Boolean(flag('json'));
const BACKUP = !flag('no-backup');
const ONLY = flag('table', null);

const glossary = JSON.parse(fs.readFileSync(GLOSSARY_FILE, 'utf8'));
const valid = validateGlossary(glossary);
if (!valid.ok) {
  console.error('❌ i18n-translations.json မမှန်ပါ —');
  for (const p of valid.problems.slice(0, 12)) console.error('   ·', p);
  if (valid.problems.length > 12) console.error(`   … စုစုပေါင်း ${valid.problems.length}`);
  process.exit(1);
}

const TABLES = Object.entries(TRANSLATABLE)
  .filter(([t]) => !ONLY || t === String(ONLY))
  .sort(([a], [b]) => a.localeCompare(b));

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: false });
await client.connect();

const report = { glossaryEntries: valid.entries, applied: APPLY, tables: [], backup: null };
const backup = {};

for (const [table, fields] of TABLES) {
  const exists = await client.query(`select to_regclass('public.${table}') is not null ok`);
  if (!exists.rows[0].ok) continue;
  const keyCol = table === 'settings' ? 'key' : 'id';
  const { rows: allRows } = await client.query(
    `select ${keyCol} as ref, i18n, ${fields.map((f) => `"${f}"`).join(', ')} from ${table}`,
  );
  // `dropdown_options` ကဲ့သို့ တန်ဖိုးသည် ဒေတာ key ဖြစ်သည့် settings — ဘာသာပြန် မ လိုပါ (i18n.js ကြည့်)
  const rows = table === 'settings' ? allRows.filter((r) => !CANONICAL_SETTINGS.has(String(r.ref))) : allRows;

  const plan = planFills(rows, fields, glossary, table);
  const summary = summarizePlan(plan);
  report.tables.push({ table, ...summary });

  if (APPLY) {
    for (const u of plan.updates) {
      if (BACKUP) {
        const prev = rows.find((r) => r.ref === u.ref)?.i18n ?? null;
        backup[`${table}:${u.ref}`] = prev;
      }
      await client.query(
        `update ${table} set i18n = $2::jsonb where ${keyCol} = $1`,
        [u.ref, JSON.stringify(u.i18n)],
      );
    }
  }

  if (!AS_JSON) {
    const label = APPLY ? 'ဖြည့်ပြီး' : 'ဖြည့်မည်';
    console.log(`  ${table.padEnd(14)} ${label}: row ${String(summary.rows).padStart(3)} · အကွက် ${String(summary.values).padStart(3)}`
      + `  (glossary မရှိသေး ${summary.unmatched})`);
    for (const u of plan.unmatched.slice(0, 3)) {
      console.log(`      ⚠️ ${u.field} #${u.ref}  ${JSON.stringify(u.value.slice(0, 46))}`);
    }
  }
}

if (APPLY && BACKUP && Object.keys(backup).length) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(DATA_DIR, `i18n-backup-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(backup, null, 2));
  report.backup = path.relative(process.cwd(), file);
}

await client.end();

const totals = report.tables.reduce(
  (a, t) => ({ rows: a.rows + t.rows, values: a.values + t.values, unmatched: a.unmatched + t.unmatched }),
  { rows: 0, values: 0, unmatched: 0 },
);

if (AS_JSON) {
  console.log(JSON.stringify({ ...report, totals }, null, 2));
} else {
  console.log(`\n${APPLY ? '✅ ဖြည့်ပြီးပါပြီ' : '🔎 dry-run (ဘာကိုမှ မ ပြောင်း) — တကယ် ရေးရန် --apply ထည့်ပါ'}`);
  console.log(`   row ${totals.rows} · ဘာသာပြန် အကွက် ${totals.values} · glossary မရှိသေး ${totals.unmatched}`);
  if (report.backup) console.log(`   backup (i18n အဟောင်း): ${report.backup}`);
  console.log('   မြန်မာမူရင်း ကော်လံများ မထိပါ · ရှိပြီးသား ဘာသာပြန် မဖျက်ပါ (idempotent)');
  console.log('   စစ်ရန်: npm run i18n:data\n');
}
