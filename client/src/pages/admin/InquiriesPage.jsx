import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDateTime } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Pagination from '../../components/Pagination.jsx';
import { IconMail, IconTrash, IconEye } from '../../components/Icons.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

// Website (Customer View) မှ လာသော မေးမြန်းချက်များ — sidebar (စနစ်) အောက် /app/inquiries တွင် ပြသည်
// AdminPanel (Administration → Website မေးမြန်းချက်များ tab) ကလည်း ဤ component ကိုပင် ပြန်သုံးသည်
export function InquiriesTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState({ items: [], total: 0 });
  const [status, setStatus] = useState('');
  const [routed, setRouted] = useState('');
  const [assigned, setAssigned] = useState('');
  const [page, setPage] = useState(1);
  // 🔢 quick-view tab counts — routed_to × status (list filter နှင့် တစ်ပြိုင်နက် ပြန်ရယူ)
  const [counts, setCounts] = useState(null);
  // 👤 တာဝန်ခံ (assign) — active user စာရင်း (ဝန်ထမ်း/Admin ထံ ဖြေရှင်းရန် ခွဲဝေခြင်း)
  const [assignees, setAssignees] = useState([]);
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည်
  const { colWidths, startResize } = useColumnResize('umtk:inquiries-table-col-widths');
  // 'inquiries-changed' listener (deps မပါသော effect) မှ အသစ်ဆုံး load ကို ခေါ်နိုင်ရန် ref
  const loadRef = useRef(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page, per_page: 20 });
    if (status) params.set('status', status);
    if (routed) params.set('routed_to', routed);
    if (assigned) params.set('assigned_to', assigned);
    const res = await api.get(`/api/admin/inquiries?${params}`);
    setData(res);
  }, [page, status, routed, assigned]);
  loadRef.current = load;
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.get('/api/admin/inquiries/assignees').then((r) => setAssignees(r.items || [])).catch(() => {}); }, []);
  useEffect(() => {
    let alive = true;
    api.get('/api/admin/inquiries/counts').then((c) => { if (alive) setCounts(c); }).catch(() => {});
    // 🔔 'inquiries-changed' — ဤစာမျက်နှာမှသာမက 🔔 bell ထဲမှ ‘✅ လက်ခံပြီး’ အတည်ပြုလိုက်ချိန်လည်း
    // လွှတ်သည်။ ✅/⏳ လက်ခံအခြေအနေသည် ဇယားတွင် ပါသဖြင့် tab badge (counts) သာမက **စာရင်းကိုပါ**
    // ပြန်စစ်သည် — မဟုတ်လျှင် ဇယားတွင် ⏳ ဟု ဟောင်းနေပြီး “မလက်ခံရသေး” ဟု မှားမြင်နိုင်သည်
    const sync = () => {
      api.get('/api/admin/inquiries/counts').then((c) => setCounts(c)).catch(() => {});
      loadRef.current?.();
    };
    window.addEventListener('inquiries-changed', sync);
    return () => { alive = false; window.removeEventListener('inquiries-changed', sync); };
  }, []);

  const setStatus2 = async (i, s) => {
    try { await api.patch(`/api/admin/inquiries/${i.id}`, { status: s }); toast(t('ပြောင်းပြီးပါပြီ')); load(); window.dispatchEvent(new Event('inquiries-changed')); }
    catch (e) { toast(e.message, 'error'); }
  };
  // 👤 တာဝန်ခံ ခွဲဝေ/ပြောင်း — PATCH /inquiries/:id/assign (v ဗလာ = မခွဲရသေး အခြေသို့ ပြန်)
  const assignTo = async (i, v) => {
    try {
      await api.patch(`/api/admin/inquiries/${i.id}/assign`, { assigned_to: v || null });
      toast(t('တာဝန်ခံ ပြောင်းပြီးပါပြီ'));
      load();
      window.dispatchEvent(new Event('inquiries-changed'));
    } catch (e) { toast(e.message, 'error'); }
  };
  const del = async (i) => {
    if (!(await confirm({ title: t('ဖျက်မည်'), message: t('ဖျက်မည်လား?'), danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/admin/inquiries/${i.id}`); load(); window.dispatchEvent(new Event('inquiries-changed')); } catch (e) { toast(e.message, 'error'); }
  };

  // 🔢 quick-view tabs — (routed, status) filter စုံ တစ်နှိပ်ကူးပြောင်း · badge = အရေအတွက်
  const tabs = [
    { key: 'all', routed: '', status: '', label: t('အားလုံး'), badge: counts ? counts.total : null },
    { key: 'company-new', routed: 'company', status: 'new', label: '🏢 ' + t('Company') + ' — ' + t('အသစ်'), badge: counts?.company?.new ?? 0, highlight: true },
    { key: 'company-all', routed: 'company', status: '', label: '🏢 ' + t('Company'), badge: counts ? counts.company_total : null },
    { key: 'agent-new', routed: 'agent', status: 'new', label: '🏪 ' + t('Agent') + ' — ' + t('အသစ်'), badge: counts?.agent?.new ?? 0 },
    { key: 'agent-all', routed: 'agent', status: '', label: '🏪 ' + t('Agent'), badge: counts ? counts.agent_total : null },
  ];
  const activeKey = `${routed || 'all'}-${status || 'all'}`;

  return (
    <>
      <div className="filter-bar mb-4">
        <div className="muted text-sm">{t('Website (Customer View) မှ လာသော မေးမြန်းချက်များ')}</div>
        <div className="spacer" />
        <SearchableSelect options={[{ value: 'new', label: t('အသစ်') }, { value: 'contacted', label: t('ဆက်သွယ်ပြီး') }, { value: 'closed', label: t('ပိတ်ပြီး') }]} value={status} onChange={(v) => { setStatus(v); setPage(1); }} emptyLabel={t('အားလုံး')} placeholder={t('အခြေအနေ')} />
        <SearchableSelect options={[{ value: 'company', label: '🏢 ' + t('Company') }, { value: 'agent', label: '🏪 ' + t('Agent') }]} value={routed} onChange={(v) => { setRouted(v); setPage(1); }} emptyLabel={t('လမ်းကြောင်း အားလုံး')} placeholder={t('လမ်းကြောင်း')} />
        <SearchableSelect options={[{ value: 'unassigned', label: t('မခွဲရသေး') }, ...assignees.map((u) => ({ value: String(u.id), label: u.full_name || u.username }))]} value={assigned} onChange={(v) => { setAssigned(v); setPage(1); }} emptyLabel={t('တာဝန်ခံ အားလုံး')} placeholder={t('တာဝန်ခံ')} />
      </div>
      {/* 🔢 Quick views — အများဆုံး သုံးသော filter စုံများ (routed × status) — တစ်နှိပ်ကူးပြောင်း */}
      <div className="tabbar mb-2" role="tablist" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {tabs.map((tb) => {
          const active = activeKey === `${tb.routed || 'all'}-${tb.status || 'all'}`;
          return (
            <button
              key={tb.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`pill${active ? ' active' : ''}`}
              style={tb.highlight && !active && (counts?.company?.new ?? 0) > 0 ? { borderColor: '#f59e0b', color: '#b45309', background: 'rgba(245,158,11,0.08)' } : undefined}
              onClick={() => { setRouted(tb.routed); setStatus(tb.status); setPage(1); }}
            >
              {t(tb.label)}
              {tb.badge != null && (
                <span className="badge" style={{ marginLeft: 6, padding: '1px 7px', fontSize: 12, background: tb.highlight && !active && (counts?.company?.new ?? 0) > 0 ? '#f59e0b' : 'rgba(100,116,139,0.18)', color: tb.highlight && !active && (counts?.company?.new ?? 0) > 0 ? '#fff' : 'inherit' }}>{tb.badge}</span>
              )}
            </button>
          );
        })}
      </div>
      <div className="hint" style={{ marginBottom: 10, padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface-2, #f8fafc)' }}>
        🚦 {t('Free agent စာရင်းမှ မေးမြန်းချက် → 🏢 Company မှတဆင့် စီမံသည် (ဤစာရင်းမှ ဖြေကြားပါ) · ⭐ Paid agent စာရင်းမှ → 🏪 Agent inbox ထံ တိုက်ရိုက် ရောက်သည်')}
      </div>
      <div className="table-wrap">
        {/* Pager — ဇယား card ၏ ထိပ် (အောက်တွင်ထားလျှင် မျက်နှာပြင် အောက်သို့ ကျော်နေနိုင်) */}
        <Pagination page={page} perPage={20} total={data.total} onPage={setPage} />
        <div className="table-scroll">
          <table className="data-table">
            <ResizeCols n={9} colWidths={colWidths} />
            <thead><tr>
              <th style={{ minWidth: colWidths[0] }}>{t('အချိန်')}<ResizeHandle idx={0} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[1] }}>{t('အမည်')}<ResizeHandle idx={1} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[2] }}>{t('ဖုန်း/အီးမေးလ်')}<ResizeHandle idx={2} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[3] }}>{t('အိမ်ခြံမြေ')}<ResizeHandle idx={3} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[4] }}>{t('လမ်းကြောင်း')}<ResizeHandle idx={4} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[5] }}>👤 {t('တာဝန်ခံ')}<ResizeHandle idx={5} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[6] }}>{t('မက်ဆေ့ချ်')}<ResizeHandle idx={6} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[7] }}>{t('အခြေအနေ')}<ResizeHandle idx={7} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[8] }}><ResizeHandle idx={8} onResize={startResize} /></th>
            </tr></thead>
            <tbody>
              {data.items.map((i) => (
                <tr key={i.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(i.created_at)}</td>
                  <td className="bold"><Link to={`/app/inquiries/${i.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>{i.name}</Link></td>
                  <td className="text-sm">{i.phone || ''}{i.phone && i.email ? ' · ' : ''}{i.email}</td>
                  <td className="text-sm">{i.property_code ? `${i.property_code} ${i.property_title ? `· ${i.property_title}` : ''}` : t('(ယေဘုယျ)')}</td>
                  <td>
                    {i.routed_to === 'agent'
                      ? <span className="badge" style={{ background: 'rgba(22,163,74,0.15)', color: '#16a34a', whiteSpace: 'nowrap' }} title={t('⭐ Paid agent စာရင်းမှ — Agent inbox ထံ တိုက်ရိုက် ရောက်သည်')}>🏪 {i.owner_name || t('Agent')}</span>
                      : <span className="badge" style={{ background: 'rgba(100,116,139,0.15)', color: '#64748b', whiteSpace: 'nowrap' }} title={t('Free agent စာရင်းမှ — Company က စီမံရန်')}>🏢 {t('Company')}</span>}
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <SearchableSelect
                      options={[
                        ...(i.assigned_to ? [{ value: String(i.assigned_to), label: `👤 ${i.assigned_name || '#' + i.assigned_to}` }] : []),
                        ...assignees.filter((u) => u.id !== i.assigned_to).map((u) => ({ value: String(u.id), label: u.full_name || u.username })),
                      ]}
                      value={i.assigned_to ? String(i.assigned_to) : ''}
                      onChange={(v) => assignTo(i, v)}
                      placeholder={t('— မခွဲရသေး —')}
                      emptyLabel={t('— မခွဲရသေး —')}
                      style={{ minWidth: 120, maxWidth: 180 }}
                    />
                    {/* ✅/⏳ လက်ခံ အခြေအနေ — ခွဲထားသော်လည်း တာဝန်ခံ မလက်ခံရသေးသူများကို
                        admin က စာရင်းမှ တစ်ချက်ကြည့်ရုံဖြင့် တွေ့နိုင်ရန် (title တွင် ခွဲပေးသူ) */}
                    {i.assigned_to ? (
                      <div
                        className="text-xs muted"
                        style={{ marginTop: 2, whiteSpace: 'nowrap' }}
                        title={i.assigned_by_name ? `${t('ခွဲပေးသူ')}: ${i.assigned_by_name}` : ''}
                      >
                        {i.accepted_at ? `✅ ${t('လက်ခံပြီး')}` : `⏳ ${t('မလက်ခံရသေး')}`}
                      </div>
                    ) : null}
                  </td>
                  <td className="text-sm" style={{ maxWidth: 260 }}>{i.message}</td>
                  <td>
                    <div className="status-pills">
                      {[{ v: 'new', l: t('အသစ်') }, { v: 'contacted', l: t('ဆက်သွယ်ပြီး') }, { v: 'closed', l: t('ပိတ်ပြီး') }].map(({ v, l }) => (
                        <button key={v} className={`status-pill ${i.status === v ? 'active ' + v : ''}`} onClick={() => setStatus2(i, v)}>{l}</button>
                      ))}
                    </div>
                  </td>
                  {/* ⚠️ `.row` (display:flex) ကို <td> ပေါ် တိုက်ရိုက် မတပ်ရ — td သည် table-cell အဖြစ် မ နေတော့ဘဲ
                      အတန်း အောက်ခြေ မျဉ်း (border-bottom) သည် ဤ ကော်လံတွင် ပြတ်သွားသည် (၂၀၂၆-၁၁-၁၇ တိုင်ချက်) */}
                  <td>
                    <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                      <Link className="icon-btn" aria-label={t('အသေးစိတ်ကြည့်ရန်')} title={t('အသေးစိတ်ကြည့်ရန်')} to={`/app/inquiries/${i.id}`}><IconEye /></Link>
                      <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} title={t('ဖျက်ရန်')} onClick={() => del(i)}><IconTrash /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
        {!data.items.length && <div className="empty"><IconMail /><h3>{t('မေးမြန်းချက် မရှိသေးပါ')}</h3></div>}
      </div>
    </>
  );
}

export default function InquiriesPage() {
  const { t } = useLang();
  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('Website မေးမြန်းချက်များ')}</h1>
          <div className="muted text-sm">{t('Website (Customer View) မှ Customer များ ပို့သော မေးမြန်းချက်များ — အသစ်ဝင်လျှင် ထိပ်ဆုံး 🔔 အသိပေးချက်ဖြင့် မြင်ရသည်')}</div>
        </div>
      </div>
      <InquiriesTab />
    </div>
  );
}
