import { useCallback, useEffect, useState } from 'react';
import { api, fmtMoney, fmtDateTime, downloadWithAuth } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Modal from '../../components/Modal.jsx';
import { IconPlus, IconEdit, IconTrash, IconChart, IconUpload, IconDownload } from '../../components/Icons.jsx';
import { CURRENCIES } from '../../components/Labels.jsx';
import { TownshipLines } from '../../components/Charts.jsx';
import { SkChart } from '../../components/Skeleton.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

// မြန်မာလ အမည်များ — month 1–12
const MONTHS = ['', 'ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်', 'ဇူလိုင်', 'ဩဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ'];

const EMPTY = { year: new Date().getFullYear(), month: 1, region: '', township: '', count: 1, amount: '', currency: 'MMK', amount_unit: 'lakh' };

// ---------- Excel Import — Column Mapping (App field ↔ Excel column) ----------
// Properties import နှင့် တူညီသော ပုံစံ — နှစ်ဆင့် (ဖိုင်ရွေး → ကော်လံမြေပုံဆွဲ)
const MAPPABLE_FIELDS = [
  { key: 'year', label: 'ခုနှစ် (year)', required: true },
  { key: 'month', label: 'လ (month)', required: true },
  { key: 'region', label: 'တိုင်း/ပြည်နယ် (region)', required: true },
  { key: 'township', label: 'မြို့နယ် (township)' },
  { key: 'count', label: 'အကွက်အရေအတွက် (count — မထည့်ပါက ၁)' },
  { key: 'currency', label: 'ငွေကြေး (currency)' },
  { key: 'amount_unit', label: 'ယူနစ် (amount_unit)' },
  { key: 'amount', label: 'ငွေပမာဏ (amount)' },
];
const FIELD_ALIASES = {
  year: ['year', 'Year', 'ခုနှစ်'],
  month: ['month', 'Month', 'လ'],
  region: ['region', 'Region', 'တိုင်း', 'တိုင်းပြည်နယ်', 'ဒေသ'],
  township: ['township', 'Township', 'မြို့နယ်'],
  count: ['count', 'Count', 'အကွက်', 'အရေအတွက်', 'အကွက်အရေအတွက်'],
  currency: ['currency', 'Currency', 'ငွေကြေး'],
  amount_unit: ['amount_unit', 'amount unit', 'ယူနစ်', 'ငွေကြေးယူနစ်'],
  amount: ['amount', 'Amount', 'ငွေပမာဏ', 'ပမာဏ'],
};
function autoDetect(headers, fieldKey) {
  const aliases = FIELD_ALIASES[fieldKey] || [];
  const norm = (h) => String(h).trim();
  for (const a of aliases) {
    const hit = headers.find((h) => norm(h) === a);
    if (hit) return hit;
  }
  for (const a of aliases) {
    const la = String(a).toLowerCase();
    const hit = headers.find((h) => norm(h).toLowerCase() === la);
    if (hit) return hit;
  }
  return '';
}

// သိမ်းထားသော တန်ဖိုး (MMK → ကျပ်) မှ ယူနစ်အလိုက် ပြသရန်
// သိန်းလုံးတန်ဖိုး (100,000 ၏ အဆ) ဖြစ်မှသာ သိန်းအဖြစ် ပြသည် — PropertyForm နှင့် ကိုက်ညီ
function displayAmount(amount, currency) {
  if (amount === '' || amount === null || amount === undefined) return '';
  const n = Number(amount);
  if (isNaN(n)) return '';
  if (currency !== 'MMK') return String(n);
  return String(n % 100000 === 0 ? n / 100000 : n);
}
function displayUnit(amount, currency) {
  if (currency !== 'MMK') return 'kyat';
  const n = Number(amount);
  if (amount === '' || amount === null || amount === undefined || isNaN(n)) return 'lakh';
  return n % 100000 === 0 ? 'lakh' : 'kyat';
}
// ယူနစ်အလိုက် ထည့်သွင်းတန်ဖိုးမှ သိမ်းတန်ဖိုး (MMK+သိန်း → ကျပ်)
function toStoredAmount(v, currency, unit) {
  if (v === '' || v === null || v === undefined || String(v).trim() === '') return null;
  const n = parseFloat(v);
  if (isNaN(n)) return null;
  return (currency === 'MMK' && unit === 'lakh') ? n * 100000 : n;
}

