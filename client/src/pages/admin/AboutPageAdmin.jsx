import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { IconPlus, IconTrash, IconMonitor, IconSmartphone } from '../../components/Icons.jsx';
import { KNOWLEDGE_COVERS } from '../../lib/knowledgeCategories.js';

// Website About စာမျက်နှာ — မူလ (default) "ဘာကြောင့် ရွေးချယ်သင့်သလဲ" အချက်များ
// (SiteAbout.jsx နှင့် ကိုက်ညီ — admin မပြင်ရသေးလျှင် ဤအတိုင်း ပြသည်)
const DEFAULT_TRUST = [
  { icon: '✅', title: 'လိုင်စင်ရ အိမ်ခြံမြေ ဝန်ဆောင်မှု', text: 'တရားဝင် မှတ်ပုံတင်ထားသော အိမ်ခြံမြေ အကျိုးဆောင် ဝန်ဆောင်မှု' },
  { icon: '📍', title: 'မြေပုံပေါ်တွင် နေရာအတိအကျ', text: 'အိမ်ခြံမြေတိုင်းကို မြေပုံပေါ်တွင် နေရာအတိအကျ ပြသသည်' },
  { icon: '🤝', title: 'ပွင့်လင်းသော ဈေးနှုန်း', text: 'ဈေးနှုန်း အချက်အလက်များကို ပွင့်လင်းမြင်သာစွာ ဖော်ပြသည်' },
  { icon: '⏱️', title: 'မြန်ဆန်သော တုံ့ပြန်မှု', text: 'မေးမြန်းချက်တိုင်းကို မြန်ဆန်စွာ တုံ့ပြန်သည်' },
];

function parseTrust(raw) {
  try {
    const arr = JSON.parse(raw || '[]');
    if (Array.isArray(arr)) {
      return arr
        .filter((x) => x && typeof x === 'object')
        .map((x) => ({ icon: x.icon || '✅', title: String(x.title || ''), text: String(x.text || '') }));
    }
  } catch { /* invalid JSON — default သုံးမည် */ }
  return [];
}

