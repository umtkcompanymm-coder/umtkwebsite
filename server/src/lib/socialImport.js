// ============================================================
//  Social Post Import — copy-paste parser (rule-based)
//  Facebook / TikTok / Viber / Website ကြောင်းကြားစာသားကို paste လုပ်လိုက်ရင်
//  · အိမ်ခြံမြေ post ဖြစ်ကြောင်း အတည်ပြု (is_property)
//  · ဈေး / နေရာ (မြို့နယ်/ရပ်ကွက်) / အမျိုးအစား / ရောင်း-ငှား / ဖုန်း / ဧရိယာ ဖော်ထုတ်
//  · title + description အလိုအလျောက် ဖန်တီး
//  DB-dependent အပိုင်း (မြို့နယ်/ရပ်ကွက် စာရင်းနှင့် တိုက်စစ်ခြင်း) ကို route မှ
//  names စာရင်းဖြင့် ဖြည့်ရသည် — aiParse.js နည်းတူ
// ============================================================
import { normDigits } from './aiParse.js';

// ASCII → မြန်မာစာလုံး (DB ward နာမည် ပုံစံနှင့် တစိုက်မတ်မတ် ဖြစ်ရန်)
const TO_MM_DIGITS = { 0: '၀', 1: '၁', 2: '၂', 3: '၃', 4: '၄', 5: '၅', 6: '၆', 7: '၇', 8: '၈', 9: '၉' };
export function toMyanmarDigits(s) {
  return String(s ?? '').replace(/[0-9]/g, (c) => TO_MM_DIGITS[c] || c);
}

// အမျိုးအစား keyword များ — အရှည်ဆုံး/အတိကျဆုံး keyword ဦးစားပေးရန် order သတ်မှတ်:
// ("နေအိမ်ခြံမြေ" ဆိုတဲ့ စာသားထဲ "ခြံ" တစ်လုံးတည်း ဖြင့် farm/land မယူရ — "အိမ်" + "ခြံမြေ" = house)
const TYPE_KEYWORDS = [
  ['condo', ['တိုက်ခန်း', 'ကွန်ဒို', 'condo', 'apartment']],
  ['land', ['မြေကွက်', 'မြေသီးသန့်', 'မြေလွတ်', 'မြေ', 'land']],
  ['house', ['နေအိမ်ခြံမြေ', 'နေအိမ်', 'အိမ်', 'house']],
  ['farm', ['ခြံမြေ', 'စိုက်ခင်း', 'ခြံလုပ်', 'farm']],
  ['shop', ['ဆိုင်ခန်း', 'ဆိုင်', 'shop', 'စတိုး']],
  ['office', ['ရုံးခန်း', 'ရုံး', 'office']],
];

// ရပ်ကွက် အမှတ် — "၁၃ ရပ်ကွက်", "(၇၇) ရပ်ကွက်", "ရပ်ကွက် (၂)"
const WARD_RE = /\(?\s*([၀-၉\d]+)\s*\)?\s*ရပ်ကွက်|ရပ်ကွက်\s*\(?\s*([၀-၉\d]+)\s*\)?/u;

// ဖုန်းနံပါတ် — 09..., 01..., +959... (alt formats)
const PHONE_RE = /(?:\+?959|09)\s*[\d\s-]{7,13}|\b01\s*[\d\s-]{6,10}/g;

// ဧရိယာ — "2,400 စတုရန်းပေ", "3.5 ဧက", "80x60 ပေ"
const AREA_SQFT_RE = /([\d,]+(?:\.[\d]+)?)\s*စတုရန်း\s*ပေ/u;
const AREA_ACRE_RE = /([\d,]+(?:\.[\d]+)?)\s*ဧက/u;

