// ============================================================
//  🔀 NotiTabs — admin ခေါင်းလောင်းနှင့် website ခေါင်းလောင်း မျှဝေသော filter tab component
//
//  ဤ component တစ်ခုတည်းကို ပြင်လျှင် ခေါင်းလောင်း နှစ်ခုလုံး တူညီသွားရမည်။ ဤ test က —
//   (က) ရွေးစရာ တစ်ခုတည်းဆိုလျှင် strip လုံးဝ မပြခြင်း (ဗလာ/dead tab မဖြစ်စေရ)၊
//   (ခ) ရွေးထားသည့် tab ကို active + aria-pressed=true ဖြင့် ဖော်ပြခြင်း၊
//   (ဂ) နှိပ်လျှင် onPick(key) ကို ခေါ်ခြင်း ＋ အရေအတွက် ပြခြင်း — တို့ကို လော့ထားသည်။
// ============================================================
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import NotiTabs from './NotiTabs.jsx';

const TABS = [
  { key: 'all', label: 'အားလုံး', n: 4 },
  { key: 'followup', label: 'Follow-up', n: 3 },
];

describe('NotiTabs — မျှဝေသော filter tab', () => {
  it('ရွေးစရာ ၂ ခုအထက် ရှိလျှင် tab များနှင့် အရေအတွက်ကို ပြသည်', () => {
    render(<NotiTabs tabs={TABS} active="all" onPick={() => {}} label="အမျိုးအစား" />);
    const btns = [...document.querySelectorAll('.noti-tab')];
    expect(btns.map((b) => b.textContent)).toEqual(['အားလုံး4', 'Follow-up3']);
    expect(document.querySelector('.noti-tabs').getAttribute('aria-label')).toBe('အမျိုးအစား');
  });

  it('ရွေးထားသည့် tab ကို active ＋ aria-pressed=true ဖြင့် ဖော်ပြသည်', () => {
    render(<NotiTabs tabs={TABS} active="followup" onPick={() => {}} label="l" />);
    const [first, second] = document.querySelectorAll('.noti-tab');
    expect(first.classList.contains('active')).toBe(false);
    expect(first.getAttribute('aria-pressed')).toBe('false');
    expect(second.classList.contains('active')).toBe(true);
    expect(second.getAttribute('aria-pressed')).toBe('true');
  });

  it('နှိပ်လျှင် onPick(key) ကို ခေါ်သည်', () => {
    const onPick = vi.fn();
    render(<NotiTabs tabs={TABS} active="all" onPick={onPick} label="l" />);
    fireEvent.click(screen.getByRole('button', { name: /Follow-up/ }));
    expect(onPick).toHaveBeenCalledWith('followup');
  });

  it('ရွေးစရာ တစ်ခုတည်း (သို့) ဗလာ ဖြစ်လျှင် strip လုံးဝ မပြပါ (dead tab မဖြစ်စေရ)', () => {
    const { container } = render(<NotiTabs tabs={[TABS[0]]} active="all" onPick={() => {}} label="l" />);
    expect(container.querySelector('.noti-tabs')).toBeNull();
    const { container: c2 } = render(<NotiTabs tabs={[]} active="all" onPick={() => {}} label="l" />);
    expect(c2.querySelector('.noti-tabs')).toBeNull();
  });
});
