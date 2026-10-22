import { useState, useMemo } from 'react';
import { useLang } from '../context/LangContext.jsx';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
} from 'recharts';
import { fmtMoney } from '../api.js';
import { toNumericRows } from '../lib/chartData.js';
import { PALETTE } from '../lib/chartColors.js';

// Live CSS variables (resolved by the browser at render time) so every chart
// follows the theme color instantly — no module-load snapshot needed.
// --brand-readable: light-brand ကို dark mode မှာ ပြောင်းပေးသည် (မဟုတ်လျှင် အစိမ်းရင့် လိုင်း/ဘား dark bg ပေါ်တွင် မမြင်ရ)
const BRAND = 'var(--brand-readable, var(--brand-600))';
const ACCENT = 'var(--accent-readable, var(--accent))';

const tooltipStyle = {
  borderRadius: 10,
  border: '1px solid #e2e8f0',
  fontSize: 13,
  boxShadow: '0 8px 24px rgba(15,23,42,0.12)',
};

export function AreaTimeChart({ data, xKey = 'period', series = [{ key: 'sale_amount', name: 'ရောင်းရငွေ', color: BRAND }], money = true }) {
  const { t } = useLang(); // 🌐 legend အမည်များ (ဥပမာ "ရောင်းရငွေ") ဘာသာပြန်ရန်
  const named = series.map((s) => ({ ...s, name: t(s.name) })); // default ဖြစ်စေ caller ပေးသည်ဖြစ်စေ
  // 🔢 string တန်ဖိုးများ (PostgreSQL NUMERIC → “18550000000”) ကို number ပြောင်း — recharts Y-axis
  //    auto domain (lodash max) က string ကို lexicographic နှိုင်းယှဉ်သဖြင့် ဈေးကြီးသော လ axis မှ
  //    ချန်ကျန်ပြီး line ထောင်တက် ပျောက်သွားသည့် bug (root fix = server/src/db.js type parser)
  const rows = toNumericRows(data, named.map((s) => s.key));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={rows} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
        <defs>
          {named.map((s) => (
            <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--grid-line)" vertical={false} />
        <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={70}
          tickFormatter={(v) => (money ? fmtMoney(v) : v)} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v, name) => (money ? [fmtMoney(v), name] : [v, name])} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {named.map((s) => (
          <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2.5}
            fill={`url(#grad-${s.key})`} dot={{ r: 3, fill: s.color, strokeWidth: 0 }} activeDot={{ r: 5 }} />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function SimpleBarChart({ data, xKey = 'label', barKey = 'n', color = BRAND, money = false }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--grid-line)" vertical={false} />
        <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={70}
          tickFormatter={(v) => (money ? fmtMoney(v) : v)} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v) => (money ? [fmtMoney(v), ''] : [v, '']) } cursor={{ fill: 'color-mix(in srgb, var(--brand) 6%, transparent)' }} />
        <Bar dataKey={barKey} fill={color} radius={[6, 6, 0, 0]} maxBarSize={42} />
      </BarChart>
    </ResponsiveContainer>
  );
}

// DealsHBar အတွက် ကွန်တိန်နာ အမြင့် — row အရေအတွက်နဲ့ အလိုက် (မြို့နယ် ၂၇ ခု စသည်တို့ အကုန် မြင်ရရန် —
// ပုံသေ 300px မှာ ဖြတ်ခံပြီး နာမည်တွေ ပျောက်နေတာ ကာကွယ်)
/**
 * Generic grouped (multi-series) vertical bar chart — Portal “ကိုယ့်စာရင်း လအလိုက်” ဇယားများအတွက်
 * (views + inquiries တို့ကို တစ်ဇယားတည်းတွင် နှိုင်းယှဉ်ရန် — AreaTimeChart သည် ငွေပမာဏအတွက်သာ)
 */
