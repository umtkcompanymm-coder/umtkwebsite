import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, timeAgo, thumbUrl } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import MapDrawer from '../../components/MapDrawer.jsx';
import PropCard from '../../components/PropCard.jsx';
import SocialLinks from '../../components/SocialLinks.jsx';
import ChatButtons, { intlPhone, chatMessage } from '../../components/ChatButtons.jsx';
import PropertySocialLinks from '../../components/PropertySocialLinks.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { TYPE_LABELS, priceText, areaText, docMeta } from '../../components/Labels.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import ImgFallback from '../../components/ImgFallback.jsx';
import Lightbox from '../../components/Lightbox.jsx';
import Modal from '../../components/Modal.jsx';
import { useFavorites } from '../../hooks/useFavorites.js';

const fileUrl = (m) => m?.url || (m?.kind && m?.filename ? `/uploads/${m.kind}/${m.filename}` : '');

// 💰 ချေးငွေ/အရစ်ကျ တွက်စက် — တစ်နေရာတည်း (/loan-calculator စာမျက်နှာ) တွင် သုံးရန် ·
// Property Detail မှာ ဤစာရင်း၏ ဈေး/ငွေကြေးကို ယူပြီး စာမျက်နှာသို့ link ချိတ်သည် (multi-currency ပံ့ပိုး)
// ကီးဘုတ် (Enter/Space) ဖြင့်လည်း gallery item ကို ဖွင့်နိုင်ရန် — အတွင်းက ခလုတ်/link များကိုမူ မသက်ရောက်စေရ
const openOnKey = (fn) => (e) => {
  if (e.target !== e.currentTarget) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};

