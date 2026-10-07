// ⚠️ ဧရိယာ မကိုက်ညီမှု ရှာဖွေခြင်း — `dim_length × dim_width` (စတုရန်းပေ) နှင့်
// `area_value` (ရိုက်ထည့်ထားသော ယူနစ်အလိုက် — စတုရန်းပေ အဖြစ် ပြောင်း) ကို နှိုင်းယှဉ်သည်။
//
// ဤစည်းမျဉ်းသည် **server SQL filter** (server/src/routes/properties.js — AREA_MISMATCH_SQL) နှင့်
// တူညီရမည်။ ကိန်းဂဏန်း (43560 · 10.763910416709722 · 272.25 · 107639.10416709722 · 0.01 · 1)
// ကွဲသွားလျှင် server/test/area-display.test.js က ဖမ်းသည် (drift guard)။
//
// · တစ်ခုခု (dims/area/ယူနစ်) မရှိလျှင် → null — “မကိုက်ညီ” ဟု မမှတ် (စစ်၍ မရသဖြင့်)
// · ခွင့်လွှတ်မှု = အများဆုံး(စတုရန်းပေ ၁ ပေ, ၁%) — ဒဿမ round လုပ်ခြင်းကို အမှားဟု မမှတ်ရန်

// ယူနစ် ၁ ခု = စတုရန်းပေ မည်မျှ (repo ၏ area filter များနှင့် တူညီသော အချိုးများ)
export const AREA_UNIT_TO_SQFT = {
  acres: 43560,
  sqft: 1,
  sqm: 10.763910416709722, // 1 sqm = 43560/4046.8564224 sqft
  perches: 272.25, // 160 perches = 1 acre
  hectares: 107639.10416709722, // 1 hectare = 10000 sqm
};

// ခွင့်လွှတ်မှု — ၁% (server SQL filter နှင့် တူညီရမည်)
export const AREA_MISMATCH_TOLERANCE = 0.01;
// အနည်းဆုံး ခွင့်လွှတ်မှု — ၁ စတုရန်းပေ (server SQL filter ၏ GREATEST(…, 1) နှင့် တူညီရမည်)
export const AREA_MISMATCH_MIN_SQFT = 1;

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * ဧရိယာ မကိုက်ညီမှုကို ပြန်သည် — မကိုက်ညီလျှင် အသေးစိတ်၊ မစစ်နိုင်/ကိုက်ညီလျှင် null။
 * @returns {{dimsSqft:number, areaSqft:number, diffSqft:number, pct:number, unit:string}|null}
 *   dimsSqft — dim_length × dim_width · areaSqft — area_value ကို စတုရန်းပေ ပြောင်းပြီး
 *   diffSqft — dimsSqft − areaSqft (အပေါင်း/အနုတ်) · pct — |diff| / dimsSqft × 100
 */
export function areaMismatch(p) {
  if (!p) return null;
  const l = num(p.dim_length);
  const w = num(p.dim_width);
  const a = num(p.area_value);
  if (!l || !w || !a) return null;
  const unit = String(p.area_unit || '').toLowerCase();
  const factor = AREA_UNIT_TO_SQFT[unit];
  if (!factor) return null; // ယူနစ် မသိ/မရှိ — မှန်မမှန် မစစ်နိုင် (မှား အဖြစ် မမှတ်)
  const dimsSqft = l * w;
  const areaSqft = a * factor;
  const diffSqft = dimsSqft - areaSqft;
  const limit = Math.max(dimsSqft * AREA_MISMATCH_TOLERANCE, AREA_MISMATCH_MIN_SQFT);
  if (Math.abs(diffSqft) <= limit) return null;
  return { dimsSqft, areaSqft, diffSqft, pct: (Math.abs(diffSqft) / dimsSqft) * 100, unit: p.area_unit };
}
