// ============================================================
//  📊 မေးမြန်းချက် Ops အစီရင်ခံစာ — လမ်းကြောင်း (Company / Agent) အလိုက် volume နှင့်
//  တာဝန်ခံဝန်ထမ်းများ၏ “လက်ခံ” နှင့် “ဖြေဆိုချိန်” ကို နှိုင်းယှဉ်ကြည့်ရန်။
// ------------------------------------------------------------
//  မက်ထရစ် အဓိပ္ပါယ်များ (server: GET /api/admin/inquiries/report မှ တွက်ပေးသည်) —
//   · လက်ခံချိန်      = assigned_at → accepted_at (ခွဲပေးလိုက်ချိန် မှ တာဝန်ခံ လက်ခံသည့်အထိ)
//   · ပထမ ဖြေဆိုချိန် = created_at  → ထို မေးမြန်းချက်၏ **ပထမဆုံး reply** (နောက်ဆက်တွဲ reply များ မရော)
//   · လက်ခံနှုန်း     = accepted ÷ assigned (ခွဲခံရသူများ အနက် လက်ခံပြီးသူ ရာခိုင်နှုန်း)
//  ⏱️ အားလုံး မိနစ်ဖြင့် လာသည် — ဤနေရာတွင် နာရီ/ရက် အဖြစ် ပြောင်းပြသည်။
// ============================================================
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import { SimpleBarChart } from './Charts.jsx';
import { PageSkeleton } from './Skeleton.jsx';
import TableMoreHint from './TableMoreHint.jsx';

const BRAND = '#0e7a3d';
const AGENT_COLOR = '#f59e0b';

function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function startOfMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
function monthsAgo(n) {
  const d = new Date();
  d.setMonth(d.getMonth() - n);
  return ymd(d);
}
const PRESETS = [
  { label: 'ဒီလ', from: startOfMonth, to: () => ymd(new Date()) },
  { label: 'လွန်ခဲ့သော ၃ လ', from: () => monthsAgo(3), to: () => ymd(new Date()) },
  { label: 'လွန်ခဲ့သော ၆ လ', from: () => monthsAgo(6), to: () => ymd(new Date()) },
  { label: 'ဒီနှစ်', from: () => `${new Date().getFullYear()}-01-01`, to: () => ymd(new Date()) },
  { label: 'အားလုံး', from: () => '', to: () => '' },
];

/** မိနစ် → “၄၅ မိနစ်” / “၃ နာရီ ၂၀ မိနစ်” / “၂ ရက် ၅ နာရီ” */
function fmtMins(m, t) {
  if (m == null || Number.isNaN(Number(m))) return '—';
  const v = Math.max(0, Math.round(Number(m)));
  if (v < 60) return `${v} ${t('မိနစ်')}`;
  const h = Math.floor(v / 60);
  if (h < 24) return `${h} ${t('နာရီ')} ${v % 60} ${t('မိနစ်')}`;
  return `${Math.floor(h / 24)} ${t('ရက်')} ${h % 24} ${t('နာရီ')}`;
}

