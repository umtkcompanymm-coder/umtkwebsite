import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api.js';
import PropCard from '../../components/PropCard.jsx';
import { EmptyState } from '../../components/EmptyState.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { SkGrid, SkMap } from '../../components/Skeleton.jsx';
import { LAND_TYPE_OPTIONS, DOC_TYPE_OPTIONS, labelOptions } from '../../components/Labels.jsx';
import { useLocationLabels, nameLabel } from '../../lib/locationNames.js';
import { alertSchema, parseOr400 } from '../../../../shared/schemas.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { priceLakhOptions } from '../../lib/priceRanges.js';

// 🗺 မြေပုံ (SiteMap) ကို **lazy** ခွဲထားသည် — SiteMap နှင့်အတူ leaflet (~216KB) + map.css (~28KB) ပါလာသည်။
// /properties ပထမ load တွင် မြေပုံသည် အောက်ဘက် (ကတ်စာရင်း အောက်) တွင် ရှိသဖြင့် စာမျက်နှာ ပထမ paint
// (ခေါင်းစဉ်/filter/ကတ်များ) ကို ထို chunk များ စောင့်စရာ မလိုတော့ပါ — မြေပုံနေရာ viewport နီးလာမှ ဆွဲသည်။
const SiteMap = lazy(() => import('../../components/SiteMap.jsx'));

// မြေပုံ section viewport နီးလာမှ SiteMap ကို **mount** လုပ်သည် (lazy chunk ကြိုဆွဲချိန် စောင့်နေသူ
// သုည ဖြစ်စေရန် 600px ကြိုတင် စသည်)။ Placeholder က အမြင့်ကို ကြိုထားသဖြင့် layout shift မဖြစ်ပါ။
function NearViewportSiteMap({ items, height = 400 }) {
  const hostRef = useRef(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near) return undefined;
    const el = hostRef.current;
    // IO မပါသော browser (crawler/စမ်းသပ်မှု) — ချက်ချင်း စသည် (fallback)
    if (!el || typeof IntersectionObserver === 'undefined') { setNear(true); return undefined; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); }
    }, { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return (
    <div ref={hostRef} style={{ minHeight: height }}>
      {near ? (
        <Suspense fallback={<SkMap h={height} />}>
          <SiteMap items={items} height={height} />
        </Suspense>
      ) : <SkMap h={height} />}
    </div>
  );
}

// ဈေးနှုန်း filter — သိန်းဖြင့် ရိုက်သွင်းသည် (ကတ်ပြမှု နှင့် တူညီ) · server သို့ ကျပ် (×100000) အဖြစ် ပို့ရန်
const lakhToKyat = (v) => (v === '' || v === null || v === undefined ? '' : String(Math.round(Number(v) * 100000)));

// ရှာဖွေမှု အမည်ကို filter များမှ အလိုအလျောက် ဖွဲ့ပေးသည် (e.g. “ရောင်းရန် · ကွန်ဒို · Yangon · Bahan”)
const describeSearch = (t, { purpose, type, region, township }) => {
  const TYPE_LABELS = { house: t('အိမ်'), land: t('မြေကွက်'), condo: t('ကွန်ဒို'), farm: t('ခြံ/လယ်မြေ'), shop: t('ဆိုင်'), office: t('ရုံး') };
  const parts = [];
  if (purpose) parts.push(purpose === 'sale' ? t('ရောင်းရန်') : purpose === 'rent' ? t('ငှားရန်') : purpose);
  if (type) parts.push(TYPE_LABELS[type] || type);
  if (region) parts.push(region);
  if (township) parts.push(township);
  return parts.length ? parts.join(' · ') : t('အားလုံး');
};

