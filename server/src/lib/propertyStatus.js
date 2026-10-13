// ============================================================
//  🏷 property status (sold/rented) ↔ transaction ပြန်ညှိမှု (sync)
// ------------------------------------------------------------
//  ပြဿနာ (2026-10-12 · အသုံးပြုသူ တိုင်ချက်) —
//  transaction ကို **ပယ်ဖျက် (cancelled) · ပြင် (completed → pending/cancelled) ·
//  ဖျက် (delete)** လုပ်လျှင် property ၏ `status` ကို ပြန်စစ်မထားခဲ့သဖြင့်
//  “ရောင်းပြီး / ငှားပြီး” က **ကျန်ခဲ့သည်** — စာရင်းက Website တွင် မရောင်းနိုင်
//  သကဲ့သို့ ပြသနေသည် (create (POST) တွင်သာ sold/rented ပြောင်းခဲ့သည် —
//  update/delete တွင် ဘာမှ မလုပ်ခဲ့ပါ)။
//
//  ဤ module က transaction ပြောင်းလဲမှု တိုင်း (create · update · delete) နောက်တွင်
//  **property status ကို transaction များမှ ပြန်တွက်ပြီး ပြင်ပေး**သည် — ပြောင်းလဲမှုကို
//  `property_history` (ပြောင်းလဲမှတ်တမ်း) နှင့် activity log တွင် မှတ်ထားသဖြင့်
//  “ဘယ်အချိန် ဘာကြောင့် status ပြောင်းသွားသလဲ” ကို ခေါင်းစဉ် မှတ်တမ်းတွင် ဖတ်နိုင်သည်။
//
//  ✅ စည်းမျဉ်း (targetPropertyStatus)://  ① `completed` transaction ရှိလျှင် → နောက်ဆုံးတစ်ခု (deal_date/id) က ဆုံးဖြတ် —
//      kind='rent' → `rented` · ကျန် → `sold`
//   ①b လက်ရှိ status `withdrawn` (admin က ကိုယ်တိုင် ရုပ်သိမ်းထား) ဖြစ်လျှင် **မထိ** —
//      စာချုပ် ပြီးစီးခြင်းက လက်ရှိမှ တရားဝင် ပြန်မထုတ်ထားသည့် စာရင်းကို မဖုံးရ
//      (ယခင် create path က sold/rented ဖြင့် ဖုံးပစ်ခဲ့သည် — ရုပ်သိမ်းရသည့် အကြောင်းရင်း
//      (scam · တရားစွဲ · ပိုင်ရှင် တောင်းဆို) ပျောက်သွားတတ်သည်)
//   ② completed မရှိ → လက်ရှိ `sold`/`rented` ဖြစ်လျှင် `available` သို့ ပြန်
//      (ဒါက edge case — ပယ်ဖျက်/ဖျက်ပြီး ကျန်ခဲ့သည့် sold/rented)
//   ③ `withdrawn` (admin က ကိုယ်တိုင် ရုပ်သိမ်းထား) — completed ရှိ/မရှိ လုံး မထိ
//      (form မှသာ ပြောင်းနိုင် · transaction sync က မဖုံး)
//   ④ `allowRevert:false` (create path) — completed မရှိလျှင် ဘာမှ မပြောင်း
//      (ရောင်းထားပြီး ဆိုင်းငံ့ (pending) စာချုပ် အသစ် ထည့်သည့်အခါ status မပျက်စေရ)
// ============================================================
import { q1, query } from '../db.js';
import { recordPropertyChanges } from './history.js';
import { logActivity } from './audit.js';

/** transaction ၏ အခြေအနားလုံး တွက်ချက်မည့် field များသာ */
const TX_FIELDS = ['id', 'kind', 'status', 'deal_date'];

/**
 * transaction စာရင်းများမှ property ၏ target status ကို တွက်သည် (pure — DB မလို)။
 *
 * @param {string|null|undefined} currentStatus လက်ရှိ properties.status
 * @param {Array<{id?:number,kind?:string,status?:string,deal_date?:any}>} transactions
 * @param {{allowRevert?: boolean}} opts allowRevert=false ဖြစ်လျှင် ② ကို မလုပ် (create path)
 * @returns {{status: string, changed: boolean, reason: string}}
 */
