// ============================================================
// Property စာရင်း အသစ် ထည့်ခြင်း — dynamic column INSERT helper
// ------------------------------------------------------------
// ဤ logic သည် route ၃ ခုတွင် ထပ်နေခဲ့သည် (တူညီသော ၈ လိုင်း + တူညီသော SQL) —
//   · routes/properties.js  POST /            (admin create · created_by သာ)
//   · routes/agent.js       POST /properties  (agent portal create)
//   · routes/socialImport.js POST /create     (admin နှင့် agent — ၂ နေရာ)
// ထို့ကြောင့် တစ်နေရာတည်းသာ ထားသည် — SQL တစ်ခုပြင်လျှင် route အားလုံး လိုက်ပါသည်။
//
// ⚠️ Behaviour မပြောင်းစေရန် —
//   · column အစီအစဉ်သည် fields ၏ အစီအစဉ်အတိုင်း + created_by (နောက်ဆုံး) ·
//     ownerUserId ပေးလျှင် owner_user_id ကို နောက်ဆုံးတွင် ထပ်ထည့်သည် (မူလအတိုင်း)
//   · code မရှိလျှင် settings prefix (PR-0001) ကို **query တစ်ခုတည်း** ဖြင့် ဖြည့်သည်
//     (getCodePrefix query ပို မခေါ်ရ — မူလ optimize ထားသည့်အတိုင်း ထိန်းထားသည်)
//   · autoCode: false — routes/properties.js POST သည် code ကို updated_at နှင့်
//     SQL တစ်ကြောင်းတည်းတွင် ပေါင်း update လုပ်သဖြင့် helper က UPDATE ထပ် မလုပ်ရ
//     (round-trip အရေအတွက် မူလအတိုင်း ကျန်သည်)
// ============================================================
import { q1 } from '../db.js';

/**
 * code prefix SQL အပိုင်း — paramIndex သည် row.id အတွက် placeholder နံပါတ် ($N)။
 * မူလတွင် route ၃ ခုတွင် တူညီသော SQL ကို စာသားလိုက် ထပ်ရေးထားခဲ့သည်။
 */
export function codeAssignSql(paramIndex) {
  // ⚠️ LPAD(string, 4, '0') သည် 4 လုံးထက် ရှည်သော id ကို ဖြတ်ပစ်သည် (ဥပမာ 300029 → '3000') →
  // နောက်တစ်ခု ထပ်ထည့်လျှင် code ထပ်နေသည် (properties_code_key unique violation · 500)
  // JS formatPropertyCode (padStart) နှင့် တူညီစေရန် CASE WHEN ... ELSE ... သုံးသည်
  return `code = COALESCE((SELECT NULLIF(BTRIM(value), '') FROM settings WHERE key = 'code_prefix'), 'PR') || '-' || (CASE WHEN length($${paramIndex}::text) >= 4 THEN $${paramIndex}::text ELSE LPAD($${paramIndex}::text, 4, '0') END)`;
}

/**
 * fields (column → value) မှ dynamic INSERT query တည်ဆောက်သည် (pure — DB မထိ)။
 * column အစီအစဉ် — [...fields, 'created_by'] (+ ownerUserId ရှိလျှင် 'owner_user_id')
 */
export function propertyInsertQuery(fields, { createdBy, ownerUserId = null }) {
  const keys = Object.keys(fields);
  const cols = [...keys, 'created_by'];
  const vals = [...keys.map((k) => fields[k]), createdBy];
  if (ownerUserId !== null) {
    cols.push('owner_user_id');
    vals.push(ownerUserId);
  }
  const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');
  return { sql: `INSERT INTO properties (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`, vals };
}

/** properties တစ်ခု ထည့်ပြီး code မရှိလျှင် auto code (PR-0001) ဖြည့်သည် → row ပြန်ပေးသည် */
export async function insertPropertyRow(fields, { createdBy, ownerUserId = null, autoCode = true } = {}) {
  const { sql, vals } = propertyInsertQuery(fields, { createdBy, ownerUserId });
  const row = await q1(sql, vals);
  if (autoCode && !row.code) {
    const upd = await q1(`UPDATE properties SET ${codeAssignSql(1)} WHERE id = $1 RETURNING code`, [row.id]);
    if (upd) row.code = upd.code;
  }
  return row;
}
