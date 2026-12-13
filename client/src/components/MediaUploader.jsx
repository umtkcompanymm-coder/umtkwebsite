import { useRef, useState } from 'react';
import { api } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from './Toast.jsx';
import { useConfirm } from './ConfirmDialog.jsx';
import UploadProgress from './UploadProgress.jsx';
import { IconUpload, IconPhoto, IconVideo, IconDoc } from './Icons.jsx';
import { confirmLargeFiles } from '../lib/largeFileConfirm.js';

const fmtMB = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export default function MediaUploader({ url, kinds = ['photo', 'video', 'document'], onUploaded }) {
  const { t } = useLang();
  const { toast } = useToast();
  const { user } = useAuth();
  const confirm = useConfirm();
  const inputRef = useRef(null);
  const [drag, setDrag] = useState(false);
  const [kind, setKind] = useState('photo');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null); // { pct, loaded, total, files }

  const doUpload = async (files) => {
    if (!files || !files.length) return;
    // 📄 100MB+ စာရွက် — admin ကို confirm မေး · Portal (agent) က ပယ် (server ကလည်း စစ်သည်)
    if (!(await confirmLargeFiles(files, { confirm, toast, role: user?.role, kind }))) return;
    const form = new FormData();
    form.append('kind', kind);
    for (const f of files) form.append('files', f);
    const totalBytes = Array.from(files).reduce((s, f) => s + (f.size || 0), 0);
    setBusy(true);
    setProgress({ pct: 0, loaded: 0, total: totalBytes, files: files.length });
    try {
      const res = await api.uploadProgress(url, form, ({ loaded, pct }) => setProgress({ pct, loaded, total: totalBytes, files: files.length }));
      // upload 100% ပြီး၍ ဆာဗာမှ ပုံများ ပြင်ဆင်နေချိန် — bar ကို 100% မှာ ထားပြသည်
      setProgress({ pct: 100, loaded: totalBytes, total: totalBytes, files: files.length });
      toast(`မီဒီယာ ${res.media.length} ခု တင်ပြီးပါပြီ`);
      onUploaded?.(res.media);
      if (inputRef.current) inputRef.current.value = '';
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const kIcon = kind === 'photo' ? <IconPhoto /> : kind === 'video' ? <IconVideo /> : <IconDoc />;

  return (
    <div>
      <div className="row" style={{ marginBottom: 10, gap: 6 }}>
        <span className="text-sm muted">{t('အမျိုးအစား:')}</span>
        {kinds.map((k) => (
          <button key={k} type="button" className={`pill ${kind === k ? 'active' : ''}`}
            onClick={() => setKind(k)}>
            {k === 'photo' ? t('ဓာတ်ပုံ') : k === 'video' ? t('ဗီဒီယို') : t('စာရွက်စာတမ်း')}
          </button>
        ))}
      </div>
      <div
        className={`dropzone ${drag ? 'drag' : ''}${busy ? ' busy' : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); doUpload(e.dataTransfer.files); }}
        role="button"
        tabIndex={0}
        aria-label={t('ဖိုင်ရွေးရန်')}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
      >
        {busy ? <div className="spinner" style={{ margin: '0 auto 8px', width: 26, height: 26 }} /> : <IconUpload />}
        <div className="bold">{busy ? t('တင်နေသည်…') : t('ဖိုင်များ ဆွဲချ၍ဖြစ်စေ၊ နှိပ်၍ဖြစ်စေ တင်နိုင်သည်')}</div>
        <button type="button" className="btn btn-sm btn-outline" disabled={busy}
          onClick={(e) => { e.stopPropagation(); inputRef.current?.click(); }}
          style={{ marginTop: 8 }}>{t('ဖိုင်ရွေးရန်')}</button>
        <div className="text-sm muted" style={{ marginTop: 6 }}>{t('ဓာတ်ပုံ (JPG/PNG)၊ ဗီဒီယို (MP4)၊ စာရွက်စာတမ်း (PDF/DOCX) — တစ်ကြိမ်လျှင် ၂၀ ဖိုင် အထိ')}</div>
        <input ref={inputRef} type="file" multiple hidden
          accept={kind === 'photo' ? 'image/*' : kind === 'video' ? 'video/*' : '.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv'}
          onChange={(e) => doUpload(e.target.files)} />
      </div>
      {busy && progress && (
        <UploadProgress
          pct={progress.pct}
          label={progress.pct >= 100 ? t('ပုံများ ပြင်ဆင်နေသည်…') : t('တင်နေသည်…')}
          sub={`${t('ဖိုင်')} ${progress.files}${progress.total ? ` · ${fmtMB(progress.loaded)} / ${fmtMB(progress.total)}` : ''}`}
        />
      )}
    </div>
  );
}