// 💾 ရှာဖွေမှု သိမ်းရန် (Saved Search) — လက်ရှိ filter state (URL query) ကို အကောင့်ထဲ သိမ်း · /account တွင် ပြန်ဖွင့်နိုင်
function SaveSearchBox({ params }) {
  const { t } = useLang();
  const { toast } = useToast();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const query = params.toString();
  const current = describeSearch(t, {
    purpose: params.get('purpose'), type: params.get('type'),
    region: params.get('region'), township: params.get('township'),
  });
  // filter ပြောင်းလျှင် ဖွင့်ထားသော ပုံစံကို ပိတ်ပြီး အမည်အသစ် ပြန်ဖြည့်
  useEffect(() => { setOpen(false); setName(current); }, [query]);
  if (!user) return null; // အကောင့်ဝင်ထားမှသာ သိမ်းနိုင်
  const save = async (e) => {
    e.preventDefault();
    if (!name.trim()) { toast(t('ရှာဖွေမှု အမည် ထည့်ပါ'), 'warning'); return; }
    setBusy(true);
    try {
      await api.post('/api/saved-searches', { name: name.trim(), query });
      toast(t('ရှာဖွေမှု သိမ်းပြီးပါပြီ — /account တွင် ပြန်ကြည့်နိုင်သည်'));
      setOpen(false);
    } catch (err) { toast(err.data?.error || err.message, 'error'); } finally { setBusy(false); }
  };
  return (
    // 💾 ချုံ့ထားချိန် — ပုံစံသစ် slim pill (တစ်တန်းတည်း) · ဖွင့်လျှင် — compact panel (form ပါ)
    <>
      <button type="button" className="tool-pill" onClick={() => { setOpen((o) => !o); if (!open) setName(current); }} aria-expanded={open}>
        💾 {t('ရှာဖွေမှု သိမ်းမည်')} <span className="tool-caret">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="tool-panel">
          <form onSubmit={save}>
            <p className="text-sm muted" style={{ marginTop: 0 }}>{t('လက်ရှိ စစ်ထုတ်မှုများကို သိမ်းပြီး — /account တွင် တစ်ချက်နှိပ်ရုံဖြင့် ပြန်ရှာနိုင်သည်')}</p>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <div className="field" style={{ flex: '1 1 260px' }}>
                <label htmlFor="ss-name">{t('ရှာဖွေမှု အမည် *')}</label>
                <input id="ss-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={current} maxLength={80} />
              </div>
            </div>
            <div className="text-xs muted mt-2">{t('ရွေးချယ်ထားသော')}: {current}</div>
            <button className="btn btn-primary mt-2" disabled={busy}>{busy ? t('သိမ်းနေသည်…') : t('သိမ်းမည်')}</button>
          </form>
        </div>
      )}
    </>
  );
}

// 🔔 စာရင်းအသစ် အကြောင်းကြားချက် (Property Alert) — ကိုက်ညီသော စာရင်းအသစ် ပေါ်တိုင်း email ပို့
function AlertBox({ townships, regions, type, purpose, township, region }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [maxLakh, setMaxLakh] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const check = parseOr400(alertSchema, {
      email, township, region, purpose, type, max_price_lakh: maxLakh || null,
    });
    if (check.error) { toast(t(check.error), 'warning'); return; }
    setBusy(true);
    try {
      await api.post('/api/public/alerts', {
        email, township, region, purpose, type, max_price_lakh: maxLakh || null,
      });
      toast(t('စာရင်းသွင်းပြီးပါပြီ — ကိုက်ညီသော စာရင်းအသစ် ပေါ်တိုင်း အကြောင်းကြားပါမည်'));
      setEmail(''); setMaxLakh(''); setOpen(false);
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };
  return (
    // 🔔 ချုံ့ထားချိန် — slim pill (save-search pill နှင့် တစ်တန်းတည်း တွဲပြ) · ဖွင့်လျှင် — compact panel
    <>
      <button type="button" className="tool-pill" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        🔔 {t('စာရင်းအသစ် အကြောင်းကြားချက်')} <span className="tool-caret">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="tool-panel">
          <form onSubmit={submit}>
            <p className="text-sm muted" style={{ marginTop: 0 }}>{t('လက်ရှိ စစ်ထုတ်မှုများနှင့် ကိုက်ညီသော စာရင်းအသစ် ပေါ်တိုင်း အီးမေးလ်ဖြင့် အကြောင်းကြားပါမည်')}</p>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <div className="field" style={{ flex: '1 1 220px' }}>
                <label htmlFor="al-email">{t('အီးမေးလ် *')}</label>
                <input id="al-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
              </div>
              <div className="field" style={{ flex: '1 1 160px' }}>
                <label>{t('ဈေးအများဆုံး (သိန်း)')}</label>
                <input className="input" type="number" min="1" value={maxLakh} onChange={(e) => setMaxLakh(e.target.value)} placeholder="5000" />
              </div>
            </div>
            <div className="text-xs muted mt-2">
              {t('ရွေးချယ်ထားသော')}: {purpose ? `${t('ရည်ရွယ်ချက်')}: ${purpose === 'sale' ? t('ရောင်းရန်') : purpose === 'rent' ? t('ငှားရန်') : purpose} · ` : ''}{type ? `${t('အမျိုးအစား')}: ${type} · ` : ''}{region ? `${region} · ` : ''}{township || t('မြို့နယ် အားလုံး')}
            </div>
            <button className="btn btn-primary mt-2" disabled={busy}>{busy ? t('စာရင်းသွင်းနေသည်…') : '🔔 ' + t('အကြောင်းကြားချက် ရယူမည်')}</button>
          </form>
        </div>
      )}
    </>
  );
}

