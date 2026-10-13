import { IconUser } from './Icons.jsx';
import IconImg from './IconImg.jsx';

// User ပရိုဖိုင်ပုံ — ပုံမရှိလျှင် အရောင်ဖျော့ gradient နောက်ခံ + လူပုံအိုင်ကွန် ပြသည်
// (AdminLayout sidebar · AdminPanel user list · AccountSettings အကုန် ဤ component ကို သုံးသည်)
// ⬛ icon-size system — ပုံကို IconImg (avatar mode) ဖြင့် ဆွဲသဖြင့် box အရွယ်အထိ ကျုံ့သာ ပြီး
// **မူရင်း PNG အရွယ်ထက် ကြီးအောင် ဆွဲချဲ့ခြင်း မဖြစ်တော့ပါ** (မှုန်ဝါးသော blur ပျောက်)
export default function UserAvatar({ src, name, size = 36, iconSize = 18, style }) {
  return (
    <div
      className="user-avatar"
      style={{ width: size, height: size, ...style }}
    >
      {src ? (
        <IconImg kind="avatar" size={size} src={src} alt={name || 'avatar'} />
      ) : (
        <IconUser style={{ width: iconSize, height: iconSize, color: 'inherit', mixBlendMode: 'difference' }} />
      )}
    </div>
  );
}