export function parseSocialPost(raw, { townships = [], regions = [], wards = [] } = {}) {
  const original = String(raw ?? '');
  const q = normDigits(original);
  const lower = q.toLowerCase();

  // ---------- အိမ်ခြံမြေ post ဖြစ်မဖြစ် စစ် ----------
  const typeHits = [];
  for (const [type, words] of TYPE_KEYWORDS) {
    // အရှည်ဆုံး keyword ကို ဦးစားပေး — "နေအိမ်ခြံမြေ" ကို "ခြံ"(farm) မယူမီ "နေအိမ်ခြံမြေ"(house) အရင်စစ်
    const hit = words
      .filter((w) => lower.includes(w.toLowerCase()) || q.includes(w))
      .sort((a, b) => b.length - a.length)[0];
    if (hit) typeHits.push({ type, hit });
  }
  // တစ် post မှာ type တစ်ခုထက် ပိုကိုက်ရင် — အရှည်ဆုံး hit ရဲ့ type ကို ယူဆည် (specificity)
  typeHits.sort((a, b) => b.hit.length - a.hit.length);
  const priceHit = /သိန်း|သန်း|ကုဋေ|လက်ဖက်|MMK|Ks\b|ကျပ်/i.test(q);
  const purposeHit = /ရောင်း|ငှား|အရောင်း|အငှား|ဝယ်/.test(q);
  const areaHit = AREA_SQFT_RE.test(q) || AREA_ACRE_RE.test(q);
  const score =
    typeHits.length * 2 + (priceHit ? 2 : 0) + (purposeHit ? 1 : 0) + (areaHit ? 1 : 0);
  const is_property = score >= 2;

  // ---------- အမျိုးအစား ----------
  const type = typeHits.length ? typeHits[0].type : null;

  // ---------- ရောင်း/ငှား ----------
  let purpose = null;
  if (/အငှား|ငှား/.test(q)) purpose = 'rent';
  else if (/ရောင်း|အရောင်း|ဝယ်/.test(q)) purpose = 'sale';

  // ---------- ဈေးနှုန်း ----------
  // ပုံစံများ: "1500 သိန်း", "သိန်း 1500", "1.5 သန်း", "75 ကုဋေ", "7,500 သိန်း"
  let price = null;
  const lakh = q.match(/([\d,]+(?:\.[\d]+)?)\s*သိန်း|သိန်း\s*([\d,]+(?:\.[\d]+)?)/);
  const lakhFull = q.match(/([\d,]+(?:\.[\d]+)?)\s*သိန်းအစု|သိန်းအစု\s*([\d,]+(?:\.[\d]+)?)/);
  const million = q.match(/([\d,]+(?:\.[\d]+)?)\s*သန်း|သန်း\s*([\d,]+(?:\.[\d]+)?)/);
  const crore = q.match(/([\d,]+(?:\.[\d]+)?)\s*ကုဋေ|ကုဋေ\s*([\d,]+(?:\.[\d]+)?)/);
  const toNum = (s) => parseFloat(String(s).replace(/,/g, ''));
  if (lakhFull) price = toNum(lakhFull[1] || lakhFull[2]) * 100000;
  else if (lakh) price = toNum(lakh[1] || lakh[2]) * 100000;
  else if (million) price = toNum(million[1] || million[2]) * 1000000;
  else if (crore) price = toNum(crore[1] || crore[2]) * 10000000;

  // ---------- ဖုန်းနံပါတ် ----------
  const phonesRaw = q.match(PHONE_RE) || [];
  const phones = [...new Set(phonesRaw.map((p) => p.replace(/[\s-]/g, '')))].filter((p) => p.length >= 9 && p.length <= 13);
  const agent_phone = phones[0] || '';

  // ---------- ဧရိယာ ----------
  let area_value = null;
  let area_unit = null;
  const sqft = q.match(AREA_SQFT_RE);
  const acre = q.match(AREA_ACRE_RE);
  if (sqft) { area_value = toNum(sqft[1]); area_unit = 'sqft'; }
  else if (acre) { area_value = toNum(acre[1]); area_unit = 'acres'; }

  // အလျား x အနံ — "80 x 60 ပေ"
  const dims = q.match(/([\d,]+)\s*[x×]\s*([\d,]+)\s*ပေ/u);
  let dim_length = null;
  let dim_width = null;
  if (dims) {
    dim_length = toNum(dims[1]);
    dim_width = toNum(dims[2]);
    if (!area_value) { area_value = dim_length * dim_width; area_unit = 'sqft'; }
  }

  // ---------- နေရာ ----------
  // မြို့နယ်/တိုင်း — bestNameMatch အရှည်ဆုံးကိုက်ညီမှု (နာမည်တွေ DB က လာတာ)
  const bestMatch = (names) => {
    let best = '';
    for (const n of names) {
      if (n && q.includes(n) && n.length > best.length) best = n;
    }
    return best;
  };
  const township = bestMatch(townships);
  const region = bestMatch(regions);
  let ward_village = '';
  const wardMatch = q.match(WARD_RE);
  if (wardMatch) {
    const n = wardMatch[1] || wardMatch[2];
    // normDigits ကြောင့် နံပါတ်က ASCII ဖြစ်သွား — DB ward နာမည်များကိုလည်း normalize လုပ်ပြီး ကိုက်စစ်သည်
    // ⚠️ တိတိကျကျ ကိုက်ရမည် — "(၂)" ကို "(၂၉)" ထဲက မဖမ်းမိစေရန် digit-boundary နှင့် စစ်သည်
    const norm = (w) => normDigits(w).replace(/\s+/g, ' ');
    const hit = wards.find((w) => {
      const m = norm(w).match(/\(?(\d+)\)?\s*ရပ်ကွက်|ရပ်ကွက်\s*\((\d+)\)?/);
      const wNum = m ? (m[1] || m[2]) : null;
      return wNum === n; // နံပါတ် တိတိကျကျ ညီမှသာ (substring မဟုတ်)
    });
    ward_village = hit || `(${toMyanmarDigits(n)}) ရပ်ကွက်`;
  }

  // ---------- ခေါင်းစဉ် / ဖော်ပြချက် ----------
  const lines = original.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // ဖုန်း/ဈေး/နေရာ tags မပါတဲ့ အရှည်ဆုံး line ကို title လောက်အဖြစ် ရွေး
  let title = '';
  for (const l of lines) {
    if (PHONE_RE.test(l)) continue;
    if (l.length >= 10 && l.length > title.length) title = l;
  }
  if (!title && lines.length) title = lines[0];
  title = title.slice(0, 120);

  const description = original.trim().slice(0, 2000);

  return {
    is_property,
    score,
    type,
    purpose,
    price,
    currency: price != null ? 'MMK' : null,
    agent_phone,
    phones,
    area_value,
    area_unit,
    dim_length,
    dim_width,
    township,
    region,
    ward_village,
    title,
    description,
  };
}
