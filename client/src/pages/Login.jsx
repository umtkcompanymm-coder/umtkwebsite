import { useEffect, useState } from 'react';
import AuthLimitNotice from '../components/AuthLimitNotice.jsx';
import { useNavigate, Navigate, Link } from 'react-router-dom';
import { api } from '../api.js';
// 🌐 server error `code` → i18n key (မြန်မာ/English/中文 UI အားလုံးတွင် မှန်ကန်စွာ ပေါ်ရန်)
import { serverErrorText } from '../lib/serverMessages.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import { OTP_RESEND_SECONDS } from '../lib/otpResend.js';
// 🔐 M-11 — register CAPTCHA (Cloudflare Turnstile) — key မချိတ်ရသေးလျှင် ပိတ် (ဘာမှ မပြ)
import TurnstileBox from '../components/TurnstileBox.jsx';
// 📧📞 English-only contact inputs — email တွင် @ လိုအပ် · မြန်မာဂဏန်း → အင်္ဂလိပ် (lib/contactInput.js)
import { sanitizeEmailInput, sanitizePhoneInput, isEmailLike, hasAt, isMyanmarPhone } from '../lib/contactInput.js';

// ============================================================
// 🔐 Unified Login — Form တစ်ခုတည်း (Admin/Staff · ကုမ္ပဏီ/အကျိုးဆောင် · Customer)
// Identifier — username · email · ဖုန်းနံပါတ် ဘယ်တစ်ခုမဆို ဝင်နိုင်သည်
// Modern split-panel design: ဘယ်ဘက် brand/marketing panel ·
// ညာဘက် login / 2FA / forgot / register ဖောင် (glass card · icon inputs)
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
};

// မြန်မာ ဖုန်းနံပါတ် စစ်ဆေးချက် — 09xxxxxxxxx / +959xxxxxxxxx (space/dash လွတ်) — phone OTP groundwork
const myanmarPhoneOk = isMyanmarPhone; // lib/contactInput.js သို့ ရွှေ့ပြီး — အမည်ဟောင်းအတိုင်း ဆက်သုံးရန် alias

const FIELD = ({ icon, ...rest }) => (
  <div className="pl-input">
    <span className="pl-input-icon">{icon}</span>
    <input {...rest} />
  </div>
);

const FEATURES = [
  { icon: <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>🏠</span>, title: 'Property CRM', desc: 'စာရင်း · ဓာတ်ပုံ · မြေပုံ အားလုံး တစ်နေရာတည်းတွင်' },
  { icon: <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>📊</span>, title: 'Dashboard & Reports', desc: 'ရောင်းဝယ်မှု · စာရင်းဇယားများ ချက်ချင်း ကြည့်ရန်' },
  { icon: <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>🏪</span>, title: 'ကုမ္ပဏီ/အကျိုးဆောင် Portal', desc: 'စာရင်းအသစ် တင်ခြင်း — လုံးဝ အခမဲ့' },
  { icon: <span className="pl-feat-ic" style={{ background: 'rgba(255,255,255,.16)' }}>🗺️</span>, title: 'မြေပုံ & နေရာ', desc: 'မြေပုံပေါ်တွင် နေရာချ၍ Location ဖော်ပြပေးသည်' },
  // လုံခြုံရေး ကတ်များ (2FA/Authenticator/Telegram…) ကို public login မှာ မပြ —
  // အကောင့်ဝင်ရန် နည်းလမ်းအသေးစိတ်ကို ပြင်ပလူ မသိစေရန် (phishing/social-engineering လျှော့)
];

