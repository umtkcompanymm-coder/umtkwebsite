// ============================================================
//  SearchableSelect — Tab ဖြင့် ကွက်တစ်ခုမှ တစ်ခုသို့ ဆက်သွားနိုင်ရမည်
//
//  🐞 ဖြစ်ခဲ့ဖူးသည့် အမှား — menu သည် portal (document.body) ဖြစ်နေသဖြင့်
//     Tab သည် menu ထဲက option ခလုတ်များဆီ ရောက်သွားပြီး (option များလျှင် အကြိမ်များစွာ)
//     dropdown မပိတ်ဘဲ ပိတ်နေသည် → “စာရင်းသွင်းရာတွင် Box တစ်ခုမှ တစ်ခုသို့ Tab နှင့် သွားလို့မရ”
//     ဟု ခံစားရသည်။ ယခု Tab နှိပ်လျှင် menu ပိတ်ပြီး နောက်ကွက်သို့ ဆက်သွားသည်။
// ============================================================
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LangProvider } from '../context/LangContext.jsx';
import SearchableSelect from './SearchableSelect.jsx';

// ⚠️ menu ကို createPortal(document.body) ဖြင့် ဆောက်သဖြင့် `container` ထဲ မရှိပါ — document မှ ရှာရသည်
afterEach(() => cleanup());

const OPTIONS = [
  { value: 'a', label: 'တစ်' },
  { value: 'b', label: 'နှစ်' },
  { value: 'c', label: 'သုံး' },
];

function setup() {
  const onChange = vi.fn();
  const view = render(
    <LangProvider>
      <div>
        <SearchableSelect options={OPTIONS} value="" onChange={onChange} placeholder="— ရွေးပါ —" />
        <input data-testid="next" placeholder="နောက် ကွက်" />
      </div>
    </LangProvider>,
  );
  return { onChange, ...view };
}

describe('SearchableSelect — Tab အစီအစဉ်', () => {
  it('menu မဖွင့်ထားလျှင် Tab သည် နောက် ကွက်သို့ ပုံမှန်အတိုင်း သွားသည်', async () => {
    const user = userEvent.setup();
    const { container } = setup();
    await user.tab();                                   // trigger ပေါ် ရောက်
    expect(container.querySelector('.ss-trigger')).toBe(document.activeElement);
    await user.tab();                                   // → နောက် ကွက်
    expect(screen.getByTestId('next')).toBe(document.activeElement);
  });

  it('menu ဖွင့်ထားလျှင် Tab နှိပ်တာနှင့် menu ပိတ်ပြီး နောက် ကွက်သို့ သွားသည် (dropdown ထဲ ပိတ်မနေရ)', async () => {
    const user = userEvent.setup();
    const { container } = setup();
    await user.click(container.querySelector('.ss-trigger'));   // menu ဖွင့် (ရှာကွက် ရရှိသည်)
    expect(document.querySelector('.ss-menu'), 'menu မဖွင့်ပါ').toBeTruthy();

    await user.tab();                                   // Tab — ပိတ်ပြီး ဆက်သွားရမည်
    expect(document.querySelector('.ss-menu'), 'Tab နှိပ်ပြီးနောက်လည်း menu ပွင့်နေဆဲ').toBeFalsy();
    expect(screen.getByTestId('next')).toBe(document.activeElement);
  });

  it('option ခလုတ်များသည် Tab အစီအစဉ်ထဲ မပါရ (↑/↓/Enter ဖြင့်သာ ရွေးသည်)', async () => {
    const user = userEvent.setup();
    const { container } = setup();
    await user.click(container.querySelector('.ss-trigger'));
    const opts = [...document.querySelectorAll('.ss-opt')];
    expect(opts.length).toBeGreaterThan(0);
    for (const b of opts) expect(b.tabIndex, `option ခလုတ် Tab အစီအစဉ်ထဲ ပါနေသည်: ${b.textContent}`).toBe(-1);
  });

  it('Shift+Tab ဆိုလျှင် menu ပိတ်ပြီး အရှေ့ကွက်သို့ သွားသည်', async () => {
    const user = userEvent.setup();
    const { container } = setup();
    await user.tab();
    await user.click(container.querySelector('.ss-trigger'));
    expect(document.querySelector('.ss-menu')).toBeTruthy();
    await user.tab({ shift: true });
    expect(document.querySelector('.ss-menu')).toBeFalsy();
    // အရှေ့တွင် ကွက် မရှိလျှင် crash မဖြစ်ရ (focus သည် body ဖြစ်နိုင်သည်)
    expect(document.activeElement).not.toBeNull();
  });
});
