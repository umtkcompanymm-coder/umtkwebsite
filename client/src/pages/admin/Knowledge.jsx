import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { confirmLargeFiles } from '../../lib/largeFileConfirm.js';
import Modal from '../../components/Modal.jsx';
// 🌐 ဘာသာပြန် အကွက် (မြန်မာ မူရင်း / English / 中文 tab)
import TranslatableInput from '../../components/TranslatableInput.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { KNOWLEDGE_CATEGORIES, KNOWLEDGE_COVERS, categoryOf, coverFor } from '../../lib/knowledgeCategories.js';

const FILE_ICONS = {
  pdf: '📄', doc: '📝', docx: '📝', xls: '📊', xlsx: '📊',
  ppt: '📽️', pptx: '📽️', zip: '📦', rar: '📦', txt: '📃', csv: '📊',
  mp3: '🎵', wav: '🎵', m4a: '🎵',
  mp4: '🎬', webm: '🎬', mov: '🎬', mkv: '🎬',
};
const extOf = (name = '') => String(name).split('.').pop()?.toLowerCase() || '';
const isImgExt = (e) => ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif'].includes(e);
const isVidExt = (e) => ['mp4', 'webm', 'mov', 'mkv', 'ogv', 'm4v', '3gp'].includes(e);
const isVidMime = (m) => String(m || '').startsWith('video/');
const isImgMime = (m) => String(m || '').startsWith('image/');

// ဖိုင် များအတွက် kind သတ်မှတ်ခြင်း — Photo / Video / Any file (မှားယွင်းလျှင် document ဟု ယူသည်)
const kindOf = (f) => {
  const ext = extOf(f.name);
  if (isImgMime(f.type) || isImgExt(ext)) return 'photo';
  if (isVidMime(f.type) || isVidExt(ext)) return 'video';
  return 'document';
};

const fmtSize = (b) => {
  if (!b) return '';
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
  return (b / 1048576).toFixed(1) + ' MB';
};

