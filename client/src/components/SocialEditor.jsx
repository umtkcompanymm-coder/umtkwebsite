// Icon-based Social Links Editor — Admin (ကုမ္ပဏီ) နှင့် Property Form နှစ်ခုလုံး သုံးရန် shared
// Text box တစ်ခုတည်း အစား — ချန်နယ်တစ်ခုချင်းစီတွင် brand icon + label + input ပါသော row များ
import { InstagramIcon, LinkedInIcon, XIcon } from './SocialIcons.jsx';
import { useLang } from '../context/LangContext.jsx';
import { IconPhone, IconMail, IconPin, IconGlobe, IconClock } from './Icons.jsx';
import IconImg from './IconImg.jsx';

const PNG = {
  whatsapp: '/icons/whatsapp.png',
  viber: '/icons/viber.png',
  telegram: '/icons/telegram.png',
  facebook: '/icons/facebook.png',
  tiktok: '/icons/tiktok.png',
  youtube: '/icons/youtube.png',
};

// ကုမ္ပဏီအဆင့် ဆိုရှယ်မီဒီယာ (settings keys) — Admin Brand tab
export const COMPANY_SOCIAL_ROWS = [
  { key: 'whatsapp', label: 'WhatsApp', img: PNG.whatsapp, placeholder: '09-123456789' },
  { key: 'viber', label: 'Viber', img: PNG.viber, placeholder: '09-123456789' },
  { key: 'telegram', label: 'Telegram', img: PNG.telegram, placeholder: '@username သို့မဟုတ် +959…' },
  { key: 'facebook', label: 'Facebook', img: PNG.facebook, placeholder: 'https://facebook.com/…' },
  { key: 'instagram', label: 'Instagram', icon: <InstagramIcon />, placeholder: '@username သို့မဟုတ် https://instagram.com/…' },
  { key: 'linkedin', label: 'LinkedIn', icon: <LinkedInIcon />, placeholder: 'https://linkedin.com/in/…' },
  { key: 'x', label: 'X (Twitter)', icon: <XIcon />, placeholder: '@username သို့မဟုတ် https://x.com/…' },
  { key: 'tiktok', label: 'TikTok', img: PNG.tiktok, placeholder: '@username' },
  { key: 'youtube', label: 'YouTube', img: PNG.youtube, placeholder: 'https://youtube.com/@…' },
  { key: 'website', label: 'Website', icon: <IconGlobe />, placeholder: 'https://…' },
];

// ဆက်သွယ်ရန် အချက်အလက် (settings keys) — Admin Brand tab
export const CONTACT_ROWS = [
  { key: 'phone', label: 'ဖုန်း ၁ (ပင်မ)', icon: <IconPhone />, placeholder: '09-123456789' },
  { key: 'phone2', label: 'ဖုန်း ၂', icon: <IconPhone />, placeholder: '09-123456789 (ထပ်ထည့်ရန်)' },
  { key: 'phone3', label: 'ဖုန်း ၃', icon: <IconPhone />, placeholder: '09-123456789 (ထပ်ထည့်ရန်)' },
  { key: 'email', label: 'အီးမေးလ်', icon: <IconMail />, placeholder: 'info@company.com' },
  { key: 'address', label: 'လိပ်စာ', icon: <IconPin />, placeholder: '' },
  { key: 'open_hours', label: 'လုပ်ငန်းချိန် (Open Hours)', icon: <IconClock />, placeholder: 'မနက် ၉ နာရီ – ည ၆ နာရီ' },
];

// အိမ်ခြံမြေ တစ်ခုချင်းစီ (property columns) — Property Form
export const PROPERTY_SOCIAL_ROWS = [
  { key: 'fb_url', label: 'Facebook', img: PNG.facebook, placeholder: 'https://facebook.com/...' },
  { key: 'tiktok_url', label: 'TikTok', img: PNG.tiktok, placeholder: 'https://tiktok.com/@... သို့မဟုတ် @username' },
  { key: 'youtube_url', label: 'YouTube', img: PNG.youtube, placeholder: 'https://youtube.com/watch?v=...' },
  { key: 'instagram_url', label: 'Instagram', icon: <InstagramIcon />, placeholder: 'https://instagram.com/... သို့မဟုတ် @username' },
  { key: 'linkedin_url', label: 'LinkedIn', icon: <LinkedInIcon />, placeholder: 'https://linkedin.com/in/...' },
  { key: 'x_url', label: 'X (Twitter)', icon: <XIcon />, placeholder: 'https://x.com/... သို့မဟုတ် @username' },
];

export default function SocialEditor({ rows, form = {}, set }) {
  const { t } = useLang();
  return (
    <div className="grid grid-2 grid-stack">
      {rows.map((r) => (
        <div className="field" key={r.key}>
          <label className="social-field-label">
            {/* ⬛ icon-size system — `--ic-admin-social` (16px) token cap */}
            <span className="social-ico">{r.img ? <IconImg size="admin-social" src={r.img} alt="" /> : r.icon}</span>
            {t(r.label)}
          </label>
          <input
            className="input"
            value={form[r.key] || ''}
            onChange={(e) => set(r.key, e.target.value)}
            placeholder={t(r.placeholder)}
            aria-label={t(r.label)}
          />
        </div>
      ))}
    </div>
  );
}
