import { useCallback, useEffect, useRef, useState } from 'react';
import { api, setPasswordConfirm } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';

// ဒေတာပြောင်းလဲမှုမတိုင်မီ password ပြန်အတည်ပြုရန် — Admin → ဆက်တင်တွင်
// "ဒေတာပြောင်းလဲမှုတိုင်း စကားဝှက် အတည်ပြုရန်" ဖွင့်ထားမှသာ မေးပါမည် (api.js မှ setPasswordConfirm ဖြင့် ချိတ်ထားသည်)
export default function PasswordConfirm() {
  const { t } = useLang();
  const { settings } = useSettings() || {};
  const enabled = (settings || {}).require_password_on_save === '1';
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const resolveRef = useRef(null);
  const inputRef = useRef(null);

  const requestConfirm = useCallback(() => {
    if (!enabled) return Promise.resolve(true); // မဖွင့်ထားလျှင် မမေး
    return new Promise((resolve) => {
      resolveRef.current = resolve;
      setPw(''); setErr(''); setOpen(true);
      setTimeout(() => inputRef.current?.focus(), 50);
    });
  }, [enabled]);

  useEffect(() => {
    setPasswordConfirm(requestConfirm);
    return () => {
      setPasswordConfirm(null);
      resolveRef.current?.(false); // modal ဖွင့်နေစဉ် unmount ဖြစ်လျှင် စောင့်ဆိုင်းနေသော လုပ်ဆောင်ချက်ကို မချိတ်ပိတ်စေရန်
    };
  }, [requestConfirm]);

  const submit = async (e) => {
    e?.preventDefault();
    if (!pw || busy) return;
    setBusy(true); setErr('');
    try {
      await api.post('/api/auth/verify-password', { password: pw });
      setOpen(false);
      resolveRef.current?.(true);
    } catch (er) {
      setErr(er.message || t('စကားဝှက် မမှန်ပါ'));
      setPw('');
      setTimeout(() => inputRef.current?.focus(), 50);
    } finally { setBusy(false); }
  };

  const cancel = () => { setOpen(false); resolveRef.current?.(false); };

  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={cancel}>
      <div className="modal modal-sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span style={{ fontSize: 22 }}>🔒</span>
          <h3>{t('လုံခြုံရေး အတည်ပြုချက်')}</h3>
        </div>
        <div className="modal-body">
          <p className="text-sm muted" style={{ marginBottom: 12 }}>
            ဒေတာပြောင်းလဲမှု ပြုလုပ်ရန် — <b>{t('သင့်စကားဝှက်')}</b> ကို ပြန်ထည့်ပါ။ (မှတ်တမ်းအတွက် ဤလုပ်ဆောင်ချက်ကို မှတ်တမ်းတင်ပါမည်)
          </p>
          <form onSubmit={submit}>
            <input
              ref={inputRef}
              className="input mono"
              type="password"
              placeholder={t("စကားဝှက်")}
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              autoComplete="current-password"
            />
            {err && <div className="text-sm" style={{ color: 'var(--danger-readable)', marginTop: 8 }}>⚠️ {err}</div>}
            <div className="row" style={{ gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-ghost" onClick={cancel}>{t('မလုပ်တော့ပါ')}</button>
              <button type="submit" className="btn btn-primary" disabled={!pw || busy}>{busy ? t('စစ်နေသည်…') : t('✅ အတည်ပြုမည်')}</button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
