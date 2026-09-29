import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtDate, downloadDoc } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Modal from '../../components/Modal.jsx';
import Pagination from '../../components/Pagination.jsx';
import useDraftCommit from '../../lib/useDraftCommit.js';
import MediaUploader from '../../components/MediaUploader.jsx';
import { fmtNum, CLIENT_TYPE_LABELS, STATUS_LABELS, docMeta } from '../../components/Labels.jsx';
import { IconSearch, IconPlus, IconTrash, IconEdit } from '../../components/Icons.jsx';
import ImgFallback from '../../components/ImgFallback.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import MoneyInput from '../../components/MoneyInput.jsx';
import Lightbox from '../../components/Lightbox.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

const fileUrl = (m) => m?.url || (m?.kind && m?.filename ? `/uploads/${m.kind}/${m.filename}` : '');
// 🔐 F-07 — document များကို signed URL (၅ မိနစ် သက်တမ်း — login+ownership စစ်ပြီးမှ ရ) ဖြင့် ဒေါင်းလုဒ်
const docDl = (m) => downloadDoc('transaction_media', m?.id, m?.original_name);
// ကီးဘုတ် (Enter/Space) ဖြင့်လည်း gallery item ကို ဖွင့်နိုင်ရန် — အတွင်းက ခလုတ်/link များကိုမူ မသက်ရောက်စေရ
const openOnKey = (fn) => (e) => {
  if (e.target !== e.currentTarget) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};

export default function Transactions() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState({ items: [], total: 0 });
  const [filters, setFilters] = useState({ q: '', kind: '', status: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [properties, setProperties] = useState([]);
  const [clients, setClients] = useState([]);
  const [agents, setAgents] = useState([]);
  const [detail, setDetail] = useState(null); // {transaction, media}
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည်
  const { colWidths, startResize } = useColumnResize('umtk:txn-table-col-widths');

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page, per_page: 15 });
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

  const openDetail = async (tx) => {
    const res = await api.get(`/api/transactions/${tx.id}`);
    setDetail(res);
  };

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
          <div className="muted text-sm">{t('စုစုပေါင်း')} {data.total} — {t('တစ်အိမ်တည်းကို အကြိမ်များစွာ ရောင်းဝယ်မှုလည်း မှတ်တမ်းတင်နိုင်သည်')}</div>
        </div>
        <button className="btn btn-primary" onClick={openCreate}><IconPlus /> {t('မှတ်တမ်းသစ်')}</button>
      </div>

      <div className="filter-bar mb-4">
        <div className="search-box" style={{ flex: '2 1 200px' }}>
          <IconSearch />
          <input className="input" placeholder={t('အိမ်ခြံမြေ / Client / မှတ်စု ရှာရန်…')} value={qDraft} onChange={(e) => setQDraft(e.target.value)} />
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
                <th style={{ minWidth: colWidths[0] }}>{t('အိမ်ခြံမြေ')}<ResizeHandle idx={0} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[1] }}>Client<ResizeHandle idx={1} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[2] }}>{t('အကျိုးဆောင်')}<ResizeHandle idx={2} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[3] }}>{t('အမျိုးအစား')}<ResizeHandle idx={3} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[4] }}>{t('ပမာဏ')}<ResizeHandle idx={4} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[5] }}>{t('ကော်မရှင်')}<ResizeHandle idx={5} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[6] }}>{t('ရက်')}<ResizeHandle idx={6} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[7] }}>{t('အခြေအနေ')}<ResizeHandle idx={7} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[8] }}>{t('မီဒီယာ')}<ResizeHandle idx={8} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[9] }}><ResizeHandle idx={9} onResize={startResize} /></th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((tx) => (
                <tr key={tx.id} className="clickable" onClick={() => openDetail(tx)}>
                  <td>
                    <div className="col" style={{ gap: 1 }}>
                      <span className="bold">{tx.property_title || '—'}</span>
                      <span className="text-xs mono muted">{tx.property_code}</span>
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
                  <td>{fmtNum(tx.commission)}</td>
                  <td>{fmtDate(tx.deal_date)}</td>
                  <td><span className={`badge badge-${tx.status}`}>{STATUS_LABELS[tx.status] || tx.status}</span></td>
                  <td>{tx.media_count ? `${tx.media_count} ${t('ခု')}` : '—'}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="row" style={{ gap: 5 }}>
                      <button className="icon-btn" title={t('ပြင်ရန်')} onClick={() => openEdit(tx)}><IconEdit /></button>
                      <button className="icon-btn danger" title={t('ဖျက်ရန်')} onClick={() => del(tx)}><IconTrash /></button>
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
        properties={properties} clients={clients} setClients={setClients} agents={agents} onSaved={() => { setShowForm(false); load(); }} />

      <TxDetailModal detail={detail} onClose={() => setDetail(null)} onChanged={() => openDetail(detail.transaction)} />
    </div>
  );
}

