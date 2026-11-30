// ============================================================
//  ငွေပမာဏ ယူနစ် ထည့်သွင်းမှု (KYAT_UNITS · kyatToUnit · unitToKyat)
//
//  ကြော်ငြာဈေး/ဈေးနှုန်း ထည့်သည့်နေရာများတွင် ဂဏန်း ရှည်ရှည် (1,500,000,000) ရိုက်ရန် မလိုဘဲ
//  ယူနစ် (သိန်း/သန်း/ကုဋေ) ရွေးပြီး ဂဏန်းသာ ရိုက်နိုင်သည် — "15000" + "သိန်း" = 15,000 သိန်း။
//
//  ⚠️ အရေးကြီးဆုံး စည်းမျဉ်း — DB/API သို့ **ကျပ် (base)** အဖြစ်သာ ပို့ရမည်။
//     (ads.price · properties.price များကို ဈေးနှိုင်းယှဉ်မှု · trend % · price-alert တွက်ရာတွင်
//      အလုံးစုံ ကျပ် တန်ဖိုးအဖြစ် တိုက်ရိုက် နှိုင်းယှဉ်သည် — ယူနစ်အလိုက် သိမ်းလျှင် မှားမည်။)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KYAT_UNITS, kyatUnitFactor, kyatToUnit, unitToKyat } from '../components/Labels.jsx';
import { setMoneyUnit, formatMMKAmount } from '../api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// ကြော်ငြာဖောင် (MarketWatch) — ယူနစ်ရွေးချယ်မှု ပြန်မပျက်စေရန် source ကို text အဖြစ် စစ်သည်
// (AddAdModal က export မလုပ်သဖြင့် render စစ်လို့ မရ · css test များနည်းတူ)
const MARKET_WATCH = fs.readFileSync(path.join(__dirname, '..', 'pages', 'admin', 'MarketWatch.jsx'), 'utf8');
const PROPERTY_FORM = fs.readFileSync(path.join(__dirname, '..', 'pages', 'admin', 'PropertyForm.jsx'), 'utf8');
const TRANSACTIONS = fs.readFileSync(path.join(__dirname, '..', 'pages', 'admin', 'Transactions.jsx'), 'utf8');
// 2026-11-28 — AdminPanel module ခွဲပြီး (2,398 → 88 လိုင်း) "ငွေပမာဏ ပြသယူနစ်" selector သည်
// `pages/admin/panel/SettingsTab.jsx` (System tab) သို့ ရွှေ့သွားသည် — စစ်ချက် အတူတူ။
const ADMIN_PANEL = fs.readFileSync(path.join(__dirname, '..', 'pages', 'admin', 'panel', 'SettingsTab.jsx'), 'utf8');

describe('KYAT_UNITS — ယူနစ် ဇယား', () => {
  test('ရွေးနိုင်သည့် ယူနစ် — ကျပ် နှင့် သိန်း သာ (သန်း/ကုဋေ ဖြုတ်ပြီး)', () => {
    expect(KYAT_UNITS.map((u) => u.value)).toEqual(['kyat', 'lakh']);
    expect(kyatUnitFactor('kyat')).toBe(1);
    expect(kyatUnitFactor('lakh')).toBe(100000);
  });

  test('ယူနစ်ဟောင်း (million/crore) — ရွေးစရာစာရင်းမှ ဖြုတ်ပြီးသော်လည်း အချိုး မှန်နေဆဲ', () => {
    // ဆက်တင်/ဖောင်တွင် 'million'/'crore' ကျန်ခဲ့လျှင် 1 ကျပ် အဖြစ် မှားယူလျှင် ဈေးလုံးဝ မှားမည်
    expect(kyatUnitFactor('million')).toBe(1000000);
    expect(kyatUnitFactor('crore')).toBe(10000000);
  });

  test('မသိသော ယူနစ် → 1 (ကျပ်) — crash မဖြစ်ရ', () => {
    expect(kyatUnitFactor('unknown')).toBe(1);
    expect(kyatUnitFactor(undefined)).toBe(1);
  });
});

