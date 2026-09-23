// ============================================================
//  Excel import — "ဈေးနှုန်း" ကော်လံ စစ်ဆေးမှု (pure · Node/DOM မလို · test လွယ်)
// ------------------------------------------------------------
//  မြန်မာ ဇယားများတွင် "ဈေးနှုန်း" ကို **သိန်း** ဖြင့် ရေးလေ့ ရှိသည် (ဥပမာ 2,250 = သိန်း 2,250)။
//  Admin ဖောင် (လက်ဖြင့် ရိုက်) ကတော့ သိန်းကို ကျပ် အဖြစ် ပြောင်းသိမ်းသည်။
//  Import လုပ်ချိန်တွင်လည်း ထို အလေ့အကျင့်ကို မှတ်မိစေရန် — server (lib/importMoney.js) က
//  MMK တွင် 1 သိန်း (100,000 ကျပ်) အောက် ဈေးနှုန်းကို သိန်းအဖြစ် ယူသည်။
//
//  ဤ module က မြေပုံဆွဲ အဆင့်တွင် **မတင်သွင်းမီ** အသုံးပြုသူကို ပြရန် —
//  ရွေးထားသည့် "ဈေးနှုန်း" ကော်လံ၏ နမူနာတန်ဖိုးများက သိန်းဖြင့် ရေးထားသလား ဆုံးဖြတ်သည်။
// ============================================================

/** 1 သိန်း = 100,000 ကျပ် — server/src/lib/importMoney.js နှင့် တူညီရမည် */
export const KYAT_PER_LAKH = 100000;

/** ' 2,250 ' → 2250 · '' / 'abc' → null */
export function parseNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = parseFloat(String(v).replace(/,/g, '').trim());
  return isNaN(n) ? null : n;
}

/**
 * Column တစ်ခုအတွက် နမူနာတန်ဖိုးများ (အနည်းဆုံး ၁ ခု ဖြည့်ထား) အားလုံး
 * `0 < v < 100,000` ဖြစ်လျှင် — ထို ကော်လံသည် **သိန်း** ဖြင့် ရေးထားသည် ဟု ယူသည်။
 * @param {Array<Object>} sample — import preview ၏ နမူနာ row များ
 * @param {string} column — ကော်လံအမည် (မရွေးထားလျှင် '' → false)
 * @param {number} max — စစ်မည့် row အရေအတွက် အများဆုံး (default 5)
 */
export function looksLikeLakh(sample, column, max = 5) {
  if (!column || !Array.isArray(sample) || sample.length === 0) return false;
  const vals = sample.slice(0, max).map((row) => parseNum(row ? row[column] : null)).filter((n) => n !== null);
  if (vals.length === 0) return false; // တန်ဖိုး လုံးဝ မဖြည့်ထား → မခန့်မှန်းနိုင်
  return vals.every((n) => n > 0 && n < KYAT_PER_LAKH);
}