function TxFormModal({ open, onClose, editing, properties, clients, setClients, agents, onSaved }) {
  const { t: tr } = useLang();
  const { toast } = useToast();
  const [form, setForm] = useState({ property_id: '', client_id: '', agent_name: '', agent_phone: '', kind: 'sale', price: '', currency: 'MMK', commission: '', commission_pct: '', deal_date: new Date().toISOString().slice(0, 10), status: 'completed', notes: '' });
  const [priceUnit, setPriceUnit] = useState('lakh'); // သိန်း (lakh) / ကျပ် (kyat) — MMK အတွက် ရွေးရန်
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        property_id: editing.property_id, client_id: editing.client_id || '', kind: editing.kind, price: editing.price ?? '',
        agent_name: editing.agent_name || '', agent_phone: editing.agent_phone || '',
        currency: editing.currency, commission: editing.commission ?? '', commission_pct: editing.commission_pct ?? '',
        deal_date: (editing.deal_date || new Date().toISOString().slice(0, 10)).slice(0, 10),
        status: editing.status, notes: editing.notes || '',
      });
      setPriceUnit('lakh');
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
      toast(tr('Client အသစ် ထည့်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  const onPropChange = (id) => {
    const p = properties.find((x) => String(x.id) === String(id));
    setForm((f) => ({ ...f, property_id: id, price: p ? (f.kind === 'rent' ? p.rent_price ?? '' : p.price ?? '') : f.price }));
  };

  // ပမာဏ ရိုက်ထည့်ခြင်း — ရွေးထားသော ယူနစ်အလိုက် ကျပ် (DB) အဖြစ် ပြောင်းသည် (PropertyForm ပုံစံအတိုင်း)
  const displayPrice = (kyat, unit) => {
    if (kyat === '' || kyat === null || kyat === undefined) return '';
    const n = Number(kyat);
    if (isNaN(n)) return '';
    return String(unit === 'lakh' ? n / 100000 : n);
  };
  const setPrice = (v, unit) => {
    const n = v === '' ? '' : parseFloat(v);
    const kyat = n === '' || isNaN(n) ? '' : unit === 'lakh' ? n * 100000 : n;
    setForm((f) => ({ ...f, price: kyat }));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!form.property_id) { toast(tr('အိမ်ခြံမြေ ရွေးပါ'), 'warning'); return; }
    setBusy(true);
    try {
      if (editing) await api.put(`/api/transactions/${editing.id}`, form);
      else await api.post('/api/transactions', form);
      toast(editing ? tr('ပြင်ဆင်ပြီးပါပြီ') : tr('မှတ်တမ်းသစ် ထည့်ပြီးပါပြီ'));
      onSaved();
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
          <div className="field"><label>Client</label>
            <SearchableSelect options={clients.map((c) => ({ value: String(c.id), label: `${c.name} (${CLIENT_TYPE_LABELS[c.type]})` }))} value={form.client_id} onChange={(v) => setForm({ ...form, client_id: v })} emptyLabel={tr('— ရွေးပါ —')} placeholder="Client"
              addLabel={tr('➕ Client အသစ်')} onAdd={addClient} />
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
            <div className="row" style={{ gap: 8 }}>
              <MoneyInput value={displayPrice(form.price, form.currency === 'MMK' ? priceUnit : 'kyat')}
                onChange={(d) => setPrice(d, form.currency === 'MMK' ? priceUnit : 'kyat')}
                placeholder={form.currency === 'MMK' ? (priceUnit === 'lakh' ? tr('ဥပမာ 1500') : tr('ဥပမာ 150000000')) : tr('ဥပမာ 50000')} />
              {form.currency === 'MMK' ? (
                <SearchableSelect style={{ width: 130 }} options={[{ value: 'lakh', label: tr('သိန်း') }, { value: 'kyat', label: tr('ကျပ်') }]}
                  value={priceUnit} onChange={(v) => setPriceUnit(v)} placeholder={tr('ယူနစ်')} />
              ) : (
                <span className="price-unit-tag">{form.currency}</span>
              )}
            </div>
            {form.currency === 'MMK' && form.price !== '' && form.price != null && !isNaN(Number(form.price)) && (
              <div className="hint">= MMK {Number(form.price).toLocaleString()} {priceUnit === 'lakh' ? `(${(Number(form.price) / 100000).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${tr('သိန်း')})` : ''}</div>
            )}
          </div>
          <div className="field"><label>{tr('ငွေကြေး')}</label>
            <SearchableSelect options={['MMK', 'USD', 'THB', 'SGD', 'EUR', 'JPY']} value={form.currency} onChange={(v) => setForm({ ...form, currency: v })} placeholder={tr('ငွေကြေး')} />
          </div>
          <div className="field"><label>{tr('ရက်')}</label><input className="input" type="date" value={form.deal_date} onChange={(e) => setForm({ ...form, deal_date: e.target.value })} /></div>
          <div className="field"><label>{tr('ကော်မရှင်')}</label><MoneyInput value={form.commission} onChange={(d) => setForm((f) => ({ ...f, commission: d }))} /></div>
          <div className="field"><label>{tr('ကော်မရှင် %')}</label><input className="input" type="number" value={form.commission_pct} onChange={(e) => setForm({ ...form, commission_pct: e.target.value })} /></div>
          <div className="field"><label>{tr('အခြေအနေ')}</label>
            <SearchableSelect options={[{ value: 'pending', label: tr('လုပ်ဆောင်ဆဲ') }, { value: 'completed', label: tr('ပြီးစီး') }, { value: 'cancelled', label: tr('ပယ်ဖျက်') }]} value={form.status} onChange={(v) => setForm({ ...form, status: v })} placeholder={tr('အခြေအနေ')} />
          </div>
        </div>
        <div className="field"><label>{tr('မှတ်စု')}</label><textarea className="textarea" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder={tr('ကြိမ်ဖန်များစွာ ရောင်းဝယ်မှုအတွက် မှတ်စုရေးပါ')} /></div>
      </form>
    </Modal>
  );
}

