// ============================================================
//  Lightweight SVG line chart — recharts မလို (public website အတွက်)
//  Homepage region-trend ဇယား တစ်ခုတည်းအတွက်သာ — recharts (341KB) ကို
//  homepage bundle ထဲ မပါစေရန် သီးခြား ပေါ့ပါးသော SVG render ဖြင့် အစားထိုးသည်။
//  Admin စာမျက်နှာများ (Dashboard/Reports/SalesStats) ကမူ recharts TownshipLines ကို ဆက်သုံးသည်။
//  API (props) က TownshipLines နှင့် တူညီ — data / mode / labelKey / emptyText
// ============================================================
import { useEffect, useMemo, useRef, useState } from 'react';
import { fmtMoney } from '../api.js';
import { T } from '../lib/i18nRuntime.js';

const LINE_COLORS = ['var(--brand-readable, var(--brand-600))', 'var(--accent-readable, var(--accent))', '#d97706', '#7c3aed', '#dc2626', '#0891b2', '#65a30d', '#db2777', '#ea580c', '#4f46e5'];
const MAX_LINES = 10;

// Chart line အရောင်တွေက နောက်ခံပေါ်မှာ အမြဲ မြင်ရအောင် — ပေါ့လွန်းတဲ့ (near-white) ကာလာကို
// hue မပျက်ဘဲ အနည်းငယ် ရင့်အောင် ချိန်ပေးသည် (Charts.jsx နှင့် တူညီသော ယုတ္တိ)
function readableLine(base) {
  if (typeof base !== 'string' || !base.startsWith('#')) return base;
  let hex = base.slice(1);
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  const num = parseInt(hex, 16);
  if (Number.isNaN(num)) return base;
  let r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (lum >= 0.72) {
    let steps = 0;
    while (lum >= 0.72 && steps < 12) {
      r = Math.round(r * 0.82); g = Math.round(g * 0.82); b = Math.round(b * 0.82);
      steps += 1;
    }
    return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
  }
  return base;
}

// purpose mode အတွက် — ငှားလိုင်းက ပေါ့ပြီး သိသာစေရန် color-mix
const purposeColor = (base, purpose) => {
  const safe = readableLine(base);
  return purpose === 'rent' ? `color-mix(in srgb, ${safe} 62%, white)` : safe;
};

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

// Y-axis ထိပ်တန်ဖိုး — သန့်ရှင်းသော နံပါတ်အဖြစ် ဝိုင်း (1/2/2.5/5 × 10^n)
function niceMax(v) {
  if (!(v > 0)) return 1;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nf * exp;
}

