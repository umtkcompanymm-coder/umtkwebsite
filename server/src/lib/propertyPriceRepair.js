// ============================================================
//  💰 Excel မှ သွင်းခဲ့သော ဈေးနှုန်း / 1 စတုရန်းပေ ဈေး — ပြန်တွက်ရန် စီမံချက် (pure)
// ------------------------------------------------------------
//  အကြောင်းရင်း — ယခင် Excel import က "ဈေးနှုန်း" ကော်လံကို **ကျပ်** ဟု တိုက်ရိုက် ယူခဲ့သည်။
//  ဇယားက သိန်းဖြင့် ရေးထားလျှင် (ဥပမာ 2,250 = သိန်း 2,250) —
//     · `price` = 2,250 ကျပ် (တကယ် 225,000,000 ဖြစ်ရမည်) — 100,000 ဆ သေး
//     · `price_per_sqft` = 2,250 ÷ 2,400 = **1 ကျပ်** → ဖောင်တွင် "0.00 သိန်း" ပြသည်
//  ယခု import က ဤကွာဟမှုကို ဖြေရှင်းပြီး (`lib/importMoney.js`) — **ဟောင်း မှတ်တမ်းများ** ကို
//  ဤ module ၏ စီမံချက် အတိုင်း ပြန်တွက်နိုင်သည်။
//
//  စည်းမျဉ်း ၂ ခု (import/ဖောင် နှင့် တူညီ) —
//   ① `price-lakh` — MMK · `price` > 0 ဖြစ်ပြီး 1 သိန်း (100,000 ကျပ်) အောက် ⇒ ×100,000
//   ② `per-sqft`   — `price_per_sqft` ဗလာ ⇒ ဈေး ÷ (ဧရိယာ × ယူနစ်) ဖြင့် ဖည့် ·
//      တန်ဖိုး ရှိပြီး **1,000 ကျပ် (1 သိန်း÷100) အောက်** ⇒ တွက်ချက်မှုဖြင့် အစားထိုး
//      (1,000 ကျပ် အောက် 1sqft ဈေးသည် မြန်မာ့မြေဈေး မဖြစ်နိုင် — "0.94 ကျပ်" ကဲ့သို့
//       ဇယားကို သိန်းဟု မှတ်မိခြင်း ခံခဲ့သည့် အမှတ်အသား)
//
//  ⚠️ မထိသော အရာ —
//    · `rent_price` (လစဉ် ငှားဈေး 1 သိန်းအောက် ဖြစ်နိုင် — မှားယူနိုင်)
//    · `price_per_sqft` ≥ 1,000 ဖြစ်လျှင် ကိုယ်တိုင် ထည့်ထားသည့် တန်ဖိုးဟု လေးစားသည်
//      (တွက်ချက်မှုနှင့် အလွန်ကွာလျှင် `inconsistent` အဖြစ် **သတင်းပို့ရုံသာ** — အလိုအလျောက် မပြင်)
//    · MMK မဟုတ်သော ငွေကြေး (USD/THB/SGD) — လုံးဝ မထိ (skip)
//    · `updated_at` — မထိ (Last Update semantics မပျက်ရန်)
//    · ဈေးနှုန်း 10 သိန်းအောက် ဖြစ်နေလျှင် — ဈေး ကို မပြင်သလို **ထို ဈေးမှ ဆင်းသက်သည့် 1sqft ဈေး ကိုပါ
//      မတွက်ရ** (မှားသည့် အခြေခံမှ တန်ဖိုး ဆင်းသက်လျှင် နောက်တွင် ပြင်ရ ခက်သွားသည်) — သတင်းပို့ရုံ
// ============================================================
import { KYAT_PER_LAKH, MIN_MMK_PER_SQFT, numOrNull, perSqftOf } from './importMoney.js';

/** စည်းမျဉ်း အမည်များ (CLI `--rules=` အတွက်) */
export const RULES = ['price-lakh', 'per-sqft'];

/** per-sqft သည် တွက်ချက်မှုနှင့် ဤအချိုးထက် ပိုကွာလျှင် "ကွာဟသည်" ဟု မှတ်သည် */
const INCONSISTENT_RATIO = 3;
/** ဤသိန်းအောက် ဈေးနှုန်းကို "ကိုယ်တိုင် စစ်ရန်" အဖြစ် သတင်းပို့သည် (အလိုအလျောက် မပြင်) */
export const LOW_PRICE_LAKH = 10;

/**
 * Row တစ်ခုအတွက် ပြင်ဆင်ရန် စီမံချက်။ **DB ကို မထိ** — ရလဒ်ကို စစ်ပြီးမှ ရေးရန်။
 * @param {object} row — { id, code, title, price, currency, area_value, area_unit, price_per_sqft }
 * @param {{ rules?: string[] }} [opts]
 * @returns {{
 *   id: number, code: string, title: string, currency: string,
 *   skip: string|null, actions: string[],
 *   from: { price: number|null, price_per_sqft: number|null },
 *   to:   { price: number|null, price_per_sqft: number|null },
 *   computed: number|null, inconsistent: boolean, lowPrice: boolean, notes: string[],
 * }}
 */
