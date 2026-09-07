import { useState } from 'react';
import AuthLimitNotice from '../components/AuthLimitNotice.jsx';
import { useNavigate, Navigate, Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useLang } from '../context/LangContext.jsx';

// ============================================================
// ⚙️ Staff / Admin Login
// Modern split-panel design: ဘယ်ဘက် brand/marketing panel ·
// ညာဘက် login / 2FA / forgot ဖောင် (glass card · icon inputs)
// ============================================================

const Icon = ({ d, size = 18, stroke = 'currentColor' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);

const I = {
  user: <Icon d={<><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>} />,
  building: <Icon d={<><path d="M3 21h18" /><path d="M5 21V7l7-4 7 4v14" /><path d="M9 9h1m4 0h1M9 13h1m4 0h1M9 17h1m4 0h1" /></>} />,
  mail: <Icon d={<><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></>} />,
  lock: <Icon d={<><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>} />,
  eye: <Icon d={<><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></>} />,
  eyeOff: <Icon d={<><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><path d="m1 1 22 22" /></>} />,
  check: <Icon d={<path d="M20 6 9 17l-5-5" />} />,
  arrow: <Icon d={<path d="M19 12H5m7 7-7-7 7-7" />} />,
};

const FIELD = ({ icon, ...rest }) => (
  <div className="pl-input">
    <span className="pl-input-icon">{icon}</span>
    <input {...rest} />
  </div>
);

const FEATURES = [
  { icon: <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>🏠</span>, title: 'Property CRM', desc: 'စာရင်း · ဓာတ်ပုံ · မြေပုံ အားလုံး တစ်နေရာတည်းတွင်' },
  { icon: <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>📊</span>, title: 'Dashboard & Reports', desc: 'ရောင်းဝယ်မှု · စာရင်းဇယားများ ချက်ချင်း ကြည့်ရန်' },
  { icon: <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>🔐</span>, title: '2FA Security', desc: 'Authenticator / Email / Telegram နှစ်ဆင့် လုံခြုံရေး' },
  { icon: <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>💾</span>, title: 'Encrypted Backups', desc: 'ဒေတာများကို အရန်သိမ်း၍ လုံခြုံစွာ ကာကွယ်ထား' },
];

export default function Login() {
  const { login, completeOtp, user, loading } = useAuth();
  const { settings } = useSettings();
  const { t } = useLang();
  const navigate = useNavigate();
  const [mode, setMode] = useState('login'); // login | otp | forgot
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpMethod, setOtpMethod] = useState('email'); // email | authenticator
  const [forgotEmail, setForgotEmail] = useState('');
  const [remember, setRemember] = useState(true); // 🔖 Remember Device — OTP ပြီးရင် 30 ရက် မမေးရန် (default ဖွင့်)
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  // Login lock/attempts — server မှ attempts_left / retry_after_seconds ပါသော response ကို ပြသည်
  const [lim, setLim] = useState(null);
  const [busy, setBusy] = useState(false);

  if (!loading && user) return <Navigate to={user.role === 'agent' ? '/portal' : '/app'} replace />;

  const applyErr = (err) => {
    setError(err.message);
    const d = err.data || {};
    if (d.locked && d.retry_after_seconds) setLim({ attempts: 0, lockUntil: Date.now() + d.retry_after_seconds * 1000 });
    else if (typeof d.attempts_left === 'number') setLim({ attempts: Math.max(0, d.attempts_left), lockUntil: null });
    else setLim(null);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setMsg(''); setLim(null);
    setBusy(true);
    try {
      const res = await login(username.trim(), password);
      if (res && res.otp_required) { setMode('otp'); setOtpMethod(res.method || 'email'); setPassword(''); return; }
      navigate(res?.role === 'agent' ? '/portal' : '/app');
    } catch (err) { applyErr(err); }
    finally { setBusy(false); }
  };

  const submitOtp = async (e) => {
    e.preventDefault();
    setError(''); setMsg(''); setLim(null);
    setBusy(true);
    try {
      await completeOtp(username.trim(), otpCode.trim(), true);
      navigate('/app');
    } catch (err) { applyErr(err); setOtpCode(''); }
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
    } catch (err) { applyErr(err); }
    finally { setBusy(false); }
  };

  const h1 = settings?.company_name || 'အိမ်ခြံမြေစနစ်';

  return (
    // Login သည် SiteLayout ပြင်ပ (standalone) — landmark-one-main အတွက် <main> ထည့်သည်
    <main className="portal-login" id="main">
      {/* decorative blobs */}
      <div className="pl-blob pl-blob-1" />
      <div className="pl-blob pl-blob-2" />
      <div className="pl-blob pl-blob-3" />

      <div className="pl-wrap">
        {/* ─── Left: brand / marketing panel ─── */}
        <aside className="pl-brand">
          <div className="pl-brand-top">
            <div className="pl-logo">
              {settings?.logo ? <img src={settings.logo} alt="logo" /> : <span>⚙️</span>}
            </div>
            <div className="pl-brand-name">{h1}</div>
          </div>

          <h1 className="pl-brand-h">⚙️ {t('Staff / Admin Portal')}</h1>
          <p className="pl-brand-sub">
            {t('သင့်အဖွဲ့၏ စီမံခန့်ခွဲမှု — စာရင်း၊ ဈေးနှုန်း၊ ဖောက်သည်၊ ဘဏ်စာရင်းများကို တစ်နေရာတည်းတွင် ထိန်းချုပ်ပါ')}
          </p>

          <div className="pl-feats">
            {FEATURES.map((f) => (
              <div key={f.title} className="pl-feat">
                {f.icon}
                <div>
                  <div className="pl-feat-title">{f.title}</div>
                  <div className="pl-feat-desc">{f.desc}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="pl-trust">
            <span className="pl-trust-chip">✅ {t('လိုင်စင်ရ ဝန်ဆောင်မှု')}</span>
            <span className="pl-trust-chip">🔒 {t('လုံခြုံသော အကောင့်')}</span>
            <span className="pl-trust-chip">🇲🇲 {t('မြန်မာ/English')}</span>
          </div>

          <Link to="/portal/login" className="pl-back">{I.arrow} {t('🏪 Agent/Company အတွက်')}</Link>
        </aside>

        {/* ─── Right: form panel ─── */}
        <section className="pl-form">
          <h2 className="pl-form-h">
            {mode === 'otp' ? t('🔐 နှစ်ဆင့် အတည်ပြုချက်') : mode === 'forgot' ? t('🔑 စကားဝှက် ပြန်လည်သတ်မှတ်ရန်') : t('⚙️ Staff / Admin ဝင်ရန်')}
          </h2>

          {error && <div className="pl-error">⚠️ {error}</div>}
          <AuthLimitNotice lim={lim} onExpire={() => setLim(null)} />
          {msg && <div className="pl-error" style={{ color: 'var(--success, #16a34a)' }}>✅ {msg}</div>}

          <form onSubmit={mode === 'otp' ? submitOtp : mode === 'forgot' ? submitForgot : submit} noValidate>
            {mode === 'login' && (
              <>
                <div className="field">
                  <label htmlFor="login-username">{t('အသုံးပြုသူအမည်')}</label>
                  <FIELD icon={I.user} id="login-username" className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" placeholder="username" />
                </div>
                <div className="field">
                  <label htmlFor="login-password">{t('စကားဝှက်')}</label>
                  <div className="pl-input">
                    <span className="pl-input-icon">{I.lock}</span>
                    <input id="login-password" type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="••••••••" />
                    <button type="button" className="pl-eye" onClick={() => setShowPw(!showPw)} aria-label={showPw ? t('စကားဝှက် ဖွက်ရန်') : t('စကားဝှက် ပြရန်')}>
                      {showPw ? I.eyeOff : I.eye}
                    </button>
                  </div>
                </div>
                <button className="pl-btn" disabled={busy || !!lim?.lockUntil || !username || !password} type="submit">
                  {busy ? t('ဝင်ရောက်နေသည်…') : t('ဝင်မည်')}
                </button>
                <div style={{ textAlign: 'center', marginTop: 14 }}>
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
                <button className="pl-btn" disabled={busy || !!lim?.lockUntil || otpCode.length < 6} type="submit">
                  {busy ? t('စစ်နေသည်…') : t('✅ အတည်ပြုမည်')}
                </button>
                <label className="login-hint" style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginTop: 12 }}>
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--brand)' }} />
                  <span>{t('🔖 ကိရိယာကို မှတ်မည် — နောက်တစ်ကြိမ် OTP မမေးတော့ပါ (30 ရက်)')}</span>
                </label>
                <div style={{ textAlign: 'center', marginTop: 12 }}>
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
                  <FIELD icon={I.mail} id="login-forgot" className="input" type="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} placeholder="you@example.com" autoFocus />
                </div>
                <button className="pl-btn" disabled={busy || !forgotEmail} type="submit">
                  {busy ? t('ပို့နေသည်…') : t('📧 Reset Link ပို့မည်')}
                </button>
                <div style={{ textAlign: 'center', marginTop: 12 }}>
                  <button type="button" className="btn-link" onClick={() => { setMode('login'); setError(''); setMsg(''); }}>{t('← ဝင်ရန်')}</button>
                </div>
                <div className="login-hint">Link ကို သင့် email သို့ ပို့ပါမည် (၁ နာရီ သက်တမ်း) — SMTP ဖွင့်ထားမှသာ အလုပ်လုပ်သည်</div>
              </>
            )}

            <div className="pl-note">
              <Link to="/" className="pl-note-link">🏠 {t('Website ပင်မစာမျက်နှာ')}</Link>
              <span>·</span>
              <Link to="/portal/login" className="pl-note-link">{t('🏪 Agent/Company အကောင့်')}</Link>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
