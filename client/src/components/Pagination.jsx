// စာရင်း စာမျက်နှာ ခွဲခြင်း (pager) — Properties · Clients · Transactions · Wanted · Inquiries · History
//
// ⚠️ မူလ အခြေအနေ: `pages <= 1` ဖြစ်လျှင် null ပြန်သဖြင့် —
//   1. စာရင်း တစ်မျက်နှာတည်း (ဥပမာ ၁၃ ခု) ဖြစ်ချိန် **ဘာမှ မပြပါ** → \"အားလုံး ပြီးသွားပြီလား\" ဆိုသည်ကို
//      ခန့်မှန်းရသည် (ဖောက်သည် \"Page 1 မှာ အကုန်ကုန်ပြီ\" ဟု ထင်နိုင်)။
//   2. စာမျက်နှာ များလျှင်လည်း ဤ bar သည် ဇယား၏ အောက်တွင် ရှိသဖြင့် — ဇယားကိုယ်တိုင်
//      (`.table-scroll` — max-height 68vh) scroll ဖြစ်နေချိန် bar သည် မျက်နှာပြင် အောက်သို့ ကျော်နေပြီး
//      \"နောက်စာမျက်နှာ ရှိသည်ကို မမြင်ရ\" ဖြစ်သည် (အပြင်ဘက် scroll ကို ထပ်ဆွဲမှ မြင်ရသည်)။
//
// ယခု — total > 0 ရှိသလောက် **အမြဲ** ပြပြီး \"A–B / N\" (ဘယ်အပိုင်းအထိ ပြသနေသည် + စုစုပေါင်း) ကို
// ဘေးတွင် တွဲပြသည်၊ bar ကိုယ်တိုင်ကို admin.css မှ viewport အောက်ခြေတွင် ကပ် (sticky) ထားသည်။
export default function Pagination({ page, perPage, total, onPage }) {
  const totalN = Number(total) || 0;
  if (totalN <= 0) return null; // စာရင်း ဗလာ — ပြစရာ အချက်အလက် မရှိ
  const pages = Math.max(1, Math.ceil(totalN / perPage));
  const nums = [];
  const start = Math.max(1, page - 2);
  const end = Math.min(pages, page + 2);
  for (let i = start; i <= end; i++) nums.push(i);
  // လက်ရှိ ပြသနေသည့် အပိုင်းအခြား (ဥပမာ 16–30 / 47)
  const from = (page - 1) * perPage + 1;
  const to = Math.min(page * perPage, totalN);

  return (
    <div className="pagination">
      <span className="pagination-info">{from}–{to} / {totalN}</span>
      <div className="pagination-btns">
        <button type="button" className="page-btn" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous">‹</button>
        {start > 1 && <><button type="button" className="page-btn" onClick={() => onPage(1)}>1</button>{start > 2 && <span className="muted">…</span>}</>}
        {nums.map((n) => (
          <button type="button" key={n} className={`page-btn ${n === page ? 'active' : ''}`} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}>{n}</button>
        ))}
        {end < pages && <><span className="muted">…</span><button type="button" className="page-btn" onClick={() => onPage(pages)}>{pages}</button></>}
        <button type="button" className="page-btn" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next">›</button>
      </div>
    </div>
  );
}
