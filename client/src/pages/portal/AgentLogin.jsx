import { useState } from 'react';
import AuthLimitNotice from '../../components/AuthLimitNotice.jsx';
import { useNavigate, Navigate, Link } from 'react-router-dom';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';

// ============================================================
// 🏪 Agent / Company Portal — Public Marketplace
// Modern split-panel design: ဘယ်ဘက် brand/marketing panel ·
// ညာဘက် login/register ဖောင် (glass card · icon inputs)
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
  phone: <Icon d={<><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" /></>} />,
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
  { icon: <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>🚀</span>, title: 'Auto-publish', desc: 'တင်သည်နှင့် website ပေါ်တွင် ချက်ချင်း ဖော်ပြပါမည်' },
  { icon: <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>📊</span>, title: 'ကိုယ်ပိုင် Dashboard', desc: 'စာရင်း · ကြည့်ရှုမှု · မေးမြန်းချက်များ တစ်နေရာတည်းတွင်' },
  { icon: <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>📩</span>, title: 'Inquiry Inbox', desc: 'ဝယ်ယူလိုသူများ၏ မေးမြန်းချက်များကို ချက်ချင်း ရရှိမည်' },
  { icon: <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>🎫</span>, title: 'အကန့်အသတ်မဲ့', desc: 'စာရင်းတင်ခြင်း လုံးဝ အခမဲ့ — ချက်ချင်း စတင်နိုင်သည်' },
];