function KnowledgeFormModal({ open, onClose, editing, existingFiles = [], onDeleteFile, onSaved }) {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const [form, setForm] = useState({ title: '', body: '', active: true, category: '', cover_emoji: '', cover_color: '' });
  // 🌐 English/中文 ဘာသာပြန် (i18n JSONB) — မြန်မာ မူရင်း ကော်လံများ မထိ
  const [i18n, setI18n] = useState({});
  const [files, setFiles] = useState([]); // အသစ် တင်မည့် ဖိုင်များ (pending)
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setForm(editing
        ? { title: editing.title, body: editing.body || '', active: editing.active, category: editing.category || '', cover_emoji: editing.cover_emoji || '', cover_color: editing.cover_color || '' }
        : { title: '', body: '', active: true, category: '', cover_emoji: '', cover_color: '' });
      setI18n(editing?.i18n && typeof editing.i18n === 'object' && !Array.isArray(editing.i18n) ? editing.i18n : {});
      setFiles([]);
    }
  }, [open, editing]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const addFiles = async (selected) => {
    const arr = Array.from(selected || []);
    if (!arr.length) return;
    // 📄 100MB+ စာရွက် — admin ကို confirm မေး · Portal (agent) က ပယ် (server ကလည်း စစ်သည်)
    if (!(await confirmLargeFiles(arr, { confirm, toast, role: user?.role }))) return;
    const mapped = arr.map((f) => {
      const kind = kindOf(f);
      return {
        file: f, kind, caption: '', original_name: f.name, size: f.size,
        preview: kind === 'photo' || kind === 'video' ? URL.createObjectURL(f) : null,
        pct: null,
      };
    });
    setFiles((prev) => [...prev, ...mapped]);
  };

  const onDrop = (e) => {
    e.preventDefault(); setDragging(false);
    addFiles(Array.from(e.dataTransfer.files || []));
  };

  const submit = async () => {
    if (!form.title.trim()) { toast('ခေါင်းစဉ် ထည့်ပါ', 'warning'); return; }
    setUploading(true);
    try {
      let articleId = editing?.id;
      // 🌐 ဘာသာပြန် ဖြည့်ထားလျှင် ပါပို့ — ဖြည့်မထားလျှင် မပို့ (အဟောင်း အတိုင်း ကျန်)
      const payload = Object.keys(i18n).length ? { ...form, i18n } : form;
      if (editing) {
        const res = await api.put(`/api/knowledge/${editing.id}`, payload);
        articleId = res.article.id;
      } else {
        const res = await api.post('/api/knowledge', payload);
        articleId = res.article.id;
      }
      // ဖိုင်များ တစ်ခုချင်းစီ — progress ပြပြီး တင်သည်
      // ⚠️ တစ်ခု ကျရှုံးလျှင် **ကျန်တာများကို ဆက် တင်သည်** (အရင် — ပထမ ကျရှုံးသည်နှင့်
      // အလိုအလျောက် ရပ်သဖြင့် ကျန် ဖိုင်များ လုံးဝ မတက်ခဲ့ — "ဖိုင် မတင်သွားဘူး" ဟု ခံစားရသည်။
      // ယခု — ကျရှုံးသည့် ဖိုင်ကို ❌ + အကြောင်းရင်းဖြင့် list တွင် ချန်ထားပြီး "သိမ်းမည်" ပြန်နှိပ်၍ ပြန်တင်နိုင်သည်)
      const okIdx = [];
      const failMsg = new Map();
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const fd = new FormData();
        fd.append('file', f.file);
        fd.append('kind', f.kind);
        if (f.caption?.trim()) fd.append('caption', f.caption.trim());
        try {
          await api.uploadProgress(`/api/knowledge/${articleId}/files`, fd, ({ pct }) => {
            setFiles((prev) => prev.map((x, xi) => xi === i ? { ...x, pct } : x));
          });
          okIdx.push(i);
        } catch (e) {
          failMsg.set(i, e.message || 'Upload failed');
        }
      }
      // အောင်မြင်သည့် ဖိုင်များ list မှ ဖယ် · ကျရှုံးသည့်ဟာသာ ❌ ဖြင့် ကျန်
      setFiles((prev) => prev
        .map((f, i) => ({ f, i }))
        .filter(({ i }) => failMsg.has(i))
        .map(({ f, i }) => ({ ...f, pct: null, error: failMsg.get(i) })));
      if (failMsg.size > 0) {
        // ကိန်းများဖြင့် ရိုးရိုး — အဘိဓာန်တွင် လိုအပ်သည့် key အသစ် မထည့်ရ (ခွဲစိတ် စာကြောင်း များစုခြင်း မလိုရန်)
        toast(`📄 ${okIdx.length}/${files.length} ${t('တင်သွင်းပြီး')} — ${[...failMsg.values()][0]}`, 'error');
        onSaved(); // စာသား မူတည်ဆောင်ချက် သိမ်းပြီးသား — list refresh (modal ဖွင့်ထားဆဲ)
      } else {
        toast(editing ? t('ပြင်ဆင်ပြီးပါပြီ') : t('ထည့်ပြီးပါပြီ'));
        onSaved();
        onClose();
      }
    } catch (e) { toast(e.message, 'error'); }
    finally { setUploading(false); }
  };

  const onFileChange = (e) => {
    addFiles(Array.from(e.target.files || []));
    e.target.value = '';
  };

  const removeFile = (idx) => setFiles((prev) => prev.filter((_, i) => i !== idx));
  const updateCaption = (idx, value) => setFiles((prev) => prev.map((item, i) => i === idx ? { ...item, caption: value } : item));

  return (
    <Modal open={open} onClose={onClose} title={editing ? t('✏️ အသိပညာ ပြင်ဆင်ရန်') : t('📚 အသိပညာ အသစ်')} size="lg"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit} disabled={uploading}>{uploading ? t('⏳ တင်နေသည်…') : t('💾 သိမ်းမည်')}</button></div>}>
      <div className="grid grid-2" style={{ marginBottom: 4 }}>
        <TranslatableInput
          field="title"
          label={t('ခေါင်းစဉ်')}
          required
          value={form.title}
          onChange={(v) => set('title', v)}
          i18n={i18n}
          onI18nChange={setI18n}
          placeholder={t('ဥပမာ — မြေပုံ ဖွင့်နည်း')}
        />
        <div className="row" style={{ gap: 10 }}>
          <div className="field" style={{ flex: 1 }}><label>{t('ကဏ္ဍ')}</label>
            <select className="input" value={form.category} onChange={(e) => set('category', e.target.value)}>
              <option value="">{t('မရွေးရသေး')}</option>
              {KNOWLEDGE_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.icon} {t(c.label)}</option>)}
            </select>
          </div>
          <div className="field" style={{ flex: 1 }}><label>{t('အခြေအနေ')}</label>
            <select className="input" value={form.active ? '1' : '0'} onChange={(e) => set('active', e.target.value === '1')}>
              <option value="1">✅ {t('ဖွင့်ထား')}</option>
              <option value="0">⏸ {t('ပိတ်ထား')}</option>
            </select>
          </div>
        </div>
      </div>
      <div className="field" style={{ marginTop: 8 }}>
        <label>{t('မျက်နှာဖုံး (Cover)')}</label>
        <div className="kn-cover-row">
          {/* အကြိုကြည့်ရှုမှု — public page မှာ ဒီအတိုင်း ပေါ်မည် */}
          {/* ⬜ background ကို `transparent` မဟုတ်ဘဲ `var(--surface)` နှင့် ရော — ဖောင် စာသား နောက်ကနေ ထွင်းမမြင်ရ */}
          <span className="kn-tile" style={{ background: `color-mix(in srgb, ${coverFor(form).color} 14%, var(--surface))`, color: coverFor(form).color }}>{coverFor(form).icon}</span>
          <div className="kn-cover-picker">
            {KNOWLEDGE_COVERS.map((c) => (
              <button
                key={c.icon}
                type="button"
                className={`kn-cover-opt${form.cover_emoji === c.icon ? ' selected' : ''}`}
                style={{
                  // 🎨 background ကို `transparent` ဖြင့် ရောလျှင် ဖောင်၏ စာသား/အကွက်များ ခလုတ်များ အောက်မှ ထွင်းမြင်နေ
                  //    (ရှုပ်ထွေးဟန်) ဖြစ်သဖြင့် `var(--surface)` နှင့် ရော၍ အလုံအခွံ ဖြစ်စေသည်
                  background: `color-mix(in srgb, ${c.color} 13%, var(--surface))`,
                  color: c.color,
                  boxShadow: form.cover_emoji === c.icon ? `0 0 0 2px var(--surface), 0 0 0 4px ${c.color}` : 'none',
                }}
                onClick={() => {
                  if (c.icon === form.cover_emoji) { set('cover_emoji', ''); set('cover_color', ''); }
                  else { set('cover_emoji', c.icon); set('cover_color', c.color); }
                }}
                title={c.icon}
                aria-label={c.icon}
              >
                {c.icon}
              </button>
            ))}
          </div>
          <input
            className="input"
            style={{ maxWidth: 110, textAlign: 'center', fontSize: 18 }}
            value={form.cover_emoji}
            onChange={(e) => { set('cover_emoji', e.target.value); set('cover_color', ''); }}
            placeholder="🏠"
            aria-label={t('မျက်နှာဖုံး emoji — ကိုယ်တိုင် ရိုက်နိုင်သည်')}
          />
        </div>
        <div className="text-xs muted" style={{ marginTop: 6 }}>{t('မရွေးပါက ခေါင်းစဉ်မှ အလိုအလျောက် ရွေးပေးပါသည်')}</div>
      </div>
      <TranslatableInput
        field="body"
        label={t('အသေးစိတ် ဖော်ပြချက်')}
        value={form.body}
        onChange={(v) => set('body', v)}
        i18n={i18n}
        onI18nChange={setI18n}
        multiline
        rows={5}
        placeholder={t('အသိပညာ စာသား…')}
      />
      <div className="field" style={{ marginTop: 8 }}>
        <label>{t('📎 ဖိုင်များ')}</label>

        {/* Modern dropzone — Photo · Video · Any file */}
        <div
          className={`kn-dropzone${dragging ? ' dragging' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          aria-label={t('ဖိုင်ရွေးရန်')}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
        >
          <div className="kn-drop-ico">{dragging ? '📥' : '📁'}</div>
          <div className="bold text-sm">
            {dragging ? t('ဖိုင်များ ဤနေရာသို့ ချထားပါ') : t('ဖိုင်များ ရွေးရန် နှိပ်ပါ သို့မဟုတ် ဆွဲထည့်ပါ')}
          </div>
          <div className="text-xs muted" style={{ marginTop: 4 }}>{t('🖼️ ပုံ · 🎬 ဗီဒီယို · 📄 PDF/Word/Excel · 📦 ZIP — မည်သည့် ဖိုင်မဆို')}</div>
          <input ref={inputRef} type="file" multiple onChange={onFileChange} style={{ display: 'none' }} />
        </div>

        {/* ရှိပြီးသား ဖိုင်များ (editing) */}
        {existingFiles.length > 0 && (
          <div className="kn-file-list">
            {existingFiles.map((f) => (
              <div key={f.id} className="kn-file-card">
                <FileThumb file={{ ...f, url: f.url }} />
                <div className="kn-file-info">
                  <div className="text-sm bold ellipsis">{f.original_name || f.filename}</div>
                  <div className="text-xs muted">{fmtSize(f.size)} · {f.kind === 'photo' ? t('ဓာတ်ပုံ') : f.kind === 'video' ? t('ဗီဒီယို') : t('စာရွက်စာတမ်း')}</div>
                </div>
                <a className="kn-file-dl" href={f.url} download={f.original_name || f.filename} title={t('ဒေါင်းလုဒ်')}>⬇</a>
                <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} style={{ width: 28, height: 28 }} title={t('ဖျက်ရန်')} onClick={() => onDeleteFile?.(f.id, editing?.id)}>✕</button>
              </div>
            ))}
          </div>
        )}

        {/* အသစ် ရွေးထားသော ဖိုင်များ */}
        {files.length > 0 && (
          <div className="kn-file-list">
            {files.map((f, idx) => (
              <div key={idx} className="kn-file-card">
                <FileThumb file={f} />
                <div className="kn-file-info">
                  <div className="text-sm bold ellipsis">{f.original_name}</div>
                  <div className="text-xs muted">{fmtSize(f.size)}</div>
                  {f.pct !== null && f.pct < 100 && (
                    <div className="kn-progress"><div className="kn-progress-bar" style={{ width: `${f.pct}%` }} /></div>
                  )}
                  {f.error && <div className="text-xs" style={{ color: 'var(--danger-readable)' }}>❌ {f.error}</div>}
                </div>
                <input className="input" style={{ width: 150, fontSize: 12, padding: '4px 8px' }} placeholder={t('Caption')} value={f.caption} onChange={(e) => updateCaption(idx, e.target.value)} />
                <button className="icon-btn danger" aria-label={t('ဖိုင် ဖယ်ရှားရန်')} style={{ width: 28, height: 28 }} onClick={() => removeFile(idx)}>✕</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

// ဖိုင်ကတ် ရှေ့ဆုံး thumbnail — photo → ပုံ · video → ဗီဒီယို · ကျန် → အမျိုးအစား icon
function FileThumb({ file }) {
  const url = file?.url || file?.preview || '';
  if (file?.kind === 'photo' && url) {
    return <img className="kn-file-thumb" src={url} alt="" />;
  }
  if (file?.kind === 'video' && url) {
    return <video className="kn-file-thumb" src={url} muted playsInline preload="metadata" />;
  }
  const ext = extOf(file?.original_name || file?.filename);
  return (
    <div className="kn-file-thumb kn-file-thumb-doc">
      <span>{FILE_ICONS[ext] || '📄'}</span>
      <em>{ext ? ext.toUpperCase() : file?.kind === 'photo' ? 'IMG' : 'FILE'}</em>
    </div>
  );
}

function FileUploadModal({ open, onClose, knowledgeId, onSaved }) {
  const { t } = useLang();
  const { toast } = useToast();
  const [file, setFile] = useState(null);
  const [caption, setCaption] = useState('');
  const [uploading, setUploading] = useState(false);

  const submit = async () => {
    if (!file) { toast('ဖိုင် ရွေးပါ', 'warning'); return; }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('kind', file.kind || 'document');
      if (caption.trim()) form.append('caption', caption.trim());
      await api.upload(`/api/knowledge/${knowledgeId}/files`, form);
      toast(t('ထည့်ပြီးပါပြီ'));
      onSaved();
      setFile(null);
      setCaption('');
      onClose();
    } catch (e) { toast(e.message, 'error'); }
    finally { setUploading(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={t('📎 ဖိုင် တင်ရန်')} size="md"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit} disabled={uploading}>{uploading ? t('တင်နေသည်…') : t('တင်မည်')}</button></div>}>
      <div className="field">
        <label>{t('ဖိုင် ရွေးရန်')}</label>
        <input className="input" type="file" onChange={(e) => {
          const f = e.target.files[0];
          if (f) {
            const kind = kindOf(f);
            setFile(Object.assign(f, { kind }));
          }
        }} />
        <div className="text-xs muted" style={{ marginTop: 4 }}>{t('🖼️ ပုံ · 🎬 ဗီဒီယို · 📄 PDF/Word/Excel · 📦 ZIP — မည်သည့် ဖိုင်မဆို')}</div>
      </div>
      {file && (
        <div className="kn-file-card" style={{ marginTop: 6 }}>
          <FileThumb file={file} />
          <div className="kn-file-info">
            <div className="text-sm bold ellipsis">{file.name}</div>
            <div className="text-xs muted">{fmtSize(file.size)} · {file.kind === 'photo' ? t('ဓာတ်ပုံ') : file.kind === 'video' ? t('ဗီဒီယို') : t('စာရွက်စာတမ်း')}</div>
          </div>
        </div>
      )}
      <div className="field" style={{ marginTop: 8 }}>
        <label>{t('ဖော်ပြချက် (Caption)')}</label>
        <input className="input" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={t('အကြောင်းအရာ…')} />
      </div>
    </Modal>
  );
}

export default function KnowledgeTab() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [filesMap, setFilesMap] = useState({});
  const [showFileUpload, setShowFileUpload] = useState(false);
  const [uploadingFor, setUploadingFor] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/api/knowledge');
      setItems(res.items || []);
      const filePromises = (res.items || []).map(async (a) => {
        try {
          const fr = await api.get(`/api/knowledge/${a.id}/files`);
          return [a.id, fr.files || []];
        } catch { return [a.id, []]; }
      });
      const results = await Promise.all(filePromises);
      setFilesMap(Object.fromEntries(results));
    } catch (e) { toast(e.message, 'error'); }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  const toggleActive = async (a) => {
    try { await api.put(`/api/knowledge/${a.id}`, { active: !a.active }); toast(a.active ? t('ပိတ်ထားပါပြီ') : t('ဖွင့်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const togglePin = async (a) => {
    try { await api.put(`/api/knowledge/${a.id}`, { pinned: !a.pinned }); toast(a.pinned ? t('ထိပ်မှဖယ်ပြီးပါပြီ') : t('ထိပ်ဆုံးတင်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const del = async (a) => {
    if (!(await confirm({ title: t('အသိပညာ ဖျက်မည်'), message: `"${a.title}" ကို ဖျက်မည်လား?`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/knowledge/${a.id}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const deleteFile = async (fileId, knowledgeId) => {
    if (!(await confirm({ title: t('ဖိုင် ဖျက်မည်'), message: t('ဤဖိုင်ကို ဖျက်မည်လား?'), danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/knowledge/files/${fileId}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('အသိပညာ စာမျက်နှာ')}</h1>
          <div className="muted text-sm">{t('Website အသိပညာ page မှာ ပြသမည့် စာသားများကို စီမံရန်')}</div>
        </div>
        <button className="btn btn-primary" onClick={() => { setEditing(null); setShowForm(true); }}>{t('အသိပညာ အသစ်')}</button>
      </div>

      <div className="card" style={{ overflow: 'hidden' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>{t('ခေါင်းစဉ်')}</th>
              <th>{t('ကဏ္ဍ')}</th>
              <th>{t('ကြည့်ရှုမှု')}</th>
              <th>{t('Pin')}</th>
              <th>{t('အခြေအနေ')}</th>
              <th>{t('ဖိုင်များ')}</th>
              <th>{t('နောက်ဆုံး ပြင်ဆင်')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr><td colSpan="8" style={{ padding: '48px 20px', textAlign: 'center' }}>
                <div style={{ fontSize: 48, marginBottom: 12 }}>📚</div>
                <div className="bold" style={{ color: 'var(--text-2)', marginBottom: 4 }}>{t('အသိပညာ မရှိသေးပါ')}</div>
                <div className="text-sm muted">{t('"အသိပညာ အသစ်" ဖြင့် စတင်ပါ')}</div>
              </td></tr>
            )}
            {items.map((a) => {
              const cover = coverFor(a);
              return (
              <tr key={a.id}>
                <td>
                  <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                    <span className="kn-tile" style={{ width: 38, height: 38, fontSize: 19, borderRadius: 11, background: `color-mix(in srgb, ${cover.color} 14%, transparent)`, color: cover.color, flexShrink: 0 }}>{cover.icon}</span>
                    <div className="col" style={{ gap: 1, minWidth: 0 }}>
                      <span className="bold">{a.title}</span>
                      {a.body && <span className="text-xs muted" style={{ maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.body}</span>}
                    </div>
                  </div>
                </td>
                <td>
                  {categoryOf(a.category) ? (
                    <span className="badge" style={{ background: 'var(--brand-50)', color: 'var(--brand-readable)', border: '1px solid color-mix(in srgb, var(--brand) 30%, transparent)' }}>
                      {categoryOf(a.category).icon} {t(categoryOf(a.category).label)}
                    </span>
                  ) : <span className="text-xs muted">—</span>}
                </td>
                <td className="text-sm">👁 {Number(a.views || 0).toLocaleString()}</td>
                <td>
                  <button className="icon-btn" aria-label={a.pinned ? t('ထိပ်မှဖယ်ရန်') : t('ထိပ်ဆုံးတင်ရန်')} title={a.pinned ? t('ထိပ်မှဖယ်ရန်') : t('ထိပ်ဆုံးတင်ရန်')} onClick={() => togglePin(a)}
                    style={a.pinned ? { color: '#d97706' } : { color: 'var(--text-3)' }}>
                    {a.pinned ? '★' : '☆'}
                  </button>
                </td>
                <td><span className={`badge ${a.active ? 'badge-available' : 'badge-cancelled'}`}>{a.active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}</span></td>
                <td>
                  <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
                    {(filesMap[a.id] || []).slice(0, 3).map((f) => (
                      <a key={f.id} href={`/uploads/${f.kind}/${f.filename}`} download={f.original_name} target="_blank" rel="noreferrer" data-f07-note="knowledge_files သည် public article ဖိုင်များသာ — public static ဆက်သုံး"
                        title={`${f.original_name} — ${f.kind}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 8, background: 'var(--surface-2)', border: '1px solid var(--border)', fontSize: 12, color: 'var(--text-2)', textDecoration: 'none' }}
                        onClick={(e) => e.stopPropagation()}>
                        {f.kind === 'photo' ? '🖼️' : f.kind === 'video' ? '🎬' : '📄'} {f.original_name?.slice(0, 12)}{f.original_name?.length > 12 ? '…' : ''}
                      </a>
                    ))}
                    {(filesMap[a.id] || []).length > 3 && <span className="text-xs muted">+{(filesMap[a.id] || []).length - 3}</span>}
                  </div>
                </td>
                <td className="text-sm muted">{a.updated_at || a.created_at ? new Date(a.updated_at || a.created_at).toLocaleString() : '—'}</td>
                <td>
                  <div className="row" style={{ gap: 5 }}>
                    <button className="btn btn-sm btn-outline" onClick={() => toggleActive(a)}>{a.active ? t('ပိတ်မည်') : t('ဖွင့်မည်')}</button>
                    <button className="icon-btn" aria-label={t('ပြင်ရန်')} onClick={() => { setEditing(a); setShowForm(true); }}>✏️</button>
                    <button className="icon-btn" aria-label={t('ဖိုင် တင်ရန်')} onClick={() => { setUploadingFor(a.id); setShowFileUpload(true); }}>📎</button>
                    <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} onClick={() => del(a)}>🗑️</button>
                  </div>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <KnowledgeFormModal
        open={showForm}
        onClose={() => { setShowForm(false); setEditing(null); }}
        editing={editing}
        existingFiles={filesMap[editing?.id] || []}
        onDeleteFile={(fileId) => deleteFile(fileId, editing?.id)}
        onSaved={() => { setShowForm(false); setEditing(null); load(); }}
      />

      {showFileUpload && (
        <FileUploadModal
          open={showFileUpload}
          onClose={() => { setShowFileUpload(false); setUploadingFor(null); }}
          knowledgeId={uploadingFor}
          onSaved={load}
        />
      )}
    </>
  );
}