describe('unitToKyat — ယူနစ် + ဂဏန်း → ကျပ် (base)', () => {
  test('"15000" + သိန်း → 1,500,000,000 ကျပ် (user ဆိုလိုသည့်အတိုင်း)', () => {
    expect(unitToKyat('15000', 'lakh')).toBe('1500000000');
  });

  test('ကျပ်/သိန်း အလိုက် မှန်ကန်သည် (ယူနစ်ဟောင်း million/crore လည်း မှန်ဆဲ)', () => {
    expect(unitToKyat('1500000000', 'kyat')).toBe('1500000000');
    expect(unitToKyat('15000', 'lakh')).toBe('1500000000');
    expect(unitToKyat('1500', 'million')).toBe('1500000000');   // legacy
    expect(unitToKyat('150', 'crore')).toBe('1500000000');      // legacy
  });

  test('ဒဿမ ဂဏန်း (ဥပမာ 12.92 သိန်း) → ကိန်းပြည့် ကျပ်', () => {
    expect(unitToKyat('12.92', 'lakh')).toBe('1292000');
  });

  test('comma ပါလာလည်း ဖတ်နိုင်သည် · ဗလာ/မမှန် → \'\' (input ဗလာ ထားနိုင်ရန်)', () => {
    expect(unitToKyat('1,500', 'lakh')).toBe('150000000');
    expect(unitToKyat('', 'lakh')).toBe('');
    expect(unitToKyat(null, 'lakh')).toBe('');
    expect(unitToKyat('abc', 'lakh')).toBe('');
  });
});

describe('kyatToUnit — ကျပ် → ရွေးထားသော ယူနစ်၏ ဂဏန်း (edit ဖွင့်ချိန်)', () => {
  test('1,500,000,000 ကျပ် → သိန်း 15000 · ကျပ် 1500000000 (ယူနစ်ဟောင်း လည်း မှန်ဆဲ)', () => {
    expect(kyatToUnit(1500000000, 'lakh')).toBe('15000');
    expect(kyatToUnit(1500000000, 'kyat')).toBe('1500000000');
    expect(kyatToUnit(1500000000, 'million')).toBe('1500');   // legacy
    expect(kyatToUnit(1500000000, 'crore')).toBe('150');      // legacy
  });

  test('ဒဿမ (မ)ပြတ်လျှင် ၂ နေရာအထိသာ — 1,449,996 ကျပ် → 14.5 သိန်း', () => {
    expect(kyatToUnit(1449996, 'lakh')).toBe('14.5');
  });

  test('value မရှိ/မမှန် → \'\'', () => {
    expect(kyatToUnit(null, 'lakh')).toBe('');
    expect(kyatToUnit('', 'lakh')).toBe('');
    expect(kyatToUnit('abc', 'lakh')).toBe('');
  });
});

