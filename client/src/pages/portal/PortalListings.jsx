import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtMoney, thumbUrl, timeAgoShort } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import DeletePropertyModal from '../../components/DeletePropertyModal.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/EmptyState.jsx';
import Pagination from '../../components/Pagination.jsx';
import { IconHome, IconPlus, IconAlert, IconCard, IconStar, IconEdit, IconTrash } from '../../components/Icons.jsx';

export default function PortalListings() {
  const { t } = useLang();
  const { toast } = useToast();
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [status, setStatus] = useState('');
  const [purpose, setPurpose] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const PER_PAGE = 20;
  // 🔍 ရှာရန် — 300ms debounce (စာလုံးတိုင်း API မခေါ်ရ · IME-safe)
  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(id);
  }, [q]);
  // စစ်ထုတ်ချက် ပြောင်းလျှင် ပထမ စာမျက်နှာသို့ ပြန်သွားရန်
  useEffect(() => { setPage(1); }, [debouncedQ, status, purpose]);
  const [busyId, setBusyId] = useState(null);
  const [featUntil, setFeatUntil] = useState({}); // စာရင်းတစ်ခုချင်းစီအတွက် ထိပ်တန်း နောက်ဆုံးရက် ရွေးချယ်မှု (YYYY-MM-DD)
  const minFeatDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10); // မနက်ဖြန် — ယနေ့/အတိတ်ရက် ရွေးမရ
  const defaultFeatDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10); // မူလ — ရက် ၃၀ အကြာ
  // ⏳ ကျန်ရက် countdown — featured_until မှ ယနေ့အထိ (PropCard badge ပုံစံအတိုင်း)
  const featLeft = (until) => {
    const days = Math.max(0, Math.ceil((new Date(until) - new Date()) / 86400000));
    return days === 0 ? t('ယနေ့ ကုန်ဆုံး') : `${days} ${t('ရက် ကျန်')}`;
  };
  // 💳 Quota — /api/agent/me မှ (listing limit enforce နှင့် တူညီသော တွက်ချက်မှု — upgrade CTA ပြရန်)
  const [me, setMe] = useState(null);
  useEffect(() => {
    api.get('/api/agent/me').then(setMe).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ per_page: String(PER_PAGE), page: String(page) });
      if (debouncedQ) params.set('q', debouncedQ);
      if (status) params.set('status', status);
      if (purpose) params.set('purpose', purpose);
      const r = await api.get(`/api/agent/properties?${params}`);
      setItems(r.items || []);
      setTotal(r.total || 0);
      setError('');
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [page, debouncedQ, status, purpose]);

  useEffect(() => { load(); }, [load]);

  const toggleActive = async (p) => {
    setBusyId(p.id);
    try {
      await api.patch(`/api/agent/properties/${p.id}/active`, { is_active: !p.is_active });
      // 💳 Quota ပြန်ဖတ်ပါ — ပိတ်လိုက်လျှင် atLimit banner → one-left hint သို့ ချက်ချင်း ပြောင်းနိုင်ရန်
      // (မပြင်လျှင် `me` သည် mount အချိန်က used တန်ဖိုးဖြင့်သာ ကျန်နေ၍ hint/banner မပြောင်းလဲ)
      api.get('/api/agent/me').then(setMe).catch(() => {});
      toast(t('အခြေအနေ ပြောင်းပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusyId(null); }
  };

  // 🗑 ဖျက်ခြင်း — ၂ ဆင့် အတည်ပြုချက် modal (ကိုယ်ပိုင် စကားဝှက်) · အရောင်းအဝယ် မှတ်တမ်း ရှိလျှင် ပိတ်
  const [delTarget, setDelTarget] = useState(null);
  const del = (p) => setDelTarget(p);

  // ⭐ ထိပ်တန်း (Featured) — သတ်မှတ် (ရက်စွဲ / လ / နှစ် — မည်သည့်နေ့အထိမဆို) / ဖြုတ် (null) — server က featured_limit စစ်သည်
  // ⚡ ချက်ချင်း ပြရန် — server ပြန်လာသည့် featured_until ဖြင့် row ကို နေရာတွင်တင် ပြင်သည်
  // (refetch/cache ကို စောင့်စရာ မလို — နှိပ်ချင်းနှင့် ခလုတ်/⭐ badge ချက်ချင်း ပြောင်းသည်)
  const applyFeature = (id, featuredUntil) => {
    const featured = !!featuredUntil && new Date(featuredUntil) > new Date();
    setItems((list) => list.map((x) => (x.id === id ? { ...x, featured, featured_until: featuredUntil } : x)));
  };
  const toggleFeature = async (p, until) => {
    setBusyId(p.id);
    try {
      const featured_until = until === null ? null : (until ?? (featUntil[p.id] || defaultFeatDate));
      const r = await api.post(`/api/agent/properties/${p.id}/feature`, { featured_until });
      applyFeature(p.id, r?.featured_until ?? null);
      if (me) {
        setMe((m) => (m?.quota ? { ...m, quota: { ...m.quota, featured_used: Math.max(0, (m.quota.featured_used ?? 0) + (featured_until === null ? -1 : 1)) } } : m));
      }
      toast(featured_until === null ? t('ထိပ်တန်း ဖြုတ်ပြီးပါပြီ') : t('ထိပ်တန်း သတ်မှတ်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusyId(null); }
  };

  const used = me?.quota?.used ?? 0;
  const listingLimit = Number.isFinite(me?.quota?.limit) ? me.quota.limit : Infinity;
  const atLimit = Number.isFinite(listingLimit) && used >= listingLimit;
  const oneLeft = !atLimit && Number.isFinite(listingLimit) && used === listingLimit - 1;
  // ⭐ Featured quota — Free = 0 (မပါဝင်) · Starter = ၂ ခုအထိ · ⭐ Paid = အကန့်အသတ်မဲ့ (null)
  const featuredLimit = me?.quota?.featured_limit;      // number | null(အကန့်အသတ်မဲ့) | undefined(မသိသေး)
  const featuredUsed = me?.quota?.featured_used ?? 0;
  const canFeature = featuredLimit === undefined ? true : !Number.isFinite(featuredLimit) || featuredLimit > 0;
  const atFeaturedLimit = Number.isFinite(featuredLimit) && featuredUsed >= featuredLimit;

  if (loading && items.length === 0) return <PageSkeleton variant="table" />;

  return (
    <div>
      <div className="row-between mb-4">
        <h2><IconHome /> {t('ကျွန်ုပ်၏ စာရင်းများ')} <span className="muted text-sm">({total})</span></h2>
        <Link to="/portal/properties/new" className="btn btn-primary"><IconPlus /> {t('စာရင်းအသစ် တင်ရန်')}</Link>
      </div>

      {atLimit && (
        <div className="portal-limit-banner" style={{ background: 'var(--warning-50)', color: 'var(--warning-readable)', border: '1px solid var(--warning)', borderRadius: 10, padding: '10px 14px', marginBottom: 12 }}>
          <IconAlert /> {t('စာရင်း အများဆုံး')} {listingLimit} {t('ခု ရောက်နေပါပြီ')} — {t('ထပ်တင်ရန် Paid သို့ အဆင့်မြှင့်ရန် Company ကို ဆက်သွယ်ပါ သို့မဟုတ် စာရင်းဟောင်း ပိတ်/ဖျက်ပါ')}
        </div>
      )}
      {oneLeft && (
        <div className="hint" style={{ marginBottom: 12 }}><IconCard /> {used} / {listingLimit} — {t('စာရင်း ၁ ခုသာ ကျန်ပါသည်')} · {t('ထပ်တင်လိုပါက Company ကို ဆက်သွယ်ပါ')}</div>
      )}
      {/* ⭐ Featured quota — Free = 0 (⭐ ခလုတ်ကို ဖွက်ထားမည် — 403 error မမြင်ရ) · Starter = ၂ ခုအထိ */}
      {!canFeature && (
        <div className="hint" style={{ marginBottom: 12 }}>
          <IconStar /> {t('ထိပ်တန်း (Featured) — လက်ရှိ plan တွင် မပါဝင်ပါ · Paid plan မှာ အကန့်အသတ်မဲ့ ရသည်')}
        </div>
      )}
      {canFeature && atFeaturedLimit && (
        <div className="hint" style={{ marginBottom: 12 }}>
          <IconStar /> {t('ထိပ်တန်း')} {featuredUsed}/{featuredLimit} — {t('အရေအတွက် ပြည့်နေပါပြီ — အခြားစာရင်းတစ်ခုမှ ဖြုတ်ပြီး ပြန်သတ်မှတ်ပါ')}
        </div>
      )}

      <div className="row mb-3" style={{ gap: 10, flexWrap: 'wrap' }}>
        <input className="input" style={{ maxWidth: 260 }} placeholder={t('ရှာရန်…')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('ရှာရန်')} />
        <select className="input" style={{ maxWidth: 170 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('အခြေအနေ အားလုံး')}>
          <option value="">{t('အခြေအနေ အားလုံး')}</option>
          <option value="available">{t('ရောင်းရန်/ငှားရန်')}</option>
          <option value="sold">{t('ရောင်းပြီး')}</option>
          <option value="rented">{t('ငှားပြီး')}</option>
          <option value="withdrawn">{t('ရုပ်သိမ်း')}</option>
        </select>
        <select className="input" style={{ maxWidth: 160 }} value={purpose} onChange={(e) => setPurpose(e.target.value)} aria-label={t('ရည်ရွယ်ချက် အားလုံး')}>
          <option value="">{t('ရည်ရွယ်ချက် အားလုံး')}</option>
          <option value="sale">{t('ရောင်းရန်')}</option>
          <option value="rent">{t('ငှားရန်')}</option>
          <option value="both">{t('နှစ်မျိုးလုံး')}</option>
        </select>
      </div>

      {error && items.length === 0 ? (
        <div className="chart-card"><ErrorState compact message={error} onRetry={load} retryLabel={t('ပြန်ကြိုးစားရန်')} /></div>
      ) : items.length === 0 ? (
        <div className="chart-card"><EmptyState compact icon={<IconHome />} title={t('စာရင်း မတွေ့ပါ')} hint={t('စစ်ထုတ်မှုများ ပြောင်းကြည့်ပါ')} /></div>
      ) : (
        <div className="chart-card">
          {/* 🩺 ဖုန်း 390px — ဇယားသည် ၆၆၀px ခန့် ကျယ်သဖြင့် ဤ wrapper ထဲသာ ဘေး လျှောစေသည်
              (ယခင် — wrapper မ​ရှိဘဲ စာမျက်နှာ တစ်ခုလုံး ဘေး လျှောနေ) */}
          <div className="portal-table-scroll">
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
                    {p.featured && (
                      <span className="badge" style={{ background: 'var(--warning)', color: '#fff' }}
                        title={`${t('ထိပ်တန်း')} — ${t('ရက်အထိ')} ${p.featured_until ? new Date(p.featured_until).toLocaleDateString() : ''}`}>
                        <IconStar /> {t('ထိပ်တန်း')}{p.featured_until ? ` — ${featLeft(p.featured_until)}` : ''}
                      </span>
                    )}
                  </td>
                  <td data-label={t('ဈေး')}>{fmtMoney(p.price, p.currency)}{p.purpose === 'rent' && p.rent_price ? ` / ${fmtMoney(p.rent_price, p.currency)}` : ''}</td>
                  <td data-label={t('နေရာ')}>{[p.region, p.township].filter(Boolean).join('၊ ') || '—'}</td>
                                    <td data-label={t('အခြေအနေ')}>
                    <span className={`badge ${p.is_active ? 'badge-available' : 'badge-inactive'}`}>{p.is_active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}</span>
                    <div className="muted text-xs">{p.status === 'available' ? (p.purpose === 'rent' ? t('ငှားရန်') : t('ရောင်းရန်')) : p.status === 'sold' ? t('ရောင်းပြီး') : p.status === 'rented' ? t('ငှားပြီး') : t('ရုပ်သိမ်း')}</div>
                  </td>
                  <td data-label={t('ကြည့်ရှုမှု')}>{p.views ?? 0}</td>
                  <td className="portal-actions" data-label={t('လုပ်ဆောင်ချက်')} style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {!p.featured && (canFeature && !atFeaturedLimit ? (
                      <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', marginRight: 6 }}>
                        <input type="date" className="input" style={{ width: 118, padding: '2px 4px', fontSize: 12 }} min={minFeatDate}
                          value={featUntil[p.id] || defaultFeatDate}
                          onChange={(e) => setFeatUntil((d) => ({ ...d, [p.id]: e.target.value }))} aria-label={t('ထိပ်တန်း နောက်ဆုံးရက်')} />
                        <button className="btn btn-sm btn-outline" title={t('ထိပ်တန်း သတ်မှတ်မည်')} disabled={busyId === p.id} onClick={() => toggleFeature(p)}><IconStar /></button>
                      </span>
                    ) : (
                      // ⭐ မရသော အခြေအနေ (Free = 0 · quota ပြည့်) — နှိပ်၍ ရသော်လည်း 403 ဖြစ်မည်၊
                      // ထို့ကြောင့် ခလုတ်ကို ပိတ်၍ tooltip ဖြင့် အကြောင်းရင်း ပြသည် (disabled button က tooltip မပြသဖြင့် span ဖြင့် ခြုံ)
                      <span title={canFeature
                        ? t('⭐ ထိပ်တန်း အများဆုံး ရောက်နေပါပြီ — အခြား စာရင်း ဖြုတ်ပြီး ပြန်စမ်းပါ')
                        : t('ထိပ်တန်း — Free plan တွင် မပါဝင်ပါ · Paid သို့ အဆင့်မြှင့်ပါ')}
                        style={{ display: 'inline-block', marginRight: 6 }}>
                        <button className="btn btn-sm btn-outline" style={{ opacity: 0.5, cursor: 'not-allowed' }} disabled
                          aria-label={t('ထိပ်တန်း သတ်မှတ်မည်')}><IconStar /></button>
                      </span>
                    ))}
                    {p.featured && (
                      <button className="btn btn-sm btn-outline" style={{ color: 'var(--warning-readable)' }} title={t('ထိပ်တန်း ဖြုတ်မည်')} disabled={busyId === p.id} onClick={() => toggleFeature(p, null)}><IconStar /> {t('ဖြုတ်မည်')}</button>
                    )}{' '}
                    <button className="btn btn-sm btn-outline" disabled={busyId === p.id} onClick={() => toggleActive(p)}>
                      {p.is_active ? t('ပိတ်ရန်') : t('ဖွင့်ရန်')}
                    </button>{' '}
                    <Link to={`/portal/properties/${p.id}/edit`} className="btn btn-sm btn-outline" aria-label={t('ပြင်ရန်')}><IconEdit /></Link>{' '}
                    <button className="btn btn-sm btn-outline" style={{ color: 'var(--danger-readable)' }} aria-label={t('ဖျက်ရန်')} onClick={() => del(p)}><IconTrash /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <Pagination page={page} perPage={PER_PAGE} total={total} onPage={setPage} />
        </div>
      )}
      <DeletePropertyModal
        open={!!delTarget}
        onClose={() => setDelTarget(null)}
        onDeleted={() => load()}
        property={delTarget || {}}
        endpoint="/api/agent/properties"
        editHref={delTarget ? `/portal/properties/${delTarget.id}/edit` : ''}
      />
    </div>
  );
}
