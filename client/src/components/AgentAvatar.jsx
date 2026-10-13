import { useEffect, useState } from 'react';
import IconImg from './IconImg.jsx';

// အကျိုးဆောင် avatar — ပရိုဖိုင်ပုံ (src) ရှိလျှင် ပုံ၊ မရှိလျှင် နာမည်ရဲ့ ရှေ့စာလုံးများဖြင့် ဆောက်သည်
// ပုံ URL ရှိသော်လည်း ဖိုင် ပျက်နေလျှင် (404) — initials ပြန်ပြသည်
// (Agents စာမျက်နှာ + AgentDetail + စီမံရန် စာမျက်နှာ အကုန် ဤ component ကို သုံးသည်)
export default function AgentAvatar({ name, size = 52, src }) {
  const [broken, setBroken] = useState(false);
  // src ပြောင်းတိုင်း broken state ပြန်လည်စတင်ရန် — agent A ၏ ပုံပျက်ပြီးနောက်
  // agent B ၏ ပုံမှန်ပုံကို အစားမျိုး မပြစေရန် (React က component instance ကို ပြန်သုံးသည်)
  useEffect(() => { setBroken(false); }, [src]);
  const initials = (name || '?').trim().slice(0, 2);
  if (src && !broken) {
    return (
      <div
        className="agent-avatar"
        style={{ width: size, height: size, overflow: 'hidden', fontSize: size * 0.38, flex: 'none' }}
      >
        {/* ⬛ icon-size system — box အရွယ်နှင့် ပုံ၏ natural အရွယ် အနည်းဆုံးသာ ပြသည် */}
        <IconImg kind="avatar" size={size} src={src} alt={name || 'agent'} onError={() => setBroken(true)} />
      </div>
    );
  }
  return (
    <div className="agent-avatar" style={{ width: size, height: size, fontSize: size * 0.38, flex: 'none' }}>
      {initials}
    </div>
  );
}
