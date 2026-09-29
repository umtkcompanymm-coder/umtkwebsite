// ============================================================
//  ⭐ ဖောက်သည်ချီးကျူးစာများ — ယခင် Administration tab မှ ဤစာမျက်နှာသို့ ရွှေ့ထားသည်
//  (sidebar → Website → ဖောက်သည်ချီးကျူးစာများ · /app/testimonials)
//  အတည်ပြုထားသော (approved) စာများသာ Website About စာမျက်နှာတွင် အများပြည်သူ မြင်ရသည်။
// ============================================================
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { useLang } from '../../context/LangContext.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { IconPlus, IconEdit, IconTrash } from '../../components/Icons.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

export default function TestimonialsPage() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [agents, setAgents] = useState([]);
  const [form, setForm] = useState({ id: null, name: '', role: '', content: '', rating: 5, approved: true, sort_order: 0, agent_id: '' });

  const load = useCallback(async () => {
    try {
      const [tr, ar] = await Promise.all([api.get('/api/testimonials'), api.get('/api/agents?all=1').catch(() => ({ items: [] }))]);
      setItems(tr.items || []);
      setAgents(ar.items || []);
    }
    catch (e) { toast(e.message, 'error'); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const openAdd = () => {
    setForm({ id: null, name: '', role: '', content: '', rating: 5, approved: true, sort_order: 0, agent_id: '' });
    setShowAdd(true);
  };
  const openEdit = (it) => {
    setForm({ id: it.id, name: it.name, role: it.role || '', content: it.content, rating: it.rating, approved: it.approved, sort_order: it.sort_order, agent_id: it.agent_id || '' });
    setShowAdd(true);
  };

  const save = async () => {
    if (!form.name.trim()) { toast(t('အမည် ထည့်ပါ'), 'warning'); return; }
    if (!form.content.trim()) { toast(t('ချီးကျူးစာ ထည့်ပါ'), 'warning'); return; }
    setBusy(true);
    try {
      if (form.id) await api.put(`/api/testimonials/${form.id}`, form);
      else await api.post('/api/testimonials', form);
      toast(form.id ? t('သိမ်းပြီးပါပြီ') : t('ထည့်ပြီးပါပြီ'));
      setShowAdd(false);
      load();
    } catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };

  const toggleApprove = async (it) => {
    try {
      await api.put(`/api/testimonials/${it.id}`, { approved: !it.approved });
      toast(it.approved ? t('ဝှက်ထားပါပြီ (About မှာ မပြတော့ပါ)') : t('ပြသခွင့် ပေးပြီးပါပြီ (About မှာ ပြနေမည်)'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const del = async (it) => {
    if (!(await confirm({ title: t('ချီးကျူးစာ ဖျက်မည်'), message: `"${it.name}" ၏ ချီးကျူးစာကို ဖျက်မည်လား?`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/testimonials/${it.id}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
  const pendingCount = items.filter((i) => !i.approved).length;

  return (
    <>
      <div className="row-between mb-4" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ marginBottom: 2 }}>⭐ {t('ဖောက်သည်ချီးကျူးစာများ')}</h1>
          <div className="muted text-sm">{t('ဖောက်သည်များ၏ ချီးကျူးစာများကို ထည့်ပြီး About စာမျက်နှာတွင် ပြနိုင်သည် — အတည်ပြုထားသော (approved) စာများသာ အများပြည်သူ မြင်ရသည်')}</div>
          <div className="text-xs muted" style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
            {t('စုစုပေါင်း')}: {items.length}
            {pendingCount > 0 && (
              <span className="pending-badge" title={t('Website မှ ရေးပို့ထားသော အတည်မပြုရသေးသည့် ချီးကျူးစာများ')}>{t('အတည်မပြုရသေးသော')}: {pendingCount}</span>
            )}
          </div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={openAdd}><IconPlus />{t('အသစ်ထည့်ရန်')}</button>
      </div>

      {showAdd && (
        <div className="card card-pad mb-4">
          <div className="card-title">{form.id ? t('တည်းဖြတ်ရန်') : t('အသစ်ထည့်ရန်')}</div>
          <div className="grid grid-2" style={{ marginTop: 10 }}>
            <div className="field"><label>{t('အမည် *')}</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="field"><label>{t('အခန်းကဏ္ဍ (ဥပမာ — အိမ်ဝယ်ယူသူ / ငှားရမ်းသူ)')}</label><input className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} /></div>
            <div className="field"><label>{t('အဆင့်သတ်မှတ်ချက်')} (1–5)</label><input className="input" type="number" min="1" max="5" value={form.rating} onChange={(e) => setForm({ ...form, rating: parseInt(e.target.value, 10) || 5 })} /></div>
            <div className="field"><label>{t('အကျိုးဆောင် (ရွေးချယ်နိုင်)')}</label>
              <SearchableSelect options={agents.map((a) => ({ value: String(a.id), label: a.name }))} value={form.agent_id ? String(form.agent_id) : ''} onChange={(v) => setForm({ ...form, agent_id: v })} emptyLabel={t('— မရွေးပါ —')} placeholder={t('— မရွေးပါ —')} />
            </div>
            <div className="field"><label>{t('စီစဉ်မှု (နံပါတ်ကြီးက ရှေ့)')}</label><input className="input" type="number" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: parseInt(e.target.value, 10) || 0 })} /></div>
          </div>
          <div className="field"><label>{t('ချီးကျူးစာ *')}</label><textarea className="textarea" rows="4" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} /></div>
          <label className="row" style={{ gap: 8, margin: '10px 0' }}>
            <input type="checkbox" checked={form.approved} onChange={(e) => setForm({ ...form, approved: e.target.checked })} />
            {t('About စာမျက်နှာတွင် ပြသရန် (အတည်ပြု)')}
          </label>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-primary btn-sm" onClick={save} disabled={busy}>{busy ? t('သိမ်းနေသည်…') : t('သိမ်းမည်')}</button>
            <button className="btn btn-outline btn-sm" onClick={() => setShowAdd(false)}>{t('ပိတ်မည်')}</button>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('အမည်')}</th>
                <th>{t('အခန်းကဏ္ဍ')}</th>
                <th>{t('အကျိုးဆောင်')}</th>
                <th>{t('ချီးကျူးစာ')}</th>
                <th style={{ width: 90 }}>{t('အဆင့်')}</th>
                <th style={{ width: 100 }}>{t('အခြေအနေ')}</th>
                <th style={{ width: 90 }}>{t('စီစဉ်မှု')}</th>
                <th style={{ width: 150 }}>{t('လုပ်ဆောင်ချက်')}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} style={{ opacity: it.approved ? 1 : 0.55 }}>
                  <td className="bold">{it.name}</td>
                  <td className="muted">{it.role || '—'}</td>
                  <td className="muted">{it.agent_name || '—'}</td>
                  <td style={{ maxWidth: 340 }}>{it.content}</td>
                  <td><span className="text-sm" style={{ color: '#d97706' }}>{stars(it.rating)}</span></td>
                  <td>{it.approved ? <span className="badge badge-ok">{t('ပြနေသည်')}</span> : <span className="badge">{t('ဝှက်ထား')}</span>}</td>
                  <td className="muted">{it.sort_order}</td>
                  <td>
                    <div className="row" style={{ gap: 6 }}>
                      <button className="btn btn-outline btn-xs" onClick={() => toggleApprove(it)} title={t('ပြ/မပြ')}>{it.approved ? '🙈' : '👁️'}</button>
                      <button className="btn btn-outline btn-xs" onClick={() => openEdit(it)} title={t('တည်းဖြတ်ရန်')}><IconEdit /></button>
                      <button className="btn btn-outline btn-xs danger" onClick={() => del(it)} title={t('ဖျက်မည်')}><IconTrash /></button>
                    </div>
                  </td>
                </tr>
              ))}
              {!items.length && (
                <tr><td colSpan="8" className="muted center">{t('ချီးကျူးစာ မရှိသေးပါ — အသစ်ထည့်ရန် ခလုတ်ကို နှိပ်ပါ')}</td></tr>
              )}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
      </div>
    </>
  );
}
