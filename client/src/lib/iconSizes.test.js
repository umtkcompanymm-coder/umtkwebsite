// ============================================================
//  ⬛ icon-size system — JS token helper များ၏ အပြုအမူ
// ------------------------------------------------------------
//  ဤစနစ်၏ ကတိ — `<img>` သည် မိမိ box (token) ကို **မကျော်** သလို
//  **မူရင်း PNG အရွယ်ထက် ကြီးအောင် ဆွဲချဲ့ မခံရ** ပါ။
//  (CSS ↔ JS token parity ကို iconSizeCss.test.js က ထပ်စစ်သည်)
// ============================================================
import { describe, it, expect } from 'vitest';
import {
  AVATAR_SIZES,
  ICON_ROLE_SIZES,
  ICON_SIZES,
  allSizeTokens,
  avatarImgStyle,
  capDecl,
  cappedSize,
  iconClass,
  iconCssVar,
  iconStyle,
  sizeOf,
  sizeTokens,
} from './iconSizes.js';

describe('⬛ token ဇယားများ', () => {
  it('semantic/avatar token များသည် ကြီးလာသော အစီအစဉ် ဖြစ်ရမည် (xs < sm < …)', () => {
    for (const map of [ICON_SIZES, AVATAR_SIZES]) {
      const vals = Object.values(map);
      expect(vals).toEqual([...vals].sort((a, b) => a - b));
      expect(vals.every((v) => v > 0)).toBe(true);
    }
  });

  it('token များသည် frozen (မတော်တဆ ပြင်လို့ မရ)', () => {
    expect(Object.isFrozen(ICON_SIZES)).toBe(true);
    expect(Object.isFrozen(AVATAR_SIZES)).toBe(true);
    expect(Object.isFrozen(ICON_ROLE_SIZES)).toBe(true);
  });

  it('allSizeTokens — CSS var အမည်အတိုင်း (--ic-lg / --ic-av-md / --ic-wa) ပြန်သည်', () => {
    const all = allSizeTokens();
    expect(all['--ic-lg']).toBe(ICON_SIZES.lg);
    expect(all['--ic-av-md']).toBe(AVATAR_SIZES.md);
    expect(all['--ic-wa']).toBe(ICON_ROLE_SIZES.wa);
    expect(Object.keys(all).every((k) => k.startsWith('--ic'))).toBe(true);
  });
});

describe('⬛ sizeOf — token အမည် / role အမည် / px', () => {
  it('semantic token အမည်ကို px ပြန်သည်', () => {
    expect(sizeOf('lg')).toBe(ICON_SIZES.lg);
    expect(sizeOf('xxl')).toBe(ICON_SIZES.xxl);
  });

  it('role အမည် (chat · wa · social-btn · share …) ကိုလည်း လက်ခံသည်', () => {
    expect(sizeOf('chat')).toBe(ICON_ROLE_SIZES.chat);
    expect(sizeOf('social-btn')).toBe(ICON_ROLE_SIZES['social-btn']);
    expect(sizeOf('share')).toBe(ICON_ROLE_SIZES.share);
  });

  it('ကိန်း / "24px" ကို တိုက်ရိုက် လက်ခံသည် (component များက size={40} ပေးသည်)', () => {
    expect(sizeOf(40)).toBe(40);
    expect(sizeOf('24px')).toBe(24);
    expect(sizeOf('18')).toBe(18);
  });

  it('avatar token ကို kind="avatar" ဖြင့် ခွဲထုတ်သည် (--ic-av-*)', () => {
    expect(sizeOf('lg', 'avatar')).toBe(AVATAR_SIZES.lg);
    // avatar kind တွင် 'lg' သည် 52px — icon ၏ 24px မဟုတ် (token ရော kind ရော မှန်ရမည်)
    expect(sizeOf('lg', 'avatar')).not.toBe(sizeOf('lg'));
  });

  it('role token များ (chat/wa/social …) သည် kind နှစ်မျိုးလုံးတွင် တူညီသည် (UI နေရာအလိုက်)', () => {
    expect(sizeOf('chat', 'avatar')).toBe(ICON_ROLE_SIZES.chat);
    expect(sizeOf('social-btn', 'avatar')).toBe(ICON_ROLE_SIZES['social-btn']);
  });

  it('မသိသော တန်ဖိုး → default token (ချိုးမကျစေရ · အရွယ် မပျောက်စေရ)', () => {
    expect(sizeOf(undefined)).toBe(ICON_SIZES.md);
    expect(sizeOf('')).toBe(ICON_SIZES.md);
    expect(sizeOf('မသိ')).toBe(ICON_SIZES.md);
    expect(sizeOf(0)).toBe(ICON_SIZES.md);
    expect(sizeOf(-5)).toBe(ICON_SIZES.md);
  });
});

