// 💰 CommissionFields — ကော်မရှင် ပမာဏ (ယူနစ် ရွေး) + % (နှစ်လမ်းသွား)
//
//  တောင်းဆိုချက် (2026-10-01):
//   ① "ကော်မရှင်မှာ ဂဏန်းအတွက် Unit ပါစေချင်တယ်" — ပမာဏ row တွင် ကျပ်/သိန်း ရွေးနိုင်ရမည်
//   ② "% နဲ့ ထည့်ရင် ကော်မရှင် ဂဏန်း ချိန်းသွားရမည်" — % ရိုက်လျှင် သိမ်းမည့် ပမာဏ (ကျပ်) ပါ
//      အလိုအလျောက် ပြည့်ရမည် (မှတ်တမ်း ပြတာတွင်ပါ ထို တန်ဖိုး ပေါ်ရမည်)
import { describe, it, expect, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { LangProvider } from '../context/LangContext.jsx';
import CommissionFields from './CommissionFields.jsx';

afterEach(cleanup);

// ဖောင်များ (Transactions · PropertyDetail) ကဲ့သို့ controlled ဖြင့် ချိတ်သည်
function Harness({ price = '15000000000', currency = 'MMK', defaultUnit = 'lakh', initial = {} }) {
  const [v, setV] = useState({ commission: '', commission_pct: '', ...initial });
  return (
    <LangProvider>
      <CommissionFields
        price={price}
        currency={currency}
        commission={v.commission}
        commissionPct={v.commission_pct}
        defaultUnit={defaultUnit}
        onChange={(patch) => setV((s) => ({ ...s, ...patch }))}
      />
      <output data-testid="amount">{String(v.commission)}</output>
      <output data-testid="pct">{String(v.commission_pct)}</output>
    </LangProvider>
  );
}

const amountInput = () => document.querySelector('input[type="text"]');
const pctInput = () => document.querySelector('input[type="number"]');
const amountOut = () => screen.getByTestId('amount').textContent;
const pctOut = () => screen.getByTestId('pct').textContent;

describe('CommissionFields — ကော်မရှင် (% ↔ ပမာဏ · ယူနစ်)', () => {
  it('percent ရိုက်လျှင် ပမာဏ (ကျပ်) အလိုအလျောက် ပြည့်၍ သိမ်းမည့် တန်ဖိုး ဖြစ်သည်', () => {
    render(<Harness />);
    fireEvent.change(pctInput(), { target: { value: '2' } });
    // ဈေး 15,000,000,000 × 2% = 300,000,000 ကျပ် (= 3,000 သိန်း)
    expect(amountOut()).toBe('300000000');
    expect(pctOut()).toBe('2');
    // ပမာဏ input တွင်ပါ ပြသည် (သိန်း ယူနစ်အတိုင်း — 3,000)
    expect(amountInput().value).toBe('3,000');
  });

  it('ပမာဏ ရိုက်လျှင် % ကို ပြန်တွက်ပြသည် (နှစ်လမ်းသွား)', () => {
    render(<Harness />);
    // သိန်း ယူနစ်ဖြင့် 3,000 (= 300,000,000 ကျပ်) → 2%
    fireEvent.input(amountInput(), { target: { value: '3000' } });
    expect(amountOut()).toBe('300000000');
    expect(pctOut()).toBe('2');
  });

  it('👁 ယူနစ် ရွေးနိုင်သည် — ကျပ် ရွေးလျှင် ရိုက်သည့် ဂဏန်း ကျပ်အတိုင်း (သိန်း မဟုတ်)', () => {
    render(<Harness />);
    // ယူနစ် dropdown (<SearchableSelect> — portal) မှ ကျပ် ရွေးသည်
    fireEvent.click(document.querySelector('.ss-trigger'));
    const kyetOpt = [...document.querySelectorAll('.ss-menu .ss-opt, .ss-menu button')]
      .find((b) => b.textContent.trim() === 'ကျပ်');
    expect(kyetOpt, 'ယူနစ် စာရင်းထဲ ကျပ် မရှိပါ').toBeTruthy();
    fireEvent.click(kyetOpt);
    // ကျပ် ယူနစ်ဖြင့် 3,000,000 ရိုက်လျှင် 3,000,000 ကျပ် (သိန်း ဖြင့် မြှောက်မခံရ)
    fireEvent.input(amountInput(), { target: { value: '3000000' } });
    expect(amountOut()).toBe('3000000');
    expect(amountInput().value).toBe('3,000,000');
  });

  it('ငွေကြေး MMK မဟုတ်လျှင် ယူနစ် selector မပေါ် (USD/THB စသည် — ယူနစ် မရှိ)', () => {
    render(<Harness currency="USD" price="50000" />);
    expect(document.querySelector('.ss-trigger')).toBe(null);
    expect(document.querySelectorAll('input').length).toBe(2); // ပမာဏ + %
  });

  it('ဆက်တင် money_unit (ကျပ်) အတိုင်း မူလ ယူနစ် ဖြစ်သည်', () => {
    render(<Harness defaultUnit="kyat" />);
    expect(document.querySelector('.ss-trigger').textContent.trim()).toBe('ကျပ်');
    fireEvent.input(amountInput(), { target: { value: '3000000' } });
    expect(amountOut()).toBe('3000000');
  });

  it('⚠️ % နှင့် ပမာဏ မကိုက်လျှင် သတိပေးစာ ပြသည် (မှတ်တမ်းအဟောင်း/data မှား)', () => {
    render(<Harness initial={{ commission: '3000000', commission_pct: '2' }} />);
    expect(screen.getByText(/မကိုက်ညီပါ/)).toBeTruthy();
  });

  it('ဈေးနှုန်း မရှိသေးလျှင် % ရိုက်လည် ပမာဏ မချိန် (မှားမှား မတွက်ရ)', () => {
    render(<Harness price="" />);
    fireEvent.change(pctInput(), { target: { value: '2' } });
    expect(pctOut()).toBe('2');
    expect(amountOut()).toBe('');
  });
});
