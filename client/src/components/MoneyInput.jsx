import { useEffect, useRef } from 'react';

// ငွေပမာဏ Input — ရိုက်တာနဲ့ ထောင်ဂဏန်း comma (,) အလိုအလျောက် ပြသည်
// ဥပမာ — "350000000" ရိုက်လျှင် "350,000,000" ပြ · ကီးဘုတ် caret နေရာ မပျက်စေရန် ထိန်းသည်
// (form state တွင် ကျပ်သန့်သန့် numeric string သာ သိမ်း — comma မပါ · server အတွက် အဆင်သင့်)
// props: value (string|number — comma မပါ), onChange (numeric string ပြန်ပေး), placeholder,
//        decimals (0 = ကိန်းပြည့်သာ · 1-2 = ဒဿမ ခွင့်ပြု — ဥပမာ 1sqft ဈေး 12.92 သိန်း), ...rest
export default function MoneyInput({ value, onChange, placeholder, className = 'input', style, decimals = 0, onBlur, ...rest }) {
  const ref = useRef(null);
  const latest = useRef(value);
  const dec = Math.max(0, Math.min(4, Number(decimals) || 0));
  latest.current = value;

  // decimals = 0 → ဂဏန်းသက်သက် · decimals > 0 → ဒဿမ အမှတ် (.) တစ်ခုသာ ခွင့်ပြု ("1.2.3" → "1.23")
  const digits = (v) => {
    const s = String(v ?? '').replace(/[^0-9.]/g, '');
    if (!dec) return s.replace(/\./g, '');
    const i = s.indexOf('.');
    return i < 0 ? s : s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, '');
  };
  // ပြသမည့် ပုံစံ — ကိန်းပြည့်ပိုင်းကို comma ထည့် (350000000 → 350,000,000 · 12.9166 → 12.91)
  const fmt = (v) => {
    const d = digits(v);
    if (!d || d === '.') return '';
    const dot = d.indexOf('.');
    const int = dot < 0 ? d : d.slice(0, dot);
    const frac = dot < 0 ? '' : d.slice(dot + 1).slice(0, dec);
    const intFmt = int ? Number(int).toLocaleString('en-US') : '0';
    if (dot < 0 || !dec) return intFmt;
    return `${intFmt}.${frac}`;
  };

  // value prop ပြောင်းလျှင် (form reset/edit load/auto တွက်) — display ကို ပြန်ချိန်
  // (ရိုက်နေဆဲ focus ရှိလျှင် မထိပါ — "12." ရိုက်နေတုန်း ဒဿမ အမှတ် ပျောက်မသွားစေရန် · blur မှ ပြန်ချိန်သည်)
  useEffect(() => {
    const el = ref.current;
    if (!el || document.activeElement === el) return;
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
    // form ကို ဂဏန်းသက်သက် ပြန်ပေး — ဒဿမ အမှတ်အဆုံး ("12.") ကိုလည်း ဟုတ်တိုင်း ပေးသည်
    onChange && onChange(d === '.' ? '0.' : d);
  };

  const handleBlur = (e) => {
    const el = e.target;
    const want = fmt(latest.current);
    if (el.value !== want) el.value = want;
    onBlur && onBlur(e);
  };

  return (
    <input
      ref={ref}
      type="text"
      inputMode={dec ? 'decimal' : 'numeric'}
      className={className}
      style={style}
      defaultValue={fmt(value)}
      onInput={handleInput}
      onBlur={handleBlur}
      placeholder={placeholder}
      dir="ltr"
      {...rest}
    />
  );
}
