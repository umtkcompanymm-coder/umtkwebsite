// 🔀 အသိပေးချက် အမျိုးအစား filter tab — **admin ခေါင်းလောင်း (NotificationsBell)** နှင့်
// **website ခေါင်းလောင်း (CustomerBell)** နှစ်ခုလုံး ဤ component တစ်ခုတည်းကို ပြန်သုံးသည်။
//
// ဤနေရာတစ်ခုတည်း ပြင်လျှင် ခေါင်းလောင်း နှစ်ခုလုံး တူညီသွားသည် (ပုံစံ ကွဲထွက်ခြင်း မရှိတော့ပါ) —
//   · ပုံစံ (CSS): base.css မှ `.noti-tabs` / `.noti-tab` / `.noti-tab-n` (bundle နှစ်ခုလုံး load လုပ်သည်)
//   · အပြုအမူ: ဤ component (active ဖော်ပြမှု · aria-pressed · ရွေးစရာ တစ်ခုတည်းဆိုလျှင် မပြခြင်း)
//
// props
//   tabs   — [{ key, label, n }] (n = အရေအတွက်)
//   active — လက်ရှိ ရွေးထားသည့် key
//   onPick — (key) => void
//   label  — tablist ၏ aria-label (ဘာသာပြန်ထားသည့် စာသား ပို့ရန်)
export default function NotiTabs({ tabs, active, onPick, label }) {
  // ရွေးစရာ ၂ ခုအထက် ရှိမှသာ strip ပြသည် — တစ်ခုတည်းဆိုလျှင် ဗလာ (dead) tab ဖြစ်မည်
  if (!tabs || tabs.length < 2) return null;
  return (
    <div className="noti-tabs" role="group" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          className={`noti-tab ${active === tab.key ? 'active' : ''}`}
          aria-pressed={active === tab.key}
          onClick={() => onPick(tab.key)}
        >
          {tab.label}
          <span className="noti-tab-n">{tab.n}</span>
        </button>
      ))}
    </div>
  );
}
