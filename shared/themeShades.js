// ============================================================
//  🎨 Theme — ကုမ္ပဏီ အရောင် **တစ်ခုတည်း** မှ CSS variable အားလုံးကို ဆင်းသက်စေသည်
// ------------------------------------------------------------
//  ဘာကြောင့် shared ထဲ ထားသလဲ — အရောင် ထည့်သည့် နေရာ ၃ ခု ရှိသည်:
//    ① server first paint (`server/src/index.js` — HTML ထဲ inline `:root`)
//    ② client boot (`client/src/main.jsx` — React မတင်မီ)
//    ③ client settings load (`client/src/lib/theme.js` — `applyThemeVars`)
//  ဤ ၃ ခုက တွက်ချက်မှု မတူလျှင် `--brand` (အရောင် ၁) နှင့် `--brand-50…800`
//  (အရောင် ၂) ကွဲပြီး gradient/ခလုတ်များ “အရောင် ၂ မျိုး ရော” ပေါ်သည်။
//  (DB မချိတ်မိလျှင် ③ မ run သဖြင့် CSS မူလ လှေကား ကျန်ခဲ့သည် — တကယ် ဖြစ်ခဲ့သည်)
//  ထို့ကြောင့် **တွက်ချက်မှု တစ်ခုတည်း** ကို server+client နှစ်ဖက်လုံး ဤဖိုင်မှ ယူသည်။
// ============================================================

export const DEFAULT_BRAND = '#007a2d'; // base.css `--brand` နှင့် တူ — အရောင် တစ်ခုတည်း
export const DEFAULT_ACCENT = '#ef4444';
// Second Primary — အပြာ (Logo cyan #00B0FF ၏ ရင့်သောအသံ #0077B6) · premium.css `--brand2` လှေကားနှင့် တူ
export const DEFAULT_SECONDARY = '#0077b6';

export function isHex(c) {
  return /^#[0-9a-fA-F]{6}$/.test(c || '');
}

// ပုံသေ အရောင် တစ်ခုမှ အလင်း/အမှောင် အဆင့် ၈ ဆင့် ကို ဆင်းသက်သည် (hue မပြောင်း)
export function deriveShades(hex) {
  const base = isHex(hex) ? hex : DEFAULT_BRAND;
  const n = parseInt(base.slice(1), 16);
  const r = (n >> 16) & 0xff, g = (n >> 8) & 0xff, b = n & 0xff;
  const mix = (tr, tg, tb, amount) => {
    const out = [
      Math.round(r + (tr - r) * amount),
      Math.round(g + (tg - g) * amount),
      Math.round(b + (tb - b) * amount),
    ];
    return `#${out.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
  };
  return {
    '50': mix(255, 255, 255, 0.92), // lightest tint (badge backgrounds)
    '100': mix(255, 255, 255, 0.8),
    '200': mix(255, 255, 255, 0.62),
    '300': mix(255, 255, 255, 0.44),
    '400': mix(255, 255, 255, 0.24),
    '500': mix(0, 0, 0, 0), // base
    '600': mix(0, 0, 0, 0.15),
    '700': mix(0, 0, 0, 0.3),
    '800': mix(0, 0, 0, 0.47), // deepest (gradients, sidebar)
  };
}

// စာသား/လိုင်း အရောင် — ပေါ့လွန်း (near-white) ကို hue မပျက်ဘဲ ရင့်အောင် လျှော့သည်
export function darkenForReadability(hex) {
  const base = isHex(hex) ? hex : DEFAULT_BRAND;
  let n = parseInt(base.slice(1), 16);
  let r = (n >> 16) & 0xff, g = (n >> 8) & 0xff, b = n & 0xff;
  let steps = 0;
  const lum = () => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  while (lum() > 0.62 && steps < 14) {
    r = Math.round(r * 0.8); g = Math.round(g * 0.8); b = Math.round(b * 0.8);
    steps += 1;
  }
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

// `--brand` · `--brand-50…800` · `--brand-readable` + accent + Second Primary (`--brand2` လှေကား) အတူတူ
// secondary မပါ/မှားလျှင် မူလ အပြာ (DEFAULT_SECONDARY) — လှေကား မကွဲ
export function themeVarMap(primary, accent, secondary) {
  const p = isHex(primary) ? primary : DEFAULT_BRAND;
  const a = isHex(accent) ? accent : DEFAULT_ACCENT;
  const s = isHex(secondary) ? secondary : DEFAULT_SECONDARY;
  const ps = deriveShades(p);
  const as = deriveShades(a);
  const ss = deriveShades(s);
  const out = { '--brand': p };
  for (const k of ['50', '100', '200', '300', '400', '500', '600', '700', '800']) {
    out[`--brand-${k}`] = ps[k];
  }
  out['--brand-readable'] = darkenForReadability(p);
  // Second Primary (အပြာ) — Primary အစိမ်းကို မလွှမ်းမိုး · gradient/CTA edge များတွင်သာ သုံးရန်
  out['--brand2'] = s;
  for (const k of ['50', '100', '200', '300', '400', '500', '600', '700', '800']) {
    out[`--brand2-${k}`] = ss[k];
  }
  out['--brand2-readable'] = darkenForReadability(s);
  out['--accent'] = a;
  for (const k of ['50', '100', '200', '300', '400', '500', '600', '700', '800']) {
    out[`--accent-${k}`] = as[k];
  }
  // `--accent-readable` ကို base.css က `!important` color-mix ဖြင့် ထိန်းထားသည် — ဤနေရာတွင် မထည့်ပါ
  // (ထည့်လျှင် server first paint တွင်သာ တန်ဖိုး ကွဲသွားမည်)
  return out;
}

// `<style>:root{…}</style>` ထဲ ထည့်ရန် စာသား (server inline CSS)
export function themeCssDecls(primary, accent, secondary) {
  return Object.entries(themeVarMap(primary, accent, secondary)).map(([k, v]) => `${k}:${v}`).join(';');
}
