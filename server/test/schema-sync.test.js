// ============================================================
//  M-4 — Schema source sync guard
//  src/schema.sql ကို single schema source အဖြစ် သတ်မှတ်သည် —
//  boot/setup (ensureSetup) သည် 001 → 013 migration အစဉ်လိုက် apply သည် ·
//  tests ကမူ schema.sql ဖြင့် တည်ဆောက်သည်။
//  ထို့ကြောင့် schema.sql ရှိ တည်ဆောက်မှု statement တိုင်း (ဇယား · index ·
//  ADD COLUMN · RLS) သည် migration chain (001..NNN up.sql ပေါင်းစပ်) ထဲ
//  တစ်နေရာနေရာမှာ ရှိရမည် — မရှိလျှင် migration path ဖြင့် တည်ဆောက်သော
//  production DB တွင် ပျောက်နေမည် (tests က မဖမ်းနိုင်) — drift ဖြစ်ပါက fail။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = fs.readFileSync(path.join(__dirname, '../src/schema.sql'), 'utf8');

// migration chain — src/migrations/NNN_*/up.sql အားလုံး ပေါင်းစပ် (boot path တွင် အစဉ်လိုက် apply)
const MIGRATIONS_DIR = path.join(__dirname, '../src/migrations');
const MIGRATION_CHAIN = fs.readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
  .filter((e) => e.isDirectory() && /^\d{3}_/.test(e.name))
  .sort((a, b) => a.name.localeCompare(b.name))
  .map((e) => fs.readFileSync(path.join(MIGRATIONS_DIR, e.name, 'up.sql'), 'utf8'))
  .join('\n');

// ⚠️ `CREATE TABLE ... ( col TYPE, ... )` ထဲ **တိုက်ရိုက်** ထည့်ထားသော column များ —
// ယခင် contracts() သည် `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` ကိုသာ ဖတ်သဖြင့်
// ဇယား body ထဲ column အသစ် ထည့်လျှင် (ယခု သုံးသည့် ပုံစံ အဖြစ်များဆုံး) migration မပါဘဲ ကျော်သွားသည်။
// ထို column သည် tests (schema.sql) တွင် ရှိ၍ production (migration path) တွင် မ ရှိဘဲ 500 ဖြစ်မည်။
const CONSTRAINT_WORDS = new Set([
  'primary', 'foreign', 'unique', 'check', 'constraint', 'exclude', 'like', 'inherits',
  'partition', 'with', 'without', 'default', 'collate', 'deferrable', 'initially', 'table',
]);

/** `CREATE TABLE [IF NOT EXISTS] name ( body );` များမှ column အမည်များ ထုတ်ယူ */
function tableColumns(sql) {
  const out = {};
  const re = /CREATE TABLE\s+(?:IF NOT EXISTS\s+)?([A-Za-z_][\w]*)\s*\(([\s\S]*?)\n\);/g;
  for (const m of sql.matchAll(re)) {
    const table = m[1].toLowerCase();
    const body = m[2];
    const cols = [];
    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim();
      if (!line || line.startsWith('--') || line.startsWith('-')) continue;
      if (/^[(),]/.test(line)) continue; // sub-constraint / ဗလာ
      const tok = /^"?([A-Za-z_][\w]*)"?\s+([A-Za-z_][\w ()[\].,]*)/.exec(line);
      if (!tok) continue;
      const name = tok[1];
      if (CONSTRAINT_WORDS.has(name.toLowerCase())) continue;
      const type = tok[2].trim();
      // type မရှိလျှင် (ဥပမာ `foo,`) column မ ဟုတ်
      if (!type) continue;
      cols.push(name.toLowerCase());
    }
    out[table] = out[table] || [];
    for (const c of cols) if (!out[table].includes(c)) out[table].push(c);
  }
  return out;
}

/** `ALTER TABLE x ADD COLUMN IF NOT EXISTS y` များကို per-table column အဖြစ် ပေါင်း */
function alterColumns(sql) {
  const out = {};
  for (const m of sql.matchAll(/ALTER TABLE\s+(\w+)\s+ADD COLUMN\s+(?:IF NOT EXISTS\s+)?(\w+)/g)) {
    const t = m[1].toLowerCase();
    out[t] = out[t] || [];
    const c = m[2].toLowerCase();
    if (!out[t].includes(c)) out[t].push(c);
  }
  return out;
}

