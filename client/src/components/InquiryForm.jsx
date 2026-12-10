import { useState } from 'react';
import { api } from '../api.js';
import { useToast } from './Toast.jsx';
import { useLang } from '../context/LangContext.jsx';
import { inquirySchema, parseOr400 } from '../../../shared/schemas.js';

// 📨 မေးမြန်းချက် ပုံစံ (Inquiry) — /about ၏ “ဆက်သွယ်ရန်” အပိုင်းတွင် သုံးသည်။
//
// ယခင် သီးသန့် /contact စာမျက်နှာ၏ ဖောင်ကို ဤနေရာသို့ ပေါင်းထားသည် —
//   · header tab ၁ ခု လျှော့ရန် (“ကုမ္ပဏီအကြောင်း” နှင့် “ဆက်သွယ်ရန်” သည် လာသည့်လူ တူသည်)
//   · ဖောင် တစ်နေရာတည်း ထိန်းရန် (ဆက်တိုက် တူညီသော validation/toast — နှစ်နေရာ ကွဲမနေစေရ)
// Server: POST /api/public/inquiries (rate limit) → inquiries + CRM client
export default function InquiryForm({ idPrefix = 'inq' }) {
  const { toast } = useToast();
  const { t } = useLang();
  const [form, setForm] = useState({ name: '', phone: '', email: '', message: '' });
  const [busy, setBusy] = useState(false);
  // ပို့ပြီးလျှင် ဖောင်နေရာတွင် အောင်မြင်မှု စာသား — ဖောင်ပျောက်၍ “ပို့ပြီးလား” ဆိုသည့် သံသယ မဖြစ်စေရ
  const [sent, setSent] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    // zod (shared) — အမည် + **အီးမေးလ် မဖြစ်မနေ** (စာ ပြန်ရန် အဓိက လမ်းကြောင်း — SMS ပြန် မ ရသေး)
    const check = parseOr400(inquirySchema, form);
    if (check.error) { toast(t(check.error), 'warning'); return; }
    setBusy(true);
    try {
      await api.post('/api/public/inquiries', form);
      toast(t('ပေးပို့ပြီးပါပြီ — မကြာမီ ဆက်သွယ်ပါမည်'));
      setForm({ name: '', phone: '', email: '', message: '' });
      setSent(true);
    } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };

  if (sent) {
    return (
      <div className="col" style={{ gap: 12 }}>
        {/* ♿ WCAG 4.1.3 — ပို့ပြီး ကြေညာချက် */}
        <div className="bold" role="status" aria-live="polite" style={{ color: 'var(--brand-600)' }}>✅ {t('ပေးပို့ပြီးပါပြီ — မကြာမီ ဆက်သွယ်ပါမည်')}</div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setSent(false)}>{t('နောက်တစ်ခု ပို့ရန်')}</button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit}>
      <div className="field"><label htmlFor={`${idPrefix}-name`}>{t('အမည် *')}</label><input id={`${idPrefix}-name`} className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
      {/* ဖုန်း/အီးမေးလ် — ဖုန်း မျက်နှာပြင် (≤820px) တွင် တစ်ကော်လံ (ဘေး ချင်း 148px ကျဉ်းလွန်း၍ ရိုက်ရ ခက်) */}
      <div className="grid grid-2 grid-stack">
        <div className="field"><label htmlFor={`${idPrefix}-phone`}>{t('ဖုန်း')}</label><input id={`${idPrefix}-phone`} className="input" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
        <div className="field"><label htmlFor={`${idPrefix}-email`}>{t('အီးမေးလ် *')}</label><input id={`${idPrefix}-email`} className="input" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
      </div>
      <div className="field"><label htmlFor={`${idPrefix}-msg`}>{t('မက်ဆေ့ချ်')}</label><textarea id={`${idPrefix}-msg`} className="textarea" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></div>
      <button className="btn btn-primary btn-block" disabled={busy}>{busy ? t('ပေးပို့နေသည်…') : t('ပေးပို့မည်')}</button>
    </form>
  );
}
