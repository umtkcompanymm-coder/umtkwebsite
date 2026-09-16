// ============================================================
//  ဇယား၏ ကိုယ်ပိုင် scroll — "အောက်တွင် နောက်ထပ် N ခု" အကြံပြုချက်
//
//  ⚠️ ပြဿနာ: admin list ဇယားများသည် `.table-scroll` (max-height 68vh) ဖြင့် ကိုယ်ပိုင် scroll
//  ရှိသည်။ မျက်နှာပြင်ပေါ်တွင် ဇယားက ဆုံးသည့်နေရာ၌ အနည်းငယ်သာ ကျန်နေလျှင် — မသိသေးသူက
//  "ဒီမှာ စာရင်း ကုန်ပြီ" ဟု ထင်နိုင်သည် (pager က `1–15 / 47` ပြသော်လည်း ဇယားအတွင်း
//  နောက်ထပ် လိုင်း ရှိသည်ကို မည်သည့်နေရာမှ မပြ)။
//
//  ယခု — ဇယား၏ အောက်စွန်းတွင် **sticky** အကြံပြုချက် တစ်လိုင်း ကပ်သည်။
//   · အောက်တွင် လိုင်း ကျန်သေးသလောက် ပြသည် — ဆုံးသွားလျှင် အလိုအလျောက် ပျောက် (`.is-empty`)
//   · ခလုတ် မဟုတ်ပါ (pointer-events: none) — လိုင်းများကို နှိပ်လျှင် ပုံမှန်အတိုင်း အလုပ်လုပ်သည်
//   · `.table-scroll` ထဲတွင် နောက်ဆုံးအဖြစ် ထည့်ရသည် — အခြား နေရာတွင် ထည့်လျှင် sticky
//     မဖြစ်၍ အလုပ်မလုပ်ပါ (guard test ဖြင့် လော့ထားသည်)
//   · element ကို အမြဲ render ထားသည် (ပျောက်ချိန်တွင် `display:none`) — မဟုတ်လျှင်
//     scroller ကို ref ဖြင့် ရှာ၍ တိုင်းတာလို့ မရတော့ပါ
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';

// scroller ၏ အောက်စွန်းအထိ လုံးလုံး မမြင်ရသော <tbody> လိုင်း အရေအတွက်
// (တစ်စိတ်တစ်ပိုင်း ဖြတ်နေလျှင်ပါ ရေတွက်သည် — scroll ဆွဲလိုက်လျှင် မြင်ရမည် ဖြစ်သဖြင့်)
export function countHiddenRows(scroller) {
  if (!scroller || typeof scroller.getBoundingClientRect !== 'function') return 0;
  const box = scroller.getBoundingClientRect();
  if (!box || !box.height) return 0;
  let n = 0;
  for (const row of scroller.querySelectorAll('tbody tr')) {
    const r = row.getBoundingClientRect();
    // 1px ခံသည် — sub-pixel ကြောင့် လိုင်းအပြည့်မြင်ရသည်ကို "ကျန်" ဟု မရေတွက်ရန်
    if (r.height > 0 && r.bottom > box.bottom + 1) n++;
  }
  return n;
}

export default function TableMoreHint() {
  const { t } = useLang();
  const ref = useRef(null);
  const [hidden, setHidden] = useState(0);

  useEffect(() => {
    const el = ref.current;
    const scroller = el?.closest('.table-scroll') || el?.parentElement;
    if (!scroller) return undefined;

    // rAF မရှိသော ပတ်ဝန်းကျင် (အိုသော browser / စမ်းသပ်မှု) အတွက် fallback
    const rafFn = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => setTimeout(fn, 0);
    const cafFn = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : clearTimeout;
    let raf = 0;
    const measure = () => { raf = 0; setHidden(countHiddenRows(scroller)); };
    const soon = () => { if (!raf) raf = rafFn(measure); };

    measure();
    scroller.addEventListener('scroll', soon, { passive: true });
    window.addEventListener('resize', soon);
    // လိုင်း ရောက်လာခြင်း / မျက်နှာပြင် ပြောင်းခြင်း (data ဆွဲပြီးချိန်) — အလိုအလျောက် ပြန်တိုင်း
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(soon) : null;
    ro?.observe(scroller);
    const table = scroller.querySelector('table');
    if (ro && table) ro.observe(table);

    return () => {
      scroller.removeEventListener('scroll', soon);
      window.removeEventListener('resize', soon);
      ro?.disconnect();
      if (raf) cafFn(raf);
    };
  }, []);

  return (
    <div className={`table-more${hidden ? '' : ' is-empty'}`} ref={ref}>
      <span className="table-more-ico" aria-hidden="true">↕</span>
      {t('အောက်တွင် နောက်ထပ်')} {hidden} {t('ခု')}
    </div>
  );
}
