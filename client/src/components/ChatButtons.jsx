// အိမ်ခြံမြေတစ်ခုချင်းစီအတွက် WhatsApp / Viber / Telegram / ဖုန်းခေါ် ခလုတ်များ
// — အိမ်ခြံမြေနာမည်ပါသော message ကြိုထည့်ပြီး ဖုန်းအက်ပ်ကို တိုက်ရိုက်ဖွင့်ပေးသည်
// (Website ရော Admin ရော သုံးနိုင်ရန် သီးသန့် component)
import { useLang } from '../context/LangContext.jsx';
import { T } from '../lib/i18nRuntime.js';
// ⬛ icon-size system — ဆိုရှယ် PNG များကို token အရွယ်အထိသာ ကန့်သတ်သည်
// (`.chat-btn-img` CSS rule နှင့် တွဲဖက် — `--ic-chat` / `--ic-chat-compact`)
import IconImg from './IconImg.jsx';

// ဖုန်းနံပါတ် → နိုင်ငံတကာ ပုံစံ (မြန်မာ: 09xxxxxxxxx → 959xxxxxxxxx)
export function intlPhone(raw) {
  let d = String(raw || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('0')) d = '95' + d.slice(1);
  return d;
}

// အိမ်ခြံမြေနာမည်ပါသော message
export function chatMessage(s, p = {}) {
  // 🌐 chat message ကို လက်ရှိ ဘာသာစကားဖြင့် — T() (hook မဟုတ်သဖြင့် helper များအတွက် bridge)
  const name = p.title || p.code || T('အိမ်ခြံမြေ');
  const code = p.code ? ` (${p.code})` : '';
  return `${T('မင်္ဂလာပါ — ')}${name}${code}${T(' အိမ်ခြံမြေနှင့် ပတ်သက်၍ စုံစမ်းလိုပါသည်။')}`;
}

export default function ChatButtons({ s = {}, p = {}, compact = false }) {
  const { t } = useLang();
  const msg = encodeURIComponent(chatMessage(s, p));
  const wa = intlPhone(s.whatsapp);
  const vib = intlPhone(s.viber);
  const tg = String(s.telegram || '').trim();
  const call = String(s.phone || '').trim();

  const btns = [];
  if (wa) btns.push({ key: 'whatsapp', label: 'WhatsApp', href: `https://wa.me/${wa}?text=${msg}` });
  if (vib) btns.push({ key: 'viber', label: 'Viber', href: `viber://chat?number=${encodeURIComponent('+' + vib)}` });
  if (tg) {
    if (/^\+?[0-9]{6,}$/.test(tg)) btns.push({ key: 'telegram', label: 'Telegram', href: `https://t.me/+${intlPhone(tg)}` });
    else btns.push({ key: 'telegram', label: 'Telegram', href: `https://t.me/${tg.replace(/^@/, '')}?text=${msg}` });
  }
  if (call) btns.push({ key: 'call', label: t('ဖုန်းခေါ်ရန်'), href: `tel:${call}` });
  if (!btns.length) return null;

  return (
    <div className={`chat-btns ${compact ? 'chat-btns-compact' : ''}`}>
      {btns.map((b) => (
        <a
          key={b.key}
          className={`chat-btn chat-${b.key}`}
          href={b.href}
          target={b.key === 'call' ? undefined : '_blank'}
          rel="noreferrer"
          title={b.label}
        >
          {b.key === 'call'
            ? <span className="chat-btn-emoji">📞</span>
            : <IconImg className="chat-btn-img" size={compact ? 'chat-compact' : 'chat'} src={`/icons/${b.key}.png`} alt={b.label} />}
          <span>{b.label}</span>
        </a>
      ))}
    </div>
  );
}