export default function SitePropertyDetail() {
  const { id } = useParams();
  const { settings } = useSettings() || {};
  const s = settings || {};
  const { toast } = useToast();
  const { t } = useLang();
  const { has, toggle } = useFavorites();
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ name: '', phone: '', email: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [lbIndex, setLbIndex] = useState(null);
  // Portrait ပုံ — hero (max-height 470 + cover crop) တွင် logo (အပေါ်ညာဘက်) နှင့် strip (အောက်) ဖြတ်ခံရမှု ရှောင်ရန်
  // အပေါ်မှ စပြ (logo ပေါ်သည်) — landscape ပုံကျ cover_pos အတိုင်း
  const [heroPortrait, setHeroPortrait] = useState(false);
  const [compare, setCompare] = useState(null); // ဈေးနှိုင်းယှဉ် (အမျိုးအစားတူ + အကျယ်အလိုက်)
  // 🚩 Report — scam/spam သတင်းပို့ (anti-scam)
  const [reportOpen, setReportOpen] = useState(false);
  const [reportForm, setReportForm] = useState({ reason: '', details: '', name: '', phone: '' });
  const [reportBusy, setReportBusy] = useState(false);

  const REPORT_REASONS = [
    t('အတုအယောင် / မရှိသော စာရင်း'),
    t('ဈေးနှုန်း လှည့်ဖြားမှု'),
    t('Spam / ကြော်ငြာ လွန်း'),
    t('သတင်း မမှန်ကန်သော အချက်အလက်'),
    t('အခြား'),
  ];

  const submitReport = async (e) => {
    e.preventDefault();
    if (!reportForm.reason) { toast(t('အကြောင်းရင်း ရွေးပါ'), 'warning'); return; }
    setReportBusy(true);
    try {
      await api.post(`/api/public/properties/${p.id}/report`, reportForm);
      toast(t('သတင်းပို့ပြီးပါပြီ — စီမံခန့်ခွဲသူအဖွဲ့က စစ်ဆေးပါမည်'), 'success');
      setReportOpen(false);
      setReportForm({ reason: '', details: '', name: '', phone: '' });
    } catch (err) { toast(err.message, 'error'); } finally { setReportBusy(false); }
  };

  useEffect(() => {
    api.get(`/api/public/properties/${id}`).then(setData).catch(() => setData(null));
    // ဈေးနှိုင်းယှဉ် badge — အမျိုးအစားတူ + အကျယ်အလိုက် (per-sqft) ယှဉ်တွက်
    api.get('/api/public/ai/price-compare?property_id=' + id)
      .then((j) => setCompare(j && j.ok ? j : null))
      .catch(() => {});
  }, [id]);

  // SEO — per-property title/description + Open Graph (Facebook share ၌ ပုံပါပြမည်)
  useEffect(() => {
    if (!data) return;
    const p = data.property;
    const photo = data.media.find((m) => m.kind === 'photo');
    const company = s.company_name || 'အိမ်ခြံမြေစနစ်';
    const kind = p.purpose === 'rent' ? t('ငှားရန်') : p.purpose === 'both' ? t('ရောင်း/ငှား') : t('ရောင်းရန်');
    const title = p.title + ' — ' + kind + ' | ' + company;
    const desc = (p.title + ' (' + (p.code || '') + ') ' + kind + ' ' + t('အိမ်ခြံမြေ') + ' — ' + (p.township ? p.township + ', ' : '') + (p.ward_village ? p.ward_village + ', ' : '') + (p.region || '') + (p.area_value ? ' · ' + areaText(p) : '') + (p.price ? ' · ' + priceText(p) : '')).slice(0, 200);
    document.title = title;
    const setMeta = (name, val) => {
      let el = document.head.querySelector('meta[' + (name.startsWith('og:') ? 'property' : 'name') + '="' + name + '"]');
      if (!el) { el = document.createElement('meta'); el.setAttribute(name.startsWith('og:') ? 'property' : 'name', name); document.head.appendChild(el); }
      el.setAttribute('content', val);
    };
    setMeta('og:title', title);
    setMeta('og:description', desc);
    setMeta('og:url', window.location.href);
    setMeta('og:image', photo ? photo.url : '/icons/icon-512.png');
    setMeta('description', desc);
    // 🔍 Schema.org — RealEstateListing (Google rich result: ဈေး/ပုံ/နေရာ)
    try {
      const priceNum = Number(p.price || p.rent_price || 0);
      const priceCur = p.currency || 'MMK';
      const schema = {
        '@context': 'https://schema.org/',
        '@type': 'RealEstateListing',
        name: p.title,
        url: window.location.href,
        description: desc,
        image: photo ? photo.url : undefined,
        datePosted: (p.created_at || '').slice(0, 10),
        offers: {
          '@type': 'Offer',
          price: priceNum || undefined,
          priceCurrency: priceCur,
          availability: 'https://schema.org/InStock',
        },
        address: {
          '@type': 'PostalAddress',
          addressLocality: p.township || undefined,
          addressRegion: p.region || undefined,
          addressCountry: 'MM',
        },
      };
      if (p.latitude && p.longitude) {
        schema.geo = { '@type': 'GeoCoordinates', latitude: Number(p.latitude), longitude: Number(p.longitude) };
      }
      const el = document.createElement('script');
      el.type = 'application/ld+json';
      el.id = 'prop-jsonld';
      el.textContent = JSON.stringify(schema).replace(/</g, '\\u003c');
      document.head.appendChild(el);
      return () => { document.title = t('အိမ်ခြံမြေစီမံခန့်ခွဲမှုစနစ်'); document.getElementById('prop-jsonld')?.remove(); };
    } catch {
      return () => { document.title = t('အိမ်ခြံမြေစီမံခန့်ခွဲမှုစနစ်'); };
    }
  }, [data, s, t]);

  if (!data) return <PageSkeleton variant="detail" />;
  const p = data.property;
  // ဈေးနှိုင်းယှဉ် badge — အမျိုးအစားတူ + အကျယ်အလိုက် (per-sqft) ယှဉ်
  const lakh = (n) => Math.round(Number(n) / 100000).toLocaleString();
  const BASIS_LABEL = { type_area: `${t('အကျယ်အလိုက်')}`, type: t('အမျိုးအစားတူ') };
  let priceBadge = null;
  if (compare) {
    const d = compare.diff_pct;
    // township basis ဆို — အမျိုးအစား မခွဲထားလို့ "မြို့နယ် ပျမ်းမျှ" ဟု တိုတိုပြ (type/basis မထည့်)
    const base = compare.basis === 'township'
      ? `${t('ဒီမြို့နယ်')} ${t('ပျမ်းမျှ')} ${lakh(compare.estimate)} ${t('သိန်း')}`
      : `${t('ဒီမြို့နယ်')} · ${TYPE_LABELS[compare.type] || compare.type} (${BASIS_LABEL[compare.basis] || compare.basis}) ${t('ပျမ်းမျှ')} ${lakh(compare.estimate)} ${t('သိန်း')}`;
    if (Math.abs(d) <= 5) priceBadge = { kind: 'eq', text: `${base} — ${t('ဈေးက ပျမ်းမျှနဲ့ ညီပါတယ်')}` };
    else if (d < 0) priceBadge = { kind: 'good', text: `${base} — ${t('ဒီစာရင်းက')} ${Math.abs(Math.round(d))}% ${t('သက်သာပါတယ်')}` };
    else priceBadge = { kind: 'high', text: `${base} — ${t('ဒီစာရင်းက')} ${Math.round(d)}% ${t('မြင့်ပါတယ်')}` };
    if (compare.sample < 3) priceBadge.text += ` · (${t('နှိုင်းယှဉ်စာရင်း')} ${compare.sample})`;
  }
  const photos = data.media.filter((m) => m.kind === 'photo');
  const videos = data.media.filter((m) => m.kind === 'video');
  const docs = data.media.filter((m) => m.kind === 'document');
  const mediaItems = [...photos, ...videos, ...docs];
  // Hero — ဓာတ်ပုံ/ဗီဒီယို ပြရန် — ဓာတ်ပုံရှိလျှင် ဓာတ်ပုံ၊ မရှိလျှင် ဗီဒီယိုကို hero တွင် ပြမည်
  const heroMedia = photos[0] || videos[0] || null;
  const heroIsVideo = heroMedia && heroMedia.kind === 'video';
  const hasCustomHeroCoverPos = heroMedia?.cover_pos && heroMedia.cover_pos !== '50% 50%';
  // Company Logo overlay — ပုံပြချိန် ထောင့်မှာ (photo_watermark ဖွင့်ထားမှ) — ဖိုင်ထဲ မရိုက်တော့ပါ
  const wmOn = String(s.photo_watermark ?? '1') !== '0';

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) { toast(t('အမည် ထည့်ပါ'), 'warning'); return; }
    if (!form.phone.trim() && !form.email.trim()) { toast(t('ဖုန်း သို့မဟုတ် အီးမေးလ် ထည့်ပါ'), 'warning'); return; }
    setBusy(true);
    try {
      await api.post('/api/public/inquiries', { ...form, property_id: p.id });
      toast(t('ပေးပို့ပြီးပါပြီ — မကြာမီ ပြန်လည် ဆက်သွယ်ပါမည်'));
      setForm({ name: '', phone: '', email: '', message: '' });
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="site-detail-wrap">
        {/* Hero — ကလစ်လိုက်လျှင် ပုံအကြီး (lightbox) ဖွင့်သည် — hover တွင် ချဲ့ကြည့်ရန် အချက်ပြ */}
        <div
          className="site-detail-hero"
          role="button"
          tabIndex={0}
          aria-label={(heroMedia?.original_name) || p.title}
          onClick={() => mediaItems.length > 0 && setLbIndex(0)}
          onKeyDown={openOnKey(() => mediaItems.length > 0 && setLbIndex(0))}
        >
          {heroIsVideo ? (
            <video src={fileUrl(heroMedia)} muted loop playsInline autoPlay className="site-hero-video" />
          ) : heroMedia ? (
            <ImgFallback src={fileUrl(heroMedia)} alt={p.title} fallback="🏠" fallbackStyle={{ background: 'var(--bg)', fontSize: 90, minHeight: 300, maxHeight: 470, width: '100%', height: '100%' }} imgStyle={{ objectPosition: (!hasCustomHeroCoverPos && heroPortrait) ? '50% 0%' : (heroMedia?.cover_pos || '50% 50%') }} onLoad={(e) => { const el = e.currentTarget; if (el.naturalHeight > el.naturalWidth * 1.05) setHeroPortrait(true); }} />
          ) : (
            <div style={{ background: 'var(--bg)', minHeight: 300, maxHeight: 470, width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 90 }}>🏠</div>
          )}
          {!heroIsVideo && s.logo && wmOn && <img className="wm-logo tl" src={s.logo} alt="" aria-hidden="true" />}
          {mediaItems.length > 0 && <span className="hero-zoom">🔍 {t('ချဲ့ကြည့်ရန်')}</span>}
          {mediaItems.length > 1 && <span className="hero-count">📷 {mediaItems.length}</span>}
        </div>

        <div className="site-detail-body">
        <div>
          <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
            <span className="badge badge-available">{p.purpose === 'rent' ? t('ငှားရန်') : p.purpose === 'both' ? t('ရောင်း/ငှား') : t('ရောင်းရန်')}</span>
            <span className={`badge badge-${p.type}`}>{TYPE_LABELS[p.type]}</span>
            <span className="badge badge-pending">{p.code}</span>
            <span className="badge" style={{ background: 'var(--bg)', color: 'var(--text-3)' }}>🕒 {timeAgo(p.updated_at)}</span>
            <button type="button" className={`btn btn-sm ${has(p.id) ? 'btn-accent' : 'btn-outline'}`}
              onClick={() => toggle(p.id)}
              title={has(p.id) ? t('စိတ်ကြိုက်မှ ဖယ်မည်') : t('သိမ်းထားမည်')}>
              {has(p.id) ? '❤️' : '🤍'} {has(p.id) ? t('သိမ်းပြီး') : t('သိမ်းထားမည်')}
            </button>
          </div>
          <h1>{p.title}</h1>
          <div className="mb-3">
            <div className="text-2">📍 {[p.region, p.township, p.ward_village, p.street].filter(Boolean).join('၊ ') || t('နေရာမဖော်ပြရသေး')}</div>
            {p.address && <div className="text-sm" style={{ color: 'var(--text-3)', marginTop: 2 }}>📌 {p.address}</div>}
          </div>

          <div className="card card-pad mb-4">
            <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div className="text-3 text-sm">{t('ဈေးနှုန်း')}</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--brand-600)' }}>{priceText(p)}</div>
                {priceBadge && (
                  <div className={`price-badge ${priceBadge.kind}`} title={t('ဒီမြို့နယ်ရှိ အခြားစာရင်းများ၏ ပျမ်းမျှနှင့် နှိုင်းယှဉ်ချက်')}>
                    📊 {priceBadge.text}
                  </div>
                )}
              </div>
              <div>
                <div className="text-3 text-sm">{t('ဧရိယာ')}</div>
                <div className="bold">{areaText(p)}</div>
              </div>
              <div>
                <div className="text-3 text-sm">{t('ကြည့်ရှုမှု')}</div>
                <div className="bold">{p.views} {t('ကြိမ်')}</div>
              </div>
            </div>
          </div>

          {p.price ? (
            <Link to={`/loan-calculator?price=${encodeURIComponent(p.price)}&currency=${encodeURIComponent(p.currency || 'MMK')}`}
              className="card card-pad mb-4 loan-calc-link" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, textDecoration: 'none', color: 'var(--text-1)' }}>
              <span>
                <span className="bold">💰 {t('ချေးငွေ/အရစ်ကျ တွက်စက်')}</span>
                <span className="muted text-sm" style={{ display: 'block', marginTop: 2 }}>{t('ဤစာရင်း၏ ဈေးဖြင့် လစဉ် ဆပ်ရမည့်ငွေ ခန့်မှန်းရန်')}</span>
              </span>
              <span className="btn btn-outline btn-sm" style={{ flexShrink: 0 }}>{t('ဖွင့်ကြည့်ရန်')} →</span>
            </Link>
          ) : null}

          <div className="spec-grid mb-4">
            {p.bedrooms ? <div className="spec-item"><div className="k">{t('အိပ်ခန်း')}</div><div className="v">🛏 {p.bedrooms}</div></div> : null}
            {p.bathrooms ? <div className="spec-item"><div className="k">{t('ရေချိုးခန်း')}</div><div className="v">🛁 {p.bathrooms}</div></div> : null}
            {p.floors ? <div className="spec-item"><div className="k">{t('အထပ်')}</div><div className="v">{p.floors}</div></div> : null}
            {p.facing ? <div className="spec-item"><div className="k">{t('မျက်နှာမူ')}</div><div className="v">🧭 {p.facing}</div></div> : null}
            {p.polygon_area_acres ? <div className="spec-item"><div className="k">{t('မြေပုံဧရိယာ')}</div><div className="v">{Number(p.polygon_area_acres).toLocaleString(undefined, { maximumFractionDigits: 3 })} {t('ဧက')}</div></div> : null}
          </div>

          {p.description && (
            <div className="card card-pad mb-4">
              <div className="card-title">{t('ဖော်ပြချက်')}</div>
              <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{p.description}</p>
            </div>
          )}

          {(p.tags || []).length > 0 && (
            <div className="row mb-4" style={{ gap: 6, flexWrap: 'wrap' }}>
              {(p.tags || []).map((t) => <span key={t} className="pill active" style={{ cursor: 'default' }}>{t}</span>)}
            </div>
          )}

          {(p.polygon || (p.latitude && p.longitude)) && (
            <div className="mb-4">
              <div className="card-title">{t('မြေပုံပေါ်တွင် ကြည့်ရန်')}</div>
              <div className="site-map-card">
                <MapDrawer polygon={p.polygon} latlng={p.latitude && p.longitude ? [Number(p.latitude), Number(p.longitude)] : null} readOnly showToolbar={false} searchable={false} height={340} priceText={priceText(p)} />
              </div>
            </div>
          )}

          {(videos.length > 0 || docs.length > 0 || photos.length > 1) && (
            <div className="mb-4">
              <div className="row-between" style={{ marginBottom: 12 }}>
                <div className="card-title" style={{ margin: 0 }}>{t('ဓာတ်ပုံ/ဗီဒီယို/စာရွက်စာတမ်း')} <span className="muted" style={{ fontSize: 13 }}>({mediaItems.length})</span></div>
                {mediaItems.length > 0 && (
                  <button type="button" className="btn btn-sm btn-outline" onClick={() => setLbIndex(0)}>🔍 {t('အားလုံး ကြည့်ရန်')}</button>
                )}
              </div>
              <div className="site-gallery">
                {photos.map((m, k) => (
                  <div key={m.id} role="button" tabIndex={0} className="gallery-item" onClick={() => setLbIndex(k)} onKeyDown={openOnKey(() => setLbIndex(k))} aria-label={m.original_name || `${t('ဓာတ်ပုံ')} ${k + 1}`}>
                    <ImgFallback src={thumbUrl(fileUrl(m))} alt="" fallbackClass="gallery-item-fb" />
                    {s.logo && wmOn && <img className="wm-logo tr" src={s.logo} alt="" aria-hidden="true" />}
                    <span className="g-zoom" title={t('ချဲ့ကြည့်ရန်')}>🔍</span>
                    {photos.length > 1 && k > 0 && <span className="g-index">{k + 1}</span>}
                  </div>
                ))}
                {videos.map((m, k) => (
                  <div key={m.id} role="button" tabIndex={0} className="gallery-item gallery-item-video" onClick={() => setLbIndex(photos.length + k)} onKeyDown={openOnKey(() => setLbIndex(photos.length + k))} aria-label={m.original_name || t('ဗီဒီယို')}>
                    <video src={fileUrl(m)} muted preload="metadata" className="gallery-video-thumb" />
                    <span className="g-video"><i>▶</i></span>
                  </div>
                ))}
              </div>
              {docs.length > 0 && (
                <div className="doc-list mt-3">
                  {docs.map((m, k) => {
                    const dm = docMeta(m.original_name);
                    return (
                      <div key={m.id} role="button" tabIndex={0} className="doc-item" onClick={() => setLbIndex(photos.length + videos.length + k)} onKeyDown={openOnKey(() => setLbIndex(photos.length + videos.length + k))} aria-label={m.original_name}>
                        <span className="doc-ic" style={{ background: dm.color + '1a', color: dm.color }}>{dm.icon}</span>
                        <div className="flex-1" style={{ minWidth: 0 }}>
                          <div className="text-sm bold ellipsis">{m.original_name}</div>
                          <div className="text-xs muted">{dm.ext.toUpperCase()} {t('ဖိုင်')}</div>
                        </div>
                        <span className="g-zoom small" title={t('ကြည့်ရန်')}>👁</span>
                        <button className="doc-dl" title={t('ဒေါင်းလုဒ်')} onClick={(e) => { e.stopPropagation(); window.open(fileUrl(m), '_blank'); }}>⬇</button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="site-side">
          <div className="site-inquiry">
            {/* h2 — page h1 နောက် heading ဆက်ရန် (h1→h3 skip ကို ရှောင် — Lighthouse heading-order) */}
            <h2>{t('စိတ်ဝင်စားပါသလား?')}</h2>
            <p className="text-sm muted">{t('ဤအိမ်ခြံမြေအကြောင်း အသေးစိတ် သိလိုပါက ဖောင်ဖြည့်၍ ပေးပို့ပါ — မကြာမီ ဆက်သွယ်ပါမည်။')}</p>
            {p.owner_user_id && !p.direct_contact && (
              <div className="alert" style={{ fontSize: 13, marginBottom: 12 }}>🛡️ {t('ဤစာရင်းကို UMTK အဖွဲ့မှ တဆင့် ဆက်သွယ်ပေးပါမည်')}</div>
            )}
            <form onSubmit={submit}>
              <div className="field"><label htmlFor="inq-d-name">{t('အမည် *')}</label><input id="inq-d-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="field"><label htmlFor="inq-d-phone">{t('ဖုန်းနံပါတ်')}</label><input id="inq-d-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
              <div className="field"><label htmlFor="inq-d-email">{t('အီးမေးလ်')}</label><input id="inq-d-email" className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
              <div className="field"><label htmlFor="inq-d-msg">{t('မက်ဆေ့ချ်')}</label><textarea id="inq-d-msg" className="textarea" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></div>
              <button className="btn btn-primary btn-block" disabled={busy}>{busy ? t('ပေးပို့နေသည်…') : t('ပေးပို့မည်')}</button>
            </form>
          </div>

          {p.owner_user_id && (
            <div className="card card-pad mt-4">
              <div className="card-title">🏪 {t('စာရင်းတင်သူ')} {p.owner?.verified && <span title="Verified" style={{ color: '#1d4ed8' }}>✔️</span>}</div>
              {p.direct_contact && p.owner ? (
                <>
                  <p className="text-sm" style={{ marginBottom: 8 }}><b>{p.owner.name}</b>{p.owner.agency ? ` — ${p.owner.agency}` : ''}</p>
                  {p.owner.phone && (
                    <div className="chat-btns" style={{ marginBottom: 8 }}>
                      <a className="chat-btn chat-call" href={`tel:${p.owner.phone}`}>📞 <span>{p.owner.phone}</span></a>
                      <a className="chat-btn chat-whatsapp" href={`https://wa.me/${intlPhone(p.owner.phone)}?text=${encodeURIComponent(chatMessage(s, p))}`} target="_blank" rel="noreferrer">
                        <img className="chat-btn-img" src="/icons/whatsapp.png" alt="WhatsApp" /><span>WhatsApp</span>
                      </a>
                    </div>
                  )}
                  {p.owner.email && <p className="text-sm muted" style={{ marginBottom: 10 }}>✉️ {p.owner.email}</p>}
                </>
              ) : (
                <p className="text-sm muted" style={{ marginBottom: 10 }}>🛡️ {t('ဤစာရင်းကို UMTK အဖွဲ့မှ တဆင့် ဆက်သွယ်ပေးပါမည် — အကျိုးဆောင်၏ တိုက်ရိုက် ဆက်သွယ်ရန် မရရှိနိုင်သေးပါ')}</p>
              )}
              <Link to={`/agent/${p.owner_user_id}`} className="btn btn-outline btn-block">{t('🏪 အကျိုးဆောင် ပရိုဖိုင် ကြည့်ရန် →')}</Link>
            </div>
          )}

          <div className="card card-pad mt-4">
            <div className="card-title">{t('📱 ချက်ချင်း မေးမြန်းရန်')}</div>
            <p className="text-sm muted" style={{ marginBottom: 10 }}>{t('အိမ်ခြံမြေနာမည်ပါပြီး — ခလုတ်နှိပ်လိုက်ရုံဖြင့် ဖုန်းအက်ပ်တွင် ဖွင့်ပေးပါမည်')}</p>
            <ChatButtons s={s} p={p} />
            <PropertySocialLinks p={p} />
            <div className="col text-sm" style={{ marginTop: 14 }}>
              <SocialLinks s={s} withPhoneEmail />
            </div>
          </div>

          <div className="text-center" style={{ marginTop: 14 }}>
            <button type="button" className="btn-link muted" style={{ fontSize: 12.5 }} onClick={() => setReportOpen(true)}>
              🚩 {t('ဤစာရင်းကို သတင်းပို့ရန်')}
            </button>
          </div>
        </div>
        </div>
      </div>

      {data.related.length > 0 && (
        <section className="site-section" style={{ paddingTop: 10 }}>
          <h2>{t('ဆင်တူသော အိမ်ခြံမြေများ')}</h2>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
            {data.related.map((p) => <PropCard key={p.id} p={p} />)}
          </div>
        </section>
      )}

      {lbIndex !== null && mediaItems.length > 0 && (
        <Lightbox items={mediaItems} index={lbIndex} onClose={() => setLbIndex(null)} />
      )}

      <Modal open={reportOpen} onClose={() => setReportOpen(false)} title={t('🚩 စာရင်း သတင်းပို့ခြင်း')}>
        <form onSubmit={submitReport}>
          <div className="field">
            <label htmlFor="rep-reason">{t('အကြောင်းရင်း *')}</label>
            <select id="rep-reason" className="select" value={reportForm.reason} onChange={(e) => setReportForm({ ...reportForm, reason: e.target.value })}>
              <option value="">{t('— ရွေးပါ —')}</option>
              {REPORT_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rep-details">{t('အသေးစိတ် (ရွေးချယ်နိုင်)')}</label>
            <textarea id="rep-details" className="textarea" rows={3} value={reportForm.details} onChange={(e) => setReportForm({ ...reportForm, details: e.target.value })} placeholder="…" />
          </div>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="field">
              <label htmlFor="rep-name">{t('အမည်')}</label>
              <input id="rep-name" className="input" value={reportForm.name} onChange={(e) => setReportForm({ ...reportForm, name: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="rep-phone">{t('ဖုန်းနံပါတ်')}</label>
              <input id="rep-phone" className="input" value={reportForm.phone} onChange={(e) => setReportForm({ ...reportForm, phone: e.target.value })} />
            </div>
          </div>
          <button className="btn btn-primary btn-block" disabled={reportBusy} type="submit">
            {reportBusy ? t('ပေးပို့နေသည်…') : t('🚩 သတင်းပို့မည်')}
          </button>
        </form>
      </Modal>
    </div>
  );
}
