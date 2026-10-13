// ============================================================
//  ⬛ Icon size system — ဆိုရှယ်/avatar/icon ခလုတ်များ၏ အရွယ် တစ်နေရာတည်း သတ်မှတ်ခြင်း
// ------------------------------------------------------------
//  ပြဿနာ (၂၀၂၆-၁၀-၁၂ · အသုံးပြုသူ တောင်းဆိုချက်) —
//    icon/logo/avatar ပုံများ၏ အရွယ်ကို CSS rule တစ်ခုချင်းစီတွင် `width: 24px; height: 24px`
//    စသည်ဖြင့် ရေးထားသဖြင့် —
//      ① PNG မူရင်း အရွယ်ထက် **ကြီးအောင် ဆွဲချဲ့** (upscale) ဖြစ်နိုင်သည် (ဥပမာ 16×16 PNG ကို 27px
//         ဆွဲလျှင် မှုန်ဝါး/ပြတ်) — မည်သည့် rule က ဆွဲချဲ့နေသည်ကို ရှာရ ခက်
//      ② အရွယ် တန်ဖိုးများ rule ၁၀ ကျော်တွင် ကွဲနေသဖြင့် တစ်နေရာပြင်လျှင် ကျန် UI မလိုက်
//
//  ဖြေရှင်းချက် — **box ကို ကြိုတင်သတ်မှတ် (token) + `max-*` ဖြင့်သာ ကန့်သတ်**။
//    `max-width`/`max-height` သည် **အပေါ်ဘက်သာ** ကန့်သတ်သည် —
//      · PNG ကြီး (192×192) → token အရွယ်အထိ ကျုံ့ (ပုံရှင်းဆဲ)
//      · PNG သေး (16×16) → **မူရင်းအတိုင်း** ပြသည် — ဆွဲချဲ့ခြင်း လုံးဝ မဖြစ်တော့ပါ (မှုန်ဝါးမှု ပျောက်)
//    CSS (base.css `:root` token + `.ic*` class) နှင့် JS (ဤ module) နှစ်ဖက်လုံးတွင် တူညီသော
//    တန်ဖိုးများ ရှိရမည် — `iconSizeCss.test.js` guard က CSS ↔ JS parity ကို စစ်သည်။
//
//  သုံးပုံ:
//    · JSX/inline style — `<IconImg src=… size="lg" />` (သို့) `style={iconStyle('lg')}`
//    · CSS class — `className={iconClass('lg')}` → `.ic .ic-lg`
//    · CSS rule (ရှိရင်းစွဲ selector များ) — `max-width: var(--ic-lg); max-height: var(--ic-lg);`
//
//  ⚠️ avatar (photo) — box က token အရွယ်သာ ဖြစ်သည်။ `avatarImgStyle()` က ပုံ၏ natural
//     အရွယ်ကိုပါ ဖတ်၍ **min(box, natural)** ဖြင့် ကန့်သတ်သဖြင့် 40×40 ပုံက 96px avatar တွင်
//     ဆွဲချဲ့မခံရပါ။ (natural အရွယ် မသိမချင်း box အရွယ်အတိုင်း ပြသည် — layout မလှုပ်)
// ============================================================

/** icon အရွယ် semantic token (px) — CSS `--ic-*` နှင့် တူညီရမည် (guard test) */
export const ICON_SIZES = Object.freeze({
  xs: 12,
  sm: 16,
  md: 20,
  lg: 24,
  xl: 28,
  xxl: 32,
});

/** avatar/icon-button အရွယ် token (px) — CSS `--ic-av-*` နှင့် တူညီရမည် */
export const AVATAR_SIZES = Object.freeze({
  xs: 22,
  sm: 28,
  md: 36,
  lg: 52,
  xl: 72,
});

/**
 * role token (px) — ရှိရင်းစွဲ UI နေရာအလိုက် အရွယ်များ။
 * key သည် CSS var အမည်အတိုင်း (`--ic-<key>`) ဖြစ်သည် — `iconSizeCss.test.js` က
 * base.css `:root` နှင့် တိုက်စစ်သဖြင့် တစ်ဖက်တည်း ပြင်လျှင် test က ဖမ်းမိမည်။
 */
export const ICON_ROLE_SIZES = Object.freeze({
  chat: 17,
  'chat-compact': 15,
  wa: 19,
  link: 18,
  social: 24,
  'social-btn': 22,
  share: 27,
  empty: 25,
  'admin-social': 16,
  logo: 48,
});

/** kind → token ဇယား + CSS var အမည် စည်းမျဉ်း */
const KIND_TOKEN = {
  icon: { map: ICON_SIZES, cssVar: (t) => `--ic-${t}`, className: (t) => `ic ic-${t}`, fallback: 'md' },
  avatar: { map: AVATAR_SIZES, cssVar: (t) => `--ic-av-${t}`, className: (t) => `ic ic-av-${t}`, fallback: 'md' },
};

