import { useState, useEffect, useRef } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
// 📧📞 English-only — email တွင် @ လိုအပ် · မြန်မာဂဏန်း → အင်္ဂလိပ် (lib/contactInput.js)
import { sanitizeEmailInput, sanitizePhoneInput } from '../../lib/contactInput.js';
// 💳 Plan / quota — server /api/agent/me (plan · quota · overrides) မှ display model (pure)
import { planSummary, formatPrice, quotaText } from '../../lib/planQuota.js';

export default function PortalSettings() {
  const { t } = useLang();
  const { refreshUser } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const logoInputRef = useRef(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ full_name: '', phone: '', email: '', agency_name: '' });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  // 📧📞 email/ဖုန်း — ခွင့်မပြုသော စာလုံး ရိုက်/ကူးထည့်လျှင် ချက်ချင်း ဖြုတ် (မြန်မာစာ မရိုက်နိုင်)
  const setContact = (k) => (e) => setForm((f) => ({
    ...f,
    [k]: k === 'email' ? sanitizeEmailInput(e.target.value) : sanitizePhoneInput(e.target.value),
  }));

  useEffect(() => {
    (async () => {
      try {
        const r = await api.get('/api/agent/me');
        setMe(r);
        setForm({ full_name: r.user.full_name || '', phone: r.user.phone || '', email: r.user.email || '', agency_name: r.user.agency_name || '' });
      } catch (e) { toast(e.message, 'error'); }
      finally { setLoading(false); }
    })();
  }, [toast]);

  // 🏪 ကုမ္ပဏီ/အေဂျင်စီ Logo — တင်/ပြောင်း
  const uploadLogo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast(t('ပုံဖိုင် ရွေးပါ'), 'warning'); return; }
    if (file.size > 5 * 1024 * 1024) { toast(t('ဖိုင် ကြီးလွန်းသည် (5MB အထိသာ)'), 'warning'); return; }
    setLogoBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api.post('/api/agent/me/logo', fd);
      setMe((m) => ({ ...m, user: { ...m.user, agency_logo: r.logo } }));
      await refreshUser();
      toast(t('Logo တင်ပြီးပါပြီ'));
    } catch (err) { toast(err.message, 'error'); }
    finally { setLogoBusy(false); if (logoInputRef.current) logoInputRef.current.value = ''; }
  };

  const removeLogo = async () => {
    if (!(await confirm({ title: t('Logo ဖျက်မည်'), message: t('ကုမ္ပဏီ Logo ကို ဖျက်မှာ သေချာပါသလား?'), danger: true, okText: t('ဖျက်မည်') }))) return;
    setLogoBusy(true);
    try {
      await api.del('/api/agent/me/logo');
      setMe((m) => ({ ...m, user: { ...m.user, agency_logo: '' } }));
      await refreshUser();
      toast(t('Logo ဖျက်ပြီးပါပြီ'));
    } catch (err) { toast(err.message, 'error'); }
    finally { setLogoBusy(false); }
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put('/api/agent/me', form);
      toast(t('ပရိုဖိုင် ပြင်ဆင်ပြီးပါပြီ'));
      const r = await api.get('/api/agent/me');
      setMe(r);
      await refreshUser();
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  if (loading) return <PageSkeleton variant="form" />;

  const s = me?.stats || {};
  const mcfg = me?.monetization || { mode: 'free' };
  // 💳 Plan/ကျန်ရှိ — lib/planQuota.js (pure · စမ်းသပ်လွယ် · JSX မှု မရှိ)
  const p = planSummary(me);
  // ✎ = ဤအကောင့်အတွက်သီးသန့် သတ်မှတ်ထားခြင်း (Plan default မဟုတ်)
  const Override = () => (
    <span title={t('✎ သင့်အကောင့်အတွက် သီးသန့် သတ်မှတ်ထားခြင်း (Plan မဟုတ်)')} style={{ color: '#b45309', fontWeight: 700 }}>✎</span>
  );
  // 📊 quota progress bar (0–100% · ကုန်သွားလျှင် အနီ)
  const QuotaBar = ({ q, color }) => (
    <div className="portal-quota-bar" style={{ marginTop: 6 }} aria-hidden="true">
      <div className="portal-quota-fill" style={{ width: `${q.pct}%`, background: q.atLimit ? '#d97706' : (color || 'var(--primary, #14532d)') }} />
    </div>
  );
  const planPaid = me?.user?.plan_tier === 'paid' && (!me?.user?.plan_until || new Date(me.user.plan_until) > new Date());
  const modeLabel =
    mcfg.mode === 'paid' ? t('လစဉ်ကြေးစနစ် (Paid)') :
    mcfg.mode === 'trial' ? `${t('အခမဲ့ကာလ (Free Trial)')}${mcfg.free_until ? ` — ${String(mcfg.free_until).slice(0, 10)} အထိ` : ''}` :
    t('လုံးဝ အခမဲ့ (Totally Free)');
  return (
    <form onSubmit={save}>
      <h2 className="mb-4">⚙️ {t('ပရိုဖိုင် / ဆက်တင်')}</h2>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <div className="chart-card">
          <div className="card-title mb-2">👤 {t('ပရိုဖိုင် အချက်အလက်')}</div>
          <div className="field"><label>{t('အမည်')}</label><input className="input" value={form.full_name} onChange={set('full_name')} /></div>
          <div className="field"><label>{t('ကုမ္ပဏီ/အေဂျင်စီ အမည်')}</label><input className="input" value={form.agency_name} onChange={set('agency_name')} /></div>
          <div className="field"><label>{t('ဖုန်းနံပါတ်')}</label><input className="input" value={form.phone} onChange={setContact('phone')} placeholder="09xxxxxxxxx" /></div>
          <div className="field"><label>{t('Email')}</label><input className="input" type="email" value={form.email} onChange={setContact('email')} placeholder="you@example.com" /></div>
          <button className="btn btn-primary" disabled={busy} type="submit">{busy ? t('သိမ်းနေသည်…') : t('💾 သိမ်းမည်')}</button>

          <div className="field" style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <label>🏪 {t('ကုမ္ပဏီ/အေဂျင်စီ Logo')}</label>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <div style={{
                width: 64, height: 64, borderRadius: 12, flexShrink: 0,
                border: '1px solid var(--border)', background: 'var(--surface, #fff)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
              }}>
                {me?.user?.agency_logo
                  /* ⬛ icon-size system — `width/height: 100%` က သေးသော logo PNG ကို 64px အထိ ဆွဲချဲ့သည်
                     (မှုန်ဝါး)။ `max-*` cap ဖြင့်သာ ကန့်သတ်လျှင် မူရင်း အရွယ်ထက် မကြီးတော့ပါ */
                  ? <img src={me.user.agency_logo} alt="logo" style={{ width: 'auto', height: 'auto', maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
                  : <span style={{ fontSize: 26 }}>🏪</span>}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <input ref={logoInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={uploadLogo} />
                <button type="button" className="btn btn-outline btn-sm" disabled={logoBusy} onClick={() => logoInputRef.current?.click()}>
                  {logoBusy ? '⏳ …' : me?.user?.agency_logo ? `🔁 ${t('ပြောင်းမည်')}` : `📤 ${t('Logo တင်မည်')}`}
                </button>
                {me?.user?.agency_logo && (
                  <button type="button" className="btn btn-outline btn-sm" style={{ color: 'var(--danger-readable, #b91c1c)' }} disabled={logoBusy} onClick={removeLogo}>
                    🗑️ {t('ဖျက်မည်')}
                  </button>
                )}
              </div>
            </div>
            <div className="hint muted text-xs" style={{ marginTop: 6 }}>{t('JPG / PNG / WebP — 5MB အထိ · Website ပေါ်ရှိ သင့်စာရင်းများတွင် ပေါ်လာမည်')}</div>
          </div>
        </div>

        <div className="chart-card">
          <div className="card-title mb-2">💳 {t('အကောင့် အခြေအနေ')}</div>
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('လက်ရှိ ငွေကောက်ခံမှုပုံစံ')}</span>
            <b>{modeLabel}</b>
          </div>
          {/* 🎫 လက်ရှိ Plan · ဈေး · သက်တမ်း — server /api/agent/me (plan + overrides) */}
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('လက်ရှိ Plan')}</span>
            <b>🎫 {p.label}{p.expired ? ` · ${t('ကုန်သွားပါပြီ')}` : ''}</b>
          </div>
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('လစဉ်ကြေး (သင့်အတွက်)')}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <b>💰 {p.priceMonthly > 0 ? `${formatPrice(p.priceMonthly)} ${t('ကျပ်')} / ${t('လ')}` : t('အခမဲ့')}</b>
              {p.priceOverridden && <Override />}
            </span>
          </div>
          {p.planUntil && (
            <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
              <span className="muted">{t('သက်တမ်းအဆုံး')}</span>
              <b style={p.expired ? { color: '#d97706' } : undefined}>📅 {String(p.planUntil).slice(0, 10)}</b>
            </div>
          )}
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်မှု')}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {p.direct.on
                ? <b style={{ color: '#16a34a' }}>✅ {t('ရနိုင်သည်')}</b>
                : <b style={{ color: '#d97706' }}>🛡️ {t('UMTK မှတဆင့်သာ')}</b>}
              {p.direct.overridden && <Override />}
            </span>
          </div>
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('စာရင်းတင်ခြင်း (Plan)')}</span>
            <b>🎫 {p.listing.unlimited ? t('🎫 အခမဲ့ · အကန့်အသတ်မဲ့') : `${t('အများဆုံး')} ${p.listing.limit} ${t('ခု')}`}</b>
          </div>
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('စုစုပေါင်း စာရင်း')}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <b>{s.total ?? 0}{p.listing.unlimited ? ` · ${t('အကန့်အသတ်မဲ့')}` : ` / ${p.listing.limit}`}</b>
              {p.listing.overridden && <Override />}
            </span>
          </div>
          {/* 📊 စာရင်း ကျန်ရှိ — progress bar + ကျန်ရှိနေရာ (server /api/agent/me quota) */}
          {!p.listing.unlimited && !p.listing.blocked && (
            <>
              <QuotaBar q={p.listing} />
              <div className="portal-quota-text" style={p.listing.atLimit ? { color: '#d97706', fontWeight: 700 } : undefined}>
                {p.listing.atLimit
                  ? `⚠️ ${t('ကုန်သွားပါပြီ')}`
                  : `${t('ကျန်ရှိသေး')} ${p.listing.remaining} ${t('ခု')}`}
              </div>
            </>
          )}
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('ထိပ်တန်း (Featured)')}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {p.featured.blocked
                ? <b>⭐ {t('မရ')}</b>
                : <b style={{ color: '#b45309' }}>⭐ {p.featured.unlimited ? t('အကန့်အသတ်မဲ့') : `${t('အများဆုံး')} ${p.featured.limit} ${t('ခု')}`}</b>}
              {p.featured.overridden && <Override />}
            </span>
          </div>
          {/* ⭐ ထိပ်တန်း ကျန်ရှိ */}
          {!p.featured.unlimited && !p.featured.blocked && (
            <>
              <QuotaBar q={p.featured} color="#b45309" />
              <div className="portal-quota-text" style={p.featured.atLimit ? { color: '#d97706', fontWeight: 700 } : undefined}>
                {p.featured.used} / {p.featured.limit} · {p.featured.atLimit
                  ? `⚠️ ${t('ကုန်သွားပါပြီ')}`
                  : `${t('ကျန်ရှိသေး')} ${p.featured.remaining} ${t('ခု')}`}
              </div>
            </>
          )}
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('စုစုပေါင်း ကြည့်ရှုမှု')}</span>
            <b>{s.views ?? 0}</b>
          </div>
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('အသစ် မေးမြန်းချက်')}</span>
            <b>{s.new_inquiries ?? 0}</b>
          </div>
          <div className="muted text-sm mt-3">
            🎫 {p.listing.unlimited
              ? t('စာရင်းတင်ခြင်း လုံးဝ အခမဲ့ — အကန့်အသတ်မဲ့ စာရင်း တင်နိုင်သည်')
              : `${t('စာရင်းတင်ခြင်း — လက်ရှိ Plan အတွက် တက်ကြွသော စာရင်း အများဆုံး')} ${p.listing.limit} ${t('ခု')}`}
            {mcfg.mode === 'paid' && !planPaid && (
              <div style={{ marginTop: 8 }}>💡 {t('ဖောက်သည်က သင့်ကို တိုက်ရိုက် ဆက်သွယ်နိုင်ရန် — လစဉ်ကြေး plan လိုအပ်ပါသည် (Admin မှ သတ်မှတ်ပေးမည်)')}</div>
            )}
            {mcfg.price_monthly && <div style={{ marginTop: 8 }}>💰 {t('လစဉ်ကြေး')}: {Number(mcfg.price_monthly).toLocaleString()} {t('ကျပ်')}</div>}
            {p.hasOverrides && (
              <div style={{ marginTop: 10, padding: '8px 10px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8 }}>
                ✎ {t('✎ သည်မှာ သင့်အကောင့်အတွက်သီးသန့် သတ်မှတ်ထားခြင်းဖြစ်ပါသည် — Plan ကို ကျော်၍ သင့်အတွက်သာ သက်ရောက်ပါသည်')}
              </div>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