export default function AboutPageAdmin() {
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { settings, refresh } = useSettings();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [about, setAbout] = useState('');
  const [trust, setTrust] = useState(DEFAULT_TRUST.map((x) => ({ ...x })));
  const [flashIdx, setFlashIdx] = useState(null);
  // 🎨 အိုင်ကွန် ရွေးသည့် panel — တစ်ချိန်တည်း တစ်ခုသာ ဖွင့်သည် (အပေါ်တစ်ခု ဖွင့်ထားပြီး အောက်တစ်ခု ဖွင့်လျှင် အပေါ်က အလိုအလျောက် ပိတ်သည်)
  const [iconPickerIdx, setIconPickerIdx] = useState(null);
  // 👁️ Live preview မြင်ကွင်း — 'desktop' (အပြည့်အကျယ်) သို့မဟုတ် 'phone' (ဖုန်း အကျယ် 390px)
  const [previewDevice, setPreviewDevice] = useState('desktop');
  // 💾 မသိမ်းရသေးသည့် ပြင်ဆင်မှု ခြေရာခံ — baseline = နောက်ဆုံး ဖွင့်/သိမ်းထားသော အခြေအနေ (isDirty ၏ အခြေခံ)
  const [baseline, setBaseline] = useState({ about: '', trust: DEFAULT_TRUST.map((x) => ({ ...x })) });
  const trustEditorRef = useRef(null);

  useEffect(() => {
    let on = true;
    api.get('/api/settings')
      .then((res) => {
        if (!on) return;
        const s = res.settings || {};
        const nextAbout = s.about || '';
        const parsed = parseTrust(s.about_trust);
        const nextTrust = parsed.length ? parsed : DEFAULT_TRUST.map((x) => ({ ...x }));
        setAbout(nextAbout);
        setTrust(nextTrust);
        // ဖွင့်ချိန်ကို baseline အဖြစ် သတ်မှတ် — ထိုအခြေအနေနှင့် ကွဲလျှင် “မသိမ်းရသေး” ပြမည်
        setBaseline({ about: nextAbout, trust: nextTrust });
        setLoading(false);
      })
      .catch((e) => { if (on) { toast(e.message, 'error'); setLoading(false); } });
    return () => { on = false; };
  }, [toast]);

  const setTrustAt = (i, k, v) => setTrust((arr) => arr.map((it, idx) => (idx === i ? { ...it, [k]: v } : it)));
  const addTrust = () => {
    const idx = trust.length; // ထပ်မည့် row ၏ index
    setTrust((arr) => [...arr, { icon: '✅', title: '', text: '' }]);
    // နှိပ်လိုက်တာနဲ့ မြင်သာစေရန် — new row ကို မြင်အောင် scroll + title ကို focus + ခဏ highlight
    setFlashIdx(idx);
    setTimeout(() => setFlashIdx(null), 1500);
    setTimeout(() => {
      const el = trustEditorRef.current;
      if (!el) return;
      const rows = el.querySelectorAll('.trust-editor-row');
      const last = rows[rows.length - 1];
      if (!last) return;
      last.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const title = last.querySelector('input[placeholder*="ခေါင်းစဉ်"]') || last.querySelector('input');
      if (title) title.focus();
    }, 40);
  };
  const removeTrust = (i) => {
    setIconPickerIdx(null); // row ဖျက်လျှင် ဖွင့်ထားသည့် panel လည်း ပိတ် (index ရွေ့သွားသဖြင့် မှားယွင်း မပေါ်စေရန်)
    setTrust((arr) => arr.filter((_, idx) => idx !== i));
  };

  // 🖱️ panel အပြင် နှိပ် / Esc နှိပ်လျှင် ပိတ်
  useEffect(() => {
    if (iconPickerIdx === null) return undefined;
    const onDown = (e) => {
      if (e.target && e.target.closest && e.target.closest('.trust-icon-picker')) return;
      setIconPickerIdx(null);
    };
    const onKey = (e) => { if (e.key === 'Escape') setIconPickerIdx(null); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [iconPickerIdx]);

  const save = async () => {
    setSaving(true);
    try {
      // အလွတ်ဖြစ်နေသော အချက်များကို သိမ်းမထား (Website မှာ အလွတ် card မပေါ်စေရန်)
      const kept = trust.filter((x) => x.title.trim() || x.text.trim());
      await api.put('/api/settings', {
        about,
        about_trust: JSON.stringify(kept),
      });
      toast(t('About စာမျက်နှာ သိမ်းပြီးပါပြီ — Website မှာ ချက်ချင်း သက်ရောက်ပါပြီ'));
      refresh();
      // သိမ်းပြီးလျှင် baseline ကို လက်ရှိအတိုင်း ပြန်သတ်မှတ် — “မသိမ်းရသေး” badge ပျက်သွားစေရန်
      setBaseline({ about, trust });
    } catch (e) { toast(e.message, 'error'); }
    finally { setSaving(false); }
  };

  // 💾 မသိမ်းရသေးသည့် ပြင်ဆင်မှု ရှိ/မရှိ — လက်ရှိ ခုံး/စာရင်းကို baseline နှင့် နှိုင်းယှဉ်
  const isDirty = useMemo(
    () => about !== baseline.about || JSON.stringify(trust) !== JSON.stringify(baseline.trust),
    [about, trust, baseline]
  );

  // ↩️ မူလအတိုင်း ပြန်ထား — မသိမ်းရသေးသော ပြင်ဆင်မှုအားလုံးကို ပယ်ဖျက်၍ baseline (နောက်ဆုံးသိမ်းထားသည့်) အတိုင်း ပြန်ထား
  const resetToBaseline = () => {
    setAbout(baseline.about);
    setTrust(baseline.trust.map((x) => ({ ...x })));
    toast(t('မသိမ်းရသေးသော ပြင်ဆင်မှုများကို ပယ်ဖျက်ပြီးပါပြီ'));
  };

  // 🏭 Factory default ပြန်ထား — About စာသားကို ဗလာ + trust card များကို hard-coded DEFAULT_TRUST အတိုင်း ပြန်ထား
  //   ⚠️ custom အကြောင်းအရာ ပျက်နိုင်သဖြင့် in-app confirm (danger) ဖြင့် အတည်ပြုမှသာ လုပ် — server ပေါ်တွင် Save မလုပ်မချင်း မပြောင်းသေး
  const resetToFactory = async () => {
    if (!(await confirm({
      title: t('မူလ (default) အတိုင်း ပြန်ထားမည်'),
      message: t('About စာသားနှင့် "ဘာကြောင့် ရွေးချယ်သင့်သလဲ" အချက်များကို မူလအတိုင်း ပြန်ထားမည် — သင် ပြင်ထားသော အကြောင်းအရာများ ပျက်သွားမည် ("သိမ်းမည်" မနှိပ်မချင်း Website တွင် မပြောင်းသေး)'),
      danger: true,
      okText: t('ပြန်ထားမည်'),
    }))) return;
    setAbout('');
    setTrust(DEFAULT_TRUST.map((x) => ({ ...x })));
    toast(t('မူလ (default) အတိုင်း ပြန်ထားပြီးပါပြီ — Website တွင် သက်ရောက်ရန် "သိမ်းမည်" နှိပ်ပါ'));
  };

  // 🚪 မသိမ်းရသေးပါက tab ပိတ်/refresh တွင် browser က အတည်ပြုချက် တောင်း (အမှားတင်မှု ကာကွယ်)
  useEffect(() => {
    if (!isDirty) return undefined;
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  if (loading) return <PageSkeleton variant="form" />;

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('About စာမျက်နှာ')}</h1>
          <div className="muted text-sm">{t('Website ၏ About (အကြောင်း) စာမျက်နှာတွင် ပြသမည့် အကြောင်းအရာများ — သိမ်းလိုက်တာနဲ့ ချက်ချင်း သက်ရောက်သည်')}</div>
        </div>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          {/* 💾 မသိမ်းရသေးသည့် ပြင်ဆင်မှု indicator — baseline နှင့် ကွဲမှသာ ပေါ် */}
          {isDirty && (
            <span className="badge badge-pending" title={t('ဤစာမျက်နှာတွင် မသိမ်းရသေးသော ပြင်ဆင်မှု ရှိသည်')}>
              ● {t('ပြင်ဆင်မှု မသိမ်းရသေးပါ')}
            </span>
          )}
          {/* ↩️ မူလအတိုင်း ပြန်ထား — မသိမ်းရသေးပါကသာ ပေါ် */}
          {isDirty && (
            <button className="btn btn-outline btn-sm" onClick={resetToBaseline}>
              {t('မသိမ်းရသေးသည့်အတိုင်း ပြန်ထားမည်')}
            </button>
          )}
          {/* 🏭 Factory default — custom အကြောင်းအရာကို မူလ DEFAULT_TRUST အတိုင်း ပြန်ထား (confirm ပါ) */}
          <button className="btn btn-outline btn-sm" onClick={resetToFactory} title={t('About စာသားနှင့် အချက်များကို မူလ (default) အတိုင်း ပြန်ထားမည်')}>
            {t('မူလ (default) အတိုင်း ပြန်ထားမည်')}
          </button>
          <button className="btn btn-primary btn-sm" onClick={save} disabled={saving}>
            {saving ? t('သိမ်းနေသည်...') : t('သိမ်းမည်')}
          </button>
        </div>
      </div>

      {/* 📱 `minmax(360px, 1fr)` သည် ဖုန်း (360px အောက်) တွင် ကော်လံကို 360px သတ်မှတ်သဖြင့် စာမျက်နှာ ညာဘက် ဖြတ်ခံရ — `min(360px, 100%)` ဖြင့် ကျဉ်းသည့် မျက်နှာပြင်တွင် လိုက်လျောညီထွေ */}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', alignItems: 'start', gap: 16 }}>
        <div className="col" style={{ gap: 16 }}>
          <div className="card card-pad">
            <div className="card-title"><span className="s-icon">📖</span>{t('ကုမ္ပဏီအကြောင်း')}</div>
            <div className="field">
              <label>{t('About / ကုမ္ပဏီမိတ်ဆက်')}</label>
              <textarea
                className="textarea"
                rows={8}
                value={about}
                onChange={(e) => setAbout(e.target.value)}
                placeholder={t('Website About စာမျက်နှာတွင် ပြသမည့် ကုမ္ပဏီအကြောင်း ဖော်ပြချက်')}
              />
            </div>
            <div className="hint mt-1">{t('Website About စာမျက်နှာ၏ \"ကုမ္ပဏီအကြောင်း\" ကဏ္ဍတွင် ဤစာသားကို ပြသမည်')}</div>
          </div>

          <div className="card card-pad">
            <div className="row-between" style={{ gap: 8 }}>
              <div className="card-title" style={{ marginBottom: 0 }}><span className="s-icon">🤝</span>{t('\"ဘာကြောင့် ရွေးချယ်သင့်သလဲ\" အချက်များ')}</div>
              <button className="btn btn-outline btn-sm" onClick={addTrust}><IconPlus /> {t('အချက် ထည့်မည်')}</button>
            </div>
            <div className="muted text-sm mt-1">{t('Website About စာမျက်နှာတွင် ယုံကြည်စိတ်ချရမှု အချက်များအဖြစ် card များဖြင့် ပြသမည် — အနည်းဆုံး ၄ ခု အကြံပြုသည်')}</div>
            <div className="trust-editor mt-2" ref={trustEditorRef}>
              {trust.map((it, i) => (
                <div key={i} className={`trust-editor-row${flashIdx === i ? ' flash' : ''}`}>
                  <div className="row" style={{ gap: 8, alignItems: 'center', width: '100%' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="kn-tile" style={{ width: 32, height: 32, fontSize: 16, flexShrink: 0 }}>{it.icon || '✅'}</span>
                      {/* 🎨 `<details>` အစား state ဖြင့် ထိန်းသည် — `<details>` ဆိုလျှင် တစ်ခုချင်း သီးခြား ဖွင့်နေသဖြင့်
                          အပေါ်တစ်ခု မပိတ်ဘဲ နှစ်ခု ပြိုင်တူ ပွင့်နေတတ်သည် */}
                      <div className="trust-icon-picker" style={{ position: 'relative' }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          style={{ padding: '4px 8px' }}
                          onClick={() => setIconPickerIdx(iconPickerIdx === i ? null : i)}
                          aria-expanded={iconPickerIdx === i}
                          aria-haspopup="true"
                        >
                          {t('ပြောင်းမည်')}
                        </button>
                        {/* ⬜ panel နောက်ခံ — ယခင် `var(--card)` သည် CSS တွင် မသတ်မှတ်ထားသဖြင့်
                            background အလွတ် ဖြစ်၍ ဖောင် စာသားများ icon များ အောက်မှ ထွင်းမြင်နေခဲ့သည် — `var(--surface)` ဖြင့် အလုံအခွံ ဖြစ်စေသည် */}
                        {iconPickerIdx === i && (
                          <div style={{ position: 'absolute', zIndex: 10, top: '100%', left: 0, marginTop: 4, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 8, boxShadow: 'var(--shadow)' }}>
                            <div className="kn-cover-picker" style={{ maxWidth: 220 }}>
                              {KNOWLEDGE_COVERS.map((c) => (
                                <button
                                  key={c.icon}
                                  type="button"
                                  className={`kn-cover-opt${it.icon === c.icon ? ' selected' : ''}`}
                                  style={{
                                    // 🎨 `transparent` ဖြင့် ရောလျှင် ခလုတ်များ ကိုယ်တိုင် ထွင်းမြင်နေသဖြင့် ဖောင် စာသား ထိုးထွက်လာ
                                    background: `color-mix(in srgb, ${c.color} 13%, var(--surface))`,
                                    color: c.color,
                                    boxShadow: it.icon === c.icon ? `0 0 0 2px var(--surface), 0 0 0 4px ${c.color}` : 'none',
                                  }}
                                  onClick={() => { setTrustAt(i, 'icon', c.icon); setIconPickerIdx(null); }}
                                  title={c.icon}
                                  aria-label={c.icon}
                                >
                                  {c.icon}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                    <input
                      className="input"
                      value={it.title}
                      onChange={(e) => setTrustAt(i, 'title', e.target.value)}
                      placeholder={t('ခေါင်းစဉ် — ဥပမာ လိုင်စင်ရ ဝန်ဆောင်မှု')}
                    />
                    <button className="icon-btn danger" aria-label={t('ဖျက်မည်')} title={t('ဖျက်မည်')} onClick={() => removeTrust(i)}><IconTrash /></button>
                  </div>
                  <textarea
                    className="textarea"
                    rows={2}
                    style={{ marginTop: 6 }}
                    value={it.text}
                    onChange={(e) => setTrustAt(i, 'text', e.target.value)}
                    placeholder={t('အတိုအကျဉ်း ဖော်ပြချက်')}
                  />
                </div>
              ))}
            </div>
            <div className="hint mt-2">{t('အကွက်လွတ် ထားထားသော အချက်များကို သိမ်းသော် ချန်လှပ်ပါမည်')}</div>
          </div>
        </div>

        {/* 👁️ Live preview — ရိုက်ထည့်သည်နှင့် ချက်ချင်း ပြသည် (Website ၏ About စာမျက်နှာ ပုံစံအတိုင်း) */}
        <div className="col" style={{ gap: 16, position: 'sticky', top: 72, alignSelf: 'start' }}>
          <div className="card card-pad">
            <div className="row-between" style={{ gap: 8 }}>
              <div className="card-title" style={{ marginBottom: 0 }}><span className="s-icon">👁️</span>{t('Website တွင် ပြသပုံ')}</div>
              <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                {/* 📱/🖥️ — ဖုန်း နှင့် Desktop မြင်ကွင်း လှည့်ကြည့်ရန် */}
                <div className="preview-device-toggle" role="group" aria-label={t('မြင်ကွင်း ရွေးရန် — ဖုန်း သို့မဟုတ် Desktop')}>
                  <button
                    type="button"
                    aria-pressed={previewDevice === 'desktop'}
                    onClick={() => setPreviewDevice('desktop')}
                    title={t('Desktop မြင်ကွင်း')}
                    aria-label={t('Desktop မြင်ကွင်း')}
                  >
                    <IconMonitor />
                  </button>
                  <button
                    type="button"
                    aria-pressed={previewDevice === 'phone'}
                    onClick={() => setPreviewDevice('phone')}
                    title={t('ဖုန်း မြင်ကွင်း')}
                    aria-label={t('ဖုန်း မြင်ကွင်း')}
                  >
                    <IconSmartphone />
                  </button>
                </div>
                <span className="badge badge-neutral">{t('Live Preview')}</span>
              </div>
            </div>
            <div className="muted text-sm mt-1">{t('ရိုက်ထည့်သည်နှင့် ဤနေရာတွင် ချက်ချင်း ပြောင်းသည် — “သိမ်းမည်” နှိပ်မှသာ Website မှာ တကယ် သက်ရောက်မည်')}</div>
            <div className={`about-preview-frame mt-2${previewDevice === 'phone' ? ' is-phone' : ''}`}>
              <div className="about-hero" style={{ padding: '18px 14px 8px' }}>
                <div className="about-hero-logo" style={{ marginBottom: 8 }}>
                  <img src={settings?.logo || '/icons/umtk-logo.png'} alt={settings?.company_name || 'UMTK Real Estate'} style={{ maxWidth: 56, maxHeight: 56 }} />
                </div>
                <h1 style={{ fontSize: 18 }}>{settings?.company_name || 'UMTK Real Estate'}</h1>
                {settings?.tagline ? <div className="about-hero-tagline" style={{ fontSize: 12 }}>{settings.tagline}</div> : null}
              </div>
              <div className="about-block" style={{ marginTop: 0, padding: '0 14px 12px' }}>
                <h2 style={{ fontSize: 13, marginBottom: 6 }}>{t('ကုမ္ပဏီအကြောင်း')}</h2>
                <p className="about-story" style={{ fontSize: 12.5, lineHeight: 1.8 }}>{about || t('အိမ်၊ ခြံ၊ မြေ အကျိုးဆောင်။ ယုံကြည်စိတ်ချရသော ဝန်ဆောင်မှု။')}</p>
              </div>
              <div className="about-block" style={{ marginTop: 0, padding: '0 14px 14px' }}>
                <h2 style={{ fontSize: 13, marginBottom: 6 }}>{t('ဘာကြောင့် ကျွန်ုပ်တို့ကို ရွေးချယ်သင့်သလဲ')}</h2>
                {trust.filter((x) => x.title.trim() || x.text.trim()).length === 0 ? (
                  <div className="muted text-sm">{t('အချက် မရှိသေးပါ')}</div>
                ) : (
                  <div className="about-trust-grid" style={{ gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
                    {trust.filter((x) => x.title.trim() || x.text.trim()).map((it, i) => (
                      <div key={i} className="about-trust-card" style={{ padding: '10px 12px', gap: 4 }}>
                        <span className="about-trust-ico" style={{ fontSize: 18 }}>{it.icon || '✅'}</span>
                        <div className="bold" style={{ fontSize: 12 }}>{it.title}</div>
                        <div className="muted" style={{ fontSize: 11, lineHeight: 1.6 }}>{it.text}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
