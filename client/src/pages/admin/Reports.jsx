import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, downloadWithAuth, fmtMoney } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import useDraftCommit from '../../lib/useDraftCommit.js';
import { AreaTimeChart, SimpleBarChart, DealsHBar, YearHeatmap, TownshipLines, DonutChart, WebsitePriceLines, barChartHeight } from '../../components/Charts.jsx';
import { areaText } from '../../components/Labels.jsx';
import { IconDownload, IconDoc, IconMail, IconUsers, IconHome, IconTag, IconTrend, IconChart, IconClock } from '../../components/Icons.jsx';
import { PageSkeleton, SkChart } from '../../components/Skeleton.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';
import Modal from '../../components/Modal.jsx';
import PdfPageOptions, { usePdfPrefs, pdfPrefsQuery } from '../../components/PdfPageOptions.jsx';
import InquiryOpsReport from '../../components/InquiryOpsReport.jsx';
import RevenueMonthTable from '../../components/RevenueMonthTable.jsx';

const PRESETS = [
  { label: 'ယခုလ', from: startOfMonth(), to: '' },
  { label: 'လွန်ခဲ့သော ၃ လ', from: monthsAgo(3), to: '' },
  { label: 'လွန်ခဲ့သော ၆ လ', from: monthsAgo(6), to: '' },
  { label: 'ဒီနှစ်', from: `${new Date().getFullYear()}-01-01`, to: '' },
  { label: 'အားလုံး', from: '', to: '' },
];

const TABS = [
  { key: 'overview', label: '📊 ခြုံငုံ', icon: <IconChart /> },
  { key: 'properties', label: '🏠 အိမ်ခြံမြေ', icon: <IconHome /> },
  { key: 'transactions', label: '💱 ရောင်း/ငှား', icon: <IconTrend /> },
  { key: 'agents', label: '👥 အကျိုးဆောင်', icon: <IconUsers /> },
  { key: 'clients', label: '🤝 Client CRM', icon: <IconUsers /> },
  { key: 'ads', label: '📣 ကြော်ငြာ/ဈေးကွက်', icon: <IconTag /> },
  // 📊 မေးမြန်းချက် Ops — လမ်းကြောင်း (Company/Agent) volume + ဝန်ထမ်းများ၏ လက်ခံ/ဖြေဆိုချိန်
  { key: 'inquiry', label: '📨 မေးမြန်းချက် အလုပ်အတွက် အစီရင်ခံစာ', icon: <IconMail /> },
  { key: 'timeline', label: '🕘 Timeline', icon: <IconClock /> },
];

const TYPE_LABELS = { house: 'အိမ်', land: 'မြေ', condo: 'ကွန်ဒို', farm: 'လယ်ယာ', shop: 'ဆိုင်', office: 'ရုံး' };
const STATUS_LABELS = { available: 'ရောင်းရန်', sold: 'ရောင်းပြီး', rented: 'ငှားပြီး', withdrawn: 'ပြန်ရုတ်' };
const PURPOSE_LABELS = { sale: 'ရောင်း', rent: 'ငှား', both: 'နှစ်မျိုး' };
const CLIENT_TYPE_LABELS = { buyer: 'ဝယ်သူ', seller: 'ရောင်းသူ', tenant: 'ငှားသူ', landlord: 'အိမ်ရှင်', both: 'နှစ်မျိုး' };
const CLIENT_STATUS_LABELS = { new: 'အသစ်', contacted: 'ဆက်သွယ်ပြီး', active: 'တက်ကြွ', closed: 'ပိတ်ပြီး' };
// 🕘 Timeline tab — ဖြစ်ရပ် အမျိုးအစားများ (server ၏ event.kind နှင့် တူရမည်)
const TL_KIND_LABELS = { entry: 'Data သွင်း', change: 'ပြင်ဆင်', deal: 'ရောင်း/ငှား', ad: 'ကြော်ငြာ' };

function startOfMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
function monthsAgo(n) {
  const d = new Date();
  d.setMonth(d.getMonth() - n);
  return d.toISOString().slice(0, 10);
}
function today() {
  return new Date().toISOString().slice(0, 10);
}

