import { useSettings } from '../context/SettingsContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import { IconMoon, IconSun } from './Icons.jsx';

// Dark Mode toggle — စနစ် (Admin) ဆက်တင်ကို မူလအနေနဲ့ လိုက်ပြီး ကိုယ်တိုင် နှိပ်လျှင် ကိုယ်ပိုင်ရွေးချယ်မှုအဖြစ် သိမ်းသည်
// (Admin user အလိုက် / Website visitor အလိုက် သီးခြားစီ သိမ်းသည် — SettingsContext scope မှ စီမံသည်)
// topbar=true — ထိပ်ဘား (navbar) တွင် ထည့်သုံးရန် compact icon ခလုတ်
// topbar=false — အောက်ညာဘက် floating စက်ဝိုင်းခလုတ် (မြေပုံ control များနှင့် မထိရန် ယခုတွင် navbar ကို ဦးစားပေးသုံးသည်)
export default function ThemeBar({ topbar = false }) {
  const { t } = useLang();
  const { personalDark, setPersonalDark, effDark: dark } = useSettings();

  const toggleDark = () => setPersonalDark(dark ? '0' : '1');

  const title = dark
    ? (personalDark !== null ? t('Dark Mode — ကိုယ်ပိုင်ရွေးချယ်မှု ဖွင့်ထား (နှိပ်၍ ပိတ်မည်)') : t('Dark Mode — စနစ်ဆက်တင်အတိုင်း ဖွင့်ထား (နှိပ်၍ ကိုယ်ပိုင် ပိတ်မည်)'))
    : (personalDark !== null ? t('Dark Mode — ကိုယ်ပိုင်ရွေးချယ်မှု ပိတ်ထား (နှိပ်၍ ဖွင့်မည်)') : t('Dark Mode — စနစ်ဆက်တင်အတိုင်း ပိတ်ထား (နှိပ်၍ ကိုယ်ပိုင် ဖွင့်မည်)'));

  if (topbar) {
    return (
      <button
        type="button"
        className={`theme-topbar-btn ${dark ? 'on' : ''}`}
        title={title}
        aria-label={title}
        onClick={toggleDark}
      >
        {dark ? <IconMoon /> : <IconSun />}
      </button>
    );
  }

  return (
    <div className="theme-bar">
      <button
        type="button"
        className={`theme-bar-btn ${dark ? 'on' : ''}`}
        title={title}
        aria-label={title}
        onClick={toggleDark}
      >
        {dark ? <IconMoon /> : <IconSun />}
      </button>
    </div>
  );
}
