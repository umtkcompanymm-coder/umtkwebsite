// ============================================================
//  📐 ဧရိယာ ပြသမှု (PDF/Report/Export များ အတွက် shared helper)
//
//  ဖြစ်ခဲ့ဖူးသည့် အမှား (2026-10-01 တောင်းဆိုချက်):
//    PDF/Report ထုတ်ရာတွင် ဧရိယာကို 'sqft' (အင်္ဂလိပ် raw key) ဖြင့် ပြနေသည် —
//    စာရင်းသွင်းတုန်း ရွေးထားသည့် ယူနစ် (ဧက/စတုရန်းပေ/…) အတိုင်း မပြပါ။
//
//  စည်းမျဉ်း — **စာရင်းသွင်းတုန်း ထည့်ထားသည့် တန်ဖိုး + ယူနစ် အတိုင်းသာ ပြရမည်**
//  (ပြောင်းလဲတွက်ချက်ခြင်း မလုပ်ပါ — dim 40×60 ဖြင့် တွက်ထားသည့် 2,400 စတုရန်းပေ လည်း
//   ထို တန်ဖိုးအတိုင်း ပြသည်)။ DB key ('sqft') ကို မြန်မာ ယူနစ်အမည် ('စတုရန်းပေ') သို့
//   မြန်မာပြန်သည် — client ၏ UNIT_LABELS နှင့် တစ်ပြေးညီ။
// ============================================================

// client UNIT_LABELS (Labels.jsx) နှင့် တစ်ပြေးညီ — canonical key → မြန်မာ ယူနစ်အမည်
// (မသိသော key ရောက်လာလျှင် raw key ကိုသာ ပြန်ပြသည် — ဒေတာ မဖျောက်ရန်)
const AREA_UNIT_LABELS = {
  acres: 'ဧက',
  sqft: 'စတုရန်းပေ',
  sqm: 'စတုရန်းမီတာ',
  perches: 'ပေစတုရန်း',
  hectares: 'ဟက်တာ',
};

// ဧရိယာ ကိန်းဂဏန်း — ဒဿမ ၃ နေရာ အထိသာ (client areaText နှင့် တူညီ) · 2400 → 2,400 · 2400.5678 → 2,400.568
function areaNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!isFinite(n)) return null;
  return n.toLocaleString(undefined, { maximumFractionDigits: 3 });
}

/** ဧရိယာ ယူနစ် label — 'sqft' → 'စတုရန်းပေ' (မသိ key → key အတိုင်း) */
export function areaUnitLabel(unit) {
  if (unit === null || unit === undefined || unit === '') return '';
  return AREA_UNIT_LABELS[unit] || unit;
}

/**
 * ဧရိယာ row ကို စာရင်းသွင်းတုန်း တန်ဖိုးအတိုင်း ပြသည် (client `areaText` — Labels.jsx နှင့် တစ်ပြေးညီ):
 *   ① အလျား×အနံ ရှိလျှင် — "40×60 ပေ" (စာရင်းသွင်းတုန်း ရိုက်ထားသည့် ပုံစံ အတိအကျ)
 *   ② မရှိလျှင် — area_value + ယူနစ် ("2,400 စတုရန်းပေ" · "0.5 ဧက") — ယူနစ် မပြောင်းပါ
 *   ③ ထိုးနှင်လျှင် — မြေပုံတွက်ချက်တန်ဖိုး (ဧက)
 * @param {object} r — { dim_length?, dim_width?, area_value?, area_unit?, polygon_area_acres? }
 * @param {string} fallback — ဧရိယာ လုံးဝ မရှိလျှင် ပြမည့် စာသား (default '—')
 */
export function areaDisplay(r, fallback = '—') {
  if (!r) return fallback;
  // ① အလျား × အနံ — စာရင်းသွင်းစဉ် (အလျား → ဘယ် · အနံ → ညာ) အတိုင်း
  const l = Number(r.dim_length), w = Number(r.dim_width);
  if (isFinite(l) && isFinite(w) && l > 0 && w > 0) {
    return `${l}×${w} ပေ`;
  }
  // ② ဧရိယာ တန်ဖိုး + ယူနစ် (စာရင်းသွင်းတုန်း ရွေးထားသည့် ယူနစ် အတိုင်း · 0 ကို မရှိသောအဖြစ် သတ်မှတ်)
  const n = areaNum(r.area_value);
  if (n !== null && Number(r.area_value) > 0) {
    const unit = areaUnitLabel(r.area_unit);
    return unit ? `${n} ${unit}` : n;
  }
  // ③ မြေပုံတွက်ချက်တန်ဖိုး (ဧက)
  const pn = areaNum(r.polygon_area_acres);
  if (pn !== null && Number(r.polygon_area_acres) > 0) {
    return `${pn} ဧက${fallback === '' ? ' (မြေပုံတွက်ချက်)' : ''}`;
  }
  return fallback;
}