export default function Reports() {
  const { t: tr } = useLang();
  // Tab + filter အားလုံးကို URL params ထဲ သိမ်းသည် — link share/back လုပ်လို့ရရန်
  const [params, setParams] = useSearchParams();
  // setSearchParams(function) သည် closure ၏ searchParams ကိုသာ ရသောကြောင့်
  // handler တစ်ခုအတွင်း setParams များစွာခေါ်လျှင် နောက်ဆုံးတစ်ခုသာ ကျန်သည် —
  // ထို့ကြောင့် ပြောင်းလဲမှုအားလုံးကို URLSearchParams တစ်ခုတည်းတွင် စုပြီး setParams တစ်ကြိမ်သာ ခေါ်သည်
  const commitParams = (mutator) => {
    const p = new URLSearchParams(params);
    mutator(p);
    setParams(p, { replace: true });
  };
  const setParam = (k, v) => commitParams((p) => { if (v) p.set(k, v); else p.delete(k); });
  const tab = params.get('tab') || 'overview';
  // tab ပြောင်းတိုင်း အပေါ်ဆုံးသို့ — tab အသစ်၏ content ပိုတိုပါက browser က scroll ကို
  // အောက်ဆုံးသို့ clamp လုပ်တတ်သည်
  const setTab = (t) => { setParam('tab', t); window.scrollTo(0, 0); };
  // ဗလာဖျက်လျှင် "ကန့်သတ်မထား" ဟု အဓိပ္ပါယ် — param မရှိမှသာ မူလ default သုံးသည်
  const from = params.get('from') ?? monthsAgo(6);
  const setFrom = (v) => commitParams((p) => p.set('from', v));
  const to = params.get('to') ?? today();
  const setTo = (v) => commitParams((p) => p.set('to', v));
  const yearSel = params.get('year') || '';
  const setYearSel = (v) => setParam('year', v);
  const heatMode = params.get('heat') || 'amount';
  const setHeatMode = (v) => setParam('heat', v);
  const regionSel = params.get('region') || '';
  const setRegionSel = (v) => setParam('region', v);
  const regionSource = params.get('src') || 'market'; // transactions | market — ဈေးကွက်စာရင်းကို မှတ်တမ်းနဲ့ မရောရ (မူလ = ဈေးကွက်စာရင်း)
  const setRegionSource = (v) => setParam('src', v);
  const regionMetric = params.get('metric') || (regionSource === 'market' ? 'price' : 'count'); // ဈေးကွက်စာရင်းမှာ ဈေးနှုန်း အတက်အကျ (တစ်ကွက်ဈေး) ကို မူလအနေနဲ့ ပြသည်
  const setRegionMetric = (v) => setParam('metric', v);
  const regionGranularity = params.get('gran') || 'month';
  const setRegionGranularity = (v) => setParam('gran', v);

  // ကော်လံအကျယ် ချိန်ညှိခြင်း — tab တစ်ခုစီ၏ ဇယားအတွက် localStorage သီးခြား မှတ်မိသည်
  const rTopProps = useColumnResize('umtk:report-topprops');
  const rProps = useColumnResize('umtk:report-props');
  const rTxn = useColumnResize('umtk:report-txn');
  const rAgents = useColumnResize('umtk:report-agents');
  const rClients = useColumnResize('umtk:report-clients');
  const rAds = useColumnResize('umtk:report-ads');
  const rTlProps = useColumnResize('umtk:report-tlprops');
  const rTlEvents = useColumnResize('umtk:report-tlevents');

  // ---- tab-specific filter objects (URL params မှ ဆောက်သည်) ----
  const propsFilter = {
    q: params.get('p_q') || '',
    type: params.get('p_type') || '',
    status: params.get('p_status') || '',
    purpose: params.get('p_purpose') || '',
    region: params.get('p_region') || '',
    township: params.get('p_township') || '',
    agent: params.get('p_agent') || '',
  };
  const setPropsFilter = (updater) => {
    const next = typeof updater === 'function' ? updater(propsFilter) : updater;
    commitParams((p) => {
      ['q', 'type', 'status', 'purpose', 'region', 'township', 'agent'].forEach((k) => {
        if (next[k]) p.set(`p_${k}`, next[k]); else p.delete(`p_${k}`);
      });
    });
  };
  const txnFilter = { kind: params.get('t_kind') || '' };
  const setTxnFilter = (updater) => {
    const next = typeof updater === 'function' ? updater(txnFilter) : updater;
    commitParams((p) => { if (next.kind) p.set('t_kind', next.kind); else p.delete('t_kind'); });
  };
  // `kind` — ဖြစ်ရပ် အမျိုးအစား စစ်ထုတ်မှု (entry|change|deal|ad) — ဇယား badge/ကတ် နှိပ်လျှင် သတ်မှတ်သည်
  const tlFilter = { q: params.get('tl_q') || '', property_id: params.get('tl_id') || '', kind: params.get('tl_kind') || '' };
  const setTlFilter = (updater) => {
    const next = typeof updater === 'function' ? updater(tlFilter) : updater;
    commitParams((p) => {
      if (next.q) p.set('tl_q', next.q); else p.delete('tl_q');
      if (next.property_id) p.set('tl_id', next.property_id); else p.delete('tl_id');
      if (next.kind) p.set('tl_kind', next.kind); else p.delete('tl_kind');
    });
  };
  // Ads tab — from/to (ရက်အပိုင်းအခြား) + q (မြို့နယ်/ခေါင်းစဉ်/Website/Agent ရှာဖွေ) — chart ရော table ရော filter လိုက်သည်
  const adsFilter = { from: params.get('ad_from') || '', to: params.get('ad_to') || '', q: params.get('ad_q') || '' };
  const setAdsFilter = (updater) => {
    const next = typeof updater === 'function' ? updater(adsFilter) : updater;
    commitParams((p) => {
      if (next.from) p.set('ad_from', next.from); else p.delete('ad_from');
      if (next.to) p.set('ad_to', next.to); else p.delete('ad_to');
      if (next.q) p.set('ad_q', next.q); else p.delete('ad_q');
    });
  };

  // Text inputs — draft နဲ့ ရိုက်ပြီး debounce commit (မြန်မာစာ IME မပျက်စေရန်)
  const [pQDraft, setPQDraft] = useDraftCommit(propsFilter.q, (v) => setPropsFilter((f) => ({ ...f, q: v })));
  const [pTsDraft, setPTsDraft] = useDraftCommit(propsFilter.township, (v) => setPropsFilter((f) => ({ ...f, township: v })));
  const [pAgDraft, setPAgDraft] = useDraftCommit(propsFilter.agent, (v) => setPropsFilter((f) => ({ ...f, agent: v })));
  const [tlQDraft, setTlQDraft] = useDraftCommit(tlFilter.q, (v) => setTlFilter((f) => ({ ...f, q: v })));
  const [adQDraft, setAdQDraft] = useDraftCommit(adsFilter.q, (v) => setAdsFilter((f) => ({ ...f, q: v })));

  const [timeline, setTimeline] = useState([]);
  const [breakdown, setBreakdown] = useState(null);
  const [geo, setGeo] = useState(null);
  const [regionTrend, setRegionTrend] = useState([]);
  const [regionLoading, setRegionLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState(null); // inventory value · commission · follow-ups (tab အားလုံးအတွက်)
  const { toast } = useToast();
  const [showEmail, setShowEmail] = useState(false);
  const [sending, setSending] = useState(false);
  const [emailTo, setEmailTo] = useState('');

  // ---- tab-specific data ----
  const [propsData, setPropsData] = useState([]);
  const [propsLoading, setPropsLoading] = useState(false);
  const [txnData, setTxnData] = useState([]);
  const [txnLoading, setTxnLoading] = useState(false);
  const [agentData, setAgentData] = useState([]);
  const [agentLoading, setAgentLoading] = useState(false);
  const [clientData, setClientData] = useState([]);
  const [clientLoading, setClientLoading] = useState(false);
  const [adsData, setAdsData] = useState([]);
  const [adsTrend, setAdsTrend] = useState([]); // လအလိုက် Website တစ်ခုစီ၏ ပျမ်းမျှဈေး — price-trend line chart
  const [adsLoading, setAdsLoading] = useState(false);
  const [tlData, setTlData] = useState(null);
  const [tlLoading, setTlLoading] = useState(false);
  // 🕘 Timeline — ကော်လံ/ကတ် နှိတ်လျှင် ပြမည့် အသေးစိတ် popup (အိမ်ခြံမြေ + အမျိုးအစား)
  const [tlDetail, setTlDetail] = useState(null);
  const [tlDetailItems, setTlDetailItems] = useState([]);
  const [tlDetailLoading, setTlDetailLoading] = useState(false);

  const sendReportEmail = async (t = tab) => {
    if (!emailTo.trim()) { toast(tr('Email လိပ်စာ ထည့်ပါ'), 'warning'); return; }
    setSending(true);
    try {
      // 📄 email ပါ ရွေးထားသည့် စာမျက်နှာ ဆက်တင်အတိုင်း ထွက်ရန်
      const res = await api.post('/api/reports/email', { from, to, recipient: emailTo.trim(), tab: t, format: pdfPage.format, landscape: pdfPage.landscape ? '1' : '' });
      toast(res.message || tr('Email ပို့ပြီးပါပြီ'));
      setEmailTo('');
    } catch (e) { toast(e.message, 'error'); } finally { setSending(false); }
  };

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const days = from && to ? Math.round((new Date(to) - new Date(from)) / 86400000) : 400;
        const granularity = days <= 90 ? 'day' : 'month';
        const [t, b, g, s] = await Promise.all([
          api.get(`/api/reports/timeline?from=${from || ''}&to=${to || ''}&granularity=${granularity}`),
          api.get('/api/reports/breakdown'),
          api.get(`/api/reports/geo?from=${from || ''}&to=${to || ''}`),
          api.get('/api/reports/summary'),
        ]);
        setTimeline(t.items);
        setBreakdown(b);
        setGeo(g);
        setSummary(s);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    })();
  }, [from, to]);

  // Properties tab
  useEffect(() => {
    if (tab !== 'properties') return;
    let cancelled = false;
    (async () => {
      setPropsLoading(true);
      try {
        const p = new URLSearchParams();
        Object.entries(propsFilter).forEach(([k, v]) => { if (v) p.set(k, v); });
        const r = await api.get(`/api/reports/properties?${p.toString()}`);
        if (!cancelled) setPropsData(r.items || []);
      } catch (e) { console.error(e); } finally { if (!cancelled) setPropsLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [tab, propsFilter.q, propsFilter.type, propsFilter.status, propsFilter.purpose, propsFilter.region, propsFilter.township, propsFilter.agent]);

  // Transactions tab
  useEffect(() => {
    if (tab !== 'transactions') return;
    let cancelled = false;
    (async () => {
      setTxnLoading(true);
      try {
        const r = await api.get(`/api/reports/export-data?from=${from || ''}&to=${to || ''}&kind=${txnFilter.kind}`);
        if (!cancelled) setTxnData(r.items || []);
      } catch (e) { console.error(e); } finally { if (!cancelled) setTxnLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [tab, from, to, txnFilter.kind]);

  // Agents tab
  useEffect(() => {
    if (tab !== 'agents') return;
    let cancelled = false;
    (async () => {
      setAgentLoading(true);
      try {
        const r = await api.get('/api/reports/agents');
        if (!cancelled) setAgentData(r.items || []);
      } catch (e) { console.error(e); } finally { if (!cancelled) setAgentLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [tab]);

  // Clients tab
  useEffect(() => {
    if (tab !== 'clients') return;
    let cancelled = false;
    (async () => {
      setClientLoading(true);
      try {
        const r = await api.get('/api/reports/clients');
        if (!cancelled) setClientData(r.items || []);
      } catch (e) { console.error(e); } finally { if (!cancelled) setClientLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [tab]);

  // Ads tab — filter (from/to/q) အတိုင်း chart ရော table ရော ပြန်တင်သည်
  useEffect(() => {
    if (tab !== 'ads') return;
    let cancelled = false;
    (async () => {
      setAdsLoading(true);
      try {
        const qs = new URLSearchParams();
        if (adsFilter.from) qs.set('from', adsFilter.from);
        if (adsFilter.to) qs.set('to', adsFilter.to);
        if (adsFilter.q) qs.set('q', adsFilter.q);
        const s = qs.toString();
        const r = await api.get(`/api/reports/ads${s ? `?${s}` : ''}`);
        if (!cancelled) { setAdsData(r.items || []); setAdsTrend(r.trend || []); }
      } catch (e) { console.error(e); } finally { if (!cancelled) setAdsLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [tab, adsFilter.from, adsFilter.to, adsFilter.q]);

  // Timeline tab
  useEffect(() => {
    if (tab !== 'timeline') return;
    let cancelled = false;
    (async () => {
      setTlLoading(true);
      try {
        const p = new URLSearchParams();
        if (tlFilter.q) p.set('q', tlFilter.q);
        if (tlFilter.property_id) p.set('property_id', tlFilter.property_id);
        if (tlFilter.kind) p.set('kind', tlFilter.kind);
        const r = await api.get(`/api/reports/property-timeline?${p.toString()}`);
        if (!cancelled) setTlData(r);
      } catch (e) { console.error(e); } finally { if (!cancelled) setTlLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [tab, tlFilter.q, tlFilter.property_id, tlFilter.kind]);

  // 📄 PDF မထုတ်မီ စာမျက်နှာ အရွယ်အစား/အပြင်အဆင် ရွေးသည် (pdfOpts = ရွေးနေသည့် tab)
  const [pdfPage, setPdfPage] = usePdfPrefs();
  const [pdfOpts, setPdfOpts] = useState(null);

  const exportPdf = async (t = tab) => {
    setPdfOpts(null);
    toast(tr('PDF ထုတ်နေသည် — ပထမအကြိမ် တစ်မိနစ်ခန့် ကြာနိုင်သည်…'));
    const qs = new URLSearchParams({ tab: t, from: from || '', to: to || '' });
    for (const [k, v] of new URLSearchParams(pdfPrefsQuery(pdfPage))) qs.set(k, v);
    if (t === 'properties') Object.entries(propsFilter).forEach(([k, v]) => { if (v) qs.set(k, v); });
    if (t === 'transactions' && txnFilter.kind) qs.set('kind', txnFilter.kind);
    if (t === 'timeline' && tlFilter.property_id) qs.set('property_id', tlFilter.property_id);
    try { await downloadWithAuth(`/api/reports/export/pdf?${qs.toString()}`, `report_${t}.pdf`); toast(tr('PDF ဒေါင်းလုဒ် စတင်ပါပြီ')); }
    catch (e) { toast(e.message || tr('PDF ထုတ်မရပါ'), 'error'); }
  };

  const exportExcel = async (t = tab) => {
    const qs = new URLSearchParams({ tab: t, from: from || '', to: to || '' });
    if (t === 'properties') Object.entries(propsFilter).forEach(([k, v]) => { if (v) qs.set(k, v); });
    if (t === 'transactions' && txnFilter.kind) qs.set('kind', txnFilter.kind);
    if (t === 'timeline' && tlFilter.property_id) qs.set('property_id', tlFilter.property_id);
    try { await downloadWithAuth(`/api/reports/export?${qs.toString()}`, `report_${t}.xlsx`); toast(tr('Excel ဒေါင်းလုဒ် စတင်ပါပြီ')); }
    catch (e) { toast(e.message || tr('Excel ထုတ်မရပါ'), 'error'); }
  };

  // Region drill-down
  useEffect(() => {
    if (!regionSel) { setRegionTrend([]); return; }
    let cancelled = false;
    (async () => {
      setRegionLoading(true);
      try {
        const params = new URLSearchParams({ granularity: regionGranularity });
        if (regionGranularity === 'month') { params.set('from', from || ''); params.set('to', to || ''); }
        if (regionSel !== 'ALL') params.set('region', regionSel);
        params.set('source', regionSource);
        const r = await api.get(`/api/reports/geo/region-trend?${params.toString()}`);
        if (!cancelled) setRegionTrend(r.items || []);
      } catch (e) {
        console.error(e);
      } finally {
        if (!cancelled) setRegionLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [regionSel, regionGranularity, regionSource, from, to]);

  const totals = useMemo(() => {
    return timeline.reduce((acc, x) => ({
      sale_amount: acc.sale_amount + Number(x.sale_amount || 0),
      rent_amount: acc.rent_amount + Number(x.rent_amount || 0),
      sale_count: acc.sale_count + Number(x.sale_count || 0),
      rent_count: acc.rent_count + Number(x.rent_count || 0),
      commission: acc.commission + Number(x.commission || 0),
    }), { sale_amount: 0, rent_amount: 0, sale_count: 0, rent_count: 0, commission: 0 });
  }, [timeline]);

  // ရောင်း/ငှား tab — ရွေးထားသော ကာလ (preset သို့မဟုတ် date ရွေးချယ်မှု) အတွင်း စုစုပေါင်းများ
  const txnTotals = useMemo(() => {
    return (txnData || []).reduce((acc, x) => {
      const amt = Number(x.price || 0);
      const com = Number(x.commission || 0);
      if (x.kind === 'sale') { acc.sale_amount += amt; acc.sale_count += 1; }
      else { acc.rent_amount += amt; acc.rent_count += 1; }
      acc.commission += com;
      return acc;
    }, { sale_amount: 0, rent_amount: 0, sale_count: 0, rent_count: 0, commission: 0 });
  }, [txnData]);

  // 🕘 Timeline — ဖြစ်ရပ် ဇယားသို့ ဆင်း (ကတ်/ခလုတ် နှိတ်လျှင် ထို အမျိုးအစား (+အိမ်ခြံမြေ) သာ ပြ)
  // ⚠️ toggle သည် **patch တစ်ခုလုံး တူမှသာ** ဖျက်သည် — မတူသော အိမ်ခြံမြေ၏ တူညီသည့် badge ကို
  //    နှိတ်လျှင် အမျိုးအစားကို မဖျက်ဘဲ ထို အိမ်ခြံမြေသို့ ပြောင်းသည် (မဟုတ်လျှင် မလိုလားသည့် ရလဒ် ထွက်သည်)
  const diveTl = (patch) => {
    setTlFilter((f) => {
      const same = Object.entries(patch).every(([k, v]) => String(f[k] || '') === String(v || ''));
      if (same) {
        const next = { ...f };
        for (const k of Object.keys(patch)) next[k] = '';
        return next;
      }
      return { ...f, ...patch };
    });
    setTimeout(() => document.getElementById('tl-events')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  // အိမ်ခြံမြေ တစ်ခု၏ သက်ဆိုင်ရာ ဖြစ်ရပ်များ (ပြင်ဆင်မှု/ရောင်း-ငှား/ကြော်ငြာ) ကို popup တွင် ပြ
  const openTlDetail = async (property, kind) => {
    setTlDetail({ property, kind });
    setTlDetailLoading(true);
    setTlDetailItems([]);
    try {
      const r = await api.get(`/api/reports/property-timeline?property_id=${property.id}`);
      setTlDetailItems((r.events || []).filter((e) => e.kind === kind));
    } catch (e) { toast(e.message, 'error'); }
    finally { setTlDetailLoading(false); }
  };

  const dealsData = timeline.map((x) => ({
    period: x.period,
    sale: Number(x.sale_count || 0),
    rent: Number(x.rent_count || 0),
  }));  const setPreset = (p) => {
    commitParams((q) => { q.delete('year'); q.set('from', p.from); q.set('to', p.to || today()); });
  };

  const pickYear = (y) => {
    commitParams((q) => {
      if (!y) { q.delete('year'); q.set('from', ''); q.set('to', today()); return; }
      q.set('year', y); q.set('from', `${y}-01-01`); q.set('to', `${y}-12-31`);
    });
  };
  const changeFrom = (v) => { commitParams((q) => { q.delete('year'); q.set('from', v); }); };
  const changeTo = (v) => { commitParams((q) => { q.delete('year'); q.set('to', v); }); };

  const topByAmount = (rows, kind) => {
    const top = [...(rows || [])].sort((a, b) => Number(b.sale_amount) - Number(a.sale_amount))[0];
    return top && Number(top.sale_amount) > 0 ? `${top.label} — ${fmtMoney(top.sale_amount)}` : '—';
  };

  const bestPerYear = (rows) => {
    const best = {};
    (rows || []).forEach((r) => {
      const v = heatMode === 'count' ? Number(r.total || 0) : Number(r.total_amount || 0);
      if (v <= 0) return;
      const cur = best[r.year];
      if (!cur || v > cur.v) best[r.year] = { label: r.label, v };
    });
    return Object.keys(best).sort().map((y) => {
      const b = best[y];
      return `${y} → ${b.label} (${heatMode === 'count' ? `${b.v} ကြိမ်` : fmtMoney(b.v)})`;
    }).join(' · ') || '—';
  };

  const exportBar = (t) => (
    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
      <button className="btn btn-outline" onClick={() => setPdfOpts(t)}><IconDoc /> {tr('PDF ထုတ်ရန်')}</button>
      <button className="btn btn-outline" onClick={() => exportExcel(t)}><IconDownload /> {tr('Excel ထုတ်ရန်')}</button>
      {t === 'transactions' && (
        <button className="btn btn-outline" onClick={() => setShowEmail((v) => !v)} title={tr('အစီရင်ခံစာ PDF ကို email သို့ ပို့ရန်')}>
          <IconMail /> {tr('Email ပို့ရန်')}
        </button>
      )}
    </div>
  );

  const empty = (msg = tr('ဒေတာ မရှိပါ')) => (
    <div className="empty" style={{ padding: 32 }}><h3>{msg}</h3></div>
  );

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{tr('အစီရင်ခံစာ')}</h1>
          <div className="muted text-sm">{tr('အချိန်ကာလအလိုက် ရောင်း/ငှားမှု စာရင်းဇယားများ — အပြည့်အစုံ အစီရင်ခံစာများ')}</div>
        </div>
        {/* 📊 inquiry tab တွင် PDF/Excel export မထောက်ပံ့ရသေး — ခလုတ် ပြပြီး error မဖြစ်စေရ */}
        {tab !== 'overview' && tab !== 'inquiry' && exportBar(tab)}
      </div>

      <div className="tabs mb-4" style={{ padding: '0 4px' }}>
        {TABS.map((t) => (
          <button key={t.key} type="button" className={`tab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>
            <span style={{ marginRight: 4 }}>{t.icon}</span>{tr(t.label)}
          </button>
        ))}
      </div>

      {/* 📄 PDF စာမျက်နှာ ဆက်တင် — ထုတ်မည့် tab ကို ရွေးပြီးမှ ဤနေရာတွင် အတည်ပြုသည် */}
      <Modal open={!!pdfOpts} onClose={() => setPdfOpts(null)} title={tr('PDF စာမျက်နှာ ဆက်တင်')}
        footer={<>
          <button className="btn btn-outline" onClick={() => setPdfOpts(null)}>{tr('မလုပ်တော့ပါ')}</button>
          <button className="btn btn-primary" onClick={() => exportPdf(pdfOpts)}>{tr('PDF ထုတ်မည်')}</button>
        </>}>
        <PdfPageOptions value={pdfPage} onChange={setPdfPage} />
      </Modal>

      {showEmail && tab === 'transactions' && (
        <div className="filter-bar mb-4" style={{ border: '1px dashed var(--brand)', background: 'color-mix(in srgb, var(--brand) 4%, white)' }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <IconMail />
            <input className="input" style={{ maxWidth: 340 }} type="email" placeholder="recipient@example.com" value={emailTo}
              onChange={(e) => setEmailTo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendReportEmail('transactions')} />
            <button className="btn btn-brand" disabled={sending} onClick={() => sendReportEmail('transactions')}>
              {sending ? tr('ပို့နေသည်…') : '📧 ' + tr('အစီရင်ခံစာ PDF ပို့မည်')}
            </button>
            <span className="muted text-sm" style={{ alignSelf: 'center' }}>{tr('ဆက်တင်မှ SMTP ဖွင့်ထားရန် လိုအပ်သည်')}</span>
          </div>
        </div>
      )}

      {(tab === 'overview' || tab === 'transactions') && (
        <div className="filter-bar mb-4">
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {PRESETS.map((p) => {
              const active = p.from === from && (p.to || today()) === to;
              return (
                <button key={tr(p.label)} className={`btn btn-sm ${active ? 'btn-brand' : 'btn-outline'}`} onClick={() => setPreset(p)}>{tr(p.label)}</button>
              );
            })}
          </div>
          <div className="spacer" />
          <SearchableSelect style={{ width: 110 }} options={(geo?.years || []).map((y) => ({ value: y, label: y }))} value={yearSel} onChange={pickYear} emptyLabel={tr('နှစ် အားလုံး')} placeholder={tr('နှစ်')} />
          <label className="text-sm muted">{tr('မှ')}</label>
          <input className="input input-sm" type="date" value={from} onChange={(e) => changeFrom(e.target.value)} />
          <label className="text-sm muted">{tr('ထိ')}</label>
          <input className="input input-sm" type="date" value={to} onChange={(e) => changeTo(e.target.value)} />
        </div>
      )}

      {/* စာရင်းဇယားတစ်ခုချင်းစီအပေါ်တွင် — စုစုပေါင်း ပိုင်ဆိုင်မှုတန်ဖိုး · ကော်မရှင် · Follow-up ကျန်ရှိ */}
      {summary && tab !== 'overview' && tab !== 'timeline' && (
        <div className="grid mb-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <div className="stat-card"><div className="label">{tr('စုစုပေါင်း ပိုင်ဆိုင်မှုတန်ဖိုး')}</div><div className="value" style={{ color: 'var(--brand-600)' }}>{fmtMoney(summary.properties?.inventory_value)}</div><div className="sub">{summary.properties?.available || 0} {tr('ခု ရောင်းရန်/ငှားရန် ရှိ')}</div></div>
          <div className="stat-card"><div className="label">{tr('စုစုပေါင်း ကော်မရှင်')}</div><div className="value" style={{ color: 'var(--accent-600)' }}>{fmtMoney(summary.revenue?.total_commission)}</div><div className="sub">{tr('ပြီးစီးသော အရောင်း/ငှား အားလုံး')}</div></div>
          <div className="stat-card"><div className="label">{tr('Follow-up ကျန်ရှိ')}</div><div className="value">{summary.follow_ups?.pending || 0} {tr('ခု')}</div><div className="sub">{summary.follow_ups?.overdue || 0} {tr('ခု ရက်ကျော်')}</div></div>
        </div>
      )}

      {tab === 'overview' && (loading ? <PageSkeleton variant="dashboard" /> : (
        <>
          <div className="grid grid-4 mb-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
            <div className="stat-card"><div className="label">{tr('ရောင်းရငွေ')}</div><div className="value" style={{ color: 'var(--brand-600)' }}>{fmtMoney(totals.sale_amount)}</div><div className="sub">{totals.sale_count} {tr('ကြိမ်')}</div></div>
            <div className="stat-card"><div className="label">{tr('ငှားရငွေ')}</div><div className="value" style={{ color: 'var(--accent-readable)' }}>{fmtMoney(totals.rent_amount)}</div><div className="sub">{totals.rent_count} {tr('ကြိမ်')}</div></div>
            <div className="stat-card"><div className="label">{tr('အကျိုးဆောင် ဝင်ငွေ')}</div><div className="value" style={{ color: 'var(--accent-readable)' }}>{fmtMoney(totals.commission)}</div><div className="sub">{tr('ကော်မရှင် စုစုပေါင်း')}</div></div>
            <div className="stat-card"><div className="label">{tr('စုစုပေါင်း အရောင်းအဝယ်')}</div><div className="value">{totals.sale_count + totals.rent_count} {tr('ကြိမ်')}</div><div className="sub">{tr('ရွေးထားသော ကာလအတွင်း')}</div></div>
          </div>

          <div className="chart-card mb-4">
            <div className="row-between mb-2" style={{ alignItems: 'flex-end' }}>
              <div>
                <div className="card-title">{tr('ဒေသ ရွေးပြီး မြို့နယ်/ဒေသများကို Line ဇယားနဲ့ ယှဉ်ကြည့်ရန်')}</div>
                <div className="muted text-sm">
                  {regionSource === 'market'
                    ? tr('ဈေးကွက်စာရင်းများ (Market Watch — manual ထည့်ထားသော စာရင်း) သာ — တစ်ကွက်ဈေးနှုန်း အတက်အကျ ဒေသအလိုက် ယှဉ်ကြည့်ရန်')
                    : regionSel === 'ALL'
                      ? tr('အရောင်း/ငှား မှတ်တမ်းများသာ (ဈေးကွက်စာရင်း မပါ) — ဒေသတစ်ခုချင်းစီ၏ လမ်းကြောင်း (ဒေသတစ်ခု = မျဉ်းတစ်ကြောင်း)')
                      : regionGranularity === 'year'
                        ? tr('ထိုတိုင်း/ပြည်နယ်ထဲက မြို့နယ်တစ်ခုချင်းစီ၏ လမ်းကြောင်း — နှစ်အားလုံး နှိုင်းယှဉ် (နှစ်တစ်ခု = မျဉ်းတစ်ကြောင်း၏ အမှတ်)')
                        : tr('ရွေးထားသောကာလအတွင်း ထိုတိုင်း/ပြည်နယ်ထဲက မြို့နယ်တစ်ခုချင်းစီ၏ လမ်းကြောင်း (မြို့နယ်တစ်ခု = မျဉ်းတစ်ကြောင်း)')}
                </div>
              </div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <div className="seg" style={{ display: 'flex', gap: 4, padding: 3 }}>
                  <button className={`btn btn-sm${regionSource === 'market' ? ' btn-brand' : ' btn-ghost'}`} onClick={() => setRegionSource('market')}>{tr('ဈေးကွက်စာရင်း')}</button>
                  <button className={`btn btn-sm${regionSource === 'transactions' ? ' btn-brand' : ' btn-ghost'}`} onClick={() => setRegionSource('transactions')}>{tr('အရောင်းဝယ်မှတ်တမ်း')}</button>
                </div>
                <SearchableSelect style={{ width: 180 }} options={[{ value: 'ALL', label: tr('🌏 ဒေသ အားလုံး') }, ...(geo?.regions || []).map((r) => ({ value: r, label: r }))]} value={regionSel} onChange={setRegionSel} emptyLabel={tr('— ဒေသ ရွေးပါ —')} placeholder={tr('ဒေသ')} />
                <button className={`btn btn-sm${regionGranularity === 'month' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionGranularity('month')}>{tr('လ')}</button>
                <button className={`btn btn-sm${regionGranularity === 'year' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionGranularity('year')}>{tr('နှစ်')}</button>
                {regionSource === 'market' ? (
                  <>
                    <button className={`btn btn-sm${regionMetric === 'price' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionMetric('price')}>{tr('ဈေးနှုန်း')}</button>
                    <button className={`btn btn-sm${regionMetric === 'amount' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionMetric('amount')}>{tr('ငွေပမာဏ')}</button>
                  </>
                ) : (
                  <>
                    <button className={`btn btn-sm${regionMetric === 'count' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionMetric('count')}>{tr('အရေအတွက်')}</button>
                    <button className={`btn btn-sm${regionMetric === 'amount' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionMetric('amount')}>{tr('ငွေပမာဏ')}</button>
                    <button className={`btn btn-sm${regionMetric === 'purpose' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionMetric('purpose')}>{tr('ရောင်း/ငှား')}</button>
                  </>
                )}
              </div>
            </div>
            {regionLoading ? (
              <SkChart bars={12} h={300} />
            ) : regionSel ? (
              <div className="chart-wrap" style={{ height: 360 }}>
                <TownshipLines data={regionTrend} mode={regionMetric} labelKey={regionSel === 'ALL' ? 'region' : 'township'}
                  emptyText={regionSource === 'market' ? tr('ရွေးထားသော ကာလအတွင်း ဈေးကွက်စာရင်း မရှိသေးပါ။') : tr('ရွေးထားသော ကာလအတွင်း အရောင်းအဝယ် မှတ်တမ်း မရှိသေးပါ။')} />
              </div>
            ) : (
              <div className="muted text-sm" style={{ padding: 48, textAlign: 'center' }}>
                👆 {tr('ဒေသ တစ်ခု ရွေးပါ — ဥပမာ "ရန်ကုန်" — သို့မဟုတ် "ဒေသ အားလုံး" ရွေးပြီး ဒေသချင်း ယှဉ်ကြည့်နိုင်သည်')}
              </div>
            )}
          </div>

          <div className="grid grid-stack mb-4" style={{ gridTemplateColumns: '1.5fr 1fr' }}>
            <div className="chart-card">
              <div className="card-title">{tr('ငွေကြေးစီးဆင်းမှု')}</div>
              <div className="chart-wrap">
                <AreaTimeChart data={timeline} series={[
                  { key: 'sale_amount', name: tr('ရောင်းရငွေ'), color: 'var(--brand-600)' },
                  { key: 'rent_amount', name: tr('ငှားရငွေ'), color: 'var(--accent)' },
                ]} />
              </div>
            </div>
            <div className="chart-card">
              <div className="card-title">{tr('အရောင်းအဝယ် အရေအတွက်')}</div>
              <div className="chart-wrap">
                <AreaTimeChart data={dealsData} money={false} series={[
                  { key: 'sale', name: tr('ရောင်းမှု'), color: 'var(--brand)' },
                  { key: 'rent', name: tr('ငှားမှု'), color: '#d97706' },
                ]} />
              </div>
            </div>
          </div>

          <RevenueMonthTable data={timeline} limit={0} />

          <div className="mb-4">
            <div className="row-between mb-2" style={{ alignItems: 'flex-end' }}>
              <div>
                <div className="card-title">{tr('မြို့နယ် × နှစ် — ဘယ်မြို့နယ်က ဘယ်နှစ်မှာ ရောင်းကောင်းလဲ')}</div>
                <div className="muted text-sm">{tr('နှစ်အားလုံး နှိုင်းယှဉ်ထားသည် · အကွက်အရောင် ရင့်လေ ရောင်းအား များလေ')}</div>
              </div>
              <div className="seg" style={{ display: 'flex', gap: 6 }}>
                <button className={`btn btn-sm${heatMode === 'amount' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setHeatMode('amount')}>{tr('ငွေပမာဏ')}</button>
                <button className={`btn btn-sm${heatMode === 'count' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setHeatMode('count')}>{tr('အရေအတွက်')}</button>
              </div>
            </div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))' }}>
              <div className="chart-card">
                <div className="card-title">{tr('မြို့နယ်အလိုက်')}</div>
                <YearHeatmap rows={geo?.by_township_year || []} monthRows={geo?.by_township_month || []} mode={heatMode} />
                <div className="chart-note">🏆 {tr('နှစ်အလိုက် ထိပ်တန်း')}: {bestPerYear(geo?.by_township_year)}</div>
              </div>
              <div className="chart-card">
                <div className="card-title">{tr('တိုင်း/ပြည်နယ်အလိုက်')}</div>
                <YearHeatmap rows={geo?.by_region_year || []} monthRows={geo?.by_region_month || []} mode={heatMode} />
                <div className="chart-note">🏆 {tr('နှစ်အလိုက် ထိပ်တန်း')}: {bestPerYear(geo?.by_region_year)}</div>
              </div>
            </div>
          </div>

          <div className="grid grid-stack mb-4" style={{ gridTemplateColumns: '1fr 1.3fr' }}>
            <div className="chart-card">
              <div className="card-title">{tr('မြို့နယ်အလိုက် အိမ်ခြံမြေအရေအတွက် (စာရင်းထဲရှိ)')}</div>
              <div className="chart-note">{tr('အိမ်ခြံမြေရှိသည့် မြို့နယ်များ အကုန်အစုံ')} ({((breakdown?.by_township) || []).length} {tr('ခု')})</div>
              <div className="chart-wrap" style={{ height: barChartHeight(breakdown?.by_township) }}>
                <DealsHBar data={(breakdown?.by_township || []).map((x) => ({ label: x.label, n: x.n }))} series={[{ key: 'n', name: tr('အရေအတွက်'), color: 'var(--brand-600)' }]} />
              </div>
            </div>
            <div className="card">
              <div className="card-title" style={{ padding: '16px 20px 0' }}>{tr('လူကြိုက်အများဆုံး အိမ်ခြံမြေများ')}</div>
              <div className="table-scroll">
                <table className="data-table">
                  <ResizeCols n={5} colWidths={rTopProps.colWidths} />
                  <thead><tr>
                    <th style={{ minWidth: rTopProps.colWidths[0] }}>{tr('ကုဒ်')}<ResizeHandle idx={0} onResize={rTopProps.startResize} /></th>
                    <th style={{ minWidth: rTopProps.colWidths[1] }}>{tr('ခေါင်းစဉ်')}<ResizeHandle idx={1} onResize={rTopProps.startResize} /></th>
                    <th style={{ minWidth: rTopProps.colWidths[2] }}>{tr('မြို့နယ် / ရပ်ကွက်')}<ResizeHandle idx={2} onResize={rTopProps.startResize} /></th>
                    <th style={{ minWidth: rTopProps.colWidths[3] }}>{tr('အရောင်းအဝယ်')}<ResizeHandle idx={3} onResize={rTopProps.startResize} /></th>
                    <th style={{ minWidth: rTopProps.colWidths[4] }}>{tr('ကြည့်ရှုမှု')}<ResizeHandle idx={4} onResize={rTopProps.startResize} /></th>
                  </tr></thead>
                  <tbody>
                    {(breakdown?.top_properties || []).map((p) => (
                      <tr key={p.id}>
                        <td className="mono">{p.code}</td>
                        <td>{p.title}</td>
                        <td>{[p.township, p.ward_village].filter(Boolean).join(' · ') || '—'}</td>
                        <td><span className="badge badge-completed">{p.deals} {tr('ကြိမ်')}</span></td>
                        <td>{p.views}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <TableMoreHint />
              </div>
            </div>
          </div>

          <div className="grid mb-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))' }}>
            <div className="chart-card">
              <div className="card-title">{tr('မြို့နယ်အလိုက် အရောင်း/ငှား အရေအတွက် (ရွေးထားသောကာလ)')}</div>
              <div className="chart-wrap" style={{ height: barChartHeight(geo?.by_township) }}>
                <DealsHBar data={(geo?.by_township || []).map((x) => ({ label: x.label, sale_count: x.sale_count, rent_count: x.rent_count }))} />
              </div>
              <div className="chart-note">{tr('အစိမ်း = ရောင်းချမှု · အပြာ = ငှားရမ်းမှု')} &nbsp;·&nbsp; 🏆 {tr('ရောင်းရငွေအများဆုံး')}: {topByAmount(geo?.by_township)}</div>
            </div>
            <div className="chart-card">
              <div className="card-title">{tr('တိုင်း/ပြည်နယ်အလိုက် အရောင်း/ငှား အရေအတွက် (ရွေးထားသောကာလ)')}</div>
              <div className="chart-wrap" style={{ height: barChartHeight(geo?.by_region) }}>
                <DealsHBar data={(geo?.by_region || []).map((x) => ({ label: x.label, sale_count: x.sale_count, rent_count: x.rent_count }))} />
              </div>
              <div className="chart-note">{tr('အစိမ်း = ရောင်းချမှု · အပြာ = ငှားရမ်းမှု')} &nbsp;·&nbsp; 🏆 {tr('ရောင်းရငွေအများဆုံး')}: {topByAmount(geo?.by_region)}</div>
            </div>
          </div>

          <div className="grid grid-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
            {(breakdown?.media_stats) && (
              <>
                <div className="stat-card"><div className="label">{tr('မီဒီယာ ဖိုင်စုစုပေါင်း')}</div><div className="value">{breakdown.media_stats.media_files}</div></div>
                <div className="stat-card"><div className="label">{tr('ဓာတ်ပုံ')}</div><div className="value">{breakdown.media_stats.photos}</div></div>
                <div className="stat-card"><div className="label">{tr('ဗီဒီယို')}</div><div className="value">{breakdown.media_stats.videos}</div></div>
                <div className="stat-card"><div className="label">{tr('စာရွက်စာတမ်း')}</div><div className="value">{breakdown.media_stats.documents}</div></div>
              </>
            )}
          </div>
        </>
      ))}

      {tab === 'properties' && (
        <div className="card">
          <div className="filter-bar" style={{ borderBottom: '1px solid var(--border)', borderRadius: 'var(--radius) var(--radius) 0 0' }}>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <input className="input input-sm" style={{ width: 200 }} placeholder={tr('ရှာရန် — ခေါင်းစဉ်/ကုဒ်/မြို့နယ်')}
                value={pQDraft} onChange={(e) => setPQDraft(e.target.value)} />
              <SearchableSelect style={{ width: 130 }} options={Object.entries(TYPE_LABELS).map(([k, v]) => ({ value: k, label: tr(v) }))} value={propsFilter.type} onChange={(v) => setPropsFilter((f) => ({ ...f, type: v }))} emptyLabel={tr('အမျိုးအစား')} placeholder={tr('အမျိုးအစား')} />
              <SearchableSelect style={{ width: 130 }} options={Object.entries(STATUS_LABELS).map(([k, v]) => ({ value: k, label: tr(v) }))} value={propsFilter.status} onChange={(v) => setPropsFilter((f) => ({ ...f, status: v }))} emptyLabel={tr('အခြေအနေ')} placeholder={tr('အခြေအနေ')} />
              <SearchableSelect style={{ width: 120 }} options={Object.entries(PURPOSE_LABELS).map(([k, v]) => ({ value: k, label: tr(v) }))} value={propsFilter.purpose} onChange={(v) => setPropsFilter((f) => ({ ...f, purpose: v }))} emptyLabel={tr('ရည်ရွယ်ချက်')} placeholder={tr('ရည်ရွယ်ချက်')} />
              <input className="input input-sm" style={{ width: 130 }} placeholder={tr('မြို့နယ်')} value={pTsDraft}
                onChange={(e) => setPTsDraft(e.target.value)} />
              <input className="input input-sm" style={{ width: 130 }} placeholder={tr('အကျိုးဆောင်')} value={pAgDraft}
                onChange={(e) => setPAgDraft(e.target.value)} />
              <button className="btn btn-sm btn-outline" onClick={() => setPropsFilter({ q: '', type: '', status: '', purpose: '', region: '', township: '', agent: '' })}>{tr('ရှင်းမည်')}</button>
              <span className="muted text-sm" style={{ alignSelf: 'center' }}>{propsData.length} {tr('ခု')}</span>
            </div>
          </div>
          {propsLoading ? <PageSkeleton variant="table" /> : (
            <div className="table-scroll">
              <table className="data-table">
                <ResizeCols n={12} colWidths={rProps.colWidths} />
                <thead>
                  <tr>
                    <th style={{ minWidth: rProps.colWidths[0] }}>{tr('ကုဒ်')}<ResizeHandle idx={0} onResize={rProps.startResize} /></th>
                    <th style={{ minWidth: rProps.colWidths[1] }}>{tr('ခေါင်းစဉ်')}<ResizeHandle idx={1} onResize={rProps.startResize} /></th>
                    <th style={{ minWidth: rProps.colWidths[2] }}>{tr('အမျိုးအစား')}<ResizeHandle idx={2} onResize={rProps.startResize} /></th>
                    <th style={{ minWidth: rProps.colWidths[3] }}>{tr('အခြေအနေ')}<ResizeHandle idx={3} onResize={rProps.startResize} /></th>
                    <th style={{ minWidth: rProps.colWidths[4] }}>{tr('မြို့နယ် / ဒေသ')}<ResizeHandle idx={4} onResize={rProps.startResize} /></th>
                    <th style={{ minWidth: rProps.colWidths[5] }}>{tr('ဈေးနှုန်း')}<ResizeHandle idx={5} onResize={rProps.startResize} /></th>
                    <th style={{ minWidth: rProps.colWidths[6] }}>{tr('ဧရိယာ')}<ResizeHandle idx={6} onResize={rProps.startResize} /></th>
                    <th style={{ minWidth: rProps.colWidths[7] }}>{tr('အကျိုးဆောင်')}<ResizeHandle idx={7} onResize={rProps.startResize} /></th>
                    <th style={{ minWidth: rProps.colWidths[8] }}>{tr('Data သွင်းနေ့')}<ResizeHandle idx={8} onResize={rProps.startResize} /></th>
                    <th style={{ minWidth: rProps.colWidths[9] }}>Last Update<ResizeHandle idx={9} onResize={rProps.startResize} /></th>
                    <th style={{ minWidth: rProps.colWidths[10] }}>{tr('အရောင်းအဝယ်')}<ResizeHandle idx={10} onResize={rProps.startResize} /></th>
                    <th style={{ minWidth: rProps.colWidths[11] }}>{tr('ကြည့်ရှုမှု')}<ResizeHandle idx={11} onResize={rProps.startResize} /></th>
                  </tr>
                </thead>
                <tbody>
                  {propsData.length === 0 && <tr><td colSpan={12}>{empty(tr('အိမ်ခြံမြေ မတွေ့ပါ'))}</td></tr>}
                  {propsData.map((p) => (
                    <tr key={p.id}>
                      <td className="mono">{p.code}</td>
                      <td style={{ minWidth: 140 }}>{p.title}</td>
                      <td>{tr(TYPE_LABELS[p.type] || p.type || '—')}</td>
                      <td><span className={`badge ${p.status === 'available' ? 'badge-completed' : p.status === 'sold' || p.status === 'rented' ? 'badge-pending' : 'badge-cancelled'}`}>{tr(STATUS_LABELS[p.status] || p.status || '—')}</span></td>
                      <td>{[p.township, p.region].filter(Boolean).join(' · ') || '—'}</td>
                      <td>{p.price != null ? fmtMoney(p.price, p.currency) : '—'}</td>
                      {/* ဧရိယာ — စာရင်းသွင်းတုန်း တန်ဖိုးအတိုင်း (40×60 ပေ · 2,400 စတုရန်းပေ) — raw 'sqft' မပြောင်းပါ */}
                      <td>{areaText(p)}</td>
                      <td>{p.agent_name || '—'}</td>
                      <td>{p.entry_date || '—'}</td>
                      <td>{p.updated_at || '—'}</td>
                      <td><span className="badge badge-completed">{p.deals} {tr('ကြိမ်')}</span></td>
                      <td>{p.views}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <TableMoreHint />
            </div>
          )}
        </div>
      )}

      {tab === 'transactions' && (txnLoading ? <PageSkeleton variant="table" /> : (
        <>
        {/* ရွေးထားသော ကာလ၏ စုစုပေါင်းများ — preset (ယခုလ/လွန်ခဲ့သော ၃ လ…) သို့မဟုတ် date ရွေးချယ်မှုအလိုက် */}
        <div className="muted text-sm mb-2">
          {tr('ရွေးထားသော ကာလအတွင်း')}: {from || tr('အားလုံး')} → {to || '—'} · {txnData.length} {tr('ကြိမ်')}
        </div>
        <div className="grid mb-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <div className="stat-card"><div className="label">{tr('ရောင်းရငွေ')}</div><div className="value" style={{ color: 'var(--brand-600)' }}>{fmtMoney(txnTotals.sale_amount)}</div><div className="sub">{txnTotals.sale_count} {tr('ကြိမ်')}</div></div>
          <div className="stat-card"><div className="label">{tr('ငှားရငွေ')}</div><div className="value" style={{ color: 'var(--accent-readable)' }}>{fmtMoney(txnTotals.rent_amount)}</div><div className="sub">{txnTotals.rent_count} {tr('ကြိမ်')}</div></div>
          <div className="stat-card"><div className="label">{tr('အကျိုးဆောင် ဝင်ငွေ')}</div><div className="value" style={{ color: 'var(--accent-readable)' }}>{fmtMoney(txnTotals.commission)}</div><div className="sub">{tr('ကော်မရှင် စုစုပေါင်း')}</div></div>
          <div className="stat-card"><div className="label">{tr('စုစုပေါင်း အရောင်းအဝယ်')}</div><div className="value">{txnTotals.sale_count + txnTotals.rent_count} {tr('ကြိမ်')}</div><div className="sub">{tr('ရွေးထားသော ကာလအတွင်း')}</div></div>
        </div>
        <div className="card">
          <div className="filter-bar" style={{ borderBottom: '1px solid var(--border)', borderRadius: 'var(--radius) var(--radius) 0 0' }}>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <SearchableSelect style={{ width: 140 }} options={[{ value: 'sale', label: tr('ရောင်းချမှု') }, { value: 'rent', label: tr('ငှားရမ်းမှု') }]} value={txnFilter.kind} onChange={(v) => setTxnFilter({ kind: v })} emptyLabel={tr('အားလုံး')} placeholder={tr('အမျိုးအစား')} />
              <span className="muted text-sm" style={{ alignSelf: 'center' }}>{txnData.length} {tr('ကြိမ်')}</span>
            </div>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <ResizeCols n={8} colWidths={rTxn.colWidths} />
              <thead><tr>
                <th style={{ minWidth: rTxn.colWidths[0] }}>{tr('ရက်')}<ResizeHandle idx={0} onResize={rTxn.startResize} /></th>
                <th style={{ minWidth: rTxn.colWidths[1] }}>{tr('အမျိုးအစား')}<ResizeHandle idx={1} onResize={rTxn.startResize} /></th>
                <th style={{ minWidth: rTxn.colWidths[2] }}>{tr('ကုဒ်')}<ResizeHandle idx={2} onResize={rTxn.startResize} /></th>
                <th style={{ minWidth: rTxn.colWidths[3] }}>{tr('ခေါင်းစဉ်')}<ResizeHandle idx={3} onResize={rTxn.startResize} /></th>
                <th style={{ minWidth: rTxn.colWidths[4] }}>{tr('မြို့နယ်')}<ResizeHandle idx={4} onResize={rTxn.startResize} /></th>
                <th style={{ minWidth: rTxn.colWidths[5] }}>Client<ResizeHandle idx={5} onResize={rTxn.startResize} /></th>
                <th style={{ minWidth: rTxn.colWidths[6] }}>{tr('ငွေပမာဏ')}<ResizeHandle idx={6} onResize={rTxn.startResize} /></th>
                <th style={{ minWidth: rTxn.colWidths[7] }}>{tr('ကော်မရှင်')}<ResizeHandle idx={7} onResize={rTxn.startResize} /></th>
              </tr></thead>
              <tbody>
                {txnData.length === 0 && <tr><td colSpan={8}>{empty(tr('အရောင်း/ငှား မှတ်တမ်း မရှိပါ'))}</td></tr>}
                {txnData.map((t) => (
                  <tr key={t.id}>
                    <td>{t.deal_date ? String(t.deal_date).slice(0, 10) : '—'}</td>
                    <td><span className={`badge ${t.kind === 'sale' ? 'badge-completed' : 'badge-pending'}`}>{t.kind === 'sale' ? tr('ရောင်း') : tr('ငှား')}</span></td>
                    <td className="mono">{t.code || '—'}</td>
                    <td style={{ minWidth: 140 }}>{t.title || '—'}</td>
                    <td>{t.township || '—'}</td>
                    <td>{t.client || '—'}</td>
                    <td>{t.price != null ? fmtMoney(t.price, t.currency) : '—'}</td>
                    <td>{t.commission != null ? Number(t.commission).toLocaleString() : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TableMoreHint />
          </div>
        </div>
        </>
      ))}

      {tab === 'agents' && (agentLoading ? <PageSkeleton variant="table" /> : (
        <div className="card">
          <div className="filter-bar" style={{ borderBottom: '1px solid var(--border)', borderRadius: 'var(--radius) var(--radius) 0 0' }}>
            <span className="muted text-sm">{tr('အကျိုးဆောင်')} {agentData.length} {tr('ဦး')} · {tr('ရောင်း/ငှား + ကြော်ငြာ စုစည်းမှု')}</span>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <ResizeCols n={9} colWidths={rAgents.colWidths} />
              <thead><tr>
                <th style={{ minWidth: rAgents.colWidths[0] }}>{tr('အကျိုးဆောင်')}<ResizeHandle idx={0} onResize={rAgents.startResize} /></th>
                <th style={{ minWidth: rAgents.colWidths[1] }}>{tr('ဖုန်း')}<ResizeHandle idx={1} onResize={rAgents.startResize} /></th>
                <th style={{ minWidth: rAgents.colWidths[2] }}>{tr('စာရင်း')}<ResizeHandle idx={2} onResize={rAgents.startResize} /></th>
                <th style={{ minWidth: rAgents.colWidths[3] }}>{tr('အရောင်း')}<ResizeHandle idx={3} onResize={rAgents.startResize} /></th>
                <th style={{ minWidth: rAgents.colWidths[4] }}>{tr('ငှား')}<ResizeHandle idx={4} onResize={rAgents.startResize} /></th>
                <th style={{ minWidth: rAgents.colWidths[5] }}>{tr('ကြိမ်ရေ')}<ResizeHandle idx={5} onResize={rAgents.startResize} /></th>
                <th style={{ minWidth: rAgents.colWidths[6] }}>{tr('ဝင်ငွေ')}<ResizeHandle idx={6} onResize={rAgents.startResize} /></th>
                <th style={{ minWidth: rAgents.colWidths[7] }}>{tr('ကော်မရှင်')}<ResizeHandle idx={7} onResize={rAgents.startResize} /></th>
                <th style={{ minWidth: rAgents.colWidths[8] }}>{tr('ကြော်ငြာ')}<ResizeHandle idx={8} onResize={rAgents.startResize} /></th>
              </tr></thead>
              <tbody>
                {agentData.length === 0 && <tr><td colSpan={9}>{empty(tr('အကျိုးဆောင် မရှိပါ'))}</td></tr>}
                {agentData.map((a) => (
                  <tr key={a.name}>
                    <td className="bold">{a.name}</td>
                    <td>{a.phone || '—'}</td>
                    <td>{a.listings}</td>
                    <td>{a.sales}</td>
                    <td>{a.rentals}</td>
                    <td><span className="badge badge-completed">{a.deals} {tr('ကြိမ်')}</span></td>
                    <td>{fmtMoney(a.revenue)}</td>
                    <td>{Number(a.commission).toLocaleString()}</td>
                    <td>{a.ads}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TableMoreHint />
          </div>
        </div>
      ))}

      {tab === 'clients' && (clientLoading ? <PageSkeleton variant="table" /> : (
        <div className="card">
          <div className="filter-bar" style={{ borderBottom: '1px solid var(--border)', borderRadius: 'var(--radius) var(--radius) 0 0' }}>
            <span className="muted text-sm">Client {clientData.length} {tr('ဦး')} · {tr('အရောင်း/ငှား + Follow-up စုစည်းမှု')}</span>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <ResizeCols n={8} colWidths={rClients.colWidths} />
              <thead><tr>
                <th style={{ minWidth: rClients.colWidths[0] }}>{tr('အမည်')}<ResizeHandle idx={0} onResize={rClients.startResize} /></th>
                <th style={{ minWidth: rClients.colWidths[1] }}>{tr('ဖုန်း')}<ResizeHandle idx={1} onResize={rClients.startResize} /></th>
                <th style={{ minWidth: rClients.colWidths[2] }}>{tr('အမျိုးအစား')}<ResizeHandle idx={2} onResize={rClients.startResize} /></th>
                <th style={{ minWidth: rClients.colWidths[3] }}>{tr('လာရင်း')}<ResizeHandle idx={3} onResize={rClients.startResize} /></th>
                <th style={{ minWidth: rClients.colWidths[4] }}>{tr('ကြိမ်ရေ')}<ResizeHandle idx={4} onResize={rClients.startResize} /></th>
                <th style={{ minWidth: rClients.colWidths[5] }}>{tr('ဝင်ငွေ')}<ResizeHandle idx={5} onResize={rClients.startResize} /></th>
                <th style={{ minWidth: rClients.colWidths[6] }}>Follow-up<ResizeHandle idx={6} onResize={rClients.startResize} /></th>
                <th style={{ minWidth: rClients.colWidths[7] }}>{tr('ကျော်လွန်')}<ResizeHandle idx={7} onResize={rClients.startResize} /></th>
              </tr></thead>
              <tbody>
                {clientData.length === 0 && <tr><td colSpan={8}>{empty(tr('Client မရှိပါ'))}</td></tr>}
                {clientData.map((c) => (
                  <tr key={c.id}>
                    <td className="bold">{c.name}</td>
                    <td>{c.phone || '—'}</td>
                    <td>{tr(CLIENT_TYPE_LABELS[c.type] || c.type || '—')}</td>
                    <td>{c.source || '—'}</td>
                    <td><span className="badge badge-completed">{c.deals} {tr('ကြိမ်')}</span></td>
                    <td>{fmtMoney(c.revenue)}</td>
                    <td>{c.pending_followups > 0 ? <span className="badge badge-pending">{c.pending_followups} {tr('ခု')}</span> : '—'}</td>
                    <td>{c.overdue_followups > 0 ? <span className="badge badge-cancelled">{c.overdue_followups} {tr('ခု')}</span> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TableMoreHint />
          </div>
        </div>
      ))}

      {tab === 'ads' && (adsLoading ? <PageSkeleton variant="table" /> : (
        <>
          <div className="filter-bar mb-4">
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <label className="text-sm muted">{tr('မှ')}</label>
              <input className="input input-sm" type="date" value={adsFilter.from}
                onChange={(e) => setAdsFilter((f) => ({ ...f, from: e.target.value }))} />
              <label className="text-sm muted">{tr('ထိ')}</label>
              <input className="input input-sm" type="date" value={adsFilter.to}
                onChange={(e) => setAdsFilter((f) => ({ ...f, to: e.target.value }))} />
              <input className="input input-sm" style={{ width: 230 }} placeholder={tr('ရှာရန် — မြို့နယ်/ခေါင်းစဉ်/Website/Agent')}
                value={adQDraft} onChange={(e) => setAdQDraft(e.target.value)} />
              <button className="btn btn-sm btn-outline" onClick={() => setAdsFilter({ from: '', to: '', q: '' })}>{tr('ရှင်းမည်')}</button>
              <span className="muted text-sm" style={{ alignSelf: 'center' }}>Website {adsData.length} {tr('ခု')} · {tr('စုစုပေါင်း')} {adsData.reduce((a, r) => a + Number(r.ads || 0), 0)} {tr('ခု')}</span>
            </div>
          </div>
          <div className="chart-card mb-4">
            <div className="card-title mb-2">📈 {tr('ဈေးနှုန်းလမ်းကြောင်း — Website အလိုက် ပျမ်းမျှ ကြော်ငြာဈေး (လအလိုက်)')}</div>
            <div className="chart-wrap" style={{ height: 320 }}>
              <WebsitePriceLines data={adsTrend} />
            </div>
          </div>
          <div className="card">
          <div className="filter-bar" style={{ borderBottom: '1px solid var(--border)', borderRadius: 'var(--radius) var(--radius) 0 0' }}>
            <span className="muted text-sm">{tr('ကြော်ငြာတင်သည့် Website — filter အတိုင်း')}</span>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <ResizeCols n={8} colWidths={rAds.colWidths} />
              <thead><tr>
                <th style={{ minWidth: rAds.colWidths[0] }}>Website<ResizeHandle idx={0} onResize={rAds.startResize} /></th>
                <th style={{ minWidth: rAds.colWidths[1] }}>{tr('ကြော်ငြာ')}<ResizeHandle idx={1} onResize={rAds.startResize} /></th>
                <th style={{ minWidth: rAds.colWidths[2] }}>Active<ResizeHandle idx={2} onResize={rAds.startResize} /></th>
                <th style={{ minWidth: rAds.colWidths[3] }}>{tr('အိမ်ခြံမြေ')}<ResizeHandle idx={3} onResize={rAds.startResize} /></th>
                <th style={{ minWidth: rAds.colWidths[4] }}>{tr('စတင်ရက်')}<ResizeHandle idx={4} onResize={rAds.startResize} /></th>
                <th style={{ minWidth: rAds.colWidths[5] }}>{tr('နောက်ဆုံးရက်')}<ResizeHandle idx={5} onResize={rAds.startResize} /></th>
                <th style={{ minWidth: rAds.colWidths[6] }}>{tr('ပျမ်းမျှဈေး')}<ResizeHandle idx={6} onResize={rAds.startResize} /></th>
                <th style={{ minWidth: rAds.colWidths[7] }}>{tr('အမြင့်ဆုံး')}<ResizeHandle idx={7} onResize={rAds.startResize} /></th>
              </tr></thead>
              <tbody>
                {adsData.length === 0 && <tr><td colSpan={8}>{empty(tr('ကြော်ငြာ မရှိပါ'))}</td></tr>}
                {adsData.map((a) => (
                  <tr key={a.website}>
                    <td className="bold">{a.website}</td>
                    <td><span className="badge badge-completed">{a.ads} {tr('ခု')}</span></td>
                    <td>{a.active_ads}</td>
                    <td>{a.properties}</td>
                    <td>{a.first_date || '—'}</td>
                    <td>{a.last_date || '—'}</td>
                    <td>{Number(a.avg_price) > 0 ? fmtMoney(a.avg_price) : '—'}</td>
                    <td>{a.max_price != null ? fmtMoney(a.max_price) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TableMoreHint />
          </div>
          </div>
        </>
      ))}

      {tab === 'inquiry' && <InquiryOpsReport />}

      {tab === 'timeline' && (tlLoading ? <PageSkeleton variant="table" /> : (() => {
        const props = tlData?.properties || [];
        const events = tlData?.events || [];
        // 🧮 အရေအတွက် — server က **စစ်ထုတ်မီ အားလုံးအပေါ်** တွက်ပေးသည် (`counts`)
        // (စစ်ထုတ်ထားချိန် ကျန်ကတ်များ သုည ဖြစ်မသွားစေရ) · server မပေးလျှင် ပြသနေသည့် ဖြစ်ရပ်များမှ တွက်သည်
        const counts = tlData?.counts || events.reduce((a, e) => {
          a[e.kind] = (a[e.kind] || 0) + 1;
          return a;
        }, {});
        const filtered = Boolean(tlFilter.kind || tlFilter.property_id);
        const kindBadge = (e) => {
          if (e.kind === 'entry') return <span className="badge badge-completed">📥 {tr('Data သွင်း')}</span>;
          if (e.kind === 'change') return <span className="badge badge-pending">✏️ {tr('ပြင်ဆင်')}</span>;
          if (e.kind === 'deal') return <span className={`badge ${e.kind2 === 'sale' ? 'badge-completed' : 'badge-pending'}`}>{e.kind2 === 'sale' ? '🟢 ' + tr('ရောင်း') : '🔵 ' + tr('ငှား')}</span>;
          if (e.kind === 'ad') return <span className="badge badge-neutral">📣 {tr('ကြော်ငြာ')}</span>;
          return <span className="badge">{e.kind}</span>;
        };
        return (
          <>
            {/* 🖱️ ကတ် ၃ ခုသည် filter ခလုတ်လည်း ဖြစ်သည် — နှိပ်လျှင် ထို ဖြစ်ရပ် အမျိုးအစားသာ ပြီး ဖြစ်ရပ်ဇယားသို့ ဆင်း */}
            <div className="grid grid-4 mb-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
              <div className="stat-card"><div className="label">{tr('အိမ်ခြံမြေ')}</div><div className="value">{props.length} {tr('ခု')}</div><div className="sub">{tr('Timeline ရှိသော စာရင်းများ')}</div></div>
              <button type="button" className={`stat-card stat-card-btn${!tlFilter.kind && !tlFilter.property_id ? ' is-on' : ''}`}
                title={tr('ဖြစ်ရပ်များကို ကြည့်ရန်')} onClick={() => diveTl({ property_id: '', kind: '' })}>
                <div className="label">{tr('စုစုပေါင်း ဖြစ်ရပ်')}</div>
                <div className="value">{counts.total ?? events.length} {tr('ခု')}</div>
                <div className="sub">{tr('Data သွင်း + ပြင်ဆင် + ရောင်း/ငှား + ကြော်ငြာ')}</div>
              </button>
              <button type="button" className={`stat-card stat-card-btn${tlFilter.kind === 'change' ? ' is-on' : ''}`}
                title={tr('ဖြစ်ရပ်များကို ကြည့်ရန်')} onClick={() => diveTl({ property_id: '', kind: 'change' })}>
                <div className="label">{tr('ပြင်ဆင်မှုများ')}</div>
                <div className="value" style={{ color: 'var(--accent-600)' }}>{counts.change || 0} {tr('ခု')}</div>
                <div className="sub">{tr('ဈေး/အခြေအနေ စသည့် ပြောင်းလဲမှု')}</div>
              </button>
              <button type="button" className={`stat-card stat-card-btn${tlFilter.kind === 'deal' ? ' is-on' : ''}`}
                title={tr('ဖြစ်ရပ်များကို ကြည့်ရန်')} onClick={() => diveTl({ property_id: '', kind: 'deal' })}>
                <div className="label">{tr('ရောင်း/ငှား ဖြစ်ရပ်')}</div>
                <div className="value" style={{ color: 'var(--brand-600)' }}>{counts.deal || 0} {tr('ခု')}</div>
                <div className="sub">{counts.entry || 0} {tr('Data သွင်း')} · {counts.ad || 0} {tr('ကြော်ငြာ')}</div>
              </button>
              <button type="button" className={`stat-card stat-card-btn${tlFilter.kind === 'ad' ? ' is-on' : ''}`}
                title={tr('ဖြစ်ရပ်များကို ကြည့်ရန်')} onClick={() => diveTl({ property_id: '', kind: 'ad' })}>
                <div className="label">{tr('ကြော်ငြာ')}</div>
                <div className="value" style={{ color: 'var(--accent-600)' }}>{counts.ad || 0} {tr('ခု')}</div>
                <div className="sub">{tr('ကြော်ငြာမှတ်တမ်းများ')}</div>
              </button>
            </div>

            <div className="card mb-4">
              <div className="filter-bar" style={{ borderBottom: '1px solid var(--border)', borderRadius: 'var(--radius) var(--radius) 0 0' }}>
                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <SearchableSelect style={{ width: 220 }} options={props.map((p) => ({ value: String(p.id), label: `${p.code} · ${p.title}` }))} value={tlFilter.property_id} onChange={(v) => setTlFilter((f) => ({ ...f, property_id: v }))} emptyLabel={tr('— အိမ်ခြံမြေ အားလုံး —')} placeholder={tr('အိမ်ခြံမြေ')} />
                  <input className="input input-sm" style={{ width: 200 }} placeholder={tr('ရှာရန် — ခေါင်းစဉ်/ကုဒ်/မြို့နယ်')}
                    value={tlQDraft} onChange={(e) => setTlQDraft(e.target.value)} />
                  <button className="btn btn-sm btn-outline" onClick={() => setTlFilter({ q: '', property_id: '' })}>{tr('ရှင်းမည်')}</button>
                  <span className="muted text-sm" style={{ alignSelf: 'center' }}>{tr('အိမ်ခြံမြေတစ်ခုစီ၏ သမိုင်းကြောင်း — Data သွင်းနေ့ · Last Update · ဈေးပြောင်းလဲမှု · အရောင်း/ငှား · ကြော်ငြာ')}</span>
                </div>
              </div>
              <div className="table-scroll">
                <table className="data-table">
                  <ResizeCols n={8} colWidths={rTlProps.colWidths} />
                  <thead><tr>
                    <th style={{ minWidth: rTlProps.colWidths[0] }}>{tr('ကုဒ်')}<ResizeHandle idx={0} onResize={rTlProps.startResize} /></th>
                    <th style={{ minWidth: rTlProps.colWidths[1] }}>{tr('ခေါင်းစဉ်')}<ResizeHandle idx={1} onResize={rTlProps.startResize} /></th>
                    <th style={{ minWidth: rTlProps.colWidths[2] }}>{tr('Data သွင်းနေ့')}<ResizeHandle idx={2} onResize={rTlProps.startResize} /></th>
                    <th style={{ minWidth: rTlProps.colWidths[3] }}>Last Update<ResizeHandle idx={3} onResize={rTlProps.startResize} /></th>
                    <th style={{ minWidth: rTlProps.colWidths[4] }}>{tr('ပြင်ဆင်မှု')}<ResizeHandle idx={4} onResize={rTlProps.startResize} /></th>
                    <th style={{ minWidth: rTlProps.colWidths[5] }}>{tr('ရောင်း/ငှား')}<ResizeHandle idx={5} onResize={rTlProps.startResize} /></th>
                    <th style={{ minWidth: rTlProps.colWidths[6] }}>{tr('ကြော်ငြာ')}<ResizeHandle idx={6} onResize={rTlProps.startResize} /></th>
                    <th style={{ minWidth: rTlProps.colWidths[7] }}>{tr('ကြည့်ရှုမှု')}<ResizeHandle idx={7} onResize={rTlProps.startResize} /></th>
                  </tr></thead>
                  <tbody>
                    {props.length === 0 && <tr><td colSpan={8}>{empty(tr('အိမ်ခြံမြေ မတွေ့ပါ'))}</td></tr>}
                    {props.map((p) => (
                      <tr key={p.id}>
                        <td className="mono">{p.code}</td>
                        <td style={{ minWidth: 140 }}>{p.title} <span className="muted text-sm">· {[p.township, p.region].filter(Boolean).join(' ') || '—'}</span></td>
                        {/* 🖱️ ဤ badge/ရက်စွဲများသည် နှိပ်လို့ရသည် — ထို အိမ်ခြံမြေ၏ ထို အမျိုးအစား ဖြစ်ရပ်များ သာ ပြသည် */}
                        <td>{p.entry_date ? (
                          <button type="button" className={`tl-link${tlFilter.kind === 'entry' && String(tlFilter.property_id) === String(p.id) ? ' is-on' : ''}`}
                            title={tr('ဖြစ်ရပ်များကို ကြည့်ရန်')} onClick={() => diveTl({ property_id: String(p.id), kind: 'entry' })}>{p.entry_date}</button>
                        ) : '—'}</td>
                        <td>{p.updated_at || '—'}</td>
                        <td>{(
                          <button type="button" className={`badge badge-pending badge-btn${tlFilter.kind === 'change' && String(tlFilter.property_id) === String(p.id) ? ' is-on' : ''}`}
                            style={p.changes > 0 ? undefined : { opacity: 0.55 }}
                            title={tr('အသေးစိတ် ကြည့်ရန်')} onClick={() => openTlDetail(p, 'change')}>{p.changes > 0 ? `${p.changes} ${tr('ခု')}` : '—'}</button>
                        )}</td>
                        <td>{(
                          <button type="button" className={`badge badge-completed badge-btn${tlFilter.kind === 'deal' && String(tlFilter.property_id) === String(p.id) ? ' is-on' : ''}`}
                            style={p.deals > 0 ? undefined : { opacity: 0.55 }}
                            title={tr('အသေးစိတ် ကြည့်ရန်')} onClick={() => openTlDetail(p, 'deal')}>{p.deals > 0 ? `${p.deals} ${tr('ကြိမ်')}` : '—'}</button>
                        )}</td>
                        <td>{(
                          <button type="button" className={`badge badge-neutral badge-btn${tlFilter.kind === 'ad' && String(tlFilter.property_id) === String(p.id) ? ' is-on' : ''}`}
                            style={p.ad_count > 0 ? undefined : { opacity: 0.55 }}
                            title={tr('အသေးစိတ် ကြည့်ရန်')} onClick={() => openTlDetail(p, 'ad')}>{p.ad_count > 0 ? `${p.ad_count} ${tr('ခု')}` : '—'}</button>
                        )}</td>
                        <td>{p.views}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <TableMoreHint />
              </div>
            </div>

            <div className="card" id="tl-events">
              <div className="filter-bar" style={{ borderBottom: '1px solid var(--border)', borderRadius: 'var(--radius) var(--radius) 0 0' }}>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <span className="muted text-sm">{tr('Timeline ဖြစ်ရပ်များ')} — {events.length} {tr('ခု')}{tlFilter.kind && counts.total ? ` / ${counts.total}` : ''}</span>
                  {/* စစ်ထုတ်မှု မရှိလျှင်သာ အရေအတွက် အကျဉ်း — စစ်ထုတ်ထားချိန် စိပ် (chip) ပြသည် */}
                  {!filtered && <span className="muted text-sm">({counts.entry || 0} {tr('Data သွင်း')} · {counts.change || 0} {tr('ပြင်ဆင်')} · {counts.deal || 0} {tr('ရောင်း/ငှား')} · {counts.ad || 0} {tr('ကြော်ငြာ')})</span>}
                  {filtered && (
                    <>
                      <span className="badge badge-both">
                        {tlFilter.kind ? tr(TL_KIND_LABELS[tlFilter.kind]) : tr('Timeline ဖြစ်ရပ်များ')}
                        {tlFilter.property_id ? ` · ${props.find((p) => String(p.id) === String(tlFilter.property_id))?.code || ''}` : ''}
                      </span>
                      <button className="btn btn-sm btn-outline" onClick={() => diveTl({ kind: '', property_id: '' })}>{tr('ရှင်းမည်')}</button>
                    </>
                  )}
                </div>
              </div>
              <div className="table-scroll">
                <table className="data-table">
                  <ResizeCols n={5} colWidths={rTlEvents.colWidths} />
                  <thead><tr>
                    <th style={{ minWidth: rTlEvents.colWidths[0] }}>{tr('ရက်')}<ResizeHandle idx={0} onResize={rTlEvents.startResize} /></th>
                    <th style={{ minWidth: rTlEvents.colWidths[1] }}>{tr('အမျိုးအစား')}<ResizeHandle idx={1} onResize={rTlEvents.startResize} /></th>
                    <th style={{ minWidth: rTlEvents.colWidths[2] }}>{tr('အသေးစိတ်')}<ResizeHandle idx={2} onResize={rTlEvents.startResize} /></th>
                    <th style={{ minWidth: rTlEvents.colWidths[3] }}>{tr('ပြုလုပ်သူ')}<ResizeHandle idx={3} onResize={rTlEvents.startResize} /></th>
                    <th style={{ minWidth: rTlEvents.colWidths[4] }}>{tr('အိမ်ခြံမြေ')}<ResizeHandle idx={4} onResize={rTlEvents.startResize} /></th>
                  </tr></thead>
                  <tbody>
                    {events.length === 0 && <tr><td colSpan={5}>{empty(tr('ဖြစ်ရပ် မရှိပါ'))}</td></tr>}
                    {events.map((e, i) => (
                      <tr key={i}>
                        <td className="mono">{String(e.date || '').slice(0, 10) || '—'}</td>
                        <td>{kindBadge(e)}</td>
                        <td style={{ minWidth: 200 }}>{e.detail || '—'}</td>
                        <td>{e.by || '—'}</td>
                        <td>{e.code ? <span className="mono text-sm">{e.code}</span> : '—'} <span className="muted text-sm">{e.title ? '· ' + e.title : ''}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <TableMoreHint />
              </div>
            </div>
          </>
        );
      })())}

      {/* 🕘 Timeline အသေးစိတ် — ကော်လံ badge နှိပ်လျှင် ထို အိမ်ခြံမြေ၏ သက်ဆိုင်ရာ မှတ်တမ်းများ */}
      <Modal open={!!tlDetail} onClose={() => setTlDetail(null)} size="lg"
        title={tlDetail
          ? `${tlDetail.property.code} · ${tr(TL_KIND_LABELS[tlDetail.kind] || tlDetail.kind)} ${tr('အသေးစိတ်')}`
          : tr('အသေးစိတ်')}
        footer={<>
          <button className="btn btn-outline" onClick={() => setTlDetail(null)}>{tr('ပိတ်မည်')}</button>
          <button className="btn btn-primary" onClick={() => {
            if (tlDetail) diveTl({ property_id: String(tlDetail.property.id), kind: tlDetail.kind });
            setTlDetail(null);
          }}>{tr('ဖြစ်ရပ်ဇယားတွင် ကြည့်ရန်')}</button>
        </>}>
        {tlDetail && (
          <>
            <div className="muted text-sm mb-2">
              {tlDetail.property.code} · {tlDetail.property.title}
              {tlDetail.property.township ? ` · ${tlDetail.property.township}` : ''}
            </div>
            {tlDetailLoading ? (
              <div className="muted text-sm" style={{ padding: 16 }}>{tr('ခေတ္တစောင့်ပါ…')}</div>
            ) : tlDetailItems.length === 0 ? (
              <div className="empty" style={{ padding: 24 }}><h3>{tr('မှတ်တမ်း မရှိပါ')}</h3></div>
            ) : (
              <div style={{ maxHeight: '55vh', overflow: 'auto' }}>
                <table className="data-table">
                  <thead><tr>
                    <th>{tr('ရက်')}</th>
                    <th>{tr('အသေးစိတ်')}</th>
                    <th>{tr('ပြုလုပ်သူ')}</th>
                  </tr></thead>
                  <tbody>
                    {tlDetailItems.map((e, i) => (
                      <tr key={i}>
                        <td className="mono">{String(e.date || '').slice(0, 10) || '—'}</td>
                        <td>{e.detail || '—'}</td>
                        <td>{e.by || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Modal>
    </div>
  );
}
