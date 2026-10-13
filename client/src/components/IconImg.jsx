import { useEffect, useRef, useState } from 'react';
import { AVATAR_SIZES, ICON_SIZES, avatarImgStyle, iconStyle } from '../lib/iconSizes.js';

// ============================================================
//  ⬛ IconImg — icon / logo / avatar ပုံတိုင်းအတွက် shared component
// ------------------------------------------------------------
//  ဤ component ကို သုံးလျှင် `<img>` သည် မိမိ box (token) ကို **မကျော်နိုင်** သလို
//  **မူရင်း PNG အရွယ်ထက် လည်း ကြီးအောင် ဆွဲချဲ့ခံရမည် မဟုတ်ပါ**။
//    · icon mode (default) — `width:auto` + `max-width/height: <token>` →
//      96×96 PNG ကဲ့သို့ ကြီးသော ပုံသည် token အရွယ်အထိ ကျုံ့ပြီး · 16×16 ကဲ့သို့ သေးသောပုံ မူရင်းအတိုင်း
//    · avatar mode (`kind="avatar"` / `fit="cover"`) — ပုံ load ဖြစ်ချိန် natural အရွယ်ကို ဖတ်၍
//      `min(box, natural)` စတုရန်း `cover` ဖြင့် ပြသည် (အဝိုင်း/ကတ် box ကို ဆွဲချဲ့ မခံရ)
//
//  token စနစ်တစ်ခုတည်းမှ ရယူသည် — base.css `:root --ic-*` ↔ lib/iconSizes.js (parity: iconSizeCss.test.js)
//  ဥပမာ — `<IconImg src="/icons/whatsapp.png" size="chat" />` · `<IconImg kind="avatar" size={40} src={photo} />`
// ============================================================

/** CSS class (`.ic ic-lg`) ကို semantic token များအတွက်သာ ထည့်သည် — class မရှိသော role/px ဖြစ်လျှင် ချန်သည် */
function tokenClass(size, kind) {
  if (typeof size !== 'string') return '';
  if (kind === 'avatar') return AVATAR_SIZES[size] != null ? `ic ic-av-${size}` : '';
  return ICON_SIZES[size] != null ? `ic ic-${size}` : '';
}

export default function IconImg({
  src,
  alt = '',
  size = 'md',
  kind = 'icon',
  fit,
  className = '',
  style,
  onLoad,
  onError,
  ...rest
}) {
  const ref = useRef(null);
  const [natural, setNatural] = useState(0);
  const cover = kind === 'avatar' || fit === 'cover';

  // natural အရွယ် (အကျယ်/အမြင့် အနက် ကြီးသည်) — ဆွဲချဲ့ မခံရစေရန် တိုင်းတာသည်
  const measure = () => {
    const el = ref.current;
    if (!el) return;
    const w = el.naturalWidth || 0;
    const h = el.naturalHeight || 0;
    const n = Math.max(w, h);
    if (n > 0) setNatural((prev) => (prev === n ? prev : n));
  };

  // browser cache မှ ချက်ချင်း ပြလျှင် `load` event မလာတော့သဖြင့် — complete ဖြစ်ပြီးသားကို ကိုယ်တိုင် တိုင်းသည်
  useEffect(measure, [src]);

  const sizing = cover ? avatarImgStyle(size, natural) : iconStyle(size, { kind });
  const cls = cover ? className : [tokenClass(size, kind), className].filter(Boolean).join(' ');

  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      className={cls || undefined}
      style={{ ...sizing, ...style }}
      onLoad={(e) => { measure(); if (onLoad) onLoad(e); }}
      onError={onError}
      {...rest}
    />
  );
}
