import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../../api.js';
import { useSettings } from '../../context/SettingsContext.jsx';
import { mergeDropdowns, placementLabel } from '../../components/Labels.jsx';
import AdCard from '../../components/AdCard.jsx';
import { SkGrid } from '../../components/Skeleton.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { EmptyState } from '../../components/EmptyState.jsx';

export default function PlacementPage() {
  const { placement } = useParams();
  const navigate = useNavigate();
  const { settings } = useSettings() || {};
  const { t, lang } = useLang();
  const [items, setItems] = useState(null);

  useEffect(() => {
    api.get(`/api/public/announcements?placement=${encodeURIComponent(placement || '')}`)
      .then((r) => setItems(r.items || []))
      .catch(() => setItems([]));
    // 🌐 lang — ကြော်ငြာ ခေါင်းစဉ်/စာသား (DB ဘာသာပြန်) ပါ ပြန်ဆွဲ
  }, [placement, lang]);

  const label = placementLabel(placement, mergeDropdowns(settings?.dropdown_options).placements);

  return (
    <div className="site-section">
      <h2>📌 {label}</h2>
      <div className="sec-sub">{t('ဤနေရာတွင် ဖော်ပြထားသော ကြော်ငြာ/အကြောင်းအရာများ')}</div>
      {items === null ? (
        <SkGrid count={4} />
      ) : items.length ? (
        <div className="news-grid">
          {items.map((n) => <AdCard key={n.id} n={n} />)}
        </div>
      ) : (
        <EmptyState compact icon="📰" title={t('အကြောင်းအရာ မရှိသေးပါ')} hint={t('မကြာမီ ထပ်ထည့်ပါမည်')} />
      )}
      <div className="mt-4" style={{ textAlign: 'center' }}>
        <button className="btn btn-outline" onClick={() => navigate('/')}>{t('ပင်မစာမျက်နှာ သို့ →')}</button>
      </div>
    </div>
  );
}
