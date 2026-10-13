// အိမ်ခြံမြေ တစ်ခုချင်းစီ သီးသန့် Social Media ကြော်ငြာလင့်များ — ထည့်ထားသော လင့်များသာ ပြမည်
// (Company-level SocialLinks နဲ့ မရော — ဤအရာက property ရဲ့ fb_url/tiktok_url/youtube_url/
//  instagram_url/linkedin_url/x_url ကို ပြသည်)
import { InstagramIcon, LinkedInIcon, XIcon } from './SocialIcons.jsx';
import IconImg from './IconImg.jsx';

const SOCIAL_IMG = {
  facebook: '/icons/facebook.png',
  tiktok: '/icons/tiktok.png',
  youtube: '/icons/youtube.png',
};

// URL မဟုတ်ဘဲ @username ဖြစ်နေလျှင်လည်း ချိန်ပေးသည်
const toHref = (kind, v) => {
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  if (kind === 'tiktok') return `https://www.tiktok.com/@${v.replace(/^@/, '')}`;
  if (kind === 'instagram') return `https://www.instagram.com/${v.replace(/^@/, '')}`;
  if (kind === 'linkedin') return `https://www.linkedin.com/in/${v.replace(/^@/, '')}`;
  if (kind === 'x') return `https://x.com/${v.replace(/^@/, '')}`;
  return v;
};

export default function PropertySocialLinks({ p = {}, size = 38 }) {
  const items = [
    { kind: 'facebook', label: 'Facebook', url: p.fb_url, img: SOCIAL_IMG.facebook },
    { kind: 'tiktok', label: 'TikTok', url: p.tiktok_url, img: SOCIAL_IMG.tiktok },
    { kind: 'youtube', label: 'YouTube', url: p.youtube_url, img: SOCIAL_IMG.youtube },
    { kind: 'instagram', label: 'Instagram', url: p.instagram_url, svg: <InstagramIcon /> },
    { kind: 'linkedin', label: 'LinkedIn', url: p.linkedin_url, svg: <LinkedInIcon /> },
    { kind: 'x', label: 'X (Twitter)', url: p.x_url, svg: <XIcon /> },
  ].filter((it) => it.url && String(it.url).trim());

  if (!items.length) return null;

  return (
    <div className="prop-social-row">
      {items.map((it) => (
        <a
          key={it.kind}
          className={`prop-social-btn social-ico-${it.kind}`}
          href={toHref(it.kind, String(it.url).trim())}
          target="_blank"
          rel="noreferrer"
          title={it.label}
          aria-label={it.label}
          style={{ width: size, height: size }}
        >
          {/* ⬛ icon-size system — PNG ကို `--ic-social-btn` (22px) token အထိသာ ကန့်သတ်သည်
              (ယခင် CSS rule မရှိသဖြင့် 96×96 PNG သည် 96px အဖြစ် ကြီးနေခဲ့သည်) */}
          {it.svg ? it.svg : <IconImg size="social-btn" src={it.img} alt={it.label} />}
        </a>
      ))}
    </div>
  );
}
