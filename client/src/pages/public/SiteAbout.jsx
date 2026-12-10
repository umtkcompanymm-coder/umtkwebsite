import { useEffect, useState } from 'react';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import SocialLinks from '../../components/SocialLinks.jsx';
import InquiryForm from '../../components/InquiryForm.jsx';
import { api } from '../../api.js';
import { testimonialSchema, parseOr400 } from '../../../../shared/schemas.js';

export default function SiteAbout() {
  const { settings } = useSettings() || {};
  const s = settings || {};
  const { t, lang } = useLang();
  const [testimonials, setTestimonials] = useState([]);
  const [form, setForm] = useState({ name: '', rating: 5, content: '', hp: '' });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    let on = true;
    api.get('/api/public/testimonials')
      .then((res) => { if (on) setTestimonials(res.items || []); })
      .catch(() => {});
    return () => { on = false; };
    // 🌐 lang — testimonial စာသား (DB ဘာသာပြန်) ပါ ပြန်ဆွဲ
  }, [lang]);

  const submitReview = async (e) => {
    e.preventDefault();
    // ပုံစံ မပြည့်စုံပါက silent return (server ကလည်း ထပ်စစ်သည် — zod) — UI က မလိုအပ်ဘဲ မပြောင်း
    const check = parseOr400(testimonialSchema, form);
    if (check.error) return;
    setBusy(true);
    try {
      await api.post('/api/public/testimonials', { name: form.name, rating: form.rating, content: form.content, hp: form.hp });
      setSent(true);
      setForm({ name: '', rating: 5, content: '', hp: '' });
    } catch { /* rate limit စသည် — နှိမ့်ချသော error ဖြင့် ပြသည် */ setSent(false); }
    finally { setBusy(false); }
  };

  const logoEl = s.logo
    ? <img src={s.logo} alt="logo" />
    : <img src="/icons/umtk-logo.png" alt={s.company_name || 'UMTK Real Estate'} />;

  // "ဘာကြောင့် ရွေးချယ်သင့်သလဲ" အချက်များ — Admin (About စာမျက်နှာ tab) မှ ပြင်ထားလျှင် ၎င်းကို သုံး၊
  // မပြင်ရသေးလျှင် မူလ ၄ ချက် (t() ဖြင့် ဘာသာပြန်)
  const defaultTrust = [
    { icon: '✅', title: t('လိုင်စင်ရ အိမ်ခြံမြေ ဝန်ဆောင်မှု'), text: t('တရားဝင် မှတ်ပုံတင်ထားသော အိမ်ခြံမြေ အကျိုးဆောင် ဝန်ဆောင်မှု') },
    { icon: '📍', title: t('မြေပုံပေါ်တွင် နေရာအတိအကျ'), text: t('အိမ်ခြံမြေတိုင်းကို မြေပုံပေါ်တွင် နေရာအတိအကျ ပြသသည်') },
    { icon: '🤝', title: t('ပွင့်လင်းသော ဈေးနှုန်း'), text: t('ဈေးနှုန်း အချက်အလက်များကို ပွင့်လင်းမြင်သာစွာ ဖော်ပြသည်') },
    { icon: '⏱️', title: t('မြန်ဆန်သော တုံ့ပြန်မှု'), text: t('မေးမြန်းချက်တိုင်းကို မြန်ဆန်စွာ တုံ့ပြန်သည်') },
  ];
  let trust = defaultTrust;
  try {
    const parsed = JSON.parse(s.about_trust || '[]');
    if (Array.isArray(parsed) && parsed.length) {
      trust = parsed
        .filter((x) => x && typeof x === 'object' && (x.title || x.text))
        .map((x) => ({ icon: x.icon || '✅', title: t(String(x.title || '')), text: t(String(x.text || '')) }));
    }
  } catch { /* invalid JSON — မူလအတိုင်း */ }

  return (
    <section className="site-section about-page">
      {/* Hero — logo + company name + tagline */}
      <div className="about-hero">
        <div className="about-hero-logo">{logoEl}</div>
        <h1>{s.company_name || 'UMTK Real Estate'}</h1>
        {/* 🌐 tagline — ဆိုက်ဆက်တင် (settings.i18n) မှ ဘာသာပြန် ရောက်လာပြီးသား ·
            dictionary တွင်ပါ ရှိနိုင်သဖြင့် t() ဖြင့် ထပ်စစ်သည် (မြန်မာမူရင်း ပြန်လည်ရရှိစေရန်) */}
        {s.tagline ? <div className="about-hero-tagline">{t(s.tagline)}</div> : null}
      </div>

      {/* Company story */}
      <div className="about-block">
        <h2>{t('ကုမ္ပဏီအကြောင်း')}</h2>
        <p className="about-story">{s.about || t('အိမ်၊ ခြံ၊ မြေ အကျိုးဆောင်။ ယုံကြည်စိတ်ချရသော ဝန်ဆောင်မှု။')}</p>
      </div>

      {/* Why choose us — trust points (footer/contact နှင့် ကိုက်ညီ) */}
      <div className="about-block">
        <h2>{t('ဘာကြောင့် ကျွန်ုပ်တို့ကို ရွေးချယ်သင့်သလဲ')}</h2>
        <div className="about-trust-grid">
          {trust.map((it, i) => (
            <div key={i} className="about-trust-card">
              <span className="about-trust-ico">{it.icon}</span>
              <div className="bold">{it.title}</div>
              <div className="text-sm muted">{it.text}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Customer testimonials — Admin က အတည်ပြုထားသော စာများ + ဖောက်သည်များ ရေးပို့နိုင်သော ပုံစံ */}
      <div className="about-block">
        <h2>{t('ဖောက်သည်များ၏ ချီးကျူးစာများ')}</h2>
        {testimonials.length > 0 && (
          <div className="about-testimonial-grid">
            {testimonials.map((tm) => (
              <div key={tm.id} className="about-testimonial-card">
                <div className="about-testimonial-stars" aria-label={`${tm.rating} / 5`}>
                  {'★'.repeat(Math.max(1, Math.min(5, tm.rating)))}<span className="muted">{'☆'.repeat(5 - Math.max(1, Math.min(5, tm.rating)))}</span>
                </div>
                <p className="about-testimonial-text">“{tm.content}”</p>
                <div className="about-testimonial-author">— {tm.name}{tm.role ? <span className="muted"> · {tm.role}</span> : null}</div>
              </div>
            ))}
          </div>
        )}

        {/* ထင်မြင်ချက် ရေးပေးရန် — ဖောက်သည်များ ကိုယ်တိုင် ပို့နိုင် (Admin approve ပြီးမှ ပြမည်) */}
        <div className="about-testimonial-form">
          <h3>{t('ထင်မြင်ချက် ရေးပေးပါ')}</h3>
          <div className="about-testimonial-note">{t('သင်၏ အတွေ့အကြုံကို မျှဝေပေးပါ — အတည်ပြုပြီးမှ ဤစာမျက်နှာတွင် ပြသပါမည်')}</div>
          {sent ? (
            <div className="about-testimonial-ok" role="status" aria-live="polite">✅ {t('ချီးကျူးစာ ပေးပို့ပြီးပါပြီ — အတည်ပြုပြီးမှ ပြသပါမည်')}</div>
          ) : (
            <form onSubmit={submitReview}>
              {/* Honeypot — bot များကို ထောင်ချောက်ဆင်ရန် (လူများ မမြင်ရ) */}
              <input type="text" name="hp" value={form.hp} onChange={(e) => setForm({ ...form, hp: e.target.value })} tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: 'absolute', left: '-9999px', opacity: 0, height: 0, width: 0 }} />
              <div className="field">
                <label htmlFor="rev-name">{t('အမည် *')}</label>
                <input id="rev-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} />
              </div>
              <div className="field">
                <label>{t('အဆင့်သတ်မှတ်ချက်')}</label>
                <div className="about-star-pick" role="radiogroup" aria-label={t('အဆင့်သတ်မှတ်ချက်')}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" className={n <= form.rating ? 'on' : ''} aria-label={`${n} / 5`} aria-pressed={form.rating === n} onClick={() => setForm({ ...form, rating: n })}>★</button>
                  ))}
                </div>
              </div>
              <div className="field">
                <label htmlFor="rev-content">{t('ထင်မြင်ချက် *')}</label>
                <textarea id="rev-content" className="textarea" rows={4} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} maxLength={2000} />
              </div>
              <button className="btn btn-primary" disabled={busy || !form.name.trim() || !form.content.trim()}>{busy ? t('ပေးပို့နေသည်…') : t('ပေးပို့မည်')}</button>
            </form>
          )}
        </div>
      </div>

      {/* ဆက်သွယ်ရန် — ယခင် သီးသန့် /contact စာမျက်နှာကို ဤနေရာတွင် ပေါင်းထားသည်။
          ဖောက်သည် တစ်လမ်းတည်း (“ကုမ္ပဏီဘယ်သူလဲ” → “ဆက်သွယ်ချင်”) ဖြစ်သဖြင့် tab နှစ်ခု မလိုတော့ပါ။
          ⚠️ လင့်ဟောင်း /contact သည် ဤနေရာသို့ ပြန်ညွှန်းသည် (App.jsx) — ဖျောက်ထားသည့် feature မဖြစ်ရ */}
      <div className="about-block" id="contact">
        <h2>{t('ဆက်သွယ်ရန်')}</h2>
        <SocialLinks s={s} withPhoneEmail withAddress />
        {!s.phone && !s.email && !s.address && !s.whatsapp && !s.viber && !s.telegram && !s.facebook && (
          <span className="muted">{t('ဆက်သွယ်ရန် အချက်အလက် မရရှိနိုင်သေးပါ — မကြာမီ ထည့်သွင်းပေးပါမည်')}</span>
        )}
        <div style={{ marginTop: 22, maxWidth: 640 }}>
          <h3>{t('မက်ဆေ့ချ် ပေးပို့ရန်')}</h3>
          <InquiryForm />
        </div>
      </div>
    </section>
  );
}
