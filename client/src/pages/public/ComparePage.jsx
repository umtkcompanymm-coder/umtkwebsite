import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useFavorites } from '../../hooks/useFavorites.js';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { EmptyState, ErrorState } from '../../components/EmptyState.jsx';
import { priceText } from '../../components/Labels.jsx';
import { useLocationLabels, nameLabel } from '../../lib/locationNames.js';
import { MAX_COMPARE } from '../../lib/compareLimit.js';

// ဇယား column အကျယ် (px) — label column က ကျဉ်း၊ item column များ တူညီအကျယ်
const LABEL_COL_W = 130;
const ITEM_COL_W = 180;

// ⚖️ Listing Compare — စိတ်ကြိုက်စာရင်း (favorites) ထဲမှ အများဆုံး MAX_COMPARE ခု တစ်ပြိုင်တည်း နှိုင်းယှဉ်ရန်
// (iMyanmarHouse ၏ compare feature နှင့် ယှဉ်ပြိုင်ရန်)
// URL — /compare?ids=1,2,3
//
// ရွေးချယ်မှု သည် URL query ထဲသာ ရှိသည် (localStorage မဟုတ်) — ထို့ကြောင့် လင့် မျှဝေလို့ရသည်။
// ids မရှိလျှင် favorites အားလုံးကနေ ရွေးချယ်စေသည်။
// ⚠️ ရွေးရန် စာရင်း (FavPicker) သည် **ids ရှိချိန်တွင်ပါ** ပေါ်ရမည် — ၂ ခု ရွေးပြီးနောက် တတိယတစ်ခု
// ထည့်ရန် နေရာ မရှိလျှင် အသုံးပြုသူသည် favorites ထဲ ၄-၅ ခု ရှိပါလျက် ပထမ ၃ ခုကိုသာ နှိုင်းယှဉ်ရသည်။
// ကတ်နှိပ်လျှင်လည်း **ပေါင်းထည့်** ရမည် (အစားထိုး မဟုတ်) — မဟုတ်လျှင် ရွေးပြီးသား က ပျောက်သွားသည်။
// ids param ('1,2,3') → နံပါတ်စာရင်း · 'abc'/'0'/'' များကို စွန့်ပစ်ပြီး အများဆုံး MAX_COMPARE ခုသာ
function parseIds(param) {
  return String(param || '')
    .split(',')
    .map((s) => parseInt(s, 10))
    .filter((n) => Number.isInteger(n) && n > 0)
    .slice(0, MAX_COMPARE);
}

