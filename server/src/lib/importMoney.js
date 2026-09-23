// ============================================================
//  Excel/CSV import — ငွေကြေးနှင့် ယူနစ် ဖြေရှင်းမှု (pure · DB မလို · test လွယ်)
// ------------------------------------------------------------
//  ဘာကြောင့် ဒီ module ရှိသလဲ —
//  Admin PropertyForm (လက်ဖြင့် ရိုက်သည့်အခါ) သည် **သိန်း** ဖြင့် ရိုက်သည်ကို ကျပ် (×100,000)
//  အဖြစ် ပြောင်းသိမ်းပြီး — 1 စတုရန်းပေ ဈေး (= ဈေး ÷ စတုရန်းပေ ဧရိယာ) ကို အလိုအလျောက်
//  တွက်ပေးသည်။ သို့သော် Excel import တွင် "ဈေးနှုန်း" ကော်လံကို ကျပ်ဟု တိုက်ရိုက် ယူသဖြင့်
//  ဇယားက သိန်းဖြင့် ရေးထားလျှင် —
//     · ဈေး = 2,250 (ကျပ်) — တကယ် 2,250 သိန်း = 225,000,000 ကျပ်
//     · 1sqft ဈေး = 2,250 ÷ 2,400 = 1 ကျပ် → ဖောင်တွင် "0.00 သိန်း" ပြသခဲ့သည်
//  ဟူသော ကွာဟမှု ဖြစ်ခဲ့သည် (Excel မှ သွင်းလျှင် 1sqft ဈေး မတွက်သလို ခံစားရသည်)။
//
//  ဤ module က ထို ကွာဟမှုကို ဖြေရှင်းသည် — **အလွှာ ၂ ခု**:
//   ① resolvePriceKyat — "ဈေးနှုန်း" ကော်လံကို သိန်း လား ကျပ် လား ဆုံးဖြတ်သည်
//      · price_lakh (သိန်း) ကော်လံ ဖြည့်ထားလျှင် — ထိုတန်ဖိုး × 100,000 (ရှိပြီးသား အပြုအမူ)
//      · မဟုတ်ဘဲ MMK တွင် ဈေးနှုန်း > 0 ပြီး 1 သိန်း (100,000 ကျပ်) အောက် ဖြစ်နေလျှင် —
//        ထို ကော်လံသည် **သိန်း** ဖြင့် ရေးထားသည် (ကျပ် 1 သိန်းအောက် အိမ်ခြံမြေ ဈေး မရှိနိုင်)
//        ⇒ ×100,000 ပြောင်း + `lakhDetected` ဖြင့် ဖော်ပြ (တိတ်တဆိတ် မပြောင်းရ)
//   ② resolvePerSqft — 1 စတုရန်းပေ ဈေး (DB တွင် ကျပ်) ကို ဆုံးဖြတ်သည်
//      · ကော်လံ မပါ → ဈေး ÷ (ဧရိယာ × ယူနစ် factor) — PropertyForm.autoPerSqft နှင့် တူညီ
//      · ကော်လံ ပါ & ထိုတန်ဖိုး × 100,000 သည် တွက်ချက်မှုနှင့် ကိုက် (၃% အတွင်း) → **သိန်း**
//        ကော်လံ ⇒ ×100,000 (ဥပမာ 0.94 → 94,000 ကျပ် = 0.94 သိန်း)
//      · ကော်လံ ပါ & ကျပ် အနေဖြင့် ဖြစ်နိုင်သည် (≥ 1,000 ကျပ်/sqft) → မူရင်းအတိုင်း အတိအကျ
//      · ကျန် (ကျပ် မဖြစ်နိုင် · တွက်ချက်မှုနှင့် မကိုက်) → တွက်ချက်မှုသာ အတည်
// ============================================================

/** 1 သိန်း = 100,000 ကျပ် */
export const KYAT_PER_LAKH = 100000;

/** 1 sqft = မည်မျှ sqft (ယူနစ် အလိုက်) */
export const SQFT_PER_UNIT = { sqft: 1, acres: 43560, sqm: 10.7639, perches: 272.25, hectares: 107639 };

/**
 * MMK တွင် 1 စတုရန်းပေ ဈေး ဤအောက် ဖြစ်နိုင်ခြေ မရှိ (1 သိန်း ÷ 100 = 1,000 ကျပ်) —
 * ဤအောက် တန်ဖိုးကို "ကျပ်" ဟု မယူဘဲ သိန်း (သို့) တွက်ချက်မှုသာ အတည်ပြုသည်။
 */
export const MIN_MMK_PER_SQFT = 1000;

/** '2,250' / 2250 / '' → 2250 / null (ကော်မာ ခံနိုင်) */
export function numOrNull(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = parseFloat(String(v).replace(/,/g, ''));
  return isNaN(n) ? null : n;
}

