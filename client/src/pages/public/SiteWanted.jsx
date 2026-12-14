import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import SocialLinks from '../../components/SocialLinks.jsx';
import { TYPE_LABELS, CURRENCIES } from '../../components/Labels.jsx';
import { wantedSchema, parseOr400 } from '../../../../shared/schemas.js';

// 🛒 ဝယ်လိုသည့် စာရင်း တင်ရန် (Wanted) — ကိုယ်ပိုင် URL (/wanted) ရှိသော page
// (Facebook post / ad မှာ တိုက်ရိုက် link ပေးနိုင် · Contact page မှာ မြုပ်မနေစေရ)
// Server: POST /api/public/wanted (rate limit 10/10min) → wanted_listings + CRM client
const EMPTY = {
  name: '', phone: '', email: '', property_type: '', purpose: 'sale',
  region: '', township: '', budget_min: '', budget_max: '', currency: 'MMK', notes: '',
};

export default function SiteWanted() {
  const { settings } = useSettings() || {};
  const s = settings || {};
  const { toast } = useToast();
  const { t } = useLang();
  const [want, setWant] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const check = parseOr400(wantedSchema, want);
    // wantedSchema ကိုယ်တိုင် — အမည် ရှိရမည် + ဖုန်း/အီးမေးလ် အနည်းဆုံး တစ်ခု (ဆက်သွယ်နိုင်ရန်)
    if (check.error) { toast(t(check.error), 'warning'); return; }
    setBusy(true);
    try {
      // 💰 သိန်း ဖြင့် ရိုက်သွင်း — MMK ဆိုလျှင် ကျပ် (×100,000) အဖြစ် ပြောင်း၍ သိမ်းသည် (သိန်း 100 = ကျပ် 10,000,000)
      //    USD စသည် အခြား ငွေကြေး ဆိုလျှင် ရိုက်ထည့်သော တန်ဖိုး အတိုင်းပင် သိမ်းသည် (သိန်း မသုံးပါ)
      const isMMK = (want.currency || 'MMK') === 'MMK';
      const toBase = (v) => (v === '' || v === null || v === undefined ? '' : isMMK ? String(Number(v) * 100000) : String(v));
      const payload = { ...want, budget_min: toBase(want.budget_min), budget_max: toBase(want.budget_max) };
      const res = await api.post('/api/public/wanted', payload);
      toast(res.message || t('ဝယ်လိုသည့် စာရင်း တင်ပြီးပါပြီ — မကြာမီ ဆက်သွယ်ပါမည်'));
      setWant(EMPTY);
      setSent(true);
      // form ပျောက်၍ page တိုသွားသဖြင့် scroll က footer သို့ ကျန်နေတတ်သည် —
      // success panel ကို မြင်ရအောင် page အပေါ်သို့ ပြန်တင်သည်
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };

  const steps = [
    { ico: '📝', title: t('၁။ စာရင်း တင်ပါ'), text: t('လိုချင်သော အိမ်ခြံမြေ အမျိုးအစား၊ မြို့နယ်၊ ဘတ်ဂျက် ဖြည့်ပါ') },
    { ico: '🔎', title: t('၂။ ကိုက်ညီမှု ရှာပါသည်'), text: t('အကျိုးဆောင် အဖွဲ့က ကျွန်ုပ်တို့၏ စာရင်းများနှင့် ယှဉ်စစ်ပါသည်') },
    { ico: '📞', title: t('၃။ ဆက်သွယ်ပါမည်'), text: t('ကိုက်ညီသော အိမ်ခြံမြေ တွေ့လျှင် ချက်ချင်း အကြောင်းကြားပါမည်') },
  ];

  return (
    <section className="site-section">
      <h1>🛒 {t('ဝယ်လိုသည့် စာရင်း တင်ရန် (Wanted)')}</h1>
      <div className="sec-sub">{t('လိုချင်သော အိမ်ခြံမြေကို တင်ထားပါ — ကိုက်ညီသော စာရင်း ရှိလျှင် အကျိုးဆောင် အဖွဲ့က ဆက်သွယ်ပါမည်')}</div>

      {/* လုပ်ငန်းစဉ် ၃ ဆင့် — တင်မည့်သူက ဘာဖြစ်မည်ကို ကြိုသိရန် */}
      <div className="grid mb-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        {steps.map((st) => (
          <div key={st.title} className="card card-pad" style={{ textAlign: 'center' }}>
            <div aria-hidden="true" style={{ width: 52, height: 52, margin: '0 auto', borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, background: 'var(--brand-50, rgba(0,122,45,.1))', color: 'var(--brand-600)' }}>{st.ico}</div>
            <div className="bold mt-2">{st.title}</div>
            <div className="text-sm muted mt-1">{st.text}</div>
          </div>
        ))}
      </div>

      <div className="contact-grid">
        <div className="site-inquiry">
          {/* h2 — page h1 နောက် heading ဆက်ရန် (h1→h3 skip ကို ရှောင် — Lighthouse heading-order) */}
          <h2>{t('ဝယ်လိုသည့် စာရင်း အချက်အလက်')}</h2>
          {sent ? (
            <div className="col" style={{ gap: 14 }}>
              <div className="bold" role="status" aria-live="polite" style={{ color: 'var(--brand-600)' }}>✅ {t('စာရင်း တင်ပြီးပါပြီ')}</div>
              <div className="text-sm muted">{t('အကျိုးဆောင် အဖွဲ့က ကိုက်ညီသော စာရင်း ရှာပြီး မကြာမီ ဆက်သွယ်ပါမည် — စာရင်း ထပ်တင်လိုလျှင် အောက်မှ ပြန်တင်နိုင်သည်')}</div>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                <Link className="btn btn-primary" to="/properties">{t('လက်ရှိ စာရင်းများ ကြည့်ရန်')}</Link>
                <button type="button" className="btn btn-outline" onClick={() => { setSent(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{t('နောက်တစ်ခု တင်ရန်')}</button>
              </div>
            </div>
          ) : (
          <form onSubmit={submit}>
            {/* ကွက် ၂ ကော်လံ တစ်ခုတည်း — ကွက် စီးကြောင်းအတိုင်း တန်းစီသည်
                (အမည်·ဖုန်း / အီးမေးလ်·အမျိုးအစား / ရည်ရွယ်ချက်·တိုင်း / မြို့နယ်·ငွေကြေး / ဘတ်ဂျက် အနိမ့်·အမြင့်) */}
            <div className="grid grid-2 grid-stack">
              <div className="field"><label htmlFor="want-name">{t('အမည် *')}</label><input id="want-name" className="input" value={want.name} onChange={(e) => setWant({ ...want, name: e.target.value })} /></div>
              <div className="field"><label htmlFor="want-phone">{t('ဖုန်း')}</label><input id="want-phone" className="input" inputMode="tel" value={want.phone} onChange={(e) => setWant({ ...want, phone: e.target.value })} /></div>
              <div className="field"><label htmlFor="want-email">{t('အီးမေးလ်')}</label><input id="want-email" className="input" type="email" value={want.email} onChange={(e) => setWant({ ...want, email: e.target.value })} /></div>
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
              <div className="field">
                <label htmlFor="want-currency">{t('ငွေကြေး')}</label>
                <select id="want-currency" className="input" value={want.currency} onChange={(e) => setWant({ ...want, currency: e.target.value })}>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="field"><label htmlFor="want-bmin">{t('ဘတ်ဂျက် (အနိမ့်) — သိန်း')}</label><input id="want-bmin" className="input" type="number" inputMode="decimal" min="0" step="any" placeholder="100" value={want.budget_min} onChange={(e) => setWant({ ...want, budget_min: e.target.value })} /></div>
              <div className="field"><label htmlFor="want-bmax">{t('ဘတ်ဂျက် (အမြင့်) — သိန်း')}</label><input id="want-bmax" className="input" type="number" inputMode="decimal" min="0" step="any" placeholder="1000" value={want.budget_max} onChange={(e) => setWant({ ...want, budget_max: e.target.value })} /></div>
            </div>
            <div className="field"><label htmlFor="want-notes">{t('အသေးစိတ် / မှတ်ချက်')}</label><textarea id="want-notes" className="textarea" value={want.notes} onChange={(e) => setWant({ ...want, notes: e.target.value })} placeholder={t('ဥပမာ — အိပ်ခန်း ၂ ခန်း၊ ကားပါကင် ပါသော တိုက်ခန်း လိုပါသည်')} /></div>
            <button className="btn btn-primary btn-block" disabled={busy}>{busy ? t('တင်နေသည်…') : t('🛒 ဝယ်လိုသည့် စာရင်း တင်မည်')}</button>
          </form>
          )}
        </div>

        <div className="col" style={{ gap: 18 }}>
          {/* ဆက်သွယ်ရန် — ယခင် /contact page ၏ ဆက်သွယ်ရေး အချက်အလက်ကို ဤနေရာတွင် ပေါင်းထားသည်
              (header တွင် page title သီးသန့် မလိုတော့ · ဖောက်သည်က စာရင်း တင်ရင်းတင် ချက်ချင်း ဆက်သွယ်နိုင်) */}
          <div className="card card-pad">
            <div className="card-title">{t('ဆက်သွယ်ရန်')}</div>
            <div className="text-sm muted mb-2">{s.company_name || 'အိမ်ခြံမြေစနစ်'}</div>
            <SocialLinks s={s} withPhoneEmail withAddress />
            {!s.phone && !s.email && !s.address && !s.whatsapp && !s.viber && !s.telegram && !s.facebook && (
              <span className="text-sm muted">{t('ဆက်သွယ်ရန် အချက်အလက် မရရှိနိုင်သေးပါ — မကြာမီ ထည့်သွင်းပေးပါမည်')}</span>
            )}
            <div className="row mt-2" style={{ gap: 10, flexWrap: 'wrap' }}>
              {/* ဆက်သွယ်ရန် ဖောင် — ယခင် /contact သည် “အကြောင်း” ထဲ ပေါင်းထားသဖြင့် တိုက်ရိုက် anchor သို့ */}
              <Link className="btn btn-outline btn-sm" to="/about#contact">{t('မက်ဆေ့ချ် ပေးပို့ရန်')}</Link>
              <Link className="btn btn-outline btn-sm" to="/properties">{t('အိမ်ခြံမြေများ')}</Link>
            </div>
          </div>
          <div className="card card-pad">
            <div className="card-title">🔒 {t('သင့်အချက်အလက် လုံခြုံမှု')}</div>
            <div className="text-sm muted">{t('ဖုန်း/အီးမေးလ်ကို website ပေါ်တွင် မပြသပါ — အကျိုးဆောင် အဖွဲ့သာ မြင်ရပြီး ကိုက်ညီသော စာရင်း ရှိမှသာ ဆက်သွယ်ပါမည်')}</div>
          </div>
          <div className="card card-pad">
            <div className="card-title">💡 {t('ဘယ်လို အကျိုးရှိလဲ')}</div>
            <div className="col text-sm" style={{ gap: 10 }}>
              <span>✅ {t('လိုချင်တာ အတိအကျ ရေးထားလျှင် ကိုက်ညီမှု ပိုမြန်')}</span>
              <span>✅ {t('စာရင်း အသစ် ရောက်လာတိုင်း အကျိုးဆောင် က ဦးစားပေး ရှာပေးသည်')}</span>
              <span>✅ {t('ဈေးကွက် ဈေးနှုန်းနှင့် နှိုင်းယှဉ် အကြံပြုချက် ရနိုင်')}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
