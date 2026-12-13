import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import useDraftCommit from '../../lib/useDraftCommit.js';
import { api, fmtDate, fmtDateTime, downloadWithAuth, thumbUrl, getDocUrl } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Modal from '../../components/Modal.jsx';
import Pagination from '../../components/Pagination.jsx';
import { CLIENT_TYPE_LABELS, CLIENT_STATUS_LABELS, CLIENT_STATUS_ORDER, LEAD_SOURCE_OPTIONS, TYPE_LABELS, fmtNum } from '../../components/Labels.jsx';
import { IconSearch, IconPlus, IconEdit, IconTrash, IconUsers, IconPhone, IconMail, IconDownload, IconDoc } from '../../components/Icons.jsx';
import { intlPhone } from '../../components/ChatButtons.jsx';
import ImgFallback from '../../components/ImgFallback.jsx';
import ClientAvatar from '../../components/ClientAvatar.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LangContext.jsx';

// readable မျိုးကွဲများသုံးသည် — အဖြူပေါ်တွင် စာသားဖတ်ရလွယ်ရုံသာမက badge bg အဖြစ်သုံးလျှင် အဖြူစာလုံးပါ ပိုပေါ်လွင်
export const STATUS_COLORS = { new: 'var(--accent-readable)', interested: 'var(--warning-readable)', negotiating: '#7c3aed', won: 'var(--brand)', lost: 'var(--danger)' };
const NOTE_KINDS = { note: '📝', call: '📞', whatsapp: '🟢', email: '✉️' };

const fileUrl = (m) => m?.url || (m?.kind && m?.filename ? `/uploads/${m.kind}/${m.filename}` : '');
// 🔐 F-07 — document များကို signed URL (၅ မိနစ် သက်တမ်း — login+ownership စစ်ပြီးမှ ရ) ဖြင့် ဖွင့်/ဒေါင်းလုဒ်
// (async — နှိပ်တိုင်း sign endpoint ကို ခေါ်ပြီးမှ window.open)

