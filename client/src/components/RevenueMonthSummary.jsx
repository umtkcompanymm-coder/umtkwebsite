// ============================================================
//  💳 ဒီလ ငွေကြေး အခြေအနေ (Dashboard)
// ------------------------------------------------------------
//  နောက်ဆုံးမှတ်တမ်းရှိတဲ့လ တစ်ခုကို အဓိကဂျက်အဖြစ် ပြပြီး **ယခင်လနှင့်
//  ပြောင်းလဲမှု %** ကို ရေးပါတယ်။ အောက်မှာမှာ နောက်ဆုံး ၆ လ spark bar တိုက်ပါတယ်။
//  အသေးစိတ် ဇယား/area chart က "အစီရင်ခံစာ" တွင်သာ ရှိပြီး ဒီကတ်က အနုတ်လျက်
//  ချက်ချင်းကြည့်နိုင်ရန် "at a glance" အဖြစ်ပါပြီ။
// ============================================================
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from '../context/LangContext.jsx';
import { fmtMoney } from '../api.js';
import { monthSummary } from '../lib/revenueTrend.js';
import { RevenueChange } from './RevenueMonthTable.jsx';

/** တစ်ခုချင်းစီ၏ ဂျက် — ငွေပမာဏ + ယခင်လနှင့် ပြောင်းလဲမှု % */
function Tile({ label, value, pct, text, accent }) {
  return (
    <div className="col" style={{ gap: 4, border: '1px solid var(--border)', borderRadius: 12, padding: '12px 14px', background: 'var(--bg)', minWidth: 0 }}>
      <span className="text-xs muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
      <div className="bold" style={{ fontSize: 20, color: accent || 'inherit', whiteSpace: 'nowrap' }}>{text ?? fmtMoney(value)}</div>
      <RevenueChange pct={pct} />
    </div>
  );
}

/** နောက်ဆုံး N လ — လကွက်လကနေ row အလိုက် ချိုင့် (CSS bar · recharts မလို) */
function SparkBars({ rows }) {
  const max = Math.max(...rows.map((r) => r.total), 1);
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', height: 62, overflowX: 'auto' }}>
      {rows.map((r) => {
        const last = r === rows[rows.length - 1];
        const h = Math.max(3, Math.round((r.total / max) * 46));
        return (
          <div key={r.period} className="col" style={{ gap: 4, alignItems: 'center', width: 44, flex: '0 0 auto' }} title={`${r.period} · ${fmtMoney(r.total)}`}>
            <div style={{
              width: '100%', height: h, borderRadius: 6,
              background: last ? 'var(--brand)' : 'color-mix(in srgb, var(--brand) 35%, transparent)',
            }} />
            <span className="text-xs mono muted" style={{ fontSize: 10 }}>{r.period.slice(2)}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * ဒီလ ငွေကြေး အခြေအနေ — နောက်ဆုံးမှတ်တမ်းရှိတဲ့လ + ယခင်လနှင့် ပြောင်းလဲမှု %
 * @param {Array} data — `/api/reports/timeline?granularity=month` → `items`
 * @param {number} [sparkMonths] — spark bar အရေအတွက် နောက်ဆုံး N လ (default 6)
 */
export default function RevenueMonthSummary({ data, sparkMonths = 6 }) {
  const { t } = useLang();
  const s = useMemo(() => monthSummary(data, { sparkMonths }), [data, sparkMonths]);

  if (!s) {
    return (
      <div className="chart-card mb-4">
        <div className="card-title">{t('ဒီလ ငွေကြေးအခြေအနေ')}</div>
        <div className="muted text-sm" style={{ padding: '12px 0' }}>{t('အရောင်း/ငှား မှတ်တမ်း မရှိပါ')}</div>
      </div>
    );
  }

  return (
    <div className="chart-card mb-4">
      <div className="row-between mb-2" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <div className="card-title">{t('ဒီလ ငွေကြေးအခြေအနေ')}</div>
          <div className="muted text-sm">
            <span className="mono">{s.period}</span>
            <span> · </span>
            <span>{s.isCurrentMonth ? t('ဒီလ') : t('နောက်ဆုံး မှတ်တမ်းလ')}</span>
            <span> · {t('ယခင်လနှင့် ပြောင်းလဲမှု')}</span>
          </div>
        </div>
        <Link to="/app/reports" className="btn btn-sm btn-outline">{t('အစီရင်ခံစာ')} →</Link>
      </div>

      <div className="grid mb-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        <Tile label={t('ရောင်းရငွေ')} value={s.sale} pct={s.salePct} />
        <Tile label={t('ငှားရငွေ')} value={s.rent} pct={s.rentPct} />
        <Tile label={t('စုစုပေါင်း')} value={s.total} pct={s.totalPct} accent="var(--brand-readable)" />
        <Tile label={t('မှတ်တမ်း')} text={s.deals} pct={s.dealsPct} />
      </div>

      <SparkBars rows={s.spark} />
    </div>
  );
}