// 🚪 SettingsGate — စနစ် ဆက်တင်များ tab အားလုံး၏ အစောင့်ဂိတ်
// admin full settings (smtp_enabled/notify_email ပါသော payload) မရသေးသရွေ့ Skeleton ပြသည် —
// သို့သော် ဆွဲယူ၍ မရလျှင် (settingsError) Skeleton မှာ ထာဝရ မလည်စေဘဲ ErrorState + ပြန်ကြိုးစား ခလုတ် ပြသည်။
// ကြာမြင့်စွာ စောင့်နေရလျှင် (6s ကျော်) hint + retry ခလုတ်ပါ ပြသည် (ဆာဗာ cold start နှေးချိန်တွင် အသုံးဝင်)။
import { useEffect, useState } from 'react';
import { PageSkeleton } from '../../../components/Skeleton.jsx';
import { ErrorState } from '../../../components/EmptyState.jsx';
import { useSettings } from '../../../context/SettingsContext.jsx';
import { useLang } from '../../../context/LangContext.jsx';

export function SettingsGate() {
  const { t } = useLang();
  const { settingsError, refresh } = useSettings();
  const [waitedLong, setWaitedLong] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setWaitedLong(true), 6000);
    return () => clearTimeout(id);
  }, []);

  if (settingsError) {
    return <ErrorState message={t(settingsError)} onRetry={() => refresh()} retryLabel={t('ပြန်ကြိုးစားရန်')} />;
  }
  return (
    <div>
      <PageSkeleton variant="form" />
      {waitedLong && (
        <div className="row" style={{ gap: 8, alignItems: 'center', marginTop: 8 }}>
          <span className="text-sm muted">{t('ဆာဗာ နှေးနေနိုင်ပါသည် — ခဏစောင့်ပါ (သို့မဟုတ် ပြန်ကြိုးစားရန် နှိပ်ပါ)')}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => refresh()}>↻ {t('ပြန်ကြိုးစားရန်')}</button>
        </div>
      )}
    </div>
  );
}
