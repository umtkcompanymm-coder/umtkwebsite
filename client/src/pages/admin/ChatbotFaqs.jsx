import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Modal from '../../components/Modal.jsx';
import { useLang } from '../../context/LangContext.jsx';

function FaqFormModal({ open, onClose, editing, onSaved }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [form, setForm] = useState({ question: '', keywords: '', answer: '', sort_order: 0, active: true });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(editing
        ? {
            question: editing.question,
            keywords: editing.keywords || '',
            answer: editing.answer || '',
            sort_order: editing.sort_order || 0,
            active: editing.active !== false,
          }
        : { question: '', keywords: '', answer: '', sort_order: 0, active: true });
    }
  }, [open, editing]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    if (!form.question.trim()) { toast(t('မေးခွန်း ထည့်ပါ'), 'warning'); return; }
    if (!form.answer.trim()) { toast(t('အဖြေ ထည့်ပါ'), 'warning'); return; }
    setSaving(true);
    try {
      if (editing) await api.put(`/api/chatbot-faqs/${editing.id}`, form);
      else await api.post('/api/chatbot-faqs', form);
      toast(editing ? t('ပြင်ဆင်ပြီးပါပြီ') : t('ထည့်ပြီးပါပြီ'));
      onSaved();
      onClose();
    } catch (e) { toast(e.message, 'error'); }
    finally { setSaving(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? t('✏️ FAQ ပြင်ဆင်ရန်') : t('❓ FAQ အသစ်')} size="md"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit} disabled={saving}>{saving ? t('⏳ သိမ်းနေသည်…') : t('💾 သိမ်းမည်')}</button></div>}>
      <div className="field">
        <label>{t('မေးခွန်း *')}</label>
        <input className="input" value={form.question} onChange={(e) => set('question', e.target.value)} placeholder={t('ဥပမာ — အိမ်ခြံမြေ ဝယ်ယူရာတွင် ဘယ်လို စာရွက်စာတမ်းတွေ လိုသလဲ?')} />
      </div>
      <div className="field" style={{ marginTop: 8 }}>
        <label>{t('🔑 ကိုက်ညီမှု စာလုံးများ (keywords)')}</label>
        <input className="input" value={form.keywords} onChange={(e) => set('keywords', e.target.value)} placeholder={t('ဥပမာ — စာရွက်စာတမ်း စာချုပ် လိုအပ်ချက် (space ခွဲပါ — မထည့်လျှင် မေးခွန်းမှ ယူပါမည်)')} />
        <div className="text-xs muted" style={{ marginTop: 4 }}>{t('ဖောက်သည် ရိုက်တဲ့ စကားလုံးတွေ ဒီထဲပါရင် ဤ FAQ က အဖြေပေးပါမည်')}</div>
      </div>
      <div className="field" style={{ marginTop: 8 }}>
        <label>{t('အဖြေ *')}</label>
        <textarea className="textarea" value={form.answer} onChange={(e) => set('answer', e.target.value)} rows={5} placeholder={t('အဖြေ စာသား…')} />
      </div>
      <div className="row" style={{ gap: 10, marginTop: 8 }}>
        <div className="field" style={{ flex: 1 }}>
          <label>{t('စီစဉ်မှု (Sort)')}</label>
          <input className="input" type="number" min={0} value={form.sort_order} onChange={(e) => set('sort_order', parseInt(e.target.value, 10) || 0)} />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label>{t('အခြေအနေ')}</label>
          <select className="input" value={form.active ? '1' : '0'} onChange={(e) => set('active', e.target.value === '1')}>
            <option value="1">✅ {t('ဖွင့်ထား')}</option>
            <option value="0">⏸ {t('ပိတ်ထား')}</option>
          </select>
        </div>
      </div>
    </Modal>
  );
}

const CONTACT_CHIP = '📞 ဆက်သွယ်ရန်';