export default function AgentLogin() {
  const { user, loading, login, completeOtp, refreshUser } = useAuth();
  const { settings } = useSettings();
  const { t } = useLang();
  const navigate = useNavigate();
  const [tab, setTab] = useState('login');
  // OTP/2FA — server မှ otp_required ပြန်လျှင် code ထည့်ရန် step ပြသည် (remember device ပါ)
  const [otpStep, setOtpStep] = useState(false);
  const [otpMethod, setOtpMethod] = useState('email');
  const [otpCode, setOtpCode] = useState('');
  const [remember, setRemember] = useState(true); // 🔖 OTP ပြီးရင် ကိရိယာ 30 ရက် မှတ်မည် (default ဖွင့်)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Login lock/attempts — server မှ attempts_left / retry_after_seconds ပါသော response ကို ပြသည်
  const [lim, setLim] = useState(null);
  const [showPw, setShowPw] = useState(false);
  const [form, setForm] = useState({ email: '', password: '' });
  const [reg, setReg] = useState({ full_name: '', email: '', phone: '', agency_name: '', password: '' });
  // register wizard — Step 1: အကောင့် · Step 2: ကုမ္ပဏီ/အေဂျင်စီ + အတည်ပြု
  const [regStep, setRegStep] = useState(1);

  if (!loading && user) return <Navigate to={user.role === 'agent' ? '/portal' : '/app'} replace />;
  const step1Valid = !!(reg.full_name.trim()
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reg.email.trim())
    && reg.phone.trim()
    && reg.password.length >= 8);
  const set = (fn) => (k) => (e) => fn((f) => ({ ...f, [k]: e.target.value }));

  const submitLogin = async (e) => {
    e.preventDefault();
    setError(''); setLim(null); setBusy(true);
    try {
      const res = await login(form.email.trim(), form.password);
      if (res && res.otp_required) { setOtpStep(true); setOtpMethod(res.method || 'email'); setTab('login'); setError(''); return; }
      navigate(res?.role === 'agent' ? '/portal' : '/app');
    } catch (err) {
      setError(err.message);
      const d = err.data || {};
      if (d.locked && d.retry_after_seconds) setLim({ attempts: 0, lockUntil: Date.now() + d.retry_after_seconds * 1000 });
      else if (typeof d.attempts_left === 'number') setLim({ attempts: Math.max(0, d.attempts_left), lockUntil: null });
    }
    finally { setBusy(false); }
  };

  // OTP/2FA — code အတည်ပြုပြီး agent ဆိုလျှင် /portal ကို ပြန်ညွှန်း
  const submitOtp = async (e) => {
    e.preventDefault();
    setError(''); setLim(null); setBusy(true);
    try {
      const u = await completeOtp(form.email.trim(), otpCode.trim(), remember);
      navigate(u?.role === 'agent' ? '/portal' : '/app');
    } catch (err) {
      setError(err.message);
      const d = err.data || {};
      if (d.locked && d.retry_after_seconds) setLim({ attempts: 0, lockUntil: Date.now() + d.retry_after_seconds * 1000 });
      else if (typeof d.attempts_left === 'number') setLim({ attempts: Math.max(0, d.attempts_left), lockUntil: null });
      setOtpCode('');
    }
    finally { setBusy(false); }
  };

  const submitRegister = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      await api.post('/api/auth/register', {
        full_name: reg.full_name.trim(), email: reg.email.trim(), phone: reg.phone.trim(),
        agency_name: reg.agency_name.trim(), password: reg.password,
      });
      // register က auto-login session cookie ထားပြီးသား — user state ကို /me မှ ပြန်ဖတ် (stale redirect ရှောင်)
      await refreshUser();
      navigate('/portal');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  const h1 = settings?.company_name || 'အိမ်ခြံမြေစနစ်';

  return (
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
              {settings?.logo ? <img src={settings.logo} alt="logo" /> : <span>🏪</span>}
            </div>
            <div className="pl-brand-name">{h1}</div>
          </div>

          <h1 className="pl-brand-h">🏪 {t('Agent / Company Portal')}</h1>
          <p className="pl-brand-sub">
            {t('သင့်စာရင်းများကို လူထောင်ပေါင်းများစွာ ကြည့်ရှုနေသော Marketplace တွင် တင်ပါ — ရောင်းချရန် ဖောက်သည်များ တိုက်ရိုက် ရရှိပါမည်။')}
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

          <Link to="/login" className="pl-back">{I.arrow} {t('← Staff/Admin အတွက်')}</Link>
        </aside>

        {/* ─── Right: form panel ─── */}
        <section className="pl-form">
          <div className="pl-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'login'} className={`pl-tab${tab === 'login' ? ' active' : ''}`} onClick={() => { setTab('login'); setError(''); }}>
              {I.lock} {t('ဝင်မည်')}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'register'} className={`pl-tab${tab === 'register' ? ' active' : ''}`} onClick={() => { setTab('register'); setError(''); setRegStep(1); }}>
              {I.building} {t('အကောင့်အသစ်')}
            </button>
          </div>

          {error && <div className="pl-error">⚠️ {error}</div>}
          <AuthLimitNotice lim={lim} onExpire={() => setLim(null)} />

          <form onSubmit={otpStep ? submitOtp : tab === 'login' ? submitLogin : submitRegister} noValidate>
            {tab === 'login' && otpStep ? (
              <>
                <div className="field">
                  <label htmlFor="pl-otp">{otpMethod === 'authenticator' ? t('🔐 Authenticator App မှ Code (6 လုံး)') : t('🔐 Email သို့ ပို့ထားသော Code (6 လုံး)')}</label>
                  <input id="pl-otp" className="input mono" style={{ letterSpacing: 5, textAlign: 'center', fontSize: 22 }} value={otpCode}
                    onChange={(e) => setOtpCode(otpMethod === 'authenticator'
                      ? e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
                      : e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                    autoFocus inputMode={otpMethod === 'authenticator' ? 'text' : 'numeric'} />
                </div>
                <button className="pl-btn" disabled={busy || !!lim?.lockUntil || otpCode.length < 6} type="submit">
                  {busy ? t('စစ်နေသည်…') : t('✅ အတည်ပြုမည်')}
                </button>
                <label className="login-hint" style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginTop: 12 }}>
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--brand)' }} />
                  <span>{t('🔖 ကိရိယာကို မှတ်မည် — နောက်တစ်ကြိမ် OTP မမေးတော့ပါ (30 ရက်)')}</span>
                </label>
                <div style={{ textAlign: 'center', marginTop: 12 }}>
                  <button type="button" className="btn-link" onClick={() => { setOtpStep(false); setOtpCode(''); setError(''); }}>{t('← ပြန်ဝင်ရန်')}</button>
                </div>
                <div className="login-hint">{otpMethod === 'authenticator' ? t('ဖုန်းထဲက Authenticator App ကို ဖွင့်ပြီး လက်ရှိ code ကို ရိုက်ပါ') : t('Code မရောက်ရင် inbox / spam ကို စစ်ပါ · ၅ မိနစ်အတွင်း သုံးပါ')}</div>
              </>
            ) : tab === 'login' ? (
              <>
                <div className="field">
                  <label htmlFor="pl-email">{t('Email (သို့မဟုတ်) Username')}</label>
                  <FIELD icon={I.mail} id="pl-email" className="input" value={form.email} onChange={set(setForm)('email')} autoFocus autoComplete="username" placeholder="you@company.com" />
                </div>
                <div className="field">
                  <label htmlFor="pl-password">{t('စကားဝှက်')}</label>
                  <div className="pl-input">
                    <span className="pl-input-icon">{I.lock}</span>
                    <input id="pl-password" type={showPw ? 'text' : 'password'} value={form.password} onChange={set(setForm)('password')} autoComplete="current-password" placeholder="••••••••" />
                    <button type="button" className="pl-eye" onClick={() => setShowPw(!showPw)} aria-label={showPw ? t('စကားဝှက် ဖွက်ရန်') : t('စကားဝှက် ပြရန်')}>
                      {showPw ? I.eyeOff : I.eye}
                    </button>
                  </div>
                </div>
                <button className="pl-btn" disabled={busy || !!lim?.lockUntil || !form.email || !form.password} type="submit">
                  {busy ? '⏳ …' : <>{t('ဝင်မည်')} {I.arrow}</>}
                </button>
              </>
            ) : (
              <>
                {/* Step indicator */}
                <div className="pl-steps">
                  <button type="button" aria-current={regStep === 1 ? 'step' : undefined}
                    className={`pl-step${regStep === 1 ? ' active' : ''}${regStep > 1 ? ' done' : ''}`}
                    onClick={() => { if (regStep > 1) setRegStep(1); }}>
                    <span className="pl-step-num">{regStep > 1 ? I.check : '1'}</span>
                    {t('အကောင့် အချက်အလက်')}
                  </button>
                  <span className={`pl-step-bar${regStep > 1 ? ' on' : ''}`} />
                  <button type="button" aria-current={regStep === 2 ? 'step' : undefined}
                    className={`pl-step${regStep === 2 ? ' active' : ''}`}
                    onClick={() => { if (step1Valid) setRegStep(2); }}>
                    <span className="pl-step-num">2</span>
                    {t('ကုမ္ပဏီ & အတည်ပြု')}
                  </button>
                </div>

                {regStep === 1 ? (
                  <>
                    <div className="field">
                      <label htmlFor="pl-r-name">{t('အမည် (အပြည့်အစုံ)')} *</label>
                      <FIELD icon={I.user} id="pl-r-name" className="input" value={reg.full_name} onChange={set(setReg)('full_name')} autoFocus autoComplete="name" placeholder={t('ဥပမာ — ဦးမောင်မောင်')} />
                    </div>
                    <div className="field">
                      <label htmlFor="pl-r-email">{t('Email')} *</label>
                      <FIELD icon={I.mail} id="pl-r-email" className="input" type="email" value={reg.email} onChange={set(setReg)('email')} autoComplete="email" placeholder="you@company.com" />
                    </div>
                    <div className="field">
                      <label htmlFor="pl-r-phone">{t('ဖုန်းနံပါတ်')} *</label>
                      <FIELD icon={I.phone} id="pl-r-phone" className="input" value={reg.phone} onChange={set(setReg)('phone')} autoComplete="tel" placeholder="09xxxxxxxxx" />
                    </div>
                    <div className="field">
                      <label htmlFor="pl-r-password">{t('စကားဝှက် (အနည်းဆုံး 8 လုံး)')} *</label>
                      <div className="pl-input">
                        <span className="pl-input-icon">{I.lock}</span>
                        <input id="pl-r-password" type={showPw ? 'text' : 'password'} value={reg.password} onChange={set(setReg)('password')} autoComplete="new-password" placeholder="••••••••" />
                        <button type="button" className="pl-eye" onClick={() => setShowPw(!showPw)} aria-label={showPw ? t('စကားဝှက် ဖွက်ရန်') : t('စကားဝှက် ပြရန်')}>
                          {showPw ? I.eyeOff : I.eye}
                        </button>
                      </div>
                    </div>
                    <button type="button" className="pl-btn" disabled={!step1Valid} onClick={() => setRegStep(2)}>
                      {t('ဆက်မည် — ကုမ္ပဏီ/အေဂျင်စီ')} {I.arrow}
                    </button>
                    <div className="pl-terms">
                      {I.check} {t('စာရင်းတင်ခြင်း လုံးဝ အခမဲ့ (အကန့်အသတ်မဲ့)')}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-sm muted" style={{ marginTop: 0 }}>{t('သင့်အချက်အလက်များ မှန်ကန်ကြောင်း ပြန်စစ်ပြီး အကောင့်ဖွင့်ပါ')}</p>
                    <div className="acct-rows" style={{ marginBottom: 14 }}>
                      <div className="acct-row"><span className="acct-row-lb">{t('အမည်')}</span><b>{reg.full_name}</b></div>
                      <div className="acct-row"><span className="acct-row-lb">Email</span><b>{reg.email}</b></div>
                      <div className="acct-row"><span className="acct-row-lb">{t('ဖုန်း')}</span><b>{reg.phone}</b></div>
                    </div>
                    <div className="field">
                      <label htmlFor="pl-r-agency">{t('ကုမ္ပဏီ/အေဂျင်စီ အမည် (မဖြစ်မနေ မလို)')}</label>
                      <FIELD icon={I.building} id="pl-r-agency" className="input" value={reg.agency_name} onChange={set(setReg)('agency_name')} autoComplete="organization" placeholder="Myanmar Golden Realty" />
                      <div className="hint text-xs muted" style={{ marginTop: 4 }}>{t('မထည့်ပါကလည်း ရသည် — နောက်မှ Portal Settings တွင် ပြင်နိုင်သည်')}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="btn btn-outline" style={{ flex: '1 1 110px' }} onClick={() => setRegStep(1)}>{t('← နောက်သို့')}</button>
                      <button className="pl-btn" style={{ flex: '2 1 auto' }} disabled={busy} type="submit">
                        {busy ? '⏳ …' : <>{t('📝 အကောင့်ဖွင့်ပြီး ဝင်မည်')} {I.arrow}</>}
                      </button>
                    </div>
                    <div className="pl-terms">
                      {I.check} {t('အကောင့်ဖွင့်ပြီးသည်နှင့် ချက်ချင်း စာရင်းတင်နိုင်သည်')}
                    </div>
                  </>
                )}
              </>
            )}

            <div className="pl-note">
              <Link to="/" className="pl-note-link">🏠 {t('Website ပင်မစာမျက်နှာ')}</Link>
              <span>·</span>
              <Link to="/portal/login" className="pl-note-link">{t('အကူအညီ လိုပါသလား?')}</Link>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
