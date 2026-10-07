// ============================================================
//  📊 ကိုယ့်စာရင်း ဇယားများ (Agent Portal Dashboard)
// ------------------------------------------------------------
//  🔐 Tenant isolation — `/api/agent/stats/analytics` သည် ကိုယ့် (owner_user_id)
//     စာရင်းများကိုသာ အချက်အလက်ပေးသည် — ကမ္ဘာ့စုစုပေါင်း/အခြေအနေမည်မချင်း။
//  ပြသမည့်ဇယားများ —
//    ① ဒီလ အခြေအနေ (views · leads · တင်သော စာရင်း · ရောင်း/ငှားပြီး) + ယခင်လနှင့် %
//    ② လအလိုက် ကြည့်ရှုမှု နှင့် မေးမြန်းချက် (grouped bar)
//    ③ စာရင်း အခြေအနေ ဖြန့်ဖြူးမှု (donut)
//    ④ မြို့နယ်အလိုက် စာရင်း အရေအတွက် (bar)
// ============================================================
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from '../../context/LangContext.jsx';
import { GroupedBarChart, SimpleBarChart, DonutChart, barChartHeight } from '../Charts.jsx';
import { STATUS_LABELS } from '../Labels.jsx';
import { SEMANTIC_STATUS } from '../../lib/chartColors.js';
import { agentMonthRows, agentMonthSummary } from '../../lib/agentTrend.js';
import { RevenueChange } from '../RevenueMonthTable.jsx';

const BRAND = 'var(--brand-readable, var(--brand-600))';
const ACCENT = 'var(--accent-readable, var(--accent))';

/** ဒီလ ဂျက်တစ်ခု — တွက်နံပါတ် + ယခင်လနှင့် ပြောင်းလဲမှု % */
function Tile({ label, value, pct }) {
  return (
    <div className="col" style={{ gap: 4, border: '1px solid var(--border)', borderRadius: 12, padding: '12px 14px', background: 'var(--bg)', minWidth: 0 }}>
      <span className="text-xs muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
      <div className="bold" style={{ fontSize: 20 }}>{value}</div>
      <RevenueChange pct={pct} />
    </div>
  );
}

/**
 * ကိုယ့်စာရင်း ဇယားများ (ကိုယ်တိုင်းသာ)
 * @param {object} data — `/api/agent/stats/analytics` → { items, by_status, by_township, months }
 * @param {number} [months] — ပြသမည့် လအရေအတွက် (default 12)
 */
export default function PortalCharts({ data, months = 12 }) {
  const { t } = useLang();
  const rows = useMemo(() => agentMonthRows(data?.items, { months }), [data, months]);
  const cur = useMemo(() => agentMonthSummary(rows), [rows]);
  const statusData = (data?.by_status || []).map((r) => ({ label: STATUS_LABELS[r.status] || r.status, n: r.n, status: r.status }));
  const townshipData = data?.by_township || [];
  const hasAny = rows.some((r) => r.views || r.inquiries || r.listings || r.deals);

  if (!hasAny && statusData.length === 0) {
    return (
      <div className="chart-card mb-4">
        <div className="card-title">📊 {t('ကိုယ့်စာရင်း ဇယားများ')}</div>
        <div className="muted text-sm" style={{ padding: '12px 0' }}>{t('အချက်အလက် မရှိသေးပါ')}</div>
      </div>
    );
  }

  return (
    <>
      {/* 💳 ဒီလ အခြေအနေ — ယခင်လနှင့် ယှဉ်ချက် */}
      <div className="chart-card mb-4">
        <div className="row-between mb-2" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div className="card-title">{t('ဒီလ ငွေကြေးအခြေအနေ')}</div>
            <div className="muted text-sm">
              <span className="mono">{cur?.period}</span>
              <span> · </span>
              <span>{cur?.isCurrentMonth ? t('ဒီလ') : t('နောက်ဆုံး မှတ်တမ်းလ')}</span>
              <span> · {t('ယခင်လနှင့် ပြောင်းလဲမှု')}</span>
            </div>
          </div>
          <Link to="/portal/properties" className="btn btn-sm btn-outline">{t('စာရင်းများ')} →</Link>
        </div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12 }}>
          <Tile label={t('စုစုပေါင်း ကြည့်ရှုမှု')} value={cur?.views ?? 0} pct={cur?.viewsPct} />
          <Tile label={t('အသစ် မေးမြန်းချက်')} value={cur?.inquiries ?? 0} pct={cur?.inquiriesPct} />
          <Tile label={t('တင်သော စာရင်း')} value={cur?.listings ?? 0} pct={cur?.listingsPct} />
          <Tile label={t('ရောင်းပြီး/ငှားပြီး')} value={cur?.deals ?? 0} pct={cur?.dealsPct} />
        </div>
      </div>

      <div className="grid grid-stack mb-4" style={{ gridTemplateColumns: '1.6fr 1fr' }}>
        <div className="chart-card">
          <div className="card-title">{t('လအလိုက် ကြည့်ရှုမှု နှင့် မေးမြန်းချက်')}</div>
          <div className="chart-wrap" style={{ height: 300 }}>
            <GroupedBarChart data={rows} series={[
              { key: 'views', name: t('ကြည့်ရှုမှု'), color: BRAND },
              { key: 'inquiries', name: t('မေးမြန်းချက်'), color: ACCENT },
            ]} />
          </div>
        </div>
        <div className="chart-card">
          <div className="card-title">{t('စာရင်း အခြေအနေ ဖြန့်ဖြူးမှု')}</div>
          <div className="chart-wrap" style={{ height: 300 }}>
            <DonutChart data={statusData} colors={statusData.map((d) => SEMANTIC_STATUS[d.status] || SEMANTIC_STATUS.pending)} />
          </div>
        </div>
      </div>

      {townshipData.length > 0 && (
        <div className="chart-card mb-4">
          <div className="card-title">{t('မြို့နယ်အလိုက် စာရင်း အရေအတွက်')}</div>
          <div className="chart-wrap" style={{ height: barChartHeight(townshipData, 28, 200) }}>
            <SimpleBarChart data={townshipData} xKey="label" barKey="n" color={BRAND} />
          </div>
        </div>
      )}
    </>
  );
}