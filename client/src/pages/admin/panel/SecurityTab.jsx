// 🛡️ လုံခြုံရေး · OTP · Email · SMS tab (+ provider/OTP သတိပေးချက်များ)
import { useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { useLang } from '../../../context/LangContext.jsx';

export function SecurityTab({ form, set, save }) {
  const { t } = useLang();
  return (
    <section>
      <div className="section-title"><span className="s-icon">🔐</span> {t('လုံခြုံရေး · OTP ဝင်ရောက်မှု')}
        <span className="section-sub">{t('စကားဝှက်အတည်ပြု · Login OTP · SMS · Trusted IP')}</span>
      </div>
      <div className="card card-pad">
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
              <input type="checkbox" checked={form.require_password_on_save === '1'} onChange={(e) => set('require_password_on_save', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
              <b>{t('🔒 ဒေတာပြောင်းလဲမှုတိုင်း စကားဝှက် အတည်ပြုရန်')}</b>
            </label>
            <div className="hint" style={{ marginTop: 6 }}>{t('ဖွင့်ထားပါက — ဝန်ထမ်းတစ်ဦးဦး ဒေတာ ထည့်/ပြင်/ဖျက် လုပ်တိုင်း မိမိစကားဝှက် ပြန်ရိုက်ရမည်။ လုပ်ဆောင်ချက် အားလုံးကို မှတ်တမ်း (မှတ်တမ်းများ) တွင် မှတ်တမ်းတင်ပါမည်')}</div>
          </div>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
              <input type="checkbox" checked={form.otp_enabled === '1'} onChange={(e) => set('otp_enabled', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
              <b>{t('🔐 ဝင်ရောက်မှု OTP / 2FA (Email Code)')}</b>
            </label>
            <div className="hint" style={{ marginTop: 6 }}>{t('ဖွင့်ထားပါက — စကားဝှက်ဖြင့် ဝင်ပြီးနောက် ၎င်းတို့၏ email (သို့) SMS သို့ ပို့ပေးသော 6 လုံးကုဒ်ကို ထပ်ထည့်ရမည် (အကောင့် တိုင်း မဟုတ် — ဤအချက်များသာ)။ 🏪 ကုမ္ပဏီ/အကျိုးဆောင် (agent) နှင့် ဝယ်သူ/ငှားသူ (customer) အကောင့်များ — OTP လုံးဝ မမေးပါ (website မှ ဝင်သည်)။ 🛡️ Admin/Manager/Staff/Viewer — **စကားဝှက်ဖြင့်သာ မဝင်နိုင်ပါ** · code ပို့နိုင်သော လမ်း (Email · SMS · Telegram · Authenticator) မရှိပါက 403 ဖြင့် ပိတ်ပါမည် (စကားဝှက်သာလျှင် ဝင်ခွင့် မပေးပါ) — ထို့ကြောင့် အီးမေးလ်/SMS ကို အရင် ဖွင့်ပြီး email/ဖုန်း ပြည့်ပေးထားရန် လိုအပ်ပါသည်။ ⚠️ အရေးကြီးဝင်မှု — SMTP/SMS ချိတ်ဆက်ပျက်သွားလျှင် 🛡️ Trusted IP (အောက်တွင်) သာ emergency အဖြစ် အလုပ်လုပ်ပါမည် · အရေးေပါ် ပြန်ပိတ်ရန် (server ထဲမှ) npm run otp:off')}</div>
            <OtpChannelWarning enabled={form.otp_enabled === '1'} />
          </div>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
              <input type="checkbox" checked={form.register_otp_enabled === '1'} onChange={(e) => set('register_otp_enabled', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
              <b>{t('📝 အကောင့်အသစ်ဖွင့်ချိန် OTP (Email Code)')}</b>
            </label>
            <div className="hint" style={{ marginTop: 6 }}>{t('ဖွင့်ထားပါက — အကောင့်အသစ် **၂ မျိုးလုံး** (ကုမ္ပဏီ/အကျိုးဆောင် · ဝယ်သူ/ငှားသူ) ဖွင့်လိုက်လျှင် SMS (သို့) email သို့ ပို့ပေးသော 6 လုံးကုဒ် အတည်ပြုပြီးမှသာ session ရမည်။ ⚠️ code ပို့ရန် နည်းလမ်း (SMS/Email) မရှိလျှင် အကောင့်ဖွင့်ခွင့် လုံးဝ မပြုတော့ပါ — အီးမေးလ်/SMS ဆက်တင် အရင် ဖွင့်ထားရန် လိုသည် (မဟုတ်လျှင် ဖုန်းသီးသန့် အကောင့်ဖွင့်သူများ ငြင်းခံရမည်)')}</div>
            <RegisterOtpWarning enabled={form.register_otp_enabled === '1'} />
          </div>
          {form.otp_enabled === '1' && (
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>🤖 Telegram Bot Name (optional — OTP ပို့ရန်)</label>
              <input className="input" value={form.telegram_bot_name || ''} onChange={(e) => set('telegram_bot_name', e.target.value)} placeholder="@YourBotName" style={{ maxWidth: 300 }} />
              <div className="hint">{t('Telegram Bot @username — ဝန်ထမ်းများကို Telegram ဖြင့် OTP code ပို့ရန် Bot token ကို အောက်က "💬 Telegram အသိပေးချက်" အပိုင်းတွင် ထည့်ပါ (tg_token) — ထိုအခါ webhook ကို အလိုအလျောက် မှတ်ပုံတင်ပေးသည်')}</div>

            </div>
          )}
          {form.otp_enabled === '1' && (
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                <input type="checkbox" checked={form.otp_sms_enabled === '1'} onChange={(e) => set('otp_sms_enabled', e.target.checked ? '1' : '0')} style={{ width: 17, height: 17, accentColor: 'var(--brand)' }} />
                <b>{t('📱 OTP via SMS (ဖုန်းနံပါတ်)')}</b>
              </label>
              <div className="hint" style={{ marginTop: 6 }}>{t('ဖွင့်ထားပါက — user ၏ 2FA က sms ရွေးထားလျှင် login OTP ကို SMS ဖြင့် ပို့သည် · register OTP ဖွင့်ထားလျှင်လည်း SMS သို့ ပို့သည်။ Provider ချိတ်ရန် server .env တွင် SMS_HTTP_URL (+ SMS_API_KEY · SMS_SENDER) — မချိတ်ရသေး dev/test အတွက် SMS_DEV_CONSOLE=1 ထားလျှင် code ကို server log တွင် ပြသည်။ အသေးစိတ် — docs/PHONE-OTP-PLAN.md')}</div>
              <SmsProviderBadge />
            </div>
          )}
          {/* 🛡️ Trusted login IP — OTP ပို့မှု fail အခါ admin lockout မဖြစ်စေရန် */}
          {form.otp_enabled === '1' && (
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>🛡️ {t('Trusted IP (OTP မပို့နိုင်သောအခါ အရေးကြီးဝင်ခွင့်ပြုသည့် network)')}</label>
              <input className="input" value={form.login_trusted_ips || ''} onChange={(e) => set('login_trusted_ips', e.target.value)} placeholder="192.168.1.50, 192.168.1.0/24" />
              <div className="hint">{t('ဗလာထားထားလျှင် ပိတ်ပါမည် (ပုံမှန်)။ ဤ IP/CIDR များမှ လာသည့် request တွေတွင်သာ OTP ပို့မှု မအောင်မြင်သည့်အခါ (Gmail App Password မှန်မမှန် · SMS credit ကုန်) စကားဝှက်ဖြင့် ဝင်နိုင်ပါမည် — အခြား IP များအတွက် OTP အကာအကွယ် ဆက်လက်ရှိပါမယ်။ ပုံစံ — `192.168.1.50` (တစ်ခုတည်း) · `192.168.1.0/24` (အတုန်း) · `127.0.0.1` · `*` (အားလုံး — ⚠️ မသုံးပါနှင့်)။')}</div>
            </div>
          )}
        </div>
        {/* 💾 သိမ်းရန် — ဤ tab တစ်ခုတည်းသော ပြောင်းလဲမှုများကို သိမ်းမည် (password မမေး — Theme tab နည်းတူ) */}
        <div className="card card-pad" style={{ border: '1px dashed var(--border-2)', background: 'var(--surface-2)', marginTop: 12 }}>
          <div className="row" style={{ gap: 10, justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div className="text-sm muted">{t('လုံခြုံရေး ဆက်တင်များ ပြောင်းလဲပြီး အောက်ပါ ခလုတ်ကို မမနှိပ်မီ မသက်ရောက်ပါ')}</div>
            <button className="btn btn-primary" onClick={() => save({ skipGuard: true })}>{t('💾 လုံခြုံရေး ဆက်တင်များ သိမ်းမည်')}</button>
          </div>
        </div>
      </div>
    </section>
  );
}

function SmsProviderBadge() {
  const { t } = useLang();
  const [ready, setReady] = useState(null);
  useEffect(() => {
    let alive = true;
    api.get('/api/admin/otp-channel-audit')
      .then((d) => { if (alive) setReady(Boolean(d?.channels?.sms)); })
      .catch(() => { if (alive) setReady(null); });
    return () => { alive = false; };
  }, []);
  if (ready === null) return null;
  return ready ? (
    <div className="hint" style={{ marginTop: 6, color: '#15803d', fontWeight: 600 }}>
      ✅ {t('SMS provider ချိတ်ပြီး — code ပို့နိုင်ပါသည်')}
    </div>
  ) : (
    <div className="hint" style={{ marginTop: 6, color: '#b45309', fontWeight: 600 }}>
      ⚠️ {t('SMS provider မချိတ်သေး — checkbox ဖွင့်ထားလည်း code မပို့နိုင်ပါ (email သို့ ပြန်သွားမည်)')}
      <br />{t('ချိတ်ရန် — server/.env တွင် SMS_HTTP_URL (+ SMS_API_KEY · SMS_SENDER) သတ်မှတ်ပါ · အသေးစိတ် docs/PHONE-OTP-PLAN.md')}
    </div>
  );
}

/* ---------------- Brand (Logo & Company) / Settings (Units & Dropdowns) ---------------- */
// BrandTab နဲ့ SettingsTab နှစ်ခုလုံး အတူတူ form/actions ကို သုံးကြသည်
// ⚠️ OTP မရနိုင်သော အကောင့်များ — Admin သတိပေးချက်
// otp_enabled ဖွင့်ထားချိန်တွင် code ပို့စရာ လမ်း မရှိသော အကောင့်များသည် OTP မမေးဘဲ (စကားဝှက်ဖြင့်သာ) ဝင်ခွင့်ရသည် —
// ဒါကို ဖုံးထားမနေဘဲ ဤနေရာတွင် စာရင်းနှင့်တကွ ပြသည် (မူလက user ဘက်တွင် 400 dead-end error ဖြင့်သာ သိနိုင်ခဲ့သည်)
function OtpChannelWarning({ enabled }) {
  const { t } = useLang();
  const [info, setInfo] = useState(null);
  const [showList, setShowList] = useState(false);
  useEffect(() => {
    if (!enabled) { setInfo(null); return; }
    let alive = true;
    api.get('/api/admin/otp-channel-audit')
      .then((d) => { if (alive) setInfo(d); })
      .catch(() => { if (alive) setInfo(null); });
    return () => { alive = false; };
  }, [enabled]);
  if (!enabled || !info || !info.at_risk_count) return null;
  const ch = info.channels || {};
  const noChannel = (info.at_risk || []).filter((u) => u.skip_reason === 'no_delivery_channel');
  const roleExempt = (info.at_risk || []).filter((u) => String(u.skip_reason).startsWith('role:'));
  return (
    <div style={{ gridColumn: '1 / -1', marginTop: 10, background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d', borderRadius: 10, padding: '10px 14px' }}>
      <b>⚠️ {t('OTP ပို့နိုင်သော လမ်း မရှသော အကောင့်')} — {info.at_risk_count} {t('ခု')}</b>
      <div className="hint" style={{ marginTop: 6, color: 'inherit' }}>
        {t('လမ်းကြောင်း အခြေအနေ')}: Email {ch.email ? '✅' : '✕'} · SMS {ch.sms ? '✅' : '✕'} · Telegram {ch.telegram ? '✅' : '✕'}
        {' · '}
        {noChannel.length > 0 && <>{t('code ပို့နိုင်သော လမ်း မရှိသော အကောင့်')} <b>{noChannel.length}</b>{t(' ခု — ဝင်ခွင့် မရှိပါ (စကားဝှက်ဖြင့်သာလည်း ၄၀၃) — email/ဖုန်း ထည့်ပေးပါ (သို့) Email/SMS ဆက်တင် ဖွင့်ပါ')}</>}
        {noChannel.length > 0 && roleExempt.length > 0 && ' · '}
        {roleExempt.length > 0 && <>{t('ကုမ္ပဏီ/အကျိုးဆောင် + ဝယ်သူ/ငှားသူ')} <b>{roleExempt.length}</b>{t(' ခု — ရည်ရွယ်ချက်အတိုင်း OTP မမေးသည်')}</>}
      </div>
      <button className="btn btn-outline" style={{ marginTop: 8 }} onClick={() => setShowList((v) => !v)}>
        {showList ? t('စာရင်း ပိတ်မည်') : t('စာရင်း ကြည့်မည်')}
      </button>
      {/* 🔧 contrast fix — table-wrap က dark mode မှာ var(--surface) (အမှောင်) ဖြစ်ပေမယ့် parent box ၏
          brown (#92400e) text inherit ဖြစ်၍ မဖတ်ရ — table area ကို theme text color ဖြင့် ဖတ်နိုင်အောင် သတ်မှတ် */}
      {showList && (
        <div className="table-wrap" style={{ marginTop: 10, maxHeight: 260, overflow: 'auto', color: 'var(--text)' }}>
          <table className="table">
            <thead>
              <tr><th>{t('အမည်')}</th><th>{t('အမျိုးအစား')}</th><th>Email / {t('ဖုန်း')}</th><th>{t('အကြောင်းရင်း')}</th></tr>
            </thead>
            <tbody>
              {info.at_risk.map((u) => (
                <tr key={u.id}>
                  <td>{u.full_name || u.username}<div className="text-xs muted">{u.username}</div></td>
                  <td><span className="badge" style={{ background: 'var(--surface-2)' }}>{u.role}</span></td>
                  <td className="text-xs">{u.email || '—'}<br />{u.phone || '—'}</td>
                  <td className="text-xs">{u.skip_reason === 'no_delivery_channel' ? t('ဝင်ခွင့် မရှိပါ — code ပို့နိုင်သော လမ်း မရှိပါ') : t('role အရ OTP မမေးပါ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// 📝 Signup OTP (register_otp_enabled) — Admin သတိပေးချက်
// ဖွင့်ထားပြီး code ပို့နိုင်သော လမ်း (Email/SMS) မရှိလျှင် အကောင့်အသစ် ဖွင့်ခြင်းကို fail-closed ပိတ်ထားသည် —
// deploy လုပ်ပြီးချင်း ထိုအခြေအနေကို checkbox အောက်တွင် ချက်ချင်း မြင်ရန်
function RegisterOtpWarning({ enabled }) {
  const { t } = useLang();
  const [info, setInfo] = useState(null);
  useEffect(() => {
    if (!enabled) { setInfo(null); return; }
    let alive = true;
    api.get('/api/admin/otp-channel-audit')
      .then((d) => { if (alive) setInfo(d); })
      .catch(() => { if (alive) setInfo(null); });
    return () => { alive = false; };
  }, [enabled]);
  if (!enabled || !info) return null;
  const ch = info.channels || {};
  // Email လမ်း ရှိလျှင် code ပို့နိုင်သည် (registrant က email ထည့်ရန် လိုသည်) · SMS လမ်း ရှိလျှင် ဖုန်းဖြင့် ရ
  const ok = Boolean(ch.email || ch.sms);
  return (
    <div style={{ marginTop: 8, background: ok ? '#ecfdf5' : '#fef2f2', color: ok ? '#065f46' : '#991b1b', border: `1px solid ${ok ? '#a7f3d0' : '#fecaca'}`, borderRadius: 10, padding: '8px 12px', fontSize: 13 }}>
      {ok ? (
        <>✅ {t('OTP ဖွင့်ထားသည် — code ပို့နိုင်သော လမ်း')}: Email {ch.email ? '✅' : '✕'} · SMS {ch.sms ? '✅' : '✕'}</>
      ) : (
        <>
          <b>⚠️ {t('code ပို့နိုင်သော လမ်း မရှိပါ — အကောင့်အသစ် ဖွင့်ခြင်း ရပ်တန့်နေမည်')}</b>
          <div style={{ marginTop: 4 }}>{t('Email (SMTP/Mail API) သို့မဟုတ် SMS ဆက်တင် အရင် ဖွင့်ပါ — မဟုတ်လျှင် အကောင့်ဖွင့်သူများ ငြင်းခံရမည်')}</div>
        </>
      )}
    </div>
  );
}
