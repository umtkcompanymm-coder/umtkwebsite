import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useFavorites } from '../../hooks/useFavorites.js';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/EmptyState.jsx';
import { priceText } from '../../components/Labels.jsx';

// ⚖️ Listing Compare — စိတ်ကြိုက်စာရင်း (favorites) ထဲမှ ၃ ခုအထိ တစ်ပြိုင်တည်း နှိုင်းယှဉ်ရန်
// (iMyanmarHouse ၏ compare feature နှင့် ယှဉ်ပြိုင်ရန်)
// URL — /compare?ids=1,2,3 → ids param မရှိလျှင် favorites အားလုံးကနေ ရွေးချယ်စေသည်
const MAX_COMPARE = 3;

// ids param ('1,2,3') → နံပါတ်စာရင်း · 'abc'/'0'/'' များကို စွန့်ပစ်ပြီး အများဆုံး ၃ ခုသာ
function parseIds(param) {
  return String(param || '')
    .split(',')
    .map((s) => parseInt(s, 10))
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, MAX_COMPARE);
}

export default function ComparePage() {
  const { t } = useLang();
  const { ids: favIds } = useFavorites();
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');

  // ⚠️ `window.location.search` ကို render အချိန်တွင် တိုက်ရိုက်ဖတ်လျှင် SPA navigation
  // (Link click) ဖြင့် query ပြောင်းသော်လည်း ဤ component ပြန် render မဖြစ်ပါ —
  // “✕ ဖယ်ရှား” နှိပ်လျှင် URL က /compare?ids=… သို့ ပြောင်းသွားသော်လည်း ဇယားက ဟောင်းအတိုင်း
  // ကျန်နေခဲ့သည်။ useLocation ဖြင့် router state ကို subscribe လုပ်လို့ ပြောင်းတိုင်း render အသစ် ရသည်
  const { search } = useLocation();
  const idsParam = useMemo(() => new URLSearchParams(search).get('ids') || '', [search]);
  const ids = useMemo(() => parseIds(idsParam), [idsParam]);

  // favorite ids များ (string ဖြစ်နိုင်သည်) → numeric param အဖြစ် ပြောင်းပြီး effect dep အတွက် key လုပ်သည်
  const favKey = favIds.map(String).filter((s) => /^\d+$/.test(s)).slice(0, 12).join(',');

  useEffect(() => {
    let cancelled = false;
    setError('');
    // ids ပါလျှင် ထို စာရင်းများကို နှိုင်းယှဉ်သည်။
    // ids မပါလျှင် (မူလ /compare · နောက်ဆုံး column ဖယ်ပြီး) — FAVORITES ထဲမှ ရွေးနိုင်ရန် ထို စာရင်းများကို ဆွဲသည်။
    // ⚠️ ယခင် ကုဒ်က items=[] လုပ်ခဲ့လို့ FavPicker အပိုင်း ဘယ်တော့မှ မပေါ်ဘဲ
    // ဖောက်သည်က “သိမ်းထားသော စာရင်း မရှိသေးပါ” ဟု မှားယွင်း မြင်ခဲ့သည် (❤️ ထဲ ရှိပါလျက်)
    const query = ids.length
      ? `ids=${ids.join(',')}&limit=${MAX_COMPARE}`
      : (favKey ? `ids=${favKey}&limit=12` : '');
    if (!query) { setItems([]); return () => { cancelled = true; }; }
    api.get(`/api/public/properties?${query}`)
      .then((r) => { if (!cancelled) setItems(r.items || []); })
      .catch((e) => { if (!cancelled) setError(e.message || 'Error'); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsParam, favKey]);

  if (error) return (
    <div className="site-container" style={{ padding: '40px 16px' }}>
      <ErrorState message={error} onRetry={() => window.location.reload()} retryLabel={t('ပြန်ကြိုးစားရန်')} />
    </div>
  );
  if (items === null) return <PageSkeleton variant="detail" />;

  // ids မပါ / id မမှန် → favorites ထဲမှ ရွေးချယ်စေသည်
  if (!ids.length) {
    return (
      <div className="site-container" style={{ padding: '24px 16px' }}>
        <h2 style={{ margin: 0 }}>⚖️ {t('စာရင်းများ နှိုင်းယှဉ်ခြင်း')}</h2>
        <p className="muted text-sm" style={{ marginTop: 6 }}>{t('Favorites ထဲမှ စာရင်း ၂-၃ ခု ရွေး၍ နှိုင်းယှဉ်နိုင်သည်')}</p>
        {items.length === 0
          ? <EmptyState compact icon="❤️" title={t('သိမ်းထားသော စာရင်း မရှိသေးပါ')} hint={t('စာရင်းများကို ❤️ နှိပ်၍ သိမ်းထားပါ — ထို့နောက် ဤနေရာတွင် နှိုင်းယှဉ်နိုင်သည်')} />
          : <FavPicker props={items} currentIds={[]} t={t} />}
      </div>
    );
  }

  // နှိုင်းယှဉ် rows — label + value getter
  const rows = [
    { icon: '💰', label: t('ဈေးနှုန်း'), get: (p) => priceText(p) || '—' },
    { icon: '📐', label: t('ဧရိယာ'), get: (p) => p.area_computed ? `${p.area_computed} ${p.area_computed_unit || 'acres'}` : '—' },
    { icon: '🏠', label: t('အမျိုးအစား'), get: (p) => t({ house: 'အိမ်', condo: 'ကွန်ဒို', land: 'မြေ', farm: 'စိုက်ခင်း', shop: 'ဆိုင်', office: 'ရုံး', other: 'အခြား' }[p.type] || p.type || '—') },
    { icon: '🎯', label: t('ရည်ရွယ်ချက်'), get: (p) => p.purpose === 'sale' ? t('ရောင်းရန်') : p.purpose === 'rent' ? t('ငှားရန်') : (p.purpose === 'both' ? t('အရောင်း/အငှား') : (p.purpose || '—')) },
    { icon: '🛏', label: t('အိပ်ခန်း'), get: (p) => p.bedrooms ?? '—' },
    { icon: '🚿', label: t('ရေချိုးခန်း'), get: (p) => p.bathrooms ?? '—' },
    { icon: '🏢', label: t('အဆောက်အဦ'), get: (p) => p.building_name || '—' },
    { icon: '📍', label: t('မြို့နယ်'), get: (p) => p.township || '—' },
    { icon: '🗺', label: t('ဒေသ'), get: (p) => p.region || '—' },
    { icon: '📄', label: t('စာရွက်စာတမ်း'), get: (p) => p.doc_type || '—' },
    { icon: '🧭', label: t('မျက်နှာစာ'), get: (p) => p.facing || '—' },
    { icon: '👁', label: t('ကြည့်ရှုမှု'), get: (p) => p.views ?? 0 },
  ];

  const photoOf = (p) => (Array.isArray(p.photos) && p.photos[0]) || null;

  return (
    <div className="site-container" style={{ padding: '24px 16px' }}>
      <h2 style={{ margin: 0 }}>⚖️ {t('စာရင်းများ နှိုင်းယှဉ်ခြင်း')}</h2>
      <p className="muted text-sm" style={{ marginTop: 6 }}>{items.length} {t('ခု နှိုင်းယှဉ်နေသည်')} · {t('အများဆုံး')} {MAX_COMPARE}</p>

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 620 }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left', padding: '10px 8px', width: 130 }}></th>
              {items.map((p) => (
                <th key={p.id} style={{ padding: 8, verticalAlign: 'top', minWidth: 180 }}>
                  <Link to={`/properties/${p.id}`} style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
                    {(() => {
                      const ph = photoOf(p);
                      const src = typeof ph === 'string' ? ph : ph?.url;
                      return src
                        ? <img src={src} alt={p.title} style={{ width: '100%', height: 110, objectFit: 'cover', borderRadius: 10 }} />
                        : <div style={{ width: '100%', height: 110, borderRadius: 10, background: 'var(--surface-2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 34 }}>🏠</div>;
                    })()}
                    <div className="bold text-sm" style={{ marginTop: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</div>
                  </Link>
                  <RemoveBtn id={p.id} currentIds={ids} t={t} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} style={{ borderTop: '1px solid var(--border)' }}>
                <td className="bold text-sm" style={{ padding: '9px 8px', whiteSpace: 'nowrap' }}>{row.icon} {row.label}</td>
                {items.map((p) => (
                  <td key={p.id} className="text-sm" style={{ padding: '9px 8px', textAlign: 'center' }}>{row.get(p)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {items.length < MAX_COMPARE && favIds.length > items.length && (
        <div style={{ maxWidth: 640, marginTop: 22 }}>
          <div className="bold text-sm" style={{ marginBottom: 8 }}>{t('ထပ်ထည့်ရန် (Favorites မှ)')}:</div>
          <div className="muted text-sm">{t('Favorites စာမျက်နှာမှ ⚖️ နှိပ်၍ ထပ်ထည့်နိုင်သည်')} — <Link to="/favorites">{t('သိမ်းထားသော စာရင်းများ')} →</Link></div>
        </div>
      )}
    </div>
  );
}

function RemoveBtn({ id, currentIds, t }) {
  // URL မှ id များသည် နံပါတ်၊ API မှလာသည်လည် နံပါတ်/စာလုံး ဖြစ်နိုင်သည် — တစ်ခုခု ကွာလျှင်
  // filter က မဖမ်းမိဘဲ rest === currentIds ဖြစ်လို့ လင့်က URL တူညီသွားကာ “ဖယ်ရှား” ဘာမှ မလုပ်သလို ဖြစ်တတ်သည်
  const rest = currentIds.filter((x) => String(x) !== String(id));
  return (
    <Link to={`/compare${rest.length ? `?ids=${rest.join(',')}` : ''}`} className="btn btn-ghost text-xs" style={{ marginTop: 6, display: 'inline-block', padding: '3px 10px' }}>
      ✕ {t('ဖယ်ရှား')}
    </Link>
  );
}

// no-ids state — favorites items ကို တိုက်ရိုက် ပြသည် (နှိပ်လျှင် ဤ item ဖြင့် compare စတင်)
function FavPicker({ props: list, t }) {
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10, marginTop: 14 }}>
      {list.slice(0, 12).map((p) => (
        <Link key={p.id} to={`/compare?ids=${p.id}`}
          className="card card-pad"
          style={{ textDecoration: 'none', color: 'inherit', display: 'flex', gap: 10, alignItems: 'center' }}>
          <span style={{ fontSize: 26 }}>🏠</span>
          <span style={{ minWidth: 0 }}>
            <span className="bold text-sm" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</span>
            <span className="muted text-xs">{p.township || p.region || ''}</span>
          </span>
          <span className="text-sm" style={{ marginLeft: 'auto' }}>⚖️</span>
        </Link>
      ))}
      {list.length > 12 && <div className="muted text-xs" style={{ gridColumn: '1 / -1' }}>{t('… နှင့် အခြား')} {list.length - 12}</div>}
    </div>
  );
}
