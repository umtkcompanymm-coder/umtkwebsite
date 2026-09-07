import { useState } from 'react';
import { api } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import PropertyForm from './PropertyForm.jsx';

// ============================================================
//  📥 Social Post Import (Admin) — post စာသား parse လုပ်ပြီး
//  **Admin PropertyForm (အိမ်ခြံမြေအသစ်ထည့်ရန် Form — အပြည့်အစုံ)** ကို
//  parse ရလဒ်ဖြင့် ဖြည့်ပြပေးသည် — form နှစ်ခု မရှိတော့ပဲ တစ်ခုတည်း။
// ============================================================
const LAKH = 100000;

export default function AdminSocialImport() {
  const { t } = useLang();
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [parsed, setParsed] = useState(null);
  const [formKey, setFormKey] = useState(0); // parse တစ်ခါလုပ်တိုင်း form အသစ် ဖြစ်စေရန်

  const doParse = async (e) => {
    e.preventDefault();
    if (!text.trim()) { toast(t('Post စာသား ကူးထည့်ပါ'), 'error'); return; }
    setBusy(true); setParsed(null);
    try {
      const r = await api.post('/api/admin/social-import/parse', { text }, { skipGuard: true });
      const p = r.parsed;
      setParsed(p);
      setFormKey((k) => k + 1);
      if (!p.is_property) toast(t('ဒါက အိမ်ခြံမြေ post မဟုတ်ပါစေနဲ့ — စာသား ပြန်စစ်ပါ'), 'error');
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  // parser result → PropertyForm state (ဈေး = ကျပ် · price_unit = သိန်း ပြသမှု)
  const formValues = parsed?.is_property ? {
    title: parsed.title || '',
    type: parsed.type || 'other',
    purpose: parsed.purpose || 'sale',
    currency: 'MMK',
    price: parsed.price ?? '',
    price_unit: 'lakh',
    land_type: parsed.land_type || '',
    dim_length: parsed.dim_length ?? '',
    dim_width: parsed.dim_width ?? '',
    area_value: parsed.area_value ?? '',
    area_unit: parsed.area_unit || 'sqft',
    facing: parsed.facing || '',
    floors: parsed.floors ?? '',
    bedrooms: parsed.bedrooms ?? '',
    region: parsed.region || '',
    township: parsed.township || '',
    ward_village: parsed.ward_village || '',
    agent_phone: parsed.agent_phone || '',
    agent_name: parsed.agent_name || '',
    description: parsed.description || '',
  } : null;

  return (
    <div>
      <h2 className="mb-4">📥 {t('Social Post Import')}</h2>
      <p className="muted mb-4">
        {t('Facebook / TikTok / Viber မှ အိမ်ခြံမြေ ကြောင်းကြားစာသားကို ကူးထည့်ပါ — အိမ်ခြံမြေအသစ်ထည့်ရန် Form တွင် အလိုအလျောက် ဖြည့်ပြပေးမည်။')}
      </p>

      <form onSubmit={doParse} className="chart-card mb-4">
        <div className="card-title mb-2">📋 {t('Post စာသား ထည့်ရန်')}</div>
        <textarea
          className="input"
          rows={7}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('အရှေ့ဒဂုံ (၂)ရပ်ကွက် ကျန်စစ်သားလမ်းမပေါ် မြေကွက်အရောင်း\nအကျယ် 2,400 စတုရန်းပေ\nအရောင်းဈေး 27,000 သိန်း\nဖုန်း 09xxxxxxxx')}
          style={{ resize: 'vertical' }}
        />
        <div className="mt-3">
          <button className="btn btn-primary" disabled={busy || !text.trim()}>
            {busy ? t('စစ်ဆေးနေသည်…') : `🔍 ${t('စာသား ဖော်ထုတ်မည်')}`}
          </button>
        </div>
      </form>

      {parsed && !parsed.is_property && (
        <div className="chart-card mb-4" style={{ borderColor: 'var(--warn, #d97706)' }}>
          <div className="card-title">⚠️ {t('အိမ်ခြံမြေ post မဟုတ်ပါ')}</div>
          <p className="muted">{t('ဤစာသားထဲမှာ အိမ်ခြံမြေ အချက်အလက် (အမျိုးအစား/ဈေး/ဧရိယာ) မတွေ့ပါ။ မှားနေလျှင် စာသား အပြည့်အစုံ ကူးထည့်ပါ။')}</p>
        </div>
      )}

      {parsed?.is_property && formValues && (
        <div className="mt-4">
          <PropertyForm key={formKey} initial={formValues} importMode />
        </div>
      )}
    </div>
  );
}
