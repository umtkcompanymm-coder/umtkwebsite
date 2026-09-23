// ============================================================
//  🌐 DB data i18n audit — `npm run i18n:data`
// ------------------------------------------------------------
//  **ဒေတာ အလွှာ** (PostgreSQL) ၏ ဘာသာပြန် လွှမ်းခြုံမှုကို တိုင်းတာသည်။
//
//  UI ဘာသာပြန် (`client` → `npm run i18n:audit`) နှင့် **မတူ**သည့် အလွှာ —
//  ဇယား တစ်ခုစီ၏ မြန်မာမူရင်း ကော်လံများ (title/description …) နှင့် ယှဉ်တွဲနေသည့်
//  `i18n` JSONB (`{ en: {…}, zh: {…} }`) ထဲ ဘယ်နှစ်ခု ဖြည့်ပြီးလဲ ကို ရေတွက်သည်။
//
//  ⚠️ read-only — SELECT သာ (ဘာကိုမှ မ UPDATE)။
//  ⚠️ `?lang=` မပါလျှင် မြန်မာမူရင်း ပြသည်; ဘာသာပြန် မရှိလျှင် `zh → en → မြန်မာ`
//     fallback ဖြစ်သဖြင့် **en မရှိသည့် အကွက်** သည် 中文/English နှစ်မျိုးလုံးတွင်
//     မြန်မာစာ ပေါ်နေမည် (UI မဟုတ်၊ ဒေတာ ဖြစ်သဖြင့် `i18n:audit` က မဖမ်းနိုင်)။
//
//  Flags —
//    --json           machine-readable JSON
//    --table=name     ဇယား တစ်ခုတည်း (properties · settings · locations …)
//    --missing=N      လွတ်နေသည့် entry နမူနာ N ခု ပြရန် (default 0)
//    --strict         EN/中文 လွတ်ကျမှု ရှိလျှင် exit 1 (CI အတွက်)
//
//  ရေတွက်သည့် စည်းမျဉ်း — **မြန်မာစာ တကယ် ပါသည့် တန်ဖိုး** များသာ (setting အရောင် `#ef4444`၊
//  plan label `Free`၊ အင်္ဂလိပ်သာ ဒေတာ များကို "ဘာသာပြန် လိုသည်" ဟု မ မှတ်ပါ)။
// ============================================================
import 'dotenv/config';
import pg from 'pg';
import { CANONICAL_SETTINGS, TRANSLATABLE } from '../src/lib/i18n.js';

const argv = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const hit = argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const eq = hit.indexOf('=');
  return eq < 0 ? true : hit.slice(eq + 1);
};
const AS_JSON = Boolean(flag('json'));
const STRICT = Boolean(flag('strict'));
const SAMPLES = Number(flag('missing', 0)) || 0;
const ONLY = flag('table', null);

const TABLES = Object.entries(TRANSLATABLE)
  .filter(([t]) => !ONLY || t === String(ONLY))
  // `settings` က key/value (ဇယားတစ်ခုလုံး = row တစ်ခု), ကျန်များက row တစ်ခုစီ
  .sort(([a], [b]) => a.localeCompare(b));

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: false });
await client.connect();

/**
 * "တန်ဖိုး ရှိသည်" နှင့် "ဘာသာပြန် လိုသည်" — မြန်မာ (default ဘာသာ) မူရင်း အကွက်
 * ⚠️ မြန်မာစာ တကယ် ပါသည့် တန်ဖိုးများသာ ရေတွက်သည် — မဟုတ်လျှင် `#ef4444` (setting အရောင်),
 * `Free` (plan label), အင်္ဂလိပ်သာ ဖြစ်သည့် ဒေတာ များ အားလုံး "ဘာသာပြန် လိုသည်" ဟု
 * မှား၍ ပါလာမည် (false positive)။ မြန်မာမူရင်း ရှိမှသာ "မရှိလျှင် မြန်မာ ကျန်မည်" ဖြစ်သည်။
 */
const presence = (field) => `
  nullif(btrim(coalesce(${field}::text, '')), '') ~ '[က-႟]'`;

const auditTable = async (table, fields) => {
  const exists = await client.query(`select to_regclass('public.${table}') is not null ok`);
  if (!exists.rows[0].ok) return null;

  // `settings` — တန်ဖိုးသည် ဒေတာ key ဖြစ်သည့် (ဘာသာပြန် မလိုသော) keys ကို ချန်
  const skip = table === 'settings' ? [...CANONICAL_SETTINGS] : [];
  const scope = skip.length
    ? `where key not in (${skip.map((k) => `'${String(k).replace(/'/g, "''")}'`).join(', ')})`
    : '';

  const perField = [];
  for (const field of fields) {
    const { rows } = await client.query(`
      select count(*) filter (where ${presence(field)}) n,
             count(*) filter (where ${presence(field)}
               and nullif(btrim(coalesce(i18n->'en'->>'${field}', '')), '') is not null) en,
             count(*) filter (where ${presence(field)}
               and nullif(btrim(coalesce(i18n->'zh'->>'${field}', '')), '') is not null) zh
      from ${table} ${scope}`);
    const n = Number(rows[0].n);
    perField.push({ field, values: n, en: Number(rows[0].en), zh: Number(rows[0].zh), missingEn: n - Number(rows[0].en), missingZh: n - Number(rows[0].zh) });
  }
  const sum = (k) => perField.reduce((a, f) => a + f[k], 0);
  return {
    table,
    fields: perField,
    values: sum('values'),
    en: sum('en'),
    zh: sum('zh'),
    missingEn: sum('missingEn'),
    missingZh: sum('missingZh'),
  };
};

