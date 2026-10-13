// ============================================================
//  🏷 propertyStatus — စာရင်း အခြေအနေ (status) → badge label/class
//
//  တွေ့ချက် (၂၀၂၆-၁၀-၁၂) — မျှဝေထားသည့် link (ဥပမာ UMTK-0022) ဖြင့် ဝင်လာသူသည်
//  အိမ်ခြံမြေ **ရောင်းပြီး** ဖြစ်နေလျှင်ပါ “ရောင်းရန်” badge ကို မြင်နေရသည် —
//  public detail page က `purpose` ကိုသာ ပြပြီး `status` ကို မသုံးခဲ့ပါ။
//  ဤ test များက status-aware စည်းမျဉ်းကို ကာသည် (ရောင်းပြီး/ငှားပြီး/ရုပ်သိမ်း +
//  status မရှိ/မမျှော်လင့်သည့် status အတွက် back-compat)။
// ============================================================
import { describe, it, expect } from 'vitest';
import {
  statusLabelKey,
  statusBadgeClass,
  purposeLabelKey,
  isUnavailable,
  STATUS_LABEL_KEY,
  STATUS_BADGE_CLASS,
} from './propertyStatus.js';

describe('propertyStatus — status ကို ဦးစားပေး (၂၀၂၆-၁၀-၁၂ share-link fix)', () => {
  it('🔴 status = sold ဖြစ်လျှင် “ရောင်းပြီး” + badge-sold (purpose က sale ဖြစ်နေလည်း)', () => {
    const p = { purpose: 'sale', status: 'sold' };
    expect(statusLabelKey(p)).toBe('ရောင်းပြီး');
    expect(statusBadgeClass(p)).toBe('badge-sold');
    expect(isUnavailable(p)).toBe(true);
  });

  it('🔵 status = rented → “ငှားပြီး” + badge-rented · ရုပ်သိမ်း → badge-withdrawn', () => {
    expect(statusLabelKey({ purpose: 'rent', status: 'rented' })).toBe('ငှားပြီး');
    expect(statusBadgeClass({ status: 'rented' })).toBe('badge-rented');
    expect(statusLabelKey({ status: 'withdrawn' })).toBe('ရုပ်သိမ်း');
    expect(statusBadgeClass({ status: 'withdrawn' })).toBe('badge-withdrawn');
    expect(isUnavailable({ status: 'withdrawn' })).toBe(true);
  });

  it('🟢 status = available → မူလအတိုင်း ရည်ရွယ်ချက် (ရောင်းရန်/ငှားရန်/ရောင်း-ငှား)', () => {
    expect(statusLabelKey({ purpose: 'sale', status: 'available' })).toBe('ရောင်းရန်');
    expect(statusLabelKey({ purpose: 'rent', status: 'available' })).toBe('ငှားရန်');
    expect(statusLabelKey({ purpose: 'both', status: 'available' })).toBe('ရောင်း/ငှား');
    expect(statusBadgeClass({ purpose: 'rent', status: 'available' })).toBe('badge-available');
    expect(isUnavailable({ status: 'available' })).toBe(false);
  });

  it('⬅️ status မပါလျှင် (သို့) မမျှော်လင့်သည့် status ဖြစ်လျှင် မူလ အပြုအမူ (badge ပျောက်မသွားရ)', () => {
    expect(statusLabelKey({ purpose: 'rent' })).toBe('ငှားရန်');
    expect(statusBadgeClass({ purpose: 'rent' })).toBe('badge-available');
    expect(isUnavailable({ purpose: 'rent' })).toBe(false);
    // ‘archived’ ကဲ့သို့ အသစ် ထည့်လာသည့် status — purpose label သို့ ပြန်ကျ (crash/blank မဖြစ်ရ)
    expect(statusLabelKey({ purpose: 'sale', status: 'archived' })).toBe('ရောင်းရန်');
    expect(statusBadgeClass({ status: 'archived' })).toBe('badge-available');
    // null/undefined — လုံးဝ မပျက်ရ
    expect(statusLabelKey(null)).toBe('ရောင်းရန်');
    expect(statusBadgeClass(undefined)).toBe('badge-available');
    expect(isUnavailable(null)).toBe(false);
  });

  it('🎨 label/class ဇယား ၂ ခု တူညီသော key များ ရှိသည် (တစ်ခု ထည့်ပြီး တစ်ခု မေ့ခြင်း မဖြစ်ရ)', () => {
    expect(Object.keys(STATUS_LABEL_KEY).sort()).toEqual(Object.keys(STATUS_BADGE_CLASS).sort());
  });

  it('🧭 purposeLabelKey — purpose မပါလျှင် default ရောင်းရန် (server payload အတိုင်း)', () => {
    expect(purposeLabelKey({})).toBe('ရောင်းရန်');
    expect(purposeLabelKey({ purpose: 'both' })).toBe('ရောင်း/ငှား');
  });
});
