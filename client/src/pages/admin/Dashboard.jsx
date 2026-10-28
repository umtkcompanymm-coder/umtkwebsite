import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtMoney, fmtDate } from '../../api.js';
import StatCard from '../../components/StatCard.jsx';
import ClientAvatar from '../../components/ClientAvatar.jsx';
import { SimpleBarChart, DealsHBar, DonutChart, TownshipLines, barChartHeight } from '../../components/Charts.jsx';
import { TYPE_LABELS, STATUS_LABELS } from '../../components/Labels.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { can } from '../../lib/permissions.js';
import { IconHome, IconChart, IconUsers, IconAlert, IconMoney, IconLayers, IconClock } from '../../components/Icons.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import { SEMANTIC_TYPES, SEMANTIC_STATUS, hashColor } from '../../lib/chartColors.js';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell } from 'recharts';
import TableMoreHint from '../../components/TableMoreHint.jsx';
import RevenueMonthSummary from '../../components/RevenueMonthSummary.jsx';
import ServerHealthCard from '../../components/ServerHealthCard.jsx';
// 📈 ငွေကြေးစီးဆင်းမှု chart + လအလိုက် ဇယားကို "အစီရင်ခံစာ" (Reports) တွင်သာ ထားထားသည် —
// Dashboard တွင် ထပ်မံမဖွဲ့စည်းရ (တစ်နေရာတည်းသာ ရှိရမည် · 2026-10-03)။
// Dashboard မှာ "ဒီလ ငွေကြေးအခြေအနေ" ကတ်သာ (နောက်ဆုံးလ + MoM % + spark bar) ကျန်ရှိနေသည်။

