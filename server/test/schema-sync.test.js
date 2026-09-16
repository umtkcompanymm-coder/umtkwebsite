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

function contracts(sql) {
  const tables = [...sql.matchAll(/^CREATE TABLE IF NOT EXISTS\s+(\w+)/gm)].map((m) => m[1]);
  const indexes = [...sql.matchAll(/^CREATE\s+(?:UNIQUE\s+)?INDEX IF NOT EXISTS\s+(\w+)/gm)].map((m) => m[1]);
  const columns = [...sql.matchAll(/^ALTER TABLE\s+(\w+)\s+ADD COLUMN IF NOT EXISTS\s+(\w+)/gm)].map((m) => `${m[1]}.${m[2]}`);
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
});
