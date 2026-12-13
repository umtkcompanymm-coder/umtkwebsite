import { Suspense, lazy, useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, timeAgo, thumbUrl } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import PropCard from '../../components/PropCard.jsx';
import { EmptyState, ErrorState } from '../../components/EmptyState.jsx';
import SocialLinks from '../../components/SocialLinks.jsx';
import ChatButtons, { intlPhone, chatMessage } from '../../components/ChatButtons.jsx';
import PropertySocialLinks from '../../components/PropertySocialLinks.jsx';
import IconImg from '../../components/IconImg.jsx';
import { PageSkeleton, SkMap } from '../../components/Skeleton.jsx';
import { TYPE_LABELS, priceText, areaText, perSqftText, docMeta } from '../../components/Labels.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { statusLabelKey, statusBadgeClass, isUnavailable } from '../../lib/propertyStatus.js';
import { useLocationLabels, nameLabel } from '../../lib/locationNames.js';
import ImgFallback from '../../components/ImgFallback.jsx';
import Lightbox from '../../components/Lightbox.jsx';
import Modal from '../../components/Modal.jsx';
import ShareMenu from '../../components/ShareMenu.jsx';
import { useFavorites } from '../../hooks/useFavorites.js';
import { coverStyle } from '../../lib/cover.js';

// 🗺 မြေပုံ (MapDrawer — leaflet + leaflet-draw + turf) ကို lazy ခွဲသည် — ဤစာမျက်နှာ၏ ပထမ paint
// (ခေါင်းစဉ်/ဓာတ်ပုံ/ဈေးနှုန်း) ကို ထို chunk များ မစောင့်စေရ။ မြေပုံသည် စာမျက်နှာအောက်ပိုင်း
// (ဖော်ပြချက်/ဓာတ်ပုံ အောက်) တွင် ရှိသဖြင့် အမြင့် 340px ကို placeholder ဖြင့် ကြိုထားသည် —
// chunk ရောက်လာချိန် layout shift မဖြစ်ပါ။
const MapDrawer = lazy(() => import('../../components/MapDrawer.jsx'));
import { useAuth } from '../../context/AuthContext.jsx';
import { inquirySchema, reportSchema, parseOr400 } from '../../../../shared/schemas.js';
import { IconBed, IconBath, IconBuilding, IconNav, IconRuler, IconWidth, IconTag, IconDoc, IconMoney, IconSparkle } from '../../components/Icons.jsx';

const fileUrl = (m) => m?.url || (m?.kind && m?.filename ? `/uploads/${m.kind}/${m.filename}` : '');
// 🔐 F-07 — document ဖိုင်များသည် public static မှ မရတော့ပါ — login စစ်သော API မှတဆင့်သာ ဒေါင်းလုဒ်ရမည်
const docUrl = (m) => `/api/media/document/property_media/${m?.id}`;