export default function Listing() {
  const { t, lang } = useLang();
  // 🌐 နေရာနာမည် ဘာသာပြန် map (တိုင်း/မြို့နယ်/ရပ်ကွက်) — ရွေးသည့် တန်ဖိုးများ မထိ
  const locNames = useLocationLabels();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [townships, setTownships] = useState([]);
  const [regions, setRegions] = useState([]);
  const [wards, setWards] = useState([]);
  const [wardByTownship, setWardByTownship] = useState({});
  const [townshipByRegion, setTownshipByRegion] = useState({});
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [allMap, setAllMap] = useState([]);
  // 🗺 မြေပုံ data (`limit=500` = server query ၂ ခု) ကို **မြေပုံ viewport နီးမှသာ** ဆွဲသည် —
  //    စာမျက်နှာ အောက်ဘက်ရှိ မြေပုံကို မ ကြည့်သူ အားလုံး ထို query များ မ ပေးတော့ပါ။
  //    အချက်ပြ sentinel သည် အမြင့် 0 — layout ကို မထိ (IO rootMargin 600px ဖြင့် ကြိုတင် စသည်)။
  const mapSentinelRef = useRef(null);
  const [mapNear, setMapNear] = useState(false);
  useEffect(() => {
    if (mapNear || loading) return undefined; // result သည် ရောက်ပြီး layout တည်ငြိမ်မှ စောင့်သည်
    const el = mapSentinelRef.current;
    // IO မပါသော browser (crawler/စမ်းသပ်မှု) — ချက်ချင်း စသည် (fallback)
    if (!el || typeof IntersectionObserver === 'undefined') { setMapNear(true); return undefined; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setMapNear(true); io.disconnect(); }
    }, { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [mapNear, loading]);
  // ⭐ ထိပ်တန်း စာရင်းများ — သီးခြား horizontal-scroll strip (filter နှင့် မသက်ဆိုင် — ထိပ်ဆုံးတွင် အမြဲ)
  const [featured, setFeatured] = useState([]);
  // 🔎 Audit F-05 — ဖုန်းတွင့် filter ၁၀ ခု တန်းစီ၍ ရလဒ်စာရင်း အောက်သို့ ကျခဲ့သည်။
  // ≤640px တွင် "စစ်ထုတ်ရန်" ခလုတ် ဖြင့် ကွက် ကို ဖွင့်/ပိတ် (default ပိတ်) — ပထမ ကတ် ချက်ချင်း မြင်ရ
  const [filtersOpen, setFiltersOpen] = useState(false);

  const q = params.get('q') || '';
  // ရှာဖွေရေးအကွက် — စာလုံးတစ်လုံးစီ API ၂ ကြိမ် (စာရင်း + မြေပုံ) ခေါ်နေခြင်းကို ရှောင်ရန် 300ms debounce
  const [qInput, setQInput] = useState(q);
  // URL ပြောင်းလဲလျှင် (link click ကဲ့သို့) — ရှာဖွေရေးအကွက်ကို ပြန်ချိန်သည်
  useEffect(() => { setQInput(q); }, [q]);
  // qInput ပြောင်းမှသာ URL ၏ q ကို debounce ဖြင့် ပြောင်းသည်
  useEffect(() => {
    if (qInput === q) return; // URL နှင့် တူညီနေပြီ — (mount အပါအဝင်) မလုပ်ပါ
    const t = setTimeout(() => {
      setParams((prev) => {
        const p = new URLSearchParams(prev);
        if (qInput) p.set('q', qInput); else p.delete('q');
        return p;
      });
    }, 300);
    return () => clearTimeout(t);
  }, [qInput, q]);
  const type = params.get('type') || '';
  const purpose = params.get('purpose') || '';
  const land_type = params.get('land_type') || '';
  const doc_type = params.get('doc_type') || '';
  const project_status = params.get('project_status') || '';
  const township = params.get('township') || '';
  const region = params.get('region') || '';
  const ward = params.get('ward') || '';
  const min_price = params.get('min_price') || '';
  const max_price = params.get('max_price') || '';
  const sort = params.get('sort') || 'newest';

  // ⭐ ထိပ်တန်း စာရင်းများ strip — page load တစ်ကြိမ်သာ (featured သက်ဝင်နေသော စာရင်း ၁၀ ခုအထိ)
  useEffect(() => {
    let cancelled = false;
    api.get('/api/public/properties?featured=1&limit=10')
      .then((res) => { if (!cancelled) setFeatured(res.items || []); })
      .catch(() => {});
    return () => { cancelled = true; };
    // 🌐 lang — featured strip ၏ ခေါင်းစဉ်/ဖော်ပြချက် (DB ဘာသာပြန်)
  }, [lang]);

  useEffect(() => {
    // 🏁 2026-12-03 (⚡ performance အဆင့် ၄) — filter/search ကို အလျင်အမြန် ပြောင်းလျှင် request ၂–၃ ခု
    //    ပြိုင်တူ ပြေးပြီး နောက်ဆုံး ပြန်လာသူက အနိုင်ရသည် (အဟောင်း response က အသစ်ကို လွှမ်းမိုးခြင်း =
    //    "ရွေးထားသည့် filter နှင့် မကိုက်သည့် စာရင်း" stale UI)။ AbortController ဖြင့် filter ပြောင်းတိုင်း
    //    အဟောင်း request ကို ရပ်သည် — effect cleanup တွင် abort() + setters ကို abort စစ်ပြီးမှ ခေါ်သည်။
    const ctrl = new AbortController();
    (async () => {
      setLoading(true);
      setPage(1);
      const p = new URLSearchParams({ page: 1, limit: 12 });
      // ထိပ်တန်း strip တွင် ပြထားပြီးသား — ပင်မ grid ထဲ ထပ်မပြ (dup ရှောင်)
      p.set('exclude_featured', '1');
      if (q) p.set('q', q);
      if (type) p.set('type', type);
      if (purpose) p.set('purpose', purpose);
      if (land_type) p.set('land_type', land_type);
      if (doc_type) p.set('doc_type', doc_type);
      if (project_status) p.set('project_status', project_status);
      if (township) p.set('township', township);
      if (region) p.set('region', region);
      if (ward) p.set('ward', ward);
      if (min_price) p.set('min_price', lakhToKyat(min_price));
      if (max_price) p.set('max_price', lakhToKyat(max_price));
      if (sort === 'price_low') { p.set('sort', 'price'); p.set('dir', 'asc'); }
      if (sort === 'price_high') { p.set('sort', 'price'); p.set('dir', 'desc'); }
      try {
        const res = await api.get(`/api/public/properties?${p}`, { signal: ctrl.signal });
        if (ctrl.signal.aborted) return; // unmount/အသစ် effect ကို မထိရ
        setItems(res.items);
        setTotal(res.total);
        setTownships(res.townships);
        setRegions(res.regions || []);
        setWards(res.wards || []);
        setWardByTownship(res.wardByTownship || {});
        setTownshipByRegion(res.townshipByRegion || {});
      } catch { if (!ctrl.signal.aborted) setItems([]); } finally { if (!ctrl.signal.aborted) setLoading(false); }
    })();
    return () => ctrl.abort();
    // 🌐 lang — စာရင်း ဒေတာ (DB ဘာသာပြန်) ကို ဘာသာစကား အလိုက် ပြန်ဆွဲ
  }, [q, type, purpose, land_type, doc_type, project_status, township, region, ward, min_price, max_price, sort, lang]);

  // မြေပုံပေါ်တွင် ပြသရန် — နေရာရှိသော အိမ်ခြံမြေအားလုံး (filter များ လိုက်နာ)
  // ⚡ mapNear ဖြစ်မှသာ ဆွဲသည် — မြေပုံ မမြင်ရသေးလျှင် ဤ query လုံးဝ မခေါ်ပါ
  //    (filter ပြောင်းတိုင်း မြေပုံ data ပါ ပြန်ဆွဲခြင်း = မလိုအပ်သော server load — ရပ်)
  // 🗺 `view=map` — server က marker အတွက် လိုသော ကော်လံများသာ ပြန်သည် (description/polygon/facet
  //    မပါ) + ၃၀ စက္ကန့် cache → မြေပုံ ကြည့်ချက်တိုင်း server ပေါ် အလုပ်အလွန် လျော့
  useEffect(() => {
    if (!mapNear) return undefined;
    let cancelled = false;
    (async () => {
      const p = new URLSearchParams({ page: 1, limit: 500, view: 'map' });
      if (q) p.set('q', q);
      if (type) p.set('type', type);
      if (purpose) p.set('purpose', purpose);
      if (land_type) p.set('land_type', land_type);
      if (doc_type) p.set('doc_type', doc_type);
      if (project_status) p.set('project_status', project_status);
      if (township) p.set('township', township);
      if (region) p.set('region', region);
      if (ward) p.set('ward', ward);
      if (min_price) p.set('min_price', lakhToKyat(min_price));
      if (max_price) p.set('max_price', lakhToKyat(max_price));
      try {
        const res = await api.get(`/api/public/properties?${p}`);
        if (!cancelled) setAllMap(res.items || []);
      } catch { if (!cancelled) setAllMap([]); }
    })();
    return () => { cancelled = true; };
  }, [mapNear, q, type, purpose, land_type, doc_type, project_status, township, region, ward, min_price, max_price, lang]);

  // filter/search ပြောင်းတိုင်း အပေါ်ဆုံးသို့ — ရလဒ်စာရင်း တိုသွားပါက browser က scroll ကို
  // အောက်ဆုံးသို့ clamp လုပ်တတ်သည် (အောက်ရောက်နေချိန် ရှာလျှင် အောက်ဆုံးကို မြင်နေရသည်)
  useEffect(() => { window.scrollTo(0, 0); }, [q, type, purpose, land_type, doc_type, project_status, township, region, ward, min_price, max_price, sort]);

  const loadMore = async () => {
    const next = page + 1;
    const p = new URLSearchParams({ page: next, limit: 12 });
    p.set('exclude_featured', '1');
    if (q) p.set('q', q);
    if (type) p.set('type', type);
    if (purpose) p.set('purpose', purpose);
    if (land_type) p.set('land_type', land_type);
    if (doc_type) p.set('doc_type', doc_type);
    if (township) p.set('township', township);
    if (region) p.set('region', region);
    if (ward) p.set('ward', ward);
    if (min_price) p.set('min_price', lakhToKyat(min_price));
    if (max_price) p.set('max_price', lakhToKyat(max_price));
    if (sort === 'price_low') { p.set('sort', 'price'); p.set('dir', 'asc'); }
    if (sort === 'price_high') { p.set('sort', 'price'); p.set('dir', 'desc'); }
    const res = await api.get(`/api/public/properties?${p}`);
    setItems((cur) => [...cur, ...res.items]);
    setPage(next);
  };

  const setParam = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    setParams(p);
  };

  // မြို့နယ်ရွေးထားလျှင် ထိုမြို့နယ်၏ ရပ်ကွက်များသာ · မရွေးရသေးလျှင် အားလုံး
  const wardOptions = (township && wardByTownship[township]?.length ? wardByTownship[township] : wards) || [];
  // တိုင်း/ပြည်နယ် ရွေးထားလျှင် ထိုဒေသ၏ မြို့နယ်များသာ · မရွေးရသေးလျှင် အားလုံး
  const townshipOptions = (region && townshipByRegion[region]?.length ? townshipByRegion[region] : townships) || [];

  return (
    <div>
      <section className="site-section">
        <h1>{t('အိမ်ခြံမြေစာရင်း')}</h1>
        <div className="sec-sub">{t('ရရှိနိုင်သော အိမ်ခြံမြေ')} {total} {t('ခု')}</div>

        {featured.length > 0 && (
          <div className="mb-4">
            <div className="card-title">⭐ {t('ထိပ်တန်း စာရင်းများ')}</div>
            <div className="feat-strip">
              {featured.map((p) => <PropCard key={p.id} p={p} />)}
            </div>
          </div>
        )}

        {/* 🔔 + 💾 tools — ချုံ့ထားချိန် pill ၂ လုံး တစ်တန်းတည်း · နှိပ်လျှင် panel ချဲ့ */}
        <div className="listing-tools">
          <AlertBox townships={townships} regions={regions} type={type} purpose={purpose} township={township} region={region} />
          <SaveSearchBox params={params} />
        </div>

        {/* layout — CSS grid (site.css `.site-filters`): ကော်လံများ အကျယ်တူ · ရှာဖွေရေး box
            ကော်လံ ၂ ခု · ဈေး အနည်းဆုံး/အများဆုံး တွဲတည်း (flex-basis မတူလို့ row အလိုက်
            အကျယ်မညီ + နောက်ဆုံး box တစ်ခုတည်း အပြည့်ဆွဲဆန့်တာကို ရှောင်) */}
        {/* ဖုန်း — filter panel ရှည်လွန်း၍ ရလဒ် အောက်သို့ ကျခဲ့သော ပြဿနာ (Audit F-05) */}
        <button type="button" className="site-filters-toggle" aria-expanded={filtersOpen}
          aria-controls="site-filters" onClick={() => setFiltersOpen((v) => !v)}>
          🔎 {t('စစ်ထုတ်ရန်')} <span aria-hidden="true">{filtersOpen ? '▴' : '▾'}</span>
        </button>
        <div id="site-filters" className={`site-filters${filtersOpen ? ' open' : ''}`}>
          <input className="input" placeholder={t('ရှာရန်… (မြို့နယ်/ရပ်ကွက် အပါအဝင်)')} aria-label={t('ရှာရန်')} value={qInput}
            onChange={(e) => setQInput(e.target.value)} />
          <SearchableSelect options={[{ value: 'house', label: t('အိမ်') }, { value: 'land', label: t('မြေကွက်') }, { value: 'condo', label: t('ကွန်ဒို') }, { value: 'farm', label: t('ခြံ/လယ်မြေ') }, { value: 'shop', label: t('ဆိုင်') }, { value: 'office', label: t('ရုံး') }]} value={type} onChange={(v) => setParam('type', v)} emptyLabel={t('အမျိုးအစားအားလုံး')} placeholder={t('အမျိုးအစား')} />
          <SearchableSelect options={[{ value: 'sale', label: t('ရောင်းရန်') }, { value: 'rent', label: t('ငှားရန်') }]} value={purpose} onChange={(v) => setParam('purpose', v)} emptyLabel={t('ရောင်း/ငှားအားလုံး')} placeholder={t('ရည်ရွယ်ချက်')} />
          {/* 🌐 value = မြန်မာမူရင်း (query param) · label သာ ဘာသာပြန် */}
          <SearchableSelect options={labelOptions(LAND_TYPE_OPTIONS)} value={land_type} onChange={(v) => setParam('land_type', v)} emptyLabel={t('မြေအမျိုးအစားအားလုံး')} placeholder={t('မြေအမျိုးအစား')} />
          <SearchableSelect options={[{ value: 'pre_sale', label: `🏗️ ${t('ကြိုတင်အရောင်း')}` }, { value: 'under_construction', label: `🚧 ${t('တည်ဆောက်နေဆဲ')}` }, { value: 'completed', label: `✅ ${t('ပြီးစီးပြီး')}` }]} value={project_status} onChange={(v) => setParam('project_status', v)} emptyLabel={t('ပရောဂျက် အားလုံး')} placeholder={t('ပရောဂျက် အခြေအနေ')} />
          <SearchableSelect options={labelOptions(DOC_TYPE_OPTIONS)} value={doc_type} onChange={(v) => setParam('doc_type', v)} emptyLabel={t('စာရွက်စာတမ်းအားလုံး (ဂရံ)')} placeholder={t('စာရွက်စာတမ်း')} />
          {/* 🌐 နေရာနာမည် — value = မြန်မာမူရင်း (query param) · label သာ ဘာသာပြန် */}
          <SearchableSelect options={regions.map((x) => ({ value: x, label: nameLabel(locNames, x) }))} value={region} onChange={(r) => {
            const p = new URLSearchParams(params);
            if (r) p.set('region', r); else p.delete('region');
            // တိုင်းပြောင်းလျှင် ထိုဒေသစာရင်းထဲ မပါတော့သော မြို့နယ်/ရပ်ကွက်ဟောင်းကို ရှင်းသည် (cascade)
            const ts = (r && townshipByRegion[r]) || [];
            if (township && !ts.includes(township)) { p.delete('township'); p.delete('ward'); }
            setParams(p);
          }} emptyLabel={t('တိုင်း/ပြည်နယ်အားလုံး')} placeholder={t('တိုင်း/ပြည်နယ်')} />
          <SearchableSelect options={townshipOptions.map((x) => ({ value: x, label: nameLabel(locNames, x) }))} value={township} onChange={(tv) => {
            const p = new URLSearchParams(params);
            if (tv) p.set('township', tv); else p.delete('township');
            // မြို့နယ်ပြောင်းလျှင် ထိုမြို့နယ်၏ ရပ်ကွက်စာရင်းထဲ မပါတော့သော ရပ်ကွက်ဟောင်းကို ရှင်းသည်
            const newWards = wardByTownship[tv] || [];
            if (ward && !newWards.includes(ward)) p.delete('ward');
            setParams(p);
          }} emptyLabel={t('မြို့နယ်အားလုံး')} placeholder={t('မြို့နယ်')} />
          <SearchableSelect options={wardOptions.map((x) => ({ value: x, label: nameLabel(locNames, x) }))} value={ward} onChange={(v) => setParam('ward', v)} emptyLabel={t('ရပ်ကွက်အားလုံး')} placeholder={t('ရပ်ကွက်/ကျေးရွာ')} />
          <SearchableSelect options={[{ value: 'newest', label: t('အသစ်ဆုံး') }, { value: 'price_low', label: t('ဈေးနည်းဆုံး') }, { value: 'price_high', label: t('ဈေးအများဆုံး (sort)') }]} value={sort} onChange={(v) => setParam('sort', v)} placeholder={t('စီရန်')} />
          {/* ဈေးနှုန်း (သိန်း) — iMyanmarHouse ပုံစံ dropdown step စာရင်း (100 … 100,000 သိန်း) ·
              value သည် URL param `min_price`/`max_price` (သိန်း) အတိုင်းသာ — API သို့ lakhToKyat ဖြင့် ကျပ်အဖြစ် ပို့သည့်အပြင် မ ပြောင်း ·
              step စာရင်းထဲ မပါသော legacy တန်ဖိုး (သိမ်းထားသော link) ရှိလျှင် option အဖြစ် ပေါင်းထည့်ပေးသည် (priceRanges.js) */}
          <div className="sf-price">
            <SearchableSelect options={priceLakhOptions(min_price, t('သိန်း'))} value={min_price} onChange={(v) => setParam('min_price', v)} emptyLabel={t('ဈေးနှုန်း (မှ)')} placeholder={t('ဈေးအနည်းဆုံး (သိန်း)')} />
            <span className="sf-price-sep" aria-hidden="true">–</span>
            <SearchableSelect options={priceLakhOptions(max_price, t('သိန်း'), { andAbove: t('နှင့်အထက်') })} value={max_price} onChange={(v) => setParam('max_price', v)} emptyLabel={t('ဈေးနှုန်း (အတွင်း)')} placeholder={t('ဈေးအများဆုံး (သိန်း)')} />
          </div>
        </div>

        {loading ? <SkGrid count={6} /> : items.length ? (
          <>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
              {items.map((p) => <PropCard key={p.id} p={p} />)}
            </div>
            {items.length < total && (
              <div className="mt-4" style={{ textAlign: 'center' }}>
                <button className="btn btn-outline btn-lg" onClick={loadMore}>{t('နောက်ထပ်ကြည့်ရန်')} ({items.length} / {total})</button>
              </div>
            )}
          </>
        ) : (
          <EmptyState icon="🔍" title={t('အိမ်ခြံမြေ မတွေ့ပါ')} hint={t('စစ်ထုတ်မှုများ ပြောင်းကြည့်ပါ')} />
        )}

        {/* 🗺 မြေပုံ data ဆွဲရန် အချက်ပြ — အမြင့် 0 (မမြင်ရ) */}
        <div ref={mapSentinelRef} aria-hidden="true" />

        {allMap.length > 0 && (
          <div className="mb-4">
            <div className="card-title">{t('🗺️ မြေပုံပေါ်တွင် ကြည့်ရန်')}</div>
            <div className="site-map-card">
              <NearViewportSiteMap items={allMap} height={400} />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
