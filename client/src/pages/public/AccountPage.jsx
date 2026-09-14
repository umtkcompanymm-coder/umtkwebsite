// 👤 Public customer account — Track C1
// Website မှာ ဝယ်သူ/ငှားသူ အကောင့်ဖွင့် · login · logout · သိမ်းထားစာရင်း (favorites)
// · အကောင့်ဖွင့်ခြင်း — role='customer' (Agent Portal နှင့် သီးခြား) · session httpOnly cookie
// · Login ဝင်ထားလျှင် နှလုံးသား သိမ်းထားစာရင်းများကို device အားလုံးတွင် အတူတူ မြင်ရသည်
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useFavorites } from '../../hooks/useFavorites.js';
import { api, timeAgo } from '../../api.js';
// 🔐 M-11 — register CAPTCHA (Cloudflare Turnstile) — key မချိတ်ရသေးလျှင် ပိတ် (ဘာမှ မပြ)
import TurnstileBox from '../../components/TurnstileBox.jsx';

const Icon = ({ d, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);

const I = {
  user: <Icon d={<><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>} />,
  mail: <Icon d={<><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></>} />,
  phone: <Icon d={<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />} />,
  lock: <Icon d={<><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>} />,
  heart: <Icon d={<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />} />,
  arrow: <Icon d={<path d="M19 12H5m7 7-7-7 7-7" />} />,
};

const FIELD = ({ icon, ...rest }) => (
  <div className="pl-input">
    <span className="pl-input-icon">{icon}</span>
    <input {...rest} />
  </div>
);

const FEATURES = [
  { icon: '❤️', title: 'သိမ်းထားစာရင်း ထပ်တူပြု', desc: 'နှလုံးသားနှိပ်ထားသော အိမ်ခြံမြေများ — ဖုန်း/ကွန်ပျူတာ အားလုံးတွင် အတူတူ' },
  { icon: '📱', title: 'အခမဲ့ အကောင့်', desc: 'Email တစ်ခုဖြင့် စက္ကန့်ပိုင်းအတွင်း စာရင်းဖွင့်နိုင်' },
  { icon: '🔔', title: 'နောက်ထပ် အကြောင်းကြားချက်များ', desc: 'သိမ်းထားသော ကဏ္ဍအသစ်များအတွက် သတိပေးချက် (မကြာမီ)' },
  { icon: '🛡️', title: 'လုံခြုံသော Session', desc: 'httpOnly cookie ဖြင့် XSS ကာကွယ်ထားသည်' },
];

export default function AccountPage() {
  const { t } = useLang();
  const { user, login, completeOtp, logout, refreshUser } = useAuth();
  const { ids: favIds, synced } = useFavorites();
  const nav = useNavigate();

  const [mode, setMode] = useState('login'); // login | register | otp
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [otpMethod, setOtpMethod] = useState('email');
  const [otpUser, setOtpUser] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [showPw, setShowPw] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPw, setRegPw] = useState('');
  const [regPw2, setRegPw2] = useState('');
  // 🔐 M-11 — Turnstile token (invisible widget — server က siteverify ဖြင့် စစ်သည် · ပိတ်ထားလျှင် '')
  const [captchaToken, setCaptchaToken] = useState('');
  const [searches, setSearches] = useState([]);
  const [inquiries, setInquiries] = useState([]);

  // အကောင့်ဝင်ထားချိန် တစ်ကြိမ် — သိမ်းထားသော ရှာဖွေမှုများ + မေးမြန်းထားသော စာရင်းများ ဖတ်
  useEffect(() => {
    let cancelled = false;
    if (user) {
      api.get('/api/saved-searches')
        .then((r) => { if (!cancelled) setSearches(r.items || []); })
        .catch(() => { if (!cancelled) setSearches([]); });
      api.get('/api/customer/inquiries')
        .then((r) => { if (!cancelled) setInquiries(r.items || []); })
        .catch(() => { if (!cancelled) setInquiries([]); });
    }
    return () => { cancelled = true; };
  }, [user]);

  const deleteSearch = async (id) => {
    try {
      await api.del(`/api/saved-searches/${id}`);
      setSearches((cur) => cur.filter((s) => s.id !== id));
    } catch (err) { /* list ကို မပျက်စေရ — တိတ်တိတ်လေး လျစ်လျူရှု */ }
  };

  // inquiry status → မြန်မာလို အညွှန်း + အရောင်
  const inquiryStatus = (st) => ({
    new: { label: t('အသစ်'), cls: 'inquiry-badge-new' },
    contacted: { label: t('ဆက်သွယ်ပြီး'), cls: 'inquiry-badge-contact' },
    closed: { label: t('ပိတ်ပြီး'), cls: 'inquiry-badge-closed' },
  }[st] || { label: st, cls: '' });

  const onLogin = async (e) => {
    e.preventDefault();
    setError(''); setMsg('');
    if (!username.trim() || !password) { setError(t('အသုံးပြုသူအမည် နှင့် စကားဝှက် ထည့်ပါ')); return; }
    setBusy(true);
    try {
      const res = await login(username.trim(), password);
      if (res?.otp_required) { setOtpMethod(res.method || 'email'); setOtpUser(res.username); setMode('otp'); }
      else nav('/favorites');
    } catch (err) { setError(err.data?.error || err.message || t('ဝင်ရန် မအောင်မြင်ပါ')); }
    finally { setBusy(false); }
  };

  const onOtp = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try { await completeOtp(otpUser, otpCode.trim(), true); nav('/favorites'); }
    catch (err) { setError(err.data?.error || err.message || t('Code မမှန်ပါ')); }
    finally { setBusy(false); }
  };

  const onRegister = async (e) => {
    e.preventDefault();
    setError(''); setMsg('');
    if (!regName.trim()) { setError(t('အမည် ထည့်ပါ')); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) { setError(t('Email မှန်ကန်စွာ ထည့်ပါ')); return; }
    if (!regPw || regPw.length < 8) { setError(t('စကားဝှက် အနည်းဆုံး 8 လုံး ထည့်ပါ')); return; }
    if (regPw !== regPw2) { setError(t('စကားဝှက် နှစ်ခု တူညီရပါမည်')); return; }
    setBusy(true);
    try {
      await api.post('/api/auth/register', {
        full_name: regName.trim(), email: regEmail.trim(), phone: regPhone.trim(),
        password: regPw, account_type: 'customer',
        // 🔐 M-11 — gate ဖွင့်ထားလျှင် Turnstile token ပါသည် · ပိတ်ထားလျှင် မပါ (server က မစစ်တော့)
        'cf-turnstile-response': captchaToken || undefined,
      });
      setMsg(t('အကောင့် ဖွင့်ပြီးပါပြီ — ကြိုဆိုပါသည်'));
      setMode('login');
      // auto-login session cookie ရှိနှင့်ပြီးသား — user state ကို /me မှ ပြန်ဖတ်
      await refreshUser();
      nav('/favorites');
    } catch (err) { setError(err.data?.error || err.message || t('အကောင့် ဖွင့်၍မရပါ')); }
    finally { setBusy(false); }
  };

  const onLogout = async () => {
    await logout();
    nav('/');
  };

  // ── Logged in — account summary ──
  if (user) {
    return (
      <main className="portal-login" id="main">
        <div className="pl-blob pl-blob-1" />
        <div className="pl-blob pl-blob-2" />
        <div className="pl-blob pl-blob-3" />
        <div className="pl-wrap">
          <aside className="pl-brand">
            <div className="pl-brand-top">
              <div className="pl-logo"><span>👤</span></div>
              <div className="pl-brand-name">{t('ကျွန်ုပ်၏ အကောင့်')}</div>
            </div>
            <h1 className="pl-brand-h">👤 {t('မင်္ဂလာပါ')}, {user.full_name || user.username}</h1>
            <p className="pl-brand-sub">{t('သင့် သိမ်းထားစာရင်းများ နှင့် အကောင့် အချက်အလက်များ')}</p>
            <div className="pl-feats">
              <div className="pl-feat">
                <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>❤️</span>
                <div>
                  <b style={{ display: 'block' }}>{t('သိမ်းထားသော စာရင်းများ')}</b>
                  <span style={{ opacity: 0.85, fontSize: 13 }}>{synced ? favIds.length : '…'} {t('ခု')}</span>
                </div>
              </div>
            </div>
          </aside>
          <div className="pl-form">
            <h2 className="pl-form-h">{t('အကောင့် အသေးစိတ်')}</h2>
            <div className="acct-rows">
              <div className="acct-row"><span className="acct-row-lb">{t('အမည်')}</span><b>{user.full_name || '—'}</b></div>
              <div className="acct-row"><span className="acct-row-lb">Email</span><b>{user.email || '—'}</b></div>
              <div className="acct-row"><span className="acct-row-lb">{t('ဖုန်း')}</span><b>{user.phone || '—'}</b></div>
              <div className="acct-row"><span className="acct-row-lb">{t('အကောင့် အမျိုးအစား')}</span><b>{user.role === 'customer' ? t('ဝယ်သူ/ငှားသူ') : user.role}</b></div>
            </div>
            <Link to="/favorites" className="pl-btn" style={{ justifyContent: 'center' }}>
              <span className="pl-input-icon" style={{ position: 'static' }}>{I.heart}</span>
              {t('သိမ်းထားသော စာရင်းများ ကြည့်ရန်')} ({favIds.length})
            </Link>

            <h2 className="pl-form-h" style={{ marginTop: 22 }}>💾 {t('သိမ်းထားသော ရှာဖွေမှုများ')}</h2>
            {searches.length === 0 ? (
              <p className="text-sm muted">{t('ရှာဖွေမှု မသိမ်းရသေးပါ — စာရင်းစာမျက်နှာတွင် “ရှာဖွေမှု သိမ်းမည်” မှ သိမ်းနိုင်သည်')}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {searches.map((s) => (
                  <div key={s.id} className="acct-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <Link to={`/properties?${s.query}`} style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }} title={s.query}>
                      💾 {s.name}
                    </Link>
                    <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                      <Link to={`/properties?${s.query}`} className="btn btn-outline" style={{ padding: '4px 10px', fontSize: 13 }}>{t('ရှာမည်')}</Link>
                      <button type="button" className="btn btn-danger" style={{ padding: '4px 10px', fontSize: 13 }} title={t('ဖျက်မည်')} onClick={() => deleteSearch(s.id)}>{t('ဖျက်')}</button>
                    </span>
                  </div>
                ))}
              </div>
            )}
            <h2 className="pl-form-h" style={{ marginTop: 22 }}>📩 {t('မေးမြန်းထားသော စာရင်းများ')}</h2>
            {inquiries.length === 0 ? (
              <p className="text-sm muted">{t('မေးမြန်းမှု မရှိသေးပါ — အိမ်ခြံမြေ တစ်ခုခုကို ဖွင့်ပြီး မေးမြန်းနိုင်သည်')}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {inquiries.map((i) => {
                  const st = inquiryStatus(i.status);
                  return (
                    <div key={i.id} className="acct-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 2 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        {i.property_id ? (
                          <Link to={`/properties/${i.property_id}`} style={{ fontWeight: 600, minWidth: 0 }}>{i.property_title || t('အိမ်ခြံမြေ')}</Link>
                        ) : (
                          <b>{i.property_title || t('အိမ်ခြံမြေ')}</b>
                        )}
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                          <span className={`inquiry-badge ${st.cls}`}>{st.label}</span>
                          <span className="text-xs muted">{timeAgo(i.created_at)}</span>
                        </span>
                      </div>
                      {i.message && <p className="text-sm muted" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{i.message}</p>}
                    </div>
                  );
                })}
              </div>
            )}

            <button type="button" className="btn btn-outline" style={{ width: '100%', marginTop: 12 }} onClick={onLogout}>
              {t('ထွက်ရန် (Logout)')}
            </button>
            <div className="pl-note">
              <Link to="/" className="pl-note-link">{t('← မူလစာမျက်နှာ သို့')}</Link>
            </div>
          </div>
        </div>
      </main>
    );
  }

  // ── Not logged in — login / register ──
  return (
    <main className="portal-login" id="main">
      <div className="pl-blob pl-blob-1" />
      <div className="pl-blob pl-blob-2" />
      <div className="pl-blob pl-blob-3" />
      <div className="pl-wrap">
        <aside className="pl-brand">
          <div className="pl-brand-top">
            <div className="pl-logo"><span>🏠</span></div>
            <div className="pl-brand-name">{t('ဝယ်သူ/ငှားသူ အကောင့်')}</div>
          </div>
          <h1 className="pl-brand-h">👤 {t('သင့်စိတ်ကြိုက် အိမ်ခြံမြေစာရင်း၊ တစ်နေရာတည်း')}</h1>
          <p className="pl-brand-sub">
            {t('အကောင့်ဖွင့်ပြီး သိမ်းထားသော အိမ်ခြံမြေများကို မည်သည့် device မှ ဝင်ကြည့်နိုင်သည် — localStorage မလို')}
          </p>
          <div className="pl-feats">
            {FEATURES.map((f) => (
              <div className="pl-feat" key={f.title}>
                <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>{f.icon}</span>
                <div>
                  <b style={{ display: 'block' }}>{t(f.title)}</b>
                  <span style={{ opacity: 0.85, fontSize: 13 }}>{t(f.desc)}</span>
                </div>
              </div>
            ))}
          </div>
          <div className="pl-note" style={{ marginTop: 'auto' }}>
            <Link to="/login" className="pl-note-link">{t('🏪 ကုမ္ပဏီ/အကျိုးဆောင် အတွက်')}</Link>
          </div>
        </aside>

        <div className="pl-form">
          <div className="pl-tabs">
            <button type="button" className={`pl-tab${mode === 'login' ? ' active' : ''}`} onClick={() => { setMode('login'); setError(''); setMsg(''); }}>
              {t('ဝင်ရန်')}
            </button>
            <button type="button" className={`pl-tab${mode === 'register' ? ' active' : ''}`} onClick={() => { setMode('register'); setError(''); setMsg(''); }}>
              {t('အကောင့် ဖွင့်ရန်')}
            </button>
          </div>

          {msg && <div className="pl-ok">{msg}</div>}
          {error && <div className="pl-error">{error}</div>}

          {mode === 'otp' ? (
            <form onSubmit={onOtp} noValidate>
              <h2 className="pl-form-h">🔐 {t('အတည်ပြု Code')}</h2>
              <div className="field">
                <label htmlFor="acct-otp">{otpMethod === 'authenticator' ? t('🔐 ဖုန်းထဲက Authenticator App မှ Code (6 လုံး)') : otpMethod === 'telegram' ? t('📱 Telegram သို့ ပို့ထားသော Code (6 လုံး)') : otpMethod === 'sms' ? t('📱 ဖုန်းနံပါတ်သို့ SMS ပို့ထားသော Code (6 လုံး)') : t('🔐 Email သို့ ပို့ထားသော Code (6 လုံး)')}</label>
                <input id="acct-otp" className="input mono" style={{ letterSpacing: 5, textAlign: 'center', fontSize: 22 }} value={otpCode} onChange={(e) => setOtpCode(e.target.value)} autoFocus autoComplete="one-time-code" />
              </div>
              <button className="pl-btn" disabled={busy || otpCode.length < 6} type="submit">
                {busy ? '…' : t('အတည်ပြုမည်')}
              </button>
              <div className="pl-note">
                <button type="button" className="btn-link" onClick={() => { setMode('login'); setError(''); setOtpCode(''); }}>{t('← ပြန်ဝင်ရန်')}</button>
              </div>
            </form>
          ) : mode === 'register' ? (
            <form onSubmit={onRegister} noValidate>
              <h2 className="pl-form-h">{t('အကောင့်အသစ် ဖွင့်မည်')}</h2>
              <div className="field">
                <label htmlFor="acct-reg-name">{t('အမည်')} *</label>
                <FIELD icon={I.user} id="acct-reg-name" className="input" value={regName} onChange={(e) => setRegName(e.target.value)} autoComplete="name" placeholder={t('သင့်အမည်')} />
              </div>
              <div className="field">
                <label htmlFor="acct-reg-email">Email *</label>
                <FIELD icon={I.mail} id="acct-reg-email" className="input" type="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" />
              </div>
              <div className="field">
                <label htmlFor="acct-reg-phone">{t('ဖုန်း')}</label>
                <FIELD icon={I.phone} id="acct-reg-phone" className="input" value={regPhone} onChange={(e) => setRegPhone(e.target.value)} autoComplete="tel" placeholder="09…" />
              </div>
              <div className="field">
                <label htmlFor="acct-reg-pw">{t('စကားဝှက်')} *</label>
                <FIELD icon={I.lock} id="acct-reg-pw" className="input" type={showPw ? 'text' : 'password'} value={regPw} onChange={(e) => setRegPw(e.target.value)} autoComplete="new-password" placeholder={t('အနည်းဆုံး 8 လုံး')} />
              </div>
              <div className="field">
                <label htmlFor="acct-reg-pw2">{t('စကားဝှက် ထပ်ရိုက်ပါ')} *</label>
                <FIELD icon={I.lock} id="acct-reg-pw2" className="input" type={showPw ? 'text' : 'password'} value={regPw2} onChange={(e) => setRegPw2(e.target.value)} autoComplete="new-password" placeholder="••••••••" />
              </div>
              <label className="acct-showpw" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, margin: '2px 0 12px' }}>
                <input type="checkbox" checked={showPw} onChange={(e) => setShowPw(e.target.checked)} /> {t('စကားဝှက် ပြရန်')}
              </label>
              <button className="pl-btn" disabled={busy} type="submit">
                {busy ? '…' : t('အကောင့် ဖွင့်မည်')}
              </button>
              {/* 🔐 M-11 — Turnstile (invisible) — keys မချိတ်ရသေးလျင် ဘာမှ မပြ */}
              <TurnstileBox onToken={setCaptchaToken} />
              <div className="pl-note">
                <span>{t('အကောင့်ရှိပြီးသားလား?')}</span>
                <button type="button" className="btn-link" onClick={() => { setMode('login'); setError(''); }}>{t('ဝင်ရန်')}</button>
              </div>
            </form>
          ) : (
            <form onSubmit={onLogin} noValidate>
              <h2 className="pl-form-h">{t('ပြန်လည်ဝင်ရောက်ရန်')}</h2>
              <div className="field">
                <label htmlFor="acct-username">Email</label>
                <FIELD icon={I.user} id="acct-username" className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" placeholder="you@example.com" />
              </div>
              <div className="field">
                <label htmlFor="acct-password">{t('စကားဝှက်')}</label>
                <FIELD icon={I.lock} id="acct-password" className="input" type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" placeholder="••••••••" />
              </div>
              <label className="acct-showpw" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, margin: '2px 0 12px' }}>
                <input type="checkbox" checked={showPw} onChange={(e) => setShowPw(e.target.checked)} /> {t('စကားဝှက် ပြရန်')}
              </label>
              <button className="pl-btn" disabled={busy || !username || !password} type="submit">
                {busy ? '…' : t('ဝင်မည်')}
              </button>
              <div className="pl-note">
                <Link to="/login" className="pl-note-link">{t('စကားဝှက် မေ့နေပါသလား?')}</Link>
              </div>
              <div className="pl-note">
                <span>{t('အကောင့် မရှိသေးဘူးလား?')}</span>
                <button type="button" className="btn-link" onClick={() => { setMode('register'); setError(''); }}>{t('အခမဲ့ ဖွင့်မည်')}</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}