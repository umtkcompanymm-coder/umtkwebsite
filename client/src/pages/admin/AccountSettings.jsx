import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { IconCheck, IconPhoto, IconGlobe, IconShield, IconTrash } from '../../components/Icons.jsx';
import UserAvatar from '../../components/UserAvatar.jsx';

export default function AccountSettings() {
  const { t } = useLang();
  const { user, refreshUser } = useAuth();
  const { settings } = useSettings();
  const { toast } = useToast();
  const confirm = useConfirm();
  const fileRef = useRef(null);

  const [form, setForm] = useState({ full_name: '', email: '', phone: '' });
  const [avatar, setAvatar] = useState('');
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);

  const [pw, setPw] = useState({ current_password: '', new_password: '', confirm: '' });
  const [pwBusy, setPwBusy] = useState(false);

  // 2FA / Authenticator
  const [totp, setTotp] = useState(null); // { secret, qr, uri, backup_codes }
  const [confirmCode, setConfirmCode] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);

  // Login Devices — ကိုယ့် session များ (ဤ browser က `current: true`)
  const [sessions, setSessions] = useState([]);
  const [devices, setDevices] = useState([]); // OTP remember-device tokens
  const [sessBusy, setSessBusy] = useState(false);
  const [devBusy, setDevBusy] = useState(false);

  useEffect(() => {
    if (user) {
      setForm({ full_name: user.full_name || '', email: user.email || '', phone: user.phone || '' });
      setAvatar(user.avatar || '');
    }
  }, [user]);

  const loadSessions = async () => {
    try {
      const r = await api.get('/api/sessions/mine');
      setSessions(r.sessions || []);
    } catch (e) { /* optional */ }
  };
  // OTP "ကိရိယာ မှတ်မည်" (remember device) tokens — ၃၀ ရက် မှတ်ထားသော ကိရိယာများ
  const loadDevices = async () => {
    try {
      const r = await api.get('/api/sessions/mine/devices');
      setDevices(r.devices || []);
    } catch (e) { /* optional */ }
  };
  useEffect(() => { loadSessions(); loadDevices(); }, []);

  // ဘရောင်ဇာ/OS ဖတ်ရန် — raw user-agent ကို မပြဘဲ ဖတ်ရလွယ်သော ပုံစံ
  const deviceLabel = (s) => {
    const ua = String(s.user_agent || '');
    let browser = 'Browser', os = '';
    if (/Chrome\//.test(ua) && !/Edg\//.test(ua)) browser = 'Chrome';
    else if (/Edg\//.test(ua)) browser = 'Edge';
    else if (/Firefox\//.test(ua)) browser = 'Firefox';
    else if (/Safari\//.test(ua)) browser = 'Safari';
    else if (/OPR\//.test(ua)) browser = 'Opera';
    else if (/Mobile\//.test(ua)) browser = 'Mobile';
    if (/Windows/.test(ua)) os = 'Windows';
    else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS';
    else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
    else if (/Android/.test(ua)) os = 'Android';
    else if (/Linux/.test(ua)) os = 'Linux';
    return os ? `${browser} · ${os}` : browser;
  };

  const fmtWhen = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    const diff = Date.now() - d.getTime();
    const m = Math.round(diff / 60000);
    if (m < 1) return t('ယခုလေးတင်');
    if (m < 60) return `${m} ${t('မိနစ် ခန့်က')}`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} ${t('နာရီ ခန့်က')}`;
    return d.toLocaleDateString();
  };

  const revokeSession = async (s) => {
    if (!(await confirm({ title: t('Device ထုတ်မည်'), message: `${t('ဤ device မှ ဝင်ထားသော session ကို ဖျက်မည်လား?')} (${deviceLabel(s)})`, danger: true, okText: t('ထုတ်မည်') }))) return;
    setSessBusy(true);
    try {
      await api.del(`/api/sessions/mine/${s.id}`);
      toast(t('ထုတ်ပြီးပါပြီ'));
      loadSessions();
    } catch (e) { toast(e.message, 'error'); }
    finally { setSessBusy(false); }
  };

  const revokeAllOthers = async () => {
    if (!(await confirm({ title: t('အားလုံး ထုတ်မည်'), message: t('ဤ device မှလွဲ၍ အခြား devices အားလုံးကို ထုတ်မည်လား?'), danger: true, okText: t('ထုတ်မည်') }))) return;
    setSessBusy(true);
    try {
      const others = sessions.filter((s) => !s.current);
      for (const s of others) { try { await api.del(`/api/sessions/mine/${s.id}`); } catch {} }
      toast(t('ထုတ်ပြီးပါပြီ'));
      loadSessions();
    } catch (e) { toast(e.message, 'error'); }
    finally { setSessBusy(false); }
  };

  // OTP remember-device token ဖျက်ခြင်း — လက်ရှိ ကိရိယာဆိုလျှင် နောက်တစ်ခါ login OTP ပြန်မေးမည်
  const revokeDevice = async (d) => {
    if (!(await confirm({ title: t('Device ထုတ်မည်'), message: `${t('ဤ device မှ မှတ်ထားသော အကောင့်ကို ဖျက်မည်လား?')} (${deviceLabel(d)})${d.current ? ` — ${t('ဤစက်ပစ္စည်း')}` : ''}`, danger: true, okText: t('ထုတ်မည်') }))) return;
    setDevBusy(true);
    try {
      await api.del(`/api/sessions/mine/devices/${d.id}`);
      toast(t('ထုတ်ပြီးပါပြီ'));
      loadDevices();
    } catch (e) { toast(e.message, 'error'); }
    finally { setDevBusy(false); }
  };

  const saveProfile = async () => {
    if (!form.full_name.trim()) { toast(t('အမည်အပြည့်အစုံ ထည့်ပါ'), 'warning'); return; }
    setBusy(true);
    try {
      await apiPutProfile(form);
      await refreshUser();
      toast(t('ပရိုဖိုင် သိမ်းပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const uploadAvatar = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast(t('ပုံဖိုင် ရွေးပါ'), 'warning'); return; }
    const fd = new FormData();
    fd.append('file', file);
    setPreview(URL.createObjectURL(file));
    try {
      await apiUploadAvatar(fd);
      await refreshUser();
      toast(t('ပရိုဖိုင် ပုံ ပြောင်းပြီးပါပြီ'));
    } catch (err) { toast(err.message, 'error'); setPreview(''); }
    finally { e.target.value = ''; }
  };

  // ပရိုဖိုင်ပုံ ဖျက်ခြင်း
  const removeAvatar = async () => {
    if (!(await confirm({ title: t('ပရိုဖိုင်ပုံ ဖျက်မည်'), message: t('ပရိုဖိုင်ပုံ ဖျက်မှာ သေချာပါသလား?'), danger: true, okText: t('ဖျက်မည်') }))) return;
    setBusy(true);
    try {
      await api.del('/api/auth/avatar');
      await refreshUser();
      setAvatar('');
      setPreview('');
      toast(t('ပရိုဖိုင်ပုံ ဖျက်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const changePassword = async () => {
    if (pw.new_password.length < 8) { toast(t('စကားဝှက်အသစ် အနည်းဆုံး 8 လုံး'), 'warning'); return; }
    if (pw.new_password !== pw.confirm) { toast(t('စကားဝှက် နှစ်ခု မတူပါ'), 'warning'); return; }
    setPwBusy(true);
    try {
      await apiChangePassword({ current_password: pw.current_password, new_password: pw.new_password });
      toast(t('စကားဝှက် ပြောင်းပြီးပါပြီ'));
      setPw({ current_password: '', new_password: '', confirm: '' });
    } catch (e) { toast(e.message, 'error'); } finally { setPwBusy(false); }
  };

  // ---- 2FA / Authenticator (TOTP) ----
  const startTotpSetup = async () => {
    setTotpBusy(true);
    try {
      const res = await api.post('/api/auth/totp/setup', {});
      setTotp({ secret: res.secret, qr: res.qr, uri: res.uri, backup_codes: res.backup_codes || [] });
      setConfirmCode('');
      toast(t('QR code ကို ဖုန်းထဲက App ဖြင့် စကင်ဖတ်ပါ'));
    } catch (e) { toast(e.message, 'error'); } finally { setTotpBusy(false); }
  };

  const confirmTotp = async () => {
    setTotpBusy(true);
    try {
      const res = await api.post('/api/auth/totp/confirm', { code: confirmCode });
      if (res.user) await refreshUser();
      setTotp(null);
      setConfirmCode('');
      toast(t('✅ Authenticator ချိတ်ပြီးပါပြီ — နောက်ဝင်တိုင်း App code ထည့်ရပါမည်'));
    } catch (e) { toast(e.message, 'error'); } finally { setTotpBusy(false); }
  };

  const setMethod = async (m) => {
    setTotpBusy(true);
    try {
      const res = await api.post('/api/auth/totp/method', { method: m });
      if (res.user) await refreshUser();
      toast(m === 'authenticator' ? t('Authenticator နည်းလမ်းဖြင့် ဝင်ရပါမည်') : m === 'sms' ? t('📱 SMS OTP နည်းလမ်းဖြင့် ဝင်ရပါမည်') : m === 'telegram' ? t('📱 Telegram OTP နည်းလမ်းဖြင့် ဝင်ရပါမည်') : t('Email OTP နည်းလမ်းဖြင့် ဝင်ရပါမည်'));
    } catch (e) { toast(e.message, 'error'); } finally { setTotpBusy(false); }
  };

  const disableTotp = async () => {
    if (!(await confirm({ title: t('Authenticator ဖျက်မည်'), message: t('Authenticator ဖျက်မှာ သေချာပါသလား?\n— ဖျက်လျှင် Email OTP သို့ ပြန်သွားမည်။'), danger: true, okText: t('ဖျက်မည်') }))) return;
    setTotpBusy(true);
    try {
      const res = await api.post('/api/auth/totp/disable', {});
      if (res.user) await refreshUser();
      setTotp(null);
      toast(t('Authenticator ဖျက်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); } finally { setTotpBusy(false); }
  };

  return (
    <div style={{ maxWidth: 720 }}>
      <h1 style={{ marginBottom: 2 }}>Account Settings</h1>
      <div className="muted text-sm mb-4">{t('သင့်အကောင့် အချက်အလက်၊ ပရိုဖိုင်ပုံနှင့် စကားဝှက် ပြောင်းလဲရန်')}</div>

      {/* ပရိုဖိုင်ပုံ */}
      <div className="card card-pad mb-4">
        <div className="card-title">{t('📸 ပရိုဖိုင်ပုံ')}</div>
        <div className="row" style={{ gap: 16, alignItems: 'center' }}>
          <UserAvatar
            src={preview || avatar}
            name=""
            size={84}
            iconSize={38}
          />
          <div className="col" style={{ gap: 8 }}>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-outline" onClick={() => fileRef.current?.click()}><IconPhoto />{t('ပုံရွေးရန်')}</button>
              {avatar && (
                <button className="btn btn-danger-outline" onClick={removeAvatar} disabled={busy} title={t("ပရိုဖိုင်ပုံ ဖျက်မည်")}>
                  <IconTrash /> ပုံဖျက်ရန်
                </button>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={uploadAvatar} />
            <span className="text-xs muted">{t('JPG / PNG — ဝန်ထမ်း sidebar နဲ့ မှတ်တမ်းများတွင် ပြပါမည်')}</span>
          </div>
        </div>
      </div>

      {/* အချက်အလက် */}
      <div className="card card-pad mb-4">
        <div className="card-title">{t('👤 အချက်အလက်')}</div>
        <div className="grid grid-2">
          <div className="field"><label>{t('Username (မပြောင်းနိုင်)')}</label><input className="input" value={user?.username || ''} disabled /></div>
          <div className="field"><label>{t('အခန်းကဏ္ဍ')}</label><input className="input" value={user?.role || ''} disabled /></div>
        </div>
        <div className="grid grid-2">
          <div className="field"><label>{t('အမည်အပြည့်အစုံ')}</label><input className="input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
          <div className="field"><label>{t('ဖုန်း')}</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="09-123456789" /></div>
        </div>
        <div className="field"><label>{t('အီးမေးလ်')}</label><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="info@company.com" /></div>
        <div className="row mt-2">
          <button className="btn btn-primary" onClick={saveProfile} disabled={busy}><IconCheck /> {busy ? t('သိမ်းနေသည်…') : t('သိမ်းမည်')}</button>
        </div>
      </div>

      {/* 2FA လုံခြုံရေး */}
      <div className="card card-pad mb-4">
        <div className="card-title"><IconShield />{t('2FA — Login အတည်ပြုချက် (နှစ်ဆင့်လုံခြုံရေး)')}</div>

        {settings?.otp_enabled !== '1' && (
          <div className="callout warning">{t('⚠️ စနစ်တွင် OTP/2FA ပိတ်ထားပါသည် — Admin → ဆက်တင် မှ "Login OTP/2FA" ဖွင့်မှ ဤအပိုင်း အလုပ်လုပ်မည်။')}</div>
        )}

        <div className="muted text-sm mb-2">
          လက်ရှိ နည်းလမ်း: <b>{user?.otp_method === 'authenticator' ? t('🔐 Authenticator App (ဖုန်းထဲက App)') : user?.otp_method === 'sms' ? '📱 SMS OTP' : user?.otp_method === 'telegram' ? '📱 Telegram OTP' : '📧 Email OTP'}</b>
          {user?.totp_enabled ? t(' · Authenticator ချိတ်ပြီးသား ✓') : ''}
          {user?.otp_method !== 'authenticator' && user?.phone && settings?.otp_sms_enabled === '1' ? t(' · ဖုန်းနံပါတ်ရှိသောကြောင့် OTP ကို SMS ဖြင့် ပို့မည် (default)') : ''}
        </div>

        {/* method selector */}
        <div className="row" style={{ gap: 18, flexWrap: 'wrap', margin: '10px 0' }}>
          <label className="radio-pill">
            <input type="radio" name="otp_method" checked={!user?.otp_method || user.otp_method === 'email'}
              onChange={() => setMethod('email')} disabled={totpBusy} /> 📧 Email OTP
          </label>
          <label className="radio-pill">
            <input type="radio" name="otp_method" checked={user?.otp_method === 'authenticator'}
              onChange={() => setMethod('authenticator')} disabled={totpBusy || !user?.totp_enabled} /> 🔐 Authenticator App
          </label>
          {user?.phone && settings?.otp_sms_enabled === '1' && (
            <label className="radio-pill">
              <input type="radio" name="otp_method" checked={user?.otp_method === 'sms'}
                onChange={() => setMethod('sms')} disabled={totpBusy} /> {t('📱 SMS (ဖုန်းနံပါတ်)')}
            </label>
          )}
        </div>
        {(!user?.otp_method || user.otp_method === 'email') && !user?.totp_enabled && (
          <div className="muted text-sm mb-2">{t('Authenticator App သုံးရန် — အောက်မှာ "Authenticator ချိတ်မည်" နှိပ်ပြီး QR code ကို ဖုန်းထဲက App (Google Authenticator / Authy) နဲ့ စကင်ဖတ်ပါ။')}</div>
        )}

        {/* Telegram OTP */}
        <div style={{ marginTop: 14, padding: '12px 0', borderTop: '1px solid var(--border)' }}>
          <div className="muted text-sm mb-1"><b>📱 Telegram OTP</b></div>
          {user?.telegram_linked ? (
            <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="badge badge-available">{t('✅ Telegram ချိတ်ပြီးပါပြီ')}</span>
              <button className="btn btn-outline" onClick={async () => {
                try { await setMethod('telegram'); toast(t('Telegram OTP နည်းလမ်းဖြင့် ဝင်ရပါမည်')); } catch {}
              }} disabled={totpBusy || user?.otp_method === 'telegram'}>
                📱 {t('Telegram ဖြင့် ဝင်ရန် ရွေးမည်')}
              </button>
              <button className="btn btn-danger-outline" onClick={async () => {
                if (!(await confirm({ title: t('Telegram ဖျက်မည်'), message: t('Telegram link ဖျက်မှာ သေချာပါသလား?'), danger: true, okText: t('ဖျက်မည်') }))) return;
                try {
                  const res = await api.post('/api/auth/telegram/unlink', {});
                  if (res.user) await refreshUser();
                  toast(t('Telegram link ဖျက်ပြီးပါပြီ'));
                } catch (e) { toast(e.message, 'error'); }
              }} disabled={totpBusy}>🗑 {t('ဖျက်မည်')}</button>
            </div>
          ) : (
            <div>
              <div className="muted text-sm mb-1">{t('Telegram Bot ဖြင့် OTP code ပို့ရန် link ချိတ်ပါ — Bot ကို /start နှိပ်ရုံဖြင့် ချိတ်ဆက်နိုင်သည်')}</div>
              <div className="hint" style={{ marginBottom: 8 }}>ℹ️ {t('Telegram Username ထည့်ရန် မလိုပါ — Bot ကို /start နှိပ်လိုက်ချိန်တွင် သင့် chat ကို အလိုအလျောက် ချိတ်သည် (Bot က username ဖြင့် မပို့နိုင်ပါ)')}</div>
              <div className="hint" style={{ marginBottom: 8 }}>ℹ️ {t('ချိတ်ဆက်ရန် user က Telegram ထဲတွင် Bot ကိုဖွင့်ပြီး /start ကို နှိပ်ရန် လိုအပ်သည်')}</div>
              <button className="btn btn-outline" onClick={async () => {
                try {
                  const res = await api.get('/api/auth/telegram/link');
                  if (res.link) window.open(res.link, '_blank');
                } catch (e) { toast(e.message, 'error'); }
              }}>📱 {t('Telegram Bot ဖြင့် ချိတ်ဆက်မည်')}</button>
            </div>
          )}
        </div>

        {!user?.totp_enabled && !totp && (
          <button className="btn btn-outline" onClick={startTotpSetup} disabled={totpBusy}>
            <IconShield /> {totpBusy ? t('လုပ်ဆောင်နေသည်…') : t('Authenticator ချိတ်မည်')}
          </button>
        )}

        {totp && (
          <div className="totp-setup" style={{ marginTop: 14 }}>
            <div className="row" style={{ gap: 20, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div style={{ textAlign: 'center' }}>
                {totp.qr
                  ? <img src={totp.qr} alt="QR" style={{ width: 200, height: 200, border: '1px solid var(--border)', borderRadius: 8 }} />
                  : <div className="qr-fallback" style={{ width: 200, height: 200, display: 'grid', placeItems: 'center', border: '1px dashed var(--border)', borderRadius: 8 }}>{t('QR မရပါ — secret ဖြင့် ထည့်ပါ')}</div>}
                <div className="muted text-xs mt-1">{t('ဖုန်းထဲက App ဖြင့် စကင်ဖတ်ပါ')}</div>
              </div>
              <div className="col" style={{ gap: 8, minWidth: 240 }}>
                <div>
                  <div className="muted text-xs">{t('Manual Secret (App ထဲမှာ ရိုက်ထည့်လို့ရသည်)')}</div>
                  <code className="totp-secret" style={{ fontSize: 13, wordBreak: 'break-all' }}>{totp.secret}</code>
                </div>
                <div className="field" style={{ margin: 0 }}>
                  <label>{t('App မှ Code (6 လုံး) — အတည်ပြုရန်')}</label>
                  <div className="row" style={{ gap: 8 }}>
                    <input className="input mono" style={{ letterSpacing: 5, maxWidth: 150 }} value={confirmCode}
                      onChange={(e) => setConfirmCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))} inputMode="numeric" placeholder="000000" />
                    <button className="btn btn-primary" onClick={confirmTotp} disabled={totpBusy || confirmCode.length < 6}>{t('အတည်ပြုမည်')}</button>
                  </div>
                </div>
                <details>
                  <summary className="btn-link">{t('🔑 Backup Codes (10 ခု) — သိမ်းထားပါ')}</summary>
                  <div className="totp-backups" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {totp.backup_codes.map((c) => <code key={c} className="totp-backup" style={{ padding: '3px 8px', background: 'var(--bg-2)', borderRadius: 6 }}>{c}</code>)}
                  </div>
                  <div className="muted text-xs mt-1">{t('ဖုန်းပျောက်လျှင် ဤ code ဖြင့် ဝင်နိုင်သည် — တစ်ခုချင်း တစ်ခါသာ သုံးလို့ရသည်။ ဤစာမျက်နှာ ပိတ်လျှင် ပြန်မမြင်ရတော့ပါ။')}</div>
                </details>
              </div>
            </div>
          </div>
        )}

        {user?.totp_enabled && (
          <div className="row" style={{ gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-outline" onClick={startTotpSetup} disabled={totpBusy}>{t('↻ အသစ်ပြန်ချိတ်မည်')}</button>
            <button className="btn btn-danger-outline" onClick={disableTotp} disabled={totpBusy}>{t('🗑 Authenticator ဖျက်မည်')}</button>
          </div>
        )}
      </div>

      {/* စကားဝှက် */}
      <div className="card card-pad">
        <div className="card-title"><IconGlobe />{t('စကားဝှက် ပြောင်းရန်')}</div>
        <div className="field"><label>{t('လက်ရှိ စကားဝှက်')}</label><input className="input" type="password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} /></div>
        <div className="grid grid-2">
          <div className="field"><label>{t('စကားဝှက်အသစ် (အနည်းဆုံး 8 လုံး)')}</label><input className="input" type="password" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} /></div>
          <div className="field"><label>{t('စကားဝှက်အသစ် အတည်ပြု')}</label><input className="input" type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></div>
        </div>
        <div className="row mt-2">
          <button className="btn btn-accent" onClick={changePassword} disabled={pwBusy}>{pwBusy ? t('ပြောင်းနေသည်…') : t('စကားဝှက် ပြောင်းမည်')}</button>
        </div>
      </div>

      {/* Login Devices — ကိုယ့် session များ (ဤ device ကို ကာကွယ်ပြီး ကျန်ကို အဝေးမှ ထုတ်နိုင်) */}
      <div className="card card-pad">
        <div className="card-title"><IconShield />{t('🔐 Login Devices')}</div>
        <div className="muted text-sm" style={{ marginBottom: 12 }}>{t('ဘယ် device တွေ ဝင်ထားလဲ ကြည့်ပြီး မလိုတာကို အဝေးကနေ ထုတ်နိုင်ပါသည်')}</div>
        {sessions.length === 0 ? (
          <div className="text-sm muted" style={{ padding: '6px 0' }}>💻 {t('Device မှတ်တမ်း မရှိသေးပါ')}</div>
        ) : (
          <div className="col" style={{ gap: 8 }}>
            {sessions.slice(0, 6).map((s) => (
              <div key={s.id} className="row-between" style={{ gap: 10, padding: '9px 12px', border: '1px solid var(--border-2)', borderRadius: 10, background: 'var(--surface-2)' }}>
                <div className="row" style={{ gap: 10, minWidth: 0 }}>
                  <span style={{ fontSize: 20 }}>💻</span>
                  <div className="col" style={{ gap: 1, minWidth: 0 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <span className="bold text-sm">{deviceLabel(s)}</span>
                      {s.current && <span className="badge badge-available">{t('ဤစက်ပစ္စည်း')}</span>}
                    </div>
                    <div className="text-xs muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {s.ip ? `IP ${s.ip} · ` : ''}{t('နောက်ဆုံး လှုပ်ရှား')}: {fmtWhen(s.last_seen)}
                    </div>
                  </div>
                </div>
                {!s.current && (
                  <button className="btn btn-sm btn-danger-outline" disabled={sessBusy} onClick={() => revokeSession(s)}>{t('Log out')}</button>
                )}
              </div>
            ))}
            {sessions.some((s) => !s.current) && (
              <div className="row" style={{ marginTop: 4 }}>
                <button className="btn btn-sm btn-outline" disabled={sessBusy} onClick={revokeAllOthers}>{t('အခြား devices အားလုံး Log out')}</button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* OTP Remember Devices — "ကိရိယာ မှတ်မည်" နှိပ်ထားသော ၃၀ ရက် tokens */}
      <div className="card card-pad">
        <div className="card-title"><IconShield />{t('🗝️ မှတ်ထားသော ကိရိယာများ (OTP ကျော်ရန်)')}</div>
        <div className="muted text-sm" style={{ marginBottom: 12 }}>{t('"ကိရိယာ မှတ်မည်" နှိပ်ထားသော browser/ဖုန်းများ — ဤကိရိယာများတွင် ၃၀ ရက်အထိ login OTP ထပ်မမေးပါ။ မလိုတော့သော ကိရိယာကို ထုတ်၍ ထိုကိရိယာတွင် OTP ပြန်မေးစေနိုင်သည်')}</div>
        {devices.length === 0 ? (
          <div className="text-sm muted" style={{ padding: '6px 0' }}>💻 {t('Device မှတ်တမ်း မရှိသေးပါ')}</div>
        ) : (
          <div className="col" style={{ gap: 8 }}>
            {devices.map((d) => (
              <div key={d.id} className="row-between" style={{ gap: 10, padding: '9px 12px', border: '1px solid var(--border-2)', borderRadius: 10, background: 'var(--surface-2)' }}>
                <div className="row" style={{ gap: 10, minWidth: 0 }}>
                  <span style={{ fontSize: 20 }}>🔑</span>
                  <div className="col" style={{ gap: 1, minWidth: 0 }}>
                    <div className="row" style={{ gap: 8 }}>
                      <span className="bold text-sm">{deviceLabel(d)}</span>
                      {d.current && <span className="badge badge-available">{t('ဤစက်ပစ္စည်း')}</span>}
                    </div>
                    <div className="text-xs muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {d.ip ? `IP ${d.ip} · ` : ''}{t('သက်တမ်း')}: {d.expires_at ? new Date(d.expires_at).toLocaleDateString() : ''}
                    </div>
                  </div>
                </div>
                <button className="btn btn-sm btn-danger-outline" disabled={devBusy} onClick={() => revokeDevice(d)}>{t('ထုတ်မည်')}</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// api helpers — /api/auth/* သည် password-guard မှ အလိုအလျောက် ကင်းလွတ်သည်
const apiPutProfile = (body) => api.put('/api/auth/profile', body);
const apiUploadAvatar = (fd) => api.post('/api/auth/avatar', fd);
const apiChangePassword = (body) => api.post('/api/auth/change-password', body);