/** ဇယား တစ်ခုစီအတွက် body column + ALTER column ပေါင်းချုပ် */
function columnsOf(sql) {
  const body = tableColumns(sql);
  const alters = alterColumns(sql);
  const out = {};
  for (const t of new Set([...Object.keys(body), ...Object.keys(alters)])) {
    out[t] = [...new Set([...(body[t] || []), ...(alters[t] || [])])];
  }
  return out;
}

function contracts(sql) {
  const tables = [...sql.matchAll(/^CREATE TABLE IF NOT EXISTS\s+(\w+)/gm)].map((m) => m[1]);
  const indexes = [...sql.matchAll(/^CREATE\s+(?:UNIQUE\s+)?INDEX IF NOT EXISTS\s+(\w+)/gm)].map((m) => m[1]);
  // `IF NOT EXISTS` မပါသည့် ပုံစံကိုပါ ဖမ်း (migration ဖိုင်များတွင် နှစ်မျိုးလုံး ရှိ)
  const columns = [...sql.matchAll(/^ALTER TABLE\s+(\w+)\s+ADD COLUMN\s+(?:IF NOT EXISTS\s+)?(\w+)/gm)].map((m) => `${m[1]}.${m[2]}`);
  const rls = [...sql.matchAll(/^ALTER TABLE\s+(\w+)\s+ENABLE ROW LEVEL SECURITY/gm)].map((m) => m[1]);
  return { tables, indexes, columns, rls };
}