// 💰 ချေးငွေ/အရစ်ကျ တွက်စက် — လစဉ် ဆပ်ရမည့်ငွေ ခန့်မှန်း
// သိန်းဖြင့် ဈေးထည့် (lakh = 100,000 ကျပ်) · down payment % · သက်တမ်း (နှစ်) · အတိုးနှုန်း (%/နှစ်)
function MortgageCalculator({ p }) {
  const { t } = useLang();
  const kyat = (lakh) => Math.round(Number(lakh) * 100000).toLocaleString();
  const priceLakh = Math.round((Number(p.price) || 0) / 100000);
  const [open, setOpen] = useState(false);
  const [downPct, setDownPct] = useState(30);
  const [years, setYears] = useState(10);
  const [rate, setRate] = useState(10);
  if (!priceLakh) return null;
  const loanLakh = Math.max(0, priceLakh * (1 - downPct / 100));
  const r = rate / 100 / 12;
  const n = years * 12;
  const monthly = r > 0 && n > 0 && loanLakh > 0 ? Math.round((loanLakh * r) / (1 - Math.pow(1 + r, -n))) : 0;
  return (
    <div className="card card-pad mb-4">
      <button type="button" className="card-title" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '1.05em', textAlign: 'left' }}
        onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        💰 {t('ချေးငွေ/အရစ်ကျ တွက်စက်')} {open ? '▴' : '▾'}
      </button>
      {open && (
        <div className="mt-3">
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <div className="field" style={{ flex: '1 1 160px' }}>
              <label>{t('အိမ်ခြံမြေဈေး (သိန်း)')}</label>
              <input className="input" type="number" value={priceLakh} disabled />
            </div>
            <div className="field" style={{ flex: '1 1 160px' }}>
              <label>{t('ငွေသွင်း (%)')}</label>
              <input className="input" type="number" min="0" max="100" value={downPct} onChange={(e) => setDownPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
            </div>
            <div className="field" style={{ flex: '1 1 140px' }}>
              <label>{t('သက်တမ်း (နှစ်)')}</label>
              <input className="input" type="number" min="1" max="30" value={years} onChange={(e) => setYears(Math.min(30, Math.max(1, Number(e.target.value) || 1)))} />
            </div>
            <div className="field" style={{ flex: '1 1 140px' }}>
              <label>{t('အတိုးနှုန်း (%/နှစ်)')}</label>
              <input className="input" type="number" min="1" max="30" step="0.5" value={rate} onChange={(e) => setRate(Math.min(30, Math.max(1, Number(e.target.value) || 1)))} />
            </div>
          </div>
          <div className="mt-3" style={{ padding: 12, borderRadius: 10, background: 'color-mix(in srgb, var(--brand) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 25%, transparent)' }}>
            <div className="text-sm muted">{t('ခန့်မှန်း လစဉ် ဆပ်ရမည့်ငွေ')} ({t('ခန့်မှန်းချက်သာ')})</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: 'var(--brand-600)' }}>
              {monthly.toLocaleString()} {t('သိန်း')} <span className="muted" style={{ fontSize: 14, fontWeight: 400 }}>(≈ {kyat(monthly)} {t('ကျပ်')})</span>
            </div>
            <div className="text-xs muted mt-2">
              {t('ချေးငွေ')}: {loanLakh.toLocaleString()} {t('သိန်း')} · {t('ငွေသွင်း')}: {Math.round(priceLakh * downPct / 100).toLocaleString()} {t('သိန်း')}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
// ကီးဘုတ် (Enter/Space) ဖြင့်လည်း gallery item ကို ဖွင့်နိုင်ရန် — အတွင်းက ခလုတ်/link များကိုမူ မသက်ရောက်စေရ
const openOnKey = (fn) => (e) => {
  if (e.target !== e.currentTarget) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};

export default function SitePropertyDetail() {
  const { id } = useParams();
  // 🌐 နေရာနာမည် ဘာသာပြန် map (တိုင်း/မြို့နယ်/ရပ်ကွက်) — ဒေတာတန်ဖိုး မထိ
  const locNames = useLocationLabels();
  const { settings } = useSettings() || {};
  const s = settings || {};
  const { toast } = useToast();
  const { t, lang } = useLang();
  const { has, toggle } = useFavorites();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ name: '', phone: '', email: '', message: '' });
  // Track C1 — အကောင့်ဝင်ထားလျှင် မေးမြန်းရေး form ကို အကောင့်မှ ကိုယ်ရေးအချက်အလက်ဖြင့် အလိုအလျောက် ဖြည့်ပေး
  useEffect(() => {
    if (user) {
      setForm((f) => ({
        ...f,
        name: f.name || user.full_name || '',
        phone: f.phone || user.phone || '',
        email: f.email || user.email || '',
      }));
    }
  }, [user]);
  const [busy, setBusy] = useState(false);
  const [lbIndex, setLbIndex] = useState(null);
  // Portrait ပုံ — hero (max-height 470 + cover crop) တွင် logo (အပေါ်ညာဘက်) နှင့် strip (အောက်) ဖြတ်ခံရမှု ရှောင်ရန်
  // အပေါ်မှ စပြ (logo ပေါ်သည်) — landscape ပုံကျ cover_pos အတိုင်း
  const [heroPortrait, setHeroPortrait] = useState(false);
  const [compare, setCompare] = useState(null); // ဈေးနှိုင်းယှဉ် (အမျိုးအစားတူ + အကျယ်အလိုက်)
  // 🚩 Report — scam/မှားယွင်းမှု သတင်းပို့ (anti-scam) — admin PropertyReportsPage (/app/property-reports) သို့ ဝင်သည်
  const [reportOpen, setReportOpen] = useState(false);
  const [reportForm, setReportForm] = useState({ reason: '', details: '', name: '', phone: '' });
  const [reportBusy, setReportBusy] = useState(false);

  // 🐛 Audit F-01 — မရှိသော ID တွင် skeleton အမြဲ လည်ခဲ့သည် (data=null ကို "loading" နှင့် မခွဲခဲ့လို့)။
  // ယခု notFound ကို သီးသန့် မှတ်ပြီး "မတွေ့ပါ" + စာရင်းသို့ ပြန် လင့် ပြသည်
  const [notFound, setNotFound] = useState(false);
  // 🩺 load error — 404 (မရှိ) ကို "မတွေ့ပါ" · အခြား error (500/network) ကို notFound နှင့် မရောစေရန်
  // (ယခင် catch-all က 500/network ကိုပါ "မတွေ့ပါ" ပြ၍ ဘာဖြစ်နေမှန်း မသိရ)
  const [loadErr, setLoadErr] = useState('');
  useEffect(() => {
    setNotFound(false);
    setLoadErr('');
    api.get(`/api/public/properties/${id}`)
      .then((d) => { setData(d); setNotFound(false); setLoadErr(''); })
      .catch((e) => {
        setData(null);
        if (e?.status === 404) setNotFound(true);
        else setLoadErr(e?.message || '');
      });
    // ဈေးနှိုင်းယှဉ် badge — အမျိုးအစားတူ + အကျယ်အလိုက် (per-sqft) ယှဉ်တွက်
    api.get('/api/public/ai/price-compare?property_id=' + id)
      .then((j) => setCompare(j && j.ok ? j : null))
      .catch(() => {});
    // 🌐 lang — ခေါင်းစဉ်/ဖော်ပြချက်/နေရာ (DB ဘာသာပြန်) ပါ ပြန်ဆွဲ
  }, [id, lang]);

  // SEO — per-property title/description + Open Graph (Facebook share ၌ ပုံပါပြမည်)
  useEffect(() => {
    if (!data) return;
    const p = data.property;
    const photo = data.media.find((m) => m.kind === 'photo');
    const company = s.company_name || 'အိမ်ခြံမြေစနစ်';
    // 🏷 မျှဝေ (share/OG) ခေါင်းစဉ်တွင်လည်း အခြေအနေကို လိုက်နာရမည် — ရောင်းပြီး ဖြစ်နေလျှင်
    // “ရောင်းရန်” ဟု မဟုတ်ဘဲ “ရောင်းပြီး” ဟု ပေါ်ရသည် (၂០၂၆-၁၀-၁၂)
    const kind = t(statusLabelKey(p));
    const title = p.title + ' — ' + kind + ' | ' + company;
    const desc = (p.title + ' (' + (p.code || '') + ') ' + kind + ' ' + t('အိမ်ခြံမြေ') + ' — ' + (p.township ? p.township + ', ' : '') + (p.ward_village ? p.ward_village + ', ' : '') + (p.region || '') + (p.area_value ? ' · ' + areaText(p) : '') + (p.price ? ' · ' + priceText(p) : '')).slice(0, 200);
    document.title = title;
    const setMeta = (name, val) => {
      let el = document.head.querySelector('meta[' + (name.startsWith('og:') ? 'property' : 'name') + '="' + name + '"]');
      if (!el) { el = document.createElement('meta'); el.setAttribute(name.startsWith('og:') ? 'property' : 'name', name); document.head.appendChild(el); }
      el.setAttribute('content', val);
    };
    // og:image သည် absolute URL ဖြစ်ရမည် — Facebook/Telegram crawler များက relative ကို မဖတ်နိုင်
    const absUrl = (u) => (u && /^https?:/i.test(u) ? u : window.location.origin + u);
    setMeta('og:title', title);
    setMeta('og:description', desc);
    setMeta('og:url', window.location.href);
    setMeta('og:image', photo ? absUrl(photo.url) : absUrl('/icons/icon-512.png'));
    setMeta('og:type', 'website');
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
        image: photo ? absUrl(photo.url) : undefined,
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

  if (!data) {
    if (notFound) {
      return (
        <div className="site-page">
          <EmptyState icon="🔍" title={t('ဤအိမ်ခြံမြေ မတွေ့ပါ')}
            hint={t('ဖျက်ပြီး ဖြစ်နိုင်သည် (သို့) လင့် မှားနေသည်။')}
            action={<Link to="/properties" className="btn btn-primary">{t('အိမ်ခြံမြေ စာရင်းသို့ ပြန်')}</Link>} />
        </div>
      );
    }
    if (loadErr) {
      return (
        <div className="site-page">
          <ErrorState message={loadErr} onRetry={() => window.location.reload()} retryLabel={t('ပြန်ကြိုးစားရန်')}>
            <Link to="/properties" className="btn btn-primary">{t('အိမ်ခြံမြေ စာရင်းသို့ ပြန်')}</Link>
          </ErrorState>
        </div>
      );
    }
    return <PageSkeleton variant="detail" />;
  }
  const p = data.property;
  // 🚩 Report အကြောင်းရင်း ရွေးစရာများ (reason တန်ဖိုး = ရွေးလိုက်သည့် ဘာသာစကား အတိုင်း သိမ်းသည်)
  const REPORT_REASONS = [
    t('အတုအယောင် / မရှိသော စာရင်း'),
    t('ဈေးနှုန်း လှည့်ဖြားမှု'),
    t('Spam / ကြော်ငြာ လွန်း'),
    t('သတင်း မမှန်ကန်သော အချက်အလက်'),
    t('အခြား'),
  ];
  const submitReport = async (e) => {
    e.preventDefault();
    const check = parseOr400(reportSchema, reportForm);
    if (check.error) { toast(t(check.error), 'warning'); return; }
    setReportBusy(true);
    try {
      await api.post(`/api/public/properties/${p.id}/report`, reportForm);
      toast(t('သတင်းပို့ပြီးပါပြီ — စီမံခန့်ခွဲသူအဖွဲ့က စစ်ဆေးပါမည်'), 'success');
      setReportOpen(false);
      setReportForm({ reason: '', details: '', name: '', phone: '' });
    } catch (err) { toast(err.message, 'error'); } finally { setReportBusy(false); }
  };
  // ဈေးနှိုင်းယှဉ် badge — အမျိုးအစားတူ + အကျယ်အလိုက် (per-sqft) ယှဉ်
  const lakh = (n) => Math.round(Number(n) / 100000).toLocaleString();
  // 🎯 Tiered comparison badge — basis အလိုက် ကွာခြားမှု ပြသည်
  const BASIS_LABEL = {
    ward_street_type_tag: t('ဒီလမ်းထဲက · တူညီသော tag'),
    ward_street_type: t('ဒီလမ်းထဲက'),
    ward_type_tag: t('ဒီရပ်ကွက်ထဲက · တူညီသော tag'),
    ward_type: t('ဒီရပ်ကွက်ထဲက'),
  };
  let priceBadge = null;
  if (compare) {
    const d = compare.diff_pct;
    const basisLabel = BASIS_LABEL[compare.basis] || compare.basis;
    const base = `${basisLabel} ${TYPE_LABELS[compare.type] || compare.type} ${t('ပျမ်းမျှ')} ${lakh(compare.estimate)} ${t('သိန်း')}`;
    if (Math.abs(d) <= 5) priceBadge = { kind: 'eq', text: `${base} — ${t('ဈေးက ပျမ်းမျှနဲ့ ညီပါတယ်')}` };
    else if (d < 0) priceBadge = { kind: 'good', text: `${base} — ${t('ဒီစာရင်းက')} ${Math.abs(Math.round(d))}% ${t('သက်သာပါတယ်')}` };
    else priceBadge = { kind: 'high', text: `${base} — ${t('ဒီစာရင်းက')} ${Math.round(d)}% ${t('မြင့်ပါတယ်')}` };
    if (compare.sample < 3) priceBadge.text += ` · (${t('နှိုင်းယှဉ်စာရင်း')} ${compare.sample})`;
  }
  const photos = data.media.filter((m) => m.kind === 'photo');
  const videos = data.media.filter((m) => m.kind === 'video');
  // 🔐 F-07 — public response တွင် document များ မပါတော့သဖြင့် docs စာရင်းကို ဖယ်ရှား
  // (ပုဂ္ဂလိက စာရွက်စာတမ်းများကို admin/staff portal မှသာ ကြည့်နိုင်သည်)
  const docs = [];
  const mediaItems = [...photos, ...videos, ...docs];
  // Hero — ဓာတ်ပုံ/ဗီဒီယို ပြရန် — ဓာတ်ပုံရှိလျှင် ဓာတ်ပုံ၊ မရှိလျှင် ဗီဒီယိုကို hero တွင် ပြမည်
  const heroMedia = photos[0] || videos[0] || null;
  const heroIsVideo = heroMedia && heroMedia.kind === 'video';
  const hasCustomHeroCoverPos = heroMedia?.cover_pos && heroMedia.cover_pos !== '50% 50%';
  // Admin မှ ချိန်ထားသည့် ဘောင် — object-position + cover_zoom (CSS var --cz)
  // Hero သည် 16:7 (site.css) ဖြစ်သဖြင့် admin preview နှင့် တိတိကျကျ တူညီသည်
  const heroCover = coverStyle(heroMedia?.cover_pos, heroMedia?.cover_zoom);
  // Company Logo overlay — ပုံပြချိန် ထောင့်မှာ (photo_watermark ဖွင့်ထားမှ) — ဖိုင်ထဲ မရိုက်တော့ပါ
  const wmOn = String(s.photo_watermark ?? '1') !== '0';

  const submit = async (e) => {
    e.preventDefault();
    const check = parseOr400(inquirySchema, { ...form, property_id: p.id });
    if (check.error) { toast(t(check.error), 'warning'); return; }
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
            <ImgFallback src={fileUrl(heroMedia)} alt={p.title} fallback="🏠" fallbackClass="site-hero-ph" fallbackStyle={{ background: 'var(--bg)', fontSize: 90 }} imgStyle={(!hasCustomHeroCoverPos && heroPortrait) ? { objectPosition: '50% 0%' } : heroCover} onLoad={(e) => { const el = e.currentTarget; if (el.naturalHeight > el.naturalWidth * 1.05) setHeroPortrait(true); }} />
          ) : (
            <div className="site-hero-ph">🏠</div>
          )}
          {!heroIsVideo && s.logo && wmOn && <img className="wm-logo tl" src={s.logo} alt="" aria-hidden="true" />}
          {mediaItems.length > 0 && <span className="hero-zoom">🔍 {t('ချဲ့ကြည့်ရန်')}</span>}
          {mediaItems.length > 1 && <span className="hero-count">📷 {mediaItems.length}</span>}
        </div>

        <div className="site-detail-body">
        <div>
          <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
            {/* 🔴 စာရင်း အခြေအနေ — ရောင်းပြီး/ငှားပြီး/ရုပ်သိမ်း ဖြစ်နေလျှင် ထိုဟာသာ ပြသည်
                (ယခင် — purpose ကိုသာ ပြသဖြင့် မျှဝေထားသည့် link ဖြင့် ဝင်လာသူသည် ရောင်းပြီးကို
                “ရောင်းရန်” ဟု မြင်ခဲ့ရသည် · ၂၀၂၆-၁၀-၁၂ အသုံးပြုသူ တင်ပြချက်) */}
            <span className={`badge ${statusBadgeClass(p)}`}>{t(statusLabelKey(p))}</span>
            <span className={`badge badge-${p.type}`}>{TYPE_LABELS[p.type]}</span>
            <span className="badge badge-pending">{p.code}</span>
            {/* 🆕 New Projects — pre-sale/တည်ဆောက်နေမှု badge */}
            {p.project_status && (
              <span className="badge" style={{ background: '#ede9fe', color: '#5b21b6' }}>
                {p.project_status === 'pre_sale' ? `🏗️ ${t('ကြိုတင်အရောင်း')}` : p.project_status === 'under_construction' ? `🚧 ${t('တည်ဆောက်နေဆဲ')}` : `✅ ${t('ပြီးစီးပြီး')}`}
              </span>
            )}
            <span className="badge" style={{ background: 'var(--bg)', color: 'var(--text-3)' }}>🕒 {timeAgo(p.updated_at)}</span>
            <button type="button" className={`btn btn-sm ${has(p.id) ? 'btn-accent' : 'btn-outline'}`}
              onClick={() => toggle(p.id)}
              title={has(p.id) ? t('စိတ်ကြိုက်မှ ဖယ်မည်') : t('သိမ်းထားမည်')}>
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 4 }}
                fill={has(p.id) ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.29 1.51 4.04 3 5.5l7 7Z"/>
              </svg>
              {has(p.id) ? t('သိမ်းပြီး') : t('သိမ်းထားမည်')}
            </button>
            <ShareMenu url={window.location.href} title={p.title}
              trigger={
                <button type="button" className="btn btn-sm btn-outline" title={t('ဤအိမ်ခြံမြေကို မျှဝေရန်')} aria-label={t('ဤအိမ်ခြံမြေကို မျှဝေရန်')}>
                  <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 4 }} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                    <path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98" />
                  </svg>
                  {t('မျှဝေရန်')}
                </button>
              } />
          </div>
          {/* 🔔 ရောင်းပြီး/ငှားပြီး/ရုပ်သိမ်း — မျှဝေထားသည့် link ဖြင့် ဝင်လာသူအတွက် ရှင်းလင်းစွာ သတိပေး */}
          {isUnavailable(p) && (
            <div className="site-sold-notice">
              🔔 {t('ဤစာရင်းကို ယခု ဆက်လက် ရရှိနိုင်တော့မည် မဟုတ်ပါ')}
            </div>
          )}
          <h1>{p.title}</h1>
          <div className="mb-3">
            {/* 🌐 နေရာနာမည် — ဒေတာတန်ဖိုး မထိ၊ ပြသချိန်တွင် ဘာသာပြန် */}
            <div className="text-2">📍 {[nameLabel(locNames, p.region), nameLabel(locNames, p.township), nameLabel(locNames, p.ward_village), p.street].filter(Boolean).join('၊ ') || t('နေရာမဖော်ပြရသေး')}</div>
            {p.address && <div className="text-sm" style={{ color: 'var(--text-3)', marginTop: 2 }}>📌 {p.address}</div>}
          </div>

          <div className="card card-pad mb-4">
            {/* ဈေးနှုန်း + ဧရိယာ + ကြည့်ရှုမှု — top row */}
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
            {/* အသေးစိတ် — Modern Card Grid (same card) */}
            <div className="spec-card-grid" style={{ marginTop: 14 }}>
              {[
                p.bedrooms && { Icon: IconBed, color: '#818cf8', label: t('အိပ်ခန်း'), value: p.bedrooms },
                p.bathrooms && { Icon: IconBath, color: '#38bdf8', label: t('ရေချိုးခန်း'), value: p.bathrooms },
                p.floors && { Icon: IconBuilding, color: '#a78bfa', label: t('အထပ်'), value: p.floors },
                p.facing && { Icon: IconNav, color: '#fbbf24', label: t('မျက်နှာမူ'), value: t(p.facing) },
                (p.dim_length && p.dim_width) && { Icon: IconRuler, color: '#34d399', label: t('အလျားအနံ'), value: `${Number(p.dim_length)}×${Number(p.dim_width)} ${t('ပေ')}` },
                p.frontage_ft && { Icon: IconWidth, color: '#fb923c', label: t('မျက်နှာစာ'), value: `${Number(p.frontage_ft)} ${t('ပေ')}` },
                p.land_type && { Icon: IconTag, color: '#818cf8', label: t('မြေအမျိုးအစား'), value: t(p.land_type) },
                p.doc_type && { Icon: IconDoc, color: '#f87171', label: t('စာရွက်စာတမ်း'), value: t(p.doc_type) },
                p.price_per_sqft && Number(p.price_per_sqft) > 0 && { Icon: IconMoney, color: '#007a2d', label: t('1 sqft ဈေး'), value: perSqftText(p.price_per_sqft, p.currency) },
                p.features && typeof p.features === 'object' && Object.keys(p.features).length > 0 && { Icon: IconSparkle, color: '#f59e0b', label: t('Features'), value: Object.entries(p.features).filter(([,v]) => v).map(([k]) => t(k)).join(', ') },
                p.payment_plan && { Icon: IconMoney, color: '#0ea5e9', label: t('အရစ်ကျ စနစ်'), value: p.payment_plan },
              ].filter(Boolean).map((s) => (
                <div key={s.label} className="spec-card">
                  <span className="spec-card-icon" style={{ color: s.color }} aria-hidden="true"><s.Icon width={20} height={20} /></span>
                  <div>
                    <div className="spec-card-label">{s.label}</div>
                    <div className="spec-card-value">{s.value}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {p.description && (
            <div className="card card-pad mb-4">
              <div className="card-title">{t('ဖော်ပြချက်')}</div>
              <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{p.description}</p>
            </div>
          )}

          {(p.tags || []).length > 0 && (
            <div className="row mb-4" style={{ gap: 6, flexWrap: 'wrap' }}>
              {/* ⚠️ `t` (translator) ကို shadow မလုပ်ရ — မူရင်း `map((t) => …)` ဖြစ်ခဲ့လို့ tag များသည်
                  English/中文 တွင်လည်း မြန်မာလိုသာ ပေါ်နေခဲ့သည်။ tag အမည်သည် Admin မှ သတ်မှတ်သည့်
                  ရွေးချယ်စရာ (FEATURE_OPTIONS စသည်) နှင့် တူညီလေ့ရှိသဖြင့် t() ဖြင့် ဘာသာပြန်သည်
                  (အဘိဓာန်တွင် မပါသော စိတ်ကြိုက် tag သည် မူရင်းအတိုင်း ကျန်) */}
              {(p.tags || []).map((tag) => <span key={tag} className="pill active" style={{ cursor: 'default' }}>{t(tag)}</span>)}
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
                        <button className="doc-dl" title={t('ဒေါင်းလုဒ်')} onClick={(e) => { e.stopPropagation(); window.open(docUrl(m), '_blank'); }}>⬇</button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {(p.polygon || (p.latitude && p.longitude)) && (
            <div className="mb-4">
              <div className="card-title">{t('မြေပုံပေါ်တွင် ကြည့်ရန်')}</div>
              <div className="site-map-card">
                <Suspense fallback={<SkMap h={340} />}>
                  <MapDrawer polygon={p.polygon} latlng={p.latitude && p.longitude ? [Number(p.latitude), Number(p.longitude)] : null} readOnly showToolbar={false} searchable={false} height={340} priceText={priceText(p)} />
                </Suspense>
              </div>
            </div>
          )}

          <MortgageCalculator p={p} />
        </div>

        <div className="site-side">
          {/* 🏪 စာရင်းတင်သူ အကျိုးဆောင် — portal agent စာရင်းများတွင် ပရိုဖိုင် + ဆက်သွယ်ရန်
              (direct contact ရမှသာ ဖုန်း/WhatsApp — မရလျှင် UMTK မှ တဆင့် စာသား) */}
          {p.owner_user_id && p.owner && (
            <div className="card card-pad mb-4">
              <div className="card-title">
                🏪 {t('စာရင်းတင်သူ')}
                {p.owner.agent_verified && <span title="Verified" style={{ color: '#1d4ed8' }}>✔️</span>}
              </div>
              <p className="text-sm" style={{ marginBottom: 8 }}>
                <b>{p.owner.full_name}</b>
                {p.owner.agency_name ? ` — ${p.owner.agency_name}` : ''}
              </p>
              {p.owner.direct_contact && p.owner.phone && (
                <div className="chat-btns" style={{ marginBottom: 8 }}>
                  <a className="chat-btn chat-call" href={`tel:${p.owner.phone}`}>📞 <span>{p.owner.phone}</span></a>
                  <a
                    className="chat-btn chat-whatsapp"
                    href={`https://wa.me/${intlPhone(p.owner.phone)}?text=${encodeURIComponent(chatMessage(s, p))}`}
                    target="_blank" rel="noreferrer"
                  >
                    {/* ⬛ icon-size system — `--ic-chat` token cap (96×96 PNG → 17px) */}
                    <IconImg className="chat-btn-img" size="chat" src="/icons/whatsapp.png" alt="WhatsApp" /><span>WhatsApp</span>
                  </a>
                </div>
              )}
              {p.owner.direct_contact && p.owner.email && (
                <p className="text-sm muted" style={{ marginBottom: 8 }}>✉️ {p.owner.email}</p>
              )}
              {!p.owner.direct_contact && (
                <p className="text-sm muted" style={{ marginBottom: 8 }}>
                  🛡️ {t('ဤစာရင်းကို UMTK အဖွဲ့မှ တဆင့် ဆက်သွယ်ပေးပါမည် — အကျိုးဆောင်၏ တိုက်ရိုက် ဆက်သွယ်ရန် မရရှိနိုင်သေးပါ')}
                </p>
              )}
              <Link to={`/agent/${p.owner_user_id}`} className="btn btn-outline btn-block">
                {t('အကျိုးဆောင် ပရိုဖိုင် ကြည့်ရန်')} →
              </Link>
            </div>
          )}
          <div className="site-inquiry">
            {/* h2 — page h1 နောက် heading ဆက်ရန် (h1→h3 skip ကို ရှောင် — Lighthouse heading-order) */}
            <h2>{t('စိတ်ဝင်စားပါသလား?')}</h2>
            <p className="text-sm muted">{t('ဤအိမ်ခြံမြေအကြောင်း အသေးစိတ် သိလိုပါက ဖောင်ဖြည့်၍ ပေးပို့ပါ — မကြာမီ ဆက်သွယ်ပါမည်။')}</p>
            <form onSubmit={submit}>
              <div className="field"><label htmlFor="inq-d-name">{t('အမည် *')}</label><input id="inq-d-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="field"><label htmlFor="inq-d-phone">{t('ဖုန်းနံပါတ်')}</label><input id="inq-d-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
              <div className="field"><label htmlFor="inq-d-email">{t('အီးမေးလ် *')}</label><input id="inq-d-email" className="input" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
              <div className="field"><label htmlFor="inq-d-msg">{t('မက်ဆေ့ချ်')}</label><textarea id="inq-d-msg" className="textarea" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></div>
              <button className="btn btn-primary btn-block" disabled={busy}>{busy ? t('ပေးပို့နေသည်…') : t('ပေးပို့မည်')}</button>
            </form>
          </div>

          <div className="card card-pad mt-4">
            <div className="card-title">{t('📱 ချက်ချင်း မေးမြန်းရန်')}</div>
            <p className="text-sm muted" style={{ marginBottom: 10 }}>{t('အိမ်ခြံမြေနာမည်ပါပြီး — ခလုတ်နှိပ်လိုက်ရုံဖြင့် ဖုန်းအက်ပ်တွင် ဖွင့်ပေးပါမည်')}</p>
            <ChatButtons s={s} p={p} />
            <PropertySocialLinks p={p} />
            <div className="col text-sm" style={{ marginTop: 14 }}>
              <SocialLinks s={s} withPhoneEmail />
            </div>
            <div className="text-center" style={{ marginTop: 14 }}>
              <button type="button" className="btn-link muted" style={{ fontSize: 12.5 }} onClick={() => setReportOpen(true)}>
                🚩 {t('ဤစာရင်းကို သတင်းပို့ရန်')}
              </button>
            </div>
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

      <Modal open={reportOpen} onClose={() => setReportOpen(false)} title={t('စာရင်း သတင်းပို့ခြင်း')}>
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
            {reportBusy ? t('ပေးပို့နေသည်…') : t('သတင်းပို့မည်')}
          </button>
        </form>
      </Modal>
    </div>
  );
}
