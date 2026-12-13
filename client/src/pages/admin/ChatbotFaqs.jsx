import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Modal from '../../components/Modal.jsx';
import { useLang } from '../../context/LangContext.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

function FaqFormModal({ open, onClose, editing, onSaved, preset }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [form, setForm] = useState({ question: '', keywords: '', answer: '', sort_order: 0, active: true });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(preset
        ? { // 📚 learning — မေးခွန်းကို ကြိုထည့်ပြီးသား
            question: preset.question || '',
            keywords: preset.keywords || '',
            answer: '',
            sort_order: 0,
            active: true,
          }
        : editing
        ? {
            question: editing.question,
            keywords: editing.keywords || '',
            answer: editing.answer || '',
            sort_order: editing.sort_order || 0,
            active: editing.active !== false,
          }
        : { question: '', keywords: '', answer: '', sort_order: 0, active: true });
    }
  }, [open, editing, preset]);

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
  // 📚 Learning state — မဖြေနိုင်သော မေးခွန်းများ + လူကြိုက်များသော မေးခွန်းများ
  const [unanswered, setUnanswered] = useState([]);
  const [popular, setPopular] = useState([]);
  const [showLearning, setShowLearning] = useState(true);
  const [preset, setPreset] = useState(null); // learning မှ FAQ အသစ် ဖွင့်ရာမှာ မေးခွန်း ကြိုထည့်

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

  // 📚 Learning — မဖြေနိုင်သော မေးခွန်းများ + popular
  const loadLearning = useCallback(async () => {
    try {
      const [u, p] = await Promise.all([
        api.get('/api/chatbot-faqs/learning/unanswered?limit=30'),
        api.get('/api/chatbot-faqs/learning/popular?limit=10'),
      ]);
      setUnanswered(u.items || []);
      setPopular(p.items || []);
    } catch { /* optional — table ရှိနေမှသာ */ }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadChips(); }, [loadChips]);
  useEffect(() => { loadLearning(); }, [loadLearning]);

  // 📚 Learning actions — FAQ အသစ် ဖွင့် (မေးခွန်း ကြိုထည့်) · dismiss
  const openLearningFaq = (q) => { setPreset({ question: q.question, keywords: '' }); setEditing(null); setShowForm(true); };
  const dismissQuestion = async (q) => {
    try { await api.post('/api/chatbot-faqs/learning/dismiss', { question: q.question }); toast(t('ဖယ်ရှားပြီးပါပြီ')); loadLearning(); }
    catch (e) { toast(e.message, 'error'); }
  };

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
    try { await api.del(`/api/chatbot-faqs/${f.id}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('🤖 AI Chatbot FAQ')}</h1>
          <div className="muted text-sm">{t('Website AI စကားပြော မှာ မေးတတ်တဲ့ မေးခွန်းများနှင့် အဖြေများကို စီမံရန် — သိမ်းလိုက်တာနဲ့ ချက်ချင်း သက်ရောက်ပါမည်')}</div>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditing(null); setPreset(null); setShowForm(true); }}>{t('❓ FAQ အသစ်')}</button>
      </div>

      {/* 📚 Learning — မဖြေနိုင်သော မေးခွန်းများ (human-in-the-loop) — သုံးစွဲသူ မေးသမျှ မှတ်တမ်း၊ အဖြေမဲ့များ ဒီမှာ အဖြေရေးပြီး FAQ ဖြစ်စေ */}
      <div className="card card-pad" style={{ marginBottom: 16 }}>
        <div className="row-between" style={{ marginBottom: unanswered.length ? 12 : 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <h2 style={{ marginBottom: 0, fontSize: 15 }}>📚 {t('မဖြေနိုင်သော မေးခွန်းများ')}</h2>
            {unanswered.length > 0 && <span className="badge" style={{ background: 'var(--danger)', color: '#fff' }}>{unanswered.length}</span>}
          </div>
          <button type="button" className="btn btn-sm btn-outline" aria-expanded={showLearning}
            aria-label={showLearning ? t('ပိတ်မည်') : t('ဖွင့်မည်')}
            onClick={() => setShowLearning((v) => !v)}>{showLearning ? '▴' : '▾'}</button>
        </div>
        {!showLearning ? null : unanswered.length === 0 ? (
          <div className="text-sm muted" style={{ padding: '6px 2px' }}>🎉 {t('မဖြေနိုင်သော မေးခွန်း မရှိပါ — chatbot က အားလုံးကို ဖြေနိုင်နေပါသည်')}</div>
        ) : (
          <div className="col" style={{ gap: 8 }}>
            {unanswered.map((q) => (
              <div key={q.question} className="row-between" style={{ gap: 10, padding: '8px 10px', background: 'var(--bg-2, rgba(255,255,255,0.03))', borderRadius: 8, flexWrap: 'wrap' }}>
                <div className="col" style={{ gap: 2, minWidth: 200, flex: 1 }}>
                  <span className="text-sm">❓ {q.question}</span>
                  <span className="text-xs muted">
                    {t('မေးသည်')} {q.count}× · {new Date(q.last_asked).toLocaleDateString()}
                    {q.covered_by_faq && <> · ✅ {t('FAQ ဖြင့် ဖုံးစပ်ပြီး')}: {q.covered_by_faq.question}</>}
                  </span>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn btn-sm btn-primary" onClick={() => openLearningFaq(q)}>＋ {t('FAQ အဖြစ် ထည့်')}</button>
                  <button className="btn btn-sm btn-outline" onClick={() => dismissQuestion(q)} title={t('Spam/မလိုအပ် — နောက်ထပ် မပြတော့')}>{t('ဖျောက်မည်')}</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 📱 ဖုန်း ဘေး လျှော ကာကွယ် — ဇယားကို .table-scroll အတွင်း ထည့် (အခြား admin စာမျက်နှာများကဲ့သို့) */}
      <div className="card" style={{ overflow: 'hidden' }}>
        <div className="table-scroll">
        <table className="data-table" style={{ minWidth: 640 }}>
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
                    <button className="icon-btn" aria-label={t('ပြင်ရန်')} onClick={() => { setEditing(f); setShowForm(true); }}>✏️</button>
                    <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} onClick={() => del(f)}>🗑️</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <TableMoreHint />
        </div>
      </div>

      <FaqFormModal
        open={showForm}
        onClose={() => { setShowForm(false); setEditing(null); setPreset(null); }}
        editing={editing}
        preset={preset}
        onSaved={() => { setShowForm(false); setEditing(null); setPreset(null); load(); loadLearning(); }}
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

      {/* 🔥 လူကြိုက်များသော မေးခွန်းများ — သုံးစွဲသူ အများဆုံး မေးသည်များ (chips ရွေးရန် အကြံပြုချက်) */}
      {popular.length > 0 && (
        <div className="card card-pad" style={{ marginTop: 16 }}>
          <h2 style={{ marginBottom: 10, fontSize: 15 }}>🔥 {t('လူကြိုက်များသော မေးခွန်းများ')}</h2>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {popular.map((q) => (
              <span key={q.question} className="ai-chip" style={{ gap: 6, cursor: 'default', maxWidth: '100%', minWidth: 0 }} title={q.ever_answered ? t('ဖြေနိုင်သည်') : t('မဖြေနိုင်သေး')}>
                {q.question} <b style={{ opacity: 0.7 }}>{q.count}×</b>
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
