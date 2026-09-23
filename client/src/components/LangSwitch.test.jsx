// ============================================================
//  🌐 LangSwitch — ဘာသာစကား dropdown (admin topbar · site footer · mobile menu)
//
//  အရင် segmented bar (button ၃ ခု) မှ dropdown သို့ ပြောင်းခြင်းကို ကာသည် —
//   (က) idle state တွင် **ရွေးထားသည့် ဘာသာစကား တစ်ခုသာ** ပေါ်ခြင်း (နေရာ မယူစေရ · ရှာရမလို)
//   (ခ) click လုပ်မှ စာရင်း ပွင့်ခြင်း + ထို စာရင်းတွင် အားလုံး ရွေးနိုင်ခြင်း
//   (ဂ) ရွေးပြီးလျှင် ပိတ်ခြင်း · Escape/အပြင်ဘက် click ဖြင့် ပိတ်ခြင်း
//   (ဃ) a11y — aria-haspopup/expanded · role=listbox/option · aria-selected
//       (စာရင်းပိတ်နေချိန် ရွေးစရာများ DOM ထဲ မ ရှိရ — screen reader က မမြင်ရ)
// ============================================================
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { LangProvider } from '../context/LangContext.jsx';
import LangSwitch from './LangSwitch.jsx';

const renderSwitch = (props = {}) =>
  render(<LangProvider><LangSwitch {...props} /></LangProvider>);

const trigger = () => document.querySelector('.lang-switch-btn');
const menu = () => document.querySelector('.lang-switch-menu');

beforeEach(() => { localStorage.clear(); });
afterEach(() => { localStorage.clear(); });

describe('LangSwitch — ရွေးထားသည့် ဘာသာစကားသာ ပြသည်', () => {
  it('idle state တွင် button တစ်ခုတည်း — လက်ရှိ label သာ ပါသည်', () => {
    renderSwitch();
    expect(document.querySelectorAll('.lang-switch-btn').length).toBe(1);
    expect(trigger().textContent).toContain('မြန်မာ');
    expect(trigger().textContent).not.toContain('English');
    expect(trigger().textContent).not.toContain('中文');
    // စာရင်း ပိတ်ထားသည် — ရွေးစရာများ DOM ထဲ မ ရှိ
    expect(menu()).toBeNull();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('a11y — aria-haspopup="listbox" + aria-expanded="false" (ပိတ်)', () => {
    renderSwitch();
    expect(trigger().getAttribute('aria-haspopup')).toBe('listbox');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().getAttribute('aria-label')).toBe('ဘာသာစကား');
  });

  it('click လုပ်လျှင် စာရင်း ပွင့်သည် — ဘာသာစကား ၃ မျိုးလုံး + လက်ရှိအပေါ် ✓', () => {
    renderSwitch();
    fireEvent.click(trigger());
    const opts = screen.getAllByRole('option');
    expect(opts.map((o) => o.textContent.replace('✓', '').trim())).toEqual(['မြန်မာ', 'English', '中文']);
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(opts[0].getAttribute('aria-selected')).toBe('true');
    expect(opts[1].getAttribute('aria-selected')).toBe('false');
    expect(opts[0].classList.contains('on')).toBe(true);
  });

  it('ဘာသာစကား ရွေးလျှင် ပြောင်းသည် + စာရင်း ပိတ်သည် + trigger က ထို label ကို ပြသည်', () => {
    renderSwitch();
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole('option', { name: /English/ }));
    expect(localStorage.getItem('site_lang')).toBe('en');
    expect(menu()).toBeNull();
    expect(trigger().textContent).toContain('English');
    expect(trigger().textContent).not.toContain('မြန်မာ');
  });

  it('Escape နှင့် အပြင်ဘက် click က ပိတ်သည် (ဘာသာစကား မ ပြောင်း)', () => {
    renderSwitch();
    fireEvent.click(trigger());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu()).toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger());
    expect(menu()).not.toBeNull();
    fireEvent.mouseDown(document.body);
    expect(menu()).toBeNull();
    // ပိတ်ရုံသာ — ဘာသာစကား ပြောင်းမသွားရ (LangProvider က default ကို သိမ်းထားသည်)
    expect(localStorage.getItem('site_lang')).toBe('my');
    expect(trigger().textContent).toContain('မြန်မာ');
  });

  it('withIcon — 🌐 icon ပါလျှင် label နှင့် အတူ ပေါ်သည်', () => {
    renderSwitch({ withIcon: true });
    expect(trigger().querySelector('svg')).toBeTruthy();
    expect(trigger().textContent).toContain('မြန်မာ');
  });
});
