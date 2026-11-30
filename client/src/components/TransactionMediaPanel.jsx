import { useEffect, useState } from 'react';
import { api, downloadDoc } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import { useToast } from './Toast.jsx';
import { useConfirm } from './ConfirmDialog.jsx';
import MediaUploader from './MediaUploader.jsx';
import ImgFallback from './ImgFallback.jsx';
import Lightbox from './Lightbox.jsx';
import { docMeta } from './Labels.jsx';

// 🔐 F-07 — document များကို signed URL (၅ မိနစ် သက်တမ်း — login+ownership စစ်ပြီးမှ ရ) ဖြင့် ဒေါင်းလုဒ်
const docDl = (m) => downloadDoc('transaction_media', m?.id, m?.original_name);
const fileUrl = (m) => m?.url || (m?.kind && m?.filename ? `/uploads/${m.kind}/${m.filename}` : '');
// ကီးဘုတ် (Enter/Space) ဖြင့်လည်း gallery item ကို ဖွင့်နိုင်ရန် — အတွင်းက ခလုတ်/link များကိုမူ မသက်ရောက်စေရ
const openOnKey = (fn) => (e) => {
  if (e.target !== e.currentTarget) return;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
};

// ============================================================
//  🧾 ရောင်း/ငှားမှု မှတ်တမ်း၏ မီဒီယာ — ဓာတ်ပုံ · ဗီဒီယို · စာချုပ်/စာရွက်စာတမ်း တွဲ/ကြည့်/ဖျက်
//
//  ပြဿနာ (2026-10-01): ဖိုင် တွဲနိုင်သည့် နေရာသည် **မှတ်တမ်း အသေးစိတ်**
//  (`/app/transactions` → row နှိပ်) တွင်သာ ရှိသဖြင့် — မှတ်တမ်း ထည့်/ပြင် modal များမှ
//  ("UMTK-0201 — ရောင်း/ငှားမှု ထည့်ရန်") "ရောင်းငှားမှု လုပ်လိုက်တုန်း ဓာတ်ပုံ/စာချုပ်
//  မတွဲနိုင်" ဖြစ်ခဲ့သည်။
//
//  ဤ component ကို သုံးနေရာလုံး (အသေးစိတ် · မှတ်တမ်းသစ်/ပြင်ဆင် · အိမ်ခြံမြေမှ ထည့်ရန်)
//  တွင် တူတူ သုံးသည် — အလုပ်အသွားအလာ တစ်မျိုးတည်း။
//
//  ⚠️ `transactionId` မရှိသေးလျှင် (မှတ်တမ်း မသိမ်းရသေး) uploader ကို မပြပါ —
//  server API သည် `/api/media/transaction/<id>` ဖြစ်သဖြင့် id မရှိဘဲ တင်၍ မရပါ။
//  မှတ်တမ်း သိမ်းပြီးသည့်နှင့် id ရောက်လာလျှင် panel က အလိုအလျောက် ပေါ်လာသည်
//  (uploader + ရှိပြီးသား ဖိုင်များ စာရင်း)။
// ============================================================
// 📜 `readOnly` — History view (ကြည့်ရုံသာ) အတွက်။ ဖောက်သည် တောင်းဆိုချက် (2026-10-13) —
//  “မှတ်တမ်း ကို ကြည့်ရင် Document တွေကို ကြည့်လို့ရတာမျိုးပဲ လိုချင်တယ် Update လုပ်လို့
//  ရတာမျိုး မလိုချင်ဘူး”။ ထို အခါ uploader နှင့် ဖျက် (🗑) ခလုတ်များကို လုံးဝ မပြဘဲ
//  ကြည့်/ဒေါင်းလုဒ်/ချဲ့ကြည့် (Lightbox) ကိုသာ ချန်ထားသည် — မတော်တဆ ဖျက်/ထည့်မှု မဖြစ်စေရ။
export default function TransactionMediaPanel({ transactionId, media = [], onChanged, title, readOnly = false }) {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [lbIndex, setLbIndex] = useState(null);

  // မှတ်တမ်း တစ်ခုမှ တစ်ခုသို့ ပြောင်းသည့်အခါ ပိတ်ထားသော lightbox index များ မကပ်ကျန်စေရ
  useEffect(() => { setLbIndex(null); }, [transactionId]);

  const items = Array.isArray(media) ? media : [];
  const photos = items.filter((m) => m.kind === 'photo');
  const videos = items.filter((m) => m.kind === 'video');
  const docs = items.filter((m) => m.kind === 'document');
  const mediaItems = [...photos, ...videos, ...docs];

  const delMedia = async (m) => {
    if (!(await confirm({ title: t('ဖျက်မည်'), message: t('ဖျက်မည်လား?'), danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/media/transaction-media/${m.id}`); toast(t('ဖျက်ပြီးပါပြီ')); onChanged?.(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="card card-pad mb-4">
      <div className="card-title">{title || t('ရောင်း/ငှားမှု မီဒီယာ (ဓာတ်ပုံ၊ ဗီဒီယို၊ စာချုပ်/စာရွက်စာတမ်း)')}</div>
      {readOnly ? null : transactionId ? (
        <MediaUploader url={`/api/media/transaction/${transactionId}`} onUploaded={() => onChanged?.()} />
      ) : (
        // မှတ်တမ်း မသိမ်းရသေး — id မရှိသေး၍ တင်၍ မရပါ (သိမ်းပြီးသည့်နှင့် ဤနေရာတွင် ပေါ်လာမည်)
        <div className="hint">
          {t('မှတ်တမ်း သိမ်းပြီးလျှင် ဤနေရာတွင် ဓာတ်ပုံ · ဗီဒီယို · စာချုပ်/စာရွက်စာတမ်း တွဲနိုင်ပါသည်')}
        </div>
      )}

      {photos.length > 0 && <div className="gallery mt-4">{photos.map((m, k) => (
        <div key={m.id} role="button" tabIndex={0} className="gallery-item" onClick={() => setLbIndex(k)} onKeyDown={openOnKey(() => setLbIndex(k))} aria-label={m.original_name || `${t('ဓာတ်ပုံ')} ${k + 1}`}>
          <ImgFallback src={fileUrl(m)} alt="" fallbackClass="gallery-item-fb" />
          <span className="g-zoom" title={t('ချဲ့ကြည့်ရန်')}>🔍</span>
          {!readOnly && <div className="g-overlay"><button className="del" aria-label={t('ဖျက်ရန်')} onClick={(e) => { e.stopPropagation(); delMedia(m); }}>🗑</button></div>}
        </div>
      ))}</div>}
      {videos.length > 0 && <div className="gallery mt-4">{videos.map((m, k) => (
        <div key={m.id} role="button" tabIndex={0} className="gallery-item gallery-item-video" onClick={() => setLbIndex(photos.length + k)} onKeyDown={openOnKey(() => setLbIndex(photos.length + k))} aria-label={m.original_name || t('ဗီဒီယို')}>
          <video src={fileUrl(m)} muted preload="metadata" className="gallery-video-thumb" />
          <span className="g-video"><i>▶</i></span>
          {!readOnly && <div className="g-overlay"><button className="del" aria-label={t('ဖျက်ရန်')} onClick={(e) => { e.stopPropagation(); delMedia(m); }}>🗑</button></div>}
        </div>
      ))}</div>}
      {docs.length > 0 && <div className="doc-list mt-4">{docs.map((m, k) => {
        const dm = docMeta(m.original_name);
        return (
          <div key={m.id} role="button" tabIndex={0} className="doc-item" onClick={() => setLbIndex(photos.length + videos.length + k)} onKeyDown={openOnKey(() => setLbIndex(photos.length + videos.length + k))} aria-label={m.original_name}>
            <span className="doc-ic" style={{ background: dm.color + '1a', color: dm.color }}>{dm.icon}</span>
            <div className="flex-1" style={{ minWidth: 0 }}>
              <div className="text-sm bold ellipsis">{m.original_name}</div>
              <div className="text-xs muted">{dm.ext.toUpperCase()} {t('ဖိုင်')}</div>
            </div>
            <span className="g-zoom small" title={t('ကြည့်ရန်')}>👁</span>
            <button className="doc-dl" title={t('ဒေါင်းလုဒ်')} onClick={(e) => { e.stopPropagation(); docDl(m); }}>⬇</button>
            {!readOnly && <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} title={t('ဖျက်ရန်')} onClick={(e) => { e.stopPropagation(); delMedia(m); }}>🗑</button>}
          </div>
        );
      })}</div>}
      {readOnly && !items.length && (
        <div className="hint">{t('မီဒီယာ/စာရွက်စာတမ်း မတွဲထားပါ')}</div>
      )}
      {lbIndex !== null && mediaItems.length > 0 && (
        <Lightbox items={mediaItems} index={lbIndex} onClose={() => setLbIndex(null)} />
      )}
    </div>
  );
}