export default function ComparePage() {
  const { t, lang } = useLang();
  const locNames = useLocationLabels(); // 🌐 တိုင်း/မြို့နယ် ဘာသာပြန်

  const { ids: favIds } = useFavorites();
  const [items, setItems] = useState(null); // နှိုင်းယှဉ်နေသည့် column များ
  const [favItems, setFavItems] = useState(null); // ရွေးရန် စာရင်း (favorites) — columns နှင့် သီးခြား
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

  // နှိုင်းယှဉ်နေသည့် column များ — ids (URL) အတိုင်း
  useEffect(() => {
    let cancelled = false;
    setError('');
    if (!ids.length) { setItems([]); return () => { cancelled = true; }; }
    api.get(`/api/public/properties?ids=${ids.join(',')}&limit=${MAX_COMPARE}`)
      .then((r) => { if (!cancelled) setItems(r.items || []); })
      .catch((e) => { if (!cancelled) setError(e.message || 'Error'); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // 🌐 lang — နှိုင်းယှဉ်သည့် အိမ်ခြံမြေ ဒေတာ (DB ဘာသာပြန်) ပါ ပြန်ဆွဲ
  }, [idsParam, lang]);

  // ရွေးရန် စာရင်း (favorites) — ids ရှိသည်ဖြစ်စေ မရှိသည်ဖြစ်စေ ဆွဲထားသည်။
  // ⚠️ ယခင် ကုဒ်က ids မရှိချိန်တွင်သာ ဤစာရင်းကို ဆွဲခဲ့လို့ ၂ ခု ရွေးပြီးသည်နှင့်
  // တတိယတစ်ခု ထည့်ရန် စာရင်း ပျောက်သွားသည် (hint စာသား သာ ကျန်သည်)
  useEffect(() => {
    let cancelled = false;
    if (!favKey) { setFavItems([]); return () => { cancelled = true; }; }
    api.get(`/api/public/properties?ids=${favKey}&limit=12`)
      .then((r) => { if (!cancelled) setFavItems(r.items || []); })
      .catch(() => { if (!cancelled) setFavItems([]); });
    return () => { cancelled = true; };
  }, [favKey, lang]);

  if (error) return (
    <div className="site-container" style={{ padding: '40px 16px' }}>
      <ErrorState message={error} onRetry={() => window.location.reload()} retryLabel={t('ပြန်ကြိုးစားရန်')} />
    </div>
  );
  if (items === null || favItems === null) return <PageSkeleton variant="detail" />;

  // ids မပါ / id မမှန် → favorites ထဲမှ ရွေးချယ်စေသည်
  if (!ids.length) {
    return (
      <div className="site-container" style={{ padding: '24px 16px' }}>
        <h2 style={{ margin: 0 }}>⚖️ {t('စာရင်းများ နှိုင်းယှဉ်ခြင်း')}</h2>
        <p className="muted text-sm" style={{ marginTop: 6 }}>{t('Favorites ထဲမှ စာရင်း ၂-၄ ခု ရွေး၍ နှိုင်းယှဉ်နိုင်သည်')}</p>
        {favItems.length === 0
          ? <EmptyState compact icon="❤️" title={t('သိမ်းထားသော စာရင်း မရှိသေးပါ')} hint={t('စာရင်းများကို ❤️ နှိပ်၍ သိမ်းထားပါ — ထို့နောက် ဤနေရာတွင် နှိုင်းယှဉ်နိုင်သည်')} />
          : <FavPicker list={favItems} selected={ids} t={t} />}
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
    // 🌐 နေရာနာမည် — ဒေတာတန်ဖိုး မထိ၊ ပြသချိန်တွင် ဘာသာပြန်
    { icon: '📍', label: t('မြို့နယ်'), get: (p) => (p.township ? nameLabel(locNames, p.township) : '—') },
    { icon: '🗺', label: t('ဒေသ'), get: (p) => (p.region ? nameLabel(locNames, p.region) : '—') },
    { icon: '📄', label: t('စာရွက်စာတမ်း'), get: (p) => (p.doc_type ? t(p.doc_type) : '—') },
    { icon: '🧭', label: t('မျက်နှာစာ'), get: (p) => (p.facing ? t(p.facing) : '—') },
    { icon: '👁', label: t('ကြည့်ရှုမှု'), get: (p) => p.views ?? 0 },
  ];

  const photoOf = (p) => (Array.isArray(p.photos) && p.photos[0]) || null;

  return (
    <div className="site-container" style={{ padding: '24px 16px' }}>
      <h2 style={{ margin: 0 }}>⚖️ {t('စာရင်းများ နှိုင်းယှဉ်ခြင်း')}</h2>
      <p className="muted text-sm" style={{ marginTop: 6 }}>{items.length} {t('ခု နှိုင်းယှဉ်နေသည်')} · {t('အများဆုံး')} {MAX_COMPARE}</p>

      <div style={{ overflowX: 'auto' }}>
        {/* `tableLayout: fixed` — မရှိလျှင် column အကျယ်သည် ခေါင်းစဉ် စာသား (nowrap ဖြစ်လို့ အရှည်)
            ပေါ် မူတည်ပြီး မညီဘဲ ဖြစ်သည် (ဥပမာ — မြန်မာစာ ခေါင်းစဉ် ရှည်သည့် column က ကျန်တစ်ခုကို ဖိသည်)။
            fixed ဖြင့် item column အားလုံး တူညီအကျယ် ရပြီး ခေါင်းစဉ်ရှည်လျှင် ellipsis ဖြင့် ဖြတ်သည် */}
        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', minWidth: LABEL_COL_W + items.length * ITEM_COL_W }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left', padding: '10px 8px', width: LABEL_COL_W }}></th>
              {items.map((p) => (
                <th key={p.id} style={{ padding: 8, verticalAlign: 'top' }}>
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

      {ids.length < MAX_COMPARE && (
        <div style={{ marginTop: 22 }}>
          <div className="bold text-sm" style={{ marginBottom: 8 }}>
            {t('ထပ်ထည့်ရန် (Favorites မှ)')} — {MAX_COMPARE - ids.length} {t('ခု ကျန်')}
          </div>
          {favItems.length
            ? <FavPicker list={favItems} selected={ids} t={t} />
            : (
              <div className="muted text-sm">
                {t('ထပ်ထည့်ရန် သိမ်းထားသော စာရင်း မရှိသေးပါ')} — <Link to="/properties">{t('စာရင်းများကြည့်ရန်')} →</Link>
              </div>
            )}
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

// ရွေးရန် စာရင်း — ကတ်နှိပ်လျှင် လက်ရှိ ids နှင့် **ပေါင်း** ထည့်သည် (အစားထိုး မဟုတ်) —
// ထို့ကြောင့် favorites ၅ ခုထဲမှ စိတ်ကြိုက် ၂-၄ ခု ရွေးလို့ရသည် (သိမ်းထားသည့် အစဉ်ကို မမှီခို)။
// ရွေးပြီးသား ကတ်ကို ✓ ဖြင့် ပြပြီး ထပ်နှိပ်လို့မရ — ပြန်ဖယ်ရန် ဇယားထဲက ✕ ကို သုံးပါ။
function FavPicker({ list, selected = [], t }) {
  // 🌐 နေရာနာမည် — ဤ component သီးသန့် ဖြစ်သဖြင့် hook ကို ဒီနေရာတွင် ကိုယ်တိုင် ခေါ်ရသည်
  // (ComparePage ထဲက `locNames` ကို ဤ scope တွင် မမြင်ရပါ)
  const locNames = useLocationLabels();
  const chosen = (id) => selected.some((x) => String(x) === String(id));
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10, marginTop: 14 }}>
      {list.slice(0, 12).map((p) => {
        const body = (
          <>
            <span style={{ fontSize: 26 }}>🏠</span>
            <span style={{ minWidth: 0 }}>
              <span className="bold text-sm" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</span>
              <span className="muted text-xs">{nameLabel(locNames, p.township || p.region) || ''}</span>
            </span>
          </>
        );
        if (chosen(p.id)) {
          return (
            <div key={p.id} className="card card-pad"
              style={{ display: 'flex', gap: 10, alignItems: 'center', opacity: 0.6 }}>
              {body}
              <span className="text-sm" style={{ marginLeft: 'auto' }} title={t('ရွေးပြီး')}>✓</span>
            </div>
          );
        }
        return (
          <Link key={p.id} to={`/compare?ids=${[...selected, p.id].slice(0, MAX_COMPARE).join(',')}`}
            className="card card-pad"
            style={{ textDecoration: 'none', color: 'inherit', display: 'flex', gap: 10, alignItems: 'center' }}>
            {body}
            <span className="text-sm" style={{ marginLeft: 'auto' }}>⚖️</span>
          </Link>
        );
      })}
      {list.length > 12 && <div className="muted text-xs" style={{ gridColumn: '1 / -1' }}>{t('… နှင့် အခြား')} {list.length - 12}</div>}
    </div>
  );
}
