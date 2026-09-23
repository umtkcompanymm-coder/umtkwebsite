// ============================================================
//  💰 Excel မှ သွင်းခဲ့သော ဈေးနှုန်း/1sqft ဈေး — ပြန်တွက် စီမံချက် guard tests
//  (lib/propertyPriceRepair.js — pure · node:test)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LOW_PRICE_LAKH, RULES, planPropertyRepair, sameMoney, summarizePlan } from '../src/lib/propertyPriceRepair.js';

const row = (over = {}) => ({
  id: 11, code: 'UMTK-0011', title: 'မြေကွက်', currency: 'MMK',
  price: 225000000, area_value: 2400, area_unit: 'sqft', price_per_sqft: 93750,
  ...over,
});

describe('planPropertyRepair — Excel မှ မှားသွင်းခဲ့သည့် row', () => {
  it('🆕 ဈေးနှုန်း < 1 သိန်း ⇒ ×100,000 + 1sqft ဈေး ပြန် တွက် (အသုံးပြုသူ၏ ဖြစ်ရပ်)', () => {
    const p = planPropertyRepair(row({ price: 2250, price_per_sqft: 1 }));
    assert.deepEqual(p.actions, ['price-lakh', 'per-sqft']);
    assert.equal(p.to.price, 225000000, '2,250 သိန်း → ကျပ် 225,000,000');
    assert.equal(p.to.price_per_sqft, 93750, '0.94 သိန်း → 93,750 ကျပ်');
    assert.equal(p.inconsistent, false);
  });

  it('1sqft ဈေး ဗလာ ⇒ ဖည့် (ဈေးနှုန်း မပြောင်း)', () => {
    const p = planPropertyRepair(row({ price_per_sqft: null }));
    assert.deepEqual(p.actions, ['per-sqft']);
    assert.equal(p.to.price, 225000000);
    assert.equal(p.to.price_per_sqft, 93750);
  });

  it('1sqft ဈေး 0.94 (သိန်း ကော်လံ ဖြစ်ခဲ့) ⇒ အစားထိုး', () => {
    const p = planPropertyRepair(row({ price_per_sqft: 0.94 }));
    assert.deepEqual(p.actions, ['per-sqft']);
    assert.equal(p.to.price_per_sqft, 93750);
  });

  it('မှန်နေသော row (ကျပ် ဈေး + 1sqft ≥ 1,000) ⇒ ဘာမှ မလုပ် (idempotent)', () => {
    const p = planPropertyRepair(row());
    assert.deepEqual(p.actions, []);
    assert.equal(p.to.price, p.from.price);
    assert.equal(p.to.price_per_sqft, p.from.price_per_sqft);
  });

  it('ပြန်တွက်ပြီးသား row ကို ထပ် run လျှင် ဘာမှ မရှာ (idempotent)', () => {
    const once = planPropertyRepair(row({ price: 2250, price_per_sqft: 1 }));
    const twice = planPropertyRepair(row({ price: once.to.price, price_per_sqft: once.to.price_per_sqft }));
    assert.deepEqual(twice.actions, []);
  });

  it('1sqft ဈေး < 1,000 ဖြစ်သော်လည်း တွက်ချက်မှုနှင့် တူလျှင် မထိ (ဥပမာ လယ်မြေ 230 ကျပ်/sqft)', () => {
    const p = planPropertyRepair(row({ price: 5000000, area_value: 21780, area_unit: 'sqft', price_per_sqft: 230 }));
    assert.deepEqual(p.actions, []);
    assert.equal(p.computed, 230);
  });

  it('ဧက ယူနစ် — 0.5 ဧက = 21,780 sqft', () => {
    const p = planPropertyRepair(row({ price: 3000, area_value: 0.5, area_unit: 'acres', price_per_sqft: null }));
    assert.deepEqual(p.actions, ['price-lakh', 'per-sqft']);
    assert.equal(p.to.price, 300000000);
    assert.equal(p.to.price_per_sqft, Math.round(300000000 / 21780));
  });

  it('ဈေး/ဧရိယာ လွတ်နေလျှင် 1sqft တွက်မရ — note သာ', () => {
    const p = planPropertyRepair(row({ price: 225000000, area_value: null, price_per_sqft: null }));
    assert.deepEqual(p.actions, []);
    assert.equal(p.computed, null);
    assert.match(p.notes.join(' '), /တွက်မရ/);
  });

  it('ဈေးနှုန်း 0 / အနုတ် ⇒ ×100,000 မလုပ်ရ', () => {
    assert.deepEqual(planPropertyRepair(row({ price: 0, price_per_sqft: null })).actions, []);
    assert.deepEqual(planPropertyRepair(row({ price: -5, price_per_sqft: null })).actions, []);
  });

  it('MMK မဟုတ်သော ငွေကြေး ⇒ skip (5,000 USD ကို ×100,000 မလုပ်ရ)', () => {
    for (const currency of ['USD', 'THB', 'SGD', 'usd']) {
      const p = planPropertyRepair(row({ currency, price: 5000, price_per_sqft: null }));
      assert.equal(p.skip, 'non-mmk', `${currency} ကို skip ရမည်`);
      assert.deepEqual(p.actions, []);
      assert.equal(p.to.price, 5000);
    }
  });

  it('🔎 1sqft ဈေး ≥ 1,000 ဖြစ်သော်လည်း တွက်ချက်မှုနှင့် ၃ ဆ ကျော် ကွာ ⇒ inconsistent (မပြင်)', () => {
    const p = planPropertyRepair(row({ price_per_sqft: 500000 })); // 93,750 နှင့် 5.3× ကွာ
    assert.deepEqual(p.actions, [], 'ကိုယ်တိုင် ထည့်ထားနိုင်သဖြင့် မပြင်ရ');
    assert.equal(p.inconsistent, true);
  });

  it('🔎 ဈေးနှုန်း 10 သိန်းအောက် ⇒ lowPrice · 1sqft ကိုပါ မတွက်ရ (ကိုယ်တိုင် စစ်ရန်)', () => {
    // 300,000 ကျပ် (3 သိန်း) — 1 သိန်းအောက် မဟုတ်သဖြင့် စည်းမျဉ်း ① မမိ · သတင်းပို့ရုံ
    const p = planPropertyRepair(row({ price: 300000, price_per_sqft: null, area_value: 1850 }));
    assert.equal(p.lowPrice, true);
    assert.equal(p.to.price, 300000, 'ဈေးနှုန်း မပြောင်း (ကိုယ်တိုင် ဆုံးဖြတ်ရန်)');
    assert.deepEqual(p.actions, [], 'မှားနိုင်သည့် ဈေးမှ ဆင်းသက်သည့် 1sqft ဈေး မရေးရ');
    assert.equal(p.to.price_per_sqft, null, '1sqft ဈေး ဖည့်မရ');
    assert.match(p.notes.join(' '), /ဈေးနှုန်းကို အရင် စစ်ပါ/);
    assert.equal(p.inconsistent, false, 'lowPrice row ကို inconsistent အဖြစ် ထပ် မရေတွက်ရ');
    assert.equal(LOW_PRICE_LAKH, 10);
    // ဈေးနှုန်း မှန်ပြီး 1sqft ဈေး မှားနေလျှင်လည် lowPrice အခြေအနေတွင် မထိ (နောက်မှ ပြန် run)
    const q = planPropertyRepair(row({ price: 500000, price_per_sqft: 1, area_value: 1850 }));
    assert.deepEqual(q.actions, []);
    assert.equal(q.to.price_per_sqft, 1);
    // သိန်း 2,250 → 225,000,000 (ပြီးသား မှန်သော row) ⇒ lowPrice false
    assert.equal(planPropertyRepair(row({ price: 225000000 })).lowPrice, false);
    // 5 သိန်း (500,000 ကျပ်) — စည်းမျဉ်း ① မမိ (1 သိန်းအောက် မဟုတ်) သို့သော် 10 သိန်းအောက် ⇒ သတင်းပို့သည်
    assert.equal(planPropertyRepair(row({ price: 500000, price_per_sqft: null })).lowPrice, true);
  });
});

