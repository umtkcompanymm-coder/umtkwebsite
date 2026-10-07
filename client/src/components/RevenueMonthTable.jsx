// ============================================================
//  📈 လ အလိုက် ငွေကြေးဇယား + ယခင်လနှင့် ပြောင်းလဲမှု
// ------------------------------------------------------------
//  ငွေကြေးစီးဆင်းမှု area chart အောက်မှာ လအလိုက်လအလိုက် ဇယားအဖြစ် ပြသည်။
//  ဤဖိုင်မှ `RevenueChange` ကို `RevenueMonthSummary.jsx` (Dashboard) ကလည်း သုံးပါတယ်။
//  Chart က "လအလိုက်လအလိုက် ငွေပမာဏ" ကိုသာ ပြပြီး ယခင်လနှင့် ပြောင်းလဲမှုကို
//  မြင်ရလောက်အောင် မရှိသေး — ဤဇယားက (pure helper: lib/revenueTrend.js)။
// ============================================================
import { useMemo } from 'react';
import { useLang } from '../context/LangContext.jsx';
import { fmtMoney } from '../api.js';
import { monthlyRevenueRows, revenueTotals, formatChange, trendOf } from '../lib/revenueTrend.js';
import TableMoreHint from './TableMoreHint.jsx';

/** ပြောင်းလဲမှု % တစ်ခု — ယခင်လမရှိ/၀ ဆိုလျှင် '—' */
export function RevenueChange({ pct }) {
  const text = formatChange(pct);
  if (text === null) return <div className="muted text-sm">—</div>;
  const trend = trendOf(pct);
  const color = trend === 'up'
    ? 'var(--success-readable, var(--success))'
    : trend === 'down'
      ? 'var(--danger-readable, var(--danger))'
      : 'var(--muted, #64748b)';
  const arrow = trend === 'up' ? '▲' : trend === 'down' ? '▼' : '•';
  return (
    <div style={{ color, fontWeight: 700, fontSize: 12, whiteSpace: 'nowrap' }}>
      {arrow} {text}
    </div>
  );
}

/** ငွေပမာဏ + အောက်တွင် ပြောင်းလဲမှု % */
function AmountCell({ value, pct }) {
  return (
    <>
      <div style={{ fontWeight: 600 }}>{fmtMoney(value)}</div>
      <RevenueChange pct={pct} />
    </>
  );
}

/**
 * လအလိုက် ငွေကြေးဇယား (ရောင်း · ငှား · စုစုပေါင်း + ယခင်လနှင့် ပြောင်းလဲမှု %)
 * @param {Array} data — `/api/reports/timeline` → `items` (period YYYY-MM)
 * @param {number} [limit] — နောက်ဆုံး N လသာ ပြရန် (0/undefined = အားလုံး)
 * @param {boolean} [fillGaps] — မှတ်တမ်းမရှိတဲ့လများကို ၀ ဖြင့် ဖုံးမည် (default true)
 */
export default function RevenueMonthTable({ data, limit = 12, fillGaps = true }) {
  const { t } = useLang();
  const rows = useMemo(() => monthlyRevenueRows(data, { fillGaps, limit }), [data, fillGaps, limit]);
  const totals = useMemo(() => revenueTotals(rows), [rows]);
  const hasFilled = totals.filled > 0;

  return (
    <div className="card mb-4">
      <div className="filter-bar" style={{ borderBottom: '1px solid var(--border)', borderRadius: 'var(--radius) var(--radius) 0 0' }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <strong>{t('လအလိုက် ငွေကြေးဇယား')}</strong>
          <span className="muted text-sm">{t('ယခင်လနှင့် ပြောင်းလဲမှု')}</span>
          {hasFilled && <span className="muted text-sm">· {t('မှတ်တမ်းမရှိသော လများကို ၀ ဖြင့် ပြထားပါသည်')}</span>}
        </div>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>{t('လ')}</th>
              <th>{t('ရောင်းရငွေ')}</th>
              <th>{t('ငှားရငွေ')}</th>
              <th>{t('စုစုပေါင်း')}</th>
              <th>{t('မှတ်တမ်း')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={5} className="muted" style={{ textAlign: 'center', padding: 24 }}>{t('အရောင်း/ငှား မှတ်တမ်း မရှိပါ')}</td></tr>
            )}
            {rows.map((r) => (
              <tr key={r.period} style={r.filled ? { opacity: 0.65 } : undefined}>
                <td className="mono">{r.period}</td>
                <td><AmountCell value={r.sale} pct={r.salePct} /></td>
                <td><AmountCell value={r.rent} pct={r.rentPct} /></td>
                <td><AmountCell value={r.total} pct={r.totalPct} /></td>
                <td>{r.deals}</td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <th>{t('စုစုပေါင်း')}</th>
                <th>{fmtMoney(totals.sale)}</th>
                <th>{fmtMoney(totals.rent)}</th>
                <th>{fmtMoney(totals.total)}</th>
                <th>{totals.deals}</th>
              </tr>
            </tfoot>
          )}
        </table>
        <TableMoreHint />
      </div>
    </div>
  );
}