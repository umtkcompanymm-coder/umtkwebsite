// ❤️ စိတ်ကြိုက်စာရင်း (Favorites) စာမျက်နှာ — localStorage ထဲ သိမ်းထားသော စာရင်းများကို ပြသည်
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import PropCard from '../../components/PropCard.jsx';
import { useFavorites } from '../../hooks/useFavorites.js';
import { EmptyState } from '../../components/EmptyState.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { SkGrid } from '../../components/Skeleton.jsx';
import { MAX_COMPARE } from '../../lib/compareLimit.js';

export default function FavoritesPage() {
  const { t, lang } = useLang();
  const { ids, clear } = useFavorites();
  const [items, setItems] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!ids.length) { setItems([]); return; }
      try {
        const res = await api.get(`/api/public/properties?page=1&limit=500`);
        if (!cancelled) setItems((res.items || []).filter((p) => ids.includes(String(p.id))));
      } catch { if (!cancelled) setItems([]); }
    })();
    return () => { cancelled = true; };
    // 🌐 lang — သိမ်းထားသည့် အိမ်ခြံမြေ ဒေတာ (DB ဘာသာပြန်) ပါ ပြန်ဆွဲ
  }, [ids, lang]);

  const list = items === null ? null : items;

  return (
    <div>
      <section className="site-section">
        <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h1 style={{ margin: 0 }}>❤️ {t('သိမ်းထားသော စာရင်းများ')}</h1>
            <div className="sec-sub">{ids.length} {t('ခု')}</div>
          </div>
          {ids.length > 0 && (
          <div className="row" style={{ gap: 8 }}>
            {ids.length >= 2 && (
              <Link to={`/compare?ids=${ids.slice(0, MAX_COMPARE).join(',')}`} className="btn btn-outline btn-sm">
                ⚖️ {t('နှိုင်းယှဉ်ရန်')}
              </Link>
            )}
            <button type="button" className="btn btn-outline btn-sm" onClick={clear}>
              🗑 {t('အားလုံး ရှင်းမည်')}
            </button>
          </div>
          )}
        </div>

        {list === null ? (
          <SkGrid count={6} />
        ) : list.length ? (
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
            {list.map((p) => <PropCard key={p.id} p={p} />)}
          </div>
        ) : (
          <EmptyState
            icon="❤️"
            title={t('သိမ်းထားသော စာရင်း မရှိသေးပါ')}
            hint={t('အိမ်ခြံမြေကတ်များပေါ်က နှလုံးသားခလုတ်ကို နှိပ်၍ သိမ်းထားနိုင်ပါသည်')}
            action={<Link to="/properties" className="btn btn-primary">{t('စာရင်းများ ကြည့်ရန်')} →</Link>}
          />
        )}
      </section>
    </div>
  );
}