function TxDetailModal({ detail, onClose, onChanged }) {
  const { t: tr } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [lbIndex, setLbIndex] = useState(null);
  // မှတ်တမ်းတစ်ခုမှ တစ်ခုသို့ ပြောင်းသည့်အခါ ပိတ်ထားသော lightbox index များ မကပ်ကျန်စေရန်
  useEffect(() => { setLbIndex(null); }, [detail?.transaction?.id]);
  if (!detail) return null;
  const t = detail.transaction;
  const photos = detail.media.filter((m) => m.kind === 'photo');
  const videos = detail.media.filter((m) => m.kind === 'video');
  const docs = detail.media.filter((m) => m.kind === 'document');
  const mediaItems = [...photos, ...videos, ...docs];

  const delMedia = async (m) => {
    if (!(await confirm({ title: tr('ဖျက်မည်'), message: tr('ဖျက်မည်လား?'), danger: true, okText: tr('ဖျက်မည်') }))) return;
    try { await api.del(`/api/media/transaction-media/${m.id}`); toast(tr('ဖျက်ပြီးပါပြီ')); onChanged(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <Modal open onClose={onClose} title={`${t.property_code} — ${t.kind === 'sale' ? tr('ရောင်းချမှု') : tr('ငှားရမ်းမှု')}`} size="lg">
      <div className="spec-grid mb-4">
        <div className="spec-item"><div className="k">{tr('အိမ်ခြံမြေ')}</div><div className="v" style={{ fontSize: 13 }}>{t.property_title}</div></div>
        <div className="spec-item"><div className="k">Client</div><div className="v">{t.client_name || '—'}</div></div>
        <div className="spec-item"><div className="k">{tr('အကျိုးဆောင်')}</div><div className="v">{t.agent_name || '—'}{t.agent_phone && <div className="text-xs muted">{t.agent_phone}</div>}</div></div>
        <div className="spec-item"><div className="k">{tr('ပမာဏ')}</div><div className="v">{fmtNum(t.price, t.currency)}</div></div>
        <div className="spec-item"><div className="k">{tr('ကော်မရှင်')}</div><div className="v">{fmtNum(t.commission)}</div></div>
        <div className="spec-item"><div className="k">{tr('ရက်')}</div><div className="v">{fmtDate(t.deal_date)}</div></div>
        <div className="spec-item"><div className="k">{tr('အခြေအနေ')}</div><div className="v"><span className={`badge badge-${t.status}`}>{STATUS_LABELS[t.status]}</span></div></div>
      </div>
      {t.notes && <p className="mb-4 text-sm">{t.notes}</p>}

      <div className="card card-pad mb-4">
        <div className="card-title">{tr('ရောင်း/ငှားမှု မီဒီယာ (ဓာတ်ပုံ၊ ဗီဒီယို၊ စာချုပ်/စာရွက်စာတမ်း)')}</div>
        <MediaUploader url={`/api/media/transaction/${t.id}`} onUploaded={onChanged} />
      </div>

      {(photos.length > 0) && <div className="gallery mb-4">{photos.map((m, k) => (          <div key={m.id} role="button" tabIndex={0} className="gallery-item" onClick={() => setLbIndex(k)} onKeyDown={openOnKey(() => setLbIndex(k))} aria-label={m.original_name || `${tr('ဓာတ်ပုံ')} ${k + 1}`}>
          <ImgFallback src={fileUrl(m)} alt="" fallbackClass="gallery-item-fb" />
          <span className="g-zoom" title={tr('ချဲ့ကြည့်ရန်')}>🔍</span>
          <div className="g-overlay"><button className="del" onClick={(e) => { e.stopPropagation(); delMedia(m); }}>🗑</button></div>
        </div>
      ))}</div>}
      {(videos.length > 0) && <div className="gallery mb-4">{videos.map((m, k) => (
        <div key={m.id} role="button" tabIndex={0} className="gallery-item gallery-item-video" onClick={() => setLbIndex(photos.length + k)} onKeyDown={openOnKey(() => setLbIndex(photos.length + k))} aria-label={m.original_name || tr('ဗီဒီယို')}>
          <video src={fileUrl(m)} muted preload="metadata" className="gallery-video-thumb" />
          <span className="g-video"><i>▶</i></span>
          <div className="g-overlay"><button className="del" onClick={(e) => { e.stopPropagation(); delMedia(m); }}>🗑</button></div>
        </div>
      ))}</div>}
      {docs.length > 0 && <div className="doc-list mb-4">{docs.map((m, k) => {
        const dm = docMeta(m.original_name);
        return (
          <div key={m.id} role="button" tabIndex={0} className="doc-item" onClick={() => setLbIndex(photos.length + videos.length + k)} onKeyDown={openOnKey(() => setLbIndex(photos.length + videos.length + k))} aria-label={m.original_name}>
            <span className="doc-ic" style={{ background: dm.color + '1a', color: dm.color }}>{dm.icon}</span>
            <div className="flex-1" style={{ minWidth: 0 }}>
              <div className="text-sm bold ellipsis">{m.original_name}</div>
              <div className="text-xs muted">{dm.ext.toUpperCase()} {tr('ဖိုင်')}</div>
            </div>
            <span className="g-zoom small" title={tr('ကြည့်ရန်')}>👁</span>
            <button className="doc-dl" title={tr('ဒေါင်းလုဒ်')} onClick={(e) => { e.stopPropagation(); docDl(m); }}>⬇</button>
            <button className="icon-btn danger" title={tr('ဖျက်ရန်')} onClick={(e) => { e.stopPropagation(); delMedia(m); }}>🗑</button>
          </div>
        );
      })}</div>}
      {lbIndex !== null && mediaItems.length > 0 && (
        <Lightbox items={mediaItems} index={lbIndex} onClose={() => setLbIndex(null)} />
      )}
    </Modal>
  );
}
