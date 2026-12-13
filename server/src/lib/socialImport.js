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
  ['house', ['တိုက်သစ်', 'တိုက်အသစ်', 'RCတိုက်', 'rcတိုက်', 'နေအိမ်ခြံမြေ', 'အိမ်ခြံမြေ', 'နေအိမ်', 'အိမ်', 'house']],
  ['land', ['မြေကွက်', 'မြေသီးသန့်', 'မြေလွတ်', 'မြေ', 'land']],
  ['farm', ['ခြံမြေ', 'စိုက်ခင်း', 'ခြံလုပ်', 'farm']],
  ['shop', ['ဆိုင်ခန်း', 'ဆိုင်', 'shop', 'စတိုး']],
  ['office', ['ရုံးခန်း', 'ရုံး', 'office']],
];

// ရပ်ကွက် အမှတ် — "၁၃ ရပ်ကွက်", "(၇၇) ရပ်ကွက်", "ရပ်ကွက် (၂)"
const WARD_RE = /\(?\s*([၀-၉\d]+)\s*\)?\s*ရပ်ကွက်|ရပ်ကွက်\s*\(?\s*([၀-၉\d]+)\s*\)?/u;

// မြေအမျိုးအစား — "အိုးအိမ်ပါမစ်မြေ", "ဂရန်မြေ", "အနီးစပ်", "ဘုန်းတော်ကြီးမြေ" …
const LAND_TYPES = ['အိုးအိမ်ပါမစ်မြေ', 'အိုးအိမ်ပါမစ်', 'ပါမစ်မြေ', 'ပါမစ်', 'ဂရန်မြေ', 'ဂရန်', 'အနီးစပ်မြေ', 'အနီးစပ်', 'ဘုန်းတော်ကြီးမြေ', 'ဘာသာရေးမြေ', 'ဝါးတို့မြေ', 'အလွတ်ပါမစ်', 'စာရွက်စာတမ်းပါမစ်'];

// မျက်နှာလှည့် — "အနောက်ဘက်လှည့်", "အရှေ့မျက်နှာ", "တောင်ဖက်လှည့်"
// ⚠️ စာရိုက်ပုံ နှစ်မျိုး ရှိသည် — "လှည့်" (့ အရင်) နှင့် "လှည့်" (် အရင်) — နှစ်မျိုးလုံး ကိုက်စစ်ရမည်
const FACING_RE = /(အရှေ့|အနောက်|တောင်|မြောက်)(?:ဘက်|ဖက်)?\s*(?:မျက်နှာ|လှည့်|လှည့်|အလှည့်|အလှည့်)/u;

// အဆောက်အအုံ ထပ် — "တစ်ထပ်တိုက်", "နှစ်ထပ်", "5 ထပ်", "ငါးထပ်တိုက်"
const FLOOR_MM = { 'တစ်': 1, 'နှစ်': 2, 'သုံး': 3, 'လေး': 4, 'ငါး': 5, 'ခြောက်': 6, 'ခုနစ်': 7, 'ရှစ်': 8 };

