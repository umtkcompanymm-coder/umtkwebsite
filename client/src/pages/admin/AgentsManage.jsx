import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import AgentAvatar from '../../components/AgentAvatar.jsx';
import AgentTabs from '../../components/AgentTabs.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import { IconPlus, IconEdit, IconTrash, IconUser } from '../../components/Icons.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

// အကျိုးဆောင် စီမံရန် စာမျက်နှာ — Administration → AgentsTab မှ ခွဲထုတ်ထားသည်
// (ထည့်/ပြင်/ဖျက်/ဖွင့်ပိတ် + တစ်ဦးချင်းစီ၏ အိမ်ခြံမြေ/ရောင်းငှား/Client အရေအတွက်)
export default function AgentsManage() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', phone: '', note: '', active: true });
  const [busy, setBusy] = useState(false);
  // ပရိုဖိုင်ပုံ — save ပြီးမှ agent id ရပြီး upload လုပ်သည် (list တွင် ချက်ချင်း မြင်ရမည်)
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [existingPhoto, setExistingPhoto] = useState('');
  const photoRef = useRef(null);
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည်
  const { colWidths, startResize } = useColumnResize('umtk:agents-table-col-widths');

  const load = useCallback(async () => {
    try { const res = await api.get('/api/agents'); setItems(res.items || []); }
    catch (e) { toast(e.message, 'error'); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const reset = () => {
    setForm({ name: '', phone: '', note: '', active: true });
    setEditing(null);
    setPhotoFile(null); setPhotoPreview(''); setExistingPhoto('');
  };
  const openAdd = () => { reset(); setShowAdd(true); };
  const openEdit = (a) => {
    setForm({ name: a.name, phone: a.phone || '', note: a.note || '', active: !!a.active });
    setEditing(a); setShowAdd(true);
    setPhotoFile(null); setPhotoPreview(''); setExistingPhoto(a.avatar || '');
  };

  const pickPhoto = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.type.startsWith('image/')) { toast(t('ပုံဖိုင် ရွေးပါ'), 'warning'); return; }
    setPhotoFile(f);
    setPhotoPreview(URL.createObjectURL(f));
  };

  const deletePhoto = async () => {
    if (editing && existingPhoto) {
      try { await api.del(`/api/agents/${editing.id}/avatar`); } catch (err) { toast(err.message, 'error'); return; }
    }
    setPhotoFile(null); setPhotoPreview(''); setExistingPhoto('');
    toast(t('ပုံ ဖျက်ပြီးပါပြီ'));
  };

  const save = async () => {
    const name = form.name.trim();
    if (!name) { toast(t('အကျိုးဆောင် အမည် ထည့်ပါ'), 'warning'); return; }
    setBusy(true);
    try {
      let id = editing ? editing.id : null;
      if (editing) {
        await api.put(`/api/agents/${editing.id}`, form);
      } else {
        const res = await api.post('/api/agents', form);
        id = res.agent?.id;
      }
      // ပုံ အသစ် ရွေးထားပါက — agent သိမ်းပြီးမှ avatar API ဖြင့် တင်သည်
      if (id && photoFile) {
        try {
          const fd = new FormData();
          fd.append('file', photoFile);
          await api.upload(`/api/agents/${id}/avatar`, fd);
        } catch (uploadErr) {
          toast(t('အကျိုးဆောင် သိမ်းပြီးပါပြီ — သို့သော် ပုံတင်ရာတွင် အမှားဖြစ်ခဲ့သည်: ') + (uploadErr.message || ''), 'warning');
        }
      }
      toast(editing ? t('ပြင်ပြီးပါပြီ') : t('အကျိုးဆောင် ထည့်ပြီးပါပြီ'));
      setShowAdd(false); reset(); load();
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };

  const del = async (a) => {
    if (!(await confirm({ title: t('အကျိုးဆောင် ဖျက်မည်'), message: `"${a.name}" ${t('ကို ဖျက်မှာ သေချာပါသလား?')}\n(${t('အိမ်ခြံမြေများပေါ်တွင် အမည် ကျန်ရှိနေမည်')})`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try {
      await api.del(`/api/agents/${a.id}`);
      toast(t('ဖျက်ပြီးပါပြီ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const toggleActive = async (a) => {
    try {
      await api.put(`/api/agents/${a.id}`, { ...a, active: !a.active });
      toast(!a.active ? t('အကျိုးဆောင် ပြန်ဖွင့်ပြီးပါပြီ') : t('အကျိုးဆောင် ပိတ်ပြီးပါပြီ — စာရင်းထဲတွင် မပေါ်တော့ပါ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div>
      <AgentTabs />
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('အကျိုးဆောင်များ စီမံရန်')}</h1>
          <div className="muted text-sm">{t('အိမ်ခြံမြေစာရင်းထည့်ရာတွင် ရွေးရန် အကျိုးဆောင်စာရင်း — ဤနေရာတွင် ထည့်/ပြင်/ဖျက်/ဖွင့်ပိတ် လုပ်နိုင်သည်')}</div>
        </div>
        <button className="btn btn-primary" onClick={openAdd}><IconPlus /> {t('အသစ်ထည့်ရန်')}</button>
      </div>

      {showAdd && (
        <div className="card card-pad mb-4">
          <div className="card-title"><span className="s-icon">👤</span> {editing ? `${t('ပြင်ဆင်ရန်')} — ${editing.name}` : t('အကျိုးဆောင် အသစ် ထည့်ရန်')}</div>
          {/* ပရိုဖိုင်ပုံ — AgentAvatar ဖြင့် အကြိုကြည့် */}
          <div className="row mb-3" style={{ gap: 14, alignItems: 'center' }}>
            <AgentAvatar name={form.name || '?'} size={72} src={photoPreview || existingPhoto} />
            <div className="col" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => photoRef.current?.click()}>
                  {photoPreview || existingPhoto ? '📷 ' + t('ပုံပြောင်းရန်') : '📷 ' + t('ပုံရွေးရန်')}
                </button>
                {(photoPreview || existingPhoto) && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={deletePhoto}>🗑 {t('ဖျက်မည်')}</button>
                )}
              </div>
              <div className="text-xs muted">{t('အကျိုးဆောင် ပရိုဖိုင်ပုံ — မထည့်ပါက နာမည် အတိုကောက် ပြမည်')}</div>
            </div>
            <input ref={photoRef} type="file" hidden accept="image/*" onChange={pickPhoto} />
          </div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            <div className="field"><label>{t('အမည်')} *</label>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('ဥပမာ — ဦးကျော်ကျော်')} />
            </div>
            <div className="field"><label>{t('ဖုန်း')}</label>
              <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="09-…" />
            </div>
            <div className="field"><label>{t('မှတ်စု')}</label>
              <input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder={t('ဥပမာ — ရန်ကုန်တာဝန်ခံ')} />
            </div>
          </div>
          <label className="row" style={{ gap: 8, marginTop: 8, cursor: 'pointer' }}>
            <input type="checkbox" className="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
            <span className="text-sm">{t('ရွေးလို့ရအောင် ဖွင့်ထားမည်')}</span>
          </label>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
            <button className="btn btn-ghost" onClick={() => { setShowAdd(false); reset(); }}>{t('ပိတ်မည်')}</button>
            <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? t('သိမ်းနေသည်…') : t('သိမ်းမည်')}</button>
          </div>
        </div>
      )}

      <div className="card card-pad">
        {!items.length && <div className="empty"><IconUser /><h3>{t('အကျိုးဆောင် မရှိသေးပါ')}</h3><p className="text-sm muted">"{t('အသစ်ထည့်ရန်')}" {t('ဖြင့် စတင်ပါ')}</p></div>}
        <div className="table-wrap">
          <div className="table-scroll">
            <table className="data-table">
              <ResizeCols n={8} colWidths={colWidths} />
              <thead><tr>
                <th style={{ minWidth: colWidths[0] }}>{t('အကျိုးဆောင်')}<ResizeHandle idx={0} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[1] }}>{t('ဖုန်း')}<ResizeHandle idx={1} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[2] }}>{t('မှတ်စု')}<ResizeHandle idx={2} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[3] }}>{t('အိမ်ခြံမြေ')}<ResizeHandle idx={3} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[4] }}>{t('ရောင်း/ငှား')}<ResizeHandle idx={4} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[5] }}>Client<ResizeHandle idx={5} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[6] }}>{t('အခြေအနေ')}<ResizeHandle idx={6} onResize={startResize} /></th>
                <th style={{ width: 120, minWidth: colWidths[7] }}>{t('လုပ်ဆောင်ချက်')}<ResizeHandle idx={7} onResize={startResize} /></th>
              </tr></thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <div className="row" style={{ gap: 8 }}>
                        <AgentAvatar name={a.name} size={30} src={a.avatar} />
                        <b>{a.name}</b>
                      </div>
                    </td>
                    <td className="mono">{a.phone || '—'}</td>
                    <td className="text-sm muted">{a.note || '—'}</td>
                    <td><span className="badge badge-available">{a.property_count || 0} {t('ခု')}</span></td>
                    <td><span className="badge badge-rent">{a.transaction_count || 0} {t('ခု')}</span></td>
                    <td><span className="badge badge-both">{a.client_count || 0} {t('ဦး')}</span></td>
                    <td>
                      <button className={`badge ${a.active ? 'badge-available' : 'badge-cancelled'}`} style={{ cursor: 'pointer', border: 'none' }}
                        onClick={() => toggleActive(a)} title={t('နှိပ်၍ ဖွင့်/ပိတ်')}>
                        {a.active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}
                      </button>
                    </td>
                    <td>
                      <div className="row" style={{ gap: 5 }}>
                        <button className="icon-btn" aria-label={t('ပြင်ရန်')} title={t('ပြင်ရန်')} onClick={() => openEdit(a)}><IconEdit /></button>
                        <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} title={t('ဖျက်ရန်')} onClick={() => del(a)}><IconTrash /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TableMoreHint />
          </div>
        </div>
        <div className="hint mt-3">💡 {t('အခြေအနေ ကို နှိပ်၍ ဖွင့်/ပိတ်နိုင်သည် — ပိတ်ထားသော အကျိုးဆောင်ကို အိမ်ခြံမြေစာရင်းထည့်ရာတွင် ရွေးလို့မရတော့ပါ')}</div>
      </div>
    </div>
  );
}
