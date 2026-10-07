// 💰 ကော်မရှင် တွက်ချက်မှု (lib/commission.js) — % ↔ ပမာဏ (ကျပ်) နှစ်လမ်းသွား
//
//  ပြဿနာ (2026-10-01): "အောက်က % နဲ့ ထည့်ရင် ကော်မရှင် ဂဏန်း ချိန်းသွားရမည် — မှတ်တမ်းပြတာမှာ
//  မချိန်းသွားဘူး" ဟူသော တောင်းဆိုချက်အတွက် တွက်ချက်မှု အခြေခံ။ ဖောင်များ နှစ်ခုလုံး ဤ pure
//  function များကိုသာ သုံးသဖြင့် (component test နှင့် ပေါင်း၍) တစ်နေရာတည်း မှန်ရသည်။
import { describe, it, expect } from 'vitest';
import { toNum, commissionFromPct, pctFromCommission, commissionMismatch } from './commission.js';

describe('commission.js — % ↔ ကော်မရှင် ပမာဏ', () => {
  it('toNum — comma/string ပါ ဂဏန်း ဖတ်သည် · မမှန်လျှင် null', () => {
    expect(toNum('1,500,000')).toBe(1500000);
    expect(toNum(3000000)).toBe(3000000);
    expect(toNum('')).toBe(null);
    expect(toNum(null)).toBe(null);
    expect(toNum('abc')).toBe(null);
  });

  it('commissionFromPct — ဈေးနှုန်း × % ÷ 100 (ကိန်းပြည့်)', () => {
    // ဈေး 150,000 သိန်း = 15,000,000,000 ကျပ် · 2% = 300,000,000 ကျပ် (3,000 သိန်း)
    expect(commissionFromPct(15000000000, 2)).toBe(300000000);
    expect(commissionFromPct('15000000000', '2.5')).toBe(375000000);
    expect(commissionFromPct(1000000, 0)).toBe(0); // 0% — တန်ဖိုး တကယ် သုည
  });

  it('commissionFromPct — ဈေးနှုန်း မရှိ/မမှန်လျှင် null (ဖောင်က လက်ရှိတန်ဖိုး မထိရ)', () => {
    expect(commissionFromPct('', 2)).toBe(null);
    expect(commissionFromPct(0, 2)).toBe(null);
    expect(commissionFromPct(null, 2)).toBe(null);
    expect(commissionFromPct(15000000000, '')).toBe(null);
    expect(commissionFromPct(15000000000, 'abc')).toBe(null);
  });

  it('pctFromCommission — ပမာဏ ÷ ဈေးနှုန်း × 100 (ဒသမ ၂ နေရာ)', () => {
    expect(pctFromCommission(15000000000, 300000000)).toBe('2');
    expect(pctFromCommission(15000000000, 375000000)).toBe('2.5');
    // 12,500,000 / 1,000,000,000 = 1.25%
    expect(pctFromCommission(1000000000, 12500000)).toBe('1.25');
    // ဒသမ ၂ နေရာ ကျော် — ပြတ်သည် (0.333 → 0.33)
    expect(pctFromCommission(1000000, 3333)).toBe('0.33');
  });

  it('pctFromCommission — ဈေးနှုန်း/ပမာဏ မရှိလျှင် null', () => {
    expect(pctFromCommission('', 300000)).toBe(null);
    expect(pctFromCommission(0, 300000)).toBe(null);
    expect(pctFromCommission(15000000000, '')).toBe(null);
  });

  it('🔁 အသွား/အပြန် — % ရိုက်သည့်အတိုင်း ပမာဏ ကိုက်သည် (round-trip)', () => {
    const price = 15000000000;
    for (const pct of [1, 2, 2.5, 3.75]) {
      const amount = commissionFromPct(price, pct);
      expect(Number(pctFromCommission(price, amount))).toBe(pct);
    }
  });

  it('commissionMismatch — % နှင့် ပမာဏ မကိုက်လျှင် true (သတိပေးစာ ပြရန်)', () => {
    // 2% = 300,000,000 — သိမ်းထားသည့် ပမာဏ 3,000,000 ဆိုလျှင် မကိုက်
    expect(commissionMismatch(15000000000, 3000000, 2)).toBe(true);
    expect(commissionMismatch(15000000000, 300000000, 2)).toBe(false);
    // တွက်လို့ မရသည့် (ဗလာ) အခြေအနေ — မကိုက် ဟု မဆိုရ (ရိုက်နေဆဲ)
    expect(commissionMismatch(15000000000, '', 2)).toBe(false);
    expect(commissionMismatch('', 300000000, 2)).toBe(false);
    expect(commissionMismatch(15000000000, 300000000, '')).toBe(false);
  });
});
