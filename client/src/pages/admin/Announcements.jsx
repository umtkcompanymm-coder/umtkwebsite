import { useCallback, useEffect, useRef, useState } from 'react';
import { api, fmtDateTime } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import Modal from '../../components/Modal.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { mergeDropdowns, placementLabel, PLACEMENT_PRESETS } from '../../components/Labels.jsx';
import ListEditor from '../../components/ListEditor.jsx';
// 🌐 ဘာသာပြန် အကွက် (မြန်မာ မူရင်း / English / 中文 tab)
import TranslatableInput from '../../components/TranslatableInput.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import { IconPlus, IconEdit, IconTrash, IconTag } from '../../components/Icons.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';

export default function AnnouncementsPage() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { settings, refresh } = useSettings();
  const [items, setItems] = useState([]);
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — localStorage မှတ်မိသည်
  const { colWidths, startResize } = useColumnResize('umtk:adsnews-table');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [dd, setDd] = useState(null); // dropdown စာရင်းများ (placement များအပါအဝင်)

  useEffect(() => {
    if (settings) setDd(mergeDropdowns(settings.dropdown_options));
  }, [settings]);

  const placements = (dd && dd.placements) || [];

  // Placement စာရင်းများ သိမ်း — အခြား dropdown စာရင်းများကို မပျက်စေဘဲ placements သာ ပြောင်း
  const savePlacements = async () => {
    if (!dd) return;
    try {
      await api.put('/api/settings', { dropdown_options: JSON.stringify(dd) });
      toast(t('Placement စာရင်းများ သိမ်းပြီးပါပြီ — ချက်ချင်း သက်ရောက်ပါမည်'));
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  };

  // placements ပြောင်းတိုင်း banner/news (locked preset) ကို အမြဲပြန်ထည့် — ListEditor မှ ဖျက်လို့မရအောင်
  const setPlacements = (arr) => setDd((d) => ({
    ...d,
    placements: [
      ...PLACEMENT_PRESETS.filter((p) => p.locked).map((p) => `${p.key}:${p.label}`),
      ...arr.filter((x) => !PLACEMENT_PRESETS.some((p) => p.locked && String(x).split(':')[0] === p.key)),
    ],
  }));

  // preset နေရာတစ်ခုကို ဖွင့်/ပိတ် — list ထဲက 'key:label' entry ကို ထည့်/ဖျက်
  const togglePlacement = (p) => {
    const on = placements.some((x) => String(x).split(':')[0] === p.key);
    setPlacements(on
      ? placements.filter((x) => String(x).split(':')[0] !== p.key)
      : [...placements, `${p.key}:${p.label}`]);
  };

  const load = useCallback(async () => {
    try { const res = await api.get('/api/announcements'); setItems(res.items || []); }
    catch (e) { toast(e.message, 'error'); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const toggleActive = async (a) => {
    try { await api.put(`/api/announcements/${a.id}`, { active: !a.active }); toast(a.active ? t('ပိတ်ထားပါပြီ — Website မှာ မပေါ်တော့ပါ') : t('ဖွင့်ပြီးပါပြီ — Website မှာ ပေါ်ပါမည်')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };
  const del = async (a) => {
    if (!(await confirm({ title: t('ကြော်ငြာ ဖျက်မည်'), message: `"${a.title}" ကို ဖျက်မည်လား?`, danger: true, okText: t('ဖျက်မည်') }))) return;
    try { await api.del(`/api/announcements/${a.id}`); toast(t('ဖျက်ပြီးပါပြီ')); load(); }
    catch (e) { toast(e.message, 'error'); }
  };

  const banners = items.filter((a) => a.placement === 'banner');
  const news = items.filter((a) => a.placement === 'news');
  const row = (a) => (
    <tr key={a.id}>
      <td>
        <div className="col" style={{ gap: 1 }}>
          <span className="bold">{a.title}</span>
          {a.message && <span className="text-xs muted" style={{ maxWidth: 380, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.message}</span>}
        </div>
      </td>
      <td><span className={`badge ${a.placement === 'banner' ? 'badge-rent' : 'badge-available'}`}>{placementLabel(a.placement, placements)}</span></td>
      <td className="text-sm muted">{a.image ? t('🖼️ ပါ') : ''}{a.video ? t(' 🎬 ပါ') : ''}{(!a.image && !a.video) ? '—' : ''}{a.link ? ` · 🔗 ${a.link.replace(/^https?:\/\//, '').slice(0, 24)}` : ''}</td>
      <td className="text-sm muted">{fmtDateTime(a.updated_at || a.created_at)}</td>
      <td><span className={`badge ${a.active ? 'badge-available' : 'badge-cancelled'}`}>{a.active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}</span></td>
      <td>
        <div className="row" style={{ gap: 5 }}>
          <button className="btn btn-sm btn-outline" onClick={() => toggleActive(a)}>{a.active ? t('ပိတ်မည်') : t('ဖွင့်မည်')}</button>
          <button className="icon-btn" aria-label={t('ပြင်ရန်')} onClick={() => { setEditing(a); setShowForm(true); }}><IconEdit /></button>
          <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} onClick={() => del(a)}><IconTrash /></button>
        </div>
      </td>
    </tr>
  );

  return (
    <>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('ကြော်ငြာများ')}</h1>
          <div className="muted text-sm">{t('Website (Customer View) မှာ ပြမည့် ကြော်ငြာ Banner နှင့် သတင်းများ — Banner က ပင်မစာမျက်နှာ အပေါ်ဘက်တွင် slider အဖြစ်၊ သတင်းများက သတင်းကဏ္ဍတွင် ပြမည်')}</div>
          <div className="text-xs muted" style={{ marginTop: 4 }}>{t('ဖွင့်ထား (active) ဖြစ်မှသာ Website တွင် ပေါ်မည် · စီစဉ်ထားသော order (sort) အတိုင်း ပြမည်')}</div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setShowForm(true); }}><IconPlus />{t('အသစ်ထည့်ရန်')}</button>
      </div>
      <div className="table-wrap">
        <div className="table-scroll">
          <table className="data-table">
            <ResizeCols n={6} colWidths={colWidths} />
            <thead><tr>
              <th style={{ minWidth: colWidths[0] }}>{t('ခေါင်းစဉ်')}<ResizeHandle idx={0} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[1] }}>{t('နေရာ')}<ResizeHandle idx={1} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[2] }}>{t('ပုံ/လင့်')}<ResizeHandle idx={2} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[3] }}>{t('နောက်ဆုံးပြင်ချိန်')}<ResizeHandle idx={3} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[4] }}>{t('အခြေအနေ')}<ResizeHandle idx={4} onResize={startResize} /></th>
              <th style={{ minWidth: colWidths[5] }}>{t('လုပ်ဆောင်ချက်')}<ResizeHandle idx={5} onResize={startResize} /></th>
            </tr></thead>
            <tbody>
              {items.map(row)}
            </tbody>
          </table>
          <TableMoreHint />
        </div>
        {!items.length && <div className="empty"><IconTag /><h3>{t('ကြော်ငြာ/သတင်း မရှိသေးပါ')}</h3><p className="text-sm muted">{t('"အသစ်ထည့်ရန်" ဖြင့် စတင်ပါ')}</p></div>}
      </div>
      {banners.length > 0 && <div className="hint mt-2">Banner {banners.length} ခု — Website ပင်မစာမျက်နှာတွင် slider အဖြစ် လည်နေမည်</div>}
      {news.length > 0 && <div className="hint">{t('သတင်း')} {news.length} {t('ခု — Website ပင်မစာမျက်နှာတွင် "သတင်းနှင့် ကြေညာချက်များ" ကဏ္ဍ၌ ပြမည်')}</div>}

      {/* Placement စာရင်းများ — နေရာရွေးပြီး ဖွင့်/ပိတ်နိုင်သည် */}
      <div className="card card-pad" style={{ marginTop: 18 }}>
        <div className="card-title"><span className="s-icon">📌</span> နေရာစာရင်းများ (Placement)
          <span className="section-sub">{t('ကြော်ငြာ/သတင်း ပြသမည့်နေရာကို ရွေးပါ — အကွက်နှိပ်ရုံဖြင့် ဖွင့်/ပိတ်နိုင်သည်')}</span>
        </div>
        <div className="placement-grid">
          {PLACEMENT_PRESETS.map((p) => {
            const on = placements.some((x) => String(x).split(':')[0] === p.key);
            return (
              <label key={p.key} className={`placement-opt ${on ? 'on' : ''} ${p.locked ? 'locked' : ''}`}>
                <input type="checkbox" checked={on} disabled={p.locked} onChange={() => togglePlacement(p)} />
                <span className="placement-icon">{p.icon}</span>
                <span className="placement-body">
                  {/* 🌐 ပြသစာသားသာ ဘာသာပြန် — p.label/p.desc မူရင်းများက သိမ်းသည့် တန်ဖိုး (list ထဲ key:label) ဖြစ်သဖြင့် မထိ */}
                  <span className="placement-label">{t(p.label)}</span>
                  <span className="placement-desc">{t(p.desc)}</span>
                </span>
                <span className="placement-state">{p.locked ? t('🔒 အမြဲဖွင့်') : on ? t('✓ ဖွင့်ထား') : t('ပိတ်ထား')}</span>
              </label>
            );
          })}
        </div>
        <div className="row" style={{ gap: 14, alignItems: 'flex-start', flexWrap: 'wrap', marginTop: 14 }}>
          <div style={{ flex: '1 1 380px', minWidth: 280 }}>
            <div className="text-sm muted" style={{ marginBottom: 6 }}>{t('ကိုယ်ပိုင် (custom) နေရာ ထည့်လိုလျှင် —')}<code>{t('key:နာမည်')}</code>{t('ပုံစံ')}</div>
            <ListEditor value={placements} onChange={setPlacements} placeholder={t("ဥပမာ — partner:လုပ်ဖော်ကိုင်ဖက် ကြေညာချက်များ")} maxLength={60} />
            <div className="hint" style={{ marginTop: 8 }}>
              <b>banner</b>{t('နှင့်')}<b>news</b> ကို မဖျက်ပါနှင့် — ၎င်းတို့က ပင်မစာမျက်နှာ၏ slider နှင့် သတင်းကဏ္ဍ အဖြစ် အထူးပြသသည်။
              ရွေးထားသော အခြားနေရာများတွင် ကြော်ငြာ/သတင်း ရှိပါက Website ပင်မစာမျက်နှာတွင် ခေါင်းစဉ်တပ်ထားသော အပိုင်းနှင့် သီးသန့်စာမျက်နှာ (/ad/&lt;key&gt;) ပေါ်မည်
            </div>
          </div>
          <div style={{ alignSelf: 'flex-end' }}>
            <button className="btn btn-primary" onClick={savePlacements}>{t('💾 နေရာစာရင်းများ သိမ်းမည်')}</button>
          </div>
        </div>
      </div>

      <AnnouncementFormModal open={showForm} onClose={() => setShowForm(false)} editing={editing} placements={placements} onSaved={() => { setShowForm(false); load(); }} />
    </>
  );
}

