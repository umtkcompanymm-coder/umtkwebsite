// ============================================================
//  🏷 အိမ်ခြံမြေ စာရင်း အခြေအနေ (status) → ပြသမည့် badge
// ------------------------------------------------------------
//  တွေ့ချက် (၂၀၂၆-၁၀-၁၂) — မျှဝေထားသည့် link (ဥပမာ UMTK-0022) ဖြင့် ဝင်လာသူသည်
//  အိမ်ခြံမြေ **ရောင်းပြီး** ဖြစ်နေလျှင်ပါ “ရောင်းရန်” ဟု မြင်နေရသည်။ အကြောင်းရင်း —
//  public detail page က `purpose` (sale/rent) ကိုသာ ပြပြီး `status`
//  (available/sold/rented/withdrawn) ကို **လုံးဝ မသုံး**ခဲ့ပါ။
//
//  ဤ helper က စာရင်း အခြေအနေကို ဦးစားပေး၍ label/badge ကို ဆုံးဖြတ်သည် —
//  component (SitePropertyDetail) နှင့် test များ တစ်နေရာတည်း တူညီသော စည်းမျဉ်း သုံးရန်
//  (server payload တွင် status ပါလာပြီးသား — routes/public.js PUBLIC_PROPERTY_COLUMNS)။
// ============================================================

/** status → မြန်မာ label key (t() ဖြင့် ဘာသာပြန်ရန်) */
export const STATUS_LABEL_KEY = {
  sold: 'ရောင်းပြီး',
  rented: 'ငှားပြီး',
  withdrawn: 'ရုပ်သိမ်း',
};

/** status → badge CSS class (styles/base.css) */
export const STATUS_BADGE_CLASS = {
  sold: 'badge-sold',
  rented: 'badge-rented',
  withdrawn: 'badge-withdrawn',
};

/** ရည်ရွယ်ချက် (sale/rent/both) label key — status ‘available’ သို့မဟုတ် status မရှိလျှင် */
export function purposeLabelKey(p) {
  if (!p) return 'ရောင်းရန်';
  if (p.purpose === 'rent') return 'ငှားရန်';
  if (p.purpose === 'both') return 'ရောင်း/ငှား';
  return 'ရောင်းရန်';
}

/** အခြေအနေ ပြ (ရောင်းရန်/ငှားရန် အစား ရောင်းပြီး/ငှားပြီး/ရုပ်သိမ်း) ရန် လိုအပ်သလား */
export function isUnavailable(p) {
  return !!p && !!p.status && p.status !== 'available';
}

/**
 * ပြသမည့် label key — **status ရှိလျှင် ထိုဟာသာ** (ရောင်းပြီး/ငှားပြီး/ရုပ်သိမ်း)၊
 * မဟုတ်လျှင် ရည်ရွယ်ချက် (ရောင်းရန်/ငှားရန်/ရောင်း-ငှား)။
 * ⚠️ status သည် ခွင့်ပြုစာရင်း (sold/rented/withdrawn) ထဲ မပါလျှင် (ဥပမာ ‘draft’ ကဲ့သို့ အသစ်
 * ထည့်လာသည့် တန်ဖိုး) purpose label သို့ ပြန်ကျသည် — မမျှော်လင့်သည့် status ကြောင့်
 * badge လုံးဝ ပျောက်သွားခြင်း မဖြစ်စေရ။
 */
export function statusLabelKey(p) {
  const key = p && STATUS_LABEL_KEY[p.status];
  return key || purposeLabelKey(p);
}

/** badge CSS class — အခြေအနေ ရှိလျှင် ထို class၊ မဟုတ်လျှင် badge-available (မူလအတိုင်း) */
export function statusBadgeClass(p) {
  const cls = p && STATUS_BADGE_CLASS[p.status];
  return cls || 'badge-available';
}
