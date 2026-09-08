import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtMoney, thumbUrl, timeAgoShort } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { EmptyState } from '../../components/EmptyState.jsx';

export default function PortalListings() {
  const { t } = useLang();
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [purpose, setPurpose] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ per_page: '50' });
      if (q) params.set('q', q);
      if (status) params.set('status', status);
      if (purpose) params.set('purpose', purpose);
      const r = await api.get(`/api/agent/properties?${params}`);
      setItems(r.items || []);
      setTotal(r.total || 0);
    } catch (e) { toast(e.message, 'error'); }
    finally { setLoading(false); }
  }, [q, status, purpose, toast]);

  useEffect(() => { load(); }, [load]);

  const toggleActive = async (p) => {
    setBusyId(p.id);
    try {
      await api.patch(`/api/agent/properties/${p.id}/active`, { is_active: !p.is_active });
      toast(t('အခြေအနေ ပြောင်းပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusyId(null); }
  };

  const del = async (p) => {
    if (!window.confirm(`${t('ဤစာရင်းကို ဖျက်မလား?')}\n${p.title} (${p.code || ''})`)) return;
    try {
      await api.del(`/api/agent/properties/${p.id}`);
      toast(t('စာရင်း ဖျက်ပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  if (loading && items.length === 0) return <PageSkeleton variant="table" />;

  return (
    <div>
      <div className="row-between mb-4">
        <h2>🏠 {t('ကျွန်ုပ်၏ စာရင်းများ')} <span className="muted text-sm">({total})</span></h2>
        <Link to="/portal/properties/new" className="btn btn-primary">➕ {t('စာရင်းအသစ် တင်ရန်')}</Link>
      </div>

      <div className="row mb-3" style={{ gap: 10, flexWrap: 'wrap' }}>
        <input className="input" style={{ maxWidth: 260 }} placeholder={t('🔍 ရှာရန်…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" style={{ maxWidth: 170 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">{t('အခြေအနေ အားလုံး')}</option>
          <option value="available">{t('ရောင်းရန်/ငှားရန်')}</option>
          <option value="sold">{t('ရောင်းပြီး')}</option>
          <option value="rented">{t('ငှားပြီး')}</option>
          <option value="withdrawn">{t('ရုပ်သိမ်း')}</option>
        </select>
        <select className="input" style={{ maxWidth: 160 }} value={purpose} onChange={(e) => setPurpose(e.target.value)}>
          <option value="">{t('ရည်ရွယ်ချက် အားလုံး')}</option>
          <option value="sale">{t('ရောင်းရန်')}</option>
          <option value="rent">{t('ငှားရန်')}</option>
          <option value="both">{t('နှစ်မျိုးလုံး')}</option>
        </select>
      </div>

      {items.length === 0 ? (
        <div className="chart-card"><EmptyState compact icon="🏠" title={t('စာရင်း မတွေ့ပါ')} hint={t('စစ်ထုတ်မှုများ ပြောင်းကြည့်ပါ')} /></div>
      ) : (
        <div className="chart-card">
          <table className="table">
            <thead>
              <tr>
                <th>{t('ပုံ')}</th>
                <th>{t('ခေါင်းစဉ်')}</th>
                <th>{t('ဈေး')}</th>
                <th>{t('နေရာ')}</th>
                <th>{t('အခြေအနေ')}</th>
                <th>{t('ကြည့်ရှုမှု')}</th>
                <th style={{ textAlign: 'right' }}>{t('လုပ်ဆောင်ချက်')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td>{p.photos?.[0] ? <img src={thumbUrl(p.photos[0])} alt="" style={{ width: 56, height: 40, objectFit: 'cover', borderRadius: 6 }} /> : <span className="muted">—</span>}</td>
                  <td>
                    <Link to={`/portal/properties/${p.id}/edit`} className="bold">{p.title}</Link>
                    <div className="muted text-xs">{p.code} · {t('ပြင်ချိန်')} {timeAgoShort(p.updated_at)}</div>
                    {p.featured && <span className="badge" style={{ background: '#f59e0b', color: '#fff' }}>⭐ {t('ထိပ်တန်း')}</span>}
                  </td>
                  <td>{fmtMoney(p.price, p.currency)}{p.purpose === 'rent' && p.rent_price ? ` / ${fmtMoney(p.rent_price, p.currency)}` : ''}</td>
                  <td>{[p.region, p.township].filter(Boolean).join('၊ ') || '—'}</td>
                  <td>
                    <span className={`badge ${p.is_active ? 'badge-available' : 'badge-inactive'}`}>{p.is_active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}</span>
                    <div className="muted text-xs">{p.status === 'available' ? (p.purpose === 'rent' ? t('ငှားရန်') : t('ရောင်းရန်')) : p.status === 'sold' ? t('ရောင်းပြီး') : p.status === 'rented' ? t('ငှားပြီး') : t('ရုပ်သိမ်း')}</div>
                  </td>
                  <td>{p.views ?? 0}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button className="btn btn-sm btn-outline" disabled={busyId === p.id} onClick={() => toggleActive(p)}>
                      {p.is_active ? t('ပိတ်ရန်') : t('ဖွင့်ရန်')}
                    </button>{' '}
                    <Link to={`/portal/properties/${p.id}/edit`} className="btn btn-sm btn-outline">✏️</Link>{' '}
                    <button className="btn btn-sm btn-outline" style={{ color: 'var(--danger-readable,#dc2626)' }} onClick={() => del(p)}>🗑</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
