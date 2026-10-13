import { useState } from 'react';
import { IconUser } from './Icons.jsx';
import IconImg from './IconImg.jsx';

// Client ပရိုဖိုင်ပုံ — photo ရှိလျှင် ပုံ၊ မရှိလျှင် လှပသော gradient + လူပုံအိုင်ကွန် ပြသည်
// (Client CRM စာရင်း · Pipeline · အသေးစိတ် · Dashboard အကုန် ဤ component ကို သုံးသည်)
// ပုံ URL ရှိသော်လည်း ဖိုင်ပျက်နေလျှင် (404) — icon fallback ပြန်ပြသည်
export default function ClientAvatar({ src, name, size = 40, iconSize = 22, bg, style }) {
  const [broken, setBroken] = useState(false);
  // status အရောင် — အပြင်ဘက် ring အနေဖြင့် (အဖြူဘေးကွပ် + အရောင်ကွင်း)
  const ring = bg
    ? `0 0 0 2px #fff, 0 0 0 4px ${bg}, 0 2px 6px rgba(0,0,0,.18)`
    : '0 0 0 2px #fff, 0 0 0 4px rgba(20,83,45,.35), 0 2px 6px rgba(0,0,0,.18)';
  const box = {
    width: size,
    height: size,
    borderRadius: '50%',
    flexShrink: 0,
    overflow: 'hidden',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#fff',
    background: 'linear-gradient(135deg, var(--brand-600, #166534) 0%, var(--brand, #14532d) 55%, var(--brand-800, #0f3d21) 130%)',
    boxShadow: ring,
    ...style,
  };
  if (src && !broken) {
    return (
      <div style={box}>
        {/* ⬛ icon-size system — `min(box, natural)` ဖြင့်သာ ပြသည် (မူရင်းထက် ဆွဲချဲ့ မခံရ) */}
        <IconImg kind="avatar" size={size} src={src} alt={name || 'client'} onError={() => setBroken(true)} />
      </div>
    );
  }
  return (
    <div style={box}>
      <IconUser style={{ width: iconSize, height: iconSize, color: '#fff' }} />
    </div>
  );
}