// 🗺️ တိုင်း ↔ မြို့နယ် fallback — Admin မှ "မြို့နယ်/ရပ်ကွက်စာရင်း" (locations) မဖြည့်ထားလျှင်လည်း
// အဓိက မြို့နယ်များကို ဖမ်းမိနိုင်ရန် (DB စာရင်းကို အမြဲ ဦးစားပေး — ဤစာရင်းက fallback သာ)။
// ⚠️ မြို့နယ်အမည်ကို substring ဖြင့် စစ်သည် — "ဒဂုံ" တစ်လုံးတည်း မထည့်ရ ("မြောက်ဒဂုံ" ထဲ မှားကိုက်မည်)
export const TOWNSHIP_REGION_FALLBACK = {
  // ရန်ကုန်
  'မြောက်ဒဂုံ': 'ရန်ကုန်', 'အရှေ့ဒဂုံ': 'ရန်ကုန်', 'တောင်ဒဂုံ': 'ရန်ကုန်', 'ဒဂုံဆိပ်ကမ်း': 'ရန်ကုန်',
  'ဒဂုံမြို့သစ်မြောက်ပိုင်း': 'ရန်ကုန်', 'ဒဂုံမြို့သစ်အရှေ့ပိုင်း': 'ရန်ကုန်', 'ဒဂုံမြို့သစ်တောင်ပိုင်း': 'ရန်ကုန်',
  'ဗဟန်း': 'ရန်ကုန်', 'စမ်းချောင်း': 'ရန်ကုန်', 'မရမ်းကုန်း': 'ရန်ကုန်', 'လှိုင်': 'ရန်ကုန်',
  'ကမာရွတ်': 'ရန်ကုန်', 'သင်္ဃန်းကျွန်း': 'ရန်ကုန်', 'တာမွေ': 'ရန်ကုန်', 'မင်္ဂလာတောင်ညွန့်': 'ရန်ကုန်',
  'အင်းစိန်': 'ရန်ကုန်', 'ရွှေပြည်သာ': 'ရန်ကုန်', 'မင်္ဂလာဒုံ': 'ရန်ကုန်', 'လှည်းကူး': 'ရန်ကုန်',
  'သန်လျင်': 'ရန်ကုန်', 'ကျောက်တန်း': 'ရန်ကုန်', 'ဒလ': 'ရန်ကုန်', 'သုံးခွ': 'ရန်ကုန်', 'ကွမ်းခြံကုန်း': 'ရန်ကုန်',
  // မန္တလေး
  'ချမ်းမြသာစည်': 'မန္တလေး', 'အောင်မြေသာဇံ': 'မန္တလေး', 'မဟာအောင်မြေ': 'မန္တလေး',
  'ချမ်းအေးသာဇံ': 'မန္တလေး', 'ပြည်ကြီးတံခွန်': 'မန္တလေး', 'အမရပူရ': 'မန္တလေး', 'ပုသိမ်ကြီး': 'မန္တလေး',
  // နေပြည်တော်
  'ဇမ္ဗူသီရိ': 'နေပြည်တော်', 'ဒက္ခိဏသီရိ': 'နေပြည်တော်', 'ဥတ္တရသီရိ': 'နေပြည်တော်',
  'ပျဉ်းမနား': 'နေပြည်တော်', 'လယ်ဝေး': 'နေပြည်တော်', 'တပ်ကုန်း': 'နေပြည်တော်',
};

// ဖုန်းနံပါတ် — 09..., 01..., +959... (alt formats)
const PHONE_RE = /(?:\+?959|09)\s*[\d\s-]{7,13}|\b01\s*[\d\s-]{6,10}/g;

// ဧရိယာ — "2,400 စတုရန်းပေ", "3.5 ဧက", "80x60 ပေ"
const AREA_SQFT_RE = /([\d,]+(?:\.[\d]+)?)\s*စတုရန်း\s*ပေ/u;
const AREA_ACRE_RE = /([\d,]+(?:\.[\d]+)?)\s*ဧက/u;