const results = [];
for (const [table, fields] of TABLES) {
  const r = await auditTable(table, fields);
  if (r) results.push(r);
}

const totals = results.reduce(
  (a, r) => ({
    values: a.values + r.values, en: a.en + r.en, zh: a.zh + r.zh,
    missingEn: a.missingEn + r.missingEn, missingZh: a.missingZh + r.missingZh,
  }),
  { values: 0, en: 0, zh: 0, missingEn: 0, missingZh: 0 },
);

let samples = [];
if (SAMPLES > 0) {
  for (const r of results) {
    const need = r.fields.filter((f) => f.missingEn || f.missingZh).slice(0, SAMPLES);
    for (const f of need) {
      const cols = r.table === 'settings' ? 'key' : 'id';
      const scopeAnd = r.table === 'settings' && CANONICAL_SETTINGS.size
        ? `key not in (${[...CANONICAL_SETTINGS].map((k) => `'${String(k).replace(/'/g, "''")}'`).join(', ')}) and `
        : '';
      const { rows } = await client.query(`
        select ${cols} as ref, left(${f.field}::text, 45) as value
        from ${r.table}
        where ${scopeAnd}${presence(f.field)}
          and (nullif(btrim(coalesce(i18n->'en'->>'${f.field}', '')), '') is null
            or nullif(btrim(coalesce(i18n->'zh'->>'${f.field}', '')), '') is null)
        order by ${cols} limit ${SAMPLES}`);
      for (const row of rows) samples.push({ table: r.table, field: f.field, ref: row.ref, value: row.value });
    }
    samples = samples.slice(0, SAMPLES * 6);
  }
}

await client.end();

if (AS_JSON) {
  console.log(JSON.stringify({ totals, tables: results, samples, canonicalSettings: [...CANONICAL_SETTINGS] }, null, 2));
} else {
  console.log('\n🌐 DB data i18n audit (read-only · ' + TABLES.length + ' ဇယား)\n');
  console.log('  ဇယား            my value   EN ✓   zh ✓   EN လွတ်   zh လွတ်');
  for (const r of results) {
    console.log(
      `  ${r.table.padEnd(14)}${String(r.values).padStart(6)}`
      + `${String(r.en).padStart(7)}${String(r.zh).padStart(7)}`
      + `${String(r.missingEn).padStart(10)}${String(r.missingZh).padStart(10)}`,
    );
  }
  console.log(
    `  ${'စုစုပေါင်း'.padEnd(14)}${String(totals.values).padStart(6)}`
    + `${String(totals.en).padStart(7)}${String(totals.zh).padStart(7)}`
    + `${String(totals.missingEn).padStart(10)}${String(totals.missingZh).padStart(10)}`,
  );
  if (samples.length) {
    console.log('\n  ⚠️ နမူနာ — EN/zh မရှိသေး (fallback က မြန်မာ ပြမည်):');
    for (const s of samples) console.log(`     ${s.table}.${s.field} #${s.ref}  ${JSON.stringify(s.value)}`);
  }
  if (CANONICAL_SETTINGS.size) {
    console.log(`\n  ⓘ ချန်ထားသည့် (canonical — တန်ဖိုးသည် ဒေတာ key, ပြသရန် စာသား မဟုတ်): ${[...CANONICAL_SETTINGS].join(' · ')}`);
    console.log('     ၎င်း၏ လက်ခံရာ စာသားများကို client (`Labels.jsx` · `labelMap`) က ဘာသာပြန်သည် — i18n ဖြည့်လျှင် အင်္ဂလိပ်စာ ဒေတာ ထဲ ရောက်မည်။');
    console.log('     ဖြည့်ရန်: Admin → စနစ်ဆက်တင် → Dropdown (ကော်လံ value အစား label ခွဲသည့် ဒီဇိုင်း လိုသည်)။');
  }
  console.log('\n  အဖြေ: ဒေတာ i18n ကို Admin ဖောင်များ၏ 🇲🇲/🇬🇧/🇨🇳 tab (TranslatableInput) သို့မဟုတ်');
  console.log('        PUT /api/<resource>/i18n ဖြင့် ဖြည့်သည် — မြန်မာမူရင်း ကော်လံများ မ ထိပါ။\n');
}

process.exit(STRICT && (totals.missingEn > 0 || totals.missingZh > 0) ? 1 : 0);
