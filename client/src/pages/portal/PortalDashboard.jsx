import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtMoney, timeAgoShort, thumbUrl } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { EmptyState } from '../../components/EmptyState.jsx';
// 📊 ကိုယ့်စာရင်း ဇယားများ (views · leads · လအလိုက် + MoM %) — agent-scoped data သာ
import PortalCharts from '../../components/portal/PortalCharts.jsx';

export default function PortalDashboard() {
  const { t } = useLang();
  const [me, setMe] = useState(null);
  const [recent, setRecent] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [m, list, a] = await Promise.all([
          api.get('/api/agent/me'),
          api.get('/api/agent/properties?per_page=5'),
          // 📊 ဇယားများ — မရှိလျှင် dashboard ကို မထိခိုက်စေရ
          api.get('/api/agent/stats/analytics?months=12').catch(() => null),
        ]);
        setMe(m);
        setRecent(list.items || []);
        setAnalytics(a);
      } catch (e) { console.error(e); }
      finally { setLoading(false); }
    })();
  }, []);

  if (loading) return <PageSkeleton variant="dashboard" />;

  const s = me?.stats || {};
  const cards = [
    { label: t('စုစုပေါင်း စာရင်း'), value: s.total ?? 0, icon: '🏠', to: '/portal/properties' },
    { label: t('ဖွင့်ထားသော စာရင်း'), value: s.active ?? 0, icon: '✅', to: '/portal/properties' },
    { label: t('ရောင်းပြီး/ငှားပြီး'), value: s.sold ?? 0, icon: '🔑', to: '/portal/properties' },
    { label: t('စုစုပေါင်း ကြည့်ရှုမှု'), value: s.views ?? 0, icon: '👁️', to: '/portal/properties' },
    { label: t('အသစ် မေးမြန်းချက်'), value: s.new_inquiries ?? 0, icon: '📩', to: '/portal/inquiries' },
  ];
  // 💳 Lead unlock credit — Free agent များ lead ဖွင့်ရန် (0 ဆိုလျှင်လည်း ပြ — top-up လိုကြောင်း သိရန်)
  const hasCredit = me && (me.credit_balance ?? 0) > 0 && !me.direct_contact;

  return (
    <div>
      <div className="row-between mb-4">
        <h2>{t('📊 Dashboard')}</h2>
        <Link to="/portal/properties/new" className="btn btn-primary">➕ {t('စာရင်းအသစ် တင်ရန်')}</Link>
      </div>

      <div className="grid grid-4 mb-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        {cards.map((c) => (
          <Link key={t(c.label)} to={c.to} className="stat-card" style={{ textDecoration: 'none' }}>
            <div className="stat-icon">{c.icon}</div>
            <div className="stat-value">{c.value}</div>
            <div className="stat-label">{t(c.label)}</div>
          </Link>
        ))}
      </div>

      {hasCredit && (
        <div className="chart-card mb-4" style={{ borderColor: '#10b981', background: '#ecfdf5' }}>
          <div className="row-between">
            <div className="card-title">🪙 {t('Credit လက်ကျန်')}: {me.credit_balance} — <Link to="/portal/inquiries">🧲 {t('Leads (unlock)')}</Link></div>
            <span className="muted text-sm">{t('ကိုယ့်စာရင်းများပေါ်က မေးမြန်းချက်များ — unlock လုပ်မှ ဖုန်း/အီးမေးလ် ပြမည်')}</span>
          </div>
        </div>
      )}

      {me && (
        <div className="chart-card mb-4" style={{ borderColor: 'var(--success, #16a34a)', background: 'var(--success-50, #f0fdf4)' }}>
          <div className="row-between">
            <div className="card-title">🎫 {t('စာရင်းတင်ခြင်း')}: {Number.isFinite(me?.plan?.listing_limit) ? `${t('Free plan')} — ${t('အများဆုံး')} ${me.plan.listing_limit} ${t('ခု')}` : t('လုံးဝ အခမဲ့ — အကန့်အသတ်မဲ့')}</div>
            <span className="muted text-sm">{t('စုစုပေါင်း စာရင်း')}: {s.total ?? 0}</span>
          </div>
        </div>
      )}

      <PortalCharts data={analytics} months={12} />

      <div className="chart-card mb-4">
        <div className="row-between mb-2">
          <div className="card-title">{t('နောက်ဆုံး စာရင်းများ')}</div>
          <Link to="/portal/properties" className="btn-link">{t('အားလုံးကြည့်ရန် →')}</Link>
        </div>
        {recent.length === 0 ? (
          <EmptyState
            compact
            icon="🏠"
            title={t('စာရင်း မရှိသေးပါ')}
            hint={t('ပထမဆုံး စာရင်းတင်ရန် ခလုတ်ကို နှိပ်ပါ')}
            action={<Link to="/portal/properties/new" className="btn btn-primary">➕ {t('စာရင်းအသစ် တင်ရန်')}</Link>}
          />
        ) : (
          <table className="table">
            <thead>
              <tr><th>{t('ပုံ')}</th><th>{t('ခေါင်းစဉ်')}</th><th>{t('ဈေး')}</th><th>{t('နေရာ')}</th><th>{t('အခြေအနေ')}</th><th>{t('အချိန်')}</th></tr>
            </thead>
            <tbody>
              {recent.map((p) => (
                <tr key={p.id}>
                  <td>{p.photos?.[0] ? <img src={thumbUrl(p.photos[0])} alt="" style={{ width: 48, height: 36, objectFit: 'cover', borderRadius: 6 }} /> : <span className="muted">—</span>}</td>
                  <td><Link to={`/portal/properties/${p.id}/edit`}>{p.title}</Link><div className="muted" style={{ fontSize: 12 }}>{p.code}</div></td>
                  <td>{fmtMoney(p.price, p.currency)}</td>
                  <td>{[p.region, p.township].filter(Boolean).join('၊ ') || '—'}</td>
                  <td><span className={`badge ${p.is_active ? 'badge-ok' : 'badge-muted'}`}>{p.is_active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}</span></td>
                  <td className="muted">{timeAgoShort(p.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
