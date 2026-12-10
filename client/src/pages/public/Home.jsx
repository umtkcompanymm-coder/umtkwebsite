import { memo, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api.js';
import PropCard from '../../components/PropCard.jsx';
import AdCard from '../../components/AdCard.jsx';
// Website ဇယား — recharts (341KB) မပါအောင် ပေါ့ပါးသော SVG chart (အုပ်ချုပ်ရေး စာမျက်နှာများကသာ recharts သုံးသည်)
// below-fold ဖြစ်၍ lazy — main bundle (LCP) မှ ဖယ်သည် — chart အပိုင်း render မှသာ ဒေါင်းသည်
import { lazy, Suspense } from 'react';
const SiteLineChart = lazy(() => import('../../components/SiteLineChart.jsx'));
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { EmptyState } from '../../components/EmptyState.jsx';
import { SkChart } from '../../components/Skeleton.jsx';
import { mergeDropdowns, placementLabel } from '../../components/Labels.jsx';
import { useLocationLabels, nameLabel } from '../../lib/locationNames.js';
import { IconMap, IconRuler, IconPhoto, IconUsers } from '../../components/Icons.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';

export default function Home() {
  const navigate = useNavigate();
  const { settings } = useSettings() || {};
  const s = settings || {};
  const { t, lang } = useLang();
  // 🌐 တိုင်း/မြို့နယ်/ရပ်ကွက် နာမည် ဘာသာပြန် map — ရွေးချယ်သည့် တန်ဖိုးများ မထိ
  const locNames = useLocationLabels();
  const [items, setItems] = useState([]);
  const [itemsLoading, setItemsLoading] = useState(true); // properties fetch ပြီးသည့်တိုင် grid နေရာယူထားရန် (CLS မဖြစ်စေရန်)
  // ⭐ ထိပ်တန်း စာရင်းများ — hero အောက်ရှိ horizontal-scroll strip (featured သက်ဝင်နေသော စာရင်း)
  const [featured, setFeatured] = useState([]);
  const [banners, setBanners] = useState([]);
  const [news, setNews] = useState([]);
  const [customGroups, setCustomGroups] = useState([]); // [{ key, label, items }] — စိတ်ကြိုက် placement များ
  const [annLoading, setAnnLoading] = useState(true); // ကြော်ငြာ/သတင်း fetch ပြီးသည့်တိုင် နေရာယူထားရန် (CLS မဖြစ်စေရန်)
  const [townships, setTownships] = useState([]);
  const [wards, setWards] = useState([]);
  const [wardByTownship, setWardByTownship] = useState({});
  const [townshipByRegion, setTownshipByRegion] = useState({});
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [purpose, setPurpose] = useState('');
  const [townshipQ, setTownshipQ] = useState('');
  const [wardQ, setWardQ] = useState('');
  const [regionQ, setRegionQ] = useState('');
  const [regions, setRegions] = useState([]);
  const [regionSel, setRegionSel] = useState('ALL');
  const [regionTrend, setRegionTrend] = useState([]);
  const [regionLoading, setRegionLoading] = useState(true);
  const [siteMetric, setSiteMetric] = useState('purpose');
  // ဇယားတွင် ဆွဲမည့် ရောင်း/ငှား — တစ်ခုချင်း (လိုင်း ရှင်းသည်) သို့မဟုတ် နှစ်ခုလုံး ရွေးနိုင်သည်
  const [sitePurposes, setSitePurposes] = useState(['sale', 'rent']);
  // ရောင်း/ငှား chip — နှိပ်လျှင် ထို လိုင်းကို ဖွင့်/ပိတ် · chart ကို purpose mode သို့ လှဲသည်
  // ⚠️ နှစ်ခုလုံး ပိတ်လို့ မရ — ဇယား အလွတ် ဖြစ်မည် (အနည်းဆုံး တစ်ခု ကျန်သည်)
  // ⚠️ "အရေအတွက်" mode မှ နှိပ်လျှင် ထို ရောင်း/ငှား ကို **ရွေး** သလိုသာ ယူသည် (chip သည် အပိတ်
  //    အဖြစ် မြင်ရသဖြင့် နှိပ်လိုက်တာနှင့် တစ်ခု ပျောက်သွားလျှင် ရှုပ်သည်) — ပိတ်ခြင်းကို purpose mode တွင်သာ လုပ်သည်
  const toggleSitePurpose = (p) => {
    const wasPurpose = siteMetric === 'purpose';
    setSiteMetric('purpose');
    setSitePurposes((list) => {
      if (!list.includes(p) || !wasPurpose) return ['sale', 'rent'].filter((x) => x === p || list.includes(x));
      return list.length > 1 ? list.filter((x) => x !== p) : list;
    });
  };
  const currentYear = new Date().getFullYear();
  // အောက်ဘက် (below-fold) အပိုင်းများ — မြင်ရမည့်အချိန် (သို့) 8s နောက်ဆုံး (crawler/no-scroll) မှသာ render
  // load window (FCP→TTI) အတွင်း long task မဖြစ်စေရန် — skeleton များက နေရာယူထားပြီးဖြစ်၍ CLS မဖြစ်
  const [belowFold, setBelowFold] = useState(false);
  const belowSentinelRef = useRef(null);
  useEffect(() => {
    let done = false;
    let io = null;
    const activate = () => {
      if (done) return;
      done = true;
      io?.disconnect();
      window.removeEventListener('scroll', onScroll);
      setBelowFold(true);
    };
    // (၁) မြန်လွန်းသော scroll (fling ဖြင့် sentinel ကျော်သွားလျှင် IO မ မိနိုင်) — မည်သည့် scroll မဆို activate
    const onScroll = () => activate();
    window.addEventListener('scroll', onScroll, { passive: true });
    // (၂) ဖြည်းညင်း scroll — sentinel ဆီ ချဉ်းကပ်လာမှသာ (rootMargin 1200px)
    const el = belowSentinelRef.current;
    if (typeof IntersectionObserver !== 'undefined' && el) {
      io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) activate();
      }, { rootMargin: '1200px 0px' });
      io.observe(el);
    }
    // (၃) scroll မလုပ်သော load (crawler/no-scroll) — TTI (2–3s) ပြီးနောက် 8s fallback — TBT window ပြင်ပ
    const t = setTimeout(activate, 8000);
    return () => { clearTimeout(t); io?.disconnect(); window.removeEventListener('scroll', onScroll); };
  }, []);

  useEffect(() => {
    setItemsLoading(true);
    // grid — featured များကို ဖယ် (အောက်ရှိ strip တွင် ပြထားပြီးသား — dup ရှောင်)
    api.get('/api/public/properties?limit=9&exclude_featured=1').then((r) => {
      setItems(r.items);
      setTownships(r.townships);
      setWards(r.wards || []);
      setWardByTownship(r.wardByTownship || {});
      setTownshipByRegion(r.townshipByRegion || {});
    }).catch(() => {}).finally(() => setItemsLoading(false));
    // ⭐ ထိပ်တန်း strip — featured သက်ဝင်နေသော စာရင်း (အများဆုံး ၁၀ ခု)
    api.get('/api/public/properties?featured=1&limit=10').then((r) => setFeatured(r.items || [])).catch(() => {});
    // regions — main-thread long task မဖြစ်စေရန် အခြား arrivals များနှင့် မပေါင်းဘဲ သီးခြား task (setTimeout 0) ဖြင့် render
    api.get('/api/public/regions').then((r) => setTimeout(() => setRegions(r.regions || []), 0)).catch(() => {});
    // 🌐 lang — DB ဘာသာပြန် (အိမ်ခြံမြေ ခေါင်းစဉ်/ဖော်ပြချက်) သည် server မှ ?lang= အလိုက် လာသည်
  }, [lang]);

  // ကြော်ငြာ/သတင်းများ — placement စာရင်း ပြောင်းလဲချိန်တွင် ပြန်ယူသည် (label အသစ်များ ရရှိရန်)
  useEffect(() => {
    setAnnLoading(true);
    api.get('/api/public/announcements').then((r) => {
      // banner/news/custom groups — settings/properties နှင့် ပေါင်း၍ long task မဖြစ်စေရန်
      // သီးခြား task (setTimeout 0) ဖြင့် render (TBT ကျစေရန်)
      setTimeout(() => {
        const all = r.items || [];
        setBanners(all.filter((x) => x.placement === 'banner'));
        setNews(all.filter((x) => x.placement === 'news'));
        // banner/news မဟုတ်သော စိတ်ကြိုက် placement များ — ခေါင်းစဉ်တပ်ထားသော အပိုင်းအဖြစ် ပြမည်
        const groups = {};
        all.forEach((x) => {
          if (x.placement === 'banner' || x.placement === 'news' || !x.placement) return;
          (groups[x.placement] = groups[x.placement] || []).push(x);
        });
        const plist = mergeDropdowns(s?.dropdown_options).placements;
        setCustomGroups(Object.entries(groups).map(([key, g]) => ({ key, label: placementLabel(key, plist), items: g })));
        setAnnLoading(false);
      }, 0);
    }).catch(() => setTimeout(() => setAnnLoading(false), 0));
    // 🌐 lang — ကြော်ငြာ/သတင်း ခေါင်းစဉ်/စာသား (DB ဘာသာပြန်) ပါ ပြန်ဆွဲ
  }, [s?.dropdown_options, lang]);

  // Website chart — လက်ရှိနှစ် (ဒေသ dropdown + အရေအတွက်/ရောင်း-ငှား toggle)
  // below-fold ဖြစ်မှသာ fetch (chart ဧရိယာကို skeleton က ထားပြီးသား)
  useEffect(() => {
    if (!belowFold) return undefined;
    let cancelled = false;
    (async () => {
      setRegionLoading(true);
      try {
        const params = new URLSearchParams({ year: String(currentYear) });
        if (regionSel !== 'ALL') params.set('region', regionSel);
        const r = await api.get(`/api/public/region-trend?${params}`);
        if (!cancelled) setRegionTrend(r.items || []);
      } catch {
        if (!cancelled) setRegionTrend([]);
      } finally {
        if (!cancelled) setRegionLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [regionSel, currentYear, belowFold]);

  const search = (e) => {
    e?.preventDefault();
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (type) p.set('type', type);
    if (purpose) p.set('purpose', purpose);
    if (townshipQ) p.set('township', townshipQ);
    if (wardQ) p.set('ward', wardQ);
    if (regionQ) p.set('region', regionQ);
    navigate(`/properties?${p}`);
  };

  // မြို့နယ်ရွေးထားလျှင် ထိုမြို့နယ်၏ ရပ်ကွက်များသာ · မရွေးရသေးလျှင် အားလုံး
  const wardOptions = (townshipQ && wardByTownship[townshipQ]?.length ? wardByTownship[townshipQ] : wards) || [];
  // တိုင်း/ပြည်နယ် ရွေးထားလျှင် ထိုဒေသ၏ မြို့နယ်များသာ · မရွေးရသေးလျှင် အားလုံး
  const townshipOptions = (regionQ && townshipByRegion[regionQ]?.length ? townshipByRegion[regionQ] : townships) || [];

  return (
    <div>
      <section className="site-hero">
        <div className="site-hero-inner">
          {String(s.brand_hero) === '1' ? (
            // Brand Hero — ကုမ္ပဏီ အမည် + logo + tagline ထင်ရှားစွာ (Brand tab မှ ဖွင့်/ပိတ်နိုင်)
            // ⚠️ home-shell-parts.js က prerender ထားသော markup နှင့် byte-exact ဖြစ်ရမည် —
            // fallback စာသားများ (အိမ်ခြံမြေစနစ် / အိမ်၊ ခြံ၊ မြေ အကျိုးဆောင်) ပါ တူညီရန်
            <div className="brand-hero">
              {s.logo ? <img className="brand-hero-logo" src={s.logo} alt={s.company_name || 'အိမ်ခြံမြေစနစ်'} /> : <img className="brand-hero-logo" src="/icons/umtk-logo.png" alt={s.company_name || 'အိမ်ခြံမြေစနစ်'} />}
              <h1 className="brand-hero-name">{s.company_name || 'အိမ်ခြံမြေစနစ်'}</h1>
              <p className="brand-hero-tag">{s.tagline || 'အိမ်၊ ခြံ၊ မြေ အကျိုးဆောင်'}</p>
            </div>
          ) : (
            <>
              <h1>{t('သင်လိုချင်သော အိမ်၊ ခြံ၊ မြေ — ဤနေရာတွင် ရှာဖွေပါ')}</h1>
              <p>
                {lang === 'en' ? (
                  <>Welcome to {s.company_name || 'UMTK Real Estate'} — your trusted partner for buying, selling &amp; renting homes, compounds and land.</>
                ) : lang === 'zh' ? (
                  // 🌐 中文 — settings မှ လာတဲ့ ပူးထားတဲ့ စာပိုဒ်ကို dictionary key အဖြစ် ထားလို့ မရသဖြင့်
                  // ဘာသာပြန် အပိုင်း + settings တန်ဖိုးများဖြင့် ပြန်ပေါင်းသည်
                  // (၂ ဘာသာ 'en ? A : B' ခွဲထားလျှင် မြန်မာလို ကျန်နေခဲ့သည် — 中文 အခု သီးသန့် branch)
                  // text node တစ်ခုတည်း — en branch နှင့် တူညီသော hydration အခြေအနေ
                  <>{`${s.company_name || 'UMTK Real Estate'} ${t('မှ ကြိုဆိုပါသည်')} ${s.tagline ? t(s.tagline) : t('အိမ်၊ ခြံ၊ မြေ အကျိုးဆောင်')}。${t('ရောင်းရန်/ငှားရန် အိမ်ခြံမြေများကို အချိန်နှင့်တပြေးညီ ကြည့်ရှုနိုင်ပါသည်')}`}</>
                ) : (
                  // text node တစ်ခုတည်း — server က prerender ထားသော hero <p> နှင့် hydrateRoot ယှဉ်ရန်
                  // (အပိုင်းလိုက် စာသားများက text node များစွာ ဖြစ်လျှင် hydration mismatch → subtree ပြန်ဆောက်ခံရ)
                  `${s.company_name || 'အိမ်ခြံမြေစနစ်'} မှ ကြိုဆိုပါသည်။ ${s.tagline || 'အိမ်၊ ခြံ၊ မြေ အကျိုးဆောင်'}။ ရောင်းရန်/ငှားရန် အိမ်ခြံမြေများကို အချိန်နှင့်တပြေးညီ ကြည့်ရှုနိုင်ပါသည်။`
                )}
              </p>
            </>
          )}
          <form className="hero-search" onSubmit={search}>
            <input className="input" placeholder={t('မြို့နယ်၊ ခေါင်းစဉ် ရှာရန်…')} aria-label={t('မြို့နယ်၊ ခေါင်းစဉ် ရှာရန်')} value={q} onChange={(e) => setQ(e.target.value)} />
            <SearchableSelect options={[{ value: 'house', label: t('အိမ်') }, { value: 'land', label: t('မြေကွက်') }, { value: 'condo', label: t('ကွန်ဒို') }, { value: 'farm', label: t('ခြံ/လယ်မြေ') }, { value: 'shop', label: t('ဆိုင်') }, { value: 'office', label: t('ရုံး') }]} value={type} onChange={setType} emptyLabel={t('အမျိုးအစားအားလုံး')} placeholder={t('အမျိုးအစား')} />
            <SearchableSelect options={[{ value: 'sale', label: t('ရောင်းရန်') }, { value: 'rent', label: t('ငှားရန်') }]} value={purpose} onChange={setPurpose} emptyLabel={t('ရောင်း/ငှား အားလုံး')} placeholder={t('ရည်ရွယ်ချက်')} />
            {/* 🌐 နေရာနာမည် — value = မြန်မာမူရင်း (ရှာဖွေသည့် တန်ဖိုး) · label သာ ဘာသာပြန် */}
            <SearchableSelect options={regions.map((r) => ({ value: r, label: nameLabel(locNames, r) }))} value={regionQ} onChange={(r) => {
              setRegionQ(r);
              // တိုင်းပြောင်းလျှင် ထိုဒေသစာရင်းထဲ မပါတော့သော မြို့နယ်/ရပ်ကွက်ဟောင်းကို ရှင်းသည် (cascade)
              const ts = (r && townshipByRegion[r]) || [];
              if (townshipQ && !ts.includes(townshipQ)) { setTownshipQ(''); setWardQ(''); }
            }} emptyLabel={t('တိုင်း/ပြည်နယ်အားလုံး')} placeholder={t('တိုင်း/ပြည်နယ်')} />
            <SearchableSelect options={townshipOptions.map((x) => ({ value: x, label: nameLabel(locNames, x) }))} value={townshipQ} onChange={(tv) => {
              setTownshipQ(tv);
              // မြို့နယ်ပြောင်းလျှင် ထိုမြို့နယ်၏ ရပ်ကွက်စာရင်းထဲ မပါတော့သော ရပ်ကွက်ဟောင်းကို ရှင်းသည်
              if (wardQ && !(wardByTownship[tv] || []).includes(wardQ)) setWardQ('');
            }} emptyLabel={t('မြို့နယ်အားလုံး')} placeholder={t('မြို့နယ်')} />
            <SearchableSelect options={wardOptions.map((x) => ({ value: x, label: nameLabel(locNames, x) }))} value={wardQ} onChange={setWardQ} emptyLabel={t('ရပ်ကွက်အားလုံး')} placeholder={t('ရပ်ကွက်/ကျေးရွာ')} />
            <button className="btn btn-primary" type="submit">{t('ရှာမည်')}</button>
          </form>
          {townships.length > 0 ? (
            <div className="row mt-3" style={{ gap: 6, flexWrap: 'wrap' }}>
              <span className="text-sm" style={{ opacity: 0.7 }}>{t('လူကြိုက်များသော:')}</span>
              {/* ⚠️ map variable က `tw` — `t` (translate) ကို ဖုံးမလွှမ်းရန်
                  (ယခင် `(t)` ဖြစ်နေသဖြင့် ခလုတ်များတွင် t() ခေါ်လို့ မရခဲ့ပါ) */}
              {townships.slice(0, 6).map((tw) => (
                <button key={tw} className="pill" style={{ background: 'rgba(255,255,255,0.15)', borderColor: 'transparent', color: '#fff' }}
                  onClick={() => navigate(`/properties?township=${encodeURIComponent(tw)}`)}>
                  {nameLabel(locNames, tw)}
                </button>
              ))}
            </div>
          ) : itemsLoading ? (
            // Popular pills အတွက် နေရာယူထားသည် (data ရောက်ချိန် hero ကြီးမလာ — CLS မဖြစ်ရန်)
            // အမြင့်ကို အစစ် (mobile ၂ ကြောင်း / desktop ၁ ကြောင်း) နှင့် အတိအကျ တူအောင် CSS (pills-ph) ဖြင့် ထားသည်
            <div className="mt-3 pills-ph" aria-hidden="true" />
          ) : null}
        </div>
      </section>

      {/* Banner ဧရိယာ — မူလနေရာ (hero အောက်ချင်း) — data မရောက်မီကပင် 250px နေရာယူထားသည် (banner-stage ၏ min-height နှင့် အတိအကျ တူ —
          ပေါ်လာချိန် layout shift မဖြစ်ရန် · ကြော်ငြာမရှိသော site မှသာ fetch ပြီးနောက် ကျုံ့သည်) */}
      {(banners.length > 0 || annLoading) && (
        <section className="site-banners">
          {banners.length > 0 ? <BannerSlider items={banners} /> : <div className="sk banner-ph" aria-hidden="true" />}
        </section>
      )}

      {/* ⭐ ထိပ်တန်း စာရင်းများ — banner အောက်တွင် သီးခြား horizontal-scroll strip (premium gold card +
          neon tracing — /properties ရှိ strip နှင့် တစ်ထပ်တည်း .feat-strip class သုံးသည်) */}
      {featured.length > 0 && (
        <section className="site-section">
          <div className="row-between" style={{ gap: 10, marginBottom: 10 }}>
            <h2 style={{ margin: 0 }}>⭐ {t('ထိပ်တန်း စာရင်းများ')}</h2>
            <button type="button" className="btn-link" onClick={() => navigate('/properties')}>{t('အားလုံးကြည့်ရန် →')}</button>
          </div>
          <div className="feat-strip">
            {featured.map((p) => <PropCard key={p.id} p={p} />)}
          </div>
        </section>
      )}

      <PropertyGrid items={items} itemsLoading={itemsLoading} />

      {/* below-fold အပိုင်းများ မစမီ sentinel — ဤနေရာသို့ ရောက်မှသာ chart/news/custom groups render (TBT ကျစေရန်) */}
      <div ref={belowSentinelRef} aria-hidden="true" />
      <section className="site-section cv-auto">
        <h2>{t('📈 ဒေသ ရွေးပြီး မြို့နယ်/ဒေသများကို Line ဇယားနဲ့ ယှဉ်ကြည့်ရန်')}</h2>
        <div className="sec-sub">
          {/* text node တစ်ခုတည်း — server prerender (home-shell-parts.js) နှင့် hydration ယှဉ်ရန် */}
          {`${currentYear} ${t('ခုနှစ်အတွင်း လစဉ် အရောင်း/ငှား အရေအတွက် — ဒေသ ရွေးပြီး မြို့နယ်/ဒေသအလိုက် ယှဉ်ကြည့်နိုင်သည်')}`}
        </div>
        <div className="row mb-3" style={{ gap: 8, flexWrap: 'wrap' }}>
          <SearchableSelect style={{ width: 200 }} options={[{ value: 'ALL', label: `🌏 ${t('ဒေသ အားလုံး')}` }, ...regions.map((r) => ({ value: r, label: r }))]} value={regionSel} onChange={setRegionSel} placeholder={t('ဒေသ')} />
          {/* အရေအတွက် / ရောင်း / ငှား — ခလုတ် ၃ ခု **အကျယ်/အမြင့် တူညီ** စေရန် `.site-seg`
              (grid 1fr — အရှည်ဆုံး စာသား အတိုင်း အားလုံး ညီသည် · CSS မှတ်ချက် ကြည့်) ထဲ စုထားသည် */}
          <div className="site-seg">
            <button className={`btn btn-sm${siteMetric === 'count' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setSiteMetric('count')}>{t('အရေအတွက်')}</button>
            {/* ရောင်း / ငှား — တစ်ခုချင်း ရွေးလို့ရ · နှစ်ခုလုံးလည်း ရွေးထားနိုင် (ပေါင်းထားသည့် ခလုတ် အစား) */}
            {['sale', 'rent'].map((p) => (
              <button key={p} type="button" aria-pressed={siteMetric === 'purpose' && sitePurposes.includes(p)}
                className={`btn btn-sm${siteMetric === 'purpose' && sitePurposes.includes(p) ? ' btn-brand' : ' btn-outline'}`}
                onClick={() => toggleSitePurpose(p)}>
                {t(p === 'sale' ? 'ရောင်း' : 'ငှား')}
              </button>
            ))}
          </div>
        </div>
        <div className="card card-pad">
          <div style={{ height: 320 }}>
            {regionLoading ? <SkChart bars={10} h={300} /> : (
              <Suspense fallback={<SkChart bars={10} h={300} />}>
                {/* 🌐 ဇယား line အမည်များ (မြို့မယ်/ဒေသ) — ဒေတာတန်ဖိုး မထိ၊ ပြသရာတွင် ဘာသာပြန် */}
                <SiteLineChart
                  data={regionTrend.map((r) => ({ ...r, region: nameLabel(locNames, r.region), township: nameLabel(locNames, r.township) }))}
                  mode={siteMetric}
                  purposes={sitePurposes}
                  labelKey={regionSel === 'ALL' ? 'region' : 'township'}
                />
              </Suspense>
            )}
          </div>
        </div>
      </section>

      <FeatureGrid />

      {(news.length > 0 || annLoading) && (
        <section className="site-section cv-auto">
          <h2>{t('📣 သတင်းနှင့် ကြေညာချက်များ')}</h2>
          <div className="sec-sub">{t('ကုမ္ပဏီ၏ သတင်းများနှင့် အသိပေးချက်များ')}</div>
          {news.length > 0 && belowFold ? (
            <div className="news-grid">
              {news.map((n) => <AdCard key={n.id} n={n} />)}
            </div>
          ) : (
            // news-card ပုံစံအတိုင်း နေရာယူထားသော skeleton — အစစ်ရောက်လျှင် တူညီသော အမြင့်ဖြင့် အစားထိုးသည် (CLS မဖြစ်ရန်)
            <div className="news-grid" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="news-card">
                  <div className="sk" style={{ height: 160, width: '100%' }} />
                  <div className="news-body">
                    <div className="sk" style={{ height: 13, width: '35%' }} />
                    <div className="sk" style={{ height: 18, width: '85%', margin: '10px 0' }} />
                    <div className="sk" style={{ height: 14, width: '100%' }} />
                    <div className="sk" style={{ height: 14, width: '70%', marginTop: 8 }} />
                    <div className="sk" style={{ height: 16, width: '45%', marginTop: 12 }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* စိတ်ကြိုက် placement အပိုင်းများ — Admin မှ ထပ်ထည့်နိုင်သည် (ပစ္စည်းရှိမှသာ ပြသည် · below-fold ဖြစ်မှသာ render) */}
      {belowFold && customGroups.filter((g) => g.items.length).map((g) => (
        <section key={g.key} className="site-section cv-auto">
          <h2>📌 {g.label}</h2>
          <div className="sec-sub">{g.items.length} {t('ခု — ဤနေရာတွင် ပြသသည်')}</div>
          <div className="news-grid">
            {g.items.map((n) => <AdCard key={n.id} n={n} />)}
          </div>
          {g.items.length > 4 && (
            <div className="mt-3" style={{ textAlign: 'center' }}>
              <button className="btn btn-outline" onClick={() => navigate(`/ad/${g.key}`)}>{t('အားလုံးကြည့်ရန် →')}</button>
            </div>
          )}
        </section>
      ))}

      <section className="site-section cv-auto" style={{ textAlign: 'center' }}>
        <h2>{t('သင့်အိမ်ခြံမြေ ရောင်းရန်/ငှားရန် ရှိပါသလား?')}</h2>
        <p className="sec-sub" style={{ maxWidth: 560, margin: '0 auto 20px' }}>
          {t('ကျွန်ုပ်တို့ထံ ဆက်သွယ်ပါ — သင့်အိမ်ခြံမြေကို ကျွန်ုပ်တို့၏ ကွန်ရက်ဖြင့် ကြော်ငြာပေးပါမည်။')}
        </p>
        {/* ဆက်သွယ်ရန် — /about ၏ “ဆက်သွယ်ရန်” အပိုင်းသို့ တိုက်ရိုက် (hash ကို ScrollToTop က ကိုင်တွယ်သည်) */}
        <button className="btn btn-primary btn-lg" onClick={() => navigate('/about#contact')}>{t('ဆက်သွယ်ရန်')}</button>
      </section>
    </div>
  );
}

// နောက်ဆုံး အိမ်ခြံမြေများ grid — memo: settings/announcements ရောက်ချိန် Home re-render ဖြစ်လည်း
// items မပြောင်းသ၍ ပြန်မဆွဲ (TBT ကျစေရန်)
// 9 ကတ်လုံး တစ်ပြိုင်နက် mount လုပ်လျှင် long task ဖြစ်၍ TBT မြင့်သည် (profile: fetch-arrival render ~200ms) —
// အစ ၃ ကတ်သာ mount၊ ကျန် slot များကို skeleton နေရာယူထားကာ (တူညီသော အမြင့် — CLS မဖြစ်) 80ms စီ အပိုင်းလိုက် ထပ်ဖြည့်သည်
function PropCardSkeleton({ i }) {
  return (
    <div key={i} className="prop-card" aria-hidden="true">
      <div className="pc-img"><div className="sk" style={{ position: 'absolute', inset: 0 }} /></div>
      <div className="pc-body">
        <div className="sk" style={{ height: 17, width: '88%' }} />
        <div className="sk" style={{ height: 13, width: '62%', marginTop: 8 }} />
        <div className="sk" style={{ height: 17, width: '38%', marginTop: 8 }} />
        <div className="sk" style={{ height: 13, width: '50%', marginTop: 8 }} />
        <div className="sk" style={{ height: 12, width: '100%', marginTop: 12 }} />
      </div>
    </div>
  );
}

const PropertyGrid = memo(function PropertyGrid({ items, itemsLoading }) {
  const navigate = useNavigate();
  const { t } = useLang();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!items.length) { setShown(0); return undefined; }
    setShown(Math.min(3, items.length));
    if (items.length <= 3) return undefined;
    const iv = setInterval(() => {
      setShown((s) => {
        const next = s + 3;
        if (next >= items.length) { clearInterval(iv); return items.length; }
        return next;
      });
    }, 80);
    return () => clearInterval(iv);
  }, [items]);

  // slots: real cards up to `shown`, skeleton များက ကျန်နေရာ — grid အမြင့် မပြောင်း (CLS 0)
  const total = items.length || (itemsLoading ? 9 : 0);
  const slots = [];
  for (let i = 0; i < total; i++) {
    const p = items[i];
    slots.push(p && i < shown ? <PropCard key={p.id} p={p} /> : <PropCardSkeleton key={`sk-${i}`} i={i} />);
  }
  return (
    <section className="site-section">
      <h2>{t('နောက်ဆုံး ထည့်သွင်းထားသော အိမ်ခြံမြေများ')}</h2>
      <div className="sec-sub">{t('လက်ရှိရရှိနိုင်သော အိမ်ခြံမြေများထဲမှ နောက်ဆုံးစာရင်းများ')}</div>
      {total ? (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
          {slots}
        </div>
      ) : (
        <EmptyState compact icon="🏠" title={t('အိမ်ခြံမြေ မရှိသေးပါ')} hint={t('မကြာမီ ထပ်ထည့်ပါမည်')} />
      )}
      {total > 0 && (
        // loading ချိန်ကပင် button နေရာယူထားသည် (items ရောက်ချိန် ပေါ်လာ၍ section ကြီးမလာ — CLS မဖြစ်ရန်)
        <div className="mt-4" style={{ textAlign: 'center' }}>
          <button className="btn btn-outline btn-lg" onClick={() => navigate('/properties')}>{t('အားလုံးကြည့်ရန် →')}</button>
        </div>
      )}
    </section>
  );
});

// အင်္ဂါရပ် ၄ ခု (မြေပုံ/ဧရိယာ/ဓာတ်ပုံ/ယုံကြည်စိတ်ချရ) — သတ်မှတ်ထားသော အကြောင်းအရာ (static) ဖြစ်၍ memo
const FeatureGrid = memo(function FeatureGrid() {
  const navigate = useNavigate();
  const { t } = useLang();
  return (
    <section className="site-section" style={{ background: 'var(--bg)', borderRadius: 0 }}>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        {[
          { icon: <IconMap />, bg: '#dcfce7', color: '#15803d', title: t('မြေပုံပေါ်တွင် ကြည့်ရှုနိုင်'), text: t('အိမ်ခြံမြေတိုင်း၏ နေရာအတိအကျကို မြေပုံပေါ်တွင် ကြည့်ရှုနိုင်သည်'), to: '/properties' },
          { icon: <IconRuler />, bg: '#e0f2fe', color: '#0369a1', title: t('တိကျသော ဧရိယာ'), text: t('ခြံကွက်တိုင်း၏ ဧက၊ စတုရန်းပေကို တိကျစွာ တွက်ချက်ထားသည်') },
          { icon: <IconPhoto />, bg: '#f3e8ff', color: '#7e22ce', title: t('ဓာတ်ပုံ & ဗီဒီယို'), text: t('အိမ်ခြံမြေ၏ အသေးစိတ် မှတ်တမ်းများ ကြည့်ရှုနိုင်သည်') },
          { icon: <IconUsers />, bg: '#fef3c7', color: '#b45309', title: t('ယုံကြည်စိတ်ချရ'), text: t('အတွေ့အကြုံရှိ အကျိုးဆောင် အဖွဲ့မှ ဝန်ဆောင်မှုပေးသည်') },
        ].map((f) => {
          const clickable = !!f.to;
          return (
            <div
              key={f.title}
              className={`card card-pad feat-card${clickable ? ' feat-link' : ''}`}
              style={{ textAlign: 'center', ...(clickable ? { cursor: 'pointer' } : {}) }}
              onClick={clickable ? () => navigate(f.to) : undefined}
              role={clickable ? 'button' : undefined}
              tabIndex={clickable ? 0 : undefined}
              onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(f.to); } } : undefined}
            >
              <div className="feat-icon" style={{ background: f.bg, color: f.color }}>{f.icon}</div>
              <div className="bold mt-2">{f.title}</div>
              <div className="text-sm muted mt-1">{f.text}</div>
              {clickable && <div className="feat-more">{t('မြေပုံကြည့်ရန် →')}</div>}
            </div>
          );
        })}
      </div>
    </section>
  );
});

// Website ကြော်ငြာ Banner slider — ပုံပါလျှင် ပုံ၊ မပါလျှင် brand gradient နောက်ခံဖြင့် ပြမည်
function BannerSlider({ items }) {
  const navigate = useNavigate();
  const { t } = useLang();
  const [idx, setIdx] = useState(0);
  // 🛟 ပုံ/ဗီဒီယို မရ (404 — uploads/ ဖိုင် ပျောက်လျှင်) ဖြစ်သော ကြော်ငြာများ —
  // အလွတ် အမှောင် ကတ် မဖြစ်စေရန် brand gradient သို့ ပြောင်းပြသည်။
  // (server သည် announcements.image_data မှ ပြန်ကျွေး၍ ပုံများ အသက်ရှင်နေသည် —
  //  မိတ္တူ မရှိသည့် ပုံအတွက်သာ ဤ fallback လိုသည်)
  const [brokenMedia, setBrokenMedia] = useState(() => new Set());
  const markBroken = (id) => setBrokenMedia((s) => (s.has(id) ? s : new Set(s).add(id)));
  const go = (i) => setIdx(((i % items.length) + items.length) % items.length);
  // ♿ WCAG 2.2.2 — auto-advance ကို ရပ်နိုင်ရမည်: pause ခလုတ် + hover/focus တွင် ယာယီရပ် +
  // `prefers-reduced-motion` ရှိလျှင် လုံးဝ auto-advance/video motion မလုပ်ရ
  const [userPaused, setUserPaused] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );
  const stageRef = useRef(null);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  const autoPaused = userPaused || interacting || reducedMotion;
  useEffect(() => {
    if (items.length < 2 || autoPaused) return undefined;
    const t = setInterval(() => setIdx((i) => (i + 1) % items.length), 5500);
    return () => clearInterval(t);
  }, [items.length, autoPaused]);
  // ဗီဒီယို — pause/reduced-motion တွင် ရပ်၊ ပြန်ဖွင့်လျှင် ဆက်ဖွင့် (slide advance ရပ်ခြင်းနှင့် အပြိုင်)
  useEffect(() => {
    stageRef.current?.querySelectorAll('video').forEach((v) => {
      if (autoPaused) v.pause();
      else v.play?.().catch?.(() => {});
    });
  }, [autoPaused, idx]);
  if (!items.length) return null;
  const cur = items[Math.min(idx, items.length - 1)];
  const isInternal = cur.link && cur.link.startsWith('/');
  const goLink = (e) => {
    if (!cur.link) return;
    e.preventDefault();
    if (isInternal) navigate(cur.link);
    else window.open(cur.link, '_blank', 'noopener');
  };
  return (
    <section className="site-banners">
      <div
        className="banner-stage"
        ref={stageRef}
        onMouseEnter={() => setInteracting(true)}
        onMouseLeave={() => setInteracting(false)}
        onFocusCapture={() => setInteracting(true)}
        onBlurCapture={() => setInteracting(false)}
      >
        {items.map((b, i) => {
          // 🛟 မီဒီယာ မရသေးသော slide — `banner-grad` (brand အရောင်) သို့ ကျသည်
          const dead = brokenMedia.has(b.id);
          const showVideo = !dead && !!b.video;
          const showImage = !showVideo && !dead && !!b.image;
          return (
            <div key={b.id} className={`banner-slide ${i === idx ? 'on' : ''}`}>
              {/* ⚠️ နောက်ခံပုံကို <img> ဖြင့် ဆွဲသည် — background-image သည် load fail ကို
                  မသိနိုင်သဖြင့် ဖိုင်ပျောက်ချိန် အလွတ် အမှောင် ကတ် ဖြစ်ခဲ့သည် (onError ဖြင့် ဖမ်းရန်) */}
              {showVideo && <video className="banner-video" src={b.video} autoPlay muted loop playsInline preload="metadata" onError={() => markBroken(b.id)} />}
              {showImage && <img className="banner-bg" src={b.image} alt="" onError={() => markBroken(b.id)} />}
              {!showVideo && !showImage && <div className="banner-grad" />}
              {(showVideo || showImage) && <div className="banner-veil" />}
              <div className="banner-content">
                {/* h2 — hero h1 နောက် heading ဆက်ရန် (h1→h3 skip ကို ရှောင် — Lighthouse heading-order) */}
                <h2>{b.title}</h2>
                {b.message && <p>{b.message}</p>}
                {b.link && <button className="btn btn-light" onClick={goLink}>{t('ကြည့်ရန် →')}</button>}
              </div>
            </div>
          );
        })}
        {items.length > 1 && (
          <>
            <button className="banner-arrow prev" aria-label={t('ရှေ့ကတစ်ခု')} onClick={() => go(idx - 1)}>‹</button>
            <button className="banner-arrow next" aria-label={t('နောက်တစ်ခု')} onClick={() => go(idx + 1)}>›</button>
            <button
              type="button"
              className="banner-pause"
              aria-label={userPaused ? t('ဆက်ဖွင့်မည်') : t('ခဏရပ်မည်')}
              aria-pressed={userPaused}
              onClick={() => setUserPaused((p) => !p)}
            >
              <span aria-hidden="true">{userPaused ? '▶' : '⏸'}</span>
            </button>
            <div className="banner-dots">
              {items.map((b, i) => (
                <button key={b.id} className={`banner-dot ${i === idx ? 'on' : ''}`} aria-label={`Slide ${i + 1}`} onClick={() => go(i)} />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}


