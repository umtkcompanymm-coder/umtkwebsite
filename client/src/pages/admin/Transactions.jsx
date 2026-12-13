import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate, fmtDateTime } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
// 💰 ကော်မရှင် — ပမာဏ (ယူနစ် ရွေး) + % (နှစ်လမ်းသွား တွက်ချက်) — PropertyDetail modal နှင့် တူတူ
import CommissionFields from '../../components/CommissionFields.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Modal from '../../components/Modal.jsx';
import Pagination from '../../components/Pagination.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
// 🔐 ခလုတ်များကို ခွင့်ပြုချက်အလိုက်သာ — server 403 ပြန်မည့် ခလုတ်ကို ပြမထားရ (App.jsx RequirePerm နှင့် တူ)
import { can } from '../../lib/permissions.js';
import useDraftCommit from '../../lib/useDraftCommit.js';
// 🧾 မှတ်တမ်း၏ မီဒီယာ (ဓာတ်ပုံ · ဗီဒီယို · စာချုပ်/စာရွက်စာတမ်း) — အသေးစိတ် နှင့် ထည့်/ပြင် modal နှစ်ခုလုံးတွင်
// တူတူ သုံးသည် (ဖိုင် တွဲသည့် နေရာ တစ်မျိုးတည်း — ပြဿနာ 2026-10-01)
import TransactionMediaPanel from '../../components/TransactionMediaPanel.jsx';
// 🧾 မှတ်တမ်း အသေးစိတ် modal — အိမ်ခြံမြေ အသေးစိတ် (PropertyDetail) မှ သုံးသည်။
// ⚠️ ဤဇယား (Transactions) တွင်မူ လိုင်း တစ်ခု = အိမ်ခြံမြေ တစ်ခု ဖြစ်သဖြင့် **မှတ်တမ်း
// အသေးစိတ်အစား 📜 History (မှတ်တမ်း အားလုံး · ကြည့်ရုံသာ) ကို ဖွင့်သည်** (2026-10-13)။
// 📜 History — အိမ်ခြံမြေ တစ်ခု၏ မှတ်တမ်း အားလုံး (ကြည့်ရုံသာ · စာရွက်စာတမ်း ကြည့်နိုင်) —
// ဖောက်သည် တောင်းဆိုချက် 2026-10-13 (2026-10-13 အသုံးပြုသူ တိုင်ချက်)
import PropertyTransactionHistory from '../../components/PropertyTransactionHistory.jsx';
import { fmtNum, CLIENT_TYPE_LABELS, STATUS_LABELS, KYAT_UNITS, kyatToUnit, unitToKyat } from '../../components/Labels.jsx';
import { IconSearch, IconPlus, IconTrash, IconEdit } from '../../components/Icons.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import MoneyInput from '../../components/MoneyInput.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