export default function SalesStats() {
  const { t: tr } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState([]);
  const [year, setYear] = useState('');
  const [locs, setLocs] = useState({ regions: [], townships: [] });
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  // Excel Batch Import — နှစ်ဆင့် (ဖိုင်ရွေး → ကော်လံမြေပုံဆွဲ)
  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importStep, setImportStep] = useState(1);
  const [importPreview, setImportPreview] = useState(null);
  const [importMapping, setImportMapping] = useState({});
  const [importBusy, setImportBusy] = useState(false);
  const [importResult, setImportResult] = useState(null);

  // ဒေသအလိုက် Line ဇယား — Dashboard ကဲ့သို့ (market ဒေတာသာ) + ရက်အပိုင်းအခြား (မှ/ထိ) ရွေးနိုင်ရန်
  const [chartRegion, setChartRegion] = useState('ALL');
  const [chartGranularity, setChartGranularity] = useState('month');
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည်
  const { colWidths, startResize } = useColumnResize('umtk:salesstats-table-col-widths');
  const [chartMetric, setChartMetric] = useState('price'); // ဈေးနှုန်း (မူလ) | ငွေပမာဏ — ဈေးကွက်စာရင်း = တစ်ကွက်ဈေး
  const [chartFrom, setChartFrom] = useState('');
  const [chartTo, setChartTo] = useState('');
  const [chartTrend, setChartTrend] = useState([]);
  const [chartLoading, setChartLoading] = useState(true);
  const [chartRegions, setChartRegions] = useState([]);

  const load = useCallback(async () => {
    try {
      const params = year ? `?year=${year}` : '';
      const res = await api.get(`/api/sales-stats${params}`);
      setItems(res.items || []);
    } catch (e) { toast(e.message, 'error'); }
  }, [toast, year]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    api.get('/api/locations').then((l) => setLocs({ regions: l.regions || [], townships: l.townships || [] })).catch(() => {});
    api.get('/api/sales-stats/regions').then((r) => setChartRegions(r.regions || [])).catch(() => {});
  }, []);

  // Region Line chart — market data သာ (source=market) · ရက်စွဲ/ဒေသ/လ-နှစ် filter အတိုင်း ပြန်ယူသည်
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setChartLoading(true);
      try {
        const params = new URLSearchParams({ source: 'market', granularity: chartGranularity });
        if (chartFrom) params.set('from', chartFrom);
        if (chartTo) params.set('to', chartTo);
        if (chartRegion !== 'ALL') params.set('region', chartRegion);
        const r = await api.get(`/api/reports/geo/region-trend?${params.toString()}`);
        if (!cancelled) setChartTrend(r.items || []);
      } catch {
        if (!cancelled) setChartTrend([]);
      } finally {
        if (!cancelled) setChartLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [chartRegion, chartGranularity, chartFrom, chartTo]);

  const resetImport = () => {
    setShowImport(false); setImportFile(null); setImportStep(1); setImportPreview(null); setImportMapping({}); setImportResult(null);
  };

  // အဆင့် ၁ → ၂: headers + နမူနာဒေတာ ဖတ်ပြီး mapping auto-detect
  const previewImport = async () => {
    if (!importFile) { toast(tr('Excel/CSV ဖိုင် ရွေးပါ'), 'warning'); return; }
    setImportBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      const res = await api.upload('/api/sales-stats/import/preview', fd, { skipGuard: true });
      setImportPreview(res);
      const auto = {};
      for (const f of MAPPABLE_FIELDS) auto[f.key] = autoDetect(res.headers || [], f.key);
      setImportMapping(auto);
      setImportResult(null);
      setImportStep(2);
    } catch (e) { toast(e.message, 'error'); }
    finally { setImportBusy(false); }
  };

  const doImport = async () => {
    if (!importFile) return;
    if (!importMapping.year || !importMapping.month || !importMapping.region) {
      toast(tr('ခုနှစ် / လ / တိုင်း အတွက် Excel ကော်လံ ရွေးပါ'), 'warning'); return;
    }
    setImportBusy(true);
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      fd.append('mapping', JSON.stringify(importMapping));
      const res = await api.upload('/api/sales-stats/import', fd);
      setImportResult(res);
      if (res.created || res.updated) { toast(`${tr('တင်သွင်းပြီး')}: ${tr('အသစ်')} ${res.created} · ${tr('ပြင်ဆင်')} ${res.updated}`); load(); }
    } catch (e) { toast(e.message, 'error'); }
    finally { setImportBusy(false); }
  };

  const setMappingField = (key, col) => setImportMapping((m) => ({ ...m, [key]: col }));

  const del = async (s) => {
    if (!(await confirm({ title: tr('စာရင်း ဖျက်မည်'), message: `${s.year} ${tr('ခုနှစ်')} ${tr(MONTHS[s.month] || s.month)} — ${s.region}${s.township ? ' / ' + s.township : ''} (${s.count} ${tr('ကွက်')}) ${tr('ကို ဖျက်မည်လား?')}`, danger: true, okText: tr('ဖျက်မည်') }))) return;
    try { await api.del(`/api/sales-stats/${s.id}`); toast(tr('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const total = items.reduce((a, x) => a + Number(x.count || 0), 0);
  // ငွေပမာဏ ပေါင်းလဒ် — ပထမဆုံး ငွေကြေးအတိုင်း ပြသည် (ငွေကြေး ရောနှောပါက ထိုငွေကြေးတစ်မျိုးတည်းသာ ပေါင်းသည်)
  const sumCurrency = (items.find((x) => x.amount != null) || {}).currency || 'MMK';
  const amountTotal = items
    .filter((x) => (x.currency || 'MMK') === sumCurrency)
    .reduce((a, x) => a + Number(x.amount || 0), 0);

  return (
    <div>
      <div className="row-between mb-4" style={{ alignItems: 'flex-start' }}>
        <div>
          <h1 style={{ marginBottom: 2 }}>{tr('ဈေးကွက် စာရင်းများ')}</h1>
          <div className="muted text-sm">
            "ဒေသ ရွေးပြီး မြို့နယ်/ဒေသများကို Line ဇယားနဲ့ ယှဉ်ကြည့်ရန်" အတွက် လွန်ခဲ့သော နှစ်များ၏ ရောင်း/ဝယ်/ငှား စာရင်းများ — ခုနှစ် + လ + ဒေသ + ငွေပမာဏ + အကွက်အရေအတွက် ထည့်ပါ (တစ်ကွက်ဈေးနှုန်း = ငွေပမာဏ ÷ အကွက်အရေအတွက် — အလိုအလျောက် တွက်ပေးသည်) — အကွက်အရေအတွက် မထည့်ပါက ၁ ကွက်အဖြစ် သိမ်းသည်
          </div>
          <div className="text-xs muted" style={{ marginTop: 4 }}>
            ထည့်ထားသော စာရင်းများကို အစီရင်ခံစာနှင့် Website — "📊 ဈေးကွက်စာရင်း" Line ဇယားတွင် ဈေးနှုန်း (တစ်ကွက်ဈေး — မူလ) · ငွေပမာဏ အလိုက် ပြပါမည်
          </div>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-outline btn-sm" onClick={() => downloadWithAuth('/api/sales-stats/template', 'sales_stats_template.xlsx')} title={tr('Excel နမူနာဖိုင် ရယူရန်')}>
            <IconDownload /> {tr('Sample Excel')}
          </button>
          <button className="btn btn-outline btn-sm" onClick={() => { setImportResult(null); setImportFile(null); setShowImport(true); }}>
            <IconUpload /> {tr('Excel ထည့်ရန်')}
          </button>
          <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setShowForm(true); }}><IconPlus /> {tr('အသစ်ထည့်ရန်')}</button>
        </div>
      </div>

      {/* ဒေသအလိုက် Line ဇယား — Dashboard ကဲ့သို့ · ရက်အပိုင်းအခြား (မှ/ထိ) ပါ */}
      <div className="chart-card mb-4">
        <div className="row-between mb-2" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div className="card-title">{tr('📈 ဒေသ ရွေးပြီး မြို့နယ်/ဒေသများကို Line ဇယားနဲ့ ယှဉ်ကြည့်ရန်')}</div>
            <div className="muted text-sm">
              {chartRegion === 'ALL'
                ? 'ဒေသတစ်ခုချင်းစီ၏ လမ်းကြောင်း (ဒေသတစ်ခု = မျဉ်းတစ်ကြောင်း) — ဈေးနှုန်း (တစ်ကွက်ဈေး) · ငွေပမာဏ အလိုက် ယှဉ်ကြည့်ရန် · ရက်အပိုင်းအခြား (မှ/ထိ) ရွေးနိုင်သည်'
                : chartGranularity === 'year'
                  ? 'ထိုတိုင်း/ပြည်နယ်ထဲက မြို့နယ်တစ်ခုချင်းစီ၏ လမ်းကြောင်း — နှစ်အားလုံး နှိုင်းယှဉ်'
                  : 'ရွေးထားသော ကာလအတွင်း ထိုတိုင်း/ပြည်နယ်ထဲက မြို့နယ်တစ်ခုချင်းစီ၏ လမ်းကြောင်း (မြို့နယ်တစ်ခု = မျဉ်းတစ်ကြောင်း)'}
            </div>
          </div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <SearchableSelect style={{ width: 170 }} options={[{ value: 'ALL', label: tr('🌏 ဒေသ အားလုံး') }, ...chartRegions.map((r) => ({ value: r, label: r }))]} value={chartRegion} onChange={setChartRegion} placeholder={tr('ဒေသ')} />
            {/* ရက်အပိုင်းအခြား (မှ/ထိ) — ဒေသရွေးကွက်နှင့် မရောထွေးစေရန် သီးခြား အုပ်စု ဘောင်ဖြင့် ခွဲပြသည် */}
            <div className="row" style={{ gap: 6, alignItems: 'center', border: '1px solid var(--border-2)', borderRadius: 8, padding: '2px 8px', background: 'var(--bg)' }} title={tr('ရက်အပိုင်းအခြား')}>
              <label className="text-sm muted" style={{ alignSelf: 'center' }}>{tr('မှ')}</label>
              <input className="input input-sm" type="date" style={{ width: 148 }} value={chartFrom} onChange={(e) => setChartFrom(e.target.value)} title={tr('စတင်ရက်')} />
              <label className="text-sm muted" style={{ alignSelf: 'center' }}>{tr('ထိ')}</label>
              <input className="input input-sm" type="date" style={{ width: 148 }} value={chartTo} onChange={(e) => setChartTo(e.target.value)} title={tr('ဆုံးရက်')} />
            </div>
            {(chartFrom || chartTo) && (
              <button className="btn btn-ghost btn-sm" onClick={() => { setChartFrom(''); setChartTo(''); }} title={tr('ရက်စွဲ ရှင်းရန်')}>{tr('ရှင်းမည်')}</button>
            )}
            <button className={`btn btn-sm${chartGranularity === 'month' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setChartGranularity('month')}>{tr('လ')}</button>
            <button className={`btn btn-sm${chartGranularity === 'year' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setChartGranularity('year')}>{tr('နှစ်')}</button>
            <button className={`btn btn-sm${chartMetric === 'price' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setChartMetric('price')}>{tr('ဈေးနှုန်း')}</button>
            <button className={`btn btn-sm${chartMetric === 'amount' ? ' btn-brand' : ' btn-outline'}`} onClick={() => setChartMetric('amount')}>{tr('ငွေပမာဏ')}</button>
          </div>
        </div>
        {chartLoading ? (
          <SkChart bars={12} h={300} />
        ) : (
          <div className="chart-wrap" style={{ height: 340 }}>
            <TownshipLines data={chartTrend} mode={chartMetric} labelKey={chartRegion === 'ALL' ? 'region' : 'township'}
              emptyText={tr('ရွေးထားသော ကာလအတွင်း ဈေးကွက်စာရင်း မရှိသေးပါ။')} />
          </div>
        )}
      </div>

      <div className="filter-bar mb-4">
        <label className="text-sm muted">{tr('ခုနှစ် စစ်ရန်')}</label>
        <input className="input input-sm" type="number" min="2000" max="2100" style={{ width: 110 }} value={year} onChange={(e) => setYear(e.target.value)} placeholder={tr('အားလုံး')} />
        <div className="spacer" />
        <div className="text-sm">
          <span className="bold">{total}</span> {tr('ကွက်')} · {tr('ငွေပမာဏ')} <span className="bold">{amountTotal ? fmtMoney(amountTotal, sumCurrency) : '—'}</span>
        </div>
      </div>

      <div className="table-wrap">
        <div className="table-scroll">
          <table className="data-table">
            <ResizeCols n={8} colWidths={colWidths} />
            <thead>
              <tr>
                <th style={{ minWidth: colWidths[0] }}>{tr('ခုနှစ်')}<ResizeHandle idx={0} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[1] }}>{tr('လ')}<ResizeHandle idx={1} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[2] }}>{tr('တိုင်း/ပြည်နယ်')}<ResizeHandle idx={2} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[3] }}>{tr('မြို့နယ်')}<ResizeHandle idx={3} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[4] }}>{tr('အကွက်အရေအတွက်')}<ResizeHandle idx={4} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[5] }}>{tr('ငွေပမာဏ')}<ResizeHandle idx={5} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[6] }}>{tr('နောက်ဆုံးပြင်ချိန်')}<ResizeHandle idx={6} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[7] }}>{tr('လုပ်ဆောင်ချက်')}<ResizeHandle idx={7} onResize={startResize} /></th>
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.id}>
                  <td className="bold">{s.year}</td>
                  <td>{tr(MONTHS[s.month] || s.month)}</td>
                  <td>{s.region || '—'}</td>
                  <td className="muted">{s.township || '—'}</td>
                  <td className="bold">{s.count}</td>
                  <td>{s.amount != null ? fmtMoney(s.amount, s.currency || 'MMK') : '—'}</td>
                  <td className="text-sm muted">{fmtDateTime(s.updated_at || s.created_at)}</td>
                  <td>
                    <div className="row" style={{ gap: 5 }}>
                      <button className="icon-btn" aria-label={tr('ပြင်မည်')} title={tr('ပြင်မည်')} onClick={() => { setEditing(s); setShowForm(true); }}><IconEdit /></button>
                      <button className="icon-btn danger" aria-label={tr('ဖျက်မည်')} title={tr('ဖျက်မည်')} onClick={() => del(s)}><IconTrash /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
        {!items.length && (
          <div className="empty">
            <IconChart /><h3>{tr('စာရင်း မရှိသေးပါ')}</h3>
            <p className="text-sm muted">"{tr('အသစ်ထည့်ရန်')}" {tr('ဖြင့် လွန်ခဲ့သော နှစ်များအတွက် စတင်ထည့်ပါ')} — {tr('ဥပမာ 2024 ဇွန်လ၊ ရန်ကုန်၊ အကွက် ၅ ခု')}</p>
          </div>
        )}
      </div>

      <div className="hint mt-3">
        <b>သတိပြုရန်:</b> ဤစာရင်းများကို ဇယားမှာ မည်သို့ ပေါင်းမည်ဆိုသည် — ဒေသအားလုံး (ALL) ရွေးထားလျှင် မြို့နယ်မထည့်ထားသော စာရင်းကို ၎င်း၏ တိုင်း/ပြည်နယ်အတွက် ပေါင်းပြီး၊ ဒေသတစ်ခုရွေးထားလျှင် မြို့နယ်မပါသော စာရင်းကို "(မြို့နယ် မသတ်မှတ်ရသေး)" မျဉ်းအဖြစ် ပြပါမည်။ တူညီသော (ခုနှစ်+လ+ဒေသ+မြို့နယ်) ထပ်ထည့်လျှင် အဟောင်းကို ပြင်သည်။
      </div>

      <SalesStatFormModal open={showForm} onClose={() => setShowForm(false)} editing={editing} locs={locs} onSaved={() => { setShowForm(false); load(); }} />

      {/* Excel Import modal — အဆင့် ၁: ဖိုင်ရွေး · အဆင့် ၂: ကော်လံမြေပုံဆွဲ (Compare) */}
      <Modal open={showImport} onClose={resetImport} title={tr('Excel ဖြင့် Batch ထည့်ရန်')} size="lg"
        footer={
          <div className="row">
            <button className="btn btn-ghost" disabled={importBusy} onClick={resetImport}>{tr('ပိတ်မည်')}</button>
            {importStep === 2 && <button className="btn btn-outline" onClick={() => setImportStep(1)}>{tr('နောက်ပြန်')}</button>}
            {importStep === 1
              ? <button className="btn btn-primary" disabled={!importFile || importBusy} onClick={previewImport}>{importBusy ? tr('ဖတ်နေသည်…') : tr('နောက်တစ်ဆင့် →')}</button>
              : <button className="btn btn-primary" disabled={importBusy || !importMapping.year || !importMapping.month || !importMapping.region || !!importResult?.created} onClick={doImport}>
                  {importBusy ? tr('တင်သွင်းနေသည်…') : tr('တင်သွင်းမည်')}
                </button>}
          </div>
        }>
        <div className="stepper mb-3">
          <span className={`step ${importStep === 1 ? 'on' : ''}`}>၁ · {tr('ဖိုင်ရွေးရန်')}</span>
          <span className="step-arrow">→</span>
          <span className={`step ${importStep === 2 ? 'on' : ''}`}>၂ · {tr('ကော်လံ မြေပုံဆွဲ')}</span>
        </div>

        {importBusy && (
          <div className="import-progress" role="status">
            <span className="spinner" style={{ width: 22, height: 22 }} />
            <span>{tr('ဒေတာ တင်သွင်းနေသည်… ခဏစောင့်ပါ (ဤအတောအတွင်း မပိတ်ပါနှင့်)')}</span>
          </div>
        )}

        {importStep === 1 && (
          <div>
            <p className="text-sm muted mb-3">
              Excel (.xlsx) သို့မဟုတ် CSV ဖိုင် ရွေးပါ။ ကော်လံအမည်များ မြန်မာ/အင်္ဂလိပ်/စိတ်ကြိုက်
              မည်သည့်ပုံစံဖြစ်စေ ရပါသည် — နောက်အဆင့်တွင် App ဒေတာနှင့် Excel ကော်လံတို့ကို
              ကိုယ်တိုင် ချိတ်ဆက် (မြေပုံဆွဲ) နိုင်ပါသည်။
            </p>
            <div className="hint mb-3">
              💡 <b>{tr('ငွေပမာဏ သိန်းဖြင့် ထည့်ရန်:')}</b> <code>amount_unit = lakh</code> + <code>amount = 1500</code> → သိန်း 1500 = ကျပ် 150,000,000 (MMK အတွက်သာ)။
              <b>{tr('လ ကော်လံ:')}</b> 1–12 နံပါတ် (သို့) မြန်မာလအမည် (ဇွန်) နှစ်မျိုးလုံး ရသည် ·
              <b>{tr('တူညီသော (ခုနှစ်+လ+ဒေသ+မြို့နယ်)')}</b> ရှိပြီးသား ဆိုလျှင် အဟောင်းကို ပြင်သည် (ထပ်မပေါင်း) · ဗလာတန်းများကို ကျော်သည်
            </div>
            <div className="row mb-3">
              <button className="btn btn-outline btn-sm" onClick={() => downloadWithAuth('/api/sales-stats/template', 'sales_stats_template.xlsx')}>
                <IconDownload /> {tr('Sample Excel ရယူရန်')}
              </button>
            </div>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => setImportFile(e.target.files[0])} />
            {importFile && <div className="mt-2 text-sm bold">{importFile.name}</div>}
          </div>
        )}

        {importStep === 2 && importPreview && (() => {
          const mappedVals = new Set(Object.values(importMapping).filter(Boolean));
          const mappedCount = mappedVals.size;
          const freeColCount = Math.max(0, (importPreview.headers || []).length - mappedCount);
          const pct = MAPPABLE_FIELDS.length ? Math.round((mappedCount / MAPPABLE_FIELDS.length) * 100) : 0;
          return (
            <div>
              <div className="row-between mb-2" style={{ flexWrap: 'wrap', gap: 6 }}>
                <div className="text-sm muted">
                  {tr('ကော်လံ')} <b>{importPreview.headers?.length || 0}</b> ခု · ဒေတာစာကြောင်း <b>{importPreview.totalRows}</b> {tr('ခု')}
                </div>
                <div className="text-xs muted">{tr('အစိမ်းရောင် ✓ ဆိုသည်မှာ အလိုအလျောက် ကိုက်ညီပြီးသား — လိုအပ်လျှင် ပြန်ရွေးနိုင်သည်')}</div>
              </div>

              {importPreview.sample?.length > 0 && (
                <div className="import-sample table-scroll">
                  <div className="bold text-sm mb-2">နမူနာ ဒေတာ ({importPreview.sample.length} စာကြောင်း):</div>
                  <table className="data-table">
                    <thead><tr>{(importPreview.headers || []).map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
                    <tbody>
                      {importPreview.sample.map((row, i) => (
                        <tr key={i}>{(importPreview.headers || []).map((h, j) => <td key={j}>{row[h] ?? ''}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                  <TableMoreHint />
                </div>
              )}

              <div className="import-map-header">
                <div className="pct">
                  <span className="bold text-sm">{tr('ကော်လံမြေပုံဆွဲမှု')}</span>
                  <span className="text-xs muted">
                    <b className="text-1">{mappedCount}</b>/{MAPPABLE_FIELDS.length} {tr('အကွက် မြေပုံဆွဲပြီး')} · {tr('ကျန် Excel ကော်လံ')} <b className="text-1">{freeColCount}</b> {tr('ခု')}
                  </span>
                </div>
                <div className="pct">
                  <div className="progress-bar"><span style={{ width: `${pct}%` }} /></div>
                  <span className="text-xs bold" style={{ color: 'var(--brand-700)' }}>{pct}%</span>
                </div>
              </div>

              <div className="import-map">
                {MAPPABLE_FIELDS.map((f) => {
                  const used = new Set(Object.values(importMapping).filter(Boolean));
                  used.delete(importMapping[f.key]); // ကိုယ့်အကွက်မှာ ရွေးထားတဲ့ဟာကို ကိုယ့်စာရင်းထဲ ထားခဲ့မယ်
                  const freeHeaders = (importPreview.headers || []).filter((h) => !used.has(h));
                  return (
                    <div key={f.key} className={`import-map-row${importMapping[f.key] ? ' mapped' : ''}`}>
                      <span className={`import-map-label${f.required ? ' required' : ''}`}>{tr(f.label)}{f.required && ' *'}</span>
                      <SearchableSelect options={freeHeaders} value={importMapping[f.key] || ''}
                        onChange={(v) => setMappingField(f.key, v)} emptyLabel={tr('(မြေပုံဆွဲမထားပါ)')} placeholder={tr('ကော်လံ')} />
                      {importMapping[f.key]
                        ? <span className="mapped-mark" title={importMapping[f.key]}>✓</span>
                        : <span className="import-map-count" style={{ opacity: 0.45 }}>{tr('မမြေပုံဆွဲရသေး')}</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {importResult && (
          <div className="mt-4">
            <div className={`badge ${importResult.created || importResult.updated ? 'badge-completed' : 'badge-cancelled'}`}>
              တင်သွင်းပြီး — အသစ် {importResult.created} ခု · ပြင်ဆင် {importResult.updated} {tr('ခု')}
            </div>
            {importResult.errors.length > 0 && (
              <div className="mt-2">
                <div className="bold text-sm text-2 mb-2">အမှားများ ({importResult.errors.length}):</div>
                {importResult.errors.slice(0, 10).map((e, i) => (
                  <div key={i} className="text-sm" style={{ color: 'var(--danger-readable)' }}>Row {e.row}: {e.message}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function SalesStatFormModal({ open, onClose, editing, locs, onSaved }) {
  const { t: tr } = useLang();
  const { toast } = useToast();
  const [form, setForm] = useState({ ...EMPTY });
  useEffect(() => {
    if (open) setForm(editing
      ? {
          year: editing.year, month: editing.month,
          region: editing.region || '', township: editing.township || '',
          count: editing.count,
          currency: editing.currency || 'MMK',
          amount_unit: displayUnit(editing.amount, editing.currency || 'MMK'),
          amount: displayAmount(editing.amount, editing.currency || 'MMK'),
        }
      : { ...EMPTY });
  }, [open, editing]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  // ငွေကြေး ပြောင်းလျှင် — ယူနစ် ပြန်ချိန်ပေးသည် (MMK → သိန်း · အခြား → ကျပ်) နှင့် တန်ဖိုး ရှင်းသည်
  const setCurrency = (v) => setForm((f) => ({
    ...f,
    currency: v,
    amount_unit: v === 'MMK' ? 'lakh' : 'kyat',
    amount: '',
  }));

  const submit = async () => {
    if (!form.region.trim()) { toast(tr('တိုင်း/ပြည်နယ် ထည့်ပါ'), 'warning'); return; }
    try {
      const body = {
        year: parseInt(form.year, 10) || new Date().getFullYear(),
        month: parseInt(form.month, 10) || 1,
        region: form.region.trim(),
        township: form.township.trim(),
        count: (() => { const c = parseInt(form.count, 10); return Number.isFinite(c) && c > 0 ? c : 1; })(),
        currency: form.currency || 'MMK',
        amount_unit: form.currency === 'MMK' ? (form.amount_unit || 'lakh') : 'kyat',
        // Server က ယူနစ်အတိုင်း ပြောင်းသည် (lakh → ကျပ် ×100,000) — ဒီမှာ ပြန်မပြောင်းရ (double-conversion ဖြစ်ပြီး
        // edit လျှင် numeric overflow ဖြစ်ကာ မသိမ်းရဘူး · create လျှင် တန်ဖိုး ×100,000 လွဲသိမ်းသည်)
        amount: form.amount === '' || form.amount === null || form.amount === undefined ? null : form.amount,
      };
      if (editing) await api.put(`/api/sales-stats/${editing.id}`, body);
      else await api.post('/api/sales-stats', body);
      toast(editing ? tr('ပြင်ဆင်ပြီးပါပြီ') : tr('ထည့်ပြီးပါပြီ — ဇယားများမှာ ချက်ချင်း သက်ရောက်ပါမည်'));
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? tr('စာရင်း ပြင်ဆင်ရန်') : tr('ဈေးကွက် စာရင်း အသစ်')} size="lg"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{tr('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit}>{tr('သိမ်းမည်')}</button></div>}>
      <div className="grid grid-2">
        <div className="field">
          <label>{tr('ခုနှစ်')} *</label>
          <input className="input" type="number" min="2000" max="2100" value={form.year} onChange={(e) => set('year', e.target.value)} placeholder="2024" />
        </div>
        <div className="field">
          <label>{tr('လ')} *</label>
          <SearchableSelect options={MONTHS.map((m, i) => i > 0 ? { value: i, label: tr(m) } : null).filter(Boolean)} value={form.month} onChange={(v) => set('month', v)} placeholder={tr('လ')} />
        </div>
        <div className="field">
          <label>{tr('တိုင်း/ပြည်နယ်')} *</label>
          <input className="input" list="stat-regions" value={form.region} onChange={(e) => set('region', e.target.value)} placeholder={tr('ရန်ကုန် / မန္တလေး…')} />
          <datalist id="stat-regions">{locs.regions.map((r) => <option key={r} value={r} />)}</datalist>
          <div className="hint">{tr('ရှိပြီးသားစာရင်းမှ ရွေးနိုင်သည် — အသစ်လဲ ရိုက်လို့ရသည်')}</div>
        </div>
        <div className="field">
          <label>{tr('မြို့နယ်')} <span className="text-xs muted">({tr('မထည့်ပါက ဒေသတစ်ခုလုံး')})</span></label>
          <input className="input" list="stat-townships" value={form.township} onChange={(e) => set('township', e.target.value)} placeholder={tr('ဗဟန်း…')} />
          <datalist id="stat-townships">{[...new Set(locs.townships)].map((t) => <option key={t} value={t} />)}</datalist>
        </div>
        <div className="field">
          <label>{tr('အကွက်အရေအတွက်')} <span className="text-xs muted">({tr('မထည့်ပါက ၁')})</span></label>
          <input className="input" type="number" min="0" value={form.count} onChange={(e) => set('count', e.target.value)} placeholder="1" />
          <div className="hint">တစ်ကွက်ဈေးနှုန်း အကြမ်းဖျဉ်း ထည့်သည့်အခါ ၁ ကွက်အဖြစ် ထားပါ — ကွက်အများဆိုမှ ထိုအရေအတွက် ထည့်ပါ</div>
        </div>
        <div className="field">
          <label>{tr('ငွေကြေး')}</label>
          <SearchableSelect options={CURRENCIES} value={form.currency} onChange={setCurrency} placeholder={tr('ငွေကြေး')} />
        </div>
        <div className="field">
          <label>{tr('ငွေပမာဏ')} <span className="text-xs muted">(optional)</span></label>
          <div className="row" style={{ gap: 8 }}>
            <input className="input" type="number" min="0" step="any" style={{ flex: 1 }} value={form.amount}
              onChange={(e) => set('amount', e.target.value)}
              placeholder={form.currency === 'MMK' ? tr('သိန်း/ကျပ် — ဥပမာ 1500') : form.currency} />
            {form.currency === 'MMK' ? (
              <SearchableSelect style={{ width: 120 }} options={[{ value: 'lakh', label: tr('သိန်း') }, { value: 'kyat', label: tr('ကျပ်') }]} value={form.amount_unit} onChange={(v) => set('amount_unit', v)} placeholder={tr('ယူနစ်')} />
            ) : (
              <span className="price-unit-tag">{form.currency}</span>
            )}
          </div>
          <div className="hint">
            {form.currency === 'MMK'
              ? 'သိန်း 1500 ထည့်လျှင် ကျပ် 150,000,000 အဖြစ် သိမ်းသည် — ပြသရာတွင် ရွေးထားသော ယူနစ် (ကျပ်/သိန်း) အတိုင်း ပြ ပါမည်'
              : `တန်ဖိုးကို ${form.currency} ဖြင့် တိုက်ရိုက် ရိုက်ပါ`}
            {form.amount && form.amount !== '' && (
              <span> — သိမ်းတန်ဖိုး: <b>{fmtMoney(toStoredAmount(form.amount, form.currency, form.currency === 'MMK' ? form.amount_unit : 'kyat'), form.currency)}</b></span>
            )}
          </div>
        </div>
      </div>          <div className="hint" style={{ marginTop: 10 }}>{tr('ဥပမာ — 2024 ခုနှစ် ဇွန်လ၊ ရန်ကုန်၊ မြို့နယ်မသတ်မှတ်၊ အကွက် ၅ ခု — ထို့နောက် "ဒေသအားလုံး" Line ဇယား နှစ်အလိုက် (နှစ် mode) ကြည့်လျှင် ရန်ကုန်မျဉ်း၏ 2024-06 အမှတ် ပေါ်ပါမည်')}</div>
    </Modal>
  );
}
