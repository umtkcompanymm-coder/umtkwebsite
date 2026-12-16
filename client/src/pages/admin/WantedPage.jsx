import { useCallback, useEffect, useState } from 'react';
import { api, downloadWithAuth, fmtDateTime, fmtMoney } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Pagination from '../../components/Pagination.jsx';
import Modal from '../../components/Modal.jsx';
import { TYPE_LABELS } from '../../components/Labels.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { IconWanted, IconTrash, IconEye, IconDownload, IconMail, IconX } from '../../components/Icons.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

const STATUS_OPTS = [
  { v: 'new', l: 'အသစ်' }, { v: 'contacted', l: 'ဆက်သွယ်ပြီး' }, { v: 'closed', l: 'ပိတ်ပြီး' },
];

// Website (Customer View) မှ Buyer များ တင်သော ဝယ်လိုသည့် စာရင်းများ — agent များ ကြည့်၍
// ကိုက်ညီသော စာရင်း (matched_property_id) ချိတ် · status ပြောင်း · ဆက်သွယ်နိုင်
export default function WantedPage() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [data, setData] = useState({ items: [], total: 0 });
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [view, setView] = useState(null); // detail modal အတွက် ရွေးထားသော စာရင်း
  const [props, setProps] = useState([]); // ကိုက်ညီရန် ရွေးနိုင်သော အိမ်ခြံမြေ စာရင်း
  const [mail, setMail] = useState(null); // ✉️ mail ပို့ရန် မော်ဂျူး — { wanted, subject, message, to }
  const [mailSending, setMailSending] = useState(false);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page, per_page: 20 });
    if (status) params.set('status', status);
    const res = await api.get(`/api/admin/wanted?${params}`);
    setData(res);
  }, [page, status]);
  useEffect(() => { load(); }, [load]);

  // Match dropdown အတွက် — ရောင်းရန်/ငှားရန် ရှိနေသော စာရင်းများ (active)
  const loadProps = useCallback(async () => {
    try {
      const res = await api.get('/api/properties?per_page=200&status=available');
      setProps(res.items || []);
    } catch { setProps([]); }
  }, []);
  useEffect(() => { loadProps(); }, [loadProps]);

  const setStatus2 = async (i, s) => {
    try { await api.patch(`/api/admin/wanted/${i.id}`, { status: s }); toast(t('ပြောင်းပြီးပါပြီ')); load(); window.dispatchEvent(new Event('wanted-changed')); }
    catch (e) { toast(e.message, 'error'); }
  };

  // တွဲထားသော စာရင်း ids — server က `matched_properties` (array) နှင့် legacy `matched_property_id` ကို ပေးသည်
  const matchedIdsOf = (w) => {
    if (Array.isArray(w?.matched_properties) && w.matched_properties.length) return w.matched_properties.map((p) => p.id);
    return w?.matched_property_id ? [w.matched_property_id] : [];
  };
  // တွဲထားသော စာရင်းများ ပြောင်းလျှင် — patch (matched_properties) + local state update (reload မလို)
  const applyMatches = (w, ids) => {
    setView((x) => (x && x.id === w.id ? { ...x, matched_property_id: ids[0] || null, matched_properties: props.filter((p) => ids.includes(p.id)) } : x));
    setData((d) => ({ ...d, items: d.items.map((it) => (it.id === w.id ? { ...it, matched_property_id: ids[0] || null, matched_properties: props.filter((p) => ids.includes(p.id)) } : it)) }));
  };
  const toggleMatch = async (w, pid) => {
    const cur = matchedIdsOf(view && view.id === w.id ? view : w);
    const ids = cur.includes(pid) ? cur.filter((x) => x !== pid) : [...cur, pid];
    try {
      await api.patch(`/api/admin/wanted/${w.id}`, { matched_properties: ids });
      applyMatches(w, ids);
      window.dispatchEvent(new Event('wanted-changed'));
    } catch (e) { toast(e.message, 'error'); }
  };
  const removeMatch = async (w, pid) => {
    const cur = matchedIdsOf(view && view.id === w.id ? view : w);
    const ids = cur.filter((x) => x !== pid);
    try {
      await api.patch(`/api/admin/wanted/${w.id}`, { matched_properties: ids });
      applyMatches(w, ids);
      window.dispatchEvent(new Event('wanted-changed'));
    } catch (e) { toast(e.message, 'error'); }
  };

  // ✉️ Mail ပို့ရန် — mail modal ဖွင့် (တွဲထားသော စာရင်းများ ပါမည် — မ ရှိလျှင် အရင် တွဲရန် သတိပေး)
  const openMail = (w) => {
    const ids = matchedIdsOf(w);
    if (!ids.length) { toast(t('အရင် ကိုက်ညီသော စာရင်း တွဲပါ'), 'error'); return; }
    setMail({ wanted: w, subject: '', message: '', to: w.email || '' });
  };
  const sendMail = async () => {
    if (!mail?.wanted) return;
    setMailSending(true);
    try {
      const res = await api.post(`/api/admin/wanted/${mail.wanted.id}/email`, {
        to: mail.to || undefined,
        subject: mail.subject || undefined,
        message: mail.message || undefined,
      });
      toast(res.message || t('Email ပို့ပြီးပါပြီ'));
      setMail(null);
      load();
      window.dispatchEvent(new Event('wanted-changed'));
    } catch (e) { toast(e.message, 'error'); } finally { setMailSending(false); }
  };
  const del = async (i) => {
    if (!(await confirm({ title: t('ဖျက်မည်'), message: t('ဖျက်မည်လား?'), danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/admin/wanted/${i.id}`); load(); window.dispatchEvent(new Event('wanted-changed')); } catch (e) { toast(e.message, 'error'); }
  };

  const saveMatch = async () => {
    if (!view) return;
    try {
      const ids = matchedIdsOf(view);
      await api.patch(`/api/admin/wanted/${view.id}`, { status: view.status, matched_properties: ids, notes: view.notes });
      toast(t('သိမ်းပြီးပါပြီ'));
      setView(null);
      load();
      window.dispatchEvent(new Event('wanted-changed'));
    } catch (e) { toast(e.message, 'error'); }
  };

  // 📊 Report — စာမျက်နှာ တစ်မျက်နှာ (၂၀) သာ မ ဟုတ်ဘဲ **လက်ရှိ filter နှင့် ကိုက်ညီသူ အားလုံး** ကို Excel ထုတ်သည်
  const exportExcel = async () => {
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      const day = new Date().toISOString().slice(0, 10);
      await downloadWithAuth(`/api/admin/wanted/export?${params.toString()}`, `wanted_${day}.xlsx`);
      toast(t('Excel ထုတ်ယူပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  // 📄 အစည်းအဝေး/ဖုန်းဖြင့် ဆက်သွယ်ရန် PDF report — filter အတိုင်း အားလုံး (ကုမ္ပဏီ branding ပါ)
  const exportPdf = async () => {
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      const day = new Date().toISOString().slice(0, 10);
      await downloadWithAuth(`/api/admin/wanted/pdf?${params.toString()}`, `wanted_${day}.pdf`);
      toast(t('PDF ထုတ်ယူပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  const budgetText = (w) => {
    if (w.budget_min == null && w.budget_max == null) return '—';
    const cur = w.currency || 'MMK';
    if (w.budget_min != null && w.budget_max != null) return `${fmtMoney(w.budget_min, cur)} – ${fmtMoney(w.budget_max, cur)}`;
    return w.budget_min != null ? `≥ ${fmtMoney(w.budget_min, cur)}` : `≤ ${fmtMoney(w.budget_max, cur)}`;
  };

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('ဝယ်လိုသူ စာရင်းများ (Wanted)')}</h1>
          <div className="muted text-sm">{t('Website မှ Buyer များ တင်သော လိုအပ်ချက်စာရင်းများ — ကိုက်ညီသော စာရင်းကို တွဲပြီး ဆက်သွယ်ပါ')}</div>
        </div>
      </div>

      <div className="filter-bar mb-4">
        <div className="muted text-sm">{t('အသစ်ဝင်လျှင် sidebar 🔔 badge ဖြင့် မြင်ရသည်')}</div>
        <div className="spacer" />
        <SearchableSelect options={STATUS_OPTS.map((o) => ({ value: o.v, label: t(o.l) }))} value={status} onChange={(v) => { setStatus(v); setPage(1); }} emptyLabel={t('အားလုံး')} placeholder={t('အခြေအနေ')} />
        <button className="btn btn-outline" onClick={exportExcel} title={t('Wanted စာရင်း Excel ထုတ်ရန် (filter အတိုင်း အားလုံး)')}><IconDownload /> Excel</button>
        <button className="btn btn-outline" onClick={exportPdf} title={t('လက်ရှိ filter စာရင်းကို PDF ထုတ်ရန်')}><IconDownload /> PDF</button>
      </div>

      <div className="table-wrap">
        {/* Pager — ဇယား card ၏ ထိပ် (အောက်တွင်ထားလျှင် မျက်နှာပြင် အောက်သို့ ကျော်နေနိုင်) */}
        <Pagination page={page} perPage={20} total={data.total} onPage={setPage} />
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr>
              <th>{t('အချိန်')}</th>
              <th>{t('အမည်')}</th>
              <th>{t('ဖုန်း')}</th>
              <th>{t('အီးမေးလ်')}</th>
              <th>{t('အမျိုးအစား')}</th>
              <th>{t('ရည်ရွယ်ချက်')}</th>
              <th>{t('နေရာ')}</th>
              <th>{t('ဘတ်ဂျက်')}</th>
              <th>{t('တွဲထားသော စာရင်း')}</th>
              <th>{t('အခြေအနေ')}</th>
              <th></th>
            </tr></thead>
            <tbody>
              {data.items.map((w) => (
                <tr key={w.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(w.created_at)}</td>
                  <td className="bold">
                    <button className="link-btn" onClick={() => setView({ ...w })} style={{ textDecoration: 'none' }}>{w.name}</button>
                  </td>
                  <td className="text-sm" style={{ whiteSpace: 'nowrap' }}>{w.phone || '—'}</td>
                  <td className="text-sm">{w.email || '—'}</td>
                  <td className="text-sm">{TYPE_LABELS[w.property_type] || w.property_type || '—'}</td>
                  <td className="text-sm">{w.purpose === 'rent' ? t('ငှားရန်') : w.purpose === 'both' ? t('နှစ်မျိုးလုံး') : t('ဝယ်ရန်')}</td>
                  <td className="text-sm">{[w.region, w.township].filter(Boolean).join('၊ ') || '—'}</td>
                  <td className="text-sm">{budgetText(w)}</td>
                  <td className="text-sm">{matchedIdsOf(w).length ? matchedIdsOf(w).map((pid) => { const p = (w.matched_properties || []).find((q) => q.id === pid) || props.find((q) => q.id === pid); return p ? `${p.code || ''}${p.title ? ` · ${p.title}` : ''}` : `#${pid}`; }).join('၊ ') : '—'}</td>
                  <td>
                    <div className="status-pills">
                      {STATUS_OPTS.map(({ v, l }) => (
                        <button key={v} className={`status-pill ${w.status === v ? 'active ' + v : ''}`} onClick={() => setStatus2(w, v)}>{t(l)}</button>
                      ))}
                    </div>
                  </td>
                  {/* `.row` (display:flex) ကို td ပေါ် မတပ်ရ — table-cell မ ဖြစ်တော့ဘဲ အတန်း မျဉ်း ပြတ်မည် */}
                  <td>
                    <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                      <button className="icon-btn" aria-label={t('အသေးစိတ် / စာရင်းတွဲမည်')} title={t('အသေးစိတ် / စာရင်းတွဲမည်')} onClick={() => setView({ ...w })}><IconEye /></button>
                      <button className="icon-btn" aria-label={t('Mail ပို့မည်')} title={t('Mail ပို့မည်')} onClick={() => openMail(w)}><IconMail /></button>
                      <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} title={t('ဖျက်ရန်')} onClick={() => del(w)}><IconTrash /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
        {!data.items.length && <div className="empty"><IconWanted /><h3>{t('ဝယ်လိုသူ စာရင်း မရှိသေးပါ')}</h3><p className="text-sm muted">{t('Website မှ Customer များ \"ဝယ်လိုသည့် စာရင်း တင်ရန်\" ဖောင်ဖြင့် တင်သည့်အခါ ဤတွင် ပေါ်လာမည်')}</p></div>}
      </div>

      {/* Detail modal — ဆက်သွယ်ရန် အချက်အလက် + ကိုက်ညီသော စာရင်း ချိတ်ရန် */}
      <Modal open={!!view} onClose={() => setView(null)} title={view ? `${t('ဝယ်လိုသူ')}: ${view.name}` : ''} size="lg"
        footer={<div className="row"><button className="btn btn-ghost" onClick={() => setView(null)}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={saveMatch}>{t('သိမ်းမည်')}</button></div>}>
        {view && (
          <div className="col" style={{ gap: 12 }}>
            <div className="grid grid-2">
              <div className="field"><label>{t('ဖုန်း')}</label><div className="text-sm">{view.phone || '—'}</div></div>
              <div className="field"><label>{t('အီးမေးလ်')}</label><div className="text-sm">{view.email || '—'}</div></div>
              <div className="field"><label>{t('အမျိုးအစား')}</label><div className="text-sm">{TYPE_LABELS[view.property_type] || view.property_type || '—'}</div></div>
              <div className="field"><label>{t('ရည်ရွယ်ချက်')}</label><div className="text-sm">{view.purpose === 'rent' ? t('ငှားရန်') : view.purpose === 'both' ? t('နှစ်မျိုးလုံး') : t('ဝယ်ရန်')}</div></div>
              <div className="field"><label>{t('နေရာ')}</label><div className="text-sm">{[view.region, view.township].filter(Boolean).join('၊ ') || '—'}</div></div>
              <div className="field"><label>{t('ဘတ်ဂျက်')}</label><div className="text-sm">{budgetText(view)}</div></div>
              <div className="field"><label>{t('အချိန်')}</label><div className="text-sm">{fmtDateTime(view.created_at)}</div></div>
            </div>
            {view.notes && <div className="field"><label>{t('အသေးစိတ် / မှတ်ချက်')}</label><p className="text-sm" style={{ margin: 0 }}>{view.notes}</p></div>}
            <div className="field">
              <label>{t('ကိုက်ညီသော စာရင်းများ (Match)')}</label>
              <SearchableSelect
                options={props.map((p) => ({ value: String(p.id), label: `${p.code} — ${p.title}${p.township ? ` (${p.township})` : ''}` }))}
                value=""
                onChange={(v) => { if (v) toggleMatch(view, parseInt(v, 10)); }}
                placeholder={t('စာရင်း ရွေးထည့်ပါ')}
              />
              <div className="hint">{t('စာရင်း တစ်ခုထက်ပို တွဲနိုင်သည် — ရွေးလိုက်လျှင် အောက်တွင် ပေါင်းထည့်မည်')}</div>
              {matchedIdsOf(view).length > 0 && (
                <div className="col" style={{ gap: 6, marginTop: 8 }}>
                  {matchedIdsOf(view).map((pid) => { const p = (view.matched_properties || []).find((q) => q.id === pid) || props.find((q) => q.id === pid); return (
                    <div key={pid} className="row" style={{ justifyContent: 'space-between', alignItems: 'center', background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '6px 10px' }}>
                      <span className="text-sm">{p ? `${p.code || ''} — ${p.title || ''}` : `#${pid}`}</span>
                      <button className="icon-btn danger" aria-label={t('ဖယ်ရှားမည်')} title={t('ဖယ်ရှားမည်')} onClick={() => removeMatch(view, pid)}><IconX /></button>
                    </div>); })}
                </div>
              )}
            </div>
            <div className="field"><label>{t('အေးဂျင့် မှတ်ချက်')}</label><textarea className="textarea" value={view.notes} onChange={(e) => setView((x) => ({ ...x, notes: e.target.value }))} placeholder={t('ဆက်သွယ်မှု အခြေအနေ မှတ်တမ်း ရေးနိုင်သည်')} /></div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-outline" onClick={() => openMail(view)}><IconMail /> {t('Mail ပို့မည်')}</button>
            </div>
          </div>
        )}
      </Modal>

      {/* ✉️ Mail modal — တွဲထားသော စာရင်းများကို ဝယ်လိုသူ email သို့ ပို့ရန် */}
      <Modal open={!!mail} onClose={() => !mailSending && setMail(null)} title={mail ? `${t('Mail ပို့မည်')}: ${mail.wanted.name || ''}` : ''} size="lg"
        footer={<div className="row"><button className="btn btn-ghost" onClick={() => setMail(null)} disabled={mailSending}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={sendMail} disabled={mailSending || !mail}>{mailSending ? t('ပို့နေသည်…') : t('ပို့မည်')}</button></div>}>
        {mail && (
          <div className="col" style={{ gap: 12 }}>
            <div className="field"><label>{t('လက်ခံသူ Email')}</label><input className="input" type="email" value={mail.to} onChange={(e) => setMail((m) => ({ ...m, to: e.target.value }))} placeholder="name@example.com" /></div>
            <div className="field"><label>{t('ခေါင်းစဉ်')}</label><input className="input" value={mail.subject} onChange={(e) => setMail((m) => ({ ...m, subject: e.target.value }))} placeholder={t('(မရေးလျှင် အလိုအလျောက်)')} /></div>
            <div className="field"><label>{t('မက်ဆေ့ချ်')}</label><textarea className="textarea" value={mail.message} onChange={(e) => setMail((m) => ({ ...m, message: e.target.value }))} placeholder={t('စိတ်ကြိုက် မက်ဆေ့ချ် (ရွေးချယ်ခွင့်)')} /></div>
            <div className="field">
              <label>{t('တွဲထားသော စာရင်းများ')} ({matchedIdsOf(mail.wanted).length})</label>
              {matchedIdsOf(mail.wanted).map((pid) => { const p = (mail.wanted.matched_properties || []).find((q) => q.id === pid) || props.find((q) => q.id === pid); return (<div key={pid} className="text-sm">{p ? `${p.code || ''} — ${p.title || ''}` : `#${pid}`}</div>); })}
              <div className="hint">{t('ဤစာရင်းများကို email ထဲတွင် ထည့်သွင်း ပို့ပေးမည်')}</div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
