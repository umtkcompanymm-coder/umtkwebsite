import { IconUser } from './Icons.jsx';

// User ပရိုဖိုင်ပုံ — ပုံမရှိလျှင် အရောင်ဖျော့ gradient နောက်ခံ + လူပုံအိုင်ကွန် ပြသည်
// (AdminLayout sidebar · AdminPanel user list · AccountSettings အကုန် ဤ component ကို သုံးသည်)
export default function UserAvatar({ src, name, size = 36, iconSize = 18, style }) {
  return (
    <div
      className="user-avatar"
      style={{ width: size, height: size, ...style }}
    >
      {src ? (
        <img src={src} alt={name || 'avatar'} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} />
      ) : (
        <IconUser style={{ width: iconSize, height: iconSize, color: 'inherit', mixBlendMode: 'difference' }} />
      )}
    </div>
  );
}