export function targetPropertyStatus(currentStatus, transactions = [], opts = {}) {
  const allowRevert = opts.allowRevert !== false;
  const list = Array.isArray(transactions) ? transactions.filter(Boolean) : [];

  // ① completed များထဲမှ နောက်ဆုံးတစ်ခု — deal_date ကြီးလျှင် ဦးစားပေး၊ တူလျှင် id ကြီး
  const completed = list
    .filter((t) => t.status === 'completed')
    .sort((a, b) => {
      const da = a.deal_date ? String(a.deal_date).slice(0, 10) : '';
      const db = b.deal_date ? String(b.deal_date).slice(0, 10) : '';
      if (da !== db) return da < db ? 1 : -1;
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });

  if (completed.length) {
    // ①b — manual ရုပ်သိမ်းခြင်းကို transaction sync က မဖုံးပစ်ရ
    if (currentStatus === 'withdrawn') {
      return { status: currentStatus, changed: false, reason: 'withdrawn_manual' };
    }
    const last = completed[0];
    const derived = last.kind === 'rent' ? 'rented' : 'sold';
    return {
      status: derived,
      changed: derived !== (currentStatus || 'available'),
      reason: `transaction_completed:${last.kind || 'sale'}#tx${last.id ?? '?'}`,
    };
  }

  // ④ create path — completed မရှိလျှင် လက်ရှိ status ကို မထိ (pending စာချုပ် အသစ်က
  //    ရောင်းထားပြီး status ကို မဖျက်စေရ)
  if (!allowRevert) {
    return { status: currentStatus, changed: false, reason: 'no_completed_transaction' };
  }

  // ② ပယ်ဖျက်/ဖျက်ပြီး ကျန်ခဲ့သည့် sold/rented → available
  if (currentStatus === 'sold' || currentStatus === 'rented') {
    return { status: 'available', changed: true, reason: 'transaction_removed' };
  }

  // ③ withdrawn (manual) / available — မထိ
  return { status: currentStatus, changed: false, reason: 'unchanged' };
}

/**
 * property ၏ status ကို transaction များမှ ပြန်တွက်ပြီး ပြင်ပေးသည်။
 * ပြောင်းလျှင် property_history (field='status') + activity log တွင် မှတ်သည်။
 *
 * @param {number} propertyId
 * @param {{id?:number, username?:string}} user မှတ်တမ်းထဲ မှတ်မည့် user
 * @param {{allowRevert?: boolean, action?: string, transactionId?: number|null}} opts
 * @returns {Promise<null|{status:string, changed:boolean, reason:string, property:object}>}
 *          property မတွေ့လျှင် null
 */
export async function syncPropertyStatus(propertyId, user, opts = {}) {
  const id = Number(propertyId);
  if (!id) return null;

  const prop = await q1('SELECT * FROM properties WHERE id = $1', [id]);
  if (!prop) return null;

  const txs = (await query(
    `SELECT ${TX_FIELDS.join(', ')} FROM transactions WHERE property_id = $1`,
    [id],
  )).rows;

  const next = targetPropertyStatus(prop.status, txs, opts);
  if (!next.changed) return { ...next, property: prop };

  const row = await q1(
    'UPDATE properties SET status = $1, updated_at = now() WHERE id = $2 RETURNING *',
    [next.status, id],
  );
  // ပြောင်းလဲမှုမှတ်တမ်း (TRACKED_FIELDS ထဲ 'status' ပါ — ခေါင်းစဉ် tab တွင် ဖတ်နိုင်)
  await recordPropertyChanges(id, prop, row, user);
  await logActivity(user, opts.action || 'property_status_sync', 'property', id, {
    code: row.code,
    old_status: prop.status,
    new_status: row.status,
    reason: next.reason,
    transaction_id: opts.transactionId ?? null,
  });
  return { ...next, property: row };
}
