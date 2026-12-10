import { useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { api } from '../api.js';
import { useSettings } from '../context/SettingsContext.jsx';
import { useLang } from '../context/LangContext.jsx';

export default function ResetPassword() {
  const { t } = useLang();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const { settings } = useSettings() || {};
  const s = settings || {};
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (pw.length < 8) return setError(t('စကားဝှက် အနည်းဆုံး 8 လုံး ထည့်ပါ'));
    if (pw !== pw2) return setError(t('စကားဝှက် နှစ်ခု မတူပါ'));
    setBusy(true);
    try {
      const res = await api.post('/api/auth/reset-password', { token, new_password: pw });
      setDone(true);
    } catch (err) {
      setError(err.message || t('ပြန်လည်သတ်မှတ်၍မရပါ'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
    {/* ♿ Skip link — keyboard ဖြင့် အဓိက အကြောင်းအရာသို့ တိုက်ရိုက် (WCAG 2.4.1) — <main> ပြင်ပ (ပထမ focusable) */}
    <a className="skip-link" href="#main">{t('အဓိက အကြောင်းအရာ')}</a>
    {/* Standalone page (SiteLayout ပြင်ပ) — landmark-one-main အတွက် <main> ထည့်သည် */}
    <main className="login-wrap" id="main" tabIndex={-1}>
      <form className="login-card" onSubmit={submit}>
        <div className="login-logo">
          {s.logo ? <img src={s.logo} alt="logo" /> : '🏠'}
        </div>
        <h1 className="login-title">{t('🔑 စကားဝှက် ပြန်လည်သတ်မှတ်ရန်')}</h1>
        <div className="sub">{s.company_name || 'အိမ်ခြံမြေစနစ်'} — Admin</div>

        {!token ? (
          <div className="empty" style={{ marginTop: 16 }}>{t('Link မမှန်ကန်ပါ — စာရင်းမှတ်တမ်းမှ ပြန်လည်တောင်းခံပါ။')}</div>
        ) : done ? (
          <div className="empty" style={{ marginTop: 16 }}>
            {t('✅ စကားဝှက် ပြောင်းလဲပြီးပါပြီ — ယခု ဝင်နိုင်ပါပြီ။')}
            <div style={{ marginTop: 14 }}><Link className="btn btn-primary" to="/login">{t('→ ဝင်ရန်')}</Link></div>
          </div>
        ) : (
          <>
            <div className="field" style={{ marginTop: 18 }}>
              <label htmlFor="rp-pw">{t('စကားဝှက် အသစ်')}</label>
              <input id="rp-pw" className="input" type="password" value={pw}
                onChange={(e) => setPw(e.target.value)} placeholder={t('အနည်းဆုံး 6 လုံး')} autoFocus />
            </div>
            <div className="field">
              <label htmlFor="rp-pw2">{t('စကားဝှက် အသစ် (ထပ်ရိုက်)')}</label>
              <input id="rp-pw2" className="input" type="password" value={pw2}
                onChange={(e) => setPw2(e.target.value)} placeholder={t('ထပ်ရိုက်ပါ')} />
            </div>
            {/* ♿ WCAG 4.1.3 — error ကို screen reader ကို ကြေညာပါ */}
            {error && <div className="error-box" role="alert">{error}</div>}
            <button className="btn btn-primary btn-lg btn-block" disabled={busy || !pw || !pw2} type="submit">
              {busy ? t('လုပ်ဆောင်နေသည်…') : t('🔑 စကားဝှက် ပြောင်းမည်')}
            </button>
            <Link to="/login" className="btn-link" style={{ display: 'block', textAlign: 'center', marginTop: 12 }}>{t('← ဝင်ရန် ပြန်သွားမည်')}</Link>
          </>
        )}
      </form>
    </main>
    </>
  );
}
