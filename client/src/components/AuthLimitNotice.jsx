import { useEffect, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';

const fmt = (s) => {
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${m}:${String(ss).padStart(2, '0')}`;
};

// api.js က error ပေါ်တွင် data (attempts_left / locked / retry_after_seconds) တွဲပို့သည် —
// server trackFailures/rateLimit မှ ပြန်လာသော response ကို ဖတ်ရန်
export function authErrData(err) {
  return (err && err.data) || {};
}

// lim = { attempts?: number, lockUntil?: ms-timestamp } | null
// - attempts → "ကြိုးစားခွင့် ကျန်: N"
// - lockUntil → live countdown (ဆုံးလျှင် onExpire ခေါ်သည်)
export default function AuthLimitNotice({ lim, onExpire }) {
  const { t } = useLang();
  const [left, setLeft] = useState(() => (lim?.lockUntil ? Math.max(0, Math.ceil((lim.lockUntil - Date.now()) / 1000)) : 0));

  useEffect(() => {
    if (!lim || !lim.lockUntil) return;
    const tick = () => {
      const s = Math.max(0, Math.ceil((lim.lockUntil - Date.now()) / 1000));
      setLeft(s);
      if (s <= 0) { if (onExpire) onExpire(); return true; }
      return false;
    };
    tick();
    const iv = setInterval(() => { if (tick()) clearInterval(iv); }, 500);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lim]);

  if (!lim) return null;
  // ♿ WCAG 4.1.3 — lock ချိန်ကို ကြေညာ; attempts ကို polite ဖြင့် ကြေညာ (countdown ကို ထပ်ခါ မကြေညာရ)
  if (lim.lockUntil) {
    return <div className="pl-error" role="alert">🔒 {t('ထပ်စမ်းရန် ကျန်')} <b>{fmt(left)}</b></div>;
  }
  if (lim.attempts != null) {
    return <div className="pl-error" role="status" aria-live="polite" style={{ color: 'var(--warning, #d97706)' }}>⏳ {t('ကြိုးစားခွင့် ကျန်')}: <b>{lim.attempts}</b></div>;
  }
  return null;
}
