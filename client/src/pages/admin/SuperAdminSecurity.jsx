// ============================================================
//  🛡️ ဆူပါ အက်ဒမင် — Security (Super Admin → Security tab)
//
//  · IP Ban — လက်ဖြင့် ပိတ်/ဖြုတ် (server: /api/security/ip-bans · lib/ipBans.js)
//  · Security Alert ဆက်တင် — alert email · threshold · cooldown (migration 034/035)
//  · API/Email အခြေအနေ — SMTP ချိတ်ပြီး/မပြီး + စမ်းသပ် အီးမေးလ်
//
//  ⚠️ ဤစာမျက်နှာကို role='superadmin' သာ မြင်ရသည် (server ကပါ requireSuperAdmin
//     ဖြင့် ကာကွယ်ထားသဖြင့် UI ဖျောက်ရုံမဟုတ် — API လည်း 403)။
// ============================================================
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDateTime } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
// 🧭 ဇယား ရှည်လျှင် scroll ဆွဲနိုင်ကြောင်း ညွှန်ပြမှု — ဇယား scroll တိုင်းတွင် ရှိရမည်
// (guard: client/src/lib/tableMoreHintPlacement.test.js)
import TableMoreHint from '../../components/TableMoreHint.jsx';

const EXPIRY_OPTIONS = [
  { value: '', label: 'အမြဲ' },
  { value: '1', label: '၁ နာရီ' },
  { value: '24', label: '၂၄ နာရီ' },
  { value: '168', label: '၇ ရက်' },
  { value: '720', label: '၃၀ ရက်' },
];

const EVENT_LABELS = {
  ip_ban_add: 'IP ပိတ်မှု ထည့်',
  ip_ban_remove: 'IP ပိတ်မှု ဖြုတ်',
  login_fail: 'ဝင်ရောက်မှု မအောင်မြင်',
  brute_force_lock: 'Brute-force လော့ခ်',
  csrf_reject: 'CSRF တောင်းဆိုမှု ငြင်း',
  ip_ban_blocked: 'IP ပိတ်ခံရ',
  login_otp_delivery_failed: 'OTP ပို့မှု မအောင်မြင်',
  login_otp_bypass_trusted_ip: 'OTP ကျော် (Trusted IP)',
  login_otp_blocked: 'OTP မပို့နိုင်သဖြင့် ပိတ်',
  otp_code_reset: 'OTP ကုဒ် ပျက် (၃ ကြိမ် မှား)',
};