export default function Clients() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  // URL ?q= မှ ရှာဖွေစာသား ယူ — ဥပမာ inquiry detail မှ Client CRM link နှိပ်လျှင် ထို client ကို ရှာပြီးသား ဝင်သည်
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const [data, setData] = useState({ items: [], total: 0 });
  const [filters, setFilters] = useState({ q: searchParams.get('q') || '', type: '', status: '', lead_source: '' });
  // ရှာဖွေကွက် — IME-safe draft (မြန်မာစာ ရိုက်နေစဉ် မပြတ်စေရန် 500ms debounce commit)
  const [qDraft, setQDraft] = useDraftCommit(filters.q, (v) => setF('q', v));
  const [view, setView] = useState('list');
  const [page, setPage] = useState(1);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null);
  const [sel, setSel] = useState(() => new Set());
  const [showBulk, setShowBulk] = useState(false);
  const [dupData, setDupData] = useState(null);

  const toggleSel = (id) => setSel((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const clearSel = () => setSel(new Set());

  // Kanban (Pipeline) view တွင် အကုန်မြင်ရရန် စာမျက်နှာခွဲခြား မလုပ်ပါ (နောက်ဆုံး 200 ဦး) — list view တွင်သာ pagination သုံးသည်
  const load = useCallback(async () => {
    const params = new URLSearchParams({ page, per_page: view === 'kanban' ? 200 : 15 });
    for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
    const res = await api.get(`/api/clients?${params}`);
    setData(res);
  }, [page, filters, view]);

  useEffect(() => { load(); }, [load]);

  // NotificationsBell (🔔) မှ Follow-up နှိပ်၍ လာလျှင် — state.openClientId ရှိပါက ထို client ၏ detail modal ကို အလိုအလျောက် ဖွင့်သည်
  useEffect(() => {
    const cid = location.state?.openClientId;
    if (cid) {
      api.get(`/api/clients/${cid}`).then(setDetail).catch(() => {});
      // ပြန်လည်ဝင်ရောက်တိုင်း ပြန်မဖွင့်စေရန် state ကို ရှင်းသည်
      window.history.replaceState({}, '');
    }
  }, [location.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchView = (v) => { setView(v); setPage(1); };

  const setF = (k, v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };

  const openDetail = async (c) => {
    const res = await api.get(`/api/clients/${c.id}`);
    setDetail(res);
  };

  const del = async (c) => {
    if (!(await confirm({ title: t('Client ဖျက်မည်'), message: `Client "${c.name}" ${t('ကို ဖျက်မည်လား?\n(ဆက်စပ်နေသော မှတ်တမ်းများ ပါ ဖျက်ပါမည်)')}`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/clients/${c.id}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const exportExcel = async () => {
    try {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
      await downloadWithAuth(`/api/clients/export?${params.toString()}`, 'clients.xlsx');
      toast(t('Excel ထုတ်ယူပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  const [showEmail, setShowEmail] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [sending, setSending] = useState(false);
  const sendEmail = async () => {
    if (!emailTo.trim()) { toast(t('Email လိပ်စာ ထည့်ပါ'), 'warning'); return; }
    setSending(true);
    try {
      const body = { recipient: emailTo.trim() };
      for (const [k, v] of Object.entries(filters)) if (v) body[k] = v;
      const res = await api.post('/api/clients/email', body);
      toast(res.message || t('Email ပို့ပြီးပါပြီ'));
      setEmailTo('');
      setShowEmail(false);
    } catch (e) { toast(e.message, 'error'); }
    finally { setSending(false); }
  };

  const checkDuplicates = async () => {
    try {
      const res = await api.get('/api/clients/duplicates');
      setDupData(res);
    } catch (e) { toast(e.message, 'error'); }
  };

  // Kanban — အဆင့်အလိုက် စုထားသော ကတ်များ
  const kanban = view === 'kanban'
    ? CLIENT_STATUS_ORDER.map((st) => ({ st, items: data.items.filter((c) => (c.status || 'new') === st) }))
    : [];

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>Client CRM</h1>
          <div className="muted text-sm">{t('ဝယ်သူ၊ ရောင်းသူ၊ ငှားသူများ စီမံခန့်ခွဲရန် + Follow-up + လုပ်ငန်းစဉ် (Pipeline)')}</div>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button className="btn btn-outline" onClick={checkDuplicates} title={t('ဖုန်း/အီးမေးလ် ပွားနေသော Client ရှာရန်')}>🔍 {t('ပွားနေသူများ')}</button>
          <button className="btn btn-outline" onClick={exportExcel} title={t('Client စာရင်း Excel ထုတ်ရန်')}><IconDownload /> Excel</button>
          <button className="btn btn-outline" onClick={() => setShowEmail((v) => !v)} title={t('Client စာရင်း PDF ကို email သို့ ပို့ရန်')}><IconMail /> {t('Email ပို့ရန်')}</button>
          <button className="btn btn-outline" disabled={!sel.size} onClick={() => setShowBulk(true)} title={t('ရွေးထားသော Client များသို့ WhatsApp ပို့ရန်')}>
            🟢 Bulk WhatsApp {sel.size ? `(${sel.size})` : ''}
          </button>
          <button className="btn btn-primary" onClick={() => { setEditing(null); setShowForm(true); }}><IconPlus /> {t('Client အသစ်')}</button>
        </div>
      </div>

      {showEmail && (
        <div className="filter-bar mb-4" style={{ border: '1px dashed var(--brand)', background: 'color-mix(in srgb, var(--brand) 4%, white)' }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <IconMail />
            <input className="input" style={{ maxWidth: 340 }} type="email" placeholder="recipient@example.com" value={emailTo}
              onChange={(e) => setEmailTo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendEmail()} />
            <button className="btn btn-brand" disabled={sending} onClick={sendEmail}>
              {sending ? t('ပို့နေသည်…') : t('📧 Client စာရင်း PDF ပို့မည်')}
            </button>
          </div>
        </div>
      )}

      <div className="filter-bar mb-4">
        <div className="search-box" style={{ flex: '2 1 240px' }}>
          <IconSearch />
          <input className="input" placeholder={t('အမည်၊ ဖုန်း၊ အီးမေးလ် ရှာရန်…')} value={qDraft} onChange={(e) => setQDraft(e.target.value)} />
        </div>
        <SearchableSelect options={Object.entries(CLIENT_TYPE_LABELS).map(([k, v]) => ({ value: k, label: v }))} value={filters.type} onChange={(v) => setF('type', v)} emptyLabel={t('အမျိုးအစားအားလုံး')} placeholder={t('အမျိုးအစား')} />
        <SearchableSelect options={CLIENT_STATUS_ORDER.map((k) => ({ value: k, label: CLIENT_STATUS_LABELS[k] }))} value={filters.status} onChange={(v) => setF('status', v)} emptyLabel={t('အဆင့်အားလုံး')} placeholder={t('အဆင့်')} />
        {/* 🌐 value = code · label သာ ဘာသာပြန် */}
        <SearchableSelect options={LEAD_SOURCE_OPTIONS.map(([k, v]) => ({ value: k, label: t(v) }))} value={filters.lead_source} onChange={(v) => setF('lead_source', v)} emptyLabel={t('လာရင်းအားလုံး')} placeholder={t('လာရင်း')} />
        <div className="row" style={{ gap: 4 }}>
          <button className={`btn btn-sm${view === 'list' ? ' btn-brand' : ' btn-outline'}`} onClick={() => switchView('list')}>📋 {t('စာရင်း')}</button>
          <button className={`btn btn-sm${view === 'kanban' ? ' btn-brand' : ' btn-outline'}`} onClick={() => switchView('kanban')}>🗂️ Pipeline</button>
        </div>
      </div>

      {view === 'kanban' ? (
        <div className="kanban">
          {kanban.map(({ st, items }) => (
            <div key={st} className="kanban-col" style={{ borderTopColor: STATUS_COLORS[st] || 'var(--border)' }}>
              <div className="kanban-head" style={{ color: STATUS_COLORS[st] }}>
                {CLIENT_STATUS_LABELS[st] || st} <span className="muted">({items.length})</span>
              </div>
              <div className="col" style={{ gap: 8 }}>
                {items.map((c) => (
                  <div key={c.id} className="card card-pad kanban-card" style={{ cursor: 'pointer' }} onClick={() => openDetail(c)}>
                    <div className="row-between">
                      <div className="row" style={{ gap: 8 }}>
                        <ClientAvatar src={c.photo} name={c.name} size={44} iconSize={24} bg={STATUS_COLORS[c.status] || 'var(--brand)'} />
                        <div>
                          <div className="bold">{c.name}</div>
                          <div className="text-xs muted">{CLIENT_TYPE_LABELS[c.type]} {c.phone && `· ${c.phone}`}</div>
                        </div>
                      </div>
                    </div>
                    {(c.budget_min || c.budget_max) && (
                      <div className="text-xs muted mt-2">💰 {c.budget_min ? `${fmtNum(c.budget_min, 'MMK')}–` : '…'}{c.budget_max ? fmtNum(c.budget_max, 'MMK') : '…'}</div>
                    )}
                    <button type="button" className="btn-link text-xs" aria-label={`${t('အသေးစိတ် ကြည့်ရန်')}: ${c.name || ''}`} onClick={(e) => { e.stopPropagation(); openDetail(c); }}>{t('အသေးစိတ် ကြည့်ရန်')} →</button>
                    {c.assigned_name && <div className="text-xs muted mt-1">👤 {c.assigned_name}</div>}
                    {c.agent_name && <div className="text-xs muted mt-1">💼 {c.agent_name}</div>}
                  </div>
                ))}
                {!items.length && <div className="empty text-sm" style={{ padding: 14 }}>{t('မရှိပါ')}</div>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-auto">
            {data.items.map((c) => (
              <div key={c.id} className="card card-pad client-card" style={{ cursor: 'pointer' }} onClick={() => openDetail(c)}>
                <div className="row-between">
                  <div className="row" style={{ gap: 8 }}>
                    <input type="checkbox" checked={sel.has(c.id)} onChange={() => toggleSel(c.id)} onClick={(e) => e.stopPropagation()}
                      aria-label={`${t('အသေးစိတ် ကြည့်ရန်')}: ${c.name || ''} ${t('ရွေးရန်')}`}
              style={{ width: 16, height: 16, accentColor: 'var(--brand)', cursor: 'pointer' }} />
                    <ClientAvatar src={c.photo} name={c.name} size={44} iconSize={24} bg={STATUS_COLORS[c.status] || 'var(--brand)'} />
                  </div>
                  <div className="row" style={{ gap: 5 }} onClick={(e) => e.stopPropagation()}>
                    <button className="icon-btn" aria-label={t('ပြင်ရန်')} onClick={() => { setEditing(c); setShowForm(true); }}><IconEdit /></button>
                    <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} onClick={() => del(c)}><IconTrash /></button>
                  </div>
                </div>
                <div className="bold mt-2">{c.name}</div>
                <div className="text-sm text-2">{CLIENT_TYPE_LABELS[c.type]}</div>
                {c.phone && <div className="text-sm muted mt-1">📞 {c.phone}</div>}
                {c.email && <div className="text-sm muted">✉️ {c.email}</div>}
                <div className="row mt-2" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <span className="badge" style={{ background: STATUS_COLORS[c.status] || 'var(--brand)', color: '#fff' }}>{CLIENT_STATUS_LABELS[c.status] || '—'}</span>
                  {c.lead_source && <span className="badge badge-pending">{c.lead_source}</span>}
                </div>
                <div className="row mt-3" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <span className="badge badge-completed">{t('အရောင်းအဝယ်')} {c.transaction_count} {t('ကြိမ်')}</span>
                  {c.pending_followups > 0 && <span className="badge badge-pending">Follow-up {c.pending_followups}</span>}
                </div>
                {c.assigned_name && <div className="text-xs muted mt-2">👤 {c.assigned_name}</div>}
                {c.agent_name && <div className="text-xs muted mt-1">💼 {c.agent_name}</div>}
                <button type="button" className="btn-link text-xs" aria-label={`${t('အသေးစိတ် ကြည့်ရန်')}: ${c.name || ''}`} onClick={(e) => { e.stopPropagation(); openDetail(c); }}>{t('အသေးစိတ် ကြည့်ရန်')} →</button>
              </div>
            ))}
          </div>
          {!data.items.length && <div className="empty"><IconUsers /><h3>{t('Client မရှိသေးပါ')}</h3></div>}
          <Pagination page={page} perPage={15} total={data.total} onPage={setPage} />
        </>
      )}

      {view === 'kanban' && data.total > 200 && (
        <div className="muted text-sm mt-3">{t('Pipeline သည် နောက်ဆုံး 200 ဦးကိုသာ ပြသည် — အပြည့်အစုံ ကြည့်ရန် list view ကို သုံးပါ')}</div>
      )}

      <ClientFormModal open={showForm} onClose={() => setShowForm(false)} editing={editing}
        onSaved={() => { setShowForm(false); load(); }} />

      <ClientDetailModal detail={detail} onClose={() => setDetail(null)} onChanged={() => detail && openDetail(detail.client)} />

      <BulkWhatsAppModal open={showBulk} clients={data.items.filter((c) => sel.has(c.id))}
        onClose={() => { setShowBulk(false); clearSel(); }} />

      <DuplicatesModal open={!!dupData} data={dupData} onClose={() => setDupData(null)} />
    </div>
  );
}

function BulkWhatsAppModal({ open, clients, onClose }) {
  const { t: tr } = useLang();
  const { toast } = useToast();
  if (!open) return null;
  const withPhone = clients.filter((c) => c.phone);
  const noPhone = clients.filter((c) => !c.phone);
  const copyNumbers = async () => {
    const txt = withPhone.map((c) => intlPhone(c.phone)).join(', ');
    try { await navigator.clipboard.writeText(txt); toast(tr('နံပါတ်များ ကော်ပီပြီးပါပြီ')); }
    catch { toast(tr('ကော်ပီ၍မရပါ'), 'error'); }
  };
  return (
    <Modal open onClose={onClose} title={`🟢 Bulk WhatsApp — ${tr('Client')} ${clients.length}`} size="lg"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{tr('ပိတ်မည်')}</button>
        <button className="btn btn-outline" onClick={copyNumbers} disabled={!withPhone.length}>📋 {tr('နံပါတ်အားလုံး ကော်ပီ')}</button></div>}>
      <div className="muted text-sm mb-3" style={{ lineHeight: 1.6 }}>
        {tr('ဖုန်းနံပါတ်ရှိသော Client ဦးစီအတွက် WhatsApp message ကြိုတင်ပြင်ဆင်ထားပါသည်')} — {withPhone.length}
        {tr('ခလုတ်တစ်ခုစီ နှိပ်၍ WhatsApp တွင် ပို့ပါ (တစ်ဦးချင်း ပို့ရပါမည် — WhatsApp ၏ ကန့်သတ်ချက်ကြောင့်)')}
        {noPhone.length > 0 && <div style={{ marginTop: 6, color: 'var(--danger-readable, #dc2626)' }}>⚠️ {tr('ဖုန်းနံပါတ်မရှိသော Client')} {noPhone.length} ({tr('ဖုန်းထည့်ရန် လိုအပ်')}) — {noPhone.map((c) => c.name).join(', ')}</div>}
      </div>
      <div className="col" style={{ gap: 8, maxHeight: 380, overflow: 'auto' }}>
        {withPhone.map((c) => {
          const num = intlPhone(c.phone);
          const msg = encodeURIComponent(`မင်္ဂလာပါ ${c.name}၊ ကျွန်ုပ်တို့၏ အိမ်ခြံမြေဝန်ဆောင်မှုများအကြောင်း အသိပေးလိုပါသည်။`);
          return (
            <div key={c.id} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 9, padding: '8px 12px' }}>
              <div className="col" style={{ gap: 1 }}>
                <span className="bold text-sm">{c.name}</span>
                <span className="text-xs muted">📞 {c.phone}</span>
              </div>
              <a className="btn btn-sm btn-brand" href={`https://wa.me/${num}?text=${msg}`} target="_blank" rel="noreferrer">
                🟢 WhatsApp
              </a>
            </div>
          );
        })}
        {!withPhone.length && <div className="empty"><h3>{tr('ဖုန်းနံပါတ်ရှိသော Client မရှိပါ')}</h3></div>}
      </div>
    </Modal>
  );
}

function DuplicatesModal({ open, data, onClose }) {
  const { t: tr } = useLang();
  if (!open || !data) return null;
  const items = data.items || [];
  return (
    <Modal open onClose={onClose} title={`🔍 ${tr('ပွားနေသော Client များ')} (${items.length})`} size="lg"
      footer={<button className="btn btn-ghost" onClick={onClose}>{tr('ပိတ်မည်')}</button>}>
      <div className="muted text-sm mb-3">{tr('တူညီသော ဖုန်းနံပါတ် / အီးမေးလ် / အမည်ဖြင့် ထပ်နေသော Client များ — စာရင်းတစ်ခုတည်း ထားရန် ပြင်ဆင်ပါ')}</div>
      {!items.length && <div className="empty"><h3>{tr('ပွားနေသော Client မရှိပါ')} 🎉</h3></div>}
      <div className="col" style={{ gap: 8, maxHeight: 380, overflow: 'auto' }}>
        {items.map((c) => (
          <div key={c.id} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 9, padding: '8px 12px' }}>
            <div className="col" style={{ gap: 1 }}>
              <span className="bold text-sm">{c.name}</span>
              <span className="text-xs muted">📞 {c.phone || '—'} · ✉️ {c.email || '—'} · {CLIENT_TYPE_LABELS[c.type]}</span>
            </div>
            <a className="btn btn-sm btn-outline" href={`/app/clients?q=${encodeURIComponent(c.phone || c.email || c.name)}`}>{tr('ကြည့်ရန်')}</a>
          </div>
        ))}
      </div>
    </Modal>
  );
}

function ClientFormModal({ open, onClose, editing, onSaved }) {
  const { t: tr } = useLang();
  const { toast } = useToast();
  const [form, setForm] = useState({ name: '', phone: '', email: '', type: 'buyer', status: 'new',
    budget_min: '', budget_max: '', preferred_townships: [], preferred_types: [], lead_source: '', assigned_to: '', address: '', notes: '', tags: [], agent_name: '', agent_phone: '' });
  const [users, setUsers] = useState([]);
  const [agents, setAgents] = useState([]);
  const [townships, setTownships] = useState([]);
  const [busy, setBusy] = useState(false);
  const [townshipInput, setTownshipInput] = useState('');
  // ကိုယ်ပိုင်ပုံ (photo) — save ပြီးနောက် client_id ရမှ upload လုပ်သည်
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [existingPhoto, setExistingPhoto] = useState('');
  const photoRef = useRef(null);

  useEffect(() => {
    api.get('/api/clients/assignees').then((r) => setUsers(r.items || [])).catch(() => {});
    api.get('/api/properties/locations').then((r) => setTownships(r.townships || [])).catch(() => {});
    api.get('/api/agents').then((r) => setAgents((r.items || []).filter((a) => a.active))).catch(() => {});
  }, []);

  useEffect(() => {
    if (open) {
      setForm(editing ? {
        name: editing.name, phone: editing.phone, email: editing.email, type: editing.type, status: editing.status || 'new',
        budget_min: editing.budget_min ?? '', budget_max: editing.budget_max ?? '',
        preferred_townships: editing.preferred_townships || [], preferred_types: editing.preferred_types || [],
        lead_source: editing.lead_source || '', assigned_to: editing.assigned_to ?? '',
        address: editing.address, notes: editing.notes, tags: editing.tags || [],
        agent_name: editing.agent_name || '', agent_phone: editing.agent_phone || '',
      } : { name: '', phone: '', email: '', type: 'buyer', status: 'new',
        budget_min: '', budget_max: '', preferred_townships: [], preferred_types: [], lead_source: '', assigned_to: '', address: '', notes: '', tags: [], agent_name: '', agent_phone: '' });
      setPhotoFile(null);
      setPhotoPreview('');
      setExistingPhoto(editing?.photo || '');
    }
  }, [open, editing]);

  const pickPhoto = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setPhotoFile(f);
    setPhotoPreview(URL.createObjectURL(f));
    e.target.value = '';
  };

  // ဖျက်မည် — သိမ်းထားပြီးသား ပုံရှိလျှင် server မှပါ ဖျက်သည် (client_media row + ဖိုင်)
  const deletePhoto = async () => {
    try {
      if (editing) {
        const det = await api.get(`/api/clients/${editing.id}`);
        const ph = (det.media || []).find((m) => m.kind === 'photo');
        if (ph?.id) await api.del(`/api/clients/media/${ph.id}`);
      }
      setPhotoFile(null); setPhotoPreview(''); setExistingPhoto('');
      toast(tr('ပုံ ဖျက်ပြီးပါပြီ'));
      // server ပုံ ဖျက်ခဲ့လျှင်သာ list ကို ပြန် load — new client preview ပဲဖျက်တာဆိုရင် မလို
      if (editing) onSaved && onSaved();
    } catch (e) { toast(e.message, 'error'); }
  };

  const toggleType = (k) => setForm((f) => ({ ...f, preferred_types: f.preferred_types.includes(k) ? f.preferred_types.filter((x) => x !== k) : [...f.preferred_types, k] }));
  const addTownship = () => {
    const v = townshipInput.trim();
    if (!v) return;
    if (!form.preferred_townships.includes(v)) setForm((f) => ({ ...f, preferred_townships: [...f.preferred_townships, v] }));
    setTownshipInput('');
  };
  const removeTownship = (v) => setForm((f) => ({ ...f, preferred_townships: f.preferred_townships.filter((x) => x !== v) }));

  const submit = async () => {
    if (!form.name.trim()) { toast(tr('အမည် ထည့်ပါ'), 'warning'); return; }
    setBusy(true);
    try {
      const body = { ...form, budget_min: form.budget_min || null, budget_max: form.budget_max || null, assigned_to: form.assigned_to || null };
      let id = editing ? editing.id : null;
      if (editing) await api.put(`/api/clients/${editing.id}`, body);
      else {
        const res = await api.post('/api/clients', body);
        id = res.client?.id;
      }
      // ပုံ ရွေးထားပါက — save ပြီးမှ client_media သို့ တင်သည် (စာရင်းတွင် ချက်ချင်းမြင်ရမည်)
      if (id && photoFile) {
        try {
          const fd = new FormData();
          fd.append('files', photoFile);
          fd.append('kind', 'photo');
          await api.upload(`/api/clients/${id}/media`, fd);
        } catch (uploadErr) {
          toast(tr('Client သိမ်းပြီးပါပြီ — သို့သော် ပုံတင်ရာတွင် အမှားဖြစ်ခဲ့သည်: ') + (uploadErr.message || ''), 'warning');
        }
      }
      toast(editing ? tr('ပြင်ဆင်ပြီးပါပြီ') : tr('Client ထည့်ပြီးပါပြီ'));
      onSaved();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? tr('Client ပြင်ဆင်ရန်') : tr('Client အသစ်')} size="lg"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{tr('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit} disabled={busy}>{busy ? tr('သိမ်းနေသည်…') : tr('သိမ်းမည်')}</button></div>}>
      {/* ကိုယ်ပိုင်ပုံ — ClientAvatar ဖြင့် အကြိုကြည့် */}
      <div className="row mb-3" style={{ gap: 14, alignItems: 'center' }}>
        <ClientAvatar src={photoPreview || existingPhoto} name={form.name || 'client'} size={80} iconSize={36} />
        <div className="col" style={{ gap: 6 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => photoRef.current?.click()}>
              {photoPreview || existingPhoto ? tr('📷 ပုံပြောင်းရန်') : tr('📷 ပုံရွေးရန်')}
            </button>
            {(photoPreview || existingPhoto) && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={deletePhoto}>🗑 {tr('ဖျက်မည်')}</button>
            )}
          </div>
          <div className="text-xs muted">{tr('Client ရဲ့ ကိုယ်ပိုင်ပုံ — မထည့်ပါက အိုင်ကွန် ပြမည်')}</div>
        </div>
        <input ref={photoRef} type="file" hidden accept="image/*" onChange={pickPhoto} />
      </div>
      <div className="grid grid-2">
        <div className="field"><label>{tr('အမည်')} *</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
        <div className="field"><label>{tr('ဖုန်း')}</label><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="09-123456789" /></div>
      </div>
      <div className="grid grid-2">
        <div className="field"><label>{tr('အီးမေးလ်')}</label><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
        <div className="field"><label>{tr('အမျိုးအစား')}</label>
          <SearchableSelect options={Object.entries(CLIENT_TYPE_LABELS).map(([k, v]) => ({ value: k, label: v }))} value={form.type} onChange={(v) => setForm({ ...form, type: v })} placeholder={tr('အမျိုးအစား')} />
        </div>
      </div>
      <div className="grid grid-2">
        <div className="field"><label>{tr('လုပ်ငန်းစဉ် အဆင့်')}</label>
          <SearchableSelect options={CLIENT_STATUS_ORDER.map((k) => ({ value: k, label: CLIENT_STATUS_LABELS[k] }))} value={form.status} onChange={(v) => setForm({ ...form, status: v })} placeholder={tr('အဆင့်')} />
        </div>
        <div className="field"><label>{tr('လာရင်းအမြစ်')}</label>
          <SearchableSelect options={LEAD_SOURCE_OPTIONS.map(([k, v]) => ({ value: k, label: tr(v) }))} value={form.lead_source} onChange={(v) => setForm({ ...form, lead_source: v })} emptyLabel={tr('— ရွေးမည် —')} placeholder={tr('လာရင်း')} />
        </div>
        <div className="field"><label>{tr('အကျိုးဆောင်')}</label>
          <SearchableSelect options={agents.map((a) => ({ value: a.name, label: a.name }))} value={form.agent_name}
            onChange={(n) => {
              const a = agents.find((x) => x.name === n);
              setForm({ ...form, agent_name: n, agent_phone: a ? a.phone || '' : '' });
            }} emptyLabel={tr('— မရွေးပါ —')} placeholder={tr('အကျိုးဆောင်')} />
        </div>
      </div>

      <div className="card" style={{ background: 'var(--bg)', padding: 12, margin: '10px 0' }}>
        <div className="bold text-sm mb-2">{tr('🎯 ရှာဖွေလိုသော အိမ်ခြံမြေ ဦးစားပေးအချက်အလက်')}</div>
        <div className="grid grid-2">
          <div className="field"><label>{tr('ဈေးနှုန်း (အနိမ့်) — သိန်း')}</label><input className="input" type="number" value={form.budget_min} onChange={(e) => setForm({ ...form, budget_min: e.target.value })} placeholder={tr('ဥပမာ 1500')} /></div>
          <div className="field"><label>{tr('ဈေးနှုန်း (အမြင့်) — သိန်း')}</label><input className="input" type="number" value={form.budget_max} onChange={(e) => setForm({ ...form, budget_max: e.target.value })} placeholder={tr('ဥပမာ 3000')} /></div>
        </div>
        <div className="field mb-2"><label>{tr('နှစ်သက်သော အမျိုးအစားများ')}</label>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {Object.entries(TYPE_LABELS).map(([k, v]) => (
              <button key={k} type="button" className={`chip${form.preferred_types.includes(k) ? ' chip-active' : ''}`} onClick={() => toggleType(k)}>{v}</button>
            ))}
          </div>
        </div>
        <div className="field mb-2"><label>{tr('နှစ်သက်သော မြို့နယ်များ')}</label>
          <div className="row" style={{ gap: 4, marginBottom: 6 }}>
            <input className="input input-sm flex-1" list="client-townships" value={townshipInput}
              onChange={(e) => setTownshipInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTownship(); } }}
              placeholder={tr('မြို့နယ် ရွေး/ရိုက် ပြီး Enter')} />
            <button className="btn btn-sm btn-outline" type="button" onClick={addTownship}>{tr('ထည့်မည်')}</button>
          </div>
          <datalist id="client-townships">{townships.map((t) => <option key={t} value={t} />)}</datalist>
          {form.preferred_townships.length > 0 && (
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {form.preferred_townships.map((t) => (
                <span key={t} className="badge badge-pending" style={{ cursor: 'pointer' }} onClick={() => removeTownship(t)}>📍 {t} ✕</span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-2">
        <div className="field"><label>{tr('ပိုင်ဆိုင်သူ (တာဝန်ခံ)')}</label>
          <SearchableSelect options={users.map((u) => ({ value: String(u.id), label: u.full_name || u.username }))} value={form.assigned_to} onChange={(v) => setForm({ ...form, assigned_to: v })} emptyLabel={tr('— မသတ်မှတ်ရသေး —')} placeholder={tr('ပိုင်ဆိုင်သူ')} />
        </div>
        <div className="field"><label>Tags</label><input className="input" value={form.tags.join(', ')} onChange={(e) => setForm({ ...form, tags: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} placeholder={tr('VIP, ဈေးကြီးဝယ်သူ')} /></div>
      </div>
      <div className="field"><label>{tr('လိပ်စာ')}</label><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
      <div className="field"><label>{tr('မှတ်စု')}</label><textarea className="textarea" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
    </Modal>
  );
}

function ClientDetailModal({ detail, onClose, onChanged }) {
  const { t: tr } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const [followForm, setFollowForm] = useState({ title: '', due_date: new Date().toISOString().slice(0, 10), notes: '', assigned_to: user?.id ?? '' });
  const [noteKind, setNoteKind] = useState('note');
  const [noteText, setNoteText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [assignees, setAssignees] = useState([]);
  useEffect(() => {
    api.get('/api/clients/assignees').then((r) => setAssignees(r.items || [])).catch(() => {});
  }, []);
  if (!detail) return null;
  const c = detail.client;

  const addFollow = async () => {
    try {
      await api.post('/api/clients/follow-ups', { ...followForm, client_id: c.id });
      toast(tr('Follow-up ထည့်ပြီးပါပြီ'));
      setFollowForm({ title: '', due_date: new Date().toISOString().slice(0, 10), notes: '', assigned_to: user?.id ?? '' });
      onChanged();
    } catch (e) { toast(e.message, 'error'); }
  };

  const setFollowStatus = async (f, status) => {
    try { await api.put(`/api/clients/follow-ups/${f.id}`, { status }); onChanged(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const setStatus = async (status) => {
    try { await api.put(`/api/clients/${c.id}`, { status }); toast(tr('အဆင့် ပြောင်းပြီးပါပြီ')); onChanged(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const addNote = async () => {
    if (!noteText.trim()) { toast(tr('မှတ်တမ်း ထည့်ပါ'), 'warning'); return; }
    try {
      await api.post(`/api/clients/${c.id}/notes`, { kind: noteKind, note: noteText.trim() });
      setNoteText('');
      onChanged();
    } catch (e) { toast(e.message, 'error'); }
  };

  const delNote = async (n) => {
    if (!(await confirm({ title: tr('မှတ်တမ်း ဖျက်မည်'), message: tr('ဤမှတ်တမ်းကို ဖျက်မည်လား?'), danger: true, okText: tr('ဖျက်မည်') }))) return;
    try { await api.del(`/api/clients/notes/${n.id}`); onChanged(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const uploadFiles = async (e) => {
    const files = e.target.files;
    if (!files || !files.length) return;
    setUploading(true);
    try {
      const fd = new FormData();
      for (const f of files) fd.append('files', f);
      await api.upload(`/api/clients/${c.id}/media`, fd);
      toast(tr('ဖိုင် ထည့်ပြီးပါပြီ'));
      onChanged();
    } catch (err) { toast(err.message, 'error'); }
    finally { setUploading(false); e.target.value = ''; }
  };

  const delMedia = async (m) => {
    if (!(await confirm({ title: tr('ဖိုင် ဖျက်မည်'), message: `"${m.original_name}" ${tr('ကို ဖျက်မည်လား?')}`, danger: true, okText: tr('ဖျက်မည်') }))) return;
    try { await api.del(`/api/clients/media/${m.id}`); onChanged(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <Modal open onClose={onClose} title={tr('Client အသေးစိတ်')} size="xl">
      <div className="grid grid-stack" style={{ gridTemplateColumns: '1fr 1.5fr', gap: 18 }}>
        {/* ---- ဘယ်ဘက် — Client အချက်အလက် ---- */}
        <div className="col">
          <ClientAvatar src={detail.media?.find((m) => m.kind === 'photo')?.url} name={c.name} size={72} iconSize={32} bg={STATUS_COLORS[c.status]} />
          <h3 style={{ margin: 0 }}>{c.name}</h3>
          <span className={`badge badge-${c.type}`}>{CLIENT_TYPE_LABELS[c.type]}</span>
          <div className="row mt-2" style={{ gap: 6, flexWrap: 'wrap' }}>
            <SearchableSelect options={CLIENT_STATUS_ORDER.map((k) => ({ value: k, label: CLIENT_STATUS_LABELS[k] }))} value={c.status || 'new'} onChange={setStatus} placeholder={tr('အဆင့်')} />
            {c.lead_source && <span className="badge badge-pending">🌐 {c.lead_source}</span>}
          </div>
          {c.phone && <div className="text-sm mt-2"><IconPhone /> {c.phone}</div>}
          {c.email && <div className="text-sm"><IconMail /> {c.email}</div>}
          {c.address && <div className="text-sm muted">{c.address}</div>}
          {c.assigned_name && <div className="text-sm mt-1">👤 {tr('ပိုင်ဆိုင်သူ')}: <b>{c.assigned_name}</b></div>}
          {c.agent_name && <div className="text-sm mt-1">💼 {tr('အကျိုးဆောင်')}: <b>{c.agent_name}</b>{c.agent_phone && ` (${c.agent_phone})`}</div>}
          {(c.budget_min || c.budget_max) && (
            <div className="text-sm mt-2"><b>💰 {tr('ဈေးနှုန်း')}:</b> {c.budget_min ? fmtNum(c.budget_min, 'MMK') : '…'} – {c.budget_max ? fmtNum(c.budget_max, 'MMK') : '…'}</div>
          )}
          {(c.preferred_types || []).length > 0 && (
            <div className="text-sm mt-1"><b>🏷️ {tr('အမျိုးအစား')}:</b> {c.preferred_types.map((tp) => TYPE_LABELS[tp] || tp).join(', ')}</div>
          )}
          {(c.preferred_townships || []).length > 0 && (
            <div className="text-sm mt-1"><b>📍 {tr('မြို့နယ်')}:</b> {c.preferred_townships.join(', ')}</div>
          )}
          {c.notes && <p className="text-sm mt-2" style={{ whiteSpace: 'pre-wrap' }}>{c.notes}</p>}
          {(c.tags || []).length > 0 && <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>{(c.tags || []).map((t) => <span key={t} className="badge badge-pending" style={{ background: 'var(--bg)' }}>{t}</span>)}</div>}

          {/* ---- ဆက်သွယ်မှုမှတ်တမ်း (Communication Log) ---- */}
          <div className="card-title mt-4">💬 {tr('ဆက်သွယ်မှုမှတ်တမ်း')} ({detail.notes.length})</div>
          <div className="col" style={{ gap: 6, maxHeight: 200, overflow: 'auto' }}>
            {detail.notes.map((n) => (
              <div key={n.id} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 9, padding: '7px 10px' }}>
                <div className="col" style={{ gap: 1 }}>
                  <span className="text-sm">{NOTE_KINDS[n.kind] || '📝'} {n.note}</span>
                  <span className="text-xs muted">{n.creator_name || '—'} · {fmtDateTime(n.created_at)}</span>
                </div>
                <button className="icon-btn danger" aria-label={tr('ဖျက်')} style={{ width: 24, height: 24 }} onClick={() => delNote(n)} title={tr('ဖျက်')}><IconTrash /></button>
              </div>
            ))}
            {!detail.notes.length && <div className="text-sm muted">{tr('မှတ်တမ်း မရှိသေးပါ')}</div>}
          </div>
          <div className="row mt-2" style={{ gap: 4 }}>
            <SearchableSelect options={[{ value: 'note', label: '📝 ' + tr('မှတ်စု') }, { value: 'call', label: '📞 ' + tr('ဖုန်းခေါ်') }, { value: 'whatsapp', label: '🟢 WhatsApp' }, { value: 'email', label: '✉️ ' + tr('အီးမေးလ်') }]} value={noteKind} onChange={setNoteKind} placeholder={tr('အမျိုးအစား')} />
            <input className="input input-sm flex-1" placeholder={tr('ဖုန်းခေါ်ထားသည် / ပို့ပြီးပါပြီ…')} value={noteText} onChange={(e) => setNoteText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addNote(); }} />
            <button className="btn btn-sm btn-accent" onClick={addNote}>{tr('ထည့်မည်')}</button>
          </div>

          {/* ---- တွဲဖိုင်များ (Media) ---- */}
          <div className="card-title mt-4">📎 {tr('တွဲဖိုင်များ')} ({detail.media.length})</div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {detail.media.map((m) => (
              <div key={m.id} style={{ position: 'relative' }}>
                {m.kind === 'photo' ? (
                  <ImgFallback src={fileUrl(m)} alt={m.original_name} imgStyle={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }} fallback="📄" fallbackStyle={{ width: 64, height: 64, background: 'var(--bg)', borderRadius: 8, border: '1px solid var(--border)', fontSize: 28 }} />
                ) : (
                  <a className="row" style={{ gap: 4, border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', maxWidth: 150, fontSize: 12 }} onClick={(e) => { if (m.kind === 'document') { e.preventDefault(); getDocUrl('client_media', m.id).then((u) => u && window.open(u, '_blank')); } }} href={m.kind === 'document' ? '#' : fileUrl(m)} target="_blank" rel="noreferrer">
                    <IconDoc /> {m.original_name || m.filename}
                  </a>
                )}
                <button className="icon-btn danger" aria-label={tr('ဖျက်')} style={{ position: 'absolute', top: -6, right: -6, width: 20, height: 20, background: 'var(--bg)' }} onClick={() => delMedia(m)} title={tr('ဖျက်')}><IconTrash /></button>
              </div>
            ))}
            <label className="btn btn-sm btn-outline" style={{ cursor: 'pointer' }}>
              {uploading ? tr('တင်နေသည်…') : '➕ ' + tr('ထည့်မည်')}
              <input type="file" multiple accept="image/*,.pdf,.doc,.docx" style={{ display: 'none' }} onChange={uploadFiles} />
            </label>
          </div>
        </div>

        {/* ---- ညာဘက် — Match + မှတ်တမ်းများ ---- */}
        <div>
          {/* ကိုက်ညီသော အိမ်ခြံမြေများ */}
          <div className="card-title">🎯 {tr('ကိုက်ညီသော အိမ်ခြံမြေများ')} ({detail.matches.length})</div>
          {!detail.matches.length && <div className="text-sm muted mb-3">{tr('ဦးစားပေးအချက်အလက် မထည့်ရသေးပါ — Client ပြင်ရန် မှာ ဈေးနှုန်း/မြို့နယ်/အမျိုးအစား ထည့်ပါ')}</div>}
          <div className="col mb-4" style={{ gap: 8, maxHeight: 220, overflow: 'auto' }}>
            {detail.matches.map((m) => (
              <div key={m.id} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 9, padding: '8px 12px' }}>
                <div className="row" style={{ gap: 10 }}>
                  <ImgFallback src={thumbUrl(m.photos?.[0])} alt="" imgStyle={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 6 }} fallbackClass="avatar" fallbackStyle={{ width: 44, height: 44, background: 'var(--bg)', borderRadius: 6, fontSize: 22 }} />
                  <div className="col" style={{ gap: 1 }}>
                    <span className="bold text-sm">{m.title}</span>
                    <span className="text-xs muted">{m.code} · 📍{m.township || m.region || '—'}</span>
                  </div>
                </div>
                <div className="text-right">
                  <span className={`badge badge-${m.purpose}`}>{m.purpose === 'sale' ? tr('ရောင်း') : m.purpose === 'rent' ? tr('ငှား') : tr('နှစ်မျိုး')}</span>
                  <div className="bold text-sm mt-1">{m.purpose === 'rent' && !m.price ? `${fmtNum(m.rent_price, m.currency)}/လ` : fmtNum(m.price, m.currency)}</div>
                </div>
              </div>
            ))}
          </div>

          {/* ရောင်း/ငှားမှု မှတ်တမ်း */}
          <div className="card-title">{tr('ရောင်း/ငှားမှု မှတ်တမ်းများ')} ({detail.transactions.length})</div>
          {!detail.transactions.length && <div className="text-sm muted mb-3">{tr('မရှိသေးပါ')}</div>}
          <div className="col mb-4">
            {detail.transactions.map((t) => (
              <div key={t.id} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 9, padding: '8px 12px' }}>
                <div className="col" style={{ gap: 1 }}>
                  <span className="bold text-sm">{t.property_title}</span>
                  <span className="text-xs muted">{t.property_code} · {fmtDate(t.deal_date)}</span>
                </div>
                <div className="text-right">
                  <span className={`badge badge-${t.kind}`}>{t.kind === 'sale' ? tr('ရောင်း') : tr('ငှား')}</span>
                  <div className="bold text-sm mt-1">{fmtNum(t.price, t.currency)}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Website မေးမြန်းချက်များ */}
          {detail.inquiries.length > 0 && (
            <>
              <div className="card-title">🌐 {tr('Website မေးမြန်းချက်များ')} ({detail.inquiries.length})</div>
              <div className="col mb-4" style={{ gap: 6 }}>
                {detail.inquiries.map((i) => (
                  <div key={i.id} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 9, padding: '8px 12px' }}>
                    <div className="col" style={{ gap: 1 }}>
                      <span className="text-sm">{i.property_title || tr('အိမ်ခြံမြေ မသတ်မှတ်')} {i.property_code && <span className="muted">({i.property_code})</span>}</span>
                      <span className="text-xs muted">{fmtDateTime(i.created_at)}</span>
                    </div>
                    <span className={`badge badge-${i.status}`}>{i.status === 'new' ? tr('အသစ်') : i.status === 'contacted' ? tr('ဆက်သွယ်ပြီး') : tr('ပိတ်ပြီး')}</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Follow-up များ */}
          <div className="card-title">{tr('Follow-up များ')} ({detail.follow_ups.length})</div>
          <div className="col mb-3" style={{ maxHeight: 180, overflow: 'auto' }}>
            {detail.follow_ups.map((f) => {
              const overdue = f.status === 'pending' && f.due_date && f.due_date < new Date().toISOString().slice(0, 10);
              return (
                <div key={f.id} className="row-between" style={{ border: '1px solid var(--border)', borderRadius: 9, padding: '8px 12px' }}>
                  <div className="col" style={{ gap: 1, minWidth: 0 }}>
                    <span className="bold text-sm">{f.title}</span>
                    <span className="text-xs muted">{fmtDate(f.due_date)} {f.property_title ? `· ${f.property_title}` : ''}{f.assigned_name ? ` · 👤 ${f.assigned_name}` : ''}</span>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <span className={`badge badge-${overdue ? 'overdue' : f.status}`}>{overdue ? tr('နောက်ကျ') : f.status === 'pending' ? tr('ကျန်ရှိ') : f.status === 'done' ? tr('ပြီး') : tr('ပယ်')}</span>
                    {f.status === 'pending' && <button className="btn btn-sm btn-primary" onClick={() => setFollowStatus(f, 'done')}>{tr('ပြီးပါပြီ')}</button>}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="card" style={{ borderStyle: 'dashed', padding: 12 }}>
            <div className="bold text-sm mb-2">{tr('Follow-up အသစ်')}</div>
            <div className="row" style={{ gap: 6 }}>
              <input className="input input-sm flex-1" placeholder={tr('လုပ်ရန်…')} value={followForm.title} onChange={(e) => setFollowForm({ ...followForm, title: e.target.value })} />
              <input className="input input-sm" type="date" value={followForm.due_date} onChange={(e) => setFollowForm({ ...followForm, due_date: e.target.value })} style={{ width: 140 }} />
              <button className="btn btn-sm btn-accent" onClick={addFollow}>{tr('ထည့်မည်')}</button>
            </div>
            <div className="mt-2">
              <label className="text-xs muted">{tr('တာဝန်ယူမည့်သူ')} ({tr('မရွေးပါက မိမိကိုယ်တိုင်')})</label>
              <SearchableSelect options={assignees.map((u) => ({ value: String(u.id), label: u.full_name || u.username }))} value={followForm.assigned_to} onChange={(v) => setFollowForm({ ...followForm, assigned_to: v })} emptyLabel={`(${tr('မရွေးပါ')})`} placeholder={tr('တာဝန်ယူမည့်သူ')} />
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