export default function Login() {
  const { login, completeOtp, user, loading, refreshUser } = useAuth();
  const { settings } = useSettings();
  const { t } = useLang();
  const navigate = useNavigate();
  const [mode, setMode] = useState('login'); // login | otp | forgot | register
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpMethod, setOtpMethod] = useState('email'); // email | authenticator | telegram | sms
  // 🔄 OTP channel switch (SMS ⇄ Email) — server မှ ပြန်လာသော ရွေးနိုင်သော channels (SMS default account များ)
  const [altMethods, setAltMethods] = useState([]);
  const [otpUser, setOtpUser] = useState(''); // register-OTP flow — အတည်ပြုမည့် account
  // 🔧 Dev-only — server က `OTP_DEV_ECHO=1` (production မဟုတ်) ဖြစ်နေလျှင် code ကို response ထဲ ပြန်ပေးသည်
  // (mail/SMS provider မရှိသေးသော local/testing တွင် OTP screen ကို အဆုံးထိ စမ်းနိုင်ရန်) — production တွင် အမြဲ '' ဖြစ်သည်
  const [devCode, setDevCode] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  // ✉️ Reset link ပို့ပြီးနောက် — ဖောင်တူ ပြန်မပြတော့ဘဲ “ပို့ပြီး” အခြေအနေ ပြသည်
  // (မဟုတ်လျှင် ပို့ မ အောင်မြင်ဟု ထင်ပြီး ထပ်ခါထပ်ခါ တောင်းမိတတ်သည်)
  const [forgotSentTo, setForgotSentTo] = useState('');
  const [remember, setRemember] = useState(true); // 🔖 Remember Device — OTP ပြီးရင် 30 ရက် မမေးရန် (default ဖွင့်)
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  // 🔄 OTP resend — countdown (30s) ကုန်မှ ပြန်ပို့ခလုတ် ဖွင့်သည် (server rate limit 30s နှင့် ကိုက်)
  const [resendIn, setResendIn] = useState(0);
  // 🔑 ဤ code အတွက် ကျန် ကြိုးစားခွင့် — server (OTP_MAX_ATTEMPTS=3) က code ထုတ်တိုင်း/မှားတိုင်း ပေးသည်
  //    (`null` = မ သိရသေး · Authenticator (TOTP) တွင် ကန့်သတ်ချက် မ ရှိသဖြင့် မ ပြပါ)
  const [otpLeft, setOtpLeft] = useState(null);
  const [otpMax, setOtpMax] = useState(3);
  const [resending, setResending] = useState(false);
  // Login lock/attempts — server မှ attempts_left / retry_after_seconds ပါသော response ကို ပြသည်
  const [lim, setLim] = useState(null);
  const [busy, setBusy] = useState(false);
  // register wizard — Step 1: အကောင့် · Step 2: ကုမ္ပဏီ/အေဂျင်စီ + အတည်ပြု
  // 🎭 regType — 'agent' (default — ဦးစားပေး · ၂-ဆင့် wizard) | 'customer' (field ၃ ခုသာ)
  const [regType, setRegType] = useState('agent');
  const [regStep, setRegStep] = useState(1);
  // 📧📞 Customer contact mode — 'email' | 'phone' (segmented switch — တစ်ခုတည်း ပြ)
  const [custContact, setCustContact] = useState('email');
  const [reg, setReg] = useState({ full_name: '', email: '', phone: '', agency_name: '', password: '' });
  const [regShowPw, setRegShowPw] = useState(false);
  // 🔐 M-11 — Turnstile token (invisible widget — server က siteverify ဖြင့် စစ်သည် · ပိတ်ထားလျှင် '')
  const [captchaToken, setCaptchaToken] = useState('');
  // login panel — live platform stats (active စာရင်း · မြို့နယ် · အကျိုးဆောင်)
  const [stats, setStats] = useState(null);
  useEffect(() => {
    api.get('/api/public/summary').then((r) => setStats(r)).catch(() => {});
  }, []);

  // 🔄 resend countdown tick — 1 စက္ကန့်လျှင် 1 လျှော့ (0 ရောက်လျှင် ရပ်)
  const resendCounting = resendIn > 0;
  useEffect(() => {
    if (!resendCounting) return undefined;
    const iv = setInterval(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(iv);
  }, [resendCounting]);

  // 🎭 customer ဝင်ထားလျှင် /account (public site) · agent → /portal · staff/admin → /app
  if (!loading && user) return <Navigate to={user.role === 'agent' ? '/portal' : user.role === 'customer' ? '/account' : '/app'} replace />;

  // 🏪 ကုမ္ပဏီ/အကျိုးဆောင် (agent) — **Email နှင့် ဖုန်းနံပါတ် နှစ်ခုလုံး** လိုသည် (email = OTP/ဝင်ရန်)
  // (customer — email (သို့) ဖုန်း တစ်ခု)
  const emailValid = !reg.email.trim() || isEmailLike(reg.email);
  const emailOk = isEmailLike(reg.email); // lib/contactInput.js — server regex နှင့် တူ (single source)
  // Customer — ရွေးထားသော contact mode အတိုင်း validate (email mode = email · phone mode = ဖုန်း)
  const phoneValid = !reg.phone.trim() || !!myanmarPhoneOk(reg.phone);
  const custValid = !!(reg.full_name.trim()
    && (custContact === 'email'
      ? isEmailLike(reg.email)
      : myanmarPhoneOk(reg.phone))
    && reg.password.length >= 8);
  const step1Valid = !!(reg.full_name.trim()
    && emailOk
    && myanmarPhoneOk(reg.phone)
    && reg.password.length >= 8);
  const set = (fn) => (k) => (e) => fn((f) => ({ ...f, [k]: e.target.value }));
  // 📧📞 English-only — email/ဖုန်း ကွက်တွင် မြန်မာစာ/emoji ရိုက်မိလျှင် ချက်ချင်း ဖြုတ် (မြန်မာဂဏန်း → အင်္ဂလိပ်)
  const setContact = (fn) => (k) => (e) => fn((f) => ({
    ...f,
    [k]: k === 'email' ? sanitizeEmailInput(e.target.value) : sanitizePhoneInput(e.target.value),
  }));

  const applyErr = (err) => {
    setError(serverErrorText(err, t));
    const d = err.data || {};
    if (d.locked && d.retry_after_seconds) setLim({ attempts: 0, lockUntil: Date.now() + d.retry_after_seconds * 1000 });
    else if (typeof d.attempts_left === 'number') setLim({ attempts: Math.max(0, d.attempts_left), lockUntil: null });
    else setLim(null);
  };

  // 🎭 Role အလိုက် ပြန်ညွှန် — register flow နှင့် တစ်ပြေးညီ ဖြစ်ရမည်
  // agent/ကုမ္ပဏီ → /portal (စာရင်း back-office) · customer → /account (website account) · ကျန် → /app
  // (မူလက customer ကို /app သို့ ပို့မိခဲ့သည် — ဝယ်ယူသူက admin webapp ထဲ ရောက်သွားသည်)
  const goByRole = (u) => navigate(u?.role === 'agent' ? '/portal' : u?.role === 'customer' ? '/account' : '/app');

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setMsg(''); setLim(null);
    // 🌐 Browser password manager (autofill) က ကွက်လပ်ကို change event မ ပို့ဘဲ ဖြည့်တတ်သဖြင့်
    //    React state တွင် အဟောင်း ကျန်နေပြီး မှန်သည့် စကားဝှက် ပင် “မမှန်” ဖြစ်တတ်သည် —
    //    submit ချိန်တွင် DOM တန်ဖိုးကို တိုက်ရိုက် ဖတ်ပြီး ကွာလျှင် DOM ကို ယူသည်
    const uDom = document.getElementById('login-username')?.value ?? '';
    const pDom = document.getElementById('login-password')?.value ?? '';
    const u = uDom !== username ? uDom : username;
    const p = pDom !== password ? pDom : password;
    if (u !== username) setUsername(u);
    if (p !== password) setPassword(p);
    setBusy(true);
    try {
      const res = await login(u.trim(), p);
      if (res && res.otp_required) { setMode('otp'); setOtpMethod(res.method || 'email'); setAltMethods(res.alt_methods || []); setDevCode(res.dev_code || ''); setPassword(''); setResendIn(OTP_RESEND_SECONDS); applyOtpBudget(res); return; }
      goByRole(res);
    } catch (err) { applyErr(err); }
    finally { setBusy(false); }
  };

  /** server မှ ကျန် ကြိုးစားခွင့် (otp_attempts_left) / အများဆုံး (otp_max_attempts) ကို လက်ခံသိမ်း */
  const applyOtpBudget = (data) => {
    const d = data || {};
    if (typeof d.otp_max_attempts === 'number') setOtpMax(d.otp_max_attempts);
    if (typeof d.otp_attempts_left === 'number') setOtpLeft(d.otp_attempts_left);
  };

  const submitOtp = async (e) => {
    e.preventDefault();
    setError(''); setMsg(''); setLim(null);
    setBusy(true);
    try {
      const u = await completeOtp(otpUser || username.trim(), otpCode.trim(), remember, otpMethod);
      goByRole(u);
    } catch (err) {
      applyErr(err);
      setOtpCode('');
      // 🔐 code တစ်ခုအတွက် မှားယွင်းခွင့် ၃ ကြိမ် ပြည့်လျှင် server က ကုဒ်ကို ဖျက်ပါသည် —
      // countdown ကို ကျော်ပြီး “ကုဒ် ပြန်ပို့” ကို ချက်ချင်း နှိပ်နိုင်စေရန်
      // 🔢 ကျန် ကြိုးစားခွင့် (မှား ၁ ကြိမ် → ၂ · ၃ ကြိမ် ပြည့် → 0 + ကုဒ် ဖျက်)
      applyOtpBudget(err && err.data);
      // otp_attempts_left (=0) ကို applyOtpBudget က သတ်မှတ်ပြီးသား — ထပ်နေသော setOtpLeft(0) ဖြုတ်
      if (err?.data?.code_reset) setResendIn(0);
    }
    finally { setBusy(false); }
  };

  // 🔄 OTP ပြန်ပို့ / channel ရွေးပြန်ပို့ (SMS ⇄ Email switch) —
  // server က 30s တစ်ခါသာ ခွင့်ပြုသည် — 429 ပြန်လျှင် countdown ပြန်စ · switch အောင်မြင်လျှင် label/hint အသစ် ပြောင်းပြသည်
  const doResend = async (method) => {
    if (resending || resendCounting) return;
    const switching = method && method !== otpMethod;
    setResending(true);
    setError(''); setMsg('');
    try {
      const r = await api.post('/api/auth/resend-otp', { username: otpUser || username.trim(), ...(method ? { method } : {}) });
      if (r.method) setOtpMethod(r.method);
      setDevCode(r.dev_code || '');
      setOtpCode('');
      setResendIn(OTP_RESEND_SECONDS);
      applyOtpBudget(r); // ကုဒ် အသစ် → ကျန် ကြိုးစားခွင့် ပြန်ပြည့်
      if (switching && altMethods.length) setAltMethods([r.method, ...altMethods.filter((m) => m !== r.method)]);
      setMsg(r.method === 'sms' ? t('📱 Code ပြန်ပို့ပြီးပါပြီ — SMS ကို စစ်ပါ') : r.method === 'telegram' ? t('📱 Code ပြန်ပို့ပြီးပါပြီ — Telegram ကို စစ်ပါ') : r.method === 'authenticator' ? t('🔐 Authenticator App မှ ကုဒ် ဖြင့် အတည်ပြုပါ') : t('📧 Code ပြန်ပို့ပြီးပါပြီ — inbox ကို စစ်ပါ'));
    } catch (err) {
      const d = err.data || {};
      if (d.retry_after_seconds) setResendIn(Math.max(1, Math.ceil(d.retry_after_seconds)));
      else applyErr(err);
    } finally { setResending(false); }
  };

  const submitForgot = async (e) => {
    e.preventDefault();
    setError(''); setMsg('');
    setBusy(true);
    try {
      await api.post('/api/auth/forgot-password', { email: forgotEmail.trim() });
      // ဖောင် တစ်ခုတည်း ပြန်ပြမည့်အစား “ပို့ပြီး” အခြေအနေ ပြ — ထပ်ခါထပ်ခါ တောင်းမိတာ ရပ်စေရန်
      // server က IP တစ်ခုလျှင် ၃၀ စက္ကန့် တစ်ကြိမ် ကန့်သတ်သဖြင့် ခလုတ်ကို ထပ်တူ countdown ဖြင့် ပိတ်ထားသည်
      setMsg('');
      setForgotSentTo(forgotEmail.trim());
      setResendIn(OTP_RESEND_SECONDS);
    } catch (err) { applyErr(err); }
    finally { setBusy(false); }
  };

  const submitRegister = async (e) => {
    e.preventDefault();
    setError(''); setMsg(''); setBusy(true);
    try {
      // 🎭 regType — customer = field ၃ ခု (ဖုန်း/agency မပါ) · agent = ၂-ဆင့် wizard အပြည့်အစုံ
      const isCust = regType === 'customer';
      const res = await api.post('/api/auth/register', {
        account_type: isCust ? 'customer' : 'agent',
        full_name: reg.full_name.trim(), email: reg.email.trim(), phone: reg.phone.trim(),
        agency_name: isCust ? '' : reg.agency_name.trim(), password: reg.password,
        // 🔐 M-11 — gate ဖွင့်ထားလျှင် Turnstile token ပါသည် · ပိတ်ထားလျှင် '' (server က မစစ်တော့)
        'cf-turnstile-response': captchaToken || undefined,
      });
      // 🔐 register_otp_enabled ဖွင့်ထားပါက — session မရသေးဘဲ OTP step ကို ပြသည်
      // (ဖုန်းသီးသန့် အကောင့် — server မှ ဖုန်းမှ ဖန်တီးသော username ပြန်လာသည်)
      if (res && res.otp_required && res.register_otp) {
        setOtpStepUser(res.username || reg.email.trim() || `u${reg.phone.replace(/[^0-9]/g, '')}`);
        setMode('otp'); setOtpMethod(res.method || 'email'); setAltMethods(res.alt_methods || []); setDevCode(res.dev_code || ''); setRemember(false); setResendIn(OTP_RESEND_SECONDS); applyOtpBudget(res);
        setError(''); setMsg('');
        return;
      }
      // register က auto-login session cookie ထားပြီးသား — user state ကို /me မှ ပြန်ဖတ် (stale redirect ရှောင်)
      const u = await refreshUser();
      // 🎭 customer → /account (bell + saved searches) · agent → /portal (listing back-office)
      navigate(u?.role === 'customer' ? '/account' : '/portal');
    } catch (err) {
      applyErr(err);
      // 📝 Server က "Email ထည့်ပါ" ဟု ပြန်လာလျှင် (signup OTP ဖွင့်ထားပြီး SMS လမ်း မရှိသောအခါ) —
      // Email ဖြည့်နိုင်သော နေရာသို့ ချက်ချင်း ပို့သည် (customer = Email mode · agent = step 1)
      if (err?.data?.field === 'email') {
        if (regType === 'customer') setCustContact('email'); else setRegStep(1);
      }
    }
    finally { setBusy(false); }
  };
  const setOtpStepUser = (u) => setOtpUser(u);

  const h1 = settings?.company_name || 'အိမ်ခြံမြေစနစ်';

  return (
    <>
    {/* ♿ Skip link — keyboard ဖြင့် အဓိက အကြောင်းအရာသို့ တိုက်ရိုက် (WCAG 2.4.1) — <main> ပြင်ပ (ပထမ focusable) */}
    <a className="skip-link" href="#main">{t('အဓိက အကြောင်းအရာ')}</a>
    {/* Login သည် SiteLayout ပြင်ပ (standalone) — landmark-one-main အတွက် <main> ထည့်သည် */}
    <main className="portal-login" id="main" tabIndex={-1}>
      {/* decorative blobs */}
      <div className="pl-blob pl-blob-1" />
      <div className="pl-blob pl-blob-2" />
      <div className="pl-blob pl-blob-3" />

      <div className="pl-wrap">
        {/* ─── Left: brand / marketing panel ─── */}
        <aside className="pl-brand">
          <div className="pl-brand-top">
            <div className="pl-logo">
              {settings?.logo
                ? <img src={settings.logo} alt="logo" />
                : <img src="/icons/umtk-logo.png" alt={settings?.company_name || 'UMTK Real Estate'} />}
            </div>
            <div className="pl-brand-name">{h1}</div>
          </div>

          <h1 className="pl-brand-h">🔐 {t('ဝင်ရန်')}</h1>
          <p className="pl-brand-sub">
            {t('စီမံခန့်ခွဲသူ · ကုမ္ပဏီ/အကျိုးဆောင် · ဝယ်ယူသူ အားလုံး အတွက် — Email၊ ဖုန်းနံပါတ် (သို့) Username ဖြင့် ဝင်ပါ')}
          </p>

          <div className="pl-feats">
            {FEATURES.map((f) => (
              <div key={f.title} className="pl-feat">
                {f.icon}
                <div>
                  <div className="pl-feat-title">{t(f.title)}</div>
                  <div className="pl-feat-desc">{t(f.desc)}</div>
                </div>
              </div>
            ))}
          </div>

          {stats && (
            <div className="pl-stats">
              <div className="pl-stat"><b>{(stats.properties ?? 0).toLocaleString()}</b><span>🏠 {t('လုပ်ဆောင်နေသော စာရင်း')}</span></div>
              <div className="pl-stat"><b>{(stats.townships ?? 0).toLocaleString()}</b><span>📍 {t('မြို့နယ်များ')}</span></div>
              <div className="pl-stat"><b>{(stats.agents ?? 0).toLocaleString()}</b><span>🏪 {t('အကျိုးဆောင်များ')}</span></div>
            </div>
          )}

          <div className="pl-trust">
            <span className="pl-trust-chip">✅ {t('လိုင်စင်ရ ဝန်ဆောင်မှု')}</span>
            <span className="pl-trust-chip">🔒 {t('လုံခြုံသော အကောင့်')}</span>
            <span className="pl-trust-chip">🇲🇲 {t('မြန်မာ/English')}</span>
          </div>
        </aside>

        {/* ─── Right: form panel ─── */}
        <section className="pl-form">
          <h2 className="pl-form-h">
            {mode === 'otp' ? t('🔐 နှစ်ဆင့် အတည်ပြုချက်')
              : mode === 'forgot' ? t('🔑 စကားဝှက် ပြန်လည်သတ်မှတ်ရန်')
              : mode === 'register' ? t('အကောင့်အသစ် ဖွင့်မည်')
              : t('⚙️ ဝင်ရန်')}
          </h2>

          {/* ♿ WCAG 4.1.3 — error/success ကို screen reader က ကြေညာရမည် (role=alert/status) */}
          {error && <div className="pl-error" role="alert">⚠️ {error}</div>}
          <AuthLimitNotice lim={lim} onExpire={() => setLim(null)} />
          {msg && <div className="pl-error" role="status" aria-live="polite" style={{ color: 'var(--success-readable, var(--success, #16a34a))' }}>✅ {msg}</div>}

          <form onSubmit={mode === 'otp' ? submitOtp : mode === 'forgot' ? submitForgot : mode === 'register' ? submitRegister : submit} noValidate>
            {mode === 'login' && (
              <>
                <div className="field">
                  <label htmlFor="login-username">{t('Email · ဖုန်းနံပါတ် · Username')}</label>
                  <FIELD icon={I.user} id="login-username" className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" placeholder={t('you@company.com · 09xxx · admin')} />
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
                {/* ⚠️ `!username || !password` ဖြင့် ပိတ်မထားပါ — autofill ဖြည့်ထားချိန် state ဗလာ
                    ဖြစ်နေလျှင် ခလုတ် ပိတ်နေမည်။ တန်ဖိုး စစ်ဆေးမှုကို server (400) က လုပ်သည် */}
                <button className="pl-btn" disabled={busy || !!lim?.lockUntil} type="submit">
                  {busy ? t('ဝင်ရောက်နေသည်…') : t('ဝင်မည်')}
                </button>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
                  <button type="button" className="btn-link" onClick={() => { setMode('forgot'); setError(''); setMsg(''); }}>{t('🔑 စကားဝှက် မေ့နေပါသလား?')}</button>
                </div>
              </>
            )}

            {mode === 'otp' && (
              <>
                {otpUser && <p className="text-sm muted" style={{ marginTop: 0 }}>{t('📋 အကောင့်ဖွင့်ရန် နီးစပ်ပါပြီ')} — <b>{otpUser}</b>. {otpMethod === 'sms' ? t('📱 ဖုန်းနံပါတ်သို့ SMS ပို့ထားသော code ကို ထည့်ပြီး အကောင့် အတည်ပြုပါ') : t('Email ထဲပါ code ကို ထည့်ပြီး အကောင့် အတည်ပြုပါ')}</p>}
                <div className="field">
                  <label htmlFor="login-otp">{otpMethod === 'authenticator' ? t('🔐 ဖုန်းထဲက Authenticator App မှ Code (6 လုံး) သို့မဟုတ် Backup Code') : otpMethod === 'telegram' ? t('📱 Telegram သို့ ပို့ထားသော Code (6 လုံး)') : otpMethod === 'sms' ? t('📱 ဖုန်းနံပါတ်သို့ SMS ပို့ထားသော Code (6 လုံး)') : t('🔐 Email သို့ ပို့ထားသော Code (6 လုံး)')}</label>
                  <input id="login-otp" className="input mono" style={{ letterSpacing: 5, textAlign: 'center', fontSize: 22 }} value={otpCode}
                    onChange={(e) => {
                      // Authenticator: TOTP (6 digit) သို့မဟုတ် Backup code (10 alnum) — နှစ်မျိုးလုံး လက်ခံ
                      const v = otpMethod === 'authenticator'
                        ? e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
                        : e.target.value.replace(/[^0-9]/g, '').slice(0, 6);
                      setOtpCode(v);
                    }} autoFocus inputMode={otpMethod === 'authenticator' ? 'text' : 'numeric'} autoCapitalize="characters" />
                </div>
                {/* 🔑 ကျန် ကြိုးစားခွင့် — code တစ်ခုလျှင် ၃ ကြိမ် (server: OTP_MAX_ATTEMPTS) · ၃ ကြိမ် ပြည့်လျှင် ကုဒ် ပျက်
                    Authenticator (TOTP) တွင် ကန့်သတ်ချက် မ ရှိသဖြင့် မ ပြပါ */}
                {otpMethod !== 'authenticator' && otpLeft != null && (
                  <div
                    className="login-hint"
                    role="status"
                    aria-live="polite"
                    style={{
                      marginTop: 8, fontSize: 13, textAlign: 'center',
                      ...(otpLeft === 0
                        ? { background: 'rgba(245,158,11,.12)', border: '1px solid rgba(245,158,11,.45)', borderRadius: 10, padding: '8px 12px' }
                        : { color: otpLeft === 1 ? 'var(--danger-readable, #b91c1c)' : undefined, fontWeight: otpLeft === 1 ? 600 : 400 }),
                    }}
                  >
                    {otpLeft === 0
                      ? `⚠️ ${t('ကုဒ် ပျက်သွားပြီ — ကုဒ် အသစ် တောင်းပါ')}`
                      : `🔑 ${t('ကျန် ကြိုးစားခွင့်')}: ${otpLeft}/${otpMax}`}
                  </div>
                )}
                <button className="pl-btn" disabled={busy || !!lim?.lockUntil || otpCode.length < 6 || otpLeft === 0} type="submit">
                  {busy ? t('စစ်နေသည်…') : t('✅ အတည်ပြုမည်')}
                </button>
                {/* 🔧 Dev-only hint — server မှ dev_code ပြန်လာလျှင်သာ ပေါ်သည် (OTP_DEV_ECHO=1 · production တွင် ဘယ်တော့မှ မပေါ်) */}
                {devCode && (
                  <div className="login-hint" style={{ background: 'rgba(245,158,11,.12)', border: '1px solid rgba(245,158,11,.4)', borderRadius: 10, padding: '8px 12px', marginTop: 10 }}>
                    🔧 {t('Dev mode — OTP code:')} <b className="mono" style={{ letterSpacing: 3 }}>{devCode}</b>
                  </div>
                )}
                {/* 🔄 Resend + SMS ⇄ Email switch — SMS/Telegram/Email OTP အတွက်သာ (Authenticator ကို ပြန်ပို့စရာ မလို) */}
                {otpMethod !== 'authenticator' && (
                  <div style={{ textAlign: 'center', marginTop: 10, fontSize: 13 }}>
                    {resendCounting ? (
                      <span className="muted">🔄 {t('Code ပြန်ပို့ရန်')} <b>{resendIn}s</b></span>
                    ) : (
                      <button type="button" className="btn-link" disabled={resending} onClick={() => doResend()}>
                        {resending ? t('ပို့နေသည်…') : t('🔄 Code မရောက်ပါက ပြန်ပို့မည်')}
                      </button>
                    )}
                    {/* SMS ⇄ Email switch — server က ရွေးခွင့်ပေးထားသော channel များ (SMS default account များ) */}
                    {altMethods.length > 1 && (
                      <div style={{ marginTop: 6 }}>
                        {altMethods.includes('email') && otpMethod !== 'email' && (
                          <button type="button" className="btn-link" disabled={resending || resendCounting} onClick={() => doResend('email')}>
                            📧 {t('Email ဖြင့် ပြန်ပို့မည်')}
                          </button>
                        )}
                        {altMethods.includes('sms') && otpMethod !== 'sms' && (
                          <button type="button" className="btn-link" disabled={resending || resendCounting} onClick={() => doResend('sms')}>
                            📱 {t('SMS ဖြင့် ပြန်ပို့မည်')}
                          </button>
                        )}
                        {altMethods.includes('telegram') && otpMethod !== 'telegram' && (
                          <button type="button" className="btn-link" disabled={resending || resendCounting} onClick={() => doResend('telegram')}>
                            📱 {t('📱 Telegram ဖြင့် ပြန်ပို့မည်')}
                          </button>
                        )}
                        {altMethods.includes('authenticator') && otpMethod !== 'authenticator' && (
                          <button type="button" className="btn-link" disabled={resending || resendCounting} onClick={() => doResend('authenticator')}>
                            🔐 {t('🔐 Authenticator App ဖြင့် အတည်ပြုမည်')}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <label className="login-hint" style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginTop: 12 }}>
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--brand)' }} />
                  <span>{t('🔖 Device ကို မှတ်ထားမည် — နောက်တစ်ကြိမ် OTP မမေးတော့ပါ (30 ရက်)')}</span>
                </label>
                <div style={{ textAlign: 'center', marginTop: 12 }}>
                  <button type="button" className="btn-link" onClick={() => { setMode('login'); setOtpUser(''); setError(''); setMsg(''); setResendIn(0); setAltMethods([]); setDevCode(''); setOtpLeft(null); }}>{t('← ပြန်ဝင်ရန်')}</button>
                </div>
                <div className="login-hint">
                  {/* 🌐 OTP လမ်းညွှန် — t() ဖြင့် ဘာသာပြန် (မြန်မာ default တွင် မူရင်းအတိုင်း) */}
                  {otpMethod === 'authenticator'
                    ? t('ဖုန်းထဲက Authenticator App ကို ဖွင့်ပြီး လက်ရှိ code ကို ရိုက်ပါ (30 စက္ကန့်တစ်ခါ ပြောင်းသည်) — ဖုန်းပျောက်လျှင် သိမ်းထားသော Backup Code (10 လုံး) ရိုက်နိုင်သည်')
                    : otpMethod === 'telegram'
                    ? t('Telegram Bot ထံမှ ပို့ထားသော Code ကို ရိုက်ပါ · ၅ မိနစ်အတွင်း သုံးပါ')
                    : otpMethod === 'sms'
                    ? t('ဖုန်းနံပါတ်သို့ SMS ပို့ထားသော Code ကို ရိုက်ပါ · ၅ မိနစ်အတွင်း သုံးပါ — Code မရောက်ပါက အောက်မှ "Code ပြန်ပို့မည်" ဖြင့် ပြန်တောင်းနိုင်သည်')
                    : t('Code မရောက်ရင် inbox / spam ကို စစ်ပါ · ၅ မိနစ်အတွင်း သုံးပါ')}
                </div>
              </>
            )}

            {mode === 'forgot' && (
              forgotSentTo ? (
                <>
                  {/* ✅ ပို့ပြီးသား — email ကွက် ပြန်မပြ (ထပ်ခါထပ်ခါ တောင်းမိတာ ရပ်စေရန်) */}
                  <div className="login-hint" style={{ marginTop: 4 }}>
                    <b>✅ {t('Reset Link ပို့ပြီးပါပြီ')}</b>
                    <div style={{ marginTop: 4, wordBreak: 'break-all' }}>{forgotSentTo}</div>
                  </div>
                  <div className="login-hint">{t('Inbox မရှိလျှင် Spam / Junk ကို စစ်ပါ · Link သက်တမ်း ၁ နာရီ')}</div>
                  <button className="pl-btn" disabled={busy || resendCounting} type="submit">
                    {busy ? t('ပို့နေသည်…') : resendCounting ? `${t('ပြန်ပို့ရန်')} ${resendIn}s` : t('📧 ပြန်ပို့မည်')}
                  </button>
                  <div style={{ textAlign: 'center', marginTop: 12 }}>
                    <button type="button" className="btn-link" onClick={() => { setForgotSentTo(''); setError(''); }}>{t('အခြား email ဖြင့် ကြိုးစားမည်')}</button>
                  </div>
                  <div style={{ textAlign: 'center', marginTop: 4 }}>
                    <button type="button" className="btn-link" onClick={() => { setMode('login'); setError(''); setMsg(''); }}>{t('← ဝင်ရန်')}</button>
                  </div>
                </>
              ) : (
                <>
                  <div className="field">
                    <label htmlFor="login-forgot">{t('အကောင့်၏ Email')}</label>
                    <FIELD icon={I.mail} id="login-forgot" className="input" type="email" value={forgotEmail} onChange={(e) => setForgotEmail(sanitizeEmailInput(e.target.value))} placeholder="you@example.com" autoFocus />
                  </div>
                  <button className="pl-btn" disabled={busy || !forgotEmail} type="submit">
                    {busy ? t('ပို့နေသည်…') : t('📧 Reset Link ပို့မည်')}
                  </button>
                  <div style={{ textAlign: 'center', marginTop: 12 }}>
                    <button type="button" className="btn-link" onClick={() => { setMode('login'); setError(''); setMsg(''); }}>{t('← ဝင်ရန်')}</button>
                  </div>
                  <div className="login-hint">Link ကို သင့် email သို့ ပို့ပါမည် (၁ နာရီ သက်တမ်း) — SMTP ဖွင့်ထားမှသာ အလုပ်လုပ်သည်</div>
                </>
              )
            )}

            {mode === 'register' && (
              <>
                {/* 🎭 အကောင့်အမျိုးအစား — Customer (default · ဖောက်သည် အများစု) / Agent */}
                <div className="pl-acct-types" role="radiogroup" aria-label={t('အကောင့်အမျိုးအစား')}>
                  <button type="button" role="radio" aria-checked={regType === 'agent'}
                    className={`pl-acct-type${regType === 'agent' ? ' active' : ''}`}
                    onClick={() => { setRegType('agent'); setRegStep(1); setError(''); }}>
                    <span className="pl-acct-ic">🏪</span>
                    <span className="pl-acct-name">{t('ကုမ္ပဏီ / အကျိုးဆောင်')}</span>
                    <span className="pl-acct-desc">{t('စာရင်းတင်ရန် — Portal အသုံးပြုသည်')}</span>
                  </button>
                  <button type="button" role="radio" aria-checked={regType === 'customer'}
                    className={`pl-acct-type${regType === 'customer' ? ' active' : ''}`}
                    onClick={() => { setRegType('customer'); setError(''); }}>
                    <span className="pl-acct-ic">👤</span>
                    <span className="pl-acct-name">{t('ဝယ်သူ / ငှားသူ')}</span>
                    <span className="pl-acct-desc">{t('စာရင်းကြည့် · ❤️ သိမ်း · 🔔 အကြောင်းကြားချက်')}</span>
                  </button>
                </div>

                {regType === 'customer' ? (
                  /* ─── Customer — field ၃ ခု (စက္ကန့် ၃၀) ─── */
                  <form onSubmit={submitRegister}>
                    {/* 📧📞 Contact mode — Email / ဖုန်း ရွေးအရင် · ပြီးမှ အမည် (label မလို — toggle က ကိုယ်စား ပြ) */}
                    <div className="pl-contact-toggle" role="tablist" aria-label={t('ဆက်သွယ်ရန်')}>
                      <button type="button" role="tab" aria-selected={custContact === 'email'}
                        className={`pl-contact-opt${custContact === 'email' ? ' active' : ''}`}
                        onClick={() => setCustContact('email')}>
                        {I.mail} {t('Email')}
                      </button>
                      <button type="button" role="tab" aria-selected={custContact === 'phone'}
                        className={`pl-contact-opt${custContact === 'phone' ? ' active' : ''}`}
                        onClick={() => setCustContact('phone')}>
                        {I.phone} {t('ဖုန်းနံပါတ်')}
                      </button>
                    </div>
                    {custContact === 'email' ? (
                      <div className="field">
                        <label htmlFor="pl-c-email">{t('Email')} *</label>
                        <FIELD icon={I.mail} id="pl-c-email" className="input" type="email" value={reg.email} onChange={setContact(setReg)('email')} autoFocus autoComplete="email" placeholder="you@example.com" />
                        {reg.email && !hasAt(reg.email) && <div className="hint" style={{ color: 'var(--danger-readable, #ef4444)' }}>{t('Email တွင် @ ပါရမည် — ဥပမာ you@gmail.com')}</div>}
                        {reg.email && hasAt(reg.email) && !emailValid && <div className="hint" style={{ color: 'var(--danger-readable, #ef4444)' }}>{t('Email မှန်ကန်စွာ ထည့်ပါ')}</div>}
                        <div className="hint text-xs muted" style={{ marginTop: 4 }}>{t('English စာလုံးသာ — မြန်မာစာ ရိုက်၍ မရပါ')}</div>
                      </div>
                    ) : (
                      <div className="field">
                        <label htmlFor="pl-c-phone">{t('ဖုန်းနံပါတ်')} *</label>
                        <FIELD icon={I.phone} id="pl-c-phone" className="input" type="tel" value={reg.phone} onChange={setContact(setReg)('phone')} autoFocus autoComplete="tel" placeholder="09xxxxxxxxx" />
                        {reg.phone && !phoneValid && <div className="hint" style={{ color: 'var(--danger-readable, #ef4444)' }}>{t('ဖုန်းနံပါတ် မှန်ကန်စွာ ထည့်ပါ — 09xxxxxxxxx သို့မဟုတ် +959xxxxxxxxx')}</div>}
                      </div>
                    )}
                    <div className="field">
                      <label htmlFor="pl-c-name">{t('အမည် (အပြည့်အစုံ)')} *</label>
                      <FIELD icon={I.user} id="pl-c-name" className="input" value={reg.full_name} onChange={set(setReg)('full_name')} autoComplete="name" placeholder={t('ဦးမောင်မောင်')} />
                    </div>
                    <div className="field">
                      <label htmlFor="pl-c-password">{t('စကားဝှက် (အနည်းဆုံး 8 လုံး)')} *</label>
                      <div className="pl-input">
                        <span className="pl-input-icon">{I.lock}</span>
                        <input id="pl-c-password" type={regShowPw ? 'text' : 'password'} value={reg.password} onChange={set(setReg)('password')} autoComplete="new-password" placeholder="••••••••" />
                        <button type="button" className="pl-eye" onClick={() => setRegShowPw(!regShowPw)} aria-label={regShowPw ? t('စကားဝှက် ဖွက်ရန်') : t('စကားဝှက် ပြရန်')}>
                          {regShowPw ? I.eyeOff : I.eye}
                        </button>
                      </div>
                    </div>
                    <button type="submit" className="pl-btn" disabled={!custValid || busy}>
                      {busy ? '⏳ …' : t('📝 အကောင့်ဖွင့်မည်')}
                    </button>
                    <div className="pl-terms">
                      {I.check} {t('အခမဲ့ — စက္ကန့် ၃၀ အတွင်း ပြီးမည်')}
                    </div>
                    {/* 🔐 M-11 — Turnstile (invisible) */}
                    <TurnstileBox onToken={setCaptchaToken} />
                  </form>
                ) : (
                /* ─── Agent — ၂-ဆင့် wizard (ယခင်အတိုင်း) ─── */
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
                      <FIELD icon={I.user} id="pl-r-name" className="input" value={reg.full_name} onChange={set(setReg)('full_name')} autoFocus autoComplete="name" placeholder={t('ဦးမောင်မောင်')} />
                    </div>
                    <div className="field">
                      <label htmlFor="pl-r-email">Email *</label>
                      <FIELD icon={I.mail} id="pl-r-email" className="input" type="email" value={reg.email} onChange={setContact(setReg)('email')} autoComplete="email" placeholder="you@company.com" />
                      {reg.email && !hasAt(reg.email) && <div className="hint" style={{ color: 'var(--danger-readable, #ef4444)' }}>{t('Email တွင် @ ပါရမည် — ဥပမာ you@gmail.com')}</div>}
                      {reg.email && hasAt(reg.email) && !emailValid && <div className="hint" style={{ color: 'var(--danger-readable, #ef4444)' }}>{t('Email မှန်ကန်စွာ ထည့်ပါ')}</div>}
                      <div className="hint text-xs muted" style={{ marginTop: 4 }}>{t('English စာလုံးသာ — မြန်မာစာ ရိုက်၍ မရပါ')}</div>
                      <div className="hint text-xs muted" style={{ marginTop: 4 }}>{t('အတည်ပြုကုဒ် (OTP) နှင့် အကောင့်ဝင်ရန် Email လိုအပ်သည် — ဖုန်းနံပါတ်လည်း ထည့်ရမည်')}</div>
                    </div>
                    <div className="field">
                      <label htmlFor="pl-r-phone">{t('ဖုန်းနံပါတ်')} *</label>
                      <FIELD icon={I.phone} id="pl-r-phone" className="input" value={reg.phone} onChange={setContact(setReg)('phone')} autoComplete="tel" placeholder="09xxxxxxxxx" />
                      {reg.phone && !myanmarPhoneOk(reg.phone) && <div className="hint" style={{ color: 'var(--danger-readable, #ef4444)' }}>{t('ဖုန်းနံပါတ် မှန်ကန်စွာ ထည့်ပါ — 09xxxxxxxxx သို့မဟုတ် +959xxxxxxxxx')}</div>}
                    </div>
                    <div className="field">
                      <label htmlFor="pl-r-password">{t('စကားဝှက် (အနည်းဆုံး 8 လုံး)')} *</label>
                      <div className="pl-input">
                        <span className="pl-input-icon">{I.lock}</span>
                        <input id="pl-r-password" type={regShowPw ? 'text' : 'password'} value={reg.password} onChange={set(setReg)('password')} autoComplete="new-password" placeholder="••••••••" />
                        <button type="button" className="pl-eye" onClick={() => setRegShowPw(!regShowPw)} aria-label={regShowPw ? t('စကားဝှက် ဖွက်ရန်') : t('စကားဝှက် ပြရန်')}>
                          {regShowPw ? I.eyeOff : I.eye}
                        </button>
                      </div>
                    </div>
                    <button type="button" className="pl-btn" disabled={!step1Valid} onClick={() => setRegStep(2)}>
                      {t('ဆက်မည်')}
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
                      <div className="acct-row"><span className="acct-row-lb">Email</span><b>{reg.email || '—'}</b></div>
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
                        {busy ? '⏳ …' : t('📝 အကောင့်ဖွင့်ပြီး ဝင်မည်')}
                      </button>
                    </div>
                    {/* 🔐 M-11 — Turnstile (invisible) — keys မချိတ်ရသေးလျှင် ဘာမှ မပြ */}
                    <TurnstileBox onToken={setCaptchaToken} />
                    <div className="pl-terms">
                      {I.check} {t('အကောင့်ဖွင့်ပြီးသည်နှင့် ချက်ချင်း စာရင်းတင်နိုင်သည်')}
                    </div>
                  </>
                )}
                  </>
                )}
              </>
            )}

            <div className="pl-note">
              <Link to="/" className="pl-note-link">🏠 {t('Website ပင်မစာမျက်နှာ')}</Link>
              {mode !== 'register' ? (
                <>
                  <span>·</span>
                  <button type="button" className="pl-note-link" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }} onClick={() => { setMode('register'); setRegStep(1); setError(''); setMsg(''); }}>
                    {t('အကောင့်အသစ် ဖွင့်မည်')}
                  </button>
                </>
              ) : (
                <>
                  <span>·</span>
                  <button type="button" className="pl-note-link" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }} onClick={() => { setMode('login'); setRegStep(1); setError(''); setMsg(''); }}>
                    {t('အကောင့်ရှိပြီးသား — ဝင်ရန်')}
                  </button>
                </>
              )}
            </div>
          </form>
        </section>
      </div>
    </main>
    </>
  );
}
