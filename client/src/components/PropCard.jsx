import { memo, useState } from 'react';
import { Link } from 'react-router-dom';
import { timeAgoShort, thumbUrl } from '../api.js';
import { TYPE_LABELS, priceText, areaText } from './Labels.jsx';
import { intlPhone, chatMessage } from './ChatButtons.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useLocationLabels, nameLabel } from '../lib/locationNames.js';
import ImgFallback from './ImgFallback.jsx';
import { useFavorites } from '../hooks/useFavorites.js';
import { coverStyle } from '../lib/cover.js';
import ShareMenu from './ShareMenu.jsx';
import IconImg from './IconImg.jsx';
import { IconPin, IconRuler, IconNav, IconBed, IconBath, IconDoc, IconClock } from './Icons.jsx';

// Meta icon + စာသား — emoji အစား crisp SVG (OS ပေါ်မူတည်၍ ပုံစံမပြောင်း)
const Meta = ({ Icon: MetaIcon, title, children }) => (
  <span title={title}>
    <MetaIcon width={13} height={13} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 3 }} />
    {children}
  </span>
);

function PropCard({ p }) {
  const { settings } = useSettings() || {};
  const s = settings || {};
  const { t } = useLang();
  const locNames = useLocationLabels(); // 🌐 တိုင်း/မြို့မယ်/ရပ်ကွက် ဘာသာပြန်
  const photo = thumbUrl(p.photos?.[0] || null); // card ပုံ — WebP thumbnail (မူရင်းကြီး မဆွဲရန်)
  // မူလပုံ ၏ ပြသပုံ (focal point) — Portrait/Landscape နှစ်မျိုးလုံး ချိန်ထားသည့် နေရာကို ဗဟိုပြုပြရန်
  const coverPos = p.cover_pos || '50% 50%';
  // ချိန်ထားသည့် cover_pos ရှိလျှင် ၎င်းကိုသာ အသုံးပြု — portrait override မလုပ်
  // (user က cover_pos ချိန်ထားပြီးသားဖြစ်လျှင် ၎င်းအတိုင်းသာ ပြရန်)
  // cover_pos မချိန်ရသေး (default '50% 50%') + portrait ပုံများကိုမူ အပေါ်မှ ပြရန်
  const hasCustomCoverPos = p.cover_pos && p.cover_pos !== '50% 50%';
  // Admin မှ ချိန်ထားသည့် ဘောင် — object-position + zoom (CSS var --cz)
  // ဤနေရာ (cover_pos) ကို ဗဟိုပြု၍ ချဲ့ထားသည့် အတိုင်း ကတ်တွင် ပြမည်
  const cover = coverStyle(coverPos, p.cover_zoom);
  const [portrait, setPortrait] = useState(false);
  const wa = intlPhone(s.whatsapp);
  const call = String(s.phone || '').trim();
  const { has, toggle } = useFavorites();
  const fav = has(p.id);
  // Company Logo overlay — ပုံပြချိန် ထောင့်မှာ (photo_watermark ဖွင့်ထားမှ) — upload ချိန်တွင်
  // ဖိုင်ထဲ မရိုက်တော့ပါ · download ချိန်တွင်သာ server က ဖိုင်ထဲ ရိုက်သည်
  const wmOn = String(s.photo_watermark ?? '1') !== '0';
  // featured — neon/gold border ကပင် premium ကို ပြပြီးဖြစ်၍ စာသားပါ badge မလို — ထောင့်တွင် ⭐ သာ
  const featuredActive = p.featured_until && new Date(p.featured_until) > new Date();
  return (
    <div className="prop-card" onClick={() => (window.location.href = `/properties/${p.id}`)}>
      <div className="pc-img">
        <ImgFallback src={photo} alt={p.title} fallbackClass="noimg"
          imgStyle={(!hasCustomCoverPos && portrait) ? { objectPosition: '50% 0%' } : cover}
          onLoad={(e) => {
            const el = e.currentTarget;
            if (el.naturalHeight > el.naturalWidth * 1.05) setPortrait(true);
          }} />
        {s.logo && wmOn && <img className="wm-logo tr" src={s.logo} alt="" aria-hidden="true" />}
        {featuredActive && <span className="pc-star" title={t('ထိပ်တန်း')} aria-hidden="true">⭐</span>}
        <span className={`pc-badge ${p.purpose === 'rent' ? 'rent' : ''}`}>
          {p.purpose === 'rent' ? t('ငှားရန်') : p.purpose === 'both' ? t('ရောင်း/ငှား') : t('ရောင်းရန်')}
        </span>
        <button type="button" className={`pc-fav ${fav ? 'on' : ''}`}
          title={fav ? t('စိတ်ကြိုက်မှ ဖယ်မည်') : t('သိမ်းထားမည်')}
          aria-label={fav ? t('စိတ်ကြိုက်မှ ဖယ်မည်') : t('သိမ်းထားမည်')}
          onClick={(e) => { e.stopPropagation(); toggle(p.id); }}>
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"
            fill={fav ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9"
            strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.29 1.51 4.04 3 5.5l7 7Z"/>
          </svg>
        </button>
        <ShareMenu url={`${window.location.origin}/properties/${p.id}`} title={p.title}
          trigger={
            <button type="button" className="pc-share" title={t('မျှဝေရန်')} aria-label={t('မျှဝေရန်')}>
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                <path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98" />
              </svg>
            </button>
          } />
        {wa && (
          <a className="pc-wa" href={`https://wa.me/${wa}?text=${encodeURIComponent(chatMessage(s, p))}`}
            target="_blank" rel="noreferrer" title={t('WhatsApp ဖြင့် ချက်ချင်း မေးမြန်းရန်')}
            onClick={(e) => e.stopPropagation()}>
            {/* ⬛ icon-size system — `--ic-wa` token cap (96×96 PNG → 19px) */}
            <IconImg size="wa" src="/icons/whatsapp.png" alt="WhatsApp" />
          </a>
        )}
        {call && (
          <a className="pc-call" href={`tel:${call}`} title={t('ဖုန်းခေါ်ရန်')}
            onClick={(e) => e.stopPropagation()}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92Z"/>
            </svg>
          </a>
        )}
      </div>
      <div className="pc-body">
        <Link to={`/properties/${p.id}`} className="pc-title">{p.title}</Link>
        <div className="pc-loc">
          {/* 🌐 နေရာနာမည် (တိုင်း/မြို့နယ်/ရပ်ကွက်) — ဒေတာတန်ဖိုး မထိ၊ ပြသချိန်တွင် ဘာသာပြန် */}
          <Meta Icon={IconPin} title={t('နေရာ')}>
            {[nameLabel(locNames, p.township), nameLabel(locNames, p.ward_village), nameLabel(locNames, p.region)]
              .filter(Boolean).join(', ') || t('နေရာမဖော်ပြရသေး')}
          </Meta>
          {p.latitude && p.longitude && (
            <a className="pc-nav" href={`https://www.google.com/maps/dir/?api=1&destination=${Number(p.latitude)},${Number(p.longitude)}`}
              target="_blank" rel="noreferrer" title={t('Google Maps လမ်းကြောင်းပြ (Navigate)')}
              aria-label={t('Google Maps လမ်းကြောင်းပြ')}
              onClick={(e) => e.stopPropagation()}>
              <IconNav width={15} height={15} aria-hidden="true" />
            </a>
          )}
        </div>
        <div className="pc-price">{priceText(p)}</div>
        <div className="pc-area"><Meta Icon={IconRuler} title={t('ဧရိယာ')}>{areaText(p)}</Meta></div>
        <div className="pc-feats">
          {p.bedrooms ? <Meta Icon={IconBed} title={t('အိပ်ခန်း')}>{p.bedrooms}</Meta> : null}
          {p.bathrooms ? <Meta Icon={IconBath} title={t('ရေချိုးခန်း')}>{p.bathrooms}</Meta> : null}
          {/* 🌐 data values are stored in Myanmar — translate at display time only */}
          {p.facing ? <Meta Icon={IconNav} title={t('မျက်နှာစာ')}>{t(p.facing)}</Meta> : null}
          {p.doc_type ? <Meta Icon={IconDoc} title={t('စာရွက်စာတမ်း')}>{t(p.doc_type)}</Meta> : null}
          <span style={{ marginLeft: 'auto', color: 'var(--text-3)', whiteSpace: 'nowrap' }} title="Last Update">
            <IconClock width={13} height={13} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 3 }} />{timeAgoShort(p.updated_at)}
          </span>
        </div>
      </div>
    </div>
  );
}

// ကတ်များစွာ (ဥပမာ စာရင်း ၁၂ ခု) ပါသော စာမျက်နှာတွင် parent re-render တိုင်း ကတ်အားလုံး ပြန်ဆောက်နေခြင်းကို ရှောင်ရန်
// (p ရည်ညွှန်း မပြောင်းသရွေ့ ကတ် ပြန်မဆောက်ပါ)
export default memo(PropCard);