describe('M-4 — schema.sql ↔ migration chain sync (single schema source)', () => {
  const s = contracts(SCHEMA);
  const m = contracts(MIGRATION_CHAIN);

  it('every table in schema.sql exists in the migration chain', () => {
    const missing = s.tables.filter((t) => !m.tables.includes(t));
    assert.deepEqual(missing, [],
      `schema.sql ထဲက ဇယားများ migration တစ်ခုမှာမှ မဖန်တီးရ — boot DB (migration path) တွင် ပျောက်မည်: ${missing.join(', ')}`);
    assert.ok(s.tables.length >= 20, `schema.sql ဇယား အရေအတွက် မမှန် (${s.tables.length})`);
  });

  it('every index in schema.sql exists in the migration chain', () => {
    const missing = s.indexes.filter((x) => !m.indexes.includes(x));
    assert.deepEqual(missing, [],
      `schema.sql ထဲက index များ migration များတွင် မရှိ — boot DB မှာ index မရှိ → slow query: ${missing.join(', ')}`);
  });

  it('every ALTER TABLE ADD COLUMN in schema.sql exists in the migration chain', () => {
    const missing = s.columns.filter((c) => !m.columns.includes(c));
    assert.deepEqual(missing, [],
      `schema.sql ထဲက column များ migration များတွင် မရှိ — boot DB တွင် column ပျောက်မည်: ${missing.join(', ')}`);
  });

  it('every RLS-enabled table in schema.sql is RLS-enabled in the migration chain', () => {
    const missing = s.rls.filter((t) => !m.rls.includes(t));
    assert.deepEqual(missing, [],
      `schema.sql ထဲ RLS ဖွင့်ထားသော ဇယားများ migration များတွင် မဖွင့်ရသေး — boot DB လုံခြုံရေး အားနည်းမည်: ${missing.join(', ')}`);
  });

  it('fix instructions — drift တွေ့ပါက', () => {
    // documentation test — drift ဖြစ်ခဲ့လျှင် အောက်ပါအတိုင်း ပြင်ပါ:
    // 1) src/schema.sql ကို canonical အဖြစ် ပြင်
    // 2) ထို statement ကို migration အသစ် (src/migrations/NNN_name/up.sql) ထဲ ထည့် —
    //    ရှိပြီးသား DB များလည်း upgrade ရရန် (001 snapshot ပြင်ရုံဖြင့် ရှိပြီး DB များ မရ)
    // 3) 001_initial_schema/up.sql သည် fresh-DB snapshot — အလိုအလျောက် မနှိုင်ရ (runner မှ 001 ကို ရှိပြီးသား DB တွင် skip)
    assert.ok(SCHEMA.length > 1000 && MIGRATION_CHAIN.length > 1000, 'schema files present');
  });

  // ============================================================
  //  📊 Column-level parity — `CREATE TABLE` body ထဲ တိုက်ရိုက် ထည့်သည့် column ပါ စစ်
  //  (ယခင် test များသည် `ALTER TABLE ... ADD COLUMN` ကိုသာ ဖတ်သဖြင့်
  //   schema.sql ၏ CREATE TABLE body တွင် column အသစ် ထည့်လျှင် migration မပါဘဲ လွတ်သွားသည်)
  // ============================================================
  it('every column of every table in schema.sql (body + ALTER) exists in the migration chain', () => {
    const sc = columnsOf(SCHEMA);
    const mc = columnsOf(MIGRATION_CHAIN);
    const missing = [];
    for (const table of Object.keys(sc)) {
      if (!mc[table]) { missing.push(`${table}.*`); continue; }
      for (const col of sc[table]) if (!mc[table].includes(col)) missing.push(`${table}.${col}`);
    }
    assert.deepEqual(missing, [],
      'လက်ရှိ DB (migration path) တွင် ရောက်မည် မ ဟုတ်သော column များ — src/migrations/NNN_name/up.sql ထဲ `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` ဖြင့် ထည့်ပါ ' +
      '(schema.sql ကို ပြင်ရုံဖြင့် ရှိပြီးသား DB များ မ ရပါ): ' + missing.join(', '));
    // parser က တကယ် ဖတ်နိုင်ကြောင်း အာမခံ (regex ကျိုးလျှင် တိတ်တဆိတ် လွတ်မည်)
    const totalCols = Object.values(sc).reduce((n, cols) => n + cols.length, 0);
    assert.ok(Object.keys(sc).length >= 20, `ဇယား အရေအတွက် မမှန် (${Object.keys(sc).length})`);
    assert.ok(totalCols >= 200, `column အရေအတွက် မမှန် (${totalCols}) — parser ကျိုးနေနိုင်`);
    // concrete regression — otp_attempts (2026-11 ဖြစ်ရပ်: migration 040 ရှိရမည်)
    assert.ok((mc.users || []).includes('otp_attempts'), 'users.otp_attempts migration 040 မှာ ရှိရမည်');
  });

  it('parser — body-only column ကို တကယ် ဖမ်းနိုင်ကြောင်း (synthetic drift)', () => {
    const drift = [
      'CREATE TABLE IF NOT EXISTS users (',
      '  id SERIAL PRIMARY KEY,',
      '  username TEXT UNIQUE,',
      '  nickname TEXT NOT NULL DEFAULT \'\',',
      '  PRIMARY KEY (id),',
      '  FOREIGN KEY (id) REFERENCES x(id)',
      ');',
      '',
      'ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;',
      '',
    ].join('\n');
    const old = [
      'CREATE TABLE IF NOT EXISTS users (',
      '  id SERIAL PRIMARY KEY,',
      '  username TEXT UNIQUE',
      ');',
      '',
    ].join('\n');
    const sc = columnsOf(drift);
    assert.deepEqual(sc.users.sort(), ['id', 'nickname', 'phone', 'username'],
      'constraint လိုင်းများ (PRIMARY KEY/FOREIGN KEY) column အဖြစ် မ ရေတွက်ရ');
    const mc = columnsOf(old);
    const missing = sc.users.filter((c) => !mc.users.includes(c)).sort();
    assert.deepEqual(missing, ['nickname', 'phone'],
      'migration မပါသော column နှစ်ခုလုံး (body + ALTER) ကို ဖမ်းရမည်');

    // migration ထဲ ALTER ဖြင့် ရှိလျှင် ကျရမည် မ ဟုတ်
    const withAlter = old + 'ALTER TABLE users ADD COLUMN IF NOT EXISTS nickname TEXT;\nALTER TABLE users ADD COLUMN phone TEXT;\n';
    const mc2 = columnsOf(withAlter);
    assert.deepEqual(sc.users.filter((c) => !mc2.users.includes(c)), [],
      'ADD COLUMN (IF NOT EXISTS ပါ/မပါ နှစ်မျိုး) ကို လက်ခံရမည်');
  });
});
