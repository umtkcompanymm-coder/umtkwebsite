import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/EmptyState.jsx';

// 🏪 Public Agent Directory — Public Marketplace ရှိ အကျိုးဆောင်/ကုမ္ပဏီ အားလုံး စာရင်း
// (Paid agent ကိုသာ ဖုန်း တိုက်ရိုက် ပြ — Free agent ကို Company မှတဆင့် ဆက်သွယ်ရသည်)
export default function AgentsDirectory() {
  const { t } = useLang();
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    setError('');
    api.get('/api/public/agents')
      .then((r) => setItems(r.items || []))
      .catch((e) => setError(e.message || 'Error'));
  }, [tick]);

  const retry = useCallback(() => { setItems(null); setTick((n) => n + 1); }, []);

  if (error) return (
    <div className="site-container" style={{ padding: '40px 16px' }}>
      <ErrorState message={error} onRetry={retry} retryLabel={t('ပြန်ကြိုးစားရန်')} />
    </div>
  );
  if (!items) return <PageSkeleton variant="detail" />;

  return (
    <div className="site-container" style={{ padding: '24px 16px' }}>
      <h2 style={{ margin: 0 }}>🏪 {t('အကျိုးဆောင်များ')}</h2>
      <p className="muted text-sm" style={{ marginTop: 6 }}>
        {t('ပြင်ပ Company/Agency/Agent များ — ⭐ Paid အကျိုးဆောင်ကို ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်သည်')}
      </p>

      {items.length === 0 ? (
        <EmptyState compact icon="🏪" title={t('အကျိုးဆောင် မရှိသေးပါ')} hint={t('မကြာမီ ထပ်ထည့်ပါမည်')} />
      ) : (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 16, marginTop: 18 }}>
          {items.map((a) => (
            <Link key={a.id} to={`/agent/${a.id}`} className="agent-profile-card" style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
              <div className="agent-profile-head" style={{ alignItems: 'center' }}>
                <div className="agent-avatar">
                  {a.avatar ? <img src={a.avatar} alt={a.full_name} /> : <span>{String(a.full_name || 'A').charAt(0).toUpperCase()}</span>}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="bold" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {a.full_name} {a.agent_verified && <span title="Verified" style={{ color: '#1d4ed8' }}>✔️</span>}
                  </div>
                  {a.agency_name && <div className="muted text-sm" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.agency_name}</div>}
                  <div className="row" style={{ gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                    <span className="badge" style={{ background: 'var(--surface-2)', color: 'var(--text-2)' }}>🏠 {a.listing_count ?? 0} {t('စာရင်း')}</span>
                    {a.plan_paid
                      ? <span className="badge" style={{ background: '#fef3c7', color: '#92400e' }}>⭐ Paid</span>
                      : a.direct_contact
                        ? <span className="badge" style={{ background: '#dcfce7', color: '#166534' }}>✅ {t('တိုက်ရိုက် ဆက်သွယ်နိုင်')}</span>
                        : <span className="badge" style={{ background: '#dbeafe', color: '#1e40af' }}>🏢 {t('UMTK မှတဆင့်')}</span>}
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
