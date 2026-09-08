import { useEffect, useRef } from 'react';

// ငွေပမာဏ Input — ရိုက်တာနဲ့ ထောင်ဂဏန်း comma (,) အလိုအလျောက် ပြသည်
// ဥပမာ — "350000000" ရိုက်လျှင် "350,000,000" ပြ · ကီးဘုတ် caret နေရာ မပျက်စေရန် ထိန်းသည်
// (form state တွင် ကျပ်သန့်သန့် numeric string သာ သိမ်း — comma မပါ · server အတွက် အဆင်သင့်)
// props: value (string|number — comma မပါ), onChange (numeric string ပြန်ပေး), placeholder, ...rest
export default function MoneyInput({ value, onChange, placeholder, className = 'input', style, ...rest }) {
  const ref = useRef(null);

  const digits = (v) => String(v ?? '').replace(/[^0-9]/g, '');
  // ပြသမည့် ပုံစံ — ဂဏန်းများကို comma ထည့် (350000000 → 350,000,000)
  const fmt = (v) => {
    const d = digits(v);
    if (!d) return '';
    return Number(d).toLocaleString('en-US');
  };

  // value prop ပြောင်းလျှင် (form reset/edit load) — display ကို ပြန်ချိန်
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const want = fmt(value);
    if (el.value !== want) el.value = want;
  }, [value]);

  const handleInput = (e) => {
    const el = e.target;
    const d = digits(el.value);
    const caretFromEnd = el.value.length - el.selectionStart;
    const formatted = fmt(d);
    el.value = formatted;
    // caret နေရာ ထိန်း — ညာဘက်အဆုံးမှ ရိုက်နေရင် အဆုံးမှာပဲ ရှိနေစေ (comma ထည့်သွင်းမှုကြောင့် ခုန်မသွားရန်)
    const pos = Math.max(0, formatted.length - caretFromEnd);
    try { el.setSelectionRange(pos, pos); } catch { /* ignore */ }
    onChange && onChange(d); // form ကို ဂဏန်းသက်သက် ပြန်ပေး
  };

  return (
    <input
      ref={ref}
      type="text"
      inputMode="numeric"
      className={className}
      style={style}
      defaultValue={fmt(value)}
      onInput={handleInput}
      placeholder={placeholder}
      dir="ltr"
      {...rest}
    />
  );
}
