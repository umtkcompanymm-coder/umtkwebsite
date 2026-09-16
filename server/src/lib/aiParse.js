// ============================================================
//  မြန်မာအုပ်စာရင်း မေးခွန်း parser (rule-based) — Admin AI ရှာဖွေမှု နှင့်
//  Website AI Chat နှစ်ခုလုံးတွင် တူညီစွာ သုံးရန် ခွဲထုတ်ထားသည်
//  ဥပမာ: "တိုက်ခန်း မန္တလေး ၂ လုံး သိန်း ၅၀၀ အောက်" → filters
// ============================================================
const MYANMAR_DIGITS = { '၀': '0', '၁': '1', '၂': '2', '၃': '3', '၄': '4', '၅': '5', '၆': '6', '၇': '7', '၈': '8', '၉': '9' };

export function normDigits(s) {
  return String(s).replace(/[၀-၉]/g, (c) => MYANMAR_DIGITS[c] || c);
}

const TYPE_KEYWORDS = [
  ['condo', ['တိုက်ခန်း', 'ကွန်ဒို', 'condo', 'apartment']],
  ['land', ['မြေကွက်', 'မြေ', 'land']],
  ['house', ['နေအိမ်', 'အိမ်', 'house']],
  ['farm', ['ခြံ', 'လယ်မြေ', 'လယ်', 'farm']],
  ['shop', ['ဆိုင်', 'shop']],
  ['office', ['ရုံး', 'office']],
];

// Tags — property tags TEXT[] ထဲမှ ကိုက်ညီရန် keyword များ
// ဥပမာ: "ထောင့်ကွက်" → tags ထဲမှာ 'ထောင့်ကွက်' ပါတဲ့ စာရင်းများ ရှာရန်
const TAG_KEYWORDS = [
  ['ထောင့်ကွက်', ['ထောင့်ကွက်', 'ထောင့်', 'corner']],
  ['ကားပါကင်', ['ကားပါကင်', 'ကားရပ်', 'parking']],
  ['ရေမီးစုံ', ['ရေမီးစုံ', 'ရေ/မီး']],
  ['လှပ', ['လှပ', 'လှသည်', 'သန့်ရှင်း']],
  ['ကျယ်ဝန်း', ['ကျယ်ဝန်း', 'ကျယ်သည်', 'ကျယ်']],
];

// မြန်မာလို မေးခွန်း → filter object (မြို့နယ်/ဒေသ ခွဲခြားမှုကို မပါ — ထို DB-dependent အပိုင်းကို
// route များမှ names စာရင်းဖြင့် ဖြည့်ရသည်)
//  ပြန်: { q, filters: { type, purpose, township, region, max_price, min_price, bedrooms } }
export function parseAiQuery(raw) {
  const q = normDigits(String(raw || ''));
  const filters = { type: null, purpose: null, township: '', region: '', max_price: null, min_price: null, bedrooms: null };

  // အမျိုးအစား — keyword စာရင်းမှ ပထမဆုံး ကိုက်ညီမှု
  for (const [type, words] of TYPE_KEYWORDS) {
    if (words.some((w) => q.includes(w))) { filters.type = type; break; }
  }
  // ရည်ရွယ်ချက်
  if (/ငှား/.test(q)) filters.purpose = 'rent';
  else if (/ရောင်း|အရောင်း|ဝယ်/.test(q)) filters.purpose = 'sale';
  // ဈေးနှုန်း — "N သိန်း" / "သိန်း N" (N က အောက် → max, အထက် → min)
  const budget = q.match(/(\d+(?:\.\d+)?)\s*သိန်း|သိန်း\s*(\d+(?:\.\d+)?)/);
  if (budget) {
    const n = parseFloat(budget[1] || budget[2]) * 100000;
    if (/အောက်|မကျော်|ထက် မပို/.test(q)) filters.max_price = n;
    else if (/အထက်|ကနေ|မှ စ/.test(q)) filters.min_price = n;
    else filters.max_price = n; // နံပါတ်တစ်လုံးတည်း — "ဒီအောက်" သဘော
  }
  // အိပ်ခန်း — "N လုံး" / "N ခန်း"
  const bed = q.match(/(\d+)\s*လုံး|(\d+)\s*ခန်း/);
  if (bed) filters.bedrooms = parseInt(bed[1] || bed[2], 10);
  // Tags — "ထောင့်ကွက်", "ကားပါကင်" စသည်
  for (const [tag, words] of TAG_KEYWORDS) {
    if (words.some((w) => q.includes(w))) { filters.tags = filters.tags || []; filters.tags.push(tag); break; }
  }

  return { q, filters };
}

// လူသိများသော မြို့နယ်/ဒေသ နာမည်စာရင်း (Set) မှ မေးခွန်းနှင့် အကောင်းဆုံး ကိုက်ညီသော နာမည်ကို ရွေး
// (အရှည်ဆုံး ကိုက်ညီမှု — "ချမ်းမြသာစည်" vs "မန္တလေး" — ပိုတိသော အမည် ဦးစားပေး)
export function bestNameMatch(q, names) {
  let best = '';
  for (const n of names) {
    if (n && q.includes(n) && n.length > best.length) best = n;
  }
  return best;
}
