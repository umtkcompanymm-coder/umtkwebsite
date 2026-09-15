// ============================================================
//  "1 စတုရန်းပေ ဈေးနှုန်း" — သိန်း ပြသမှု / ရိုက်သွင်းမှု
//
//  မူလ အခြေအနေ — Admin PropertyForm ထဲက 1sqft ဈေး input သည် **ကျပ်** အလုံးအရေအတွက်
//  (ဥပမာ 1,291,667) ကို ပြသခဲ့သည်။ သိန်း 15,500 ÷ စတုရန်းပေ 1,200 ဖြင့် တွက်သောအခါ
//  ဖတ်ရ ခက်သည်။ ယခု — မြန်မာ့အလေ့အကျင့်အတိုင်း "12.92 သိန်း" ဖြင့် ရိုက်/ပြသည်
//  (DB တွင် ကျပ်အဖြစ်သာ သိမ်း — လက်ရှိ ဒေတာ/Export/Public site အားလုံး မပျက်)။
// ============================================================
import { describe, expect, it } from 'vitest';
import { KYAT_PER_LAKH, kyatToLakh, lakhToKyat, perSqftText } from '../components/Labels.jsx';

describe('သိန်း ↔ ကျပ် အပြန်အလှန်', () => {
  it('1 သိန်း = 100,000 ကျပ်', () => {
    expect(KYAT_PER_LAKH).toBe(100000);
  });

  it('ကျပ် → သိန်း (ဒဿမ ၂ နေရာအထိ)', () => {
    // 15,500 သိန်း ÷ 1,200 sqft = 12.9166… → 12.92
    expect(kyatToLakh(1291667)).toBe('12.92');
    expect(kyatToLakh(1292000)).toBe('12.92');
    expect(kyatToLakh(3500000)).toBe('35');
    expect(kyatToLakh('')).toBe('');
    expect(kyatToLakh(null)).toBe('');
  });

  it('သိန်း → ကျပ် (ကိန်းပြည့်) — form မှ ရိုက်သည့်အခါ', () => {
    expect(lakhToKyat('12.92')).toBe('1292000');
    expect(lakhToKyat('35')).toBe('3500000');
    expect(lakhToKyat('')).toBe('');
    expect(lakhToKyat('.')).toBe('');
  });

  it('ကျပ် → သိန်း → ကျပ် ပြန်တွက်လျှင် 100,000 ဆတိ ကွက်တိ ပြန်ရသည်', () => {
    for (const kyat of ['1292000', '3500000', '250000']) {
      expect(lakhToKyat(kyatToLakh(kyat))).toBe(kyat);
    }
  });
});

describe('perSqftText — ပြသရန် စာသား', () => {
  it('MMK ကို "သိန်း" ဖြင့်သာ ပြသည် (သန်း/ကုဋေ မဟုတ်)', () => {
    expect(perSqftText(1291667)).toBe('12.92 သိန်း');
    expect(perSqftText(250000)).toBe('2.5 သိန်း');
    expect(perSqftText(1e7)).toBe('100 သိန်း');
  });

  it('အခြားငွေကြေးများကို မူရင်းအတိုင်း ပြသည်', () => {
    expect(perSqftText(500, 'USD')).toBe('$500');
  });

  it('တန်ဖိုး မရှိလျှင် — မပြစရာ (—)', () => {
    expect(perSqftText(null)).toBe('—');
    expect(perSqftText('')).toBe('—');
    expect(perSqftText('abc')).toBe('—');
  });
});
