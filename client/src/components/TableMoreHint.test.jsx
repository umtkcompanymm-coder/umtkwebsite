// ============================================================
//  TableMoreHint — "အောက်တွင် နောက်ထပ် N ခု" အကြံပြုချက်
//
//  ဇယားကိုယ်ပိုင် scroll (68vh) ဆုံးချိန် စာရင်း ကုန်သွားပြီဟု ထင်စရာ မဖြစ်စေရန် — အောက်တွင်
//  လိုင်း ကျန်သေးသလောက် ပြပြီး ဆုံးသွားလျှင် အလိုအလျောက် ပျောက်ရမည် (`.is-empty`)။
//  jsdom တွင် layout မရှိသဖြင့် rect များကို ကိုယ်တိုင် ပုံဖော်ပြီး တိုင်းတာသည်။
//  component ကို `.table-scroll` အတွင်း တိုက်ရိုက် mount လုပ်သည် (codemod က ထိုနေရာတွင် ထည့်သည်)။
// ============================================================
import { afterEach, describe, expect, it } from 'vitest';
import { act, waitFor } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import TableMoreHint, { countHiddenRows } from './TableMoreHint.jsx';
import { LangProvider } from '../context/LangContext.jsx';

const roots = [];

afterEach(() => {
  for (const r of roots.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});

// rect ပုံဖော်ခြင်း — element တစ်ခုချင်းစီအတွက် (top, bottom) သတ်မှတ်နိုင်သည်
function stubRects(list) {
  for (const [el, top, bottom] of list) {
    if (!el) throw new Error('rect stub — element မတွေ့ပါ');
    el.getBoundingClientRect = () => ({ top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top });
  }
}

// scroller (`.table-scroll`) + ၅ လိုင်း ဇယား + hint slot ဖန်တီးသည်
function makeTree() {
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="table-scroll">
      <table><tbody>
        <tr id="r1"></tr><tr id="r2"></tr><tr id="r3"></tr><tr id="r4"></tr><tr id="r5"></tr>
      </tbody></table>
      <div class="hint-host"></div>
    </div>`;
  document.body.appendChild(wrap);
  return wrap.querySelector('.table-scroll');
}

async function mountHint(scroller) {
  const host = scroller.querySelector('.hint-host');
  const root = createRoot(host);
  roots.push(root);
  await act(async () => { root.render(<LangProvider><TableMoreHint /></LangProvider>); });
  return scroller.querySelector('.table-more');
}

const rectsFor = (scroller, tops) => stubRects([
  [scroller, 0, 100],
  ...['#r1', '#r2', '#r3', '#r4', '#r5'].map((sel, i) => [scroller.querySelector(sel), tops[i], tops[i] + 25]),
]);

describe('countHiddenRows — scroller အောက်စွန်းအထိ မမြင်ရသော လိုင်း', () => {
  it('အပေါ်စွန်းတွင် ရှိပြီးသား လိုင်းများကို မရေတွက်ပါ (အောက်တွင် ကျန်သည်သာ)', () => {
    const scroller = makeTree();
    rectsFor(scroller, [-60, -20, 20, 60, 90]); // အောက်စွန်း (100) ကို #r5 ကျော်
    expect(countHiddenRows(scroller), 'အောက်တွင် ၁ လိုင်းသာ ကျန်').toBe(1);
  });

  it('တစ်စိတ်တစ်ပိုင်း ဖြတ်နေသော လိုင်းကိုပါ ရေတွက်သည် (scroll ဆွဲလျှင် မြင်ရမည်)', () => {
    const scroller = makeTree();
    rectsFor(scroller, [-20, 20, 60, 100, 140]); // #r4 (100→125)၊ #r5
    expect(countHiddenRows(scroller)).toBe(2);
  });
});

describe('TableMoreHint — ပြခြင်း / အလိုအလျောက် ပျောက်ခြင်း', () => {
  it('အောက်တွင် လိုင်း ကျန်သေးလျှင် အရေအတွက် ပြသည်', async () => {
    const scroller = makeTree();
    // scroller = [0,100]၊ လိုင်း တစ်ခုချင်း ၂၅px — #r4/#r5 သည် အောက်စွန်း ကျော်
    rectsFor(scroller, [0, 25, 50, 100, 125]);
    const more = await mountHint(scroller);
    expect(more.className, 'mount ချိန်တွင် တိုင်းပြီးသား').not.toContain('is-empty');
    expect(more.textContent).toContain('အောက်တွင် နောက်ထပ် 2');

    // အောက်တွင် လိုင်း ၄ ခု ကျန်သည့် အခြေအနေ (#r1 သာ မြင်ရ)
    await act(async () => {
      rectsFor(scroller, [75, 100, 125, 150, 175]);
      scroller.dispatchEvent(new Event('scroll'));
    });
    // တိုင်းတာမှုသည် rAF ဖြင့် လုပ်သဖြင့် အလိုအလျောက် ပြောင်းသည်အထိ စောင့်သည်
    await waitFor(() => expect(scroller.querySelector('.table-more').textContent).toContain('အောက်တွင် နောက်ထပ် 4'));
  });

  it('အောက်စွန်းအထိ ရောက်သွားလျှင် အလိုအလျောက် ပျောက်သည်', async () => {
    const scroller = makeTree();
    rectsFor(scroller, [0, 25, 50, 100, 125]);
    const more = await mountHint(scroller);
    expect(more.className, 'အောက်တွင် ၂ လိုင်း ကျန်').not.toContain('is-empty');

    await act(async () => {
      rectsFor(scroller, [-100, -75, -50, -25, 0]); // နောက်ဆုံးလိုင်းအထိ မြင်ရ
      scroller.dispatchEvent(new Event('scroll'));
    });
    await waitFor(() => expect(scroller.querySelector('.table-more').className).toContain('is-empty'));
  });

  it('ဇယား ဗလာ/အနိမ့် (scroll မဖြစ်) ဖြစ်လျှင် ဘာမှ မပြပါ', async () => {
    const scroller = makeTree();
    rectsFor(scroller, [-50, -25, 0, 25, 50]); // လိုင်း အားလုံး scroller အထဲ (scroll မဖြစ်)
    const more = await mountHint(scroller);
    expect(more.className).toContain('is-empty');
  });
});