function AnnouncementFormModal({ open, onClose, editing, placements, onSaved }) {
  const { t } = useLang();
  const { toast } = useToast();
  const fileRef = useRef(null);
  const videoRef = useRef(null);
  const [form, setForm] = useState({ title: '', message: '', link: '', image: '', video: '', placement: 'banner', sort_order: 1, active: true });
  // 🌐 English/中文 ဘာသာပြန် (i18n JSONB) — မြန်မာ မူရင်း ကော်လံများ မထိ
  const [i18n, setI18n] = useState({});
  useEffect(() => {
    if (open) setForm(editing
      ? { title: editing.title, message: editing.message || '', link: editing.link || '', image: editing.image || '', video: editing.video || '', placement: editing.placement || 'banner', sort_order: editing.sort_order ?? 1, active: editing.active }
      : { title: '', message: '', link: '', image: '', video: '', placement: 'banner', sort_order: 1, active: true });
    if (open) setI18n(editing?.i18n && typeof editing.i18n === 'object' && !Array.isArray(editing.i18n) ? editing.i18n : {});
  }, [open, editing]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const uploadImage = async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api.upload('/api/announcements/image', fd);
      set('image', res.image);
      toast(t('ပုံ တင်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  const uploadVideo = async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api.upload('/api/announcements/video', fd);
      set('video', res.video);
      toast(t('ဗီဒီယို တင်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };

  const submit = async () => {
    if (!form.title.trim()) { toast('ခေါင်းစဉ် ထည့်ပါ', 'warning'); return; }
    try {
      // 🌐 ဘာသာပြန် ဖြည့်ထားလျှင် ပါပို့ — မဖြည့်လျှင် မပို့ (အဟောင်း အတိုင်း ကျန်)
      const payload = Object.keys(i18n).length ? { ...form, i18n } : form;
      if (editing) await api.put(`/api/announcements/${editing.id}`, payload);
      else await api.post('/api/announcements', payload);
      toast(editing ? t('ပြင်ဆင်ပြီးပါပြီ') : t('ထည့်ပြီးပါပြီ — Website တွင် ချက်ချင်း ပေါ်ပါမည်'));
      onSaved();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <Modal open={open} onClose={onClose} title={editing ? t('ကြော်ငြာ/သတင်း ပြင်ဆင်ရန်') : t('ကြော်ငြာ/သတင်း အသစ်')} size="lg"
      footer={<div className="row"><button className="btn btn-ghost" onClick={onClose}>{t('ပိတ်မည်')}</button><button className="btn btn-primary" onClick={submit}>{t('သိမ်းမည်')}</button></div>}>
      <div className="grid grid-2">
        <TranslatableInput
          field="title"
          label={t('ခေါင်းစဉ်')}
          required
          value={form.title}
          onChange={(v) => set('title', v)}
          i18n={i18n}
          onI18nChange={setI18n}
          placeholder={t("ဥပမာ — အိမ်ခြံမြေအသစ်များ တင်ပြီးပါပြီ")}
        />
        <div className="field"><label>{t('နေရာ (Placement)')}</label>
          <SearchableSelect options={(placements && placements.length ? placements : [t('banner:ပင်မစာမျက်နှာ Banner (slider)'), t('news:သတင်းကဏ္ဍ (ကတ်ပုံစံ)')]).map((p) => {
            const key = String(p).split(':')[0];
            const label = String(p).includes(':') ? String(p).split(':').slice(1).join(':') : p;
            return { value: key, label };
          })} value={form.placement} onChange={(v) => set('placement', v)} placeholder={t("နေရာ")} />
          <div className="hint">{t('နေရာစာရင်းကို အောက်ရှိ "နေရာစာရင်းများ (Placement)" မှ စိတ်ကြိုက် ထပ်ထည့်နိုင်သည်')}</div>
        </div>
        <TranslatableInput
          field="message"
          label={t('အသေးစိတ် ဖော်ပြချက်')}
          value={form.message}
          onChange={(v) => set('message', v)}
          i18n={i18n}
          onI18nChange={setI18n}
          multiline
          rows={4}
          placeholder={t("Website မှာ ပြမည့် အကြောင်းအရာ…")}
        />
        <div className="field"><label>{t('လင့် (Link)')}<span className="text-xs muted">{t('— နှိပ်ရင် သွားမည့်နေရာ')}</span></label>
          <input className="input" value={form.link} onChange={(e) => set('link', e.target.value)} placeholder={t("ဥပမာ — /properties သို့မဟုတ် https://…")} />
        </div>
        <div className="field"><label>{t('စီစဉ်မှု (Sort Order) — နံပါတ်ငယ်က အရင်ပြ')}</label><input className="input" type="number" min="0" value={form.sort_order} onChange={(e) => set('sort_order', e.target.value)} /></div>
        <div className="field">
          <label>{t('ပုံ (Banner/သတင်းအတွက် ရုပ်ပုံ)')}</label>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-outline btn-sm" type="button" onClick={() => fileRef.current?.click()}>{t('🖼️ ပုံတင်ရန်')}</button>
            {form.image && <button className="btn btn-ghost btn-sm" type="button" onClick={() => set('image', '')}>{t('ဖယ်မည်')}</button>}
            <input ref={fileRef} type="file" hidden accept="image/*" onChange={(e) => e.target.files[0] && uploadImage(e.target.files[0])} />
          </div>
          {form.image && <img src={form.image} alt="" style={{ width: 220, maxHeight: 110, objectFit: 'cover', borderRadius: 10, marginTop: 8, border: '1px solid var(--border)' }} />}
          <div className="hint">{t('ပုံမထည့်ပါက Banner က brand အရောင်နောက်ခံဖြင့် ပြမည်')}</div>
        </div>
        <div className="field">
          <label>{t('ဗီဒီယို (Banner/သတင်းအတွက် — optional)')}</label>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-outline btn-sm" type="button" onClick={() => videoRef.current?.click()}>{t('🎬 ဗီဒီယိုတင်ရန်')}</button>
            {form.video && <button className="btn btn-ghost btn-sm" type="button" onClick={() => set('video', '')}>{t('ဖယ်မည်')}</button>}
            <input ref={videoRef} type="file" hidden accept="video/*" onChange={(e) => e.target.files[0] && uploadVideo(e.target.files[0])} />
          </div>
          {form.video && <video src={form.video} controls style={{ width: 260, maxHeight: 140, borderRadius: 10, marginTop: 8, background: '#000', display: 'block' }} />}
          <div className="hint">{t('ဗီဒီယို ထည့်ပါက Banner မှာ နောက်ခံအဖြစ် အလိုအလျောက် (အသံပိတ်) ဖွင့်ပြမည်၊ သတင်းမှာ ကြည့်ရှုနိုင်သော player အဖြစ် ပြမည် — ပုံနှင့် နှစ်မျိုးလုံး ထည့်ထားပါက ဗီဒီယိုကို ဦးစားပေးပြမည်')}</div>
        </div>
      </div>
      <label className="row" style={{ gap: 8, cursor: 'pointer', marginTop: 8 }}>
        <input type="checkbox" className="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} />
        Website မှာ ပြရန် (active)
      </label>
    </Modal>
  );
}
