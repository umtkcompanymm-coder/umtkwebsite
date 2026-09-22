import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { api, timeAgoShort } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { EmptyState } from '../../components/EmptyState.jsx';
import { labelMap } from '../../components/Labels.jsx';

// ဖတ်ချိန်တွင် T() ဖြင့် ဘာသာပြန်မည် (labels.jsx ထဲက Proxy နည်းတူ)
const STATUS_LABELS = labelMap({ new: '🆕 အသစ်', contacted: '📞 ဆက်သွယ်ပြီး', closed: '✅ ပိတ်ပြီး' });

export default function PortalInquiries() {
  const { t } = useLang();
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try { const r = await api.get('/api/agent/inquiries'); setItems(r.items || []); }
    catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const setStatus = async (inq, status) => {
    try {
      await api.patch(`/api/agent/inquiries/${inq.id}`, { status });
      toast(t('အခြေအနေ ပြောင်းပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  if (loading) return <PageSkeleton variant="table" />;

  return (
    <div>
      <div className="row-between mb-4">
        <h2>📩 {t('မေးမြန်းချက်များ')} <span className="muted text-sm">({items.filter((i) => i.status === 'new').length} {t('အသစ်')})</span></h2>
      </div>

      {items.length === 0 ? (
        <div className="chart-card"><EmptyState compact icon="📬" title={t('မေးမြန်းချက် မရှိသေးပါ')} hint={t('website ပေါ်မှ သင့်စာရင်းအတွက် မေးမြန်းလာသည့်အခါ ဤနေရာတွင် ပေါ်ပါမည်')} /></div>
      ) : (
        <div className="chart-card">
          {items.map((i) => (
            <div key={i.id} className="row-between" style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)', gap: 12, alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span className="badge badge-new">{STATUS_LABELS[i.status] || i.status}</span>
                  <b>{i.name}</b>
                  <span className="muted text-sm">{i.phone}{i.email ? ` · ${i.email}` : ''}</span>
                  <span className="muted text-xs">{timeAgoShort(i.created_at)}</span>
                </div>
                <div className="muted text-sm mt-1">🏠 <Link to={`/portal/properties/${i.property_id}/edit`}>{i.title || i.code}</Link>{i.township ? ` — ${i.township}` : ''}</div>
                {i.message && <div className="mt-1" style={{ fontSize: 13.5, whiteSpace: 'pre-wrap' }}>{i.message}</div>}
              </div>
              <select className="input" style={{ width: 150 }} value={i.status} onChange={(e) => setStatus(i, e.target.value)}>
                <option value="new">🆕 {t('အသစ်')}</option>
                <option value="contacted">📞 {t('ဆက်သွယ်ပြီး')}</option>
                <option value="closed">✅ {t('ပိတ်ပြီး')}</option>
              </select>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
