// 📂 QGIS export ဖိုဒါ ရွေးချယ်မှု — အက်ပ်၏ ကိုယ်ပိုင် modern popup
//
// browser ၏ ဖိုဒါ ရွေးချယ်မှု dialog (“Allow this site to view and copy files?” /
// “Upload N files to this site?”) ကို ဝက်ဘ်ဆိုက် က ဖျောက်၍ မရပါ (browser security UI)။
// ထို dialog မ ပေါ်စေရန် ဤ popup တွင် **ဆွဲထည့်ခြင်း (drag & drop)** နှင့်
// **zip ဖိုင် တင်ခြင်း** ကို အဓိက လမ်းအဖြစ် ပြထားသည် — နှစ်ခုလုံး dialog မလိုပါ။
//
// 2026-11-16 — 📂 **ဖိုဒါ ရွေးချယ်ရန် ခလုတ်** ထည့်သည် (ဆွဲထည့်ရုံသာ ရှိသဖြင့် ဖိုဒါ ရွေးလို့ မ ရ ဖြစ်ခဲ့).
//   `<input type="file" webkitdirectory>` ဖြင့် ဖိုဒါ တစ်ခုလုံး ရွေးနိုင်သည် — Chrome/Edge က
//   “Upload N files to this site?” မေးမည် (Allow နှိပ်ရန်). အောင်မြင်လျှင် popup အလိုအလျောက် ပိတ်သည်.
//
// ဒီဇိုင်း: ဆွဲထည့်ရန် နေရာ (badge · chips · drag အခါ “ဒီမှာ ချပါ”) + အဆင့် ၃ ဆင့်
// လမ်းညွှန် (ဖိုဒါ ဆွဲချ → အကြိုပြ → တင်) + အောက်ခြေ ရှင်းလင်းချက် ၁ ကြောင်း။
// review (2026-11-12) — ထပ်/မလိုအပ်သည့် အပိုင်းများ ဖြတ်: lead စာပိုဒ် · zoneRef ·
//   အဆင့် “လက်ရှိ” highlight · ထပ်နေသော “browser dialog မ ပေါ်ပါ” စာသား
import { useEffect, useRef, useState } from 'react';
import Modal from './Modal.jsx';
import { useLang } from '../context/LangContext.jsx';

// အဆင့် ၃ ဆင့် — [ခေါင်းစဉ်, ရှင်းလင်းချက်] (t() key များကိုသာ သိမ်း၊ render အခါ ဘာသာပြန်)
const STEPS = [
  ['ဖိုဒါ ဆွဲချ', 'QGIS export ဖိုဒါကို ဆွဲချပါ (သို့) 📂 ခလုတ်ဖြင့် ရွေးပါ (သို့) zip တင်ပါ'],
  ['အကြိုပြ', 'layer · style · ဧရိယာ စစ်ပြီး လိုအပ်သည်ကို ချိန်ညှိပါ'],
  ['တင်', '“သွင်းမည်” နှိပ်ပြီး မှတ်တမ်းတွင် ပြီးစီးမှု စစ်ပါ'],
];

export default function QgisFolderModal({ open, busy, onClose, onDrop, onUseZip, onFolderFiles }) {
  const { t } = useLang();
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState(null);
  const [reading, setReading] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => { if (!open) { setDrag(false); setErr(null); setReading(false); } }, [open]);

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
    if (!ok) { setErr(t('ဖိုဒါ မှ ဖိုင် မတွေ့ပါ — QGIS export ဖိုဒါ (layers · styles · index.html ပါ) ကို ရွေးပါ')); return; }
    onClose();   // ✅ အောင်မြင်လျှင် popup အလိုအလျောက် ပိတ်
  };

  // 📂 ဖိုဒါ ရွေးချယ်မှု — hidden `<input webkitdirectory>` ဖွင့် (browser က “Upload N files…” မေးမည်)
  const pickFolder = () => { if (busy || reading) return; fileRef.current?.click(); };
  const onFiles = async (e) => {
    const files = e.target.files;
    if (!files || !files.length) return;
    setReading(true);
    setErr(null);
    try {
      const ok = await onFolderFiles?.(files);
      if (ok) onClose();                                  // ✅ ဖိုဒါ ထည့်ပြီး → popup ပိတ်
      else setErr(t('QGIS export ဖိုဒါကို ရွေးပါ — layers/styles ဖိုင် မတွေ့ပါ'));
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = '';    // တူညီ ဖိုဒါ ပြန် ရွေးနိုင်ရန်
    }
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

      <div className="qfm-pick">
        <button type="button" className="btn btn-primary btn-sm" onClick={pickFolder} disabled={busy || reading}>
          📂 {t('ဖိုဒါ ရွေးချယ်ရန်')}
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          webkitdirectory=""
          directory=""
          aria-label={t('ဖိုဒါ ရွေးချယ်ရန်')}
          onChange={onFiles}
        />
        <span className="muted text-xs">{t('ဖိုဒါ ရွေးလျှင် browser က “Upload N files to this site?” မေးနိုင်သည် — Allow နှိပ်ပါ')}</span>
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
        {t('📂 ဖိုဒါ ရွေးလျှင် Chrome/Edge က “Upload N files to this site?” မေးမည် — Allow နှိပ်ပါ · dialog လုံးဝ မ လိုလျှင် ဆွဲထည့်ခြင်း (သို့) zip ကို သုံးပါ')}
      </p>

      <div className="qfm-actions">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onUseZip}>📦 {t('zip ဖိုင် တင်ရန်')}</button>
        <button type="button" className="btn btn-outline" disabled={busy} onClick={onClose}>{t('ပိတ်မည်')}</button>
      </div>
    </Modal>
  );
}