/** kind တစ်ခုအတွက် token အမည်/တန်ဖိုး ဇယား (ကိုယ်ပိုင် token အသစ် စစ်ရန်) */
export function sizeTokens(kind = 'icon') {
  const k = KIND_TOKEN[kind] || KIND_TOKEN.icon;
  return k.map;
}

/** token အားလုံး (semantic + avatar + role) — CSS parity စစ်ရန် အတွက် ပေါင်းထားသည် */
export function allSizeTokens() {
  const out = {};
  for (const [t, px] of Object.entries(ICON_SIZES)) out[`--ic-${t}`] = px;
  for (const [t, px] of Object.entries(AVATAR_SIZES)) out[`--ic-av-${t}`] = px;
  for (const [t, px] of Object.entries(ICON_ROLE_SIZES)) out[`--ic-${t}`] = px;
  return out;
}

/**
 * token အမည် (သို့) role အမည် (သို့) ကိန်း (သို့) "24px" → px ကိန်း။
 * မသိသော တန်ဖိုး → kind ၏ default token (ချိုးမကျစေရ · အရွယ် မပျောက်စေရ)
 */
export function sizeOf(token, kind = 'icon') {
  const k = KIND_TOKEN[kind] || KIND_TOKEN.icon;
  if (typeof token === 'number' && Number.isFinite(token) && token > 0) return token;
  const raw = String(token ?? '').trim();
  if (!raw) return k.map[k.fallback];
  if (k.map[raw] != null) return k.map[raw];
  if (ICON_ROLE_SIZES[raw] != null) return ICON_ROLE_SIZES[raw];
  const num = parseFloat(raw);
  if (Number.isFinite(num) && num > 0) return num;
  return k.map[k.fallback];
}

/**
 * ပြသမည့် အရွယ် — box အရွယ်နှင့် PNG ၏ natural အရွယ် အနည်းဆုံး (ဆွဲချဲ့ မဖြစ်ရ)။
 * natural မသိ (0/undefined — ပုံ မရောက်သေး · SVG) ဖြစ်လျှင် box အတိုင်း။
 */
export function cappedSize(box, natural) {
  const b = parseFloat(box);
  const boxPx = Number.isFinite(b) && b > 0 ? b : sizeOf('md');
  const n = parseFloat(natural);
  if (Number.isFinite(n) && n > 0) return Math.min(boxPx, n);
  return boxPx;
}

/**
 * icon ပုံ (PNG/SVG) အတွက် inline style — `auto` အရွယ် + token cap (ဆွဲချဲ့ မဖြစ်နိုင်)။
 * @param {string|number} token token အမည် (သို့) px
 * @param {{kind?: 'icon'|'avatar', fit?: 'contain'|'cover'}} [opts]
 */
export function iconStyle(token, opts = {}) {
  const box = sizeOf(token, opts.kind || 'icon');
  return {
    width: 'auto',
    height: 'auto',
    maxWidth: `${box}px`,
    maxHeight: `${box}px`,
    objectFit: opts.fit || 'contain',
  };
}

/**
 * avatar (photo) ပုံ အတွက် inline style — box အလယ်တွင် စတုရန်း `cover` ဖြစ်ပြီး
 * **natural အရွယ်ထက် မကြီး** (natural မသိလျှင် box အရွယ်အတိုင်း)။
 * @param {string|number} token
 * @param {number} [natural] ပုံ၏ အကျယ်/အမြင့် အနက် ကြီးသည့်တန်ဖိုး (naturalWidth/naturalHeight)
 */
export function avatarImgStyle(token, natural) {
  const box = sizeOf(token, 'avatar');
  const side = cappedSize(box, natural);
  return {
    width: `${side}px`,
    height: `${side}px`,
    maxWidth: `${box}px`,
    maxHeight: `${box}px`,
    objectFit: 'cover',
    borderRadius: 'inherit',
  };
}

/**
 * CSS cap declaration — ရှိရင်းစွဲ CSS selector များအတွက် `max-width/max-height` စုံတွဲ။
 * (token အမည် / role အမည် / px အားလုံး လက်ခံသည်)
 */
export function capDecl(token, kind = 'icon') {
  const box = sizeOf(token, kind);
  return `max-width: ${box}px; max-height: ${box}px;`;
}

/** CSS class အမည် — `.ic` (base) + `.ic-<token>` / `.ic-av-<token>` */
export function iconClass(token, kind = 'icon') {
  const k = KIND_TOKEN[kind] || KIND_TOKEN.icon;
  const name = k.map[token] != null ? token : k.fallback;
  return k.className(name);
}

/** CSS var အမည် (`--ic-lg` / `--ic-av-md`) — CSS rule များနှင့် parity စစ်ရန် */
export function iconCssVar(token, kind = 'icon') {
  const k = KIND_TOKEN[kind] || KIND_TOKEN.icon;
  const name = k.map[token] != null ? token : k.fallback;
  return k.cssVar(name);
}
