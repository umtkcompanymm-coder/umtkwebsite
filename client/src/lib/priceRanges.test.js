import { describe, it, expect } from 'vitest';
import { PRICE_LAKH_STEPS, MAX_PRICE_LAKH_STEP, priceLakhOptions } from './priceRanges.js';

describe('priceLakhOptions — ဈေးနှုန်း dropdown step စာရင်း', () => {
  it('iMyanmarHouse ပုံစံ step စာရင်း (100 … 100000 သိန်း) ကို အစဉ်လိုက် ပြန်ပေးသည်', () => {
    const opts = priceLakhOptions('');
    expect(opts.map((o) => o.value)).toEqual(PRICE_LAKH_STEPS.map(String));
    expect(opts[0]).toEqual({ value: '100', label: '100 (သိန်း)' });
    expect(opts.find((o) => o.value === '1000').label).toBe('1,000 (သိန်း)');
    expect(opts.find((o) => o.value === '100000').label).toBe('100,000 (သိန်း)');
    expect(MAX_PRICE_LAKH_STEP).toBe(100000);
  });

  it('ဘာသာပြန်ထားသော "သိန်း" စကားလုံးကို label တွင် သုံးသည် (value မ ပြောင်း)', () => {
    const opts = priceLakhOptions('', 'Lakh');
    expect(opts.find((o) => o.value === '500').label).toBe('500 (Lakh)');
  });

  it('andAbove ပေးလျှင် အမြင့်ဆုံး step ကို "နှင့်အထက်" တပ်ပြသည် (value မ ပြောင်း)', () => {
    const opts = priceLakhOptions('', 'သိန်း', { andAbove: 'နှင့်အထက်' });
    const last = opts[opts.length - 1];
    expect(last.value).toBe('100000');
    expect(last.label).toBe('100,000 (သိန်း) နှင့်အထက်');
    // ကျန်သော step များမှာ ပုံမှန် label အတိုင်း
    expect(opts.find((o) => o.value === '75000').label).toBe('75,000 (သိန်း)');
  });

  it('step စာရင်းထဲ မပါသော legacy/custom တန်ဖိုးကို option အဖြစ် ထည့်ပေးသည် (အစဉ် ထိန်းပြီး)', () => {
    const opts = priceLakhOptions('1234');
    const hit = opts.find((o) => o.value === '1234');
    expect(hit).toBeTruthy();
    expect(hit.label).toBe('1,234 (သိန်း)');
    const values = opts.map((o) => Number(o.value));
    expect(values).toEqual([...values].sort((a, b) => a - b));
    // duplicate မဖြစ်ရ
    expect(opts.filter((o) => o.value === '1234')).toHaveLength(1);
  });

  it('step စာရင်းထဲ ပါပြီးသား တန်ဖိုးဆို duplicate မထည့်ပါ', () => {
    const opts = priceLakhOptions('2500');
    expect(opts).toHaveLength(PRICE_LAKH_STEPS.length);
    expect(opts.filter((o) => o.value === '2500')).toHaveLength(1);
  });

  it('ဗလာ / null / အရေအတွက် မဟုတ်သော တန်ဖိုးတွင် မပျက်ပါ', () => {
    expect(priceLakhOptions('')).toHaveLength(PRICE_LAKH_STEPS.length);
    expect(priceLakhOptions(null)).toHaveLength(PRICE_LAKH_STEPS.length);
    const weird = priceLakhOptions('abc');
    expect(weird.find((o) => o.value === 'abc')).toBeTruthy();
  });
});
