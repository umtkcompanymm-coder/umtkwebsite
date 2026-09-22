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

// ➕ "အသစ်ထည့်မည်" row — မြို့နယ်/ရပ်ကွက်/တိုင်း dropdown များတွင် အသစ် ထည့်လို့မရသည့်
// ပြဿနာ ပြန်မဖြစ်စေရန် (row ကို နှိပ်လျှင် argument မပါဘဲ onAdd() ခေါ်ရမည် — မိဘက box ဖွင့်သည် ·
// စာ ရိုက်ထားလျှင် ထိုစာသားဖြင့် onAdd(q) ခေါ်ရမည် · ကီးဘုတ် Enter လည်း အလားတူ)
function AddHarness({ onChange = vi.fn(), onAdd = vi.fn() }) {
  return (
    <SearchableSelect
      options={['တောင်ဒဂုံ', 'မြောက်ဒဂုံ']}
      value=""
      onChange={onChange}
      placeholder="မြို့နယ်"
      emptyLabel="— ရွေးပါ —"
      addLabel="➕ မြို့နယ်သစ် ထည့်မည်…"
      onAdd={onAdd}
    />
  );
}

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'မြို့နယ်' }));
const searchBox = () => document.querySelector('.ss-search');
const addRow = () => document.querySelector('.ss-add');

describe('SearchableSelect — အသစ်ထည့်ခြင်း (➕ row)', () => {
  it('စာ မရိုက်ဘဲ ➕ ကို နှိပ်လျှင် onAdd() ကို argument မပါဘဲ ခေါ်သည် (မိဘက ရိုက်ထည့်ရန် box ဖွင့်ရန်)', () => {
    const onAdd = vi.fn();
    render(<AddHarness onAdd={onAdd} />);
    openMenu();
    fireEvent.click(addRow());
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd.mock.calls[0][0]).toBeUndefined();
    expect(document.querySelector('.ss-menu')).toBeNull();
  });

  it('စာ ရိုက်ထားလျှင် ➕ row တွင် ထိုစာသား ပြပြီး — နှိပ်လျှင် onAdd(စာသား) ခေါ်သည်', () => {
    const onAdd = vi.fn();
    render(<AddHarness onAdd={onAdd} />);
    openMenu();
    fireEvent.change(searchBox(), { target: { value: 'ဗဟန်း' } });
    expect(addRow().textContent).toContain('ဗဟန်း');
    fireEvent.click(addRow());
    expect(onAdd).toHaveBeenCalledWith('ဗဟန်း');
    expect(document.querySelector('.ss-menu')).toBeNull();
  });

  it('ရှာမတွေ့သော အမည်ကို ရိုက်ပြီး Enter နှိပ်လျှင် onAdd(အမည်) ခေါ်သည် (ရိုက်ပြီး Enter ရုံနှင့် သိမ်း)', () => {
    const onAdd = vi.fn();
    render(<AddHarness onAdd={onAdd} />);
    openMenu();
    fireEvent.change(searchBox(), { target: { value: 'ဗဟန်း' } });
    fireEvent.keyDown(searchBox(), { key: 'Enter' });
    expect(onAdd).toHaveBeenCalledWith('ဗဟန်း');
  });

  it('တူညီသော စာလုံး ပါသော တန်ဖိုးများ ရှိသည့်တိုင် ↓ ဖြင့် ➕ row ရောက်ပြီး Enter နှိပ်လျှင် အသစ် ထည့်နိုင်သည်', () => {
    const onAdd = vi.fn();
    render(<AddHarness onAdd={onAdd} />);
    openMenu();
    fireEvent.change(searchBox(), { target: { value: 'ဒဂုံ' } });
    // [— ရွေးပါ —](0) [တောင်ဒဂုံ](1) [မြောက်ဒဂုံ](2) [➕](3) — နှစ်ချက် ဆင်း၍ add row သို့
    fireEvent.keyDown(searchBox(), { key: 'ArrowDown' });
    fireEvent.keyDown(searchBox(), { key: 'ArrowDown' });
    fireEvent.keyDown(searchBox(), { key: 'Enter' });
    expect(onAdd).toHaveBeenCalledWith('ဒဂုံ');
  });

  it('ရိုက်ထားသော စာနှင့် တစ်စိတ်တစ်ပိုင်း တူသော စာရင်း ရှိလျှင် Enter — ပထမဆုံး တန်ဖိုးကို ရွေးသည် (တန်ဖိုး ရှင်းမသွားရ)', () => {
    const onChange = vi.fn();
    const onAdd = vi.fn();
    render(<AddHarness onChange={onChange} onAdd={onAdd} />);
    openMenu();
    fireEvent.change(searchBox(), { target: { value: 'တောင်' } });
    fireEvent.keyDown(searchBox(), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('တောင်ဒဂုံ');
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('မိဘ (onAdd) က false ပြန်လျှင် — လက်မခံသော အမည်ကို trigger တွင် မ ပြရ (မသိမ်းဘဲ ပေါ်နေမှု ကာကွယ်)', () => {
    const onAdd = vi.fn(() => false);
    render(<AddHarness onAdd={onAdd} />);
    openMenu();
    fireEvent.change(searchBox(), { target: { value: 'Bahan' } });
    fireEvent.keyDown(searchBox(), { key: 'Enter' });
    expect(onAdd).toHaveBeenCalledWith('Bahan');
    expect(screen.getByRole('button', { name: 'မြို့နယ်' }).textContent).not.toContain('Bahan');
  });

  it('ရှိပြီးသား တန်ဖိုးနှင့် အတိအကျ တူသော စာ ရိုက်ပြီး ➕ နှိပ်လျှင် — အသစ် မထည့်ဘဲ ထိုတန်ဖိုးကို ရွေးသည်', () => {
    const onChange = vi.fn();
    const onAdd = vi.fn();
    render(<AddHarness onChange={onChange} onAdd={onAdd} />);
    openMenu();
    fireEvent.change(searchBox(), { target: { value: 'မြောက်ဒဂုံ' } });
    fireEvent.click(addRow());
    expect(onChange).toHaveBeenCalledWith('မြောက်ဒဂုံ');
    expect(onAdd).not.toHaveBeenCalled();
  });
});