/** a နှင့် b သည် နှိုင်းရ အမှား tol အတွင်း တူညီသလား (b = 0 ဖြစ်လျှင် a = 0 လိုသည်) */
export function approxEqual(a, b, tol = 0.03) {
  if (a === null || b === null) return false;
  if (b === 0) return a === 0;
  return Math.abs(a - b) / Math.abs(b) <= tol;
}

/**
 * 1 စတုရန်းပေ ဈေး = ဈေး ÷ (ဧရိယာ × sqft factor) — **ကျပ်** အဖြစ် (DB နှင့် တူညီ)
 * PropertyForm.autoPerSqft နှင့် Social Post Import (lib/socialImport.js) တို့နှင့် တူညီသော တွက်နည်း။
 * ဈေး/ဧရိယာ မရှိ · ယူနစ် မသိ ဖြစ်လျှင် null (မှားသော ကိန်း မထည့်စေရ)
 */
export function perSqftOf(price, areaValue, areaUnit, normalizeUnit = (u) => u) {
  const p = numOrNull(price);
  const a = numOrNull(areaValue);
  if (p === null || a === null || p <= 0 || a <= 0) return null;
  const unit = String(areaUnit || 'acres').toLowerCase();
  const factor = SQFT_PER_UNIT[unit] ?? SQFT_PER_UNIT[normalizeUnit(areaUnit)];
  if (!factor) return null;
  return Math.round(p / (a * factor));
}

/**
 * ဈေးနှုန်း ကော်လံကို ကျပ် အဖြစ် ဖြေရှင်းသည်။
 * @returns {{ price: number|null, lakhDetected: boolean }}
 *   lakhDetected — ဤ row ၏ "ဈေးနှုန်း" ကော်လံကို သိန်းအဖြစ် ဖတ်ပြီး ×100,000 ပြောင်းခဲ့သည်
 */
export function resolvePriceKyat({ price, priceLakh, currency = 'MMK' } = {}) {
  const lakh = numOrNull(priceLakh);
  if (lakh !== null) {
    // ရှိပြီးသား အပြုအမူ — price_lakh ကို ဦးစားပေး (MMK အတွက်သာ ×100,000)
    return { price: (currency === 'MMK' || currency === '') ? lakh * KYAT_PER_LAKH : lakh, lakhDetected: false };
  }
  const p = numOrNull(price);
  if (p === null) return { price: null, lakhDetected: false };
  // MMK တွင် 1 သိန်းအောက် ဈေးနှုန်း မဖြစ်နိုင် ⇒ ကော်လံသည် သိန်းဖြင့် ရေးထားသည်
  if ((currency === 'MMK' || currency === '') && p > 0 && p < KYAT_PER_LAKH) {
    return { price: p * KYAT_PER_LAKH, lakhDetected: true };
  }
  return { price: p, lakhDetected: false };
}

/**
 * 1 စတုရန်းပေ ဈေး (ကျပ်) ကို ဆုံးဖြတ်သည် — ဇယားတွင် ကော်လံ ပါ/မပါ အလိုက်။
 * @param {number|string|null} explicit — ဇယားထဲက တန်ဖိုး (မပါလျှင် null)
 * @param {number|null} computed — resolvePerSqft မလုပ်မီ တွက်ထားသည့် ဈေး ÷ ဧရိယာ (ကျပ်/sqft)
 */
export function resolvePerSqft({ explicit = null, computed = null, currency = 'MMK' } = {}) {
  const x = numOrNull(explicit);
  const c = computed === null || computed === undefined ? null : numOrNull(computed);
  if (x === null) return c;
  // MMK မဟုတ်သော ငွေကြေး — တန်ဖိုးကို မူရင်းအတိုင်း အတိအကျ (ယူနစ်ပြောင်းလဲမှု မလုပ်)
  if (currency !== 'MMK' && currency !== '') return x;
  // ဇယား၏ တန်ဖိုး × 100,000 သည် တွက်ချက်မှုနှင့် ကိုက် ⇒ ကော်လံသည် သိန်း
  if (c !== null && approxEqual(x * KYAT_PER_LAKH, c)) return Math.round(x * KYAT_PER_LAKH);
  // ကျပ် အဖြစ် ဖြစ်နိုင်သော တန်ဖိုး ⇒ အတိအကျ လေးစား (ကော်လံ ပေးထားသည်က အတည်)
  if (x >= MIN_MMK_PER_SQFT) return x;
  // ကျပ် မဖြစ်နိုင် · တွက်ချက်မှုနှင့် မကိုက် ⇒ တွက်ချက်မှုသာ အတည် (မှားသော သေးငယ်သည့်
  // တန်ဖိုး ဒေတာထဲ မဝင်စေရ — မြန်မာ ဖောင်တွင် "0.00 သိန်း" ဖြစ်စေသည့် အဓိက အကြောင်းရင်း)
  // တွက်ချက်မှု မရနိုင်လျှင် (ဈေး/ဧရိယာ မရှိ) — ဇယား တန်ဖိုးကို မူရင်းအတိုင်း ချန်သည်
  return c !== null ? c : x;
}