export default function Dashboard() {
  const { t } = useLang();
  const { user } = useAuth();
  const perms = user?.permissions || [];
  const canReports = can(perms, 'reports.view');
  const canTransactions = can(perms, 'transactions.view');
  const canClients = can(perms, 'clients.view');
  const canProperties = can(perms, 'properties.view');
  const canInquiries = can(perms, 'inquiries.manage');
  // 🖥️ ဆာဗာ အခြေအနေ ကတ် — ဆူပါ အက်ဒမင် သီးသန့် (`/api/system` က 403 ပြန်မည်)
  const isSuperAdmin = user?.role === 'superadmin';

  const [data, setData] = useState(null);
  const [timeline, setTimeline] = useState([]);   // "ဒီလ ငွေကြေးအခြေအနေ" ကတ်အတွက် (Reports ဇယားနှင့် တူညီသော data)
  const [townships, setTownships] = useState([]);
  const [loading, setLoading] = useState(true);
  const [regions, setRegions] = useState([]);
  const [recentProps, setRecentProps] = useState([]);
  const [regionSel, setRegionSel] = useState('ALL');
  const [regionSource, setRegionSource] = useState('market'); // transactions | market — ဈေးကွက်စာရင်း (count=1 · တစ်ကွက်ဈေး) ကို Dashboard တွင် ကြည့်ရန် (မူလ = ဈေးကွက်စာရင်း)
  // မူလ source သည် ဈေးကွက်စာရင်း (market) ဖြစ်၍ metric ကို ဈေးနှုန်း (တစ်ကွက်ဈေး) ဖြင့် စသည် —
  // အရင်က 'count' ဖြင့် စထားသောကြောင့် စာမျက်နှာ ဝင်လိုက်တာနှင့် market ဒေတာကို count mode ဖြင့် ပြကာ
  // flat line ဖြစ်နေခဲ့သည် ('📊 ဈေးကွက်စာရင်း' ကို ထပ်ကလစ်မှသာ price သို့ ပြောင်းသွားသည်)
  const [regionMetric, setRegionMetric] = useState('price');
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည်
  const { colWidths, startResize } = useColumnResize('umtk:dashboard-table-col-widths');
  const [regionGranularity, setRegionGranularity] = useState('month');
  const [regionTrend, setRegionTrend] = useState([]);
  const [regionLoading, setRegionLoading] = useState(false);
  // source (ဈေးကွက်စာရင်း ↔ အရောင်းဝယ်မှတ်တမ်း) ပြောင်းတိုင်း ပြန်ဆွဲမရအောင် — ဆွဲပြီးသား ဒေတာကို source အလိုက် မှတ်ထား
  // (ပြန်ပြောင်းလိုက်ရင် ချက်ချင်း ပေါ်ပြီး chart က smooth ဖြစ်သည် — နောက်ခံမှာ refresh သာ လုပ်သည်)
  const regionCacheRef = useRef({ market: null, transactions: null });
  const [regionFrom, setRegionFrom] = useState(''); // ရက်အပိုင်းအခြား (မှ) — မရွေးရင် မူလအတိုင်း
  const [regionTo, setRegionTo] = useState(''); // ရက်အပိုင်းအခြား (ထိ)
  const [crm, setCrm] = useState(null);
  const [newInquiries, setNewInquiries] = useState(0);

  // မေးမြန်းချက်အသစ် အရေအတွက် — Dashboard badge (inquiries.manage ရှိသူများသာ)
  useEffect(() => {
    if (!canInquiries) return undefined;
    api.get('/api/admin/inquiries/new-count').then((r) => setNewInquiries(r.count || 0)).catch(() => {});
  }, [canInquiries]);

  // ခွင့်ပြုချက်အလိုက် Dashboard အပိုင်းများ ရွေးတင်သည် — မရသော API ကို မခေါ်ပါ
  useEffect(() => {
    (async () => {
      const jobs = [];
      if (canReports) {
        jobs.push(api.get('/api/reports/summary').then((s) => setData(s)).catch(() => {}));
        jobs.push(api.get('/api/reports/timeline?granularity=month').then((r) => setTimeline(r.items || [])).catch(() => {}));
        jobs.push(api.get('/api/reports/breakdown').then((b) => setTownships(b.by_township || [])).catch(() => {}));
        jobs.push(api.get('/api/reports/geo').then((g) => setRegions(g.regions || [])).catch(() => {}));
      } else if (canProperties) {
        // reports မရသူများ — စာရင်းစာရင်း (properties.view) မှ အခြေခံကိန်းဂဏန်း
        jobs.push(api.get('/api/properties?per_page=5&sort=updated_at&dir=desc')
          .then((r) => {
            setRecentProps(r.items || []);
            setData({
              properties: { total: r.total || 0, available: 0, sold: 0, rented: 0 },
              revenue: { deals_completed: 0, sale_revenue: 0, rent_revenue: 0, total_commission: 0 },
              clients: { total: 0 }, follow_ups: { pending: 0, overdue: 0 },
              type_distribution: [], status_distribution: [], recent_transactions: [],
            });
          }).catch(() => {}));
      }
      await Promise.allSettled(jobs);
      setLoading(false);
    })();
  }, [canReports, canProperties]);

  // CRM အကျဉ်းချုပ် (pipeline / conversion) — clients.view ရှိမှသာ
  useEffect(() => {
    if (!canClients) return undefined;
    api.get('/api/clients/stats').then(setCrm).catch(() => {});
  }, [canClients]);

  // Region drill-down — same as Reports: region dropdown + လ/နှစ် + အရေအတွက်/ငွေပမာဏ (reports.view ရှိမှသာ)
  useEffect(() => {
    if (!canReports) return undefined;
    let cancelled = false;
    (async () => {
      setRegionLoading(true);
      // source ပြောင်းလိုက်ချိန် — ထို source အတွက် ဆွဲပြီးသား cache ရှိလျှင် ချက်ချင်း ပြသည် (smooth)
      // cache မရှိလျှင် ယခင် source ရဲ့ မှားသော chart မပေါ်စေရန် ဗလာ ထားသည် (loading overlay နောက်မှာ)
      if (regionCacheRef.current[regionSource]) setRegionTrend(regionCacheRef.current[regionSource]);
      else setRegionTrend([]);
      try {
        const params = new URLSearchParams({ granularity: regionGranularity });
        // ရက်စွဲ ကိုယ်တိုင် ရွေးထားလျှင် ထိုအတိုင်း · မရွေးရလျှင် မူလအတိုင်း —
        // ဈေးကွက်စာရင်း (market) သည် လက်စွဲ/နှစ်ဟောင်း စာရင်းဖြစ်၍ ၆ လ window နှင့် မပိတ်သင့် — data အကုန် (လ/နှစ် အားလုံး) ပြရန်
        if (regionFrom || regionTo) {
          if (regionFrom) params.set('from', regionFrom);
          if (regionTo) params.set('to', regionTo);
        } else if (regionGranularity === 'month' && regionSource === 'transactions') { params.set('from', monthsAgo6()); params.set('to', today()); }
        if (regionSel !== 'ALL') params.set('region', regionSel);
        if (regionSource !== 'transactions') params.set('source', regionSource);
        const r = await api.get(`/api/reports/geo/region-trend?${params.toString()}`);
        if (!cancelled) {
          const items = r.items || [];
          setRegionTrend(items);
          regionCacheRef.current[regionSource] = items;
        }
      } catch (e) {
        // silent — network ချို့ယွင်းလျှင် ယခင် cache အတိုင်း ဆက်ပြ
      } finally {
        if (!cancelled) setRegionLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [regionSel, regionGranularity, regionSource, regionFrom, regionTo, canReports]);

  if (loading) return <PageSkeleton variant="dashboard" />;
  if (!data) {
    return (
      <div>
        <h1 style={{ marginBottom: 6 }}>{t('ဒက်ရှ်ဘုတ်')}</h1>
        <div className="empty">
          <IconChart /><h3>{t('ခွင့်ပြုထားသော အချက်အလက် မရှိသေးပါ')}</h3>
          <p className="text-sm muted">{t('သင့်အကောင့်အတွက် ခွင့်ပြုချက် (permission) များကို Admin မှ သတ်မှတ်ပေးနိုင်သည်')}</p>
        </div>
      </div>
    );
  }

  const p = data.properties;
  const typeData = data.type_distribution.map((x) => ({ label: TYPE_LABELS[x.type] || x.type, n: x.n, type: x.type }));
  const statusData = data.status_distribution.map((x) => ({ label: STATUS_LABELS[x.status] || x.status, n: x.n, status: x.status }));
  const townshipData = townships.map((x) => ({ label: x.label, n: x.n }));

  return (
    <div className="dashboard-page">
      <div className="row-between mb-4">
        <div className="row" style={{ gap: 10 }}>
          <div>
            <h1 style={{ marginBottom: 2 }}>{t('ဒက်ရှ်ဘုတ်')}</h1>
            <div className="muted text-sm">{t('အိမ်ခြံမြေစနစ် အကျဉ်းချုပ်')}</div>
          </div>
          {canInquiries && newInquiries > 0 && (
            <Link to="/app/inquiries" className="badge new-inq-badge" style={{ textDecoration: 'none', alignSelf: 'center' }}>
              🔔 {t('မေးမြန်းချက်အသစ်')} {newInquiries}
            </Link>
          )}
        </div>
        <Link to="/app/properties/new" className="btn btn-primary"><IconHome /> {t('အိမ်ခြံမြေအသစ်ထည့်ရန်')}</Link>
      </div>

      <div className="grid grid-4 mb-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
        <StatCard to={canProperties ? '/app/properties' : undefined} icon={<IconHome />} label={t('စုစုပေါင်း အိမ်ခြံမြေ')} value={p.total} sub={canReports ? `${p.available} ${t('ရောင်း/ငှားရန်')}` : undefined} />
        {canReports && (
          <>
            <StatCard to={canProperties ? '/app/properties' : undefined} icon={<IconLayers />} label={t('ရောင်းပြီး / ငှားပြီး')} value={Number(p.sold || 0) + Number(p.rented || 0)}
              sub={`${t('ရောင်းပြီး')} ${p.sold}၊ ${t('ငှားပြီး')} ${p.rented}`} bg="var(--warning-50)" color="var(--warning)" />
            <StatCard to={canTransactions ? '/app/transactions' : undefined} icon={<IconChart />} label={t('စုစုပေါင်း ရောင်းဝယ်မှု')} value={data.revenue.deals_completed}
              sub={`${t('စုစုပေါင်း')} ${fmtMoney(Number(data.revenue.sale_revenue || 0) + Number(data.revenue.rent_revenue || 0))}`} bg="var(--accent-50)" color="var(--accent)" />
            <StatCard to="/app/reports" icon={<IconMoney />} label={t('ကော်မရှင် ရရှိငွေ')} value={fmtMoney(data.revenue.total_commission)}
              sub={`${t('ငှားရငွေ')} ${fmtMoney(data.revenue.rent_revenue)}`} bg="var(--brand-50)" color="var(--brand-readable)" />
            <StatCard to={canClients ? '/app/clients' : undefined} icon={<IconUsers />} label={t('Client စုစုပေါင်း')} value={data.clients.total} bg="#f3e8ff" color="#7e22ce" />
            {canInquiries && (
              <StatCard to="/app/inquiries" icon={<IconAlert />} label={t('မေးမြန်းချက် အသစ်')} value={newInquiries}
                sub={newInquiries > 0 ? t('ကြည့်ရန် →') : t('အသစ် မရှိ')} bg="var(--danger-50)" color="var(--danger-readable)" />
            )}
            <StatCard to={canClients ? '/app/clients' : undefined} icon={<IconAlert />} label={t('Follow-up ကျန်ရှိ')} value={data.follow_ups.pending}
              sub={`${t('နောက်ကျနေသည်')} ${data.follow_ups.overdue}`} bg="var(--danger-50)" color="var(--danger-readable)" />
          </>
        )}
      </div>

      {isSuperAdmin && <ServerHealthCard />}

      {canClients && crm && (
        <div className="chart-card mb-4">
          <div className="row-between mb-2">
            <div>
              <div className="card-title">{t('🤝 Client CRM အကျဉ်းချုပ်')}</div>
              <div className="muted text-sm">{t('ဤလအသစ်ဝင်သူ')} {crm.new_this_month} · {t('အောင်မြင်နှုန်း')} {crm.conversion_pct}% · {t('စုစုပေါင်း')} {crm.total}</div>
            </div>
            <Link to="/app/clients" className="btn btn-sm btn-outline">Client CRM →</Link>
          </div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
            {['new', 'interested', 'negotiating', 'won', 'lost'].map((st) => {
              const n = (crm.by_status || {})[st] || 0;
              return (
                <div key={st} className="col" style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', background: 'var(--bg)' }}>
                  <span className="text-xs muted">{st === 'new' ? t('🆕 အသစ်') : st === 'interested' ? t('💡 စိတ်ဝင်စား') : st === 'negotiating' ? t('🤝 ညှိနှိုင်း') : st === 'won' ? t('🏆 အောင်မြင်') : t('❌ ပျက်ကွက်')}</span>
                  <div className="bold" style={{ fontSize: 22 }}>{n}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {canReports && (
        <div className="chart-card mb-4">
          <div className="row-between mb-2" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <div className="card-title">{t('📈 ဒေသ ရွေးပြီး မြို့နယ်/ဒေသများကို Line ဇယားနဲ့ ယှဉ်ကြည့်ရန်')}</div>
              <div className="muted text-sm">
                {regionSource === 'market'
                  ? t('📊 ဈေးကွက်စာရင်း (Market Watch — manual ထည့်ထားသော စာရင်း) သာ — တစ်ကွက်ဈေးနှုန်း အကြမ်းဖျဉ်း ဒေသအလိုက် ယှဉ်ကြည့်ရန်')
                  : regionSel === 'ALL'
                    ? t('ဒေသတစ်ခုချင်းစီ၏ လမ်းကြောင်း (ဒေသတစ်ခု = မျဉ်းတစ်ကြောင်း) — ဘယ်လ/နှစ်မှာ ဘယ်ဒေသက ရောင်းအားတက်နေလဲ ကြည့်နိုင်သည်')
                    : regionGranularity === 'year'
                      ? t('ထိုတိုင်း/ပြည်နယ်ထဲက မြို့နယ်တစ်ခုချင်းစီ၏ လမ်းကြောင်း — နှစ်အားလုံး နှိုင်းယှဉ်')
                      : t('ရွေးထားသောကာလအတွင်း ထိုတိုင်း/ပြည်နယ်ထဲက မြို့နယ်တစ်ခုချင်းစီ၏ လမ်းကြောင်း (မြို့နယ်တစ်ခု = မျဉ်းတစ်ကြောင်း)')}
              </div>
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <SearchableSelect style={{ width: 170 }} options={[{ value: 'ALL', label: t('🌏 ဒေသ အားလုံး') }, ...regions.map((r) => ({ value: r, label: r }))]} value={regionSel} onChange={setRegionSel} placeholder={t('ဒေသ')} />
              <label className="text-sm muted" style={{ alignSelf: 'center' }}>{t('မှ')}</label>
              <input className="input input-sm" type="date" style={{ width: 148 }} value={regionFrom} onChange={(e) => setRegionFrom(e.target.value)} title={t('စတင်ရက်')} />
              <label className="text-sm muted" style={{ alignSelf: 'center' }}>{t('ထိ')}</label>
              <input className="input input-sm" type="date" style={{ width: 148 }} value={regionTo} onChange={(e) => setRegionTo(e.target.value)} title={t('ဆုံးရက်')} />
              {(regionFrom || regionTo) && (
                <button className="btn btn-ghost btn-sm" onClick={() => { setRegionFrom(''); setRegionTo(''); }} title={t('ရက်စွဲ ရှင်းရန်')}>{t('ရှင်းမည်')}</button>
              )}
              <button className={`btn btn-sm${regionSource === 'market' ? ' btn-brand' : ' btn-ghost'}`} onClick={() => { setRegionSource('market'); setRegionMetric('price'); }}>{t('📊 ဈေးကွက်စာရင်း')}</button>
              <button className={`btn btn-sm${regionSource === 'transactions' ? ' btn-brand' : ' btn-ghost'}`} onClick={() => { setRegionSource('transactions'); setRegionMetric('count'); }}>{t('💱 အရောင်းဝယ်မှတ်တမ်း')}</button>
              <button className={`btn btn-sm${regionGranularity === 'month' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionGranularity('month')}>{t('လ')}</button>
              <button className={`btn btn-sm${regionGranularity === 'year' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionGranularity('year')}>{t('နှစ်')}</button>
              {regionSource === 'market' ? (
                <>
                  {/* ဈေးကွက်စာရင်းမှာ အကွက်အရေအတွက် မဟုတ်ဘဲ ဈေးနှုန်း အတက်အကျကို သိချင်သည် */}
                  <button className={`btn btn-sm${regionMetric === 'price' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionMetric('price')}>{t('ဈေးနှုန်း')}</button>
                  <button className={`btn btn-sm${regionMetric === 'amount' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionMetric('amount')}>{t('ငွေပမာဏ')}</button>
                </>
              ) : (
                <>
                  <button className={`btn btn-sm${regionMetric === 'count' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionMetric('count')}>{t('အရေအတွက်')}</button>
                  <button className={`btn btn-sm${regionMetric === 'amount' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionMetric('amount')}>{t('ငွေပမာဏ')}</button>
                  <button className={`btn btn-sm${regionMetric === 'purpose' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setRegionMetric('purpose')}>{t('ရောင်း/ငှား')}</button>
                </>
              )}
            </div>
          </div>
          {/* chart ကို ဖျက်ပြီး skeleton ပြန်ပြမန့်ဘဲ — ရှိသမျှ ဆက်ပြ၍ loading overlay (spinner) သာ ဖုံးသည် → switch smooth */}
          <div className="chart-wrap" style={{ height: 340, position: 'relative' }}>
            <TownshipLines data={regionTrend} mode={regionMetric} labelKey={regionSel === 'ALL' ? 'region' : 'township'}
              emptyText={regionSource === 'market' ? t('ရွေးထားသော ကာလအတွင်း ဈေးကွက်စာရင်း မရှိသေးပါ။') : undefined} />
            {regionLoading && <div className="chart-loading-overlay"><span className="spinner" aria-hidden="true" /></div>}
          </div>
        </div>
      )}

      {canReports && (
        <>
          <RevenueMonthSummary data={timeline} />

          {/* 📈 ငွေကြေးစီးဆင်းမှု chart နှင့် လအလိုက် ဇယားကို "အစီရင်ခံစာ" စာမျက်နှာတွင်သာ
              ထားထားသည် (Dashboard တွင် မဆက်ဖွဲ့စည်းရ — မေးမြန်းချက်အရ ၂ နေရာတည်း) —
              ငွေပမာဏအသေးစိတ်အတွက် အောက်ပါ ခလုပ်ဆောင်မှုများမှ တိုက်ရိုက်သွားနိုင်သည်။ */}
          <div className="grid grid-stack mb-4" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="chart-card">
              <div className="row-between" style={{ alignItems: 'center', gap: 8 }}>
                <div className="card-title">{t('အမျိုးအစားအလိုက် ဖြန့်ဖြူးမှု')}</div>
                <Link to="/app/reports" className="btn btn-sm btn-outline">{t('အစီရင်ခံစာ')} →</Link>
              </div>
              <div className="chart-wrap">
                <DonutChart data={typeData} colors={typeData.map((d) => SEMANTIC_TYPES[d.type] || SEMANTIC_TYPES.other)} />
              </div>
            </div>
            <div className="chart-card">
              <div className="card-title">{t('အခြေအနေအလိုက်')}</div>
              <div className="chart-wrap">
                <DonutChart data={statusData} colors={statusData.map((d) => SEMANTIC_STATUS[d.status] || SEMANTIC_STATUS.pending)} />
              </div>
            </div>
          </div>

          <div className="chart-card mb-4">
            <div className="card-title">{t('မြို့နယ်အလိုက် အိမ်ခြံမြေအရေအတွက်')}</div>
            <div className="chart-note">{t('စာရင်းထဲရှိ အိမ်ခြံမြေများ အကုန်အစုံ')} ({t('မြို့နယ်')} {townshipData.length})</div>
            <div className="chart-wrap" style={{ height: barChartHeight(townshipData) }}>
              <TownshipColorBar data={townshipData} />
            </div>
          </div>
        </>
      )}

      <div className="grid grid-stack" style={{ gridTemplateColumns: '1.5fr 1fr' }}>
        <div className="card">
          <div className="card-title" style={{ padding: '16px 20px 0' }}>{canReports ? t('နောက်ဆုံး ရောင်း/ငှားမှုများ') : t('နောက်ဆုံး အိမ်ခြံမြေများ')}</div>
          <div className="table-scroll">
            <table className="data-table">
              <ResizeCols n={5} colWidths={colWidths} />
              <thead>
                <tr>
                  <th style={{ minWidth: colWidths[0] }}>{t('အိမ်ခြံမြေ')}<ResizeHandle idx={0} onResize={startResize} /></th>
                  <th style={{ minWidth: colWidths[1] }}>Client<ResizeHandle idx={1} onResize={startResize} /></th>
                  <th style={{ minWidth: colWidths[2] }}>{t('အမျိုးအစား')}<ResizeHandle idx={2} onResize={startResize} /></th>
                  <th style={{ minWidth: colWidths[3] }}>{t('ငွေပမာဏ')}<ResizeHandle idx={3} onResize={startResize} /></th>
                  <th style={{ minWidth: colWidths[4] }}>{t('နေ့စွဲ')}<ResizeHandle idx={4} onResize={startResize} /></th>
                </tr>
              </thead>
              <tbody>
                {canReports
                  ? data.recent_transactions.map((tr) => (
                      <tr key={tr.id}>
                        <td><Link to={`/app/properties/${tr.property_id}`}>{tr.property_title || tr.property_code || '—'}</Link></td>
                        <td>
                          {tr.client_name ? (
                            <span className="row" style={{ gap: 7, flexWrap: 'nowrap' }}>
                              <ClientAvatar src={tr.client_photo} name={tr.client_name} size={30} iconSize={16} />
                              <span>{tr.client_name}</span>
                            </span>
                          ) : '—'}
                        </td>
                        <td><span className={`badge badge-${tr.kind}`}>{tr.kind === 'sale' ? t('ရောင်း') : t('ငှား')}</span></td>
                        <td className="bold">{fmtMoney(tr.price, tr.currency)}</td>
                        <td className="muted">{fmtDate(tr.deal_date)}</td>
                      </tr>
                    ))
                  : recentProps.map((rp) => (
                      <tr key={rp.id}>
                        <td><Link to={`/app/properties/${rp.id}`}>{rp.title || rp.code || '—'}</Link></td>
                        <td className="muted">{rp.township || rp.region || '—'}</td>
                        <td><span className={`badge badge-${rp.type}`}>{TYPE_LABELS[rp.type] || rp.type}</span></td>
                        <td className="bold">{fmtMoney(rp.price, rp.currency)}</td>
                        <td className="muted">{fmtDate(rp.created_at)}</td>
                      </tr>
                    ))}
                {(!data.recent_transactions?.length && !recentProps.length) && (
                  <tr><td colSpan={5} className="text-center muted text-sm" style={{ padding: 18 }}>{t('စာရင်းမရှိသေးပါ')}</td></tr>
                )}
              </tbody>
            </table>
            <TableMoreHint />
          </div>
        </div>

        {canClients && (
          <div className="card card-pad">
            <div className="card-title"><IconClock /> {t('Follow-up များ')}</div>
            <FollowUpList />
          </div>
        )}
      </div>
    </div>
  );
}

function monthsAgo6() {
  const d = new Date();
  d.setMonth(d.getMonth() - 6);
  return d.toISOString().slice(0, 10);
}
function today() {
  return new Date().toISOString().slice(0, 10);
}

// Township bar chart with per-bar colors (hashColor)
function TownshipColorBar({ data }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical" margin={{ top: 5, right: 24, left: 8, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
        <YAxis type="category" dataKey="label" width={128} tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} axisLine={false} />
        <Tooltip
          contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0', fontSize: 13, boxShadow: '0 8px 24px rgba(15,23,42,0.12)' }}
          cursor={{ fill: 'color-mix(in srgb, var(--brand) 6%, transparent)' }}
          formatter={(v) => [v, 'အရေအတွက်']}
        />
        <Bar dataKey="n" radius={[0, 6, 6, 0]} maxBarSize={20} fill="var(--brand-readable)">
          {data.map((d, i) => (
            <Cell key={i} fill={hashColor(d.label)} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function FollowUpList() {
  const { t: tr } = useLang();
  const [items, setItems] = useState([]);
  useEffect(() => {
    // mine=1 — staff များအတွက် မိမိ + မချိတ်ရသေးသော follow-up များကိုသာ ပြ (admin/manager က အားလုံး)
    api.get('/api/clients/follow-ups/all?limit=8&mine=1').then((r) => setItems(r.items)).catch(() => {});
  }, []);
  if (!items.length) return <div className="empty text-sm" style={{ padding: 20 }}>{tr('Follow-up မရှိသေးပါ')}</div>;
  const t = new Date().toISOString().slice(0, 10);
  return (
    <div className="col">
      {items.map((f) => {
        const overdue = f.status === 'pending' && f.due_date && f.due_date < t;
        return (
          <div key={f.id} className="row-between" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <div className="bold text-sm">{f.title}</div>
              <div className="text-xs muted">{f.client_name}{f.property_title ? ` · ${f.property_title}` : ''}{f.assigned_name ? ` · 👤 ${f.assigned_name}` : ''}</div>
            </div>
            <span className={`badge ${overdue ? 'badge-overdue' : `badge-${f.status}`}`}>
              {f.due_date ? fmtDate(f.due_date) : '—'}
            </span>
          </div>
        );
      })}
    </div>
  );
}
