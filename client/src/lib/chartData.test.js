// ============================================================
//  📊 Chart data → number — lib/chartData.test.js
// ------------------------------------------------------------
//  ဘာကာလဲ — PostgreSQL NUMERIC (SUM ဈေးနှုန်းများ) ကို node-pg က string အဖြစ်
//  ပြန်ပေးသဖြင့် recharts Y-axis `auto` domain (lodash max — lexicographic
//  နှိုင်းယှဉ်မှု) က ဈေးကြီးသော လ ကို domain မှ ချန်ထားခဲ့ — “ငွေကြေးစီးဆင်းမှု
//  graph မှာ ရောင်းရငွေ line ထောင်တက်သွားရင် မမြင်ရ” bug (Reports page)။
//  ဤ test က ထို bug အတိအကျ ပြန်မဖြစ်အောင် guard ထားသည် —
//   ① string “18550000000” → number 18550000000 (lexicographic max မှားစေရန်)
//   ② null/undefined/'' = gap — ထိန်းထား (recharts null အဖြစ် ကိုင်တွယ်)
//   ③ NaN string (“abc”) — မူလတန်ဖိုး ထား (chart မပျက်စေရ)
//   ④ input row ကို mutate မလုပ် · non-array → []
//   ⑤ listed key မဟုတ်သည် (period/category) ကို မထိ
//  Wiring guard — Charts.jsx `AreaTimeChart` က `toNumericRows` သုံးကြောင်း စစ်
// ============================================================
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { toNumericRows } from './chartData.js';

const LIB = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(LIB, '..');
const src = (p) => readFileSync(path.join(SRC, p), 'utf8');

describe('toNumericRows — string → number coercion (chart Y-axis bug guard)', () => {
  it('① numeric string ကို number ပြောင်းသည် (lexicographic max bug အတွက်)', () => {
    const rows = toNumericRows(
      [
        { period: '2026-09', sale_amount: '4000000000' },
        { period: '2026-10', sale_amount: '18550000000' },
      ],
      ['sale_amount'],
    );
    expect(rows[0].sale_amount).toBe(4000000000);
    expect(rows[1].sale_amount).toBe(18550000000);
    expect(typeof rows[1].sale_amount).toBe('number');
    // lodash max က string ဖြစ်လျှင် "4000000000" > "18550000000" ရွေး — number ဖြစ်လျှင် အမှန် max
    expect(Math.max(...rows.map((r) => r.sale_amount))).toBe(18550000000);
  });

  it('② null/undefined/empty-string (gap) ကို ထိန်းထားသည်', () => {
    const rows = toNumericRows(
      [{ period: '2026-09', sale_amount: null }, { period: '2026-10', sale_amount: '' }, { period: '2026-11', sale_amount: undefined }],
      ['sale_amount'],
    );
    expect(rows[0].sale_amount).toBeNull();
    expect(rows[1].sale_amount).toBe('');
    expect(rows[2].sale_amount).toBeUndefined();
  });

  it('③ NaN/Infinity string ကို မူလတန်ဖိုး ထားသည် (chart မပျက်စေရ)', () => {
    const rows = toNumericRows([{ p: 'x', v: 'abc' }, { p: 'y', v: 'Infinity' }], ['v']);
    expect(rows[0].v).toBe('abc');
    expect(rows[1].v).toBe('Infinity');
  });

  it('④ input ကို mutate မလုပ် · non-array → []', () => {
    const input = [{ period: '2026-10', sale_amount: '100' }];
    const out = toNumericRows(input, ['sale_amount']);
    expect(input[0].sale_amount).toBe('100'); // မူလ မပြောင်း
    expect(out).not.toBe(input);
    expect(toNumericRows(null, ['a'])).toEqual([]);
    expect(toNumericRows(undefined, ['a'])).toEqual([]);
  });

  it('⑤ keys ထဲမပါသော field (period/category/number value) ကို မထိ', () => {
    const rows = toNumericRows(
      [{ period: '2026-10', category: 'land', sale_amount: '18550000000', sale_count: 25 }],
      ['sale_amount'],
    );
    expect(rows[0].period).toBe('2026-10');
    expect(rows[0].category).toBe('land');
    expect(rows[0].sale_count).toBe(25);
    // number ဖြစ်ပြီးသားကိုလည်း number အဖြစ်သာ ထား
    expect(rows[0].sale_amount).toBe(18550000000);
  });
});

describe('Wiring — AreaTimeChart က toNumericRows သုံးသည် (string chart data guard)', () => {
  it('Charts.jsx ထဲက AreaTimeChart သည် series keys ဖြင့် toNumericRows ခေါ်သည်', () => {
    const code = src('components/Charts.jsx');
    expect(code).toContain("import { toNumericRows } from '../lib/chartData.js'");
    expect(code).toContain('const rows = toNumericRows(data, named.map((s) => s.key));');
    expect(code).toContain('<AreaChart data={rows}');
  });
});