export default function Transactions() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const perms = user?.permissions || [];
  // 🔐 ဤစာမျက်နှာသည် transactions.view လိုသည် (route/router) — အတွင်းခလုတ်များသည် သက်ဆိုင်ရာ permission
  const canCreate = can(perms, 'transactions.create');
  const canEdit = can(perms, 'transactions.edit');
  const canDelete = can(perms, 'transactions.delete');
  const [data, setData] = useState({ items: [], total: 0 });
  const [filters, setFilters] = useState({ q: '', kind: '', status: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [properties, setProperties] = useState([]);
  const [clients, setClients] = useState([]);
  const [agents, setAgents] = useState([]);
  // 📜 History modal — `{ propertyId, summary }` (summary = ဇယားလိုင်းမှာ သိပြီးသား အချက်အလက်)
  const [history, setHistory] = useState(null);
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည်
  const { colWidths, startResize } = useColumnResize('umtk:txn-table-col-widths');

  const load = useCallback(async () => {
    // 🏠 `group=property` — အိမ်ခြံမြေ တစ်ခုကို လိုင်း တစ်ခု (မှတ်တမ်း အကြိမ်အရေအတွက် +
    // နောက်ဆုံး လုပ်ဆောင်ချက် + စာရင်းသွင်းသူ) — တူညီသည့် အိမ်ခြံမြေ၏ မှတ်တမ်းများ
    // လိုင်း များစွာ ဖြစ်နေခြင်းကို ဖယ်ရှားသည် (2026-10-13 တောင်းဆိုချက်)
    const params = new URLSearchParams({ page, per_page: 15, group: 'property' });
    for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
    const res = await api.get(`/api/transactions?${params}`);
    setData(res);
  }, [page, filters]);

  useEffect(() => { load(); }, [load]);

  const setF = (k, v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };
  // ရှာဖွေကွက် — draft + 500ms debounce (မြန်မာစာ IME မပျက်စေရန် + စာလုံးတိုင်း API မခေါ်ရန်)
  const [qDraft, setQDraft] = useDraftCommit(filters.q, (v) => setF('q', v));

  const openCreate = async () => {
    const [p, c, a] = await Promise.all([
      api.get('/api/properties?per_page=100&status=available'),
      api.get('/api/clients?per_page=200'),
      api.get('/api/agents'),
    ]);
    setProperties(p.items);
    setClients(c.items);
    setAgents((a.items || []).filter((x) => x.active));
    setEditing(null);
    setShowForm(true);
  };

  const openEdit = async (tx) => {
    const [p, c, a] = await Promise.all([
      api.get('/api/properties?per_page=100'),
      api.get('/api/clients?per_page=200'),
      api.get('/api/agents'),
    ]);
    setProperties(p.items);
    setClients(c.items);
    setAgents((a.items || []).filter((x) => x.active));
    setEditing(tx);
    setShowForm(true);
  };

  /** 📜 History — ထို အိမ်ခြံမြေ၏ ရောင်း/ငှား မှတ်တမ်း အားလုံး (ကြည့်ရုံသာ) */
  const openHistory = (tx) => setHistory({ propertyId: tx.property_id, summary: tx });

  const del = async (tx) => {
    if (!(await confirm({ title: t('မှတ်တမ်း ဖျက်မည်'), message: t('ရောင်း/ငှားမှု မှတ်တမ်း ဖျက်မည်လား?'), danger: true, okText: t('ဖျက်မည်') }))) return;
    try {
      await api.del(`/api/transactions/${tx.id}`);
      toast(t('ဖျက်ပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('ရောင်း/ငှား မှတ်တမ်း')}</h1>
          {/* 🏠 ဤဇယားသည် အိမ်ခြံမြေ တစ်ခုကို လိုင်း တစ်ခု ပြသည် — တူညီသည့် အိမ်ခြံမြေ၏
              မှတ်တမ်း အကြိမ်အရေအတွက်နှင့် နောက်ဆုံး လုပ်ဆောင်ချက်ကို တစ်လိုင်းတည်းတွင် ပြ */}
          <div className="muted text-sm">
            {t('အိမ်ခြံမြေ')} {data.total} {t('ခု')} — {t('တစ်အိမ်တည်းကို အကြိမ်များစွာ ရောင်းဝယ်မှုလည်း မှတ်တမ်းတင်နိုင်သည်')} ·
            {' '}{t('မှတ်တမ်း အကြိမ်အရေအတွက်နှင့် နောက်ဆုံး လုပ်ဆောင်ချက် အတူ ပြထားသည်')}
          </div>
        </div>
        {canCreate && <button className="btn btn-primary" onClick={openCreate}><IconPlus /> {t('မှတ်တမ်းသစ်')}</button>}
      </div>

      <div className="filter-bar mb-4">
        <div className="search-box" style={{ flex: '2 1 200px' }}>
          <IconSearch />
          <input className="input" placeholder={t('အိမ်ခြံမြေ / ဖောက်သည် / မှတ်စု ရှာရန်…')} value={qDraft} onChange={(e) => setQDraft(e.target.value)} />
        </div>
        <SearchableSelect options={[{ value: 'sale', label: t('ရောင်း') }, { value: 'rent', label: t('ငှား') }]} value={filters.kind} onChange={(v) => setF('kind', v)} emptyLabel={t('အားလုံး')} placeholder={t('အမျိုးအစား')} />
        <SearchableSelect options={[{ value: 'pending', label: t('လုပ်ဆောင်ဆဲ') }, { value: 'completed', label: t('ပြီးစီး') }, { value: 'cancelled', label: t('ပယ်ဖျက်') }]} value={filters.status} onChange={(v) => setF('status', v)} emptyLabel={t('အခြေအနေအားလုံး')} placeholder={t('အခြေအနေ')} />
        <input className="input" type="date" value={filters.from} onChange={(e) => setF('from', e.target.value)} />
        <span className="muted">→</span>
        <input className="input" type="date" value={filters.to} onChange={(e) => setF('to', e.target.value)} />
      </div>

      <div className="table-wrap">
        {/* Pager — ဇယား card ၏ ထိပ် (အောက်တွင်ထားလျှင် မျက်နှာပြင် အောက်သို့ ကျော်နေနိုင်) */}
        <Pagination page={page} perPage={15} total={data.total} onPage={setPage} />
        <div className="table-scroll">
          <table className="data-table">
            <ResizeCols n={10} colWidths={colWidths} />
            <thead>
              <tr>
                {/* 🩺 A-F-04 — အိမ်ခြံမြေ ကော်လံ ကျပ်လျှင် စာ ၄ တန်း ကွဲသဖြင့် အနည်းဆုံး ၂၂၀px ပေးသည် */}
                <th style={{ minWidth: colWidths[0] || 220 }}>{t('အိမ်ခြံမြေ')}<ResizeHandle idx={0} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[1] }}>{t('ဖောက်သည်')}<ResizeHandle idx={1} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[2] }}>{t('အကျိုးဆောင်')}<ResizeHandle idx={2} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[3] }}>{t('အမျိုးအစား')}<ResizeHandle idx={3} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[4] }}>{t('ပမာဏ')}<ResizeHandle idx={4} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[5] }}>{t('ရက်')}<ResizeHandle idx={5} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[6] }}>{t('အခြေအနေ')}<ResizeHandle idx={6} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[7] }}>{t('မှတ်တမ်း')}<ResizeHandle idx={7} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[8] }}>{t('နောက်ဆုံး လုပ်ဆောင်သူ')}<ResizeHandle idx={8} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[9] }}><ResizeHandle idx={9} onResize={startResize} /></th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((tx) => (
                <tr key={tx.id} className="clickable" onClick={() => openHistory(tx)}>
                  <td>
                    <div className="col" style={{ gap: 1 }}>
                      <span className="bold" title={tx.property_title || ''}>{tx.property_title || '—'}</span>
                      <span className="text-xs mono muted" style={{ whiteSpace: 'nowrap' }}>{tx.property_code}</span>
                    </div>
                  </td>
                  <td>
                    <div className="col" style={{ gap: 1 }}>
                      <span>{tx.client_name || '—'}</span>
                      {tx.client_phone && <span className="text-xs muted">{tx.client_phone}</span>}
                    </div>
                  </td>
                  <td>{tx.agent_name || '—'}</td>
                  <td><span className={`badge badge-${tx.kind}`}>{tx.kind === 'sale' ? t('ရောင်း') : t('ငှား')}</span></td>
                  <td className="bold" style={{ whiteSpace: 'nowrap' }}>{fmtNum(tx.price, tx.currency)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(tx.deal_date)}</td>
                  <td><span className={`badge badge-${tx.status}`}>{STATUS_LABELS[tx.status] || tx.status}</span></td>
                  {/* 🏠 မှတ်တမ်း — အကြိမ်အရေအတွက် + မီဒီယာ (ဓာတ်ပုံ/စာချုပ်) အရေအတွက် */}
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <b>{tx.txn_count ?? 1}</b> {t('ကြိမ်')}
                    {tx.media_count ? <span className="text-xs muted"> · 🗂 {tx.media_count}</span> : null}
                  </td>
                  {/* 🙋 နောက်ဆုံး လုပ်ဆောင်သူ — မည်သူ စာရင်းသွင်း/ပြင်ခဲ့သည် + အချိန် */}
                  <td>
                    <div className="col" style={{ gap: 1 }}>
                      <span>{tx.creator_name || '—'}</span>
                      {tx.created_at && <span className="text-xs muted">{fmtDateTime(tx.created_at)}</span>}
                    </div>
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="row" style={{ gap: 5, flexWrap: 'nowrap' }}>
                      {/* 📜 History — မှတ်တမ်း အားလုံး + စာရွက်စာတမ်းများ (ကြည့်ရုံသာ) */}
                      <button
                        className="btn btn-outline btn-sm"
                        title={t('မှတ်တမ်း အားလုံး ကြည့်ရန် (ကြည့်ရုံသာ · စာရွက်စာတမ်းများ ပါ)')}
                        onClick={() => openHistory(tx)}
                      >📜 {t('မှတ်တမ်း')}</button>
                      {/* ✏️/🗑 — ဤလိုင်းသည် အိမ်ခြံမြေ တစ်ခုလုံးကို ကိုယ်စားပြုသဖြင့်
                          **နောက်ဆုံး မှတ်တမ်း** ကိုသာ ရည်ညွှန်းသည် (title တွင် ရှင်းရှင်းလင်းလင်း ဆို) */}
                      {canEdit && <button className="icon-btn" aria-label={t('နောက်ဆုံး မှတ်တမ်းကို ပြင်ရန်')} title={t('နောက်ဆုံး မှတ်တမ်းကို ပြင်ရန်')} onClick={() => openEdit(tx)}><IconEdit /></button>}
                      {canDelete && <button className="icon-btn danger" aria-label={t('နောက်ဆုံး မှတ်တမ်းကို ဖျက်ရန်')} title={t('နောက်ဆုံး မှတ်တမ်းကို ဖျက်ရန်')} onClick={() => del(tx)}><IconTrash /></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
        {!data.items.length && <div className="empty">{t('မှတ်တမ်း မရှိသေးပါ')}</div>}
      </div>

      <TxFormModal open={showForm} onClose={() => setShowForm(false)} editing={editing}
        properties={properties} clients={clients} setClients={setClients} agents={agents} onSaved={() => { setShowForm(false); load(); }} onChanged={load} />

      {/* 📜 History — ကြည့်ရုံသာ (ပြင်/ဖျက် မပါ) */}
      <PropertyTransactionHistory
        open={!!history}
        propertyId={history?.propertyId}
        summary={history?.summary}
        onClose={() => setHistory(null)}
      />
    </div>
  );
}

function TxFormModal({ open, onClose, editing, properties, clients, setClients, agents, onSaved, onChanged }) {
  const { t: tr } = useLang();
  const { settings } = useSettings() || {};
  const { toast } = useToast();
  const [form, setForm] = useState({ property_id: '', client_id: '', agent_name: '', agent_phone: '', kind: 'sale', price: '', currency: 'MMK', commission: '', commission_pct: '', deal_date: new Date().toISOString().slice(0, 10), status: 'completed', notes: '' });
  const [priceUnit, setPriceUnit] = useState('lakh'); // သိန်း (lakh) / ကျပ် (kyat) — MMK အတွက် ရွေးရန်
  // ဆက်တင် money_unit (ကျပ်/သိန်း) ကို လိုက် — ဖောင်ဖွင့်ချိန် ပမာဏများ၏ ယူနစ် မူလတန်ဖိုး
  const defUnit = settings?.money_unit === 'kyat' ? 'kyat' : 'lakh';
  const [busy, setBusy] = useState(false);
  // 🧾 မီဒီယာ (ဓာတ်ပုံ · ဗီဒီယို · စာရွက်စာတမ်း) — မှတ်တမ်း သိမ်းပြီးမှ တွဲနိုင်သည်။
  // `savedId` — ဤဖောင့်ထဲမှ စ တည်ဆောက်လိုက်သည့် မှတ်တမ်း id (သိမ်းပြီးသည့်နှင့် uploader ပေါ်လာသည် —
  // "ရောင်းငှားမှု လုပ်လိုက်တုန်း ဖိုင် တွဲလို့ မရ" ပြဿနာ 2026-10-01)
  const [savedId, setSavedId] = useState(null);
  const [media, setMedia] = useState([]);
  // ပြင်ဆင်ခြင်း (ယခင် မှတ်တမ်း) သို့ အသစ် သိမ်းပြီး (savedId) — id ရှိပြီးသား
  const txId = editing ? editing.id : savedId;

  const loadMedia = useCallback(async (id) => {
    if (!id) { setMedia([]); return; }
    try { const r = await api.get(`/api/transactions/${id}`); setMedia(r.media || []); }
    catch { setMedia([]); }
  }, []);

  useEffect(() => {
    if (!open) return;
    // မှတ်တမ်းအသစ် ဖွင့်တိုင်း အဟောင်း savedId/media မကျန်စေရ
    setSavedId(null);
    setMedia([]);
    if (editing) {
      loadMedia(editing.id);
      setForm({
        property_id: editing.property_id, client_id: editing.client_id || '', kind: editing.kind, price: editing.price ?? '',
        agent_name: editing.agent_name || '', agent_phone: editing.agent_phone || '',
        currency: editing.currency, commission: editing.commission ?? '', commission_pct: editing.commission_pct ?? '',
        deal_date: (editing.deal_date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        status: editing.status, notes: editing.notes || '',
      });
      setPriceUnit(defUnit);
    } else {
      setForm({ property_id: '', client_id: '', agent_name: '', agent_phone: '', kind: 'sale', price: '', currency: 'MMK', commission: '', commission_pct: '', deal_date: new Date().toISOString().slice(0, 10), status: 'completed', notes: '' });
    }
  }, [open, editing]);

  const addClient = async (name) => {
    try {
      const res = await api.post('/api/clients', { name });
      const newClient = res.client;
      setClients((prev) => [...prev, newClient]);
      setForm((f) => ({ ...f, client_id: String(newClient.id) }));
      toast(tr('ဖောက်သည် အသစ် ထည့်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  const onPropChange = (id) => {
    const p = properties.find((x) => String(x.id) === String(id));
    setForm((f) => ({ ...f, property_id: id, price: p ? (f.kind === 'rent' ? p.rent_price ?? '' : p.price ?? '') : f.price }));
  };

  // ပမာဏ ရိုက်ထည့်ခြင်း — ရွေးထားသော ယူနစ်အလိုက် ကျပ် (DB) အဖြစ် ပြောင်းသည် (PropertyForm/ကြော်ငြာဈေး ပုံစံအတိုင်း)
  // ယူနစ် — ကျပ် · သိန်း (KYAT_UNITS — တစ်နေရာတည်း ဇယား)
  const displayPrice = (kyat, unit) => kyatToUnit(kyat, unit);
  const setPrice = (v, unit) => {
    setForm((f) => ({ ...f, price: unitToKyat(v, unit) }));
  };
  // ယူနစ် ရွေးစရာများ
  const unitOptions = KYAT_UNITS.map((u) => ({ value: u.value, label: tr(u.label) }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.property_id) { toast(tr('အိမ်ခြံမြေ ရွေးပါ'), 'warning'); return; }
    setBusy(true);
    try {
      if (txId) {
        await api.put(`/api/transactions/${txId}`, form);
        toast(tr('ပြင်ဆင်ပြီးပါပြီ'));
        onSaved();
      } else {
        // 🧾 မှတ်တမ်းသစ် — သိမ်းပြီးသည့်နှင့် ဖောင့်ကို မပိတ်ဘဲ မီဒီယာ တွဲရန် အခွင့်အရေး ပေးသည်
        // (ယခင်: ချက်ချင်း ပိတ်သဖြင့် ရောင်းငှားမှု လုပ်လိုက်တုန်း ဖိုင် တွဲလို့ မရခဲ့ပါ)
        const res = await api.post('/api/transactions', form);
        const id = res.transaction?.id || res.id;
        setSavedId(id || null);
        setMedia([]);
        toast(tr('မှတ်တမ်းသစ် ထည့်ပြီးပါပြီ — ဓာတ်ပုံ · ဗီဒီယို · စာချုပ်/စာရွက်စာတမ်း တွဲနိုင်ပါသည်'));
        onChanged?.();
      }
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? tr('မှတ်တမ်း ပြင်ဆင်ရန်') : tr('ရောင်း/ငှား မှတ်တမ်းသစ်')} size="lg"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{tr('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? tr('သိမ်းနေသည်…') : tr('သိမ်းမည်')}</button></div>}>
      <form onSubmit={submit}>
        <div className="grid grid-2">
          <div className="field"><label>{tr('အိမ်ခြံမြေ')} *</label>
            <SearchableSelect options={properties.map((p) => ({ value: String(p.id), label: `${p.code} · ${p.title}` }))} value={form.property_id} onChange={onPropChange} emptyLabel={tr('— ရွေးပါ —')} placeholder={tr('အိမ်ခြံမြေ')} />
          </div>
          <div className="field"><label>{tr('ဖောက်သည်')}</label>
            <SearchableSelect options={clients.map((c) => ({ value: String(c.id), label: `${c.name} (${CLIENT_TYPE_LABELS[c.type]})` }))} value={form.client_id} onChange={(v) => setForm({ ...form, client_id: v })} emptyLabel={tr('— ရွေးပါ —')} placeholder={tr('ဖောက်သည်')}
              addLabel={tr('➕ ဖောက်သည် အသစ်')} onAdd={addClient} />
          </div>
          <div className="field"><label>{tr('အမျိုးအစား')}</label>
            <SearchableSelect options={[{ value: 'sale', label: tr('ရောင်းချမှု') }, { value: 'rent', label: tr('ငှားရမ်းမှု') }]} value={form.kind} onChange={(v) => setForm({ ...form, kind: v })} placeholder={tr('အမျိုးအစား')} />
          </div>
          <div className="field"><label>{tr('အကျိုးဆောင်')}</label>
            <SearchableSelect options={(agents || []).map((a) => ({ value: a.name, label: a.name }))} value={form.agent_name}
              onChange={(n) => {
                const a = agents.find((x) => x.name === n);
                setForm({ ...form, agent_name: n, agent_phone: a ? a.phone || '' : '' });
              }} emptyLabel={tr('— အကျိုးဆောင် မရွေးပါ —')} placeholder={tr('အကျိုးဆောင်')} />
          </div>
          <div className="field"><label>{tr('ပမာဏ')}</label>
            {/* ယူနစ် + ငွေကြေး — ပမာဏရိုက်ကွက်နှင့် ကပ်လျက် အကျဉ်း (ကော်လံ သီးသန့် မလိုတော့ပါ) */}
            <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
              <MoneyInput style={{ flex: 1, minWidth: 0 }} value={displayPrice(form.price, form.currency === 'MMK' ? priceUnit : 'kyat')}
                onChange={(d) => setPrice(d, form.currency === 'MMK' ? priceUnit : 'kyat')}
                placeholder={form.currency === 'MMK' ? (priceUnit === 'kyat' ? tr('ဥပမာ 150000000') : tr('ဥပမာ 1500')) : tr('ဥပမာ 50000')} />
              {form.currency === 'MMK' && (
                <SearchableSelect style={{ width: 104, flex: '0 0 auto' }} options={unitOptions}
                  value={priceUnit} onChange={(v) => setPriceUnit(v)} placeholder={tr('ယူနစ်')} />
              )}
              <SearchableSelect style={{ width: 96, flex: '0 0 auto' }} options={['MMK', 'USD', 'THB', 'SGD', 'EUR', 'JPY']}
                value={form.currency} onChange={(v) => setForm({ ...form, currency: v })} placeholder={tr('ငွေကြေး')} />
            </div>
            {form.currency === 'MMK' && form.price !== '' && form.price != null && !isNaN(Number(form.price)) && (
              <div className="hint">= MMK {Number(form.price).toLocaleString()} {priceUnit === 'lakh' ? `(${(Number(form.price) / 100000).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${tr('သိန်း')})` : ''}</div>
            )}
          </div>
          <div className="field"><label>{tr('ရက်')}</label><input className="input" type="date" value={form.deal_date} onChange={(e) => setForm({ ...form, deal_date: e.target.value })} /></div>
          {/* ကော်မရှင် — ပမာဏ (ကျပ်/သိန်း ရွေး) + % (ရိုက်လျှင် ပမာဏ အလိုအလျောက် ချိန် · ပမာဏ ရိုက်လျှင် % ပြန်တွက်) */}
          <CommissionFields
            price={form.price}
            currency={form.currency}
            commission={form.commission}
            commissionPct={form.commission_pct}
            defaultUnit={defUnit}
            onChange={(patch) => setForm((f) => ({ ...f, ...patch }))} />
          <div className="field"><label>{tr('အခြေအနေ')}</label>
            <SearchableSelect options={[{ value: 'pending', label: tr('လုပ်ဆောင်ဆဲ') }, { value: 'completed', label: tr('ပြီးစီး') }, { value: 'cancelled', label: tr('ပယ်ဖျက်') }]} value={form.status} onChange={(v) => setForm({ ...form, status: v })} placeholder={tr('အခြေအနေ')} />
          </div>
        </div>
        <div className="field"><label>{tr('မှတ်စု')}</label><textarea className="textarea" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder={tr('ကြိမ်ဖန်များစွာ ရောင်းဝယ်မှုအတွက် မှတ်စုရေးပါ')} /></div>
      </form>
      {/* 🧾 မှတ်တမ်း၏ ဓာတ်ပုံ/ဗီဒီယို/စာချုပ် — မှတ်တမ်း သိမ်းပြီးသည့်နှင့် ဤနေရာတွင် တွဲနိုင်သည် */}
      <div style={{ marginTop: 16 }}>
        <TransactionMediaPanel transactionId={txId} media={media} onChanged={() => { loadMedia(txId); onChanged?.(); }} />
      </div>
    </Modal>
  );
}

