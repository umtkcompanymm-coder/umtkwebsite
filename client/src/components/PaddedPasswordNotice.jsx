import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useLang } from '../context/LangContext.jsx';

// ============================================================
//  🔐 “စကားဝှက်တွင် space ပါနေသည်” သတိပေးချက် (တစ်ကြိမ်သာ)
//
//  အကြောင်းရင်း — copy/paste မှ space · ZWSP · NBSP ပါလာလျှင် bcrypt က byte တိတိ
//  နှိုင်းသဖြင့် မှန်သည့် စကားဝှက် ပင် “မမှန်” ဖြစ်သည်။ server က padding ဖယ်ထားသည့်
//  ဗားရှင်း ကိုက်လျှင် **ဝင်ခွင့် ပေးသည်** + `password_padded: true` ပြန်သည်။
//  AuthContext က ထို flag ကို sessionStorage (`pw_padded_notice`) ထဲ သိမ်းထားသဖြင့်
//  ဝင်ပြီးချိန်တွင် ဤ သတိပေးချက်ကို တစ်ကြိမ် ပြပြီး ဖျက်လိုက်သည် (ထပ်ခါ မ ပေါ်)။
// ============================================================
const FLAG = 'pw_padded_notice';

/** role အလိုက် စကားဝှက် ပြောင်းနိုင်သည့် စာမျက်နှာ */
function resetPath(role) {
  if (role === 'agent') return '/portal/settings';
  if (role === 'customer') return '/account';
  return '/app/settings';
}

export default function PaddedPasswordNotice() {
  const auth = useAuth();
  const { t } = useLang();
  const [pending, setPending] = useState(false);

  // flag ရှိ/မရှိ တစ်ကြိမ် ဖတ် (ဖျက်ခြင်း မ လုပ် — ဝင်ပြီးမှ ဖျက်မည်)
  useEffect(() => {
    try { setPending(sessionStorage.getItem(FLAG) === '1'); } catch { /* private mode */ }
  }, []);

  // အကောင့် ဝင်ပြီးချိန်မှသာ ပြ (OTP screen တွင် မ ပြ) + ပြပြီးလျှင် flag ဖျက်
  const user = auth && auth.user ? auth.user : null;
  useEffect(() => {
    if (!pending || !user) return;
    try { sessionStorage.removeItem(FLAG); } catch { /* ignore */ }
  }, [pending, user]);

  if (!pending || !user) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed', top: 10, left: '50%', transform: 'translateX(-50%)',
        zIndex: 10000, maxWidth: 'min(560px, calc(100vw - 24px))',
        display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
        padding: '10px 14px', borderRadius: 12,
        background: 'var(--warning-50, #fffbeb)', color: 'var(--text-1, #111827)',
        border: '1px solid var(--warning, #d97706)',
        boxShadow: '0 8px 24px rgba(0,0,0,.18)', fontSize: 13.5, lineHeight: 1.5,
      }}
    >
      <span style={{ flex: '1 1 240px' }}>
        ⚠️ {t('စကားဝှက်၏ အစ (သို့) အဆုံးတွင် space ပါနေသည် — လုံခြုံရေးအတွက် ပြန်သတ်မှတ်ပါ')}
      </span>
      <Link
        to={resetPath(user.role)}
        className="btn btn-sm btn-primary"
        onClick={() => setPending(false)}
      >
        {t('စကားဝှက် ပြန်သတ်မှတ်ရန်')}
      </Link>
      <button
        type="button"
        className="btn-link"
        aria-label={t('ပိတ်ရန်')}
        onClick={() => setPending(false)}
        style={{ fontSize: 16, lineHeight: 1 }}
      >
        ✕
      </button>
    </div>
  );
}
