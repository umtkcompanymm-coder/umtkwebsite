import { memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLang } from '../context/LangContext.jsx';

// ကြော်ငြာ/သတင်း ကတ်တစ်ခုစီ — သတင်းကဏ္ဍ၊ စိတ်ကြိုက် placement အပိုင်းများနှင့် /ad/:placement စာမျက်နှာ အကုန်တွင် သုံးသည်
// memo — Home က re-render ဖြစ်တိုင်း မပြောင်းသော ကတ်များ ပြန်မဆွဲ (TBT ကျစေရန်)
function AdCard({ n }) {
  const navigate = useNavigate();
  const { t } = useLang();
  return (
    <article className="news-card card">
      {n.video
        ? <div className="news-media"><video className="news-video" src={n.video} controls preload="metadata" /></div>
        : n.image
          ? <div className="news-media"><img className="news-img" src={n.image} alt={n.title} /></div>
          : <div className="news-media news-media-empty" />}
      <div className="news-body">
        <div className="news-date">{fmtDay(n.created_at)}</div>
        <h3 className="news-title">{n.title}</h3>
        {n.message && <p className="news-msg">{n.message}</p>}
        {n.link && (
          <a className="news-link" href={n.link} onClick={(e) => { if (n.link.startsWith('/')) { e.preventDefault(); navigate(n.link); } }}>
            {t('အသေးစိတ်ကြည့်ရန် →')}
          </a>
        )}
      </div>
    </article>
  );
}

export default memo(AdCard);

export function fmtDay(v) {
  if (!v) return '';
  try { return new Date(v).toLocaleDateString('my-MM', { year: 'numeric', month: 'short', day: 'numeric' }); }
  catch { return String(v).slice(0, 10); }
}
