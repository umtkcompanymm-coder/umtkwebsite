import { useState } from 'react';
import { useLang } from '../context/LangContext.jsx';
import { IconPlus, IconX } from './Icons.jsx';

// Data List Editor — စာရင်းတစ်ခုချင်းစီကို chip အနေနဲ့ ပြပြီး ထည့်/ဖျက် လုပ်နိုင်သည်
// (textarea လို စာတစ်ကွက်ထဲ ရိုက်စရာ မလို — Data List ပုံစံ)
export default function ListEditor({ value = [], onChange, placeholder = 'အသစ်ထည့်ရန်…', maxLength = 40 }) {
  const { t } = useLang();
  const [text, setText] = useState('');

  const add = () => {
    const v = text.trim();
    if (!v) return;
    if (value.includes(v)) { setText(''); return; } // duplicate — ထပ်မထည့်
    onChange([...value, v]);
    setText('');
  };

  const remove = (item) => onChange(value.filter((x) => x !== item));

  const onKey = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); add(); }
    if (e.key === 'Backspace' && !text && value.length) remove(value[value.length - 1]);
  };

  return (
    <div className="list-editor">
      <div className="list-editor-chips">
        {value.length === 0 && <span className="list-editor-empty">{t('စာရင်းဗလာ — အသစ်ထည့်ပါ')}</span>}
        {value.map((item) => (
          <span key={item} className="list-editor-chip">
            <span className="le-label">{item}</span>
            <button type="button" className="le-x" onClick={() => remove(item)} title={t('ဖျက်မည်')} aria-label={`${t('ဖျက်မည်')} ${item}`}>
              <IconX />
            </button>
          </span>
        ))}
      </div>
      <div className="row" style={{ gap: 6 }}>
        <input
          className="input"
          value={text}
          maxLength={maxLength}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder={t(placeholder)}
        />
        <button type="button" className="btn btn-outline btn-sm" onClick={add} style={{ whiteSpace: 'nowrap' }}>
          <IconPlus /> {t('ထည့်မည်')}
        </button>
      </div>
    </div>
  );
}
