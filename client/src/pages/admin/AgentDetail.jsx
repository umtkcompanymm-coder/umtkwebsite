import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, fmtDate } from '../../api.js';
import Skeleton from '../../components/Skeleton.jsx';
import AgentAvatar from '../../components/AgentAvatar.jsx';
import AgentTabs from '../../components/AgentTabs.jsx';
import { TYPE_LABELS, PURPOSE_LABELS, STATUS_LABELS, CLIENT_TYPE_LABELS, CLIENT_STATUS_LABELS, priceText, fmtNum } from '../../components/Labels.jsx';
import { STATUS_COLORS } from './Clients.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { IconPhone, IconHome, IconChart, IconGlobe, IconUsers } from '../../components/Icons.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

// ⭐ အကျိုးဆောင် အဆင့်သတ်မှတ်ချက် — About မှာ ပြထားသော ချီးကျူးစာများကို ဤအကျိုးဆောင်နှင့် ချိတ်ထားသည်
function AgentRating({ agentId }) {
  const { t } = useLang();
  const [items, setItems] = useState(null);
  useEffect(() => {
    api.get(`/api/public/testimonials?agent_id=${agentId}`).then((r) => setItems(r.items || [])).catch(() => setItems([]));
  }, [agentId]);
  if (!items) return null;
  const avg = items.length ? Math.round((items.reduce((s, x) => s + Number(x.rating || 5), 0) / items.length) * 10) / 10 : 0;
  return (
    <div className="mt-3" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
      <div className="text-sm bold" style={{ marginBottom: 6 }}>
        ⭐ {t('အဆင့်သတ်မှတ်ချက်')}{items.length ? ` — ${avg}/5 (${items.length})` : ''}
      </div>
      {items.length === 0 ? (
        <div className="text-sm muted">{t('ချီးကျူးစာ မရှိသေးပါ')}</div>
      ) : (
        <div className="col" style={{ gap: 6 }}>
          {items.slice(0, 5).map((it) => (
            <div key={it.id} className="text-sm" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px' }}>
              <b>{it.name}</b>{it.role ? <span className="muted"> · {it.role}</span> : null} <span style={{ color: '#d97706' }}>{'★'.repeat(Number(it.rating || 5))}</span>
              <div className="muted text-xs" style={{ marginTop: 2 }}>{it.content}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// အကျိုးဆောင်တစ်ဦးချင်း၏ အသေးစိတ် — သူ့ရဲ့ အိမ်ခြံမြေများ + ရောင်း/ငှားမှတ်တမ်းများ + ကြော်ငြာမှတ်တမ်းများ စုပြ
export default function AgentDetail() {
  const { t } = useLang();
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // 🩺 A-F-02 — 404 ကို အင်္ဂလိပ်စာ "Agent not found" အစား မြန်မာစာ + ပြန် လင့် ပြရန်
  const [errStatus, setErrStatus] = useState(0);
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည် (ကဏ္ဍတစ်ခုစီ သီးခြား)
  const rProps = useColumnResize('umtk:agentdetail-props');
  const rTxn = useColumnResize('umtk:agentdetail-txn');
  const rClients = useColumnResize('umtk:agentdetail-clients');
  const rAds = useColumnResize('umtk:agentdetail-ads');

  useEffect(() => {
    setLoading(true);
    setError('');
    api.get(`/api/agents/${id}/detail`).then((r) => setData(r)).catch((e) => { setError(e.message); setErrStatus(e.status || 0); }).finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div><Skeleton h={140} r={16} /><Skeleton h={260} r={16} style={{ marginTop: 16 }} /></div>;
  if (error && errStatus !== 404) return <div className="empty">{error}</div>;
  if (error || !data) {
    return (
      <div className="empty" role="alert">
        <div style={{ fontSize: 40, marginBottom: 8 }}>🔍</div>
        <h2 style={{ marginBottom: 6 }}>{t('ဤအကျိုးဆောင် မတွေ့ပါ')}</h2>
        <p className="text-sm muted" style={{ marginBottom: 16 }}>
          {t('ဖျက်ပြီး ဖြစ်နိုင်သည် (သို့) လင့် မှားနေသည်။')}
        </p>
        <Link to="/app/agents" className="btn btn-primary">← {t('အကျိုးဆောင် စာရင်းသို့ ပြန်')}</Link>
      </div>
    );
  }

  const { agent, properties, transactions, ads, clients, counts } = data;
  const c = counts || { property_count: properties.length, transaction_count: transactions.length, ad_count: ads.length, client_count: (clients || []).length };

  return (
    <div>
      <AgentTabs />

      <div className="card card-pad mb-4">
        <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
          <AgentAvatar name={agent.name} size={64} src={agent.avatar} />
          <div className="flex-1" style={{ minWidth: 200 }}>
            <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <h1 style={{ marginBottom: 0, fontSize: 22 }}>{agent.name}</h1>
              <span className={`badge ${agent.active ? 'badge-active' : 'badge-inactive'}`}>{agent.active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}</span>
            </div>
            {agent.phone && (
              <a className="text-sm row" style={{ gap: 6, color: 'var(--brand-600)', textDecoration: 'none', marginTop: 4 }} href={`tel:${agent.phone}`}>
                <IconPhone /> {agent.phone}
              </a>
            )}
            {agent.note && <p className="text-sm muted" style={{ marginTop: 6 }}>{agent.note}</p>}
          </div>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <StatChip icon={<IconHome />} label={t('အိမ်ခြံမြေ')} value={c.property_count} />
            <StatChip icon={<IconChart />} label={t('ရောင်း/ငှား')} value={c.transaction_count} />
            <StatChip icon={<IconGlobe />} label={t('ကြော်ငြာ')} value={c.ad_count} />
            <StatChip icon={<IconUsers />} label="Client" value={c.client_count} />
          </div>
        </div>
        <AgentRating agentId={agent.id} />
      </div>

      {/* အိမ်ခြံမြေစာရင်းများ */}
      <div className="card mb-4">
        <div className="card-title" style={{ padding: '14px 16px 0' }}>{t('အိမ်ခြံမြေစာရင်းများ')} ({c.property_count})</div>
        <div className="table-scroll">
          <table className="data-table">
            <ResizeCols n={6} colWidths={rProps.colWidths} />
            <thead><tr>
              <th style={{ minWidth: rProps.colWidths[0] }}>{t('စာရင်း')}<ResizeHandle idx={0} onResize={rProps.startResize} /></th>
              <th style={{ minWidth: rProps.colWidths[1] }}>{t('အမျိုးအစား')}<ResizeHandle idx={1} onResize={rProps.startResize} /></th>
              <th style={{ minWidth: rProps.colWidths[2] }}>{t('ရည်ရွယ်ချက်')}<ResizeHandle idx={2} onResize={rProps.startResize} /></th>
              <th style={{ minWidth: rProps.colWidths[3] }}>{t('ဈေး')}<ResizeHandle idx={3} onResize={rProps.startResize} /></th>
              <th style={{ minWidth: rProps.colWidths[4] }}>{t('မြို့နယ်')}<ResizeHandle idx={4} onResize={rProps.startResize} /></th>
              <th style={{ minWidth: rProps.colWidths[5] }}>{t('အခြေအနေ')}<ResizeHandle idx={5} onResize={rProps.startResize} /></th>
            </tr></thead>
            <tbody>
              {properties.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link to={`/app/properties/${p.id}`} className="bold" style={{ color: 'var(--brand-600)', textDecoration: 'none' }}>
                      {p.title || p.code}
                    </Link>
                    {p.code && <div className="text-xs mono muted">{p.code}</div>}
                  </td>
                  <td><span className={`badge badge-${p.type}`}>{TYPE_LABELS[p.type] || p.type}</span></td>
                  <td><span className={`badge badge-${p.purpose || 'sale'}`}>{PURPOSE_LABELS[p.purpose] || t('ရောင်းရန်')}</span></td>
                  <td className="bold" style={{ whiteSpace: 'nowrap' }}>{priceText(p)}</td>
                  <td>{p.township || '—'}</td>
                  <td><span className={`badge badge-${p.status}`}>{p.status === 'available' ? (PURPOSE_LABELS[p.purpose] || STATUS_LABELS[p.status]) : (STATUS_LABELS[p.status] || p.status)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
        {!properties.length && <div className="empty">{t('အိမ်ခြံမြေစာရင်း မရှိသေးပါ')}</div>}
      </div>

      {/* ရောင်း/ငှား မှတ်တမ်းများ */}
      <div className="card mb-4">
        <div className="card-title" style={{ padding: '14px 16px 0' }}>{t('ရောင်း/ငှား မှတ်တမ်းများ')} ({c.transaction_count})</div>
        <div className="table-scroll">
          <table className="data-table">
            <ResizeCols n={7} colWidths={rTxn.colWidths} />
            <thead><tr>
              <th style={{ minWidth: rTxn.colWidths[0] }}>{t('အိမ်ခြံမြေ')}<ResizeHandle idx={0} onResize={rTxn.startResize} /></th>
              <th style={{ minWidth: rTxn.colWidths[1] }}>Client<ResizeHandle idx={1} onResize={rTxn.startResize} /></th>
              <th style={{ minWidth: rTxn.colWidths[2] }}>{t('အမျိုးအစား')}<ResizeHandle idx={2} onResize={rTxn.startResize} /></th>
              <th style={{ minWidth: rTxn.colWidths[3] }}>{t('ပမာဏ')}<ResizeHandle idx={3} onResize={rTxn.startResize} /></th>
              <th style={{ minWidth: rTxn.colWidths[4] }}>{t('ကော်မရှင်')}<ResizeHandle idx={4} onResize={rTxn.startResize} /></th>
              <th style={{ minWidth: rTxn.colWidths[5] }}>{t('ရက်')}<ResizeHandle idx={5} onResize={rTxn.startResize} /></th>
              <th style={{ minWidth: rTxn.colWidths[6] }}>{t('အခြေအနေ')}<ResizeHandle idx={6} onResize={rTxn.startResize} /></th>
            </tr></thead>
            <tbody>
              {transactions.map((tr) => (
                <tr key={tr.id}>
                  <td>
                    <Link to={`/app/transactions`} className="bold" style={{ color: 'var(--brand-600)', textDecoration: 'none' }}>{tr.property_title || '—'}</Link>
                    {tr.property_code && <div className="text-xs mono muted">{tr.property_code}</div>}
                  </td>
                  <td>{tr.client_name || '—'}</td>
                  <td><span className={`badge badge-${tr.kind}`}>{tr.kind === 'sale' ? t('ရောင်း') : t('ငှား')}</span></td>
                  <td className="bold" style={{ whiteSpace: 'nowrap' }}>{fmtNum(tr.price, tr.currency)}</td>
                  <td>{fmtNum(tr.commission, tr.currency)}</td>
                  <td>{fmtDate(tr.deal_date)}</td>
                  <td><span className={`badge badge-${tr.status}`}>{STATUS_LABELS[tr.status] || tr.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
        {!transactions.length && <div className="empty">{t('ရောင်း/ငှား မှတ်တမ်း မရှိသေးပါ — ရောင်း/ငှား မှတ်တမ်း ထဲတွင် အကျိုးဆောင် ရွေး၍ မှတ်တမ်းတင်နိုင်သည်')}</div>}
      </div>

      {/* Client CRM — ဤအကျိုးဆောင်က ကိုင်တွယ်နေသော clients */}
      <div className="card mb-4">
        <div className="card-title" style={{ padding: '14px 16px 0' }}>Client CRM ({c.client_count})</div>
        <div className="table-scroll">
          <table className="data-table">
            <ResizeCols n={5} colWidths={rClients.colWidths} />
            <thead><tr>
              <th style={{ minWidth: rClients.colWidths[0] }}>{t('အမည်')}<ResizeHandle idx={0} onResize={rClients.startResize} /></th>
              <th style={{ minWidth: rClients.colWidths[1] }}>{t('ဖုန်း')}<ResizeHandle idx={1} onResize={rClients.startResize} /></th>
              <th style={{ minWidth: rClients.colWidths[2] }}>{t('အမျိုးအစား')}<ResizeHandle idx={2} onResize={rClients.startResize} /></th>
              <th style={{ minWidth: rClients.colWidths[3] }}>{t('အဆင့်')}<ResizeHandle idx={3} onResize={rClients.startResize} /></th>
              <th style={{ minWidth: rClients.colWidths[4] }}>{t('ဈေးနှုန်း')}<ResizeHandle idx={4} onResize={rClients.startResize} /></th>
            </tr></thead>
            <tbody>
              {(clients || []).map((cl) => (
                <tr key={cl.id}>
                  <td className="bold">{cl.name}</td>
                  <td>{cl.phone || '—'}</td>
                  <td><span className={`badge badge-${cl.type}`}>{CLIENT_TYPE_LABELS[cl.type] || cl.type}</span></td>
                  <td>
                    <span className="badge" style={{ background: STATUS_COLORS[cl.status] || 'var(--brand)', color: '#fff' }}>{CLIENT_STATUS_LABELS[cl.status] || cl.status}</span>
                  </td>
                  <td className="bold" style={{ whiteSpace: 'nowrap' }}>
                    {cl.budget_min ? `${fmtNum(cl.budget_min, 'MMK')}–` : '…'}{cl.budget_max ? fmtNum(cl.budget_max, 'MMK') : '…'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
        {!clients?.length && <div className="empty">{t('Client မရှိသေးပါ — Client CRM ထဲတွင် အကျိုးဆောင် ရွေး၍ ချိတ်နိုင်သည်')}</div>}
      </div>

      {/* ကြော်ငြာမှတ်တမ်းများ */}
      <div className="card">
        <div className="card-title" style={{ padding: '14px 16px 0' }}>{t('ကြော်ငြာမှတ်တမ်းများ')} ({c.ad_count})</div>
        <div className="table-scroll">
          <table className="data-table">
            <ResizeCols n={6} colWidths={rAds.colWidths} />
            <thead><tr>
              <th style={{ minWidth: rAds.colWidths[0] }}>{t('အိမ်ခြံမြေ')}<ResizeHandle idx={0} onResize={rAds.startResize} /></th>
              <th style={{ minWidth: rAds.colWidths[1] }}>Website<ResizeHandle idx={1} onResize={rAds.startResize} /></th>
              <th style={{ minWidth: rAds.colWidths[2] }}>{t('ကြော်ငြာ ID')}<ResizeHandle idx={2} onResize={rAds.startResize} /></th>
              <th style={{ minWidth: rAds.colWidths[3] }}>{t('ဈေး')}<ResizeHandle idx={3} onResize={rAds.startResize} /></th>
              <th style={{ minWidth: rAds.colWidths[4] }}>{t('ရက်')}<ResizeHandle idx={4} onResize={rAds.startResize} /></th>
              <th style={{ minWidth: rAds.colWidths[5] }}>{t('အခြေအနေ')}<ResizeHandle idx={5} onResize={rAds.startResize} /></th>
            </tr></thead>
            <tbody>
              {ads.map((ad) => (
                <tr key={ad.id}>
                  <td>
                    <Link to={`/app/properties/${ad.property_id}`} className="bold" style={{ color: 'var(--brand-600)', textDecoration: 'none' }}>{ad.property_title || '—'}</Link>
                    {ad.property_code && <div className="text-xs mono muted">{ad.property_code}</div>}
                  </td>
                  <td>{ad.ad_website || '—'}</td>
                  <td className="mono text-sm">{ad.ad_id || '—'}</td>
                  <td className="bold" style={{ whiteSpace: 'nowrap' }}>{fmtNum(ad.price, ad.currency)}</td>
                  <td>{fmtDate(ad.ad_date)}</td>
                  <td><span className={`badge badge-${ad.status === 'active' ? 'available' : 'withdrawn'}`}>{ad.status === 'active' ? t('တက်နေ') : ad.status === 'superseded' ? t('အစားထိုးပြီး') : t('ဖျောက်ပြီး')}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
        {!ads.length && <div className="empty">{t('ကြော်ငြာမှတ်တမ်း မရှိသေးပါ')}</div>}
      </div>
    </div>
  );
}

function StatChip({ icon, label, value }) {
  return (
    <div className="card card-pad" style={{ minWidth: 110, textAlign: 'center' }}>
      <div className="bold" style={{ fontSize: 20, color: 'var(--brand-600)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        {icon} {value}
      </div>
      <div className="text-xs muted" style={{ marginTop: 2 }}>{label}</div>
    </div>
  );
}