export function GroupedBarChart({ data, xKey = 'period', series = [], money = false, legend = true }) {
  const { t } = useLang();
  const named = series.map((s) => ({ ...s, name: t(s.name) }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--grid-line)" vertical={false} />
        <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={48} allowDecimals={false}
          tickFormatter={(v) => (money ? fmtMoney(v) : v)} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'color-mix(in srgb, var(--brand) 6%, transparent)' }}
          formatter={(v, n) => [money ? fmtMoney(v) : v, n]} />
        {legend && <Legend wrapperStyle={{ fontSize: 12 }} />}
        {named.map((s) => (
          <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[6, 6, 0, 0]} maxBarSize={26} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function barChartHeight(rows, rowH = 30, min = 300) {
  return Math.max(min, (rows || []).length * rowH);
}

export function DealsHBar({ data, xKey = 'label', series = [
  { key: 'sale_count', name: 'ရောင်း', color: BRAND },
  { key: 'rent_count', name: 'ငှား', color: ACCENT },
] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical" margin={{ top: 5, right: 24, left: 8, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--grid-line)" horizontal={false} />
        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} />
        <YAxis type="category" dataKey={xKey} width={128} tick={{ fontSize: 11, fill: '#475569' }} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'color-mix(in srgb, var(--brand) 6%, transparent)' }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} name={s.name} stackId="d" fill={s.color}
            radius={i === series.length - 1 ? [0, 6, 6, 0] : 0} maxBarSize={20} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function DonutChart({ data, xKey = 'label', yKey = 'n', colors = PALETTE }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie data={data} dataKey={yKey} nameKey={xKey} innerRadius="58%" outerRadius="82%" paddingAngle={3} strokeWidth={2}>
          {/* aria-label — recharts က sector path တွင် role="img" ထားပေးသောကြောင့် အမည်ရှိစေရန် (svg-img-alt audit) */}
          {data.map((d, i) => <Cell key={i} fill={colors[i % colors.length]} aria-label={String(d?.[xKey] ?? '')} />)}
        </Pie>
        <Tooltip contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

// ---------- Township/Region × Year heatmap ----------
// Directly answers "ဘယ်မြို့နယ်က ဘယ်နှစ်မှာ ရောင်းကောင်းလဲ": rows = locations,
// columns = years, cell color intensity ∝ value (amount or count), 🏆 marks the best
// location in each year. monthRows (label × year × month) powers the hover tooltip.
const ZERO_YEAR = { total: 0, sale_count: 0, rent_count: 0, sale_amount: 0, rent_amount: 0, total_amount: 0 };

// Tooltip အတွက် လအမည်များ (index 1–12)
const MMONTHS = ['', 'ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်', 'ဇူလိုင်', 'ဩဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ'];

function pivotYearRows(rows, maxRows = 12, mode = 'amount') {
  const years = [...new Set((rows || []).map((r) => Number(r.year)))].sort((a, b) => a - b);
  const byLabel = {};
  (rows || []).forEach((r) => {
    byLabel[r.label] = byLabel[r.label] || { _rows: {} };
    byLabel[r.label]._rows[Number(r.year)] = r;
  });
  const matrix = Object.keys(byLabel).map((label) => {
    let total_amount = 0, total_count = 0, activeYears = 0;
    const cells = years.map((y) => {
      const r = byLabel[label]._rows[y] || { ...ZERO_YEAR, year: y };
      total_amount += Number(r.total_amount || 0);
      total_count += Number(r.total || 0);
      // "ပျမ်းမျှ တစ်နှစ်" — ဒေတာရှိသော နှစ်များပေါ်တွင်သာ အခြေခံ (မရှိသော နှစ်များ မရေတွက်)
      if ((mode === 'count' ? Number(r.total || 0) : Number(r.total_amount || 0)) > 0) activeYears += 1;
      return r;
    });
    return {
      label, total_amount, total_count, activeYears,
      avg_amount: activeYears ? total_amount / activeYears : 0,
      avg_count: activeYears ? total_count / activeYears : 0,
      cells,
    };
  });
  matrix.sort((a, b) => (mode === 'count' ? b.total_count - a.total_count : b.total_amount - a.total_amount));
  return { years, matrix: matrix.slice(0, maxRows) };
}

export function YearHeatmap({ rows, mode = 'amount', monthRows = [] }) {
  const { t } = useLang();
  const { years, matrix } = pivotYearRows(rows, 12, mode);
  const [tip, setTip] = useState(null);

  // လအလိုက် data lookup: "မြို့နယ်|နှစ်" → လများစာရင်း · "မြို့နယ်|*" → နှစ်အားလုံး
  const monthByKey = useMemo(() => {
    const m = {};
    (monthRows || []).forEach((r) => {
      if (!r.label) return;
      const k = `${r.label}|${Number(r.year)}`;
      (m[k] = m[k] || []).push(r);
      (m[`${r.label}|*`] = m[`${r.label}|*`] || []).push(r);
    });
    Object.values(m).forEach((arr) => arr.sort((a, b) => Number(a.year) - Number(b.year) || Number(a.month) - Number(b.month)));
    return m;
  }, [monthRows]);

  if (!years.length || !matrix.length) {
    return (
      <div className="muted text-sm" style={{ padding: 40, textAlign: 'center' }}>
        ဒေတာမရှိသေးပါ — အရောင်းအဝယ် မှတ်တမ်းများ ထည့်ပြီးပါက ဤနေရာတွင် နှစ်အလိုက် နှိုင်းယှဉ်ဇယား ပေါ်ပါမည်။
      </div>
    );
  }
  const cellValue = (r) => (mode === 'count' ? Number(r.total || 0) : Number(r.total_amount || 0));
  const colMax = years.map((y) => Math.max(...matrix.map((row) => cellValue(row.cells[years.indexOf(y)])), 0));
  const alpha = (v, max) => (max > 0 ? 0.07 + 0.9 * (v / max) : 0.07);
  const cols = `150px repeat(${years.length}, 1fr) 108px 108px`;

  // အကွက်တစ်ခုပေါ် မောက်စ်တင်ရင် လအလိုက် အသေးစိတ် ပြရန်
  const showTip = (e, label, yearKey, title) => {
    const months = monthByKey[`${label}|${yearKey}`] || [];
    if (!months.length) { setTip(null); return; }
    const yrs = new Set(months.map((m) => Number(m.year)));
    setTip({
      x: e.clientX, y: e.clientY,
      title,
      months,
      multiYear: yrs.size > 1,
      summary: months.reduce((a, m) => ({
        total: a.total + Number(m.total || 0),
        sale: a.sale + Number(m.sale_count || 0),
        rent: a.rent + Number(m.rent_count || 0),
        amount: a.amount + Number(m.total_amount || 0),
      }), { total: 0, sale: 0, rent: 0, amount: 0 }),
    });
  };

  return (
    <div className="heatmap">
      <div className="heatmap-grid" style={{ gridTemplateColumns: cols }}>
        <div className="hm-head" style={{ textAlign: 'left', paddingLeft: 12 }}>{t('မြို့နယ် / ဒေသ')}</div>
        {years.map((y) => <div key={`h${y}`} className="hm-head">{y}</div>)}
        <div className="hm-head">{t('စုစုပေါင်း')}</div>
        <div className="hm-head" title={t("ဒေတာရှိသည့် နှစ်များပေါ် မူတည်၍ တစ်နှစ်ပျမ်းမျှ")}>{t('ပျမ်းမျှ တစ်နှစ်')}</div>

        {matrix.map((row) => (
          <div key={row.label} style={{ display: 'contents' }}>
            <div className="hm-label" title={row.label}>{row.label}</div>
            {row.cells.map((c) => {
              const v = cellValue(c);
              const isBest = v > 0 && v === colMax[years.indexOf(Number(c.year))];
              const bgAlpha = alpha(v, colMax[years.indexOf(Number(c.year))]);
              return (
                <div key={`${row.label}-${c.year}`} className={`hm-cell${isBest ? ' hm-best' : ''}`}
                  onMouseEnter={(e) => showTip(e, row.label, Number(c.year), `${row.label} — ${c.year}`)}
                  onMouseMove={(e) => setTip((t) => (t ? { ...t, x: e.clientX, y: e.clientY } : t))}
                  onMouseLeave={() => setTip(null)}
                  style={{ background: `color-mix(in srgb, var(--brand) ${Math.round(bgAlpha * 100)}%, transparent)`, color: bgAlpha > 0.55 ? '#fff' : undefined /* low-alpha → CSS (.heatmap .hm-cell) က theme-aware အရောင် သတ်မှတ် */ }}>
                  <div className="hm-val">{mode === 'count' ? c.total : fmtMoney(c.total_amount)}</div>
                  <div className="hm-sub">{c.sale_count} ရောင်း · {c.rent_count} ငှား</div>
                </div>
              );
            })}
            <div className="hm-cell hm-total"
              onMouseEnter={(e) => showTip(e, row.label, '*', `${row.label} — နှစ်အားလုံး`)}
              onMouseMove={(e) => setTip((t) => (t ? { ...t, x: e.clientX, y: e.clientY } : t))}
              onMouseLeave={() => setTip(null)}>
              <div className="hm-val">{mode === 'count' ? row.total_count : fmtMoney(row.total_amount)}</div>
              <div className="hm-sub">{row.total_count} ကြိမ်</div>
            </div>
            <div className="hm-cell hm-avg"
              title={`ဒေတာရှိသည့် ${row.activeYears} နှစ်ပေါ် အခြေခံ၍ ပျမ်းမျှ`}>
              <div className="hm-val">{mode === 'count' ? (Math.round(row.avg_count * 10) / 10) : fmtMoney(row.avg_amount)}</div>
              <div className="hm-sub">{t('ပျမ်းမျှ/နှစ်')}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="hm-legend">
        <span className="muted text-xs">{t('နည်း')}</span>
        <span className="hm-gradient" />
        <span className="muted text-xs">{t('များ')}</span>
        <span className="muted text-xs" style={{ marginLeft: 10 }}>
          {mode === 'count' ? t('အကွက်အရောင် = အရောင်းအဝယ် အရေအတွက်') : t('အကွက်အရောင် = ငွေပမာဏ')} · 🏆 = ထိုနှစ်တွင် အများဆုံး · 👆 အကွက်ပေါ် မောက်စ်ထားပါက လအလိုက် အသေးစိတ် · ပျမ်းမျှ တစ်နှစ် = ဒေတာရှိသည့် နှစ်များပေါ် အခြေခံ
        </span>
      </div>

      {tip && (
        <div className="hm-tooltip" style={{ left: Math.min(tip.x + 14, window.innerWidth - 250), top: Math.min(tip.y + 14, window.innerHeight - 320) }}>
          <div className="hm-tip-title">{tip.title}</div>
          <div className="hm-tip-sum">
            <b>{tip.summary.total} ကြိမ်</b> · ရောင်း {tip.summary.sale} · ငှား {tip.summary.rent}
            {mode === 'amount' && <div className="hm-tip-amt">{fmtMoney(tip.summary.amount)}</div>}
          </div>
          <div className="hm-tip-months">
            {tip.months.map((m, i) => (
              <div key={i} className="hm-tip-month">
                <span className="hm-tip-m">{t(MMONTHS[Number(m.month)] || m.month)}{tip.multiYear ? ` (${m.year})` : ''}</span>
                <span className="hm-tip-mv">
                  {Number(m.total || 0)} ကြိမ်{mode === 'amount' ? ` · ${fmtMoney(m.total_amount)}` : ''}
                </span>
                <span className="hm-tip-mk">({Number(m.sale_count || 0)} ရောင်း · {Number(m.rent_count || 0)} ငှား)</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Region drill-down: township line series ----------
// Pick a region (e.g. ရန်ကုန်) → one line per township inside it, compared over time.
const LINE_COLORS = PALETTE;
const MAX_LINES = 10;

// Chart line အရောင်တွေက နောက်ခံပေါ်မှာ အမြဲ မြင်ရအောင် — ပေါ့လွန်းတဲ့ (near-white) ကာလာကို
// hue မပျက်ဘဲ အနည်းငယ် ရင့်အောင် ချိန်ပေးသည် (Admin မှာ ပေါ့တဲ့ accent ထားထားရင်
// graph line တွေ ပျောက်နေတာကို ကာကွယ်သည်)။ CSS var / color-mix ဖြစ်နေရင် မထိ။
function readableLine(base) {
  if (typeof base !== 'string' || !base.startsWith('#')) return base;
  let hex = base.slice(1);
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  const num = parseInt(hex, 16);
  if (Number.isNaN(num)) return base;
  let r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (lum >= 0.72) {
    // 12% အဆင့်ဆင့် ရင့်အောင် လျှော့ — #f5f5f5 → ကြည်ရှင်းမြင်ရသည့်အထိ
    let steps = 0;
    while (lum >= 0.72 && steps < 12) {
      r = Math.round(r * 0.82); g = Math.round(g * 0.82); b = Math.round(b * 0.82);
      steps += 1;
    }
    return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
  }
  return base;
}

// All months from min to max inclusive ('YYYY-MM'), so quiet months show as 0 instead of gaps.
function monthRange(min, max) {
  const [y1, m1] = min.split('-').map(Number);
  const [y2, m2] = max.split('-').map(Number);
  const out = [];
  let y = y1, m = m1;
  while (y < y2 || (y === y2 && m <= m2)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

// All years from min to max inclusive (for granularity=year: x-axis = years).
function yearRange(min, max) {
  const out = [];
  for (let y = min; y <= max; y++) out.push(String(y));
  return out;
}

// purpose mode အတွက် — မြို့နယ်/ဒေသ တစ်ခုစီ၏ ရောင်း/ငှား လိုင်းအရောင် (ငှားက ပေါ့ပြီး သိသာစေရန် color-mix)
const purposeColor = (base, purpose) => {
  const safe = readableLine(base);
  return purpose === 'rent' ? `color-mix(in srgb, ${safe} 62%, white)` : safe;
};

// Hover မှာ — ထိုကာလ၏ အမြင့်ဆုံးတန်ဖိုးကို ထိပ်ဆုံးတွင် highlight ပြသော tooltip
function RankTooltip({ active, payload, money }) {
  const { t } = useLang(); // 🌐 "ရောင်း/ငှား" အမည်များ ဘာသာပြန်ရန် (hook ကို early return မတိုင်မီ ခေါ်ရမည်)
  if (!active || !payload || !payload.length) return null;
  const rows = payload
    .map((p) => ({ name: p.name, value: Number(p.value || 0), color: p.color, stroke: p.stroke }))
    .sort((a, b) => b.value - a.value);
  const top = rows[0];
  return (
    <div style={{
      ...tooltipStyle,
      background: 'var(--surface)',
      borderColor: 'var(--border)',
      padding: '10px 12px',
      minWidth: 170,
    }}>
      <div style={{ fontSize: 11.5, color: 'var(--text-2)', marginBottom: 6, fontWeight: 600 }}>
        {payload[0]?.payload?.period}
      </div>
      {rows.map((r, i) => (
        <div key={r.name} style={{
          display: 'flex', alignItems: 'center', gap: 7,
          padding: '3px 6px', margin: i > 0 ? '2px 0' : 0,
          borderRadius: 6,
          background: i === 0 ? 'color-mix(in srgb, var(--brand) 10%, transparent)' : 'transparent',
          border: i === 0 ? '1px solid color-mix(in srgb, var(--brand) 25%, transparent)' : 'none',
          fontWeight: i === 0 ? 800 : 500,
        }}>
          <span style={{ width: 9, height: 9, borderRadius: '50%', background: r.color || r.stroke, flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
          <b>{money ? fmtMoney(r.value) : r.value}</b>
        </div>
      ))}
      {payload[0]?.payload?.period && payload[0]?.payload?.sale_count !== undefined && (
        <div style={{ fontSize: 11.5, color: 'var(--text-2)', marginTop: 7, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
          {t('ရောင်း')} {Number(payload[0].payload.sale_count || 0)} · {t('ငှား')} {Number(payload[0].payload.rent_count || 0)}
        </div>
      )}
    </div>
  );
}

export function TownshipLines({ data, mode = 'count', labelKey = 'township', emptyText = 'ရွေးထားသော ကာလအတွင်း အရောင်းအဝယ် မှတ်တမ်း မရှိသေးပါ။' }) {
  // 🌐 ဘာသာစကား — ဇယား ခေါင်းစဉ်များ (line အမည် · "အခြား N ခု" · "ရောင်း/ငှား") ကို ပြန်ရန်
  const { t } = useLang();
  const rows = data || [];
  if (!rows.length) {
    return (
      <div className="muted text-sm" style={{ padding: 40, textAlign: 'center' }}>
        {t(emptyText)}
      </div>
    );
  }
  const isPurpose = mode === 'purpose';
  // value per label (township or region — for ranking + capping)
  const totals = {};
  rows.forEach((d) => {
    if (!d[labelKey]) return;
    const v = isPurpose
      ? Number(d.sale_count || 0) + Number(d.rent_count || 0)
      : (mode === 'amount' ? Number(d.amount || 0) : (mode === 'price' ? Number(d.price || 0) : Number(d.cnt || 0)));
    totals[d[labelKey]] = (totals[d[labelKey]] || 0) + v;
  });
  let labels = Object.keys(totals).sort((a, b) => totals[b] - totals[a]);
  const others = labels.slice(MAX_LINES);
  labels = labels.slice(0, MAX_LINES);
  // "(အခြား N ခု)" — ဒေတာ key နှင့် ပြသ label နှစ်မျိုးလုံးအတွက် တူညီသော စာသား တစ်ခုတည်း သုံးသည်
  const othersLabel = `(${t('အခြား')} ${others.length} ${t('ခု')})`;
  if (others.length) labels.push(othersLabel);

  const rawPeriods = rows.map((d) => d.period).sort();
  const isYear = /^\d{4}$/.test(rawPeriods[0] || '');
  const periods = isYear
    ? yearRange(Number(rawPeriods[0]), Number(rawPeriods[rawPeriods.length - 1]))
    : monthRange(rawPeriods[0], rawPeriods[rawPeriods.length - 1]);

  // purpose mode: ဒေသ/မြို့နယ် တစ်ခုစီအတွက် ရောင်း + ငှား သီးခြားလိုင်း ၂ ခု
  const keyOf = (label, purpose) => (isPurpose ? `${purpose}||${label}` : label);
  const displayOf = (key) => (isPurpose ? key.split('||')[1] : key);
  const purposeOf = (key) => (isPurpose ? key.split('||')[0] : '');

  const byPeriod = {};
  rows.forEach((d) => {
    if (!d[labelKey]) return;
    const bucket = others.includes(d[labelKey]) ? othersLabel : d[labelKey];
    byPeriod[d.period] = byPeriod[d.period] || { sale_count: 0, rent_count: 0 };
    byPeriod[d.period].sale_count += Number(d.sale_count || 0);
    byPeriod[d.period].rent_count += Number(d.rent_count || 0);
    if (isPurpose) {
      if (Number(d.sale_count || 0)) {
        const k = keyOf(bucket, 'sale');
        byPeriod[d.period][k] = (byPeriod[d.period][k] || 0) + Number(d.sale_count || 0);
      }
      if (Number(d.rent_count || 0)) {
        const k = keyOf(bucket, 'rent');
        byPeriod[d.period][k] = (byPeriod[d.period][k] || 0) + Number(d.rent_count || 0);
      }
    } else {
      const k = keyOf(bucket);
      if (mode === 'price') {
        // ဒေသ/မြို့နယ် အများကို "အခြား" bucket ထဲ ပေါင်းလျှင် ဈေးနှုန်းများ မပေါင်းမိစေရန် ပျမ်းမျှ ယူသည်
        const nKey = `${k}__n`;
        byPeriod[d.period][nKey] = (byPeriod[d.period][nKey] || 0) + 1;
        const n = byPeriod[d.period][nKey];
        byPeriod[d.period][k] = ((byPeriod[d.period][k] || 0) * (n - 1) + Number(d.price || 0)) / n;
      } else {
        byPeriod[d.period][k] = (byPeriod[d.period][k] || 0) + (mode === 'amount' ? Number(d.amount || 0) : Number(d.cnt || 0));
      }
    }
  });
  // Every period is an explicit data point — periods with no deals are 0, so the line
  // genuinely dips to zero (not "connected across" a gap): မရောင်းတဲ့လ = 0၊ ရောင်းတဲ့လ = တက်တယ်။
  const series = periods.map((p) => {
    const row = { period: p, sale_count: 0, rent_count: 0 };
    if (isPurpose) {
      labels.forEach((lbl) => { row[keyOf(lbl, 'sale')] = 0; row[keyOf(lbl, 'rent')] = 0; });
    } else {
      labels.forEach((lbl) => { row[lbl] = 0; });
    }
    Object.assign(row, byPeriod[p] || {});
    return row;
  });

  const money = mode === 'amount' || mode === 'price';
  // ⚠️ map variable ကို `t` မဟုတ်ဘဲ `lbl` ဟု ခေါ်သည် — `t` (ဘာသာပြန်) ကို ဖုံးလွှမ်းလျှင်
  // ခလုတ်/line အမည်များတွင် t() ခေါ်လို့ မရတော့ပါ (ယခင် ဤအမှား ဖြစ်ခဲ့ဖူးသည်)
  const lineDefs = isPurpose
    ? labels.flatMap((lbl, i) => [
        { key: keyOf(lbl, 'sale'), name: `${t('ရောင်း')} — ${lbl}`, color: purposeColor(LINE_COLORS[i % LINE_COLORS.length], 'sale') },
        { key: keyOf(lbl, 'rent'), name: `${t('ငှား')} — ${lbl}`, color: purposeColor(LINE_COLORS[i % LINE_COLORS.length], 'rent') },
      ])
    : labels.map((lbl, i) => ({ key: lbl, name: displayOf(lbl), color: readableLine(LINE_COLORS[i % LINE_COLORS.length]) }));

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={series} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
        {/* grid ကို theme-aware — light မှာ ပိုနက်၊ dark မှာ ပေါ့ (--grid-line token) */}
        <CartesianGrid strokeDasharray="3 3" stroke="var(--grid-line)" vertical={false} />
        <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={78}
          tickFormatter={(v) => (money ? fmtMoney(v) : v)} />
        <Tooltip content={<RankTooltip money={money} />} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {lineDefs.map((ld) => (
          <Line key={ld.key} type="monotone" dataKey={ld.key} name={ld.name} stroke={ld.color}
            strokeWidth={2.5}
            strokeDasharray={isPurpose && purposeOf(ld.key) === 'rent' ? '6 3' : undefined}
            dot={{ r: 3, fill: ld.color, strokeWidth: 0 }} activeDot={{ r: 5 }} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

// Website အလိုက် လအလိုက် ပျမ်းမျှ ကြော်ငြာဈေး — line တစ်ကြောင်းစီ = website တစ်ခု
// data rows: { period: '2026-01', website, avg_price, n }
export function WebsitePriceLines({ data, xKey = 'period', labelKey = 'website', valueKey = 'avg_price', emptyText = 'ဈေးနှုန်းဒေတာ မရှိသေးပါ။' }) {
  const { t } = useLang(); // 🌐 ဇယား အမည်များအတွက် (hook ကို early return မတိုင်မီ)
  const rows = data || [];
  if (!rows.length) {
    return (
      <div className="muted text-sm" style={{ padding: 40, textAlign: 'center' }}>
        {t(emptyText)}
      </div>
    );
  }
  // Website အလိုက် စုစုပေါင်း ကြော်ငြာခု (အများဆုံး ထိပ်ဆုံးမှ စီရန်)
  const totals = {};
  rows.forEach((d) => { if (d[labelKey]) totals[d[labelKey]] = (totals[d[labelKey]] || 0) + Number(d.n || 0); });
  let labels = Object.keys(totals).sort((a, b) => totals[b] - totals[a]);
  const others = labels.slice(MAX_LINES);
  labels = labels.slice(0, MAX_LINES);
  const othersLabel = `(${t('အခြား')} ${others.length} ${t('ခု')})`;

  const periods = [...new Set(rows.map((d) => d.period))].sort();
  const series = periods.map((p) => {
    const row = { [xKey]: p };
    rows.forEach((d) => {
      if (d.period !== p) return;
      const bucket = others.includes(d[labelKey]) ? othersLabel : d[labelKey];
      row[bucket] = Number(d[valueKey] || 0);
    });
    return row;
  });
  const lineDefs = labels.map((lbl, i) => ({
    key: lbl, name: lbl, color: readableLine(LINE_COLORS[i % LINE_COLORS.length]),
  }));
  if (others.length) {
    lineDefs.push({ key: othersLabel, name: othersLabel, color: readableLine(LINE_COLORS[labels.length % LINE_COLORS.length]) });
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={series} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
        {/* grid ကို theme-aware — light မှာ ပိုနက်၊ dark မှာ ပေါ့ (--grid-line token) */}
        <CartesianGrid strokeDasharray="3 3" stroke="var(--grid-line)" vertical={false} />
        <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} />
        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} axisLine={false} width={86}
          tickFormatter={(v) => fmtMoney(v)} />
        <Tooltip content={<RankTooltip money />} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {lineDefs.map((ld) => (
          <Line key={ld.key} type="monotone" dataKey={ld.key} name={ld.name} stroke={ld.color}
            strokeWidth={2.5} connectNulls
            dot={{ r: 3, fill: ld.color, strokeWidth: 0 }} activeDot={{ r: 5 }} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
