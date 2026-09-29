// Cover reframe helper — Admin (CoverPosModal) နှင့် Website (hero/ကတ်/popup)
// နှစ်ဖက်လုံး တူညီသည့် တွက်ချက်မှုကို သုံးသဖြင့် ချိန်သည့်အတိုင်း တိတိကျကျ ပြမည် (WYSIWYG)။
// ကာသည့် အချက်:
//  · "x% y%" မမှန်/မရှိ → အလယ် (50/50) — ပုံကြီး တစ်ဖက်လိုက် မဖြစ်စေရန်
//  · zoom ကို 1–3 အတွင်း ထိန်း (0 ဖြစ်လျှင် ပုံ ပျောက်မည်)
//  · object-position အမှတ်သည် box ထဲတွင် တူညီသည့် (%) နေရာသို့ ရောက်သဖြင့်
//    transform-origin ကို ထို အမှတ်တွင်ထားလျှင် Zoom လုပ်သည့်အခါ ရွေးထားသည့်
//    နေရာ (ဥပမာ အိမ်) သည် မြင်ကွင်းထဲမှ မလွင့်ပါ
import { describe, it, expect } from 'vitest';
import {
  COVER_ZOOM_MIN, COVER_ZOOM_MAX, COVER_HERO_RATIO, COVER_CARD_RATIO,
  parseCoverPos, parseCoverZoom, formatCoverPos, isDefaultCover, coverStyle, coverCss,
} from './cover.js';

describe('cover — အချိုးအစား ကိန်းသေများ', () => {
  it('Website hero သည် 16:7 (Landscape) · ကတ် 16:10', () => {
    expect(COVER_HERO_RATIO).toBe('16 / 7');
    expect(COVER_CARD_RATIO).toBe('16 / 10');
    expect(COVER_ZOOM_MIN).toBe(1);
    expect(COVER_ZOOM_MAX).toBe(3);
  });
});

describe('parseCoverPos', () => {
  it('"32% 68%" → {32, 68}', () => {
    expect(parseCoverPos('32% 68%')).toEqual({ x: 32, y: 68 });
  });
  it('မရှိ/မမှန် လျှင် အလယ် 50/50', () => {
    expect(parseCoverPos(null)).toEqual({ x: 50, y: 50 });
    expect(parseCoverPos('')).toEqual({ x: 50, y: 50 });
    expect(parseCoverPos('50 50')).toEqual({ x: 50, y: 50 });
    expect(parseCoverPos(undefined)).toEqual({ x: 50, y: 50 });
  });
  it('0–100 အပြင် တန်ဖိုးများကို clamp', () => {
    expect(parseCoverPos('150% -20%')).toEqual({ x: 100, y: 0 });
  });
});

describe('parseCoverZoom', () => {
  it('မရှိ/မမှန် လျှင် 1 (မူလ)', () => {
    expect(parseCoverZoom(undefined)).toBe(1);
    expect(parseCoverZoom(null)).toBe(1);
    expect(parseCoverZoom('')).toBe(1);
    expect(parseCoverZoom('abc')).toBe(1);
  });
  it('1–3 အတွင်း clamp (0 သို့ အနုတ် → 1 · ကြီးလွန်း → 3)', () => {
    expect(parseCoverZoom(0)).toBe(1);
    expect(parseCoverZoom(-5)).toBe(1);
    expect(parseCoverZoom(9)).toBe(3);
  });
  it('string (DB numeric → string) ကိုပါ ဖတ်၍ 2 decimals သာ ထား', () => {
    expect(parseCoverZoom('1.25')).toBe(1.25);
    expect(parseCoverZoom('1.23456')).toBe(1.23);
  });
});

describe('formatCoverPos', () => {
  it('{x, y} → "x% y%" (သိမ်းရန် format — ဒဿမ မလိုအပ်)', () => {
    expect(formatCoverPos({ x: 32.4, y: 67.6 })).toBe('32% 68%');
  });
});

describe('isDefaultCover', () => {
  it('အလယ် + zoom 1 လျှင် default (ချိန်ရသေး ဟု သတ်မှတ်)', () => {
    expect(isDefaultCover('50% 50%', 1)).toBe(true);
    expect(isDefaultCover(null, null)).toBe(true);
    expect(isDefaultCover('32% 68%', 1)).toBe(false);
    expect(isDefaultCover('50% 50%', 1.5)).toBe(false);
  });
});

describe('coverStyle', () => {
  it('object-position + zoom CSS variables ပြန်သည် (hover ချဲ့မှုနှင့် တွဲဖက်ရန်)', () => {
    expect(coverStyle('32% 68%', 1.5)).toEqual({
      objectPosition: '32% 68%',
      '--cz': 1.5,
      '--cz-origin': '32% 68%',
    });
  });
  it('zoom မရှိလျှင် 1 — ယခင် ပုံများ (cover_pos သာ) အတိုင်း ပြမည်', () => {
    expect(coverStyle('50% 50%', undefined)['--cz']).toBe(1);
  });
  it('မမှန် တန်ဖိုးများ → အလယ် + 1 (style ပျက်မည် မဟုတ်)', () => {
    const s = coverStyle('bad', 'bad');
    expect(s.objectPosition).toBe('50% 50%');
    expect(s['--cz']).toBe(1);
  });
});

describe('coverCss (မြေပုံ popup — HTML string)', () => {
  it('inline CSS string ပြန်သည် — object-position + --cz variables', () => {
    expect(coverCss('20% 80%', 2)).toBe('object-position:20% 80%;--cz:2;--cz-origin:20% 80%');
  });
});
