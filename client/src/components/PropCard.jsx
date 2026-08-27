import { memo, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { timeAgoShort, thumbUrl } from '../api.js';
import { TYPE_LABELS, priceText, areaText } from './Labels.jsx';
import { intlPhone, chatMessage } from './ChatButtons.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import ImgFallback from './ImgFallback.jsx';
import { useFavorites } from '../hooks/useFavorites.js';

// ⭐ ထိပ်တန်း ကြော်ငြာ သက်တမ်း countdown — ကျန်ရှိသည့် ရက်/နာရီ/မိနစ်ကို ပြသည် (တစ်မိနစ်တိုင်း refresh)
// featured_until ရှိသော စာရင်းများ (PropCard ကို ကတ်တိုင်း သုံးသည် — website featured section + စာရင်းစာမျက်နှာ အကုန်)
function FeaturedCountdown({ until }) {
  const { t } = useLang();
  const [, force] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => force((x) => x + 1), 60 * 1000);
    return () => clearInterval(iv);
  }, []);
  const left = new Date(until).getTime() - Date.now();
  if (left <= 0) return null;
  const d = Math.floor(left / 864e5);
  const h = Math.floor((left % 864e5) / 36e5);
  const m = Math.floor((left % 36e5) / 6e4);
  return (
    <span className="pc-ft-left">⏳ {d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`} {t('ကျန်')}</span>
  );
}

function PropCard({ p }) {
  const { settings } = useSettings() || {};
  const s = settings || {};
  const { t } = useLang();
  const photo = thumbUrl(p.photos?.[0] || null); // card ပုံ — WebP thumbnail (မူရင်းကြီး မဆွဲရန်)
  // မူလပုံ ၏ ပြသပုံ (focal point) — Portrait/Landscape နှစ်မျိုးလုံး ချိန်ထားသည့် နေရာကို ဗဟိုပြုပြရန်
  const coverPos = p.cover_pos || '50% 50%';
  // ချိန်ထားသည့် cover_pos ရှိလျှင် ၎င်းကိုသာ အသုံးပြု — portrait override မလုပ်
  // (user က cover_pos ချိန်ထားပြီးသားဖြစ်လျှင် ၎င်းအတိုင်းသာ ပြရန်)
  // cover_pos မချိန်ရသေး (default '50% 50%') + portrait ပုံများကိုမူ အပေါ်မှ ပြရန်
  const hasCustomCoverPos = p.cover_pos && p.cover_pos !== '50% 50%';
  const [portrait, setPortrait] = useState(false);
  const wa = intlPhone(s.whatsapp);
  const call = String(s.phone || '').trim();
  const { has, toggle } = useFavorites();
  const fav = has(p.id);
  // ⭐ ထိပ်တန်း ကြော်ငြာ — featured_until အနာဂတ်ဖြစ်လျှင် featured (admin list ၏ computed featured မပါလာလျှင်လည်း အလုပ်လုပ်ရန်)
  const featured = p.featured === true || (p.featured_until && new Date(p.featured_until).getTime() > Date.now());
  // Company Logo overlay — ပုံပြချိန် ထောင့်မှာ (photo_watermark ဖွင့်ထားမှ) — upload ချိန်တွင်
  // ဖိုင်ထဲ မရိုက်တော့ပါ · download ချိန်တွင်သာ server က ဖိုင်ထဲ ရိုက်သည်
  const wmOn = String(s.photo_watermark ?? '1') !== '0';
  return (
    <div className="prop-card" onClick={() => (window.location.href = `/properties/${p.id}`)}>
      <div className="pc-img">
        <ImgFallback src={photo} alt={p.title} fallbackClass="noimg"
          imgStyle={{ objectPosition: (!hasCustomCoverPos && portrait) ? '50% 0%' : coverPos }}
          onLoad={(e) => {
            const el = e.currentTarget;
            if (el.naturalHeight > el.naturalWidth * 1.05) setPortrait(true);
          }} />
        {s.logo && wmOn && <img className="wm-logo tr" src={s.logo} alt="" aria-hidden="true" />}
        <span className={`pc-badge ${p.purpose === 'rent' ? 'rent' : ''}`}>
          {p.purpose === 'rent' ? t('ငှားရန်') : p.purpose === 'both' ? t('ရောင်း/ငှား') : t('ရောင်းရန်')}
        </span>
        {featured && <span className="pc-badge pc-badge-featured">⭐ {t('ထိပ်တန်း')}</span>}
        {featured && p.featured_until && <FeaturedCountdown until={p.featured_until} />}
        <button type="button" className={`pc-fav ${fav ? 'on' : ''}`}
          title={fav ? t('စိတ်ကြိုက်မှ ဖယ်မည်') : t('သိမ်းထားမည်')}
          aria-label={fav ? t('စိတ်ကြိုက်မှ ဖယ်မည်') : t('သိမ်းထားမည်')}
          onClick={(e) => { e.stopPropagation(); toggle(p.id); }}>
          {fav ? '❤️' : '🤍'}
        </button>
        {wa && (
          <a className="pc-wa" href={`https://wa.me/${wa}?text=${encodeURIComponent(chatMessage(s, p))}`}
            target="_blank" rel="noreferrer" title={t('WhatsApp ဖြင့် ချက်ချင်း မေးမြန်းရန်')}
            onClick={(e) => e.stopPropagation()}>
            <img src="/icons/whatsapp.png" alt="WhatsApp" />
          </a>
        )}
        {call && (
          <a className="pc-call" href={`tel:${call}`} title={t('ဖုန်းခေါ်ရန်')}
            onClick={(e) => e.stopPropagation()}>
            📞
          </a>
        )}
      </div>
      <div className="pc-body">
        <Link to={`/properties/${p.id}`} className="pc-title">{p.title}</Link>
        <div className="pc-loc">📍 {[p.township, p.ward_village, p.region].filter(Boolean).join(', ') || t('နေရာမဖော်ပြရသေး')}</div>
        <div className="pc-price">{priceText(p)}</div>
        <div className="pc-area">📐 {areaText(p)}</div>
        <div className="pc-feats">
          {p.bedrooms ? <span>🛏 {p.bedrooms}</span> : null}
          {p.bathrooms ? <span>🛁 {p.bathrooms}</span> : null}
          {p.facing ? <span>🧭 {p.facing}</span> : null}
          <span style={{ marginLeft: 'auto', color: 'var(--text-3)' }} title="Last Update">🕒 {timeAgoShort(p.updated_at)}</span>
        </div>
      </div>
    </div>
  );
}

// ကတ်များစွာ (ဥပမာ စာရင်း ၁၂ ခု) ပါသော စာမျက်နှာတွင် parent re-render တိုင်း ကတ်အားလုံး ပြန်ဆောက်နေခြင်းကို ရှောင်ရန်
// (p ရည်ညွှန်း မပြောင်းသရွေ့ ကတ် ပြန်မဆောက်ပါ)
export default memo(PropCard);