describe('planPropertyRepair — စည်းမျဉ်း ရွေးချယ်မှု', () => {
  it('--rules=price-lakh ⇒ 1sqft ကို မထိ', () => {
    const p = planPropertyRepair(row({ price: 2250, price_per_sqft: 1 }), { rules: ['price-lakh'] });
    assert.deepEqual(p.actions, ['price-lakh']);
    assert.equal(p.to.price_per_sqft, 1, 'ရွေးမထားသည့် စည်းမျဉ်း မလုပ်');
  });

  it('--rules=per-sqft ⇒ ဈေးနှုန်း မထိ', () => {
    const p = planPropertyRepair(row({ price: 225000000, price_per_sqft: 0.94 }), { rules: ['per-sqft'] });
    assert.equal(p.to.price, 225000000, 'ဈေးနှုန်း မပြောင်း');
    assert.deepEqual(p.actions, ['per-sqft']);
    assert.equal(p.to.price_per_sqft, 93750);
    // ဈေးနှုန်းကိုယ်‌တိုင် သံသယဖြစ်ဖွယ် (1 သိန်းအောက်) + ဤစည်းမျဉ်း တစ်ခုတည်း ⇒
    // 1sqft မရေးရ (စည်းမျဉ်း price-lakh ရွေးမထားသဖြင့် ဈေးက 2,250 ကျပ် အတိုင်း ရှိသေးသည်)
    const q = planPropertyRepair(row({ price: 2250, price_per_sqft: null }), { rules: ['per-sqft'] });
    assert.equal(q.to.price, 2250);
    assert.equal(q.lowPrice, true);
    assert.deepEqual(q.actions, []);
  });

  it('RULES သည် ၂ ခု (price-lakh · per-sqft)', () => {
    assert.deepEqual(RULES, ['price-lakh', 'per-sqft']);
  });
});

