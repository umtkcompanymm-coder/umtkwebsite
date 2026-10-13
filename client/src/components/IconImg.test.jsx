// ============================================================
//  ⬛ IconImg — icon/avatar ပုံအားလုံးအတွက် shared component
// ------------------------------------------------------------
//  စစ်သည့် အချက် —
//    · icon mode — `width/height: auto` + token `max-*` (မူရင်းထက် မကြီး)
//    · avatar mode — natural အရွယ် ဖတ်ပြီး `min(box, natural)` စတုရန်း cover
//    · PNG load ဖြစ်ချိန် natural သေးလျှင် **ဆွဲချဲ့ မခံရ** (ဤစနစ်၏ အဓိက ကတိ)
// ============================================================
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import IconImg from './IconImg.jsx';
import { AVATAR_SIZES, ICON_SIZES, ICON_ROLE_SIZES } from '../lib/iconSizes.js';

/** jsdom သည် ပုံ တကယ် မဆွဲသဖြင့် natural အရွယ်ကို ကိုယ်တိုင် သတ်မှတ်ပြီး load event ဖြစ်စေသည် */
function loaded(img, w, h = w) {
  Object.defineProperty(img, 'naturalWidth', { value: w, configurable: true });
  Object.defineProperty(img, 'naturalHeight', { value: h, configurable: true });
  fireEvent.load(img);
}

describe('⬛ IconImg — icon mode (token cap)', () => {
  it('default — `.ic ic-md` class + md token cap (width/height auto)', () => {
    render(<IconImg src="/icons/whatsapp.png" alt="WhatsApp" />);
    const img = screen.getByAltText('WhatsApp');
    expect(img.className).toBe('ic ic-md');
    expect(img.style.width).toBe('auto');
    expect(img.style.height).toBe('auto');
    expect(img.style.maxWidth).toBe(`${ICON_SIZES.md}px`);
    expect(img.style.maxHeight).toBe(`${ICON_SIZES.md}px`);
  });

  it('size="lg" — token အရွယ် လိုက်သည်', () => {
    render(<IconImg src="/icons/facebook.png" alt="fb" size="lg" />);
    const img = screen.getByAltText('fb');
    expect(img.style.maxWidth).toBe(`${ICON_SIZES.lg}px`);
    expect(img.className).toBe('ic ic-lg');
  });

  it('role token (social-btn / share …) — class မရှိသော်လည်း cap ရသည်', () => {
    render(<IconImg src="/icons/tiktok.png" alt="tt" size="social-btn" />);
    const img = screen.getByAltText('tt');
    expect(img.style.maxWidth).toBe(`${ICON_ROLE_SIZES['social-btn']}px`);
    expect(img.style.maxHeight).toBe(`${ICON_ROLE_SIZES['social-btn']}px`);
  });

  it('ကိန်း (px) ပေးလျှင်လည်း တူညီသော cap', () => {
    render(<IconImg src="/icons/viber.png" alt="vb" size={22} />);
    expect(screen.getByAltText('vb').style.maxWidth).toBe('22px');
  });

  it('className ပေးလျှင် ပေါင်းစပ်သည် · style override လည်း ရသည်', () => {
    render(<IconImg src="/icons/youtube.png" alt="yt" size="sm" className="chat-btn-img" style={{ padding: 1 }} />);
    const img = screen.getByAltText('yt');
    expect(img.className).toBe('ic ic-sm chat-btn-img');
    expect(img.style.padding).toBe('1px');
  });
});

describe('⬛ IconImg — avatar mode (natural အရွယ်ထက် မကြီး)', () => {
  it('natural မသိချိန် — box အရွယ်အတိုင်း (layout မလှုပ်)', () => {
    render(<IconImg kind="avatar" src="/a.png" alt="av" size="md" />);
    const img = screen.getByAltText('av');
    expect(img.style.width).toBe(`${AVATAR_SIZES.md}px`);
    expect(img.style.height).toBe(`${AVATAR_SIZES.md}px`);
    expect(img.style.objectFit).toBe('cover');
  });

  it('natural သေးလျှင် ဆွဲချဲ့ မခံရ — 96px box + 32×32 ပုံ → 32px', () => {
    render(<IconImg kind="avatar" src="/a.png" alt="small" size={96} />);
    const img = screen.getByAltText('small');
    loaded(img, 32, 32);
    expect(img.style.width).toBe('32px');
    expect(img.style.height).toBe('32px');
    expect(img.style.maxWidth, 'box ကို မကျော်ရ').toBe('96px');
  });

  it('natural ကြီးလျှင် box အထိ ကျုံ့သာ ပြသည်', () => {
    render(<IconImg kind="avatar" src="/a.png" alt="big" size={36} />);
    const img = screen.getByAltText('big');
    loaded(img, 512, 384);
    expect(img.style.width).toBe('36px');
    expect(img.style.height).toBe('36px');
  });

  it('fit="cover" ဖြင့်လည်း (kind မပါဘဲ) avatar mode သို့ ရောက်သည်', () => {
    render(<IconImg src="/a.png" alt="cover" size={40} fit="cover" />);
    const img = screen.getByAltText('cover');
    expect(img.style.objectFit).toBe('cover');
    loaded(img, 24, 24);
    expect(img.style.width).toBe('24px');
  });

  it('onError ကို ရှေ့သို့ ပို့သည် (ClientAvatar/AgentAvatar fallback အတွက်)', () => {
    const onError = vi.fn();
    render(<IconImg kind="avatar" src="/broken.png" alt="brk" size={40} onError={onError} />);
    fireEvent.error(screen.getByAltText('brk'));
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('onLoad ကိုလည်း ချိတ်ထားသည် (natural အရွယ် တိုင်းပြီး သော်လည်း လက်ခံသူကို ခေါ်သည်)', () => {
    const onLoad = vi.fn();
    render(<IconImg src="/a.png" alt="cb" size={40} onLoad={onLoad} />);
    loaded(screen.getByAltText('cb'), 20, 20);
    expect(onLoad).toHaveBeenCalledTimes(1);
  });
});
