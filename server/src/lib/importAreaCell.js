// ============================================================
//  📥 ဧရိယာ ကော်လံ parser (Excel/CSV import)
// ------------------------------------------------------------
//  Export ဖိုင်များတွင် ဧရိယာကို စာရင်းသွင်းတုန်း တန်ဖိုးအတိုင်း ပြသည့် စာသား
//  ("40×60 ပေ" · "2,400 စတုရန်းပေ" · "0.5 ဧက") ကို ပြန်လည် သွင်းတင်သည့်အခါ
//  တန်ဖိုး/ယူနစ်/အလျားအနံ အဖြစ် ခွဲထုတ်ပေးသည်။
//
//  ⚠️ မရှိခဲ့လျှင် — "40×60 ပေ" ကို parseFloat လုပ်သည့်အစား 40 ဟု အလိုအလျောက်
//  ယူမိသဖြင့် ဧရိယာ မှားစားမှု ဖြစ်နိုင်သည် — ဤ helper ဖြင့် တားမြစ်ထားသည်။
//
//  mapUnit — canonical key ပြောင်းပေးသည့် function ကို caller မှ ပေးပို့သည်
//  (routes/properties.js ရဲဲ UNIT_ALIASES နဲနိုင်ရန် — perSqftOf(…, mapUnit) နည်းစနစ်အတူ)
// ============================================================

// ပေ (feet) — အလျားအနံ ယူနစ်အမည်များ (db key 'sqft' သို့ ပြောင်းသည်)
const FEET_WORDS = ['ပေ', 'ft', 'feet', 'foot', "'"];

/**
 * ဧရိယာ ကော်လံ စာသား → { value, unit, dim_length, dim_width }
 * @param {*} cell — "40×60 ပေ" | "2,400 စတုရန်းပေ" | "0.5 ဧက" | "2400" | "" | null
 * @param {(u:*) => string} [mapUnit] — canonical key ပြောင်းပေးသည့် function (မပေးလျှင် raw စာသား)
 * @returns {{value:number, unit:string, dim_length:number|null, dim_width:number|null}|null}
 */
export function parseAreaCell(cell, mapUnit = (u) => String(u ?? '').trim()) {
  const s = String(cell ?? '').trim();
  if (!s) return null;

  const num = (v) => {
    const n = parseFloat(String(v).replace(/,/g, '').trim());
    return isFinite(n) ? n : null;
  };
  const unitOf = (text) => {
    const t = String(text ?? '').trim();
    if (!t) return '';
    const mapped = mapUnit(t);
    // 'ပေ' ကို ယူနစ်အမည် (unit) အဖြစ် မယူဆလို — အလျားအနံသာ ဖြစ်လို့ sqft
    return !mapped || FEET_WORDS.includes(mapped.toLowerCase()) ? 'sqft' : mapped;
  };

  // ① အလျား×အနံ — "40×60 ပေ" (အမျိုးအစား: 40x60 · 40*60 · 40 X 60)
  const dims = s.match(/^([\d][\d,. ]*)\s*[x×*]\s*([\d][\d,. ]*)(.*)$/i);
  if (dims) {
    const l = num(dims[1]);
    const w = num(dims[2]);
    if (l && w) {
      return { value: l * w, unit: unitOf(dims[3]), dim_length: l, dim_width: w };
    }
  }

  // ② ကိန်းဂဏန်း + ယူနစ် — "2,400 စတုရန်းပေ" · "0.5 ဧက" · "2400"
  const v = num(s.match(/^[\d][\d,.]*/)?.[0] ?? s);
  if (v === null) return null; // '—' · စာလုံးရှင်း · မသိသော စာသား
  return { value: v, unit: unitOf(s.replace(/^[\d][\d,.]*/, '')), dim_length: null, dim_width: null };
}