export default function InquiryOpsReport() {
  const { t } = useLang();
  const [from, setFrom] = useState(() => monthsAgo(6));
  const [to, setTo] = useState(() => ymd(new Date()));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      setData(await api.get(`/api/admin/inquiries/report?${qs.toString()}`));
    } catch (e) {
      console.error(e);
      setData(null);
    } finally { setLoading(false); }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const s = data?.summary || {};
  const channels = data?.channels || [];
  const staff = data?.staff || [];
  const daily = (data?.daily || []).map((d) => ({ ...d, label: String(d.d).slice(5) }));
  const maxChannel = Math.max(1, ...channels.map((c) => c.total || 0));
  const channelName = (r) => (r === 'agent' ? `🏪 ${t('Agent')}` : `🏢 ${t('Company')}`);

  return (
    <div>
      <div className="filter-bar mb-4">
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {PRESETS.map((p) => (
            <button key={t(p.label)} className="btn btn-sm btn-outline" onClick={() => { setFrom(p.from()); setTo(p.to()); }}>{t(p.label)}</button>
          ))}
        </div>
        <div className="spacer" />
        <label className="text-sm muted">{t('မှ')}</label>
        <input className="input input-sm" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <label className="text-sm muted">{t('ထိ')}</label>
        <input className="input input-sm" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>

      <div className="hint mb-4" style={{ padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface-2, #f8fafc)' }}>
        ⏱️ {t('လက်ခံချိန် = ခွဲပေးလိုက်ချိန် မှ တာဝန်ခံ လက်ခံသည့်အထိ · ပထမ ဖြေဆိုချိန် = မေးမြန်းချက် ရောက်ချိန် မှ ပထမဆုံး ဖြေကြားချက် အထိ (နောက်ဆက်တွဲ ဖြေကြားချက်များ မပါ)')}
      </div>

      {loading ? <PageSkeleton variant="dashboard" /> : !data ? (
        <div className="empty" style={{ padding: 32 }}><h3>{t('အစီရင်ခံစာ ရယူမရပါ')}</h3></div>
      ) : (
        <>
          <div className="grid mb-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
            <div className="stat-card">
              <div className="label">{t('စုစုပေါင်း မေးမြန်းချက်')}</div>
              <div className="value">{s.total || 0} {t('ခု')}</div>
              <div className="sub">{t('ဖြေရန်ကျန်')}: {s.new || 0} · {t('ပိတ်ပြီး')}: {s.closed || 0}</div>
            </div>
            <div className="stat-card">
              <div className="label">🏢 {t('Company')}</div>
              <div className="value" style={{ color: 'var(--text-2)' }}>{s.company || 0} {t('ခု')}</div>
              <div className="sub">{t('Company က စီမံရမည့် လမ်းကြောင်း')}</div>
            </div>
            <div className="stat-card">
              <div className="label">🏪 {t('Agent')}</div>
              <div className="value" style={{ color: 'var(--accent-600)' }}>{s.agent || 0} {t('ခု')}</div>
              <div className="sub">{t('Paid agent inbox ထံ တိုက်ရိုက် ရောက်သည်')}</div>
            </div>
            <div className="stat-card">
              <div className="label">⏳ {t('မလက်ခံရသေး')}</div>
              <div className="value" style={{ color: (s.pending_accept || 0) > 0 ? 'var(--accent-600)' : undefined }}>{s.pending_accept || 0} {t('ခု')}</div>
              <div className="sub">{t('ခွဲပြီး')}: {s.assigned || 0} · {t('လက်ခံပြီး')}: {s.accepted || 0}</div>
            </div>
            <div className="stat-card">
              <div className="label">{t('ခွဲပေးမထားသေး')}</div>
              <div className="value">{s.unassigned || 0} {t('ခု')}</div>
              <div className="sub">{t('ဖြေရန်ကျန် အနက် ခွဲပေးမထားသေး')}: {s.backlog || 0}</div>
            </div>
            <div className="stat-card">
              <div className="label">{t('ပျမ်းမျှ လက်ခံချိန်')}</div>
              <div className="value" style={{ fontSize: '1.15rem' }}>{fmtMins(s.avg_accept_min, t)}</div>
              <div className="sub">{t('ပျမ်းမျှ ပထမ ဖြေဆိုချိန်')}: {fmtMins(s.avg_first_reply_min, t)}</div>
            </div>
          </div>

          <div className="chart-card mb-4">
            <div className="card-title">📈 {t('ရက် အလိုက် မေးမြန်းချက် volume')}</div>
            {daily.length === 0 ? <div className="muted text-sm" style={{ padding: 32, textAlign: 'center' }}>{t('ဤကာလအတွင်း မေးမြန်းချက် မရှိပါ')}</div> : (
              <div className="chart-wrap" style={{ height: 300 }}>
                <SimpleBarChart data={daily} xKey="label" barKey="total" color={BRAND} />
              </div>
            )}
          </div>

          <div className="card card-pad mb-4">
            <div className="card-title">🔀 {t('လမ်းကြောင်း အလိုက် နှိုင်းယှဉ်ချက် (Company / Agent)')}</div>
            {channels.length === 0 ? <div className="muted text-sm">{t('ဤကာလအတွင်း မေးမြန်းချက် မရှိပါ')}</div> : (
              <div className="table-wrap">
                <div className="table-scroll">
                  <table className="data-table">
                    <thead><tr>
                      <th>{t('လမ်းကြောင်း')}</th>
                      <th>{t('စုစုပေါင်း')}</th>
                      <th>{t('ဖြေရန်ကျန်')}</th>
                      <th>{t('ဆက်သွယ်ပြီး')}</th>
                      <th>{t('ပိတ်ပြီး')}</th>
                      <th>{t('ဖြေကြားချက် ရှိသည်')}</th>
                      <th>{t('ပျမ်းမျှ ပထမ ဖြေဆိုချိန်')}</th>
                    </tr></thead>
                    <tbody>
                      {channels.map((c) => (
                        <tr key={c.routed_to}>
                          <td className="bold">{channelName(c.routed_to)}</td>
                          <td>
                            <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                              <span className="bold" style={{ minWidth: 28 }}>{c.total}</span>
                              <span style={{ display: 'inline-block', height: 8, borderRadius: 4, background: c.routed_to === 'agent' ? AGENT_COLOR : BRAND, width: `${Math.round((c.total / maxChannel) * 90)}px` }} />
                            </div>
                          </td>
                          <td>{c.new}</td>
                          <td>{c.contacted}</td>
                          <td>{c.closed}</td>
                          <td>{c.replied}</td>
                          <td>{fmtMins(c.avg_first_reply_min, t)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <TableMoreHint />
                </div>
                <div className="text-xs muted" style={{ marginTop: 8 }}>
                  ⏳ {t('မလက်ခံရသေး')}: {channels.map((c) => `${channelName(c.routed_to)} ${c.pending_accept || 0}`).join(' · ')} · {t('ခွဲပေးမထားသေး')}: {t('အထက်ပါ စုစုပေါင်း ဇယားတွင် ကြည့်ပါ')}
                </div>
              </div>
            )}
          </div>

          <div className="card card-pad">
            <div className="card-title">👤 {t('ဝန်ထမ်း တစ်ဦးချင်း၏ လက်ခံမှု နှင့် ဖြေဆိုချိန်')}</div>
            {staff.length === 0 ? <div className="muted text-sm">{t('ဤကာလအတွင်း ခွဲဝေမှု မရှိပါ')}</div> : (
              <div className="table-wrap">
                <div className="table-scroll">
                  <table className="data-table">
                    <thead><tr>
                      <th>{t('ဝန်ထမ်း')}</th>
                      <th>{t('ခွဲခံရ')}</th>
                      <th>{t('လက်ခံပြီး')}</th>
                      <th>{t('မလက်ခံရသေး')}</th>
                      <th>{t('လက်ခံနှုန်း')}</th>
                      <th>{t('ပျမ်းမျှ လက်ခံချိန်')}</th>
                      <th>{t('ဖြေကြားချက်')}</th>
                      <th>{t('ပျမ်းမျှ ပထမ ဖြေဆိုချိန်')}</th>
                    </tr></thead>
                    <tbody>
                      {staff.map((u) => (
                        <tr key={u.user_id}>
                          <td className="bold">👤 {u.name}</td>
                          <td>{u.assigned}</td>
                          <td>{u.accepted}</td>
                          <td style={{ color: u.pending_accept > 0 ? 'var(--accent-600)' : undefined }}>{u.pending_accept}</td>
                          <td>
                            {u.accept_rate == null ? '—' : (
                              <span className="row" style={{ gap: 6, alignItems: 'center' }}>
                                <span className="bold">{u.accept_rate}%</span>
                                <span style={{ display: 'inline-block', width: 60, height: 8, borderRadius: 4, background: 'var(--surface-3, #e2e8f0)' }}>
                                  <span style={{ display: 'block', height: 8, borderRadius: 4, width: `${u.accept_rate}%`, background: u.accept_rate >= 80 ? BRAND : AGENT_COLOR }} />
                                </span>
                              </span>
                            )}
                          </td>
                          <td>{fmtMins(u.avg_accept_min, t)}</td>
                          <td>{u.replies}</td>
                          <td>{fmtMins(u.avg_first_reply_min, t)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <TableMoreHint />
                </div>
                <div className="text-xs muted" style={{ marginTop: 8 }}>
                  {t('“ဖြေကြားချက်” သည် ပထမဆုံး ဖြေကြားချက် ပို့သူအပေါ် မှတ်သည် — ပျမ်းမျှ ဖြေဆိုချိန်တွင်လည်း ထို ပထမဆုံး reply ကိုသာ တွက်သည်')}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export { fmtMins };
