// ============================================================
//  Excel import — ဈေးနှုန်း (သိန်း/ကျပ်) နှင့် 1 စတုရန်းပေ ဈေး guard tests
//  (lib/importMoney.js — pure · node:test)
//
//  ဖြစ်ရပ် — "ဈေးနှုန်း" ကော်လံကို သိန်းဖြင့် ရေးထားသည့် ဇယား (ဥပမာ 2,250 = သိန်း 2,250)
//  import လုပ်ချိန် ကျပ် ဟု မှားယူသဖြင့် ဈေး 100,000 ဆ သေးပြီး 1sqft ဈေး "0.00 သိန်း"
//  ဖြစ်ခဲ့သည် (လက်ဖြင့် ရိုက်သည့် ဖောင်တွင်မူ တွက်​ပေးသည်)။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  KYAT_PER_LAKH, MIN_MMK_PER_SQFT, SQFT_PER_UNIT,
  numOrNull, approxEqual, perSqftOf, resolvePriceKyat, resolvePerSqft,
} from '../src/lib/importMoney.js';

// routes/properties.js mapUnit နှင့် တူညီသော (မြန်မာ ယူနစ် → canonical) — test အတွက် အနည်းငယ်
const mapUnit = (u) => String(u || '').includes('စတုရန်းပေ') ? 'sqft' : String(u || '');

describe('importMoney — အခြေခံ ကိန်းများ', () => {
  it('1 သိန်း = 100,000 ကျပ် · sqft factor များ', () => {
    assert.equal(KYAT_PER_LAKH, 100000);
    assert.equal(SQFT_PER_UNIT.sqft, 1);
    assert.equal(SQFT_PER_UNIT.acres, 43560);
    assert.equal(MIN_MMK_PER_SQFT, 1000);
  });

  it('numOrNull — ကော်မာ ပါသော စာသားကိုပါ ဖတ်သည်', () => {
    assert.equal(numOrNull('2,250'), 2250);
    assert.equal(numOrNull(2250), 2250);
    assert.equal(numOrNull(''), null);
    assert.equal(numOrNull(null), null);
    assert.equal(numOrNull('abc'), null);
  });

  it('approxEqual — 3% အတွင်း', () => {
    assert.equal(approxEqual(94000, 93750), true);
    assert.equal(approxEqual(0.5 * KYAT_PER_LAKH, 93750), false);
    assert.equal(approxEqual(0, 0), true);
    assert.equal(approxEqual(1, 0), false);
  });
});

describe('perSqftOf — ဈေး ÷ ဧရိယာ (ကျပ်/sqft)', () => {
  it('စတုရန်းပေ', () => {
    assert.equal(perSqftOf(300000000, 2500, 'sqft'), 120000);
  });

  it('မြန်မာလို ရေးထားသော ယူနစ်ကို normalize ဖြင့် ဖြေသည်', () => {
    assert.equal(perSqftOf(225000000, 2400, 'စတုရန်းပေ', mapUnit), 93750);
  });

  it('ဧက (43560 sqft)', () => {
    assert.equal(perSqftOf(217800000, 0.5, 'acres'), 10000);
  });

  it('ဈေး/ဧရိယာ မရှိလျှင် null (မှားသော ကိန်း မထည့်ရ)', () => {
    assert.equal(perSqftOf(null, 2400, 'sqft'), null);
    assert.equal(perSqftOf(225000000, null, 'sqft'), null);
    assert.equal(perSqftOf(0, 2400, 'sqft'), null);
    assert.equal(perSqftOf(225000000, 0, 'sqft'), null);
    assert.equal(perSqftOf(225000000, 2400, 'မသိသောယူနစ်'), null);
  });
});

