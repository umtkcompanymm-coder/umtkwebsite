import { useState } from 'react';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import SocialLinks from '../../components/SocialLinks.jsx';
import { TYPE_LABELS, CURRENCIES } from '../../components/Labels.jsx';

export default function SiteContact() {
  const { settings } = useSettings() || {};
  const s = settings || {};
  const { toast } = useToast();
  const { t } = useLang();
  const [form, setForm] = useState({ name: '', phone: '', email: '', message: '' });
  const [busy, setBusy] = useState(false);
  // 🛒 ဝယ်လိုသည့် စာရင်း (Wanted) — buyer များက လိုချင်သော အိမ်ခြံမြေ တင် · agents များက ကြည့်၍ ကိုက်ညီသော စာရင်း ပို့နိုင်
  const [want, setWant] = useState({ name: '', phone: '', email: '', property_type: '', purpose: 'sale', region: '', township: '', budget_min: '', budget_max: '', currency: 'MMK', notes: '' });
  const [wantBusy, setWantBusy] = useState(false);

  const submitWanted = async (e) => {
    e.preventDefault();
    if (!want.name.trim()) { toast(t('အမည် ထည့်ပါ'), 'warning'); return; }
    if (!want.phone.trim() && !want.email.trim()) { toast(t('ဖုန်း သို့မဟုတ် အီးမေးလ် ထည့်ပါ'), 'warning'); return; }
    setWantBusy(true);
    try {
      const res = await api.post('/api/public/wanted', want);
      toast(res.message || t('ဝယ်လိုသည့် စာရင်း တင်ပြီးပါပြီ — မကြာမီ ဆက်သွယ်ပါမည်'));
      setWant({ name: '', phone: '', email: '', property_type: '', purpose: 'sale', region: '', township: '', budget_min: '', budget_max: '', currency: 'MMK', notes: '' });
    } catch (err) { toast(err.message, 'error'); } finally { setWantBusy(false); }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) { toast(t('အမည် ထည့်ပါ'), 'warning'); return; }
    if (!form.phone.trim() && !form.email.trim()) { toast(t('ဖုန်း သို့မဟုတ် အီးမေးလ် ထည့်ပါ'), 'warning'); return; }
    setBusy(true);
    try {
      await api.post('/api/public/inquiries', form);
      toast(t('ပေးပို့ပြီးပါပြီ — မကြာမီ ဆက်သွယ်ပါမည်'));
      setForm({ name: '', phone: '', email: '', message: '' });
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <section className="site-section">
      <h1>{t('ဆက်သွယ်ရန်')}</h1>
      <div className="sec-sub">{s.company_name || 'အိမ်ခြံမြေစနစ်'} {t('ကို ဆက်သွယ်ရန်')}</div>
      {/* ယုံကြည်စိတ်ချရမှု အချက် ၄ ခု — ကြည့်လိုက်တာနဲ့ Company ကို ယုံကြည်စိတ်ချစေရန် */}
      <div className="foot-trust contact-trust">
        <span className="ft-item"><span className="ft-ico">✅</span>{t('လိုင်စင်ရ အိမ်ခြံမြေ ဝန်ဆောင်မှု')}</span>
        <span className="ft-item"><span className="ft-ico">📍</span>{t('မြေပုံပေါ်တွင် နေရာအတိအကျ')}</span>
        <span className="ft-item"><span className="ft-ico">🤝</span>{t('ပွင့်လင်းသော ဈေးနှုန်း')}</span>
        <span className="ft-item"><span className="ft-ico">⏱️</span>{t('မြန်ဆန်သော တုံ့ပြန်မှု')}</span>
      </div>
      <div className="contact-grid">
        <div className="site-inquiry">
          {/* h2 — page h1 နောက် heading ဆက်ရန် (h1→h3 skip ကို ရှောင် — Lighthouse heading-order) */}
          <h2>{t('မက်ဆေ့ချ် ပေးပို့ရန်')}</h2>
          <form onSubmit={submit}>
            <div className="field"><label htmlFor="inq-name">{t('အမည် *')}</label><input id="inq-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="grid grid-2">
              <div className="field"><label htmlFor="inq-phone">{t('ဖုန်း')}</label><input id="inq-phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
              <div className="field"><label htmlFor="inq-email">{t('အီးမေးလ်')}</label><input id="inq-email" className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            </div>
            <div className="field"><label htmlFor="inq-msg">{t('မက်ဆေ့ချ်')}</label><textarea id="inq-msg" className="textarea" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></div>
            <button className="btn btn-primary btn-block" disabled={busy}>{busy ? t('ပေးပို့နေသည်…') : t('ပေးပို့မည်')}</button>
          </form>
        </div>

        <div className="card card-pad">
          <div className="card-title">{t('ကုမ္ပဏီ အချက်အလက်')}</div>
          <div className="col text-sm" style={{ gap: 14 }}>
            <div>
              <div className="text-3 text-xs bold">{t('ကုမ္ပဏီ')}</div>
              <div className="row" style={{ gap: 8, marginTop: 2 }}>
                {s.logo ? <img src={s.logo} alt="logo" style={{ width: 'var(--logo-size, 40px)', height: 'var(--logo-size, 40px)', borderRadius: 'var(--logo-radius, 22%)', padding: 'var(--logo-padding, 4px)', boxSizing: 'border-box', objectFit: 'cover', background: 'var(--logo-bg, transparent)' }} /> : null}
                <span className="bold" style={{ fontSize: 16 }}>{s.company_name || '—'}</span>
              </div>
            </div>
            {s.tagline && <div><div className="text-3 text-xs bold">Tagline</div><div>{s.tagline}</div></div>}
            {s.about && <div><div className="text-3 text-xs bold">{t('အကြောင်း')}</div><p style={{ margin: 0 }}>{s.about}</p></div>}
            <div className="text-3 text-xs bold" style={{ marginTop: 4 }}>{t('ဆက်သွယ်ရန်')}</div>
            <SocialLinks s={s} withPhoneEmail withAddress />
            {!s.phone && !s.email && !s.whatsapp && !s.viber && !s.telegram && !s.facebook && !s.address && (
              <span className="muted">{t('ဆက်သွယ်ရန် အချက်အလက် မရရှိနိုင်သေးပါ — မကြာမီ ထည့်သွင်းပေးပါမည်')}</span>
            )}
          </div>
        </div>
      </div>

      {/* 🛒 ဝယ်လိုသည့် စာရင်း (Wanted Listing) — buyer များက လိုချင်သော အိမ်ခြံမြေကို တင် · agents များက ကြည့်၍ ကိုက်ညီသော စာရင်း ပို့နိုင် */}
      <div className="site-inquiry" style={{ marginTop: 28 }}>
        <h2>🛒 {t('ဝယ်လိုသည့် စာရင်း တင်ရန် (Wanted)')}</h2>
        <p className="muted text-sm">{t('လိုချင်သော အိမ်ခြံမြေ အမျိုးအစား၊ နေရာ၊ ဘတ်ဂျက် ဖြည့်ပါ — အကျိုးဆောင် အဖွဲ့က ကိုက်ညီသော စာရင်းရှိလျှင် ဆက်သွယ်ပါမည်')}</p>
        <form onSubmit={submitWanted}>
          <div className="grid grid-2">
            <div className="field"><label htmlFor="want-name">{t('အမည် *')}</label><input id="want-name" className="input" value={want.name} onChange={(e) => setWant({ ...want, name: e.target.value })} /></div>
            <div className="grid grid-2" style={{ gap: 0 }}>
              <div className="field"><label htmlFor="want-phone">{t('ဖုန်း')}</label><input id="want-phone" className="input" value={want.phone} onChange={(e) => setWant({ ...want, phone: e.target.value })} /></div>
              <div className="field"><label htmlFor="want-email">{t('အီးမေးလ်')}</label><input id="want-email" className="input" type="email" value={want.email} onChange={(e) => setWant({ ...want, email: e.target.value })} /></div>
            </div>
          </div>
          <div className="grid grid-2">
            <div className="field">
              <label htmlFor="want-type">{t('အမျိုးအစား')}</label>
              <select id="want-type" className="input" value={want.property_type} onChange={(e) => setWant({ ...want, property_type: e.target.value })}>
                <option value="">{t('— ရွေးပါ —')}</option>
                {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="want-purpose">{t('ရည်ရွယ်ချက်')}</label>
              <select id="want-purpose" className="input" value={want.purpose} onChange={(e) => setWant({ ...want, purpose: e.target.value })}>
                <option value="sale">{t('ဝယ်ယူရန်')}</option>
                <option value="rent">{t('ငှားရမ်းရန်')}</option>
                <option value="both">{t('နှစ်မျိုးလုံး')}</option>
              </select>
            </div>
            <div className="field"><label htmlFor="want-region">{t('တိုင်း/ပြည်နယ်')}</label><input id="want-region" className="input" value={want.region} onChange={(e) => setWant({ ...want, region: e.target.value })} placeholder={t('ဥပမာ — ရန်ကုန်')} /></div>
            <div className="field"><label htmlFor="want-township">{t('မြို့နယ်')}</label><input id="want-township" className="input" value={want.township} onChange={(e) => setWant({ ...want, township: e.target.value })} placeholder={t('ဥပမာ — ဗဟန်း')} /></div>
            <div className="field"><label htmlFor="want-bmin">{t('ဘတ်ဂျက် (အနိမ့်)')}</label><input id="want-bmin" className="input" type="number" min="0" value={want.budget_min} onChange={(e) => setWant({ ...want, budget_min: e.target.value })} /></div>
            <div className="field"><label htmlFor="want-bmax">{t('ဘတ်ဂျက် (အမြင့်)')}</label><input id="want-bmax" className="input" type="number" min="0" value={want.budget_max} onChange={(e) => setWant({ ...want, budget_max: e.target.value })} /></div>
          </div>
          <div className="field">
            <label htmlFor="want-currency">{t('ငွေကြေး')}</label>
            <select id="want-currency" className="input" value={want.currency} onChange={(e) => setWant({ ...want, currency: e.target.value })}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="want-notes">{t('အသေးစိတ် / မှတ်ချက်')}</label><textarea id="want-notes" className="textarea" value={want.notes} onChange={(e) => setWant({ ...want, notes: e.target.value })} placeholder={t('ဥပမာ — အိပ်ခန်း ၂ ခန်း၊ ကားပါကင် ပါသော တိုက်ခန်း လိုပါသည်')} /></div>
          <button className="btn btn-primary btn-block" disabled={wantBusy}>{wantBusy ? t('တင်နေသည်…') : t('🛒 ဝယ်လိုသည့် စာရင်း တင်မည်')}</button>
        </form>
      </div>
    </section>
  );
}