export function parseSocialPost(raw, { townships = [], regions = [], wards = [], townshipRegions = {} } = {}) {
  const original = String(raw ?? '');
  const q = normDigits(original);
  const lower = q.toLowerCase();

  // ---------- အိမ်ခြံမြေ post ဖြစ်မဖြစ် စစ် ----------
  const typeHits = [];
  for (const [type, words] of TYPE_KEYWORDS) {
    // အရှည်ဆုံး keyword ကို ဦးစားပေး — "နေအိမ်ခြံမြေ" ကို "ခြံ"(farm) မယူမီ "နေအိမ်ခြံမြေ"(house) အရင်စစ်
    // ⚠️ မြို့နယ်နာမည်ထဲက "မြေ" ကို ဖယ်ထုတ် — "မြောက်ဒဂုံ" ထဲက မြေကြောင့် "တိုက်သစ်" house post ကို land မဖြစ်စေရန်
    const textForType = q.replace(/မြောက်ဒဂုံ|အရှေ့ဒဂုံ|တောင်ဒဂုံ|ဒဂုံဆိပ်ကမ်း|ဒဂုံမြို့သစ်မြောက်ပိုင်း|ဒဂုံမြို့သစ်အရှေ့ပိုင်း|ဒဂုံမြို့သစ်တောင်ပိုင်း|မဟာအောင်မြေ/g, ' ');
    const hit = words
      .filter((w) => textForType.toLowerCase().includes(w.toLowerCase()) || textForType.includes(w))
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
  // ⚠️ ရပ်ကွက်နာမည် "သိန်း ၄၀ သွင်းရပ်ကွက်" နှင့် တိုင်းတာမှု "၄၀x၆၀ ပေ" တို့ကို
  //    ဈေး မမှားယူနိုင်ရန် — candidate အကုန် ရှာပြီး (၁) ဈေး keyword ပါ line (၂) ဈေး keyword အနီး
  //    (၃) အစေဆုံး အစီစဉ်လိုက် ရွေးသည်။ unit-first match နောက်မှာ သွင်း/ရပ်ကွက် ဆက်လာရင်
  //    ရပ်ကွက်နာမည်သာဖြစ်သည် — ပယ်စွန့်သည်။
  const toNum = (s) => parseFloat(String(s).replace(/,/g, ''));
  const PRICE_MULT = { 'သိန်းအစု': 100000, 'သိန်း': 100000, 'သန်း': 1000000, 'ကုဋေ': 10000000 };
  const UNIT_ALT = 'သိန်းအစု|သိန်း|သန်း|ကုဋေ';
  const isWardNameFalsePositive = (text, endIdx) =>
    /^\s*(?:သွင်း|ရပ်ကွက်|ကျေးရွာ|ဂရန်|လမ်း)/.test(text.slice(endIdx));
  const collectPrices = (text) => {
    const out = [];
    // number-first — "3500 သိန်း", "7,500 သိန်း", "1.5 သန်း"
    const reNumFirst = new RegExp(`([\\d,]+(?:\\.\\d+)?)\\s*(${UNIT_ALT})`, 'g');
    for (const m of text.matchAll(reNumFirst)) {
      if (isWardNameFalsePositive(text, m.index + m[0].length)) continue;
      out.push({ value: toNum(m[1]) * PRICE_MULT[m[2]], idx: m.index });
    }
    // unit-first — "သိန်း 3500"
    const reUnitFirst = new RegExp(`(${UNIT_ALT})\\s*([\\d,]+(?:\\.\\d+)?)`, 'g');
    for (const m of text.matchAll(reUnitFirst)) {
      if (isWardNameFalsePositive(text, m.index + m[0].length)) continue;
      out.push({ value: toNum(m[2]) * PRICE_MULT[m[1]], idx: m.index });
    }
    return out.sort((a, b) => a.idx - b.idx);
  };
  const lines = original.split(/\r?\n/).map((l) => normDigits(l));
  const priceKeyword = /ဈေး|စျေး|ညှိနှိုင်း/;
  let price = null;
  // (၁) ဈေး keyword (ဈေး/စျေး/ညှိနှိုင်း) ပါတဲ့ line မှ — အစေဆုံး candidate
  for (const line of lines) {
    if (!priceKeyword.test(line)) continue;
    const c = collectPrices(line)[0];
    if (c) { price = c.value; break; }
  }
  // (၂) line ခွဲ၍ မရသေးလျှင် (one-line post) — ဈေး keyword အနီးဆုံး candidate၊
  //     မရှိလျှင် အစေဆုံး candidate
  if (price == null) {
    const cands = collectPrices(q);
    const nearKw = cands.find((c) => priceKeyword.test(q.slice(Math.max(0, c.idx - 15), c.idx)));
    price = (nearKw ?? cands[0])?.value ?? null;
  }

  // ---------- ဖုန်းနံပါတ် ----------
  const phonesRaw = q.match(PHONE_RE) || [];
  const phones = [...new Set(phonesRaw.map((p) => p.replace(/[\s-]/g, '')))].filter((p) => p.length >= 9 && p.length <= 13);
  const agent_phone = phones[0] || '';
  // 📞 ဒုတိယ ဆက်သွယ်ရန် နံပါတ် — မြန်မာ ကြော်ငြာ post များတွင် နံပါတ် ၂ ခု ရေးလေ့ရှိသည်
  // ("☎09-780009337" + "☎09-420192490")။ မူလက ပထမနံပါတ်သာ သိမ်းသဖြင့် ဒုတိယနံပါတ်သည်
  // description ထဲသာ ကျန်ခဲ့သည် — ယခု အိမ်ခြံမြေ record ထဲ သီးသန့် ရောက်သည်။
  const agent_phone2 = phones[1] || '';

  // ---------- ဧရိယာ ----------
  let area_value = null;
  let area_unit = null;
  const sqft = q.match(AREA_SQFT_RE);
  const acre = q.match(AREA_ACRE_RE);
  if (sqft) { area_value = toNum(sqft[1]); area_unit = 'sqft'; }
  else if (acre) { area_value = toNum(acre[1]); area_unit = 'acres'; }

  // အလျား × အနံ — "80 x 60 ပေ" · "ပေ20'x60'" · "20'×60'" · "20 ပေ x 60 ပေ" · "အလျား 60 / အနံ 20"
  // ⚠️ label မပါလျှင် ပထမနံပါတ် = အလျား · ဒုတိယ = အနံ (project ၏ မူလ semantics — test ဖြင့် အတည်ပြုထားသည်)
  let dim_length = null;
  let dim_width = null;
  const labelLen = q.match(/(?:အလျား|အရှည်)\s*[:：=]?\s*([\d,]+)|(?:length|depth)\s*[:：=]?\s*([\d,]+)/i);
  const labelWid = q.match(/အနံ\s*[:：=]?\s*([\d,]+)|(?:width|frontage)\s*[:：=]?\s*([\d,]+)/i);
  if (labelLen) dim_length = toNum(labelLen[1] || labelLen[2]);
  if (labelWid) dim_width = toNum(labelWid[1] || labelWid[2]);
  // "ပေ" ရှေ့/နောက် · apostrophe/quote · × · x · * — format အားလုံး
  const pair = q.match(/([\d,]{1,6})\s*(?:ပေ|'|’|"|”|ft)?\s*[x×*]\s*([\d,]{1,6})\s*(?:ပေ|'|’|"|”|ft)?/u);
  if (pair) {
    const a = toNum(pair[1]);
    const b = toNum(pair[2]);
    // အတိုင်းအတာ ဖြစ်နိုင်သော အပိုင်းအခြား (5–2000 ပေ) — "2 x 4"/"3 RC" ကဲ့သို့ မှားယူမှု ရှောင်
    if (a >= 5 && a <= 2000 && b >= 5 && b <= 2000) {
      if (dim_length == null) dim_length = a;
      if (dim_width == null) dim_width = b;
    }
  }
  if (!area_value && dim_length && dim_width) { area_value = dim_length * dim_width; area_unit = 'sqft'; }

  // ---------- 1 စတုရန်းပေ ဈေး (ဈေး ÷ ဧရိယာ) ----------
  const SQFT_PER_UNIT = { sqft: 1, sqm: 10.7639, acres: 43560, hectares: 107639 };
  const price_per_sqft = (price != null && area_value && SQFT_PER_UNIT[area_unit])
    ? Math.round(price / (area_value * SQFT_PER_UNIT[area_unit]))
    : null;

  // ---------- မြေအမျိုးအစား (land_type) ----------
  let land_type = '';
  for (const lt of LAND_TYPES) {
    if (q.includes(lt)) { land_type = lt; break; }
  }

  // ---------- မျက်နှာလှည့် (facing) ----------
  const facingMatch = q.match(FACING_RE);
  const facing = facingMatch ? facingMatch[1] : '';

  // ---------- အဆောက်အအုံ ထပ်အရေအတွက် (floors) ----------
  let floors = null;
  const floorMm = q.match(/(တစ်|နှစ်|သုံး|လေး|ငါး|ခြောက်|ခုနစ်|ရှစ်)\s*ထပ်/);
  const floorNum = q.match(/(\d+)\s*ထပ်/);
  if (floorMm) floors = FLOOR_MM[floorMm[1]];
  else if (floorNum) floors = parseInt(floorNum[1], 10) || null;
  // "3 RC" / "3RC" / "2 RC တိုက်" — RC (Reinforced Concrete) ထပ် အရေအတွက် (ကြော်ငြာများတွင် အသုံးများ)
  if (floors == null) {
    const rc = q.match(/(\d{1,2})\s*rc\b/i);
    if (rc) floors = parseInt(rc[1], 10) || null;
  }

  // ---------- အိပ်ခန်း (bedrooms) — "Master တစ်ခန်း Single နှစ်ခန်း" → 3 · "အိပ်ခန်း ၃ ခန်း" → 3 ----------
  // post ထဲ အတူတူ ထပ်နေတာများရှိလျှင် (စာအုပ်စာ + bullet list) — label တစ်ခုချင်းစီ အများဆုံးတန်ဖိုးကိုသာ ရေတွက်
  let bedrooms = null;
  const roomWord = { 'တစ်': 1, 'နှစ်': 2, 'သုံး': 3, 'လေး': 4, 'ငါး': 5 };
  const roomMax = { master: 0, single: 0, common: 0 };
  for (const m of q.matchAll(/(Master|Single|Common)[^,၊\n]{0,12}?(\d+|တစ်|နှစ်|သုံး|လေး|ငါး)\s*ခန်း/gi)) {
    const n = parseInt(m[2], 10) || roomWord[m[2]] || 0;
    const key = m[1].toLowerCase();
    if (n > roomMax[key]) roomMax[key] = n;
  }
  // English label — "3 Master Bedrooms + 1 Single Bedroom" (ကြော်ငြာများတွင် အင်္ဂလိပ်လို ရေးလေ့ရှိ) · "4 Bedrooms" · "3 BR"
  const enMax = { master: 0, single: 0, common: 0 };
  const EN_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
  let enBare = 0;
  for (const m of q.matchAll(/(\d{1,2}|one|two|three|four|five|six)\s*(master|single|common)?\s*(?:bed\s?rooms?|br)\b/gi)) {
    const n = parseInt(m[1], 10) || EN_NUM[String(m[1]).toLowerCase()] || 0;
    if (!n || n > 20) continue;
    const key = (m[2] || '').toLowerCase();
    if (key) { if (n > enMax[key]) enMax[key] = n; }
    else if (n > enBare) enBare = n;
  }
  const labeled = roomMax.master + roomMax.single + roomMax.common;
  const labeledEn = enMax.master + enMax.single + enMax.common;
  if (labeled > 0) bedrooms = labeled;
  else if (labeledEn > 0) bedrooms = labeledEn;
  else if (enBare > 0) bedrooms = enBare;
  if (!bedrooms) {
    const bed = q.match(/အိပ်ခန်း\s*(\d+)\s*ခန်း|အိပ်ခန်း\s*(တစ်|နှစ်|သုံး|လေး|ငါး)\s*ခန်း|(\d+)\s*အိပ်ခန်း/);
    if (bed) bedrooms = parseInt(bed[1] || bed[3], 10) || roomWord[bed[2]] || null;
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
  // DB (locations) ကို ဦးစားပေး · Admin မဖြည့်ထားလျှင် built-in fallback စာရင်းဖြင့် ဖမ်းသည်
  const township = bestMatch(townships) || bestMatch(Object.keys(TOWNSHIP_REGION_FALLBACK));
  // တိုင်း — စာသားထဲ တိုက်ရိုက်ပါလျှင် ယူ · မပါလျှင် မြို့နယ်မှ တိုင်း ပြန်တွက် (DB mapping → fallback map)
  const explicitRegion = bestMatch(regions) || bestMatch(Object.values(TOWNSHIP_REGION_FALLBACK));
  const inferredRegion = township ? (townshipRegions[township] || TOWNSHIP_REGION_FALLBACK[township] || '') : '';
  const region = explicitRegion || inferredRegion;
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
  // နာမည်ချည်းပါတဲ့ ရပ်ကွက် (ဥပမာ "အေးမေတ္တာရပ်ကွက်") — DB ward စာရင်းနှင့် တိုက်စစ်
  if (!ward_village) {
    const w = bestMatch(wards);
    if (w) ward_village = w;
  }

  // ---------- လမ်းနာမည် (street) ----------
  // "ဘုရင့်နောင်လမ်းမကြီး" · "ကျန်စစ်သားလမ်းမပေါ်" · "ဗိုလ်မှုးဗထူးလမ်းသွယ်"
  // နည်းလမ်း: လမ်း/လမ်းမ/လမ်းမကြီး/လမ်းသွယ် ရှေ့က အနီးဆုံး မြန်မာစာလုံးအစုကို ယူသည် (space/ဝါကျဖြတ် တွင်ရပ်)
  // ⚠️ "ပတ်ဝန်းကျင်ကောင်းလမ်းသာ" ကဲ့သို့ ချီးမွမ်းစကားကို လမ်းနာမည် မမှားယူစေရန် stopword စစ်သည်
  const STREET_STOP = ['ကောင်း', 'ပတ်ဝန်းကျင်', 'နေရာ', 'အနီး', 'သာသော', 'များ', 'မိတ်ဆွေ', 'ဝိုင်း', 'ရှိ'];
  const STREET_LEAD = /^(?:နှင့်|နှင့်|နဲ့|ပြီး|နောက်|ထို|ထို့|ဤ|ယင်း|သို့)+/u;
  // ⚠️ alternation ကို အရှည်ဆုံးက ဦးစားပေး ("လမ်း" က "လမ်းမကြီး" ကို ဖြတ်မစားစေရ)
  const ROAD_WORD = '(?:လမ်းသွယ်|လမ်းမကြီး|လမ်းမ|လမ်း)';
  const streets = [];
  for (const m of q.matchAll(new RegExp(ROAD_WORD, 'gu'))) {
    // လမ်းနာမည် နှစ်ခု တစ်ဆက်တည်း ("…လမ်းမကြီးနှင့်ဗိုလ်မှုးဗထူး") ဖြစ်နိုင်လို့ window ၄၀ လုံးထိ ယူပြီး
    // နောက်ဆုံး လမ်းစကားလုံးနောက်ပိုင်းကိုသာ ကျန်စေ — အရှေ့ လမ်းနာမည် အကြွင်း မပါရ
    const win = q.slice(Math.max(0, m.index - 40), m.index);
    const run = (win.match(/[\u1000-\u109F\d]+$/u) || [''])[0];
    const seg = run.split(new RegExp(ROAD_WORD, 'u')).pop() || '';
    const name = seg.replace(STREET_LEAD, '').trim();
    if (name.length < 2) continue;
    if (STREET_STOP.some((s) => name.includes(s))) continue;
    // "ရပ်ကွက်" စကားလုံး အကြွင်းများ ဖြတ် ("(၄၃)ရပ်ကွက်လမ်း" ကဲ့သို့ ရှားသော အရေးအသား)
    const clean = name.replace(/^[()\d]+ရပ်ကွက်/u, '').trim() || name;
    const road = `${clean}လမ်း`;
    if (!streets.includes(road)) streets.push(road);
    if (streets.length >= 3) break; // အလွန်အကျဲ မထုတ်ရ — street field တစ်ကြောင်းအတွက်
  }
  const street = streets.join('၊ ');

  // ---------- အကျိုးဆောင်/ကုမ္ပဏီ အမည် (agent_name) — township တွက်ပြီးမှ (မြို့နယ်အမည် ဖြတ်ရန်) ----------
  // ဖုန်းနံပါတ် + ☎️/📞 + (Viber) စသည့် contact labels များ ဖယ်ရင်း — ဖုန်းအကြွင်း "420002133"
  // အကျိုးဆောင်အမည်ထဲ မရောစေရန် (☎️ 09420002133 (Viber) — ရွှေအိမ်တော် ...)
  const agencySource = q
    .replace(PHONE_RE, ' ')
    .replace(/\(\s*(?:Viber|Ph|Phone|ဖုန်း|Tel)\s*\)/gi, ' ')
    .replace(/[☎️📞📱]/gu, ' ');
  let agent_name = '';
  // capture ထဲ — dash / colon / ကွင်းပိတ် မပါစေရန် (one-line post တွင် "ဈေး... (ညှိနှိုင်း) —" အကြွင်း မဖမ်းစေရ)
  const agencyMatch = agencySource.match(/([^—–\n:：(]{2,40}?)\s*(?:အိမ်ခြံမြေ|ခြံမြေ)?\s*(?:အကျိုးတော်ဆောင်|အကျိုးဆောင်|ကုမ္ပဏီ(?:လီမီးတက်|လိမိတက်|Limited)?|အေဂျင်စီ|Agency)\s*(?:မှ|မှာ)?/u);
  if (agencyMatch) {
    agent_name = agencyMatch[1].trim();
    // မြို့နယ်နာမည် ရှေ့ဆုံးက ပါနေလျှင် ဖြတ် (ဥပမာ "ရွှေအိမ်တော် သန်လျင်" → "ရွှေအိမ်တော်")
    if (township && agent_name.includes(township)) agent_name = agent_name.split(township)[0].trim();
    // နောက်ဆုံး သုဒ္ဓစာလုံးများ ဖြတ် (char class မသုံးရ — ် စာလုံးပျက်နိုင်လို့)
    agent_name = agent_name.replace(/\s*(?:ပါမည်|ဖြစ်ပါသည်|ပါသည်|မှ|မှာ)+\s*$/u, '').replace(/\s{2,}/g, ' ').trim();
    // ရှေ့/နောက်က မျဉ်းခံ အကြွင်းများ ဖြတ် ("— ရွှေအိမ်တော်" → "ရွှေအိမ်တော်")
    agent_name = agent_name.replace(/^[\s—–-]+|[\s—–-]+$/g, '').trim();
  }

  // ---------- ခေါင်းစဉ် — Auto Generate (သန့်ရှင်းတဲ့ တစ်ကြောင်းသွင်းခေါင်းစဉ်) ----------
  // ပုံစံ: "သန်လျင် · အေးမေတ္တာရပ်ကွက် — အိမ် ရောင်းရန် — အိုးအိမ်ပါမစ်မြေ 40×60 ပေ — 3,500 သိန်း"
  const TYPE_TITLE = { house: 'အိမ်', condo: 'တိုက်ခန်း', land: 'မြေကွက်', farm: 'ခြံမြေ', shop: 'ဆိုင်', office: 'ရုံးခန်း', other: 'အိမ်ခြံမြေ' };
  const locParts = [township || region, ward_village].filter(Boolean).join(' · ');
  const mainPart = [TYPE_TITLE[type] || 'အိမ်ခြံမြေ', purpose === 'rent' ? 'အငှား' : purpose === 'sale' ? 'ရောင်းရန်' : ''].filter(Boolean).join(' ');
  const extraParts = [
    land_type || '',
    dim_length && dim_width ? `${dim_length}×${dim_width} ပေ` : '',
    floors ? `${floors} ထပ်` : '',
    bedrooms ? `${bedrooms} အိပ်ခန်း` : '',
  ].filter(Boolean).join(' ');
  const pricePart = price != null ? `${Math.round(price / 100000).toLocaleString()} သိန်း` : '';
  let title = [locParts, mainPart, extraParts || '', pricePart].filter(Boolean).join(' — ');
  if (!title) {
    // ကိုက်စစ်မှု မရှိလျှင် — ဖုန်း/ဈေး မပါတဲ့ အရှည်ဆုံး line ကို title အဖြစ် ရွေး (မူလစည်းမျဉ်း)
    const lines2 = original.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const l of lines2) {
      if (PHONE_RE.test(l)) continue;
      if (l.length >= 10 && l.length > title.length) title = l;
    }
    if (!title && lines2.length) title = lines2[0];
  }
  title = title.slice(0, 120);

  const description = original.trim().slice(0, 2000);

  // ---------- သေချာမှုအဆင့် (confidence) ----------
  // high = စာသားကနေ တိကျစွာ ဖမ်းမိ · medium = အနက်ဖော်ထုတ်/auto-generate · low = မှားရှေ့နေ/ဗလာမှားဖြစ်နိုင်
  function cv(has, opt) {
    if (!has) return 'low';
    if (opt === 'med') return 'med';
    return 'high';
  }
  const priceConf = price != null
    ? (priceKeyword.test(q) || /ဈေး|စျေး|ညှိနှိုင်း/.test(lines.find(l => collectPrices(l)[0]?.value === price) || '')) ? 'high' : 'med'
    : 'low';
  const typeConf = type != null ? 'high' : 'low';
  const purposeConf = purpose != null ? 'high' : 'low';
  const phoneConf = agent_phone ? 'high' : 'low';
  // ဒုတိယနံပါတ်သည် post တွင် တစ်ခါတစ်ရံ ဖုန်း/လိပ်စာ မှားတွဲမိသည့် အကြွင်းဖြစ်နိုင်သဖြင့် 'med' (ကိုယ်တိုင် စစ်ပါ)
  const phone2Conf = agent_phone2 ? 'med' : 'low';
  const areaConf = (area_value != null || dim_length != null) ? 'high' : 'low';
  const locationConf = (township || region || ward_village) ? 'high' : 'low';
  const landTypeConf = land_type ? 'high' : 'low';
  const bedConf = bedrooms != null ? 'high' : 'low';
  const floorConf = floors != null ? 'high' : 'low';
  const facingConf = facing ? 'high' : 'low';
  const agentNameConf = agent_name ? (township && agent_name.includes(township) ? 'med' : 'high') : 'low';

  return {
    is_property,
    score,
    type,
    purpose,
    price,
    currency: price != null ? 'MMK' : null,
    agent_phone,
    agent_phone2,
    phones,
    area_value,
    area_unit,
    dim_length,
    dim_width,
    land_type,
    facing,
    floors,
    bedrooms,
    street,
    price_per_sqft,
    agent_name,
    township,
    region,
    ward_village,
    title,
    description,
    confidence: {
      price: priceConf,
      type: typeConf,
      purpose: purposeConf,
      phone: phoneConf,
      phone2: phone2Conf,
      area: areaConf,
      location: locationConf,
      land_type: landTypeConf,
      bedrooms: bedConf,
      floors: floorConf,
      facing: facingConf,
      street: street ? 'high' : 'low',
      price_per_sqft: price_per_sqft != null ? 'med' : 'low',
      agent_name: agentNameConf,
      title: 'med',
      description: 'med',
    },
  };
}
