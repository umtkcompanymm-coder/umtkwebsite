// 📂 QGIS export ဖိုဒါ ရွေးချယ်မှု — အက်ပ်၏ ကိုယ်ပိုင် modern popup
//
// browser ၏ ဖိုဒါ ရွေးချယ်မှု dialog (“Allow this site to view and copy files?” /
// “Upload N files to this site?”) ကို ဝက်ဘ်ဆိုက် က ဖျောက်၍ မရပါ (browser security UI)။
// ထို dialog မ ပေါ်စေရန် ဤ popup တွင် **ဆွဲထည့်ခြင်း (drag & drop)** နှင့်
// **zip ဖိုင် တင်ခြင်း** ကို အဓိက လမ်းအဖြစ် ပြထားသည် — နှစ်ခုလုံး dialog မလိုပါ။
//
// ဒီဇိုင်း: ဆွဲထည့်ရန် နေရာ (badge · chips · drag အခါ “ဒီမှာ ချပါ”) + အဆင့် ၃ ဆင့်
// လမ်းညွှန် (ဖိုဒါ ဆွဲချ → အကြိုပြ → တင်) + အောက်ခြေ ရှင်းလင်းချက် ၁ ကြောင်း။
// review (2026-11-12) — ထပ်/မလိုအပ်သည့် အပိုင်းများ ဖြတ်: lead စာပိုဒ် · zoneRef ·
//   အဆင့် “လက်ရှိ” highlight · ထပ်နေသော “browser dialog မ ပေါ်ပါ” စာသား
import { useEffect, useState } from 'react';
import Modal from './Modal.jsx';
import { useLang } from '../context/LangContext.jsx';

// အဆင့် ၃ ဆင့် — [ခေါင်းစဉ်, ရှင်းလင်းချက်] (t() key များကိုသာ သိမ်း၊ render အခါ ဘာသာပြန်)
const STEPS = [
  ['ဖိုဒါ ဆွဲချ', 'QGIS export ဖိုဒါကို အပေါ်က နေရာထဲ ဆွဲချပါ (သို့) zip တင်ပါ'],
  ['အကြိုပြ', 'layer · style · ဧရိယာ စစ်ပြီး လိုအပ်သည်ကို ချိန်ညှိပါ'],
  ['တင်', '“သွင်းမည်” နှိပ်ပြီး မှတ်တမ်းတွင် ပြီးစီးမှု စစ်ပါ'],
];

export default function QgisFolderModal({ open, busy, onClose, onDrop, onUseZip }) {
  const { t } = useLang();
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState(null);

  useEffect(() => { if (!open) { setDrag(false); setErr(null); } }, [open]);

  const onDragOver = (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    setDrag(true);
  };
  const onDragLeave = (e) => {
    e.preventDefault();
    if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false);
  };
  const handleDrop = async (e) => {
    e.preventDefault();
    setDrag(false);
    if (busy) return;
    setErr(null);
    const ok = await onDrop(e);
    if (!ok) setErr(t('ဖိုဒါ မှ ဖိုင် မတွေ့ပါ — QGIS export ဖိုဒါ (layers · styles · index.html ပါ) ကို ရွေးပါ'));
  };

  return (
    <Modal open={open} onClose={onClose} title={t('QGIS export ဖိုဒါ ရွေးရန်')} size="md">
      <div
        className={`qfm-drop${drag ? ' drag' : ''}${busy ? ' is-busy' : ''}`}
        role="group"
        aria-label={t('ဖိုဒါ ဆွဲထည့်ရန် နေရာ')}
        onDragEnter={onDragOver}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={handleDrop}
      >
        <span className="qfm-drop-badge" aria-hidden="true">📂</span>
        <span className="qfm-drop-main">
          {drag ? t('ဒီမှာ ချပါ') : t('QGIS export ဖိုဒါကို ဒီမှာ ဆွဲထည့်ပါ')}
        </span>
        <span className="qfm-drop-sub">{t('File Explorer မှ ဖိုဒါ တစ်ခုလုံး ဆွဲချပါ · ဖိုင် တစ်ခုချင်း ရွေးစရာ မလို')}</span>
        <span className="qfm-chips" aria-hidden="true">
          <span className="qfm-chip">layers/</span>
          <span className="qfm-chip">styles/</span>
          <span className="qfm-chip">index.html</span>
        </span>
      </div>

      {err && <p className="qfm-err" role="alert"><span aria-hidden="true">⚠️ </span>{err}</p>}

      <ol className="qfm-flow" aria-label={t('အဆင့် လမ်းညွှန်')}>
        {STEPS.map(([title, desc], i) => (
          <li key={title} className="qfm-flow-step">
            <span className="qfm-flow-n" aria-hidden="true">{i + 1}</span>
            <span className="qfm-flow-body">
              <b className="qfm-flow-title">{t(title)}</b>
              <small className="qfm-flow-desc">{t(desc)}</small>
            </span>
          </li>
        ))}
      </ol>

      <p className="qfm-note">
        <span aria-hidden="true">ℹ️ </span>
        {t('browser ဖိုဒါ dialog ကို မထည့်ထားပါ — Chrome/Edge က “Upload N files to this site?” မေးမည် ဖြစ်သဖြင့် ဆွဲထည့်ခြင်း (သို့) zip ဖြင့်သာ dialog မ လိုပါ')}
      </p>

      <div className="qfm-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onUseZip}>📦 {t('zip ဖိုင် တင်ရန်')}</button>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>{t('ပိတ်မည်')}</button>
      </div>
    </Modal>
  );
}
