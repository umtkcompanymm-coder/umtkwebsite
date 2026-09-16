// ============================================================
//  MoneyInput — ဒဿမ (decimals) ပံ့ပိုးမှု + ရိုက်နေဆဲ မနှောင့်ယှက်မှု
//
//  ဒဿမ လိုအပ်သည် — "1 စတုရန်းပေ ဈေး" ကို သိန်းဖြင့် ရိုက်သောအခါ 12.92 ကဲ့သို့
//  ဒဿမ ၂ နေရာ ရိုက်နိုင်ရမည် (default decimals=0 — ယခင်အတိုင်း ကိန်းပြည့်သာ)။
//  ⚠️ ဒုတိယ test က regression guard — input သည် controlled/uncontrolled ရောနေသဖြင့်
//  ရိုက်နေဆဲ (focus) တွင် value prop မှ ပြန်လည်ရေးသားလျှင် "12." ရိုက်လိုက်တာနှင့်
//  ဒဿမ အမှတ် ပျောက်သွားပြီး ဒဿမ ရိုက်လို့ လုံးဝ မရတော့ပါ။
// ============================================================
import { describe, expect, it, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import MoneyInput from './MoneyInput.jsx';

const type = (el, v) => fireEvent.input(el, { target: { value: v } });

describe('MoneyInput — decimals=0 (မူလ — ဈေးနှုန်း/ကျပ် အကွက်များ)', () => {
  it('comma ထည့်ပြီး ဂဏန်းသက်သက် ပြန်ပေးသည်', () => {
    const onChange = vi.fn();
    const { container } = render(<MoneyInput value="" onChange={onChange} />);
    const el = container.querySelector('input');
    type(el, '1500000');
    expect(el.value).toBe('1,500,000');
    expect(onChange).toHaveBeenCalledWith('1500000');
  });

  it('ဒဿမ အမှတ် ရိုက်လျှင် ယခင်အတိုင်း ဖယ်သည် (ကျပ် ကိန်းပြည့်)', () => {
    const onChange = vi.fn();
    const { container } = render(<MoneyInput value="" onChange={onChange} />);
    const el = container.querySelector('input');
    type(el, '12.9');
    expect(el.value).toBe('129');
    expect(onChange).toHaveBeenCalledWith('129');
  });
});

describe('MoneyInput — decimals=2 (1sqft ဈေး — သိန်း)', () => {
  it('ဒဿမ ၂ နေရာအထိ ရိုက်နိုင်ပြီး ရိုက်သည့်အတိုင်း ပြန်ပေးသည်', () => {
    const onChange = vi.fn();
    const { container } = render(<MoneyInput value="" decimals={2} onChange={onChange} />);
    const el = container.querySelector('input');
    type(el, '12.92');
    expect(el.value).toBe('12.92');
    expect(onChange).toHaveBeenLastCalledWith('12.92');
  });

  it('ဒဿမ အမှတ် နှစ်ခု/သုံးခု ရိုက်လျှင် ပထမတစ်ခုသာ ယူသည်', () => {
    const { container } = render(<MoneyInput value="" decimals={2} />);
    const el = container.querySelector('input');
    type(el, '1.2.3');
    expect(el.value).toBe('1.23');
  });

  it('value prop (ကျပ် → သိန်း ပြောင်းပြီးသား) ကို ဒဿမ ၂ နေရာအထိ ဖြတ်ပြသည်', () => {
    const { container } = render(<MoneyInput value="12.916667" decimals={2} />);
    const el = container.querySelector('input');
    expect(el.value).toBe('12.91');
  });

  it('⚠️ ရိုက်နေဆဲ (focus) တွင် value prop က ပြန်မရေးရ — "12." ရိုက်တာနှင့် ဒဿမ အမှတ် မပျောက်ရ', () => {
    const onChange = vi.fn();
    const { container, rerender } = render(<MoneyInput value="12" decimals={2} onChange={onChange} />);
    const el = container.querySelector('input');
    el.focus();
    type(el, '12.');
    expect(onChange).toHaveBeenLastCalledWith('12.');
    expect(el.value, 'ရိုက်နေဆဲတွင် ဒဿမ အမှတ် ရှိနေရမည်').toBe('12.');
    // parent က "12." ကို 12,000,000 ကျပ် အဖြစ် ပြောင်းပြီး value="12" ပြန်ပို့လာသည့် အခြေအနေ
    rerender(<MoneyInput value="12" decimals={2} onChange={onChange} />);
    expect(el.value, 'focus ရှိနေစဉ် prop sync မလုပ်ရ').toBe('12.');
    // ရိုက်ဆက်လိုက်လျှင် ဒဿမ ရိုက်လို့ ရဆဲ ဖြစ်ရမည် (12.9)
    type(el, '12.9');
    expect(el.value).toBe('12.9');
    expect(onChange).toHaveBeenLastCalledWith('12.9');
  });

  it('blur လုပ်လျှင် prop တန်ဖိုးဖြင့် ပြန်ညှိသည် (12. → 12)', () => {
    const { container } = render(<MoneyInput value="12" decimals={2} />);
    const el = container.querySelector('input');
    el.focus();
    type(el, '12.');
    expect(el.value).toBe('12.');
    el.blur();
    expect(el.value).toBe('12');
  });
});
