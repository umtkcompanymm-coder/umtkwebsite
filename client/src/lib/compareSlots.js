// ⚖️ Compare — “ကွက် (slot) ၄ ကွက်” မော်ဒယ်၏ pure logic
// ဒီဇိုင်း — docs/ADMIN-COMPARE-SWAP-UX.md (လမ်း ခ · စည်းမျဉ်း R1–R8)
//
// UI မပါသော helper များသာ — Properties page (admin) နှင့် public ComparePage
// နှစ်နေရာလုံး သုံးနိုင်သည်။ ကွက် အစဉ် = ဇယား column အစဉ် (R6) ဖြစ်လို့
// filter/sort မလုပ်ဘဲ အစဉ်အတိုင်း ပြန်ပေးသည်။
import { MAX_COMPARE } from './compareLimit.js';

// id များသည် number (DB) / string (URL query) ရောနိုင်သည် — String() ဖြင့် နှိုင်းယှဉ်သည်
const same = (a, b) => String(a) === String(b);

export const hasSlot = (list, id) => (list || []).some((x) => same(x, id));

export const isFull = (list) => (list || []).length >= MAX_COMPARE;

// နှိုင်းယှဉ်ရန် (Compare) နှင့် ပေါင်းစည်းရန် (Merge) နှစ်ခုလုံး အနည်းဆုံး ၂ ခု လိုသည် (R2)
export const canCompare = (list) => (list || []).length >= 2;

// ကွက် အလွတ် ရှိလျှင် ဖြည့်သည် — ပြည့်နေလျှင် error 'full' ဖြင့် ပြန်သည်။
// ⚠️ error ဖြစ်လျှင် UI က toast/hint ပြရမည် — “နှိပ်လိုက်တာ ဘာမှ မဖြစ်” မဖြစ်ရ (R5)
export function addSlot(list, id) {
  const cur = list || [];
  if (hasSlot(cur, id)) return { list: cur, changed: false, error: 'duplicate' };
  if (cur.length >= MAX_COMPARE) return { list: cur, changed: false, error: 'full' };
  return { list: [...cur, id], changed: true, error: '' };
}

// ကွက် တစ်ကွက် ဖယ်သည် — ကျန် ကွက်များ၏ အစဉ် မပြောင်း
export function removeSlot(list, id) {
  const cur = list || [];
  if (!hasSlot(cur, id)) return { list: cur, changed: false, error: 'missing' };
  return { list: cur.filter((x) => !same(x, id)), changed: true, error: '' };
}

// ကွက် တစ်ကွက်ကို id အသစ်ဖြင့် အစားထိုးသည် —
// ကွက် အစဉ် (column အစဉ်) မပြောင်း · array အလျား မပြောင်း (R6)
export function swapSlot(list, incomingId, outId) {
  const cur = list || [];
  if (hasSlot(cur, incomingId)) return { list: cur, changed: false, error: 'duplicate' };
  const i = cur.findIndex((x) => same(x, outId));
  if (i < 0) return { list: cur, changed: false, error: 'missing' };
  const next = cur.slice();
  next[i] = incomingId;
  return { list: next, changed: true, error: '' };
}

// server (`WHERE id = ANY(...)`) သည် row အစဉ် အာမမခံ — ရွေးထားသည့် ကွက် အစဉ်
// (= ဇယား column အစဉ်) အတိုင်း ပြန်စီပေးသည် (R6)။
// စာရင်း မတွေ့တော့လျှင် ကွက် အလွတ် column အဖြစ် ဆက် ထိန်းရန် makeMissing(id) ကို သုံးသည်
// (ဥပမာ UI က “စာရင်း မတွေ့ပါ” placeholder ထည့်ရန်)
export function orderSlots(items, ids, makeMissing = (id) => ({ id })) {
  const byId = new Map((items || []).map((p) => [String(p.id), p]));
  return (ids || []).map((id) => byId.get(String(id)) || makeMissing(id));
}
