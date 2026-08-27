// ============================================================
//  Exchange Rates (ငွေလဲနှုန်း) — MMK per 1 unit
//  ရည်ရွယ်ချက်: Website ၏ ဈေးစစ်ထုတ်မှု (အကြောင်းကြားချက် max သိန်း စသည်) သည် ကျပ် (MMK) ဖြင့်
//  နှိုင်းယှဉ်သည် — USD/THB/CNY/SGD/EUR/JPY ဖြင့် သွင်းထားသော အိမ်ခြံမြေစာရင်းများကို ကျပ်သို့
//  ပြောင်း၍ နှိုင်းယှဉ်ရန် ဤ rates ကို သုံးသည်။
//  တန်ဖိုးများကို Admin → ဆက်တင် → စနစ်ဆက်တင်များ (Exchange Rates) တွင် ပြင်ဆင်နိုင်သည် —
//  သိမ်းထားသော မရှိလျှင် အောက်ပါ default များ သုံးသည်။
// ============================================================
import { q1 } from '../db.js';

export const DEFAULT_EXCHANGE_RATES = {
  USD: 2900,   // 1 USD ≈ 2,900 ကျပ်
  THB: 85,     // 1 THB ≈ 85 ကျပ်
  CNY: 400,    // 1 CNY ≈ 400 ကျပ်
  SGD: 2200,   // 1 SGD ≈ 2,200 ကျပ်
  EUR: 3200,   // 1 EUR ≈ 3,200 ကျပ်
  JPY: 20,     // 1 JPY ≈ 20 ကျပ်
};

// ငွေလဲနှုန်း — settings မှ ဖတ် (cache ၆၀ စက္ကန့်) · DB မှာ မသိမ်းရသေးလျှင် default သုံး
const CACHE = { t: 0, rates: null };
export async function getExchangeRates(force = false) {
  if (!force && CACHE.rates && Date.now() - CACHE.t < 60000) return CACHE.rates;
  let db = {};
  try {
    const row = await q1(`SELECT value FROM settings WHERE key = 'exchange_rates'`);
    if (row?.value) db = JSON.parse(row.value) || {};
  } catch { /* settings မရှိသေး — default သုံး */ }
  const rates = { ...DEFAULT_EXCHANGE_RATES, ...db };
  CACHE.rates = rates;
  CACHE.t = Date.now();
  return rates;
}

// Foreign currency price → MMK (ကျပ်) · MMK ဖြစ်လျှင် တန်ဖိုးအတိုင်း
// rate မရှိသော ငွေကြေး → null (နှိုင်းယှဉ်၍မရ — caller က ခွင့်ပြု/ထုတ် ဆုံးဖြတ်)
export async function priceToKyat(price, currency) {
  if (price === null || price === undefined || price === '') return null;
  if (!currency || String(currency).toUpperCase() === 'MMK') return Number(price);
  const rates = await getExchangeRates();
  const rate = Number(rates[String(currency).toUpperCase()]);
  if (!(rate > 0)) return null;
  return Number(price) * rate;
}

// ငွေကြေး သင်္ကေတ — notification/display တွင် သုံး (client api.js fmtMoney နှင့် တူညီ)
export function currencySymbol(currency) {
  const c = String(currency || '').toUpperCase();
  if (c === 'USD') return '$';
  if (c === 'THB') return '฿';
  if (c === 'CNY') return 'CN¥';
  if (c === 'SGD') return 'S$';
  if (c === 'EUR') return '€';
  if (c === 'JPY') return '¥';
  return '';
}

// Notification/display အတွက် ဈေးစာသား — MMK → သိန်း · အခြား → သင်္ကေတ + တန်ဖိုး
export function priceTextFor(price, currency) {
  if (price === null || price === undefined || price === '') return '';
  if (!currency || String(currency).toUpperCase() === 'MMK') {
    return `${Math.round(Number(price) / 100000).toLocaleString()} သိန်း`;
  }
  return `${currencySymbol(currency)}${Number(price).toLocaleString()}`;
}