export default function ChatbotFaqs() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState([]);
  const [chips, setChips] = useState([]);
  const [newChip, setNewChip] = useState('');
  const [chipBusy, setChipBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/api/chatbot-faqs');
      setItems(res.items || []);
    } catch (e) { toast(e.message, 'error'); }
  }, [toast]);

  const loadChips = useCallback(async () => {
    try {
      const res = await api.get('/api/chatbot-faqs/chips');
      setChips(res.chips || []);
    } catch (e) { /* optional */ }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadChips(); }, [loadChips]);

  const saveChips = async (next) => {
    setChips(next);
    setChipBusy(true);
    try {
      const res = await api.put('/api/chatbot-faqs/chips', { chips: next });
      setChips(res.chips || []);
      toast(t('သိမ်းပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); loadChips(); }
    finally { setChipBusy(false); }
  };

  const addChip = async () => {
    const c = newChip.trim();
    if (!c) return;
    if (chips.includes(c)) { toast(t('ဤ chip ရှိပြီးသားပါ'), 'warning'); return; }
    await saveChips([...chips, c]);
    setNewChip('');
  };

  const removeChip = async (c) => {
    await saveChips(chips.filter((x) => x !== c));
  };

  const toggleActive = async (f) => {
    try { await api.put(`/api/chatbot-faqs/${f.id}`, { active: !f.active }); toast(f.active ? t('ပိတ်ထားပါပြီ') : t('ဖွင့်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const del = async (f) => {
    if (!(await confirm({ title: t('FAQ ဖျက်မည်'), message: `"${f.question}" ကို ဖျက်မည်လား?`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/chatbot-faqs/${f.id}`); toast('ဖျက်ပြီးပါပြီ'); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('🤖 AI Chatbot FAQ')}</h1>
          <div className="muted text-sm">{t('Website AI စကားပြော မှာ မေးတတ်တဲ့ မေးခွန်းများနှင့် အဖြေများကို စီမံရန် — သိမ်းလိုက်တာနဲ့ ချက်ချင်း သက်ရောက်ပါမည်')}</div>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditing(null); setShowForm(true); }}>{t('❓ FAQ အသစ်')}</button>
      </div>

      <div className="card" style={{ overflow: 'hidden' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>{t('မေးခွန်း')}</th>
              <th>{t('Keywords')}</th>
              <th>{t('အဖြေ')}</th>
              <th>{t('Sort')}</th>
              <th>{t('အခြေအနေ')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr><td colSpan="6" style={{ padding: '48px 20px', textAlign: 'center' }}>
                <div style={{ fontSize: 48, marginBottom: 12 }}>❓</div>
                <div className="bold" style={{ color: 'var(--text-2)', marginBottom: 4 }}>{t('FAQ မရှိသေးပါ')}</div>
                <div className="text-sm muted">{t('"FAQ အသစ်" ဖြင့် စတင်ပါ — ဥပမာ အခွန်၊ စာရွက်စာတမ်း၊ ငှားရမ်းနည်း')}</div>
              </td></tr>
            )}
            {items.map((f) => (
              <tr key={f.id}>
                <td>
                  <div className="col" style={{ gap: 1, minWidth: 0 }}>
                    <span className="bold">❓ {f.question}</span>
                    {f.keywords && <span className="text-xs muted">🔑 {f.keywords}</span>}
                  </div>
                </td>
                <td className="text-sm muted">{f.keywords || '—'}</td>
                <td className="text-sm" style={{ maxWidth: 300 }}>{f.answer.length > 100 ? f.answer.slice(0, 100) + '…' : f.answer}</td>
                <td className="text-sm">{f.sort_order}</td>
                <td><span className={`badge ${f.active ? 'badge-available' : 'badge-cancelled'}`}>{f.active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}</span></td>
                <td>
                  <div className="row" style={{ gap: 5 }}>
                    <button className="btn btn-sm btn-outline" onClick={() => toggleActive(f)}>{f.active ? t('ပိတ်မည်') : t('ဖွင့်မည်')}</button>
                    <button className="icon-btn" onClick={() => { setEditing(f); setShowForm(true); }}>✏️</button>
                    <button className="icon-btn danger" onClick={() => del(f)}>🗑️</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <FaqFormModal
        open={showForm}
        onClose={() => { setShowForm(false); setEditing(null); }}
        editing={editing}
        onSaved={() => { setShowForm(false); setEditing(null); load(); }}
      />

      {/* Suggestion chips — chat widget မှာ ပြမည့် မေးခွန်း ခလုတ်များ */}
      <div className="card card-pad" style={{ marginTop: 16 }}>
        <div className="row-between" style={{ marginBottom: 24 }}>
          <div>
            <h2 style={{ marginBottom: 6, fontSize: 15 }}>{t('💬 Suggestion Chips (မေးခွန်း ခလုတ်များ)')}</h2>
            <div className="muted text-sm">{t('Chat widget မှာ ပြမည့် ခလုတ်များ — ထည့်/ဖြုတ် လို့ရသည်')}</div>
          </div>
        </div>
        <div className="col" style={{ gap: 12 }}>
          <div className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <span className="ai-chip" style={{ cursor: 'default', opacity: 1 }}>{CONTACT_CHIP}</span>
            {chips.map((c) => (
              <span key={c} className="ai-chip" style={{ gap: 6 }}>
                {c}
                <button type="button" className="icon-btn" style={{ padding: 0, fontSize: 13 }} onClick={() => removeChip(c)} disabled={chipBusy} aria-label={t('ဖြုတ်မည်')}>✕</button>
              </span>
            ))}
          </div>
          <div className="row" style={{ gap: 12, alignItems: 'stretch', flexWrap: 'wrap' }}>
            <input
              className="input"
              style={{ flex: '1 1 260px', minWidth: 0 }}
              value={newChip}
              onChange={(e) => setNewChip(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addChip(); }}
              placeholder={t('chip အသစ် — ဥပမာ "မြေကွက် ရန်ကုန်"')}
            />
            <button
              type="button"
              className="btn btn-primary"
              style={{ paddingLeft: 20, paddingRight: 20, whiteSpace: 'nowrap' }}
              onClick={addChip}
              disabled={chipBusy || !newChip.trim()}
            >＋ {t('ထည့်မည်')}</button>
          </div>
        </div>
        <div className="text-xs muted" style={{ marginTop: 8 }}>{t('"📞 ဆက်သွယ်ရန်" က အမြဲ ပထမဆုံး ပြမည် — ဖျက်၍ မရပါ')}</div>
      </div>
    </>
  );
}
