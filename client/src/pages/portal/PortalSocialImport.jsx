import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, fmtMoney } from '../../api.js';
import { useLang } from '../../context/LangContext.jsx';
import { useToast } from '../../components/Toast.jsx';

// ============================================================
//  📥 Social Post Import — Facebook/TikTok/Viber post စာသားကို
//  paste လုပ်ပြီး အိမ်ခြံမြေ draft listing အဖြစ် ပြောင်းလဲသည်။
//  · Parser (server-side) က ဈေး/နေရာ/အမျိုးအစား/ဖုန်း/ဧရိယာ ဖော်ထုတ်ပေးသည်
//  · ဖော်ထုတ်ရတဲ့ fields တွေကို ပြင်ဆင်နိုင် → "Draft အဖြစ် သိမ်းမည်"
//  · Draft က Agent Portal → ကျွန်ုပ်၏ စာရင်းများ ထဲမှာ ပေါ်မည် (publish ကိုယ့်ဘာသာ နှိပ်)
// ============================================================
const TYPE_LABELS = { house: 'အိမ်', condo: 'တိုက်ခန်း', land: 'မြေကွက်', farm: 'ခြံမြေ', shop: 'ဆိုင်', office: 'ရုံးခန်း', other: 'အခြား' };
const PURPOSE_LABELS = { sale: 'ရောင်းရန်', rent: 'ငှားရန်', both: 'ရောင်း/ငှား' };

export default function PortalSocialImport() {
  const { t } = useLang();
  const toast = useToast();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState(null);
  const [fields, setFields] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  const doParse = async (e) => {
    e.preventDefault();
    if (!text.trim()) { toast(t('Post စာသား ကူးထည့်ပါ'), 'error'); return; }
    setBusy(true);
    setParsed(null);
    setFields(null);
    try {
      const r = await api.post('/api/agent/social-import/parse', { text }, { skipGuard: true });
      setParsed(r.parsed);
      setFields({
        title: r.parsed.title || '',
        description: r.parsed.description || '',
        type: r.parsed.type || 'other',
        purpose: r.parsed.purpose || 'sale',
        price: r.parsed.price ?? '',
        currency: r.parsed.currency || 'MMK',
        township: r.parsed.township || '',
        region: r.parsed.region || '',
        ward_village: r.parsed.ward_village || '',
        agent_phone: r.parsed.agent_phone || '',
        area_value: r.parsed.area_value ?? '',
        area_unit: r.parsed.area_unit || 'sqft',
      });
      if (!r.parsed.is_property) toast(t('ဒါက အိမ်ခြံမြေ post မဟုတ်ပါစေနဲ့ — စာသား ပြန်စစ်ပါ'), 'error');
    } catch (err) { toast(err.message, 'error'); }
    finally { setBusy(false); }
  };

  const doCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api.post('/api/agent/social-import/create', { fields }, { skipGuard: true });
      toast(`${t('Draft သိမ်းပြီးပါပြီ')} — ${r.property.code || ''}`);
      navigate(`/portal/properties/${r.property.id}/edit`);
    } catch (err) { toast(err.message, 'error'); }
    finally { setSaving(false); }
  };

  const set = (k) => (e) => setFields((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div>
      <h2 className="mb-4">📥 {t('Social Post Import')}</h2>
      <p className="muted mb-4">
        {t('Facebook / TikTok / Viber မှ အိမ်ခြံမြေ ကြောင်းကြားစာသားကို ကူးကူး (copy) ထည့်လိုက်ပါ — ဈေး၊ နေရာ၊ အမျိုးအစား၊ ဖုန်းနံပါတ် ကိုယ့်ဘာသာ ဖော်ထုတ်ပြီး Draft စာရင်း ဖြစ်သွားမည်')}
      </p>

      <form onSubmit={doParse} className="chart-card mb-4">
        <div className="card-title mb-2">📋 {t('Post စာသား ထည့်ရန်')}</div>
        <textarea
          className="input"
          rows={7}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('ဥပမာ — အရှေ့ဒဂုံ (၂)ရပ်ကွက် ကျန်စစ်သားလမ်းမပေါ် မြေကွက်အရောင်း\nအကျယ် 2,400 စတုရန်းပေ\nအရောင်းဈေး 27,000 သိန်း\nဖုန်း 09xxxxxxxx')}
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

      {parsed?.is_property && fields && (
        <form onSubmit={doCreate} className="chart-card">
          <div className="card-title mb-2">✅ {t('ဖော်ထုတ်ပြီး — ပြင်ဆင်နိုင်သည်')}</div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>{t('ခေါင်းစဉ်')}</label>
              <input className="input" value={fields.title} onChange={set('title')} required />
            </div>
            <div className="field">
              <label>{t('အမျိုးအစား')}</label>
              <select className="input" value={fields.type} onChange={set('type')}>
                {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div className="field">
              <label>{t('ရည်ရွယ်ချက်')}</label>
              <select className="input" value={fields.purpose} onChange={set('purpose')}>
                {Object.entries(PURPOSE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div className="field">
              <label>{t('ဈေးနှုန်း')} {fields.price ? `(${fmtMoney(fields.price, 'MMK')})` : ''}</label>
              <input className="input" type="number" value={fields.price} onChange={set('price')} />
            </div>
            <div className="field">
              <label>{t('ဖုန်းနံပါတ်')}</label>
              <input className="input" value={fields.agent_phone} onChange={set('agent_phone')} />
            </div>
            <div className="field">
              <label>{t('တိုင်း/ပြည်နယ်')}</label>
              <input className="input" value={fields.region} onChange={set('region')} />
            </div>
            <div className="field">
              <label>{t('မြို့နယ်')}</label>
              <input className="input" value={fields.township} onChange={set('township')} />
            </div>
            <div className="field">
              <label>{t('ရပ်ကွက်/ကျေးရွာ')}</label>
              <input className="input" value={fields.ward_village} onChange={set('ward_village')} />
            </div>
            <div className="field">
              <label>{t('ဧရိယာ')}</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input" type="number" value={fields.area_value} onChange={set('area_value')} />
                <select className="input" style={{ maxWidth: 120 }} value={fields.area_unit} onChange={set('area_unit')}>
                  <option value="sqft">စတုရန်းပေ</option>
                  <option value="acres">ဧက</option>
                  <option value="sqm">စတုရန်းမီတာ</option>
                </select>
              </div>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label>{t('ဖော်ပြချက် (post မူရင်း စာသား)')}</label>
              <textarea className="input" rows={4} value={fields.description} onChange={set('description')} style={{ resize: 'vertical' }} />
            </div>
          </div>
          <div className="mt-3" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <button className="btn btn-primary" disabled={saving || !fields.title.trim()}>
              {saving ? t('သိမ်းနေသည်…') : `💾 ${t('Draft အဖြစ် သိမ်းမည်')}`}
            </button>
            <span className="muted">{t('Draft ကို "ကျွန်ုပ်၏ စာရင်းများ" မှ publish နှိပ်ပြီးမှ ဝဘ်ဆိုက်ပေါ် မြင်ရမည်')}</span>
          </div>
        </form>
      )}
    </div>
  );
}