describe('sameMoney — `--restore` ၏ “အခြားသူ ပြင်ထားသလား” စစ်ဆေးမှု', () => {
  it('postgres numeric string ကို ကိန်းအဖြစ် နှိုင်းယှဉ်သည် (bug ပြန်မဖြစ်စေရ)', () => {
    assert.equal(sameMoney('2700000000.00', 2700000000), true);
    assert.equal(sameMoney('145833.00', 145833), true);
    assert.equal(sameMoney('1125000.00', 1125000), true);
    assert.equal(sameMoney(0.94, '0.94'), true);
  });

  it('ဗလာ/null —— ၂ ဖက် ဗလာလျှင် ညီ · တစ်ဖက်သာ ဗလာလျှင် မညီ', () => {
    assert.equal(sameMoney(null, null), true);
    assert.equal(sameMoney('', null), true);
    assert.equal(sameMoney(null, 0), false, 'null ≠ 0 (per-sqft ဗလာ ဖြစ်ခဲ့သည့် row ကို မှား၍ မညီစေရ)');
    assert.equal(sameMoney('0.00', null), false);
  });

  it('ကွာဟလျှင် မညီ (အခြားသူ ပြင်ထားသည် ⇒ --restore က မထိရ)', () => {
    assert.equal(sameMoney('2700000000.00', 2700000001), false);
    assert.equal(sameMoney(145833, null), false);
  });

  it('ဒဿမ ၂ ဆန်းအတွင်း ကွာဟမှုကို ညီဟု မှတ်သည်', () => {
    assert.equal(sameMoney('1125000.00', 1125000.001), true);
  });
});

describe('summarizePlan', () => {
  it('အနှစ်ချုပ် ကိန်းများ — changed/priceLakh/ဖည့်/အစားထိုး/skip', () => {
    const plans = [
      planPropertyRepair(row({ price: 2250, price_per_sqft: 1 })),          // both
      planPropertyRepair(row({ id: 12, price_per_sqft: null })),             // fill
      planPropertyRepair(row({ id: 13 })),                                   // none
      planPropertyRepair(row({ id: 14, currency: 'USD', price: 5000 })),     // skip
    ];
    const s = summarizePlan(plans);
    assert.equal(s.total, 4);
    assert.equal(s.changed, 2);
    assert.equal(s.priceLakh, 1);
    assert.equal(s.perSqft, 2);
    assert.equal(s.perSqftFilled, 1);
    assert.equal(s.perSqftFixed, 1);
    assert.equal(s.skipped, 1);
  });
});