describe('ကြော်ငြာဖောင် (MarketWatch) — ယူနစ် ရွေးချယ်မှု တပ်ဆင်ထားသည်', () => {
  test('ဈေးနှုန်း field တွင် ယူနစ် selector (KYAT_UNITS) ပြသည်', () => {
    expect(MARKET_WATCH).toMatch(/KYAT_UNITS\.map/);
    expect(MARKET_WATCH).toMatch(/changePriceUnit/);
  });

  test('submit တွင် ရွေးထားသော ယူနစ်ဖြင့် ကျပ် ပြောင်းပို့သည် (ယူနစ်လိုက် သိမ်း မဟုတ်)', () => {
    expect(MARKET_WATCH, 'ယူနစ် + ဂဏန်း → ကျပ် ပြောင်းမှု ပျောက်နေသည်').toMatch(/unitToKyat\(priceInput, priceUnit\)/);
    // ရှေးလို form.price ကို တိုက်ရိုက် ပို့ခြင်း (ယူနစ် လုံးဝ မပါ) ပြန်မဖြစ်ရ
    expect(MARKET_WATCH).not.toMatch(/price: form\.price === '' \? null : form\.price/);
  });

  test('edit ဖွင့်ချိန် ကျပ် → ယူနစ် ဂဏန်း ပြန်ပြောင်းပြသည်', () => {
    expect(MARKET_WATCH).toMatch(/kyatToUnit\(editing\.price/);
  });
});

describe('အိမ်ခြံမြေ ဖောင် (PropertyForm) — ယူနစ် လေးမျိုး', () => {
  test('ဈေးနှုန်း/ငှားဈေး/ကြော်ငြာဈေး KYAT_UNITS ဇယားကို သုံးသည် (ကျပ်/သိန်း ရွေးနိုင်)', () => {
    expect(PROPERTY_FORM).toMatch(/PRICE_UNIT_OPTIONS\s*=\s*KYAT_UNITS\.map/);
    // selector သုံးခု (price_unit · rent_unit · ad_unit) — သုံးခုလုံး ဇယားတူ သုံးရမည်
    expect((PROPERTY_FORM.match(/options=\{PRICE_UNIT_OPTIONS\}/g) || []).length).toBe(3);
  });

  test('default ယူနစ် (defUnit) သတ်မှတ်ထားသည် — ကြော်ငြာဈေး row များ crash မဖြစ်ရ', () => {
    expect(PROPERTY_FORM, 'defUnit ကို သုံးနေပြီး သတ်မှတ်မထားပါ — render တွင် ပျက်မည်').toMatch(/const defUnit = .*settings\?\.money_unit/s);
  });

  test('ကြော်ငြာဈေး (ad_price) သည် အမြဲ ကျပ် (base) အဖြစ် သိမ်းသည် — trend တွက်ချက်မှု မပျက်ရ', () => {
    // ရိုက်ထည့်သည့်အခါ ရွေးထားသော ယူနစ် → ကျပ် · ပြသသည့်အခါ ကျပ် → ရွေးထားသော ယူနစ်
    expect(PROPERTY_FORM).toMatch(/unitToKyat\(v, ad\.ad_unit \|\| defUnit\)/);
    expect(PROPERTY_FORM).toMatch(/kyatToUnit\(ad\.ad_price, ad\.ad_unit \|\| defUnit\)/);
  });

  test('ကျပ်/သိန်း/သန်း/ကုဋေ → ကျပ် ပြောင်းမှုသည် unitToKyat ကို သုံးသည် (lakh-only ဟောင်း မဟုတ်)', () => {
    expect(PROPERTY_FORM).toMatch(/unitToKyat\(v, unit\)/);
    expect(PROPERTY_FORM).not.toMatch(/unit === 'lakh' \? n \* 100000 : n/);
  });

  test('hint တွင် ရွေးထားသော ယူနစ်အလိုက် တန်ဖိုး ပြသည်', () => {
    expect(PROPERTY_FORM).toMatch(/priceHint\(form\.price, form\.currency, form\.price_unit\)/);
    expect(PROPERTY_FORM).toMatch(/priceHint\(form\.rent_price, form\.currency, form\.rent_unit\)/);
  });
});

describe('ရောင်း/ငှား မှတ်တမ်း (Transactions) — ယူနစ် လေးမျိုး', () => {
  test('ပမာဏ field တွင် KYAT_UNITS ဇယားနှင့် unitToKyat/kyatToUnit ကို သုံးသည်', () => {
    expect(TRANSACTIONS).toMatch(/unitOptions\s*=\s*KYAT_UNITS\.map/);
    expect(TRANSACTIONS).toMatch(/price: unitToKyat\(v, unit\)/);
    expect(TRANSACTIONS).toMatch(/displayPrice = \(kyat, unit\) => kyatToUnit\(kyat, unit\)/);
  });
});

describe('ယူနစ် ပြောင်းလဲမှု — တန်ဖိုး မပျောက်ရ', () => {
  test('15000 သိန်း ⇄ ကျပ် — ပြန်လှည့်လျှင် မူရင်းအတိုင်း', () => {
    const kyat = unitToKyat('15000', 'lakh');
    expect(kyat).toBe('1500000000');
    expect(kyatToUnit(kyat, 'lakh')).toBe('15000');
    expect(kyatToUnit(kyat, 'kyat')).toBe('1500000000');
    expect(unitToKyat(kyatToUnit(kyat, 'lakh'), 'lakh')).toBe(kyat);
    // ယူနစ်ဟောင်း (crore) တန်ဖိုးများ ကျန်နေရင်လည်း တန်ဖိုး တူညီစွာ ပြောင်းရမည်
    expect(kyatToUnit(kyat, 'crore')).toBe('150');
    expect(unitToKyat('150', 'crore')).toBe(kyat);
  });
});

describe('ပြသယူနစ် (api) — ကျပ် · သိန်း သာ', () => {
  test('ဆက်တင်ဟောင်း (million/crore) ရှိလျှင်ပါ သိန်း အဖြစ်သာ ပြ', () => {
    setMoneyUnit('million');   // ဆက်တင်ဟောင်း — သန်း ဖြုတ်ပြီးဖြစ်လို့ သိန်း သို့ ချိန်သည်
    expect(formatMMKAmount(1930000000)).toMatch(/^19,300 /);
    setMoneyUnit('kyat');      // ကျပ် အလုံးစုံ
    expect(formatMMKAmount(1000000)).toBe('1,000,000');
    setMoneyUnit('lakh');      // ကျန် test များအတွက် မူရင်းသို့ ပြန်ချိန်
  });

  test('Admin ဆက်တင် (ငွေပမာဏ ပြသယူနစ် — panel/SettingsTab) တွင်လည်း သန်း/ကုဋေ ရွေးစရာ မပါတော့ပါ', () => {
    const line = ADMIN_PANEL.split('\n').find((l) => l.includes('money_unit') && l.includes('SearchableSelect'));
    expect(line, 'ပြသယူနစ် selector မတွေ့ပါ').toBeTruthy();
    expect(line).toMatch(/value: 'lakh'/);
    expect(line).toMatch(/value: 'kyat'/);
    expect(line, 'သန်း/ကုဋေ ရွေးစရာ ပြန်ပါလာသည်').not.toMatch(/'million'|'crore'/);
  });
});
