import { useState } from 'react';
import { api } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import ImportConfidence from '../../components/ImportConfidence.jsx';
import { perSqftText } from '../../components/Labels.jsx';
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

  // parser ဖမ်းမိသော field များအတွက် confidence items (formValues နှင့် ကိုက်ညီစေရန်)
  // level: 'high' (တိကျ) | 'med' (ခန့်မှန်း) | 'low' (မသေချာ → အဝါရောင်)
  const confItems = parsed?.confidence ? [
    { label: `${t('ဈေး')}${parsed.price != null ? ` — ${Math.round(parsed.price / LAKH).toLocaleString()} ${t('သိန်း')}` : ''}`, level: parsed.confidence.price || 'med', value: parsed.price != null },
    { label: t('အမျိုးအစား'), level: parsed.confidence.type || 'med', value: !!parsed.type },
    { label: t('ရောင်း/ငှား'), level: parsed.confidence.purpose || 'med', value: !!parsed.purpose },
    { label: `${t('မြေအမျိုးအစား')}${parsed.land_type ? ` — ${parsed.land_type}` : ''}`, level: parsed.confidence.land_type || 'med', value: !!parsed.land_type },
    { label: `${t('ဧရိယာ')}${parsed.area_value != null ? ` — ${parsed.area_value} ${parsed.area_unit || ''}` : parsed.dim_length ? ` — ${parsed.dim_length}×${parsed.dim_width} ${t('ပေ')}` : ''}`, level: parsed.confidence.area || 'med', value: parsed.area_value != null || !!parsed.dim_length },
    { label: `${t('မျက်နှာမူ')}${parsed.facing ? ` — ${parsed.facing}` : ''}`, level: parsed.confidence.facing || 'med', value: !!parsed.facing },
    { label: `${t('အထပ်')}${parsed.floors ? ` — ${parsed.floors}` : ''}`, level: parsed.confidence.floors || 'med', value: parsed.floors != null },
    { label: `${t('အိပ်ခန်း')}${parsed.bedrooms ? ` — ${parsed.bedrooms}` : ''}`, level: parsed.confidence.bedrooms || 'med', value: parsed.bedrooms != null },
    { label: t('နေရာ (တိုင်း/မြို့နယ်/ရပ်ကွက်)'), level: parsed.confidence.location || 'med', value: !!(parsed.region || parsed.township || parsed.ward_village) },
    { label: `${t('လမ်း')}${parsed.street ? ` — ${parsed.street}` : ''}`, level: parsed.confidence.street || 'med', value: !!parsed.street },
    { label: `${t('1 စတုရန်းပေ ဈေး')}${parsed.price_per_sqft ? ` — ${perSqftText(parsed.price_per_sqft, 'MMK')}` : ''}`, level: parsed.confidence.price_per_sqft || 'med', value: parsed.price_per_sqft != null },
    { label: `${t('အကျိုးဆောင်')}${parsed.agent_name ? ` — ${parsed.agent_name}` : ''}`, level: parsed.confidence.agent_name || 'med', value: !!parsed.agent_name },
    { label: `${t('ဖုန်း')}${parsed.agent_phone ? ` — ${parsed.agent_phone}` : ''}`, level: parsed.confidence.phone || 'med', value: !!parsed.agent_phone },
    { label: `${t('ဖုန်း ၂')}${parsed.agent_phone2 ? ` — ${parsed.agent_phone2}` : ''}`, level: parsed.confidence.phone2 || 'med', value: !!parsed.agent_phone2 },
  ] : null;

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
    price_per_sqft: parsed.price_per_sqft ?? '',
    facing: parsed.facing || '',
    floors: parsed.floors ?? '',
    bedrooms: parsed.bedrooms ?? '',
    region: parsed.region || '',
    township: parsed.township || '',
    ward_village: parsed.ward_village || '',
    street: parsed.street || '',
    agent_phone: parsed.agent_phone || '',
    agent_phone2: parsed.agent_phone2 || '',
    agent_name: parsed.agent_name || '',
    description: parsed.description || '',
  } : null;

  return (
    <div>
      <h2 className="mb-4">📥 {t('Post မှ စာရင်း တင်သွင်းရန်')}</h2>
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
          {confItems && <ImportConfidence items={confItems} />}
          <PropertyForm key={formKey} initial={formValues} importMode />
        </div>
      )}
    </div>
  );
}
