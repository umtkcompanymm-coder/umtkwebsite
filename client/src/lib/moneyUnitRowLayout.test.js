// ============================================================
//  ဈေးရိုက်ကွက် — ယူနစ်နှင့် ငွေကြေး ကပ်လျက် (ကော်လံ သီးသန့် မလိုတော့)
//
//  ငွေပမာဏ ထည့်သည့်နေရာတိုင်း (ဈေးနှုန်း · ကြော်ငြာဈေး · ရောင်း/ငှားပမာဏ) တွင်
//  [ဂဏန်း] [ယူနစ်] [ငွေကြေး] ဟု တစ်တန်းတည်း ကပ်လျက် ရှိရမည် —
//  ငွေကြေးအတွက် အကျယ်ကြီး ကော်လံ သီးသန့် မဖြစ်ရ (နေရာ ကုန်၍ ဖောင်ရှည်လွန်းသည်)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const PROPERTY_FORM = read('pages/admin/PropertyForm.jsx');
const TRANSACTIONS = read('pages/admin/Transactions.jsx');
const MARKET_WATCH = read('pages/admin/MarketWatch.jsx');

// ယူနစ် selector ရှိသည့် တန်း (row) တစ်ခုလုံး၏ စာသား — ယူနစ်နှင့် ငွေကြေး တစ်တန်းတည်း ရှိ/မရှိ စစ်ရန်
function priceRowBlock(src, unitMarker, from = 0) {
  const i = src.indexOf(unitMarker, from);
  if (i < 0) return '';
  const start = src.lastIndexOf('<div className="row"', i);
  const end = src.indexOf('</div>', i);
  return src.slice(start === -1 ? i : start, end === -1 ? i + 500 : end);
}

describe('ဈေးရိုက်ကွက် — ယူနစ်နှင့် ငွေကြေး ကပ်လျက်', () => {
  test('ငွေကြေးအတွက် ကော်လံသီးသန့် ကွက် (<label>ငွေကြေး</label>) မရှိတော့ပါ', () => {
    // ငွေကြေး ရွေးသည့်ကွက် သီးသန့် ပြန်ဖြစ်လာလျှင် ဖောင်ရှည်လွန်းသွားမည်
    expect(PROPERTY_FORM).not.toMatch(/<label>\{t\('ငွေကြေး'\)\}<\/label>/);
    expect(TRANSACTIONS).not.toMatch(/<label>\{tr\('ငွေကြေး'\)\}<\/label>/);
    expect(MARKET_WATCH).not.toMatch(/<label>\{t\('ငွေကြေး'\)\}<\/label>/);
  });

  test('ဈေးနှုန်း (PropertyForm) — [ဂဏန်း][ယူနစ်][ငွေကြေး] တစ်တန်းတည်း', () => {
    const priceRow = priceRowBlock(PROPERTY_FORM, 'options={PRICE_UNIT_OPTIONS}');
    expect(priceRow, 'ယူနစ်နှင့် ငွေကြေး တစ်တန်းတည်း မဟုတ်တော့ပါ').toMatch(/PRICE_UNIT_OPTIONS/);
    expect(priceRow).toMatch(/allCurrencies/);
    // ငွေကြေး ပြောင်းလျှင် ဈေးကို ရှင်းသည့် handler ပါရမည် (ယခင်အတိုင်း)
    expect(priceRow).toMatch(/setCurrency\(v\)/);
  });

  test('ကြော်ငြာဈေး (MarketWatch) — ယူနစ်နှင့် ငွေကြေး တစ်တန်းတည်း', () => {
    const row = priceRowBlock(MARKET_WATCH, 'KYAT_UNITS.map');
    expect(row).toMatch(/KYAT_UNITS/);
    expect(row, 'ကြော်ငြာ ငွေကြေး selector သည် ဈေးရိုက်ကွက်နှင့် တစ်တန်းတည်း ဖြစ်ရမည်').toMatch(/'MMK', 'USD', 'THB', 'SGD'/);
    expect(row).toMatch(/changeCurrency/);
  });

  test('ရောင်း/ငှား ပမာဏ (Transactions) — ယူနစ်နှင့် ငွေကြေး တစ်တန်းတည်း', () => {
    const row = priceRowBlock(TRANSACTIONS, 'options={unitOptions}');
    expect(row).toMatch(/unitOptions/);
    expect(row, 'ငွေကြေး selector သည် ပမာဏရိုက်ကွက်နှင့် တစ်တန်းတည်း ဖြစ်ရမည်').toMatch(/'MMK', 'USD', 'THB', 'SGD', 'EUR', 'JPY'/);
  });

  test('MMK မဟုတ်လျှင် ယူနစ် selector မပြ — ဂဏန်းကွက်သာ (ငွေကြေးကွက် ရှိပြီးသား)', () => {
    // ယူနစ်သည် မြန်မာကျပ် သီးသန့် — USD/THB အတွက် သိန်း/ကုဋေ မပြနိုင်ရ
    expect(TRANSACTIONS).toMatch(/\{form\.currency === 'MMK' && \(/);
    expect(MARKET_WATCH).toMatch(/\{isMmk && \(/);
    expect(PROPERTY_FORM).toMatch(/\{form\.currency === 'MMK' && \(\s*<SearchableSelect style=\{\{ width: 104/);
  });
});
