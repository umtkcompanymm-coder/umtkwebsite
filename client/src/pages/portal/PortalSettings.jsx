import { useState, useEffect } from 'react';
import { api } from '../../api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';

export default function PortalSettings() {
  const { t } = useLang();
  const { refreshUser } = useAuth();
  const toast = useToast();
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ full_name: '', phone: '', email: '', agency_name: '' });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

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
  return (
    <form onSubmit={save}>
      <h2 className="mb-4">⚙️ {t('ပရိုဖိုင် / ဆက်တင်')}</h2>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <div className="chart-card">
          <div className="card-title mb-2">👤 {t('ပရိုဖိုင် အချက်အလက်')}</div>
          <div className="field"><label>{t('အမည်')}</label><input className="input" value={form.full_name} onChange={set('full_name')} /></div>
          <div className="field"><label>{t('ကုမ္ပဏီ/အေဂျင်စီ အမည်')}</label><input className="input" value={form.agency_name} onChange={set('agency_name')} /></div>
          <div className="field"><label>{t('ဖုန်းနံပါတ်')}</label><input className="input" value={form.phone} onChange={set('phone')} /></div>
          <div className="field"><label>{t('Email')}</label><input className="input" type="email" value={form.email} onChange={set('email')} /></div>
          <button className="btn btn-primary" disabled={busy} type="submit">{busy ? t('သိမ်းနေသည်…') : t('💾 သိမ်းမည်')}</button>
        </div>

        <div className="chart-card">
          <div className="card-title mb-2">💳 {t('အကောင့် အခြေအနေ')}</div>
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('Plan')}</span>
            <b>{me?.paid ? '💰 Paid' : '🆓 Free'}</b>
          </div>
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('စာရင်း အသုံးပြုမှု')}</span>
            <b>{s.total ?? 0} / {me?.paid ? '∞' : (me.user?.listing_limit ?? 5)}</b>
          </div>
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('စုစုပေါင်း ကြည့်ရှုမှု')}</span>
            <b>{s.views ?? 0}</b>
          </div>
          <div className="row-between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
            <span className="muted">{t('အသစ် မေးမြန်းချက်')}</span>
            <b>{s.new_inquiries ?? 0}</b>
          </div>
          <div className="muted text-sm mt-3">
            🆓 Free plan — {t('စာရင်း ၅ ခု အထိ တင်နိုင်သည်')} · 💰 Paid — {t('အကန့်အသတ်မဲ့ + ထိပ်တန်း ကြော်ငြာ နေရာ')}
            <div className="mt-2">{t('အဆင့်မြှင့်ရန် စနစ်စီမံခန့်ခွဲသူကို ဆက်သွယ်ပါ')}</div>
          </div>
        </div>
      </div>
    </form>
  );
}