export function planPropertyRepair(row, { rules = RULES } = {}) {
  const usePrice = rules.includes('price-lakh');
  const usePer = rules.includes('per-sqft');
  const currency = String(row?.currency || 'MMK').toUpperCase();
  const fromPrice = numOrNull(row?.price);
  const fromPer = numOrNull(row?.price_per_sqft);
  const plan = {
    id: row?.id ?? null,
    code: row?.code || '',
    title: row?.title || '',
    currency,
    skip: null,
    actions: [],
    from: { price: fromPrice, price_per_sqft: fromPer },
    to: { price: fromPrice, price_per_sqft: fromPer },
    computed: null,
    inconsistent: false,
    lowPrice: false,
    notes: [],
  };

  // အခြားငွေကြေး — သိန်း/ကျပ် စည်းမျဉ်း မသက်ဆိုင် (ဇယားက USD ဖြင့် ရေးထားလျှင်
  // 5,000 USD ကဲ့သို့ တန်ဖိုးကို ကျပ် 1 သိန်းအောက်ဟု မှား၍ ×100,000 လုပ်မိမည်)
  if (currency !== 'MMK') {
    plan.skip = 'non-mmk';
    return plan;
  }

  // ① ဈေးနှုန်း — သိန်းဖြင့် ရေးထားသည် (MMK · 1 သိန်းအောက်)
  if (usePrice && fromPrice !== null && fromPrice > 0 && fromPrice < KYAT_PER_LAKH) {
    plan.to.price = fromPrice * KYAT_PER_LAKH;
    plan.actions.push('price-lakh');
    plan.notes.push(`ဈေးနှုန်း ${fromPrice} သည် 1 သိန်းအောက် ⇒ သိန်းဖြင့် ရေးထားသည် (×100,000)`);
  }

  // 🔎 ဈေးနှုန်း အလွန်နည်း (10 သိန်းအောက်) — မြန်မာ့မြေဈေး အများစုတွင် မဖြစ်နိုင်
  // (လယ်မြေ/အလွန်သေးသည့် ကွက် ဖြစ်နိုင် — **အလိုအလျောက် မပြင်** · ကိုယ်တိုင် စစ်ရန်)
  // ဆိုလိုသည်မှာ ဇယားက 3,000 ဟု ရေးထားသည့် ဈေးကို 3,000 ကျပ် (0.03 သိန်း) ဟု သွင်းခဲ့သည့်
  // row သည် 1 သိန်းအောက် မဟုတ်တော့သဖြင့် စည်းမျဉ်း ① မမိ — ဤစာရင်းက ဖမ်းပေးသည်
  if (plan.to.price !== null && plan.to.price > 0 && plan.to.price < LOW_PRICE_LAKH * KYAT_PER_LAKH) {
    plan.lowPrice = true;
    // ⚠️ ဈေးကို မသိရသေးမီ ဆင်းသက်သည့် 1sqft ဈေး ကို **မရေးရ** — ဈေးကို လက်ဖြင့် ပြင်ပြီးမှ
    // ပြန် run လျှင် မှန်၍ အလိုအလျောက် တွက်ပေးမည် (မဟုတ်လျှင် မှားသည့် ဈေးမှ ဆင်းသက်သည့်
    // 1sqft ဈေး ≥ 1,000 ဖြစ်နေလျှင် နောက်တွင် "ကိုယ်တိုင် ထည့်ထားသည်" ဟု မှတ်၍ ထာဝရ မှားနေမည်)
    if (usePer) plan.notes.push('ဈေးနှုန်း 10 သိန်းအောက် ဖြစ်နေသဖြင့် 1sqft ဈေး မတွက်ရ — ဈေးနှုန်းကို အရင် စစ်ပါ');
  }

  // ② 1 စတုရန်းပေ ဈေး — ဈေး ÷ (ဧရိယာ × ယူနစ်)
  const computed = perSqftOf(plan.to.price, row?.area_value, row?.area_unit);
  plan.computed = computed;
  if (usePer && !plan.lowPrice) {
    if (computed === null) {
      if (fromPer === null || fromPer < MIN_MMK_PER_SQFT) {
        plan.notes.push('1sqft ဈေး တွက်မရ — ဧရိယာ/ယူနစ်/ဈေး လွတ်နေသည် (ကိုယ်တိုင် စစ်ပါ)');
      }
    } else if (fromPer === null) {
      plan.to.price_per_sqft = computed;
      plan.actions.push('per-sqft');
      plan.notes.push(`1sqft ဈေး ဗလာ ⇒ ${computed} ကျပ် (${(computed / KYAT_PER_LAKH).toFixed(2)} သိန်း)`);
    } else if (fromPer > 0 && fromPer < MIN_MMK_PER_SQFT && Math.round(fromPer) !== computed) {
      // "0.94 ကျပ်"/"1 ကျပ်" ကဲ့သို့ — ဇယားကို သိန်းဟု မှတ်မိခဲ့သည့် အမှတ်အသား
      plan.to.price_per_sqft = computed;
      plan.actions.push('per-sqft');
      plan.notes.push(`1sqft ဈေး ${fromPer} ကျပ် သည် မဖြစ်နိုင် ⇒ ${computed} ကျပ် (${(computed / KYAT_PER_LAKH).toFixed(2)} သိန်း)`);
    }
  }

  // 🔎 ဈေးနှုန်း အလွန်နည်း (10 သိန်းအောက်) — မြန်မာ့မြေဈေး အများစုတွင် မဖြစ်နိုင်
  // (လယ်မြေ/အလွန်သေးသည့် ကွက် ဖြစ်နိုင် — **အလိုအလျောက် မပြင်ပါ** · ကိုယ်တိုင် စစ်ရန်)
  // ဆိုလိုသည်မှာ ဇယားက 3,000 ဟု ရေးထားသည့် ဈေးကို 3,000 ကျပ် (0.03 သိန်း) ဟု သွင်းခဲ့သည့်
  // row သည် 1 သိန်းအောက် မဟုတ်တော့သဖဖြင့် စည်းမျဉ်း ① မမိ — ဤစာရင်းက ဖမ်းပေးသည်
  if (plan.to.price !== null && plan.to.price > 0 && plan.to.price < LOW_PRICE_LAKH * KYAT_PER_LAKH) plan.lowPrice = true;

  // 🔎 သတင်းပို့ရုံ — 1,000 ကျပ် အထက် ဖြစ်သော်လည်း တွက်ချက်မှုနှင့် ၃ ဆ ကျော် ကွာနေလျှင်
  // (ကျွန်ုပ်တို့ အစားထိုးမည့် row ကို ဤစာရင်းထဲ ထည့်ရန် မလို — အစားထိုးမည့် အကြောင်းရင်း ရှိပြီးသား)
  if (!plan.actions.includes('per-sqft') && !plan.lowPrice && computed !== null && computed > 0 && fromPer !== null && fromPer > 0) {
    const ratio = Math.max(fromPer / computed, computed / fromPer);
    if (ratio > INCONSISTENT_RATIO) plan.inconsistent = true;
  }

  return plan;
}

