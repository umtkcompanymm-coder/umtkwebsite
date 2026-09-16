// ============================================================
//  Pager (Pagination) — စာရင်း ပြီးသွားပြီလား ဆိုသည်ကို အမြဲ မြင်ရစေရန် guard
//
//  မူလက `pages <= 1` ဖြစ်လျှင် null ပြန်သဖြင့် — စာရင်း တစ်မျက်နှာတည်း (ဥပမာ ၁၃ ခု) ဖြစ်ချိန်
//  ဘာမှ မပေါ်ပါ။ ဖောက်သည် \"Page 1 မှာ အကုန်ကုန်ပြီ\" ဟု ထင်နိုင်သည်။ ယခု — bar ကို အမြဲ ပြပြီး
//  \"A–B / N\" ဖြင့် ဘယ်အပိုင်းအထိ ပြသနေသည် + စုစုပေါင်း ဘယ်လောက် ရှိသည်ကို တွဲပြသည်။
// ============================================================
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import Pagination from './Pagination.jsx';

describe('Pagination — အမြဲ မြင်ရသော pager', () => {
  it('စာရင်း တစ်မျက်နှာတည်း ဖြစ်လည်း "1–13 / 13" ကို ပြသည် (null မဖြစ်ရ) ＋ မြှားများ ပိတ်ထားသည်', () => {
    const { container } = render(<Pagination page={1} perPage={15} total={13} onPage={() => {}} />);
    expect(container.querySelector('.pagination')).toBeTruthy();
    expect(screen.getByText('1–13 / 13')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Previous' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(true);
    expect(document.querySelector('.page-btn.active').textContent).toBe('1');
  });

  it('total = 0 ဖြစ်လျှင် ဘာမှ မပြပါ (ဗလာ စာရင်း — ပြစရာ အချက်အလက် မရှိ)', () => {
    const { container } = render(<Pagination page={1} perPage={15} total={0} onPage={() => {}} />);
    expect(container.querySelector('.pagination')).toBeNull();
  });

  it('အပိုင်းအခြား မှန်ကန်ပြီး နောက်စာမျက်နှာ နှိပ်လျှင် onPage ကို ခေါ်သည်', () => {
    const onPage = vi.fn();
    render(<Pagination page={2} perPage={15} total={47} onPage={onPage} />);
    expect(screen.getByText('16–30 / 47'), 'ဒုတိယ စာမျက်နှာ၏ အပိုင်းအခြား').toBeTruthy();
    expect(document.querySelector('.page-btn.active').textContent).toBe('2');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onPage).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(onPage).toHaveBeenCalledWith(1);
  });

  it('နောက်ဆုံး စာမျက်နှာတွင် Next ပိတ်ထားပြီး စာမျက်နှာ အားလုံး၏ အပိုင်းအခြား ပြည့်သည်', () => {
    render(<Pagination page={4} perPage={15} total={47} onPage={() => {}} />);
    expect(screen.getByText('46–47 / 47'), 'နောက်ဆုံး စာမျက်နှာတွင် ကျန်သည့် အရေအတွက်သာ').toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Previous' }).disabled).toBe(false);
  });
});
