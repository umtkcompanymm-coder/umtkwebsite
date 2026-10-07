// ============================================================
//  💰 ကော်မရှင် တွက်ချက်မှု — ပမာဏ (ကျပ်) ↔ % (နှစ်လမ်းသွား · pure)
//
//  ပြဿနာ (2026-10-01): "အောက်က % နဲ့ ထည့်ရင် ကော်မရှင် ဂဏန်း ချိန်းသွားပေမဲ့
//  မှတ်တမ်းပြတာမှာ မချိန်းသွားဘူး" — ကော်မရှင် % သည် မည်သည့်နေရာမှ ပမာဏသို့
//  မတွက်ပေးခဲ့သဖြင့် သိမ်းထားသည့် ပမာဏနှင့် % သည် တစ်ခုနှင့်တစ်ခု မကိုက်ညီ ဖြစ်နေသည်
//  (ရောင်းငှားမှု တစ်ခုစီတွင် ၂ လုံး တစ်ပြိုင်နက် သိမ်းသည့် field နှစ်ခု ဖြစ်သည်)။
//
//  ဤနေရာတွင် တစ်နေရာတည်း တွက်၍ (pure function — စမ်းသပ်လွယ်) ဖောင်များ အားလုံး သုံးသည်။
//   · ပမာဏ (ကျပ်) = ဈေးနှုန်း (ကျပ်) × % ÷ 100
//   · % = ပမာဏ ÷ ဈေးနှုန်း × 100 (ဒသမ ၂ နေရာ အထိ)
//
//  ⚠️ ဈေးနှုန်း/တန်ဖိုး မမှန်လျှင် (0 · ဗလာ · စာသား) null ပြန်သည် — ဖောင်က
//  ထိုအခါ လက်ရှိ ဂဏန်းကို မထိ (အသုံးပြုသူ ရိုက်ထားသည့် တန်ဖိုး ပျောက်မသွားရ)။
// ============================================================

/** ဂဏန်း အဖြစ် ဖတ် — မမှန်လျှင် null */
export function toNum(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/**
 * % → ကော်မရှင် ပမာဏ (ကျပ် · ကိန်းပြည့်)
 * @returns {number|null} တွက်လို့ မရလျှင် null
 */
export function commissionFromPct(price, pct) {
  const p = toNum(price);
  const r = toNum(pct);
  if (p === null || r === null || p <= 0) return null;
  return Math.round((p * r) / 100);
}

/**
 * ကော်မရှင် ပမာဏ (ကျပ်) → % (ဒသမ ၂ နေရာ အထိ · string — input ထဲ တိုက်ရိုက် ထည့်ရန်)
 * @returns {string|null} တွက်လို့ မရလျှင် null
 */
export function pctFromCommission(price, amount) {
  const p = toNum(price);
  const a = toNum(amount);
  if (p === null || a === null || p <= 0) return null;
  const v = Math.round((a / p) * 10000) / 100; // ဒသမ ၂ နေရာ
  return String(v);
}

/**
 * ကော်မရှင် တန်ဖိုးများ ကိုက်ညီ/မညီ (သတိပေးစာ ပြရန်) — % ရှိပြီး ပမာဏ မကိုက်လျှင် true
 * (ရိုက်နေဆဲ/ဖောင် အဟောင်း — တွက်ပြီးသား မဟုတ်သေးသည့် အခြေအနေများအတွက် ခွင့်လွှတ်စရာမလို)
 */
export function commissionMismatch(price, amount, pct) {
  const p = toNum(price);
  const a = toNum(amount);
  const r = toNum(pct);
  if (p === null || a === null || r === null || p <= 0 || r <= 0) return false;
  const want = commissionFromPct(p, r);
  if (want === null) return false;
  // ၁ ကျပ် အောက် ကွာဟမှု (rounding) ကို လက်ခံသည်
  return Math.abs(want - a) >= 1;
}
