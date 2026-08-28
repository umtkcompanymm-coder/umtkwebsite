import { useState } from 'react';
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
  const { user, loading, login, completeOtp } = useAuth();
  const { settings } = useSettings();
  const { t } = useLang();
  const navigate = useNavigate();
  const [tab, setTab] = useState('login');
  const [otpMode, setOtpMode] = useState(false);
  const [otpUser, setOtpUser] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [form, setForm] = useState({ email: '', password: '' });
  const [reg, setReg] = useState({ full_name: '', email: '', phone: '', agency_name: '', password: '' });

  if (!loading && user) return <Navigate to={user.role === 'agent' ? '/portal' : '/app'} replace />;
  const set = (fn) => (k) => (e) => fn((f) => ({ ...f, [k]: e.target.value }));

  const submitLogin = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const res = await login(form.email.trim(), form.password);
      if (res?.otp_required) { setOtpUser(res.username || form.email.trim()); setOtpMode(true); setOtpCode(''); return; }
      navigate(res?.role === 'agent' ? '/portal' : '/app');
    } catch (err) { setError(err.message); }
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
      setTab('login');
      setForm({ email: reg.email.trim(), password: reg.password });
      setError('အကောင့်ဖွင့်ပြီးပါပြီ။ Email OTP ရောက်လာလျှင် Login ဝင်ပြီး Code ထည့်ပါ။');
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
              {settings?.logo ? <img src={settings.logo} alt={`${h1} logo`} /> : <img src="/icons/umtk-logo.png" alt={`${h1} logo`} />}
            </div>
            <div className="pl-brand-name">{h1}</div>
          </div>

          <h1 className="pl-brand-h">🏪 {t('Company/ Agent Portal')}</h1>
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
            <button type="button" role="tab" aria-selected={tab === 'register'} className={`pl-tab${tab === 'register' ? ' active' : ''}`} onClick={() => { setTab('register'); setError(''); }}>
              {I.building} {t('အကောင့်အသစ်')}
            </button>
          </div>

          {error && <div className="pl-error">⚠️ {error}</div>}

          <form onSubmit={tab === 'login' ? submitLogin : submitRegister} noValidate>
            {tab === 'login' && otpMode ? (
              <>
                <div className="field">
                  <label htmlFor="pl-otp">Email OTP Code</label>
                  <input id="pl-otp" className="input mono" inputMode="numeric" maxLength={6} autoFocus value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" />
                </div>
                <button className="pl-btn" disabled={busy || otpCode.length !== 6} type="button" onClick={async () => { setBusy(true); setError(''); try { const res = await completeOtp(otpUser || form.email.trim(), otpCode); navigate('/portal'); } catch (err) { setError(err.message); } finally { setBusy(false); } }}>
                  {t('OTP အတည်ပြုမည်')} {I.arrow}
                </button>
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
                <button className="pl-btn" disabled={busy || !form.email || !form.password} type="submit">
                  {busy ? '⏳ …' : <>{t('ဝင်မည်')} {I.arrow}</>}
                </button>
              </>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="pl-r-name">{t('အမည် (အပြည့်အစုံ)')} *</label>
                  <FIELD icon={I.user} id="pl-r-name" className="input" value={reg.full_name} onChange={set(setReg)('full_name')} autoFocus autoComplete="name" placeholder={t('ဥပမာ — ဦးမောင်မောင်')} />
                </div>
                <div className="field">
                  <label htmlFor="pl-r-agency">{t('ကုမ္ပဏီ/အေဂျင်စီ အမည်')}</label>
                  <FIELD icon={I.building} id="pl-r-agency" className="input" value={reg.agency_name} onChange={set(setReg)('agency_name')} autoComplete="organization" placeholder="Myanmar Golden Realty" />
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
                <button className="pl-btn" disabled={busy || !reg.full_name || !reg.email || !reg.phone || reg.password.length < 8} type="submit">
                  {busy ? '⏳ …' : <>{t('📝 အကောင့်ဖွင့်ပြီး ဝင်မည်')} {I.arrow}</>}
                </button>
                <div className="pl-terms">
                  {I.check} {t('အကောင့်ဖွင့်ပြီးသည်နှင့် ချက်ချင်း စာရင်းတင်နိုင်သည် — စာရင်းတင်ခြင်း လုံးဝ အခမဲ့ (အကန့်အသတ်မဲ့)')}
                </div>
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
