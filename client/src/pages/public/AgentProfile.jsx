import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, fmtMoney, thumbUrl, timeAgoShort } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import PropCard from '../../components/PropCard.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/EmptyState.jsx';

// 🏪 Public Agent Profile — Public Marketplace ရှိ ပြင်ပ အကျိုးဆောင်/ကုမ္ပဏီ စာမျက်နှာ
export default function AgentProfile() {
  const { id } = useParams();
  const { t, lang } = useLang();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/api/public/agents/${id}`)
      .then(setData)
      .catch((e) => setError(e.message || 'Not found'));
    // 🌐 lang — agent/နေရာ စာသား (DB ဘာသာပြန်) ပါ ပြန်ဆွဲ
  }, [id, lang]);

  if (error) return (
    <div className="site-container" style={{ padding: '40px 16px' }}>
      <ErrorState message={error} onRetry={() => window.location.reload()} retryLabel={t('ပြန်ကြိုးစားရန်')}>
        <Link to="/" className="btn btn-primary">{t('← ပင်မစာမျက်နှာ')}</Link>
      </ErrorState>
    </div>
  );
  if (!data) return <PageSkeleton variant="detail" />;

  const a = data.agent;
  return (
    <div className="site-container" style={{ padding: '24px 16px' }}>
      <div className="agent-profile-card">
        <div className="agent-profile-head">
          <div className="agent-avatar">
            {a.avatar ? <img src={a.avatar} alt={a.full_name} /> : <span>{String(a.full_name || 'A').charAt(0).toUpperCase()}</span>}
          </div>
          <div>
            <h2 style={{ margin: 0 }}>{a.full_name} {a.agent_verified && <span title="Verified" style={{ color: '#1d4ed8' }}>✔️</span>}</h2>
            {a.agency_name && <div className="muted">{a.agency_name}</div>}
            <div className="row" style={{ gap: 14, marginTop: 8, flexWrap: 'wrap' }}>
              {a.direct_contact ? (
                <>
                  {a.phone && <span className="muted">📞 {a.phone}</span>}
                  {a.email && <span className="muted">✉️ {a.email}</span>}
                </>
              ) : (
                <span className="muted">🛡️ {t('ဆက်သွယ်ရန် — UMTK မှတဆင့်')}</span>
              )}
              <span className="muted">🏠 {data.listings.length} {t('စာရင်း')}</span>
            </div>
          </div>
        </div>
        {data.testimonials?.length > 0 && (
          <div className="mt-3">
            <b>{t('ဖောက်သည် ချီးကျူးစာများ')}</b>
            {data.testimonials.slice(0, 3).map((tm) => (
              <div key={tm.id} className="muted text-sm mt-1">⭐ {tm.content} — <i>{tm.name}</i></div>
            ))}
          </div>
        )}
      </div>

      <h3 className="mt-4 mb-2">🏠 {t('ဤအကျိုးဆောင်၏ စာရင်းများ')} ({data.listings.length})</h3>
      {data.listings.length === 0 ? (
        <EmptyState compact icon="🏠" title={t('စာရင်း မရှိသေးပါ')} hint={t('မကြာမီ ထပ်ထည့်ပါမည်')} />
      ) : (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 16 }}>
          {data.listings.map((p) => <PropCard key={p.id} p={p} />)}
        </div>
      )}
    </div>
  );
}
