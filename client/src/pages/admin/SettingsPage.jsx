import { SettingsTab } from './AdminPanel.jsx';
import { useLang } from '../../context/LangContext.jsx';

// စနစ် (System) — ဆက်တင်များ
// Administration အောက်မှ ခွဲထုတ်ပြီး သီးသန့်စာမျက်နှာအဖြစ် ပြသည်
export default function SettingsPage() {
  const { t } = useLang();
  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('စနစ် ဆက်တင်များ')}</h1>
          <div className="muted text-sm">{t('အမှတ်တံဆိပ် (Logo/ကုမ္ပဏီ/ဆိုရှယ်) · Theme · ငွေကြေး · Website အကျယ် · Glass Effect · Dark Mode · Marker အရောင် · API Keys (AI)')}</div>
        </div>
      </div>
      <SettingsTab />
    </div>
  );
}
