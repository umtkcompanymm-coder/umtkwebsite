// ============================================================
//  Excel import — သိန်း/ကျပ် ခန့်မှန်းမှု guard tests
//  (ဇယားတွင် "ဈေးနှုန်း" = 2,250 သိန်း ဟု ရေးထားသည့်အခါ မြေပုံဆွဲ အဆင့်တွင် သတိပေးနိုင်ရန်)
// ============================================================
import { describe, expect, it } from 'vitest';
import { KYAT_PER_LAKH, looksLikeLakh, parseNum } from './importHints.js';

describe('parseNum', () => {
  it('ကော်မာ/ကွက်လပ် ပါသော စာသားကို ဖတ်သည်', () => {
    expect(parseNum('2,250')).toBe(2250);
    expect(parseNum(' 2250 ')).toBe(2250);
    expect(parseNum(2250)).toBe(2250);
  });

  it('တန်ဖိုး မရှိလျှင် null', () => {
    expect(parseNum('')).toBeNull();
    expect(parseNum(null)).toBeNull();
    expect(parseNum('abc')).toBeNull();
    expect(parseNum('-')).toBeNull();
  });
});

describe('looksLikeLakh — "ဈေးနှုန်း" ကော်လံ', () => {
  const sample = [{ ဈေးနှုန်း: 2250 }, { ဈေးနှုန်း: 3500 }, { ဈေးနှုန်း: '1,800' }];

  it('တန်ဖိုးအားလုံး 1 သိန်းအောက် → သိန်း ဟု ယူသည်', () => {
    expect(KYAT_PER_LAKH).toBe(100000);
    expect(looksLikeLakh(sample, 'ဈေးနှုန်း')).toBe(true);
  });

  it('ကျပ် ဖြင့် ရေးထားသည့် ဇယား (≥ 1 သိန်း) → false', () => {
    expect(looksLikeLakh([{ price: 350000000 }, { price: 120000000 }], 'price')).toBe(false);
    // တစ်ခု သာ ကြီးနေလျှင်လည် သိန်း မဟုတ်တော့ပါ (server က row တစ်ခုချင်း ဆုံးဖြတ်သည်)
    expect(looksLikeLakh([{ price: 2250 }, { price: 350000000 }], 'price')).toBe(false);
  });

  it('ကော်လံ မရွေးထား / တန်ဖိုး ဗလာ → false', () => {
    expect(looksLikeLakh(sample, '')).toBe(false);
    expect(looksLikeLakh(sample, null)).toBe(false);
    expect(looksLikeLakh([], 'ဈေးနှုန်း')).toBe(false);
    expect(looksLikeLakh([{ p: '' }, { p: null }], 'p')).toBe(false);
  });

  it('သုည/အနုတ် ကို သိန်းဟု မယူပါ', () => {
    expect(looksLikeLakh([{ p: 0 }], 'p')).toBe(false);
    expect(looksLikeLakh([{ p: -5 }], 'p')).toBe(false);
    // ဗလာ row များကို ချန်ပြီး ကျန် တန်ဖိုးများဖြင့် စစ်သည်
    expect(looksLikeLakh([{ p: '' }, { p: 2250 }], 'p')).toBe(true);
  });
});
