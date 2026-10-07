import { describe, it, expect } from 'vitest';
import { areaMismatch, AREA_UNIT_TO_SQFT, AREA_MISMATCH_TOLERANCE, AREA_MISMATCH_MIN_SQFT } from './areaMismatch.js';

// DB ထဲက တကယ့် ဥပမာများ (UMTK-0001 …) — 40×60 ပေ = 2400 စတုရန်းပေ
const ok = { dim_length: 40, dim_width: 60, area_value: 2400, area_unit: 'sqft' };

describe('areaMismatch — dims × area_value နှိုင်းယှဉ်မှု', () => {
  it('ကိုက်ညီလျှင် null (40×60 = 2,400 sqft)', () => {
    expect(areaMismatch(ok)).toBe(null);
    expect(areaMismatch({ ...ok, dim_length: 45, dim_width: 100, area_value: 4500 })).toBe(null);
  });

  it('မကိုက်ညီလျှင် အသေးစိတ် ပြန်သည် (40×60 vs 2,000)', () => {
    const m = areaMismatch({ ...ok, area_value: 2000 });
    expect(m).not.toBe(null);
    expect(m.dimsSqft).toBe(2400);
    expect(m.areaSqft).toBe(2000);
    expect(m.diffSqft).toBe(400);
    expect(m.pct).toBeCloseTo((400 / 2400) * 100, 5);
    expect(m.unit).toBe('sqft');
  });

  it('minor rounding (1% / 1 စတုရန်းပေ အတွင်း) ကို မမှား', () => {
    expect(areaMismatch({ ...ok, area_value: 2400.5 })).toBe(null); // 0.02%
    expect(areaMismatch({ ...ok, area_value: 2380 })).toBe(null); // 0.83% — 1% အတွင်း
    const m = areaMismatch({ ...ok, area_value: 2300 }); // 4.1% ကွာ
    expect(m).not.toBe(null);
    expect(m.pct).toBeGreaterThan(4);
  });

  it('ယူနစ် အခြားဖြစ်လျှင်လည်း စတုရန်းပေ ပြောင်း၍ စစ်သည်', () => {
    // 40×60 = 2400 sqft = 0.0551 ဧက → ကိုက်ညီ (0.06 ဧက = 2,613.6 sqft → 8.9% ကွာ)
    expect(areaMismatch({ ...ok, area_value: 0.0551, area_unit: 'acres' })).toBe(null);
    expect(areaMismatch({ ...ok, area_value: 0.06, area_unit: 'acres' })).not.toBe(null);
    // 2400 sqft = 222.967 sqm
    expect(areaMismatch({ ...ok, area_value: 222.97, area_unit: 'sqm' })).toBe(null);
    // 2400 sqft = 8.815 perches
    expect(areaMismatch({ ...ok, area_value: 8.82, area_unit: 'perches' })).toBe(null);
    // 2400 sqft = 0.0223 hectare
    expect(areaMismatch({ ...ok, area_value: 0.0223, area_unit: 'hectares' })).toBe(null);
  });

  it('dims/area/ယူနစ် မရှိ (သို့) 0 ဖြစ်လျှင် null — မစစ်နိုင်', () => {
    expect(areaMismatch(null)).toBe(null);
    expect(areaMismatch({ ...ok, dim_length: null })).toBe(null);
    expect(areaMismatch({ ...ok, dim_width: 0 })).toBe(null);
    expect(areaMismatch({ ...ok, area_value: 0 })).toBe(null); // '0.0000' ကဲ့သို့ string လည်း 0
    expect(areaMismatch({ ...ok, area_value: '0.0000' })).toBe(null);
    expect(areaMismatch({ ...ok, area_unit: '' })).toBe(null);
    expect(areaMismatch({ ...ok, area_unit: 'rai' })).toBe(null); // မသိ ယူနစ် — မစစ်
  });

  it('unit စာလုံးအကြီး/အသေး မခွဲ — SQFT လည်း ဖတ်သည်', () => {
    expect(areaMismatch({ ...ok, area_unit: 'SQFT' })).toBe(null);
    expect(areaMismatch({ ...ok, area_unit: 'SQFT', area_value: 1000 })).not.toBe(null);
  });

  it('ကိန်းဂဏန်း တန်ဖိုးများ — server SQL filter နှင့် ချိတ်ထားသည် (drift guard)', () => {
    expect(AREA_UNIT_TO_SQFT.acres).toBe(43560);
    expect(AREA_UNIT_TO_SQFT.sqm).toBeCloseTo(43560 / 4046.8564224, 9);
    expect(AREA_UNIT_TO_SQFT.perches).toBe(272.25);
    expect(AREA_MISMATCH_TOLERANCE).toBe(0.01);
    expect(AREA_MISMATCH_MIN_SQFT).toBe(1);
  });
});