/**
 * ငွေကြေး တန်ဖိုး ၂ ခု ညီမျှသလား။
 * ⚠️ postgres `numeric` ကို **string** ("2700000000.00") အဖြစ် ပြန်သည်သဖြင့်
 * `String(a) === String(b)` နှိုင်းယှဉ်မှု မှားသည် (`2700000000` ≠ `2700000000.00`) —
 * `--restore` တွင် row အားလုံး "အခြားသူ ပြင်ထားသည်" ဟု ကျော်သွားစေခဲ့သည်။
 * @param {unknown} a @param {unknown} b
 */
export function sameMoney(a, b) {
  const blank = (v) => v === null || v === undefined || v === '';
  if (blank(a) || blank(b)) return blank(a) && blank(b);
  const na = Number(a);
  const nb = Number(b);
  if (!Number.isFinite(na) || !Number.isFinite(nb)) return String(a) === String(b);
  return Math.abs(na - nb) < 0.005; // numeric(…,2) ဒဿမ နှစ်ဆန်း အထိ
}

/** Row အားလုံး၏ စီမံချက်များမှ အနှစ်ချုပ် — CLI report အတွက် */
export function summarizePlan(plans) {
  const sum = {
    total: plans.length,
    changed: 0,
    priceLakh: 0,
    perSqft: 0,
    perSqftFilled: 0,
    perSqftFixed: 0,
    skipped: 0,
    inconsistent: 0,
    lowPrice: 0,
    notComputable: 0,
  };
  for (const p of plans) {
    if (p.skip) sum.skipped++;
    if (p.actions.length) sum.changed++;
    if (p.actions.includes('price-lakh')) sum.priceLakh++;
    if (p.actions.includes('per-sqft')) {
      sum.perSqft++;
      if (p.from.price_per_sqft === null) sum.perSqftFilled++;
      else sum.perSqftFixed++;
    }
    if (p.inconsistent) sum.inconsistent++;
    if (p.lowPrice) sum.lowPrice++;
    if (p.notes.some((n) => n.startsWith('1sqft ဈေး တွက်မရ'))) sum.notComputable++;
  }
  return sum;
}
