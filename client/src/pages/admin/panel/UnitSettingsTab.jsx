// 📋 Unit စာရင်းများ tab
import { PageSkeleton } from '../../../components/Skeleton.jsx';
import ListEditor from '../../../components/ListEditor.jsx';
import { useLang } from '../../../context/LangContext.jsx';
import { isFullSettings } from './settingsShared.js';
import { useBrandForm } from './useBrandForm.js';

export function UnitSettingsTab() {
  const { t } = useLang();
  const h = useBrandForm();
  const { settings, dd, setDdList, saveDropdowns } = h;
  if (!isFullSettings(settings)) return <PageSkeleton variant="form" />;
  return (
      <div className="col" style={{ gap: 22 }}>
      <section>
        <div className="section-title"><span className="s-icon">📋</span> {t('Unit စာရင်းများ')}
          <span className="section-sub">{t('Dropdown/ရွေးစရာများ — Data List')}</span>
        </div>
        <div className="card card-pad">
          <p className="text-sm muted mb-3">{t('item အသစ်ကို ရိုက်ပြီး "ထည့်မည်" နှိပ်ပါ (သို့မဟုတ် Enter နှိပ်ပါ)၊ ဖျက်ရန် chip ပေါ်က × ကို နှိပ်ပါ။ သိမ်းပြီးတာနဲ့ အိမ်ခြံမြေဖောင်နှင့် စာရင်းများမှာ ချက်ချင်း သက်ရောက်သည်')}</p>
          {dd && (
            <div className="grid grid-2">
              <div className="field">
                <label>{t('ဧရိယာ ယူနစ်များ (Unit)')}</label>
                <ListEditor value={dd.area_units || []} onChange={(arr) => setDdList('area_units', arr)} placeholder={t("ဥပမာ — sqft")} />
                <div className="hint">{t('ဧက/စတုရန်းပေ/စတုရန်းမီတာ/ပေစတုရန်း — ယူနစ်နာမည် (key) ကို မပြောင်းပါနှင့်')}</div>
              </div>
              <div className="field">
                <label>{t('ငွေကြေးများ (Currency)')}</label>
                <ListEditor value={dd.currencies || []} onChange={(arr) => setDdList('currencies', arr)} placeholder={t("ဥပမာ — USD")} />
                <div className="hint">{t('MMK, USD, THB, SGD, EUR, JPY — နိုင်ငံတကာ ကုဒ် (code) ကို သုံးပါ')}</div>
              </div>
              <div className="field">
                <label>{t('အိမ်ခြံမြေ အမျိုးအစားများ')}</label>
                <ListEditor value={dd.property_types || []} onChange={(arr) => setDdList('property_types', arr)} placeholder={t("ဥပမာ — villa:ဗီလာ")} />
                <div className="hint">{t('key:label ပုံစံ သုံးနိုင်သည် — ဥပမာ villa:ဗီလာ')}</div>
              </div>
              <div className="field">
                <label>{t('မျက်နှာမူများ')}</label>
                <ListEditor value={dd.facings || []} onChange={(arr) => setDdList('facings', arr)} placeholder={t("ဥပမာ — တောင်")} />
              </div>
              <div className="field">
                <label>{t('မြေအမျိုးအစားများ')}</label>
                <ListEditor value={dd.land_types || []} onChange={(arr) => setDdList('land_types', arr)} placeholder={t("ဥပမာ — လယ်မြေ")} />
              </div>
              <div className="field">
                <label>{t('စာရွက်စာတမ်း အမျိုးအစားများ')}</label>
                <ListEditor value={dd.doc_types || []} onChange={(arr) => setDdList('doc_types', arr)} placeholder={t("ဥပမာ — ဂရန်")} />
              </div>
              <div className="field">
                <label>{t('အင်္ဂါရပ်များ (Features)')}</label>
                <ListEditor value={dd.features || []} onChange={(arr) => setDdList('features', arr)} placeholder={t("ဥပမာ — ကားပါကင်")} />
              </div>
              <div className="field">
                <label>{t('အခြေအနေ / ရည်ရွယ်ချက် (သတိထားပါ)')}</label>
                <div className="text-xs muted mb-1">{t('အခြေအနေ')}: {(dd.statuses || []).join(', ')} · {t('ရည်ရွယ်ချက်')}: {(dd.purposes || []).join(', ')}</div>
                <div className="text-xs" style={{ color: 'var(--warning-readable)' }}>{t('⚠️ အခြေအနေနှင့် ရည်ရွယ်ချက် စာရင်းကို ပြောင်းလဲပါက ဒေတာတည်ဆောက်ပုံနှင့် မကိုက်နိုင် — မလိုအပ်ပါက မပြောင်းပါနှင့်')}</div>
              </div>
            </div>
          )}
          <div className="row" style={{ gap: 10, justifyContent: 'flex-end', marginTop: 8, flexWrap: 'wrap' }}>
            <div className="text-sm muted" style={{ marginRight: 'auto' }}>{t('Unit စာရင်းများကို ပြင်ပြီးမှသာ ဤခလုတ်ဖြင့် သိမ်းပါ')}</div>
            <button className="btn btn-primary" onClick={saveDropdowns}>{t('💾 Unit စာရင်းများ သိမ်းမည်')}</button>
          </div>
        </div>
      </section>
      </div>
  );
}

