import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import { IconPlus, IconTrash, IconEye } from '../../components/Icons.jsx';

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
  const { refresh } = useSettings();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [about, setAbout] = useState('');
  const [trust, setTrust] = useState(DEFAULT_TRUST.map((x) => ({ ...x })));
  const [flashIdx, setFlashIdx] = useState(null);
  const trustEditorRef = useRef(null);

  useEffect(() => {
    let on = true;
    api.get('/api/settings')
      .then((res) => {
        if (!on) return;
        const s = res.settings || {};
        setAbout(s.about || '');
        const parsed = parseTrust(s.about_trust);
        setTrust(parsed.length ? parsed : DEFAULT_TRUST.map((x) => ({ ...x })));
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
  const removeTrust = (i) => setTrust((arr) => arr.filter((_, idx) => idx !== i));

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
    } catch (e) { toast(e.message, 'error'); }
    finally { setSaving(false); }
  };

  if (loading) return <PageSkeleton variant="form" />;

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('About စာမျက်နှာ')}</h1>
          <div className="muted text-sm">{t('Website ၏ About (အကြောင်း) စာမျက်နှာတွင် ပြသမည့် အကြောင်းအရာများ — သိမ်းလိုက်တာနဲ့ ချက်ချင်း သက်ရောက်သည်')}</div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-outline btn-sm" onClick={() => window.open('/about', '_blank')}>
            <IconEye /> {t('Website မှာ ကြည့်ရန်')}
          </button>
          <button className="btn btn-primary btn-sm" onClick={save} disabled={saving}>
            {saving ? t('သိမ်းနေသည်...') : t('သိမ်းမည်')}
          </button>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', alignItems: 'start' }}>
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
                    <input
                      className="input trust-editor-icon"
                      value={it.icon}
                      onChange={(e) => setTrustAt(i, 'icon', e.target.value)}
                      title={t('အိုင်ကွန် (emoji)')}
                    />
                    <input
                      className="input"
                      value={it.title}
                      onChange={(e) => setTrustAt(i, 'title', e.target.value)}
                      placeholder={t('ခေါင်းစဉ် — ဥပမာ လိုင်စင်ရ ဝန်ဆောင်မှု')}
                      style={{ flex: 1 }}
                    />
                    <button className="icon-btn danger" title={t('ဖျက်မည်')} onClick={() => removeTrust(i)}><IconTrash /></button>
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

        <div className="col" style={{ gap: 16 }}>
          <div className="card card-pad">
            <div className="card-title"><span className="s-icon">⭐</span>{t('ဖောက်သည်ချီးကျူးစာများ')}</div>
            <p className="text-sm muted">{t('About စာမျက်နှာ၏ \"ဖောက်သည်များ၏ ချီးကျူးစာများ\" ကဏ္ဍကို sidebar → Website → ⭐ ဖောက်သည်ချီးကျူးစာများ စာမျက်နှာ တွင် စီမံသည် (ထည့်/ပြင်/ဖျက် + အတည်ပြု approve)')}</p>
            <Link to="/app/admin" className="btn btn-outline btn-sm"><IconPlus /> {t('ဖောက်သည်ချီးကျူးစာများ စီမံရန်')}</Link>
          </div>

          <div className="card card-pad">
            <div className="card-title"><span className="s-icon">🏢</span>{t('Logo / ကုမ္ပဏီအမည်')}</div>
            <p className="text-sm muted">{t('About စာမျက်နှာ၏ ထိပ်ဆုံး (Hero) — logo + ကုမ္ပဏီအမည် + tagline ကို ဆက်တင် → Brand tab တွင် ပြင်ဆင်သည်')}</p>
            <Link to="/app/settings" className="btn btn-outline btn-sm"><IconPlus /> {t('Brand ဆက်တင်သို့ သွားရန်')}</Link>
          </div>

          <div className="card card-pad">
            <div className="card-title"><span className="s-icon">👁️</span>{t('ကြိုကြည့်ရှုမှု')}</div>
            <p className="text-sm muted">{t('သိမ်းပြီးပါက \"Website မှာ ကြည့်ရန်\" ဖြင့် လက်တွေ့ စစ်ဆေးနိုင်သည် — ကုမ္ပဏီအကြောင်း · ယုံကြည်စိတ်ချရမှု အချက်များ · ဖောက်သည်ချီးကျူးစာများ · ဆက်သွယ်ရန် အကုန် ပါဝင်သည်')}</p>
            <button className="btn btn-outline btn-sm" onClick={() => window.open('/about', '_blank')}><IconEye /> {t('Website မှာ ကြည့်ရန်')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