describe('⬛ cappedSize — ဆွဲချဲ့ မဖြစ်စေရ (min(box, natural))', () => {
  it('natural သေးလျှင် natural အတိုင်း (ဆွဲချဲ့ မခံရ)', () => {
    expect(cappedSize(96, 32)).toBe(32);
    expect(cappedSize(52, 24)).toBe(24);
  });

  it('natural ကြီးလျှင် box အတိုင်း (ကျုံ့သည်)', () => {
    expect(cappedSize(36, 192)).toBe(36);
    expect(cappedSize(22, 96)).toBe(22);
  });

  it('natural မသိ (0/undefined — ပုံ မရောက်သေး) လျှင် box အတိုင်း (layout မလှုပ်)', () => {
    expect(cappedSize(40, 0)).toBe(40);
    expect(cappedSize(40, undefined)).toBe(40);
    expect(cappedSize(40, null)).toBe(40);
  });

  it('box မမှန်လျှင်လည်း default box (icon md = 20) ဖြင့် တန်ဖိုး အမြဲ ပြန်သည်', () => {
    // box မသိ → cap မရှိ ဖြစ်မနေရ — default box ဖြင့် ကန့်သတ်သည်
    expect(cappedSize(undefined, 24)).toBe(ICON_SIZES.md);
    expect(cappedSize('မသိ', 24)).toBe(ICON_SIZES.md);
    expect(cappedSize(undefined, 8)).toBe(8);
  });
});

describe('⬛ iconStyle — `auto` အရွယ် + token cap', () => {
  it('width/height သည် auto (fixed px မဟုတ် — PNG ဆွဲချဲ့ မဖြစ်စေရ)', () => {
    const s = iconStyle('lg');
    expect(s.width).toBe('auto');
    expect(s.height).toBe('auto');
    expect(s.maxWidth).toBe(`${ICON_SIZES.lg}px`);
    expect(s.maxHeight).toBe(`${ICON_SIZES.lg}px`);
    expect(s.objectFit).toBe('contain');
  });

  it('ကိန်း (px) ဖြင့်လည်း တူညီသော cap ရသည်', () => {
    const s = iconStyle(22);
    expect(s.maxWidth).toBe('22px');
    expect(s.maxHeight).toBe('22px');
    expect(s.width).toBe('auto');
  });

  it('fit: cover ပေးလျှင် objectFit ပြောင်းသည် (box အလယ် ဖြတ်ပြ)', () => {
    expect(iconStyle('md', { fit: 'cover' }).objectFit).toBe('cover');
  });
});

describe('⬛ avatarImgStyle — စတုရန်း cover · natural အထိ သာ', () => {
  it('natural မသိလျှင် box အရွယ်အတိုင်း (ယခင်အတိုင်း — layout မလှုပ်)', () => {
    const s = avatarImgStyle('md');
    expect(s.width).toBe(`${AVATAR_SIZES.md}px`);
    expect(s.height).toBe(`${AVATAR_SIZES.md}px`);
    expect(s.maxWidth).toBe(`${AVATAR_SIZES.md}px`);
    expect(s.objectFit).toBe('cover');
  });

  it('natural သေးလျှင် ဆွဲချဲ့ မခံရ (96px avatar box ထဲ 32×32 ပုံ → 32px)', () => {
    const s = avatarImgStyle('xl', 32); // xl = 72
    expect(s.width).toBe('32px');
    expect(s.height).toBe('32px');
    expect(s.maxWidth).toBe(`${AVATAR_SIZES.xl}px`);
  });

  it('natural ကြီးလျှင် box အထိ ကျုံ့သာ ပြသည်', () => {
    const s = avatarImgStyle(40, 512);
    expect(s.width).toBe('40px');
    expect(s.height).toBe('40px');
  });
});

describe('⬛ CSS အမည် ထုတ်လုပ်ခြင်း', () => {
  it('iconClass — `.ic ic-lg` · avatar — `.ic ic-av-md`', () => {
    expect(iconClass('lg')).toBe('ic ic-lg');
    expect(iconClass('md', 'avatar')).toBe('ic ic-av-md');
  });

  it('iconClass — မသိသော token လျှင် default ကို သုံးသည် (class ပျောက် မနေရ)', () => {
    expect(iconClass('မသိ')).toBe('ic ic-md');
    expect(iconClass(undefined, 'avatar')).toBe('ic ic-av-md');
  });

  it('iconCssVar — `--ic-lg` / `--ic-av-md` (CSS rule များနှင့် parity)', () => {
    expect(iconCssVar('lg')).toBe('--ic-lg');
    expect(iconCssVar('md', 'avatar')).toBe('--ic-av-md');
  });

  it('capDecl — CSS text (ရှိရင်းစွဲ selector များအတွက်)', () => {
    expect(capDecl('social-btn')).toBe('max-width: 22px; max-height: 22px;');
  });

  it('sizeTokens — kind အလိုက် ဇယား', () => {
    expect(sizeTokens('avatar')).toBe(AVATAR_SIZES);
    expect(sizeTokens()).toBe(ICON_SIZES);
  });
});
