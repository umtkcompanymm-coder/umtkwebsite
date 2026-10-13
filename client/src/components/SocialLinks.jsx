// Renders contact + social links from settings. Only shows entries that have a value.
// Modes: contactOnly → just phone/email/address/hours · socialOnly → just social channels · default → everything
import { intlPhone } from './ChatButtons.jsx';
import { InstagramIcon, LinkedInIcon, XIcon } from './SocialIcons.jsx';
import { IconPhone, IconMail, IconClock, IconPin } from './Icons.jsx';
// 🌐 ဆက်တင် တန်ဖိုးများ (ဖွင့်လှစ်ချိန် · လိပ်စာ · tagline) — server မှ ?lang= ဖြင့် ဘာသာပြန်
// ရောက်လာပြီးသား (settings.i18n · ဘာသာပြန် မဖြည့်ရသေးလျှင် မြန်မာမူရင်း fallback)။
// ဒါပေမယ့် **dictionary** ထဲပါသည့် စာသားလည်း ဖြစ်နိုင်သဖြင့် T() bridge ဖြင့် ထပ်စစ်သည်
// (ဥပမာ tagline ကို admin က မြန်မာ ရိုက်ထားပြီး dictionary ထဲ ဘာသာပြန် ရှိနိုင်သည်)
import { T } from '../lib/i18nRuntime.js';
import IconImg from './IconImg.jsx';

// တကယ့် ဆိုရှယ်မီဒီယာ logo ပုံများ (client/public/icons/)
const SOCIAL_IMG = {
  whatsapp: '/icons/whatsapp.png',
  viber: '/icons/viber.png',
  telegram: '/icons/telegram.png',
  facebook: '/icons/facebook.png',
  tiktok: '/icons/tiktok.png',
  youtube: '/icons/youtube.png',
};

// @username သို့မဟုတ် URL — နှစ်မျိုးလုံး ချိန်ပေးသည်
const toProfile = (v, domain) => {
  const s = String(v || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^www\./i.test(s)) return `https://${s}`;
  return `https://${domain}/${s.replace(/^@/, '')}`;
};

export default function SocialLinks({ s = {}, withPhoneEmail = true, withAddress = false, contactOnly = false, socialOnly = false }) {
  const items = [];
  const showContact = !socialOnly && (withPhoneEmail || contactOnly);
  const showSocial = !contactOnly;
  if (showContact) {
    // ဖုန်းနံပါတ် အများအပြား — ထည့်ထားသော နံပါတ်များသာ ပြမည် (နံပါတ်တပ်မထားပါ)
    const phones = [s.phone, s.phone2, s.phone3].filter((p) => p && String(p).trim());
    phones.forEach((p) => {
      items.push({ svg: <IconPhone aria-hidden="true" />, label: String(p).trim(), href: `tel:${String(p).trim()}` });
    });
    if (s.email) items.push({ svg: <IconMail aria-hidden="true" />, label: s.email, href: `mailto:${s.email}` });
    if (s.open_hours) items.push({ svg: <IconClock aria-hidden="true" />, label: T(s.open_hours), href: null });
  }
  if (withAddress && s.address) items.push({ svg: <IconPin aria-hidden="true" />, label: T(s.address), href: null });
  if (showSocial && s.whatsapp) items.push({ img: SOCIAL_IMG.whatsapp, label: 'WhatsApp', href: `https://wa.me/${intlPhone(s.whatsapp)}`, external: true, cls: 'whatsapp' });
  if (showSocial && s.viber) items.push({ img: SOCIAL_IMG.viber, label: 'Viber', href: `viber://chat?number=${encodeURIComponent('+' + intlPhone(s.viber))}`, external: true, cls: 'viber' });
  if (showSocial && s.telegram) items.push({ img: SOCIAL_IMG.telegram, label: 'Telegram', href: `https://t.me/${String(s.telegram).replace(/^@/, '')}`, external: true, cls: 'telegram' });
  if (showSocial && s.facebook) items.push({ img: SOCIAL_IMG.facebook, label: 'Facebook', href: s.facebook, external: true, cls: 'facebook' });
  if (showSocial && s.tiktok) items.push({ img: SOCIAL_IMG.tiktok, label: 'TikTok', href: s.tiktok.startsWith('http') ? s.tiktok : `https://www.tiktok.com/@${s.tiktok.replace(/^@/, '')}`, external: true, cls: 'tiktok' });
  if (showSocial && s.youtube) items.push({ img: SOCIAL_IMG.youtube, label: 'YouTube', href: s.youtube, external: true, cls: 'youtube' });
  if (showSocial && s.instagram) items.push({ svg: <InstagramIcon />, label: 'Instagram', href: toProfile(s.instagram, 'www.instagram.com'), external: true, cls: 'instagram' });
  if (showSocial && s.linkedin) items.push({ svg: <LinkedInIcon />, label: 'LinkedIn', href: toProfile(s.linkedin, 'www.linkedin.com/in'), external: true, cls: 'linkedin' });
  if (showSocial && s.x) items.push({ svg: <XIcon />, label: 'X (Twitter)', href: toProfile(s.x, 'x.com'), external: true, cls: 'x' });
  if (showSocial && s.website) items.push({ icon: '🌐', label: 'Website', href: s.website, external: true });

  // ဆိုရှယ် သီးသန့် (footer) — လှပသော အဝိုင်းခလုတ်များအဖြစ် ပြမည်
  if (socialOnly) {
    const social = items.filter((it) => it.external);
    if (!social.length) return null;
    return (
      <div className="social-icon-row">
        {social.map((it, i) => (
          <a key={i} className={`social-icon-btn social-ico-${it.cls || ''}`} href={it.href} target="_blank" rel="noreferrer" title={it.label} aria-label={it.label}>
            {/* ⬛ icon-size system — `--ic-social` token (footer အဝိုင်းခလုတ်အတွင်း) */}
            {it.svg ? it.svg : it.img ? <IconImg size="social" src={it.img} alt={it.label} /> : <span>{it.icon}</span>}
          </a>
        ))}
      </div>
    );
  }

  return (
    <>
      {items.map((it, i) =>
        it.href ? (
          <LinkRow key={i} it={it} />
        ) : (
          <span key={i} style={{ fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 8, padding: '3px 0' }}>
            {it.svg ? <span className="social-link-ico svg">{it.svg}</span> : it.icon}
            <span>{it.label}</span>
          </span>
        )
      )}
    </>
  );
}

function LinkRow({ it }) {
  const props = { target: '_blank', rel: 'noreferrer' };
  return (
    <a className="social-link" href={it.href} {...(it.external ? props : {})}>
      {it.svg ? <span className="social-link-ico svg">{it.svg}</span> : it.img ? <IconImg className="social-link-ico" size="link" src={it.img} alt="" /> : <span>{it.icon}</span>}
      {it.label}
    </a>
  );
}
