import { useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useLang } from '../context/LangContext.jsx';

export default function Login() {
  const { login, completeOtp, user, loading } = useAuth();
  const { settings } = useSettings();
  const { t } = useLang();
  const navigate = useNavigate();
  const [mode, setMode] = useState('login'); // login | otp | forgot
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpMethod, setOtpMethod] = useState('email'); // email | authenticator
  const [forgotEmail, setForgotEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!loading && user) return <Navigate to="/app" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setMsg('');
    setBusy(true);
    try {
      const res = await login(username.trim(), password);
      if (res && res.otp_required) { setMode('otp'); setOtpMethod(res.method || 'email'); setPassword(''); return; }
      navigate('/app');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const submitOtp = async (e) => {
    e.preventDefault();
    setError(''); setMsg('');
    setBusy(true);
    try {
      await completeOtp(username.trim(), otpCode.trim());
      navigate('/app');
    } catch (err) { setError(err.message); setOtpCode(''); }
    finally { setBusy(false); }
  };

  const submitForgot = async (e) => {
    e.preventDefault();
    setError(''); setMsg('');
    setBusy(true);
    try {
      const res = await api.post('/api/auth/forgot-password', { email: forgotEmail.trim() });
      setMsg(res.message || t('Email ပို့ပြီးပါပြီ — inbox ကို စစ်ပါ'));
      setForgotEmail('');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const h1 = settings?.company_name || 'အိမ်ခြံမြေစနစ်';

  return (
    // Login သည် SiteLayout ပြင်ပ (standalone) — landmark-one-main အတွက် <main> ထည့်သည်
    <main className="login-page" id="main">
      <form className="login-card" onSubmit={mode === 'otp' ? submitOtp : mode === 'forgot' ? submitForgot : submit}>
        <div className="login-logo">
          {settings?.logo ? <img src={settings.logo} alt="logo" /> : <img src="/icons/umtk-logo.png" alt={settings?.company_name || 'UMTK Real Estate'} />}
        </div>
        <h1>{h1}</h1>
        <div className="sub">{settings?.tagline || 'အိမ်၊ ခြံ၊ မြေ အကျိုးဆောင်'}</div>

        {error && <div className="login-error">⚠️ {error}</div>}
        {msg && <div className="login-error" style={{ color: 'var(--success, #16a34a)' }}>✅ {msg}</div>}

        {mode === 'login' && (
          <>
            <div className="field">
              <label htmlFor="login-username">{t('အသုံးပြုသူအမည်')}</label>
              <input id="login-username" className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" />
            </div>
            <div className="field">
              <label htmlFor="login-password">{t('စကားဝှက်')}</label>
              <input id="login-password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </div>
            <button className="btn btn-primary btn-lg btn-block" disabled={busy} type="submit">
              {busy ? t('ဝင်ရောက်နေသည်…') : t('ဝင်မည်')}
            </button>
            <div style={{ textAlign: 'center', marginTop: 10 }}>
              <button type="button" className="btn-link" onClick={() => { setMode('forgot'); setError(''); setMsg(''); }}>{t('🔑 စကားဝှက် မေ့နေပါသလား?')}</button>
            </div>
            {/* 🔐 default credentials hint ကို ဖယ်ထားသည် — login page ပေါ်တွင် password မဖော်ပြ (security) */}
          </>
        )}

        {mode === 'otp' && (
          <>
            <div className="field">
              <label htmlFor="login-otp">{otpMethod === 'authenticator' ? t('🔐 ဖုန်းထဲက Authenticator App မှ Code (6 လုံး) သို့မဟုတ် Backup Code') : otpMethod === 'telegram' ? t('📱 Telegram သို့ ပို့ထားသော Code (6 လုံး)') : t('🔐 Email သို့ ပို့ထားသော Code (6 လုံး)')}</label>
              <input id="login-otp" className="input mono" style={{ letterSpacing: 5, textAlign: 'center', fontSize: 22 }} value={otpCode}
                onChange={(e) => {
                  // Authenticator: TOTP (6 digit) သို့မဟုတ် Backup code (10 alnum) — နှစ်မျိုးလုံး လက်ခံ
                  const v = otpMethod === 'authenticator'
                    ? e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
                    : e.target.value.replace(/[^0-9]/g, '').slice(0, 6);
                  setOtpCode(v);
                }} autoFocus inputMode={otpMethod === 'authenticator' ? 'text' : 'numeric'} autoCapitalize="characters" />
            </div>
            <button className="btn btn-primary btn-lg btn-block" disabled={busy || otpCode.length < 6} type="submit">
              {busy ? t('စစ်နေသည်…') : t('✅ အတည်ပြုမည်')}
            </button>
            <div style={{ textAlign: 'center', marginTop: 10 }}>
              <button type="button" className="btn-link" onClick={() => { setMode('login'); setError(''); setMsg(''); }}>{t('← ပြန်ဝင်ရန်')}</button>
            </div>
            <div className="login-hint">
              {otpMethod === 'authenticator'
                ? 'ဖုန်းထဲက Authenticator App ကို ဖွင့်ပြီး လက်ရှိ code ကို ရိုက်ပါ (30 စက္ကန့်တစ်ခါ ပြောင်းသည်) — ဖုန်းပျောက်လျှင် သိမ်းထားသော Backup Code (10 လုံး) ရိုက်နိုင်သည်'
                : otpMethod === 'telegram'
                ? 'Telegram Bot ထံမှ ပို့ထားသော Code ကို ရိုက်ပါ · ၅ မိနစ်အတွင်း သုံးပါ'
                : 'Code မရောက်ရင် inbox / spam ကို စစ်ပါ · ၅ မိနစ်အတွင်း သုံးပါ'}
            </div>
          </>
        )}

        {mode === 'forgot' && (
          <>
            <div className="field">
              <label htmlFor="login-forgot">{t('အကောင့်၏ Email')}</label>
              <input id="login-forgot" className="input" type="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} placeholder="you@example.com" autoFocus />
            </div>
            <button className="btn btn-primary btn-lg btn-block" disabled={busy || !forgotEmail} type="submit">
              {busy ? t('ပို့နေသည်…') : t('📧 Reset Link ပို့မည်')}
            </button>
            <div style={{ textAlign: 'center', marginTop: 10 }}>
              <button type="button" className="btn-link" onClick={() => { setMode('login'); setError(''); setMsg(''); }}>{t('← ဝင်ရန်')}</button>
            </div>
            <div className="login-hint">Link ကို သင့် email သို့ ပို့ပါမည် (၁ နာရီ သက်တမ်း) — SMTP ဖွင့်ထားမှသာ အလုပ်လုပ်သည်</div>
          </>
        )}
      </form>
    </main>
  );
}