describe('resolvePriceKyat — "ဈေးနှုန်း" ကော်လံကို သိန်း/ကျပ် ဆုံးဖြတ်သည်', () => {
  it('price_lakh (သိန်း) ကော်လံ ဖြည့်ထားလျှင် ×100,000 (ရှိပြီးသား အပြုအမူ)', () => {
    const r = resolvePriceKyat({ price: '', priceLakh: 2250, currency: 'MMK' });
    assert.equal(r.price, 225000000);
    assert.equal(r.lakhDetected, false);
  });

  it('🆕 MMK · "ဈေးနှုန်း" 1 သိန်းအောက် ဖြစ်လျှင် — သိန်းဖြင့် ရေးထားသည် ⇒ ×100,000', () => {
    const r = resolvePriceKyat({ price: 2250, priceLakh: '', currency: 'MMK' });
    assert.equal(r.price, 225000000, '2,250 သည် သိန်း ⇒ 225,000,000 ကျပ်');
    assert.equal(r.lakhDetected, true, 'ဖော်ပြရန် flag — တိတ်တဆိတ် မပြောင်းရ');
  });

  it('ကျပ် ဖြင့် ရေးထားသော ဈေးနှုန်းများ — မထိပါ', () => {
    for (const p of [100000, 250000000, 7000000000]) {
      const r = resolvePriceKyat({ price: p, priceLakh: '', currency: 'MMK' });
      assert.equal(r.price, p, `${p} ကို မပြောင်းရ`);
      assert.equal(r.lakhDetected, false);
    }
  });

  it('နယ်စပ် — 99,999 သည် သိန်းဟု ယူသည် · 100,000 သည် ကျပ်', () => {
    assert.equal(resolvePriceKyat({ price: 99999, priceLakh: '', currency: 'MMK' }).price, 9999900000);
    assert.equal(resolvePriceKyat({ price: 100000, priceLakh: '', currency: 'MMK' }).price, 100000);
  });

  it('MMK မဟုတ်သော ငွေကြေး — ×100,000 မလုပ်ပါ', () => {
    assert.equal(resolvePriceKyat({ price: 5000, priceLakh: '', currency: 'USD' }).price, 5000);
    assert.equal(resolvePriceKyat({ price: 95000, priceLakh: '', currency: 'THB' }).price, 95000);
  });

  it('ဗလာ/သုည — null (သုည ကို ×100,000 မလုပ်ရ)', () => {
    assert.equal(resolvePriceKyat({ price: '', priceLakh: '', currency: 'MMK' }).price, null);
    assert.equal(resolvePriceKyat({ price: 0, priceLakh: '', currency: 'MMK' }).price, 0);
  });
});

describe('resolvePerSqft — ဇယားထဲက 1sqft ဈေး ကော်လံ', () => {
  it('ကော်လံ မပါ/ဗလာ → ဈေး ÷ ဧရိယာ', () => {
    assert.equal(resolvePerSqft({ explicit: '', computed: 93750 }), 93750);
    assert.equal(resolvePerSqft({ explicit: null, computed: 93750 }), 93750);
    assert.equal(resolvePerSqft({ explicit: null, computed: null }), null);
  });

  it('🆕 သိန်းဖြင့် ရေးထားသော ကော်လံ (0.94) → 94,000 ကျပ်', () => {
    assert.equal(resolvePerSqft({ explicit: 0.94, computed: 93750 }), 94000, '0.94 သိန်း = 94,000 ကျပ်');
  });

  it('ကျပ် ဖြင့် ရေးထားသော ကော်လံ (≥ 1,000) → အတိအကျ လေးစား', () => {
    assert.equal(resolvePerSqft({ explicit: 999999, computed: 120000 }), 999999);
    assert.equal(resolvePerSqft({ explicit: 145833, computed: 145833 }), 145833);
  });

  it('ကျပ် အနေဖြင့် မဖြစ်နိုင် & မကိုက် → တွက်ချက်မှုသာ အတည်', () => {
    // 0.5 သိန်း ဟု ရည်ရွယ်ထားသော်လည်း ဈေးနှင့် မကိုက် ⇒ 0.5 ကျပ် (0.00 သိန်း) မသိမ်းရ
    assert.equal(resolvePerSqft({ explicit: 0.5, computed: 120000 }), 120000);
    assert.equal(resolvePerSqft({ explicit: 800, computed: 120000 }), 120000);
  });

  it('MMK မဟုတ်သော ငွေကြေး — မူရင်းအတိုင်း အတိအကျ', () => {
    assert.equal(resolvePerSqft({ explicit: 1500, computed: 120000, currency: 'USD' }), 1500);
  });

  it('တွက်ချက်မှု မရှိလျှင် ဇယား တန်ဖိုးကို မူရင်းအတိုင်း', () => {
    assert.equal(resolvePerSqft({ explicit: 0.94, computed: null }), 0.94);
  });
});