export default function SuperAdminSecurity({ embedded = false }) {
  const { t } = useLang();
  const { user } = useAuth();
  const { toast } = useToast();
  const confirm = useConfirm();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ ip: '', note: '', hours: '' });
  const [settings, setSettings] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api.get('/api/security');
      setData(d);
      setSettings(d.settings);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  if (user?.role !== 'superadmin') {
    return (
      <div className="card card-pad">
        <b>🔒 {t('ဆူပါ အက်ဒမင် သာ ဝင်နိုင်ပါသည်')}</b>
        <div className="hint" style={{ marginTop: 6 }}>
          {t('ဤအပိုင်းသည် IP Ban နှင့် security alert ဆက်တင်များအတွက် ဖြစ်သဖြင့် ဆူပါ အက်ဒမင် (Super Admin) အကောင့်ဖြင့်သာ ကြည့်/ပြင်နိုင်သည်')}
        </div>
      </div>
    );
  }

  if (loading || !data || !settings) {
    return <div className="card card-pad">{t('ခေတ္တစောင့်ပါ…')}</div>;
  }

  const set = (k, v) => setSettings((s) => ({ ...s, [k]: v }));

  const addBan = async () => {
    if (!form.ip.trim()) { toast(t('IP လိပ်စာ ထည့်ပါ'), 'warning'); return; }
    if (!(await confirm({
      title: t('IP ပိတ်မည်'),
      message: `${form.ip.trim()} ${t('မှ ဝင်ရောက်မှုအားလုံးကို ပိတ်မှာ သေချာပါသလား?')}`,
      okText: t('ပိတ်မည်'),
      danger: true,
    }))) return;
    try {
      await api.post('/api/security/ip-bans', {
        ip: form.ip.trim(),
        note: form.note,
        expires_in_hours: form.hours || null,
      });
      toast(t('IP ပိတ်ပြီးပါပြီ'));
      setForm({ ip: '', note: '', hours: '' });
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const removeBan = async (ban) => {
    if (!(await confirm({
      title: t('ပိတ်မှု ဖြုတ်မည်'),
      message: `${ban.ip} ${t('အတွက် ပိတ်မှုကို ဖြုတ်မှာ သေချာပါသလား?')}`,
      okText: t('ဖြုတ်မည်'),
      danger: true,
    }))) return;
    try {
      await api.del(`/api/security/ip-bans/${ban.id}`);
      toast(t('ဖျက်ပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const saveSettings = async () => {
    setSaving(true);
    try {
      const r = await api.put('/api/security/settings', settings);
      setSettings(r.settings);
      toast(t('သိမ်းပြီး'));
    } catch (e) { toast(e.message, 'error'); } finally { setSaving(false); }
  };

  const testAlert = async () => {
    try {
      const r = await api.post('/api/security/test-alert', {});
      toast(`${t('ပို့ပြီး')} → ${(r.to || []).join(', ')}`);
    } catch (e) { toast(e.message, 'error'); }
  };

  const bool = (k) => (settings[k] === '1' ? '1' : '0');
  const num = (k) => settings[k] ?? '';

  return (
    <div>
      {/* `embedded` — စနစ် စီမံခန့်ခွဲမှု စာမျက်နှာ၏ tab အဖြစ် ပြချိန် စာမျက်နှာ ခေါင်းစဉ် ထပ်မ ပြရ */}
      {!embedded && (
        <div className="row-between mb-4">
          <div>
            <h1 style={{ marginBottom: 2 }}>{t('လုံခြုံရေး — ဆူပါ အက်ဒမင်')}</h1>
            <div className="muted text-sm">{t('IP Ban · Security alert (API/Email) · လုံခြုံရေး အဖြစ်အပျက်များ — ဆူပါ အက်ဒမင် သီးသန့်')}</div>
          </div>
        </div>
      )}

      {/* ---------- IP Ban ---------- */}
      <section style={{ marginBottom: 18 }}>
        <div className="section-title">
          <span className="s-icon">🚫</span> {t('IP ပိတ်ခြင်း (IP Ban)')}
          <span className="section-sub">{t('ဆူပါ အက်ဒမင် လက်ဖြင့် ပိတ်သည့် IP/CIDR — ပိတ်ခံရသူသည် ဝင်ရောက်မှုအားလုံးတွင် 403 ရမည်')}</span>
        </div>

        <div className="card card-pad">
          <div className="grid grid-2">
            <div className="field">
              <label>{t('IP / Network (CIDR)')}</label>
              <input className="input" value={form.ip} onChange={(e) => setForm({ ...form, ip: e.target.value })} placeholder="203.0.113.9 (သို့) 203.0.113.0/24" />
            </div>
            <div className="field">
              <label>{t('သက်တမ်း')}</label>
              <select className="input" value={form.hours} onChange={(e) => setForm({ ...form, hours: e.target.value })}>
                {EXPIRY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{t(o.label)}</option>)}
              </select>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>{t('မှတ်ချက် (အကြောင်းရင်း)')}</label>
              <input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder={t('ဥပမာ — brute-force ကြိုးစားမှုများ')} />
            </div>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 4 }}>
            <button className="btn btn-danger" onClick={addBan}>🚫 {t('IP ပိတ်မည်')}</button>
            <span className="text-xs muted">{t('မှတ်ချက် — သင်လက်ရှိ အသုံးပြုနေသော IP ကို ပိတ်၍ မရပါ')}</span>
          </div>
        </div>

        <div className="table-wrap" style={{ marginTop: 12 }}>
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr>
                <th>IP / CIDR</th>
                <th>{t('မှတ်ချက်')}</th>
                <th>{t('ပိတ်သည့်သူ')}</th>
                <th>{t('ရက်စွဲ')}</th>
                <th>{t('သက်တမ်း')}</th>
                <th>{t('လုပ်ဆောင်ချက်')}</th>
              </tr></thead>
              <tbody>
                {data.bans.length === 0 && (
                  <tr><td colSpan={6} className="text-sm muted">{t('ပိတ်ထားသော IP မရှိပါ')}</td></tr>
                )}
                {data.bans.map((b) => (
                  <tr key={b.id}>
                    <td className="mono">{b.ip}</td>
                    <td className="text-sm">{b.note || '—'}</td>
                    <td className="text-sm muted">@{b.created_by_name || '—'}</td>
                    <td className="text-sm muted">{b.created_at ? fmtDateTime(b.created_at) : '—'}</td>
                    <td className="text-sm">
                      {b.expires_at
                        ? <span className={b.active ? '' : 'muted'}>{fmtDateTime(b.expires_at)}</span>
                        : <span className="badge badge-admin">{t('အမြဲ')}</span>}
                      {!b.active && <span className="badge badge-closed" style={{ marginLeft: 6 }}>{t('သက်တမ်းကုန်')}</span>}
                    </td>
                    <td>
                      <button className="btn btn-sm btn-outline" onClick={() => removeBan(b)}>{t('ဖြုတ်မည်')}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TableMoreHint />
          </div>
        </div>
      </section>

      {/* ---------- Security alert ဆက်တင် ---------- */}
      <section style={{ marginBottom: 18 }}>
        <div className="section-title">
          <span className="s-icon">🚨</span> {t('Security Alert ဆက်တင်များ')}
          <span className="section-sub">{t('failed login · brute-force lock · CSRF reject များကို အီးမေးလ်/Telegram ဖြင့် အလိုအလျောက် အကြောင်းကြားမှု (auto)')}</span>
        </div>
        <div className="card card-pad">
          <div className="grid grid-2">
            <div className="field">
              <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                <input type="checkbox" className="checkbox" checked={bool('security_alert_enabled') === '1'} onChange={(e) => set('security_alert_enabled', e.target.checked ? '1' : '0')} />
                <b>{t('Security alert အကြောင်းကြားချက် ဖွင့်ရန်')}</b>
              </label>
            </div>
            <div className="field">
              <label className="row" style={{ gap: 8, cursor: 'pointer', alignItems: 'center' }}>
                <input type="checkbox" className="checkbox" checked={bool('security_alert_ignore_trusted_ips') === '1'} onChange={(e) => set('security_alert_ignore_trusted_ips', e.target.checked ? '1' : '0')} />
                <b>{t('Trusted IP များအတွက် အကြောင်းကြားချက် မပို့ရန်')}</b>
              </label>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>{t('အပို အီးမေးလ် လိပ်စာများ (comma ဖြင့် ခွဲ)')}</label>
              <input className="input" value={settings.security_alert_emails || ''} onChange={(e) => set('security_alert_emails', e.target.value)} placeholder="owner@example.com, security@example.com" />
              <div className="hint">{t('ဆူပါ အက်ဒမင်/အက်ဒမင် အကောင့်များ၏ အီးမေးလ်များအပြင် ဤလိပ်စာများသို့ပါ ပို့မည်')}</div>
            </div>
            <div className="field">
              <label>{t('ရေတွက်သည့် ကာလ (မိနစ်)')}</label>
              <input className="input" type="number" min="1" value={num('security_alert_window_minutes')} onChange={(e) => set('security_alert_window_minutes', e.target.value)} />
            </div>
            <div className="field">
              <label>{t('ထပ်မပို့မီ စောင့်ချိန် (မိနစ်)')}</label>
              <input className="input" type="number" min="1" value={num('security_alert_cooldown_minutes')} onChange={(e) => set('security_alert_cooldown_minutes', e.target.value)} />
            </div>
            <div className="field">
              <label>{t('Failed login အရေအတွက် ကန့်သတ်')}</label>
              <input className="input" type="number" min="1" value={num('security_alert_failed_logins_threshold')} onChange={(e) => set('security_alert_failed_logins_threshold', e.target.value)} />
            </div>
            <div className="field">
              <label>{t('Brute-force lock အရေအတွက် ကန့်သတ်')}</label>
              <input className="input" type="number" min="1" value={num('security_alert_brute_lock_threshold')} onChange={(e) => set('security_alert_brute_lock_threshold', e.target.value)} />
            </div>
            <div className="field">
              <label>{t('CSRF reject အရေအတွက် ကန့်သတ်')}</label>
              <input className="input" type="number" min="1" value={num('security_alert_csrf_reject_threshold')} onChange={(e) => set('security_alert_csrf_reject_threshold', e.target.value)} />
            </div>
            <div className="field">
              <label>{t('Email / API အခြေအနေ')}</label>
              <div className="text-sm">
                {data.email.smtp_ready
                  ? <span className="badge badge-available">{t('ချိတ်ဆက်ပြီး')} — {data.email.provider}</span>
                  : <span className="badge badge-cancelled">{t('မချိတ်ဆက်ရသေး')}</span>}
              </div>
              <div className="hint">{t('အီးမေးလ် ဆက်တင် (SMTP / Mail API) ကို စနစ် ဆက်တင်များ → Email တွင် ချိတ်ပါ — ချိတ်မထားလျှင် alert သည် Telegram ဖြင့်သာ ပို့မည်')}</div>
            </div>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={saveSettings} disabled={saving}>💾 {t('သိမ်းမည်')}</button>
            <button className="btn btn-outline" onClick={testAlert}>📧 {t('စမ်းသပ် အီးမေးလ် ပို့မည်')}</button>
          </div>
        </div>
      </section>

      {/* ---------- နောက်ဆုံး security အဖြစ်အပျက်များ ---------- */}
      <section>
        <div className="section-title">
          <span className="s-icon">🧾</span> {t('နောက်ဆုံး Security အဖြစ်အပျက်များ')}
          <span className="section-sub">{t('မှတ်တမ်းများ → Activity Log တွင် အပြည့်အစုံ ကြည့်နိုင်သည်')}</span>
        </div>
        <div className="card card-pad">
          {data.recent.length === 0
            ? <div className="text-sm muted">{t('မှတ်တမ်း မရှိသေးပါ')}</div>
            : (
              <div className="col" style={{ gap: 8 }}>
                {data.recent.map((r) => (
                  <div key={r.id} className="row-between" style={{ gap: 10, borderBottom: '1px solid var(--border-2)', paddingBottom: 6 }}>
                    <div className="col" style={{ gap: 2 }}>
                      <span className="text-sm bold">{t(EVENT_LABELS[r.action] || r.action)}</span>
                      {/* 🌐 IP — ဤနေရာတွင် ပြသည် (`::1` = localhost မှ ဝင်ခဲ့ခြင်း · proxy နောက်တွင် မှန်ကန်ရန် TRUST_PROXY လိုသည်) */}
                      <span className="text-xs muted mono">IP: {r.ip || '—'}{r.identifier ? ` · ${r.identifier}` : ''}</span>
                    </div>
                    <span className="text-xs muted">{r.created_at ? fmtDateTime(r.created_at) : ''}</span>
                  </div>
                ))}
              </div>
            )}
        </div>
      </section>
    </div>
  );
}
