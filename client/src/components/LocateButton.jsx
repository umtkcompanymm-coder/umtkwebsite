// မိမိ၏ လက်ရှိ တည်နေရာ ရှာရန် ခလုတ် — .map-box (position: relative) အတွင်းတွင် ထည့်သုံးပါ
// onLocate(lat, lng) — geolocation အောင်မြင်ပြီးမှသာ ခေါ်သည် (မြေပုံတစ်ခုချင်းစီက ကိုယ့်နည်းနဲ့ကိုယ် setView/နေရာမှတ်သည်)
// HTTPS သို့မဟုတ် localhost ပေါ်တွင်သာ browser က geolocation ခွင့်ပြုသည် (Render က HTTPS ဖြစ်၍ အလုပ်လုပ်မည်)
import { useEffect, useRef, useState } from 'react';
import { useLang } from '../context/LangContext.jsx';

export default function LocateButton({ onLocate, label = 'ကျွန်ုပ်၏နေရာ' }) {
  const { t } = useLang();
  const [state, setState] = useState('idle'); // idle | locating | error
  const [error, setError] = useState('');
  const timeoutRef = useRef(null);
  // unmount ဖြစ်လျှင် လက်ကျန် timeout ကို ရှင်းသည် (မြေပုံပြောင်း/စာမျက်နှာပိတ်လျှင် callback နောက်ကျမှ မပြေးရန်)
  useEffect(() => () => clearTimeout(timeoutRef.current), []);

  const locate = () => {
    if (!navigator.geolocation) {
      setState('error');
      setError(t('ဤ browser သည် နေရာရှာဖွေခြင်းကို မထောက်ပံ့ပါ'));
      return;
    }
    setState('locating');
    setError('');
    clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => {
      setState('error');
      setError(t('နေရာရှာရန် အချိန်ကုန်သွားသည် — နောက်တစ်ကြိမ် ကြိုးစားပါ'));
    }, 15000);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timeoutRef.current);
        setState('idle');
        onLocate(pos.coords.latitude, pos.coords.longitude);
      },
      (err) => {
        clearTimeout(timeoutRef.current);
        setState('error');
        const msg =
          err.code === err.PERMISSION_DENIED
            ? t('နေရာ ခွင့်ပြုချက် ငြင်းပယ်ထားသည် — browser ဆက်တင်မှ ခွင့်ပြုပေးပါ')
            : err.code === err.POSITION_UNAVAILABLE
              ? t('နေရာ ရှာမတွေ့ပါ — GPS/signal ကို စစ်ပါ')
              : t('နေရာ ရှာမရပါ — နောက်တစ်ကြိမ် ကြိုးစားပါ');
        setError(msg);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  };

  return (
    <div className="map-locate">
      <button type="button" className="map-locate-btn" onClick={locate} disabled={state === 'locating'} title={t(label)} aria-label={t(label)}>
        {state === 'locating' ? <span className="ml-spinner" /> : <LocateIcon />}
        <span className="ml-label">{state === 'locating' ? t('ရှာနေသည်…') : t(label)}</span>
      </button>
      {error && <div className="map-locate-err" role="alert">{error}</div>}
    </div>
  );
}

function LocateIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="7.5" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </svg>
  );
}