// Hover မှာ — ထိုကာလ၏ အမြင့်ဆုံးတန်ဖိုးကို ထိပ်ဆုံးတွင် highlight ပြသော tooltip
function RankTip({ period, rows, money, sale, rent }) {
  if (!rows || !rows.length) return null;
  const sorted = [...rows].sort((a, b) => b.value - a.value);
  const top = sorted[0];
  return (
    <div style={{
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderRadius: 10,
      boxShadow: '0 8px 24px rgba(15,23,42,0.12)',
      padding: '10px 12px',
      minWidth: 170,
      fontSize: 13,
      pointerEvents: 'none',
    }}>
      <div style={{ fontSize: 11.5, color: 'var(--text-2)', marginBottom: 6, fontWeight: 600 }}>{period}</div>
      {sorted.map((r, i) => (
        <div key={r.name} style={{
          display: 'flex', alignItems: 'center', gap: 7,
          padding: '3px 6px', margin: i > 0 ? '2px 0' : 0,
          borderRadius: 6,
          background: i === 0 ? 'color-mix(in srgb, var(--brand) 10%, transparent)' : 'transparent',
          border: i === 0 ? '1px solid color-mix(in srgb, var(--brand) 25%, transparent)' : 'none',
          fontWeight: i === 0 ? 800 : 500,
        }}>
          <span style={{ width: 9, height: 9, borderRadius: '50%', background: r.color, flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</span>
          <b>{money ? fmtMoney(r.value) : Math.round(r.value * 100) / 100}</b>
        </div>
      ))}
      {sale !== undefined && (
        <div style={{ fontSize: 11.5, color: 'var(--text-2)', marginTop: 7, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
          {T('ရောင်း')} {sale} · {T('ငှား')} {rent}
        </div>
      )}
    </div>
  );
}

// purposes — purpose mode တွင် ဆွဲမည့် လိုင်းများ (['sale'] = ရောင်းသာ · ['rent'] = ငှားသာ · နှစ်ခုလုံး = နှစ်လိုင်း)
// ⚠️ အနည်းဆုံး တစ်ခု ရွေးထားရမည် — မဟုတ်လျှင် နှစ်ခုလုံး ပြန်ပြသည် (ဇယား အလွတ် ဖြစ်မနေစေရ)
export default function SiteLineChart({ data, mode = 'count', labelKey = 'township', purposes = ['sale', 'rent'], emptyText = 'ရွေးထားသော ကာလအတွင်း အရောင်းအဝယ် မှတ်တမ်း မရှိသေးပါ။' }) {
  const rows = data || [];
  const [hover, setHover] = useState(null); // { idx, x, y }
  const wrapRef = useRef(null);
  const [w, setW] = useState(0);

  // Container အကျယ်ကို ခြေရာခံ — SVG ကို pixel-exact ဆွဲရန် (text scale မပျက်)
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver((es) => {
      const cr = es[0].contentRect;
      if (cr.width > 0) setW(cr.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const model = useMemo(() => {
    if (!rows.length) return null;
    const isPurpose = mode === 'purpose';
    // ရွေးထားသည့် ရောင်း/ငှား လိုင်းများသာ — အစီအစဉ် အမြဲ ရောင်း → ငှား (အရောင်/အမည် တူညီစေရ)
    const want = Array.isArray(purposes) ? purposes : [];
    let picked = ['sale', 'rent'].filter((p) => want.includes(p));
    if (!picked.length) picked = ['sale', 'rent'];
    // value per label (township or region — for ranking + capping)
    const totals = {};
    rows.forEach((d) => {
      if (!d[labelKey]) return;
      const v = isPurpose
        ? picked.reduce((s, p) => s + Number((p === 'sale' ? d.sale_count : d.rent_count) || 0), 0)
        : (mode === 'amount' ? Number(d.amount || 0) : (mode === 'price' ? Number(d.price || 0) : Number(d.cnt || 0)));
      totals[d[labelKey]] = (totals[d[labelKey]] || 0) + v;
    });
    let labels = Object.keys(totals).sort((a, b) => totals[b] - totals[a]);
    const others = labels.slice(MAX_LINES);
    labels = labels.slice(0, MAX_LINES);
    // 🌐 data key နှင့် ပြသ label နှစ်မျိုးလုံး တူညီသော စာသား တစ်ခုတည်း သုံးသည် (line ၃ ရှိလျှင်ပင်)
    const othersLabel = `(${T('အခြား')} ${others.length} ${T('ခု')})`;
    if (others.length) labels.push(othersLabel);

    const rawPeriods = rows.map((d) => d.period).sort();
    const isYear = /^\d{4}$/.test(rawPeriods[0] || '');
    const periods = isYear
      ? yearRange(Number(rawPeriods[0]), Number(rawPeriods[rawPeriods.length - 1]))
      : monthRange(rawPeriods[0], rawPeriods[rawPeriods.length - 1]);

    const keyOf = (label, purpose) => (isPurpose ? `${purpose}||${label}` : label);
    const displayOf = (key) => (isPurpose ? key.split('||')[1] : key);
    const purposeOf = (key) => (isPurpose ? key.split('||')[0] : '');

    const byPeriod = {};
    rows.forEach((d) => {
      if (!d[labelKey]) return;
      // 🌐 "(အခြား N ခု)" — data key နှင့် ပြသ label နှစ်မျိုးလုံး တူညီသော စာသား သုံးသည်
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
          const nKey = `${k}__n`;
          byPeriod[d.period][nKey] = (byPeriod[d.period][nKey] || 0) + 1;
          const n = byPeriod[d.period][nKey];
          byPeriod[d.period][k] = ((byPeriod[d.period][k] || 0) * (n - 1) + Number(d.price || 0)) / n;
        } else {
          byPeriod[d.period][k] = (byPeriod[d.period][k] || 0) + (mode === 'amount' ? Number(d.amount || 0) : Number(d.cnt || 0));
        }
      }
    });
    // Every period is an explicit data point — periods with no deals are 0
    const series = periods.map((p) => {
      const row = { period: p, sale_count: 0, rent_count: 0 };
      if (isPurpose) {
        labels.forEach((t) => { row[keyOf(t, 'sale')] = 0; row[keyOf(t, 'rent')] = 0; });
      } else {
        labels.forEach((t) => { row[t] = 0; });
      }
      Object.assign(row, byPeriod[p] || {});
      return row;
    });

    const lineDefs = isPurpose
      ? labels.flatMap((t, i) => picked.map((p) => ({
        key: keyOf(t, p),
        name: `${T(p === 'sale' ? 'ရောင်း' : 'ငှား')} — ${t}`,
        color: purposeColor(LINE_COLORS[i % LINE_COLORS.length], p),
        dash: p === 'rent',
      })))
      : labels.map((t, i) => ({ key: t, name: displayOf(t), color: readableLine(LINE_COLORS[i % LINE_COLORS.length]), dash: false }));

    return { labels, periods, series, lineDefs, money: mode === 'amount' || mode === 'price' };
  }, [rows, mode, labelKey, purposes]);

  if (!model) {
    return (
      <div className="muted text-sm" style={{ padding: 40, textAlign: 'center' }}>
        {T(emptyText)}
      </div>
    );
  }

  const { periods, series, lineDefs, money } = model;
  const H = 300;
  const PAD = { top: 14, right: 16, bottom: 30, left: 52 };
  const plotW = Math.max(w - PAD.left - PAD.right, 10);
  const plotH = H - PAD.top - PAD.bottom;

  // Y max — အားလုံးတန်ဖိုးများထဲက အမြင့်ဆုံး (nice number အဖြစ်)
  let maxVal = 1;
  series.forEach((s) => lineDefs.forEach((ld) => {
    const v = Number(s[ld.key] || 0);
    if (v > maxVal) maxVal = v;
  }));
  const yMax = niceMax(maxVal);
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(yMax * f * 100) / 100);

  const x = (i) => (periods.length <= 1 ? plotW / 2 : PAD.left + (i / (periods.length - 1)) * plotW);
  const y = (v) => PAD.top + plotH - (v / yMax) * plotH;

  // X-label အလွန်ကျပ်ပါက ခဏခဏသာ ပြ (အများဆုံး ~8 ခု)
  const xStep = Math.max(1, Math.ceil(periods.length / 8));

  const onMove = (e) => {
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = e.clientX - rect.left - PAD.left;
    const frac = periods.length <= 1 ? 0 : Math.max(0, Math.min(1, px / plotW));
    const idx = Math.round(frac * (periods.length - 1));
    setHover({ idx, x: e.clientX - rect.left, y: e.clientY - rect.top });
  };

  const active = hover && hover.idx >= 0 && hover.idx < series.length ? series[hover.idx] : null;
  const tipRows = active
    ? lineDefs.map((ld) => ({ name: ld.name, color: ld.color, value: Number(active[ld.key] || 0) }))
    : null;

  return (
    <div style={{ position: 'relative', height: '100%', minHeight: H }}>
      <div ref={wrapRef} style={{ position: 'relative', height: '100%' }}>
        {w > 0 && (
          <svg width={w} height={H} role="img" aria-label="line chart">
            {/* grid + Y ticks */}
            {yTicks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)}
                  stroke="#e2e8f0" strokeDasharray="3 3" />
                <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#64748b">
                  {money ? fmtMoney(t) : (yMax < 10 ? Number(t.toFixed(2)) : Math.round(t))}
                </text>
              </g>
            ))}
            {/* X labels */}
            {periods.map((p, i) => (i % xStep === 0 || i === periods.length - 1) && (
              <text key={p} x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill="#64748b">{p}</text>
            ))}
            {/* lines */}
            {lineDefs.map((ld) => {
              const pts = periods.map((p, i) => `${x(i)},${y(Number(series[i][ld.key] || 0))}`).join(' ');
              return (
                <polyline key={ld.key} points={pts} fill="none" stroke={ld.color} strokeWidth={2.5}
                  strokeDasharray={ld.dash ? '6 3' : undefined}
                  strokeLinejoin="round" strokeLinecap="round" />
              );
            })}
            {/* dots + active highlight */}
            {lineDefs.map((ld) => (
              <g key={`d-${ld.key}`}>
                {periods.map((p, i) => (
                  <circle key={p} cx={x(i)} cy={y(Number(series[i][ld.key] || 0))} r={active && active === series[i] ? 4 : 2.5}
                    fill={ld.color} stroke={ld.dash ? 'rgba(0,0,0,0.08)' : 'none'} strokeWidth={active && active === series[i] ? 2 : 0} />
                ))}
              </g>
            ))}
            {/* hover guide */}
            {active && (
              <line x1={x(hover.idx)} x2={x(hover.idx)} y1={PAD.top} y2={PAD.top + plotH}
                stroke="var(--text-2)" strokeWidth={1} strokeDasharray="4 4" opacity={0.5} />
            )}
            {/* mouse capture */}
            <rect x={PAD.left} y={PAD.top} width={plotW} height={plotH} fill="transparent"
              onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
          </svg>
        )}
        {/* tooltip — pointerEvents 'none' မပါပါက tooltip ပေါ်သို့ cursor ရောက်တာနှင့် SVG capture rect မှ mouseleave ဖြစ်ပြီး tooltip ပိတ်→ပြန်ပေါ် (flicker) ဖြစ်သည် */}
        {hover && active && tipRows && (
          <div style={{ position: 'absolute', left: Math.min(Math.max(hover.x - 85, 4), Math.max(w - 190, 4)), top: Math.max(hover.y - 12, 4), zIndex: 5, pointerEvents: 'none' }}>
            <RankTip period={active.period} rows={tipRows} money={money}
              sale={active.sale_count} rent={active.rent_count} />
          </div>
        )}
      </div>
      {/* legend — mobile တွင် ဘောင်ကျော်မမြင်ရအောင် wrap + overflow */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', justifyContent: 'center', fontSize: 12, marginTop: 2, maxWidth: '100%', overflow: 'hidden' }}>
        {lineDefs.map((ld) => (
          <span key={ld.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0, maxWidth: '100%' }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: ld.color, flexShrink: 0 }} />
            <span style={{ color: 'var(--text-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{ld.name}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
