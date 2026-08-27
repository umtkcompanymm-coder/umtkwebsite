// Regression test — SearchableSelect ကို Modal အတွင်း သုံးသောအခါ dropdown menu က
// modal backdrop ရဲ့ နောက်မှာ ပိတ်မိမသွားစေရန်:
//  · menu ကို document.body သို့ portal လုပ်ထားရမည် (modal .modal-body ထဲ မဟုတ်)
//  · .ss-menu ၏ z-index သည် .modal-backdrop (2000) ထက် မြင့်ရမည် — toast (3000) အောက်
// ဒီစစ်ဆေးမှု မရှိခဲ့ပါက Admin → User အသစ် modal ထဲက Role/Group dropdown များ
// နှိပ်လို့မရတော့သည့် ပြဿနာ (menu က backdrop နောက်တွင် ပိတ်မိနေခြင်း) ပြန်ဖြစ်နိုင်သည်။
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Modal from './Modal.jsx';
import SearchableSelect from './SearchableSelect.jsx';

// jsdom သည် stylesheet များကို load မလုပ်၍ computed z-index မရနိုင်သောကြောင့်
// source CSS (base.css) မှ z-index တန်ဖိုးများကို တိုက်ရိုက် ဖတ်စစ်သည်။
function zIndexOf(css, selector) {
  const m = css.match(new RegExp(`${selector}\\s*\\{[^}]*z-index\\s*:\\s*(\\d+)`));
  return m ? Number(m[1]) : null;
}

// vitest က cwd (client/) မှ run သည် — src/styles/base.css ကို တိုက်ရိုက် ဖတ်သည်
const BASE_CSS = readFileSync(resolve('src/styles/base.css'), 'utf8');

// Admin → User အသစ် modal ပုံစံ — Role dropdown ကို Modal အတွင်း ထားသည်
function Harness({ onChange = vi.fn() }) {
  return (
    <Modal open onClose={vi.fn()} title="Test Modal">
      <SearchableSelect
        options={[
          { value: 'admin', label: 'Admin' },
          { value: 'staff', label: 'Staff' },
        ]}
        value=""
        onChange={onChange}
        placeholder="အခန်းကဏ္ဍ"
      />
    </Modal>
  );
}

describe('SearchableSelect — Modal အတွင်း dropdown', () => {
  it('trigger နှိပ်လျှင် menu ဖွင့်ပြီး document.body သို့ portal လုပ်သည် (modal အတွင်း မပိတ်မိ)', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'အခန်းကဏ္ဍ' });
    fireEvent.click(trigger);
    const menu = document.querySelector('.ss-menu');
    expect(menu).toBeTruthy();
    // portal — modal .modal-body ၏ အတွင်းတွင် ရှိမနေရ (overflow/stacking ပြဿနာ မဖြစ်စေရန်)
    expect(menu.parentElement).toBe(document.body);
    expect(screen.getByRole('option', { name: 'Admin' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Staff' })).toBeTruthy();
  });

  it('option ရွေးလျှင် onChange ခေါ်ပြီး menu ပိတ်သည်', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'အခန်းကဏ္ဍ' }));
    fireEvent.click(screen.getByRole('option', { name: 'Admin' }));
    expect(onChange).toHaveBeenCalledWith('admin');
    expect(document.querySelector('.ss-menu')).toBeNull();
  });

  it('menu အပြင် နှိပ်လျှင် menu ပိတ်သည် (outside-click)', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'အခန်းကဏ္ဍ' }));
    expect(document.querySelector('.ss-menu')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(document.querySelector('.ss-menu')).toBeNull();
  });

  it('menu z-index သည် modal backdrop (2000) အထက်၊ toast (3000) အောက်တွင် ရှိရမည်', () => {
    const menuZ = zIndexOf(BASE_CSS, '\\.ss-menu');
    const backdropZ = zIndexOf(BASE_CSS, '\\.modal-backdrop');
    const toastZ = zIndexOf(BASE_CSS, '\\.toast-wrap');
    expect(menuZ).not.toBeNull();
    expect(backdropZ).not.toBeNull();
    expect(toastZ).not.toBeNull();
    // backdrop နောက်မှာ ပိတ်မိနေလျှင် dropdown နှိပ်လို့မရသည့် ပြဿနာ ပြန်ဖြစ်သည်
    expect(menuZ).toBeGreaterThan(backdropZ);
    // toast များကို menu က မဖုံးစေရန်
    expect(menuZ).toBeLessThan(toastZ);
  });
});
