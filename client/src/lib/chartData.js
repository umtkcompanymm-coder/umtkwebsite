// ============================================================
//  📊 Chart data → number (pure · recharts မတိုင်မီ)
// ------------------------------------------------------------
//  ဘာကြောင့် လို — PostgreSQL NUMERIC column (ဥပမာ transactions.price)
//  ကို node-postgres က **string** ("18550000000") အဖြစ် ပြန်ပေးသည်။ recharts က
//  Y-axis `auto` domain တွက်ရာတွင် lodash max ဖြင့် နှိုင်းယှဉ်ရာ — string များကို
//  lexicographic (စာလုံးအလိုက်) နှိုင်းယှဉ်သဖြင့် "4000000000" > "18550000000" ဖြစ်ပြီး
//  axis က ဈေးအကြီးဆုံးလ (ဥပမာ 185,500 သိန်း) ကို domain မှ ချန်ထားခဲ့ —
//  “ငွေကြေးစီးဆင်းမှု graph မှာ ရောင်းရငွေ line ထောင်တက်သွားရင် မမြင်ရ” bug ဖြစ်သည်။
//  (server/src/db.js တွင် root fix — pg type parser — ပြုထားသော်လည်း ဤ client guard က
//   backend အဟောင်း/proxy ကြောင့် string ရောက်လာလျှင်ပင် chart မကျိုးစေရန် ခံထားသည်)
// ============================================================

/**
 * rows ထဲက keys များအတွက် string → number coercion (pure — input မပြောင်း)။
 *  · null/undefined/'' — ထိန်းထား (recharts က gap/null အဖြစ် ကိုယ်တိုင် ကိုင်တွယ်)
 *  · "18550000000" → 18550000000 (number)
 *  · NaN/Infinity (ဥပမာ "abc") — မူလတန်ဖိုးကို ထိုနေရာတွင် ထား (chart မပျက်စေရ)
 *  · rows မဟုတ်လျှင် [] ပြန်
 *
 * @param {Array<Record<string, unknown>>} rows — API မှ chart data rows
 * @param {string[]} keys — number ဖြစ်စေရမည့် column keys
 * @returns {Array<Record<string, unknown>>}
 */
export function toNumericRows(rows, keys) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    if (!row || typeof row !== 'object') return row;
    const next = { ...row };
    for (const k of keys || []) {
      const v = next[k];
      if (v === null || v === undefined || v === '') continue;
      const n = Number(v);
      if (Number.isFinite(n)) next[k] = n;
    }
    return next;
  });
}
