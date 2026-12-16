// ဈေးနှုန်း filter dropdown — သိန်း step စာရင်း (single source)
// Public Listing (/properties) နှင့် Admin Properties (/app/properties) နှစ်ခုလုံး ဤစာရင်းကို သုံးသည် —
// စာရင်း တစ်နေရာတည်း ထားမှ step များ မကွဲတော့ပါ (iMyanmarHouse /search ပုံစံ)။
//
// ⚠️ တန်ဖိုး (value) သည် **သိန်း** ဖြစ်သည် — လက်ရှိ URL param / filter state (`min_price`/`max_price`)
//    နှင့် API contract (သိန်း → lakhToKyat ဖြင့် ကျပ်အဖြစ် ပို့သည်) ကို မပြောင်းပါ။
// ⚠️ Labels တွင် ကော်မာ ထည့်၍ ပြသည် (1000 → "1,000 (သိန်း)") — value ကိုမူ raw သိန်းဂဏန်း အတိုင်းသာ ပို့သည်။
export const PRICE_LAKH_STEPS = [
  100, 200, 300, 400, 500, 600, 700, 800, 900, 1000,
  1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 6000, 7000, 8000, 9000, 10000,
  20000, 30000, 40000, 50000, 75000, 100000,
];

export const MAX_PRICE_LAKH_STEP = PRICE_LAKH_STEPS[PRICE_LAKH_STEPS.length - 1];

// သိန်း ဂဏန်း → ကော်မာ ပါသော ပြသ စာသား ("သိန်း" အဆုံး စကားလုံးကို caller က t() ဖြတ်ပြီး ပေးသည် —
// ဘာသာစကား ၃ မျိုးလုံး အလိုက် မှန်စေရန်။ မပေးလျှင် မြန်မာ default)
const lakhLabel = (step, unitWord) => `${Number(step).toLocaleString('en-US')} (${unitWord})`;

/**
 * SearchableSelect အတွက် option စာရင်း ပြန်ပေးသည် — [{ value: '1000', label: '1,000 (သိန်း)' }, …]
 *
 * @param {string|number} currentValue — လက်ရှိ ရွေးထားသော သိန်း တန်ဖိုး (URL param / filter state)
 * @param {string} unitWord — "သိန်း" ၏ ဘာသာပြန်ပြီးသား စကားလုံး (ဥပမာ t('သိန်း'))
 * @param {{ andAbove?: string }} [opts] — ပေးလျှင် အမြင့်ဆုံး step ကို "100,000 (သိန်း) နှင့်အထက်" ပုံစံ ပြသည်
 *   (iMyanmarHouse ၏ max_price dropdown နည်းတူ — အမြင့်ဆုံး တန်ဖိုးနှင့် အထက် အားလုံး ပါဝင်စေရန်)
 *
 * ⚠️ Legacy/custom တန်ဖိုး — step စာရင်းထဲ မပါသော တန်ဖိုး (ဥပမာ သိမ်းထားသော link `?min_price=1234`
 *    သို့မဟုတ် ယခင် number input ဖြင့် ရိုက်ထားသော တန်ဖိုး) ရှိလျှင် ထိုတန်ဖိုးကို option အဖြစ် ထည့်ပေးသည် —
 *    မထည့်လျှင် SearchableSelect trigger တွင် raw ဂဏန်းသာ ပေါ်ပြီး "(သိန်း)" မပါဘဲ ရွေးထားသည်ကို ဖတ်ရခက်စေသည်။
 *    ထည့်ထားသော option ကို ရွေးထားသည့်အတိုင်း ဆက်သုံးနိုင်သည် (ပြောင်းလဲရန် လိုအပ် မှသာ ရွေးပြောင်းပါ)။
 */
export function priceLakhOptions(currentValue = '', unitWord = 'သိန်း', opts = {}) {
  const options = PRICE_LAKH_STEPS.map((step) => ({
    value: String(step),
    label: step === MAX_PRICE_LAKH_STEP && opts.andAbove
      ? `${lakhLabel(step, unitWord)} ${opts.andAbove}`
      : lakhLabel(step, unitWord),
  }));

  const cur = String(currentValue ?? '').trim();
  if (!cur) return options;
  if (options.some((o) => o.value === cur)) return options;

  const num = Number(cur);
  const custom = Number.isFinite(num)
    ? { value: cur, label: lakhLabel(num, unitWord) }
    : { value: cur, label: cur };
  // အကြီးသေးအစဉ် ထိန်းရန် — custom တန်ဖိုးကို မှန်ကန်သော နေရာတွင် ထည့်သည်
  const idx = options.findIndex((o) => Number(o.value) > num);
  if (idx === -1) options.push(custom); else options.splice(idx, 0, custom);
  return options;
}
