// မျှဝေရန် (Share) — ခလုတ် နှိပ်လျှင် လူမှုကွန်ရက် ပလက်ဖောင်း များသို့ တိုက်ရိုက် share လုပ်နိုင်သော
// popup menu ဖွင့်ပေးသည် (Facebook / TikTok / Viber / Telegram / Instagram / X / LinkedIn / WhatsApp + လင့် ကူးယူ)
// popup ကို React portal (document.body) ဖြင့် ပြသည် — ကတ်/ရုပ်ပုံထဲက CSS (overflow, img width, hover transform)
// များ မသက်ရောက်စေရန် · နေရာကို ခလုတ်နားက နေရာလွတ်ပေါ် မူတည်၍ အပေါ်/အောက်/ဘယ်/ညာ အလိုအလျောက် ညှိသည်
import { cloneElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLang } from '../context/LangContext.jsx';
import { InstagramIcon, LinkedInIcon, XIcon } from './SocialIcons.jsx';
import IconImg from './IconImg.jsx';

const enc = encodeURIComponent;

// လင့် clipboard ကူးရန် — secure context ၌ Clipboard API၊ မရလျှင် execCommand fallback
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

// ပလက်ဖောင်း စာရင်း — href: ပြင်ပ share intent URL · onClick ရှိလျှင် href အစား သုံးသည်
// (Instagram က web share intent မရှိ — ဖုန်းတွင် app share sheet ဖွင့်၊ desktop တွင် လင့် ကူးယူ)
export function shareTargets(url, title, copy) {
  const u = enc(url);
  const tt = enc(String(title || url));
  const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  return [
    { key: 'facebook', label: 'Facebook', img: '/icons/facebook.png', href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { key: 'tiktok', label: 'TikTok', img: '/icons/tiktok.png', href: `https://www.tiktok.com/share?url=${u}` },
    { key: 'viber', label: 'Viber', img: '/icons/viber.png', href: `viber://forward?text=${tt}%20${u}` },
    { key: 'telegram', label: 'Telegram', img: '/icons/telegram.png', href: `https://t.me/share/url?url=${u}&text=${tt}` },
    {
      key: 'instagram', label: 'Instagram', svg: <InstagramIcon />,
      onClick: () => { if (isMobile()) window.location.href = `instagram://sharesheet?url=${u}`; else copy(); },
    },
    { key: 'x', label: 'X (Twitter)', svg: <XIcon />, href: `https://twitter.com/intent/tweet?url=${u}&text=${tt}` },
    { key: 'linkedin', label: 'LinkedIn', svg: <LinkedInIcon />, href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { key: 'whatsapp', label: 'WhatsApp', img: '/icons/whatsapp.png', href: `https://wa.me/?text=${tt}%20${u}` },
  ];
}

export default function ShareMenu({ url, title, image, trigger }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pos, setPos] = useState(null); // { top, left } — popup နေရာ (viewport coords)
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const copiedTimer = useRef(null);

  const doCopy = async () => {
    await copyText(url);
    setCopied(true);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 2000);
  };

  const openMenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const r = btnRef.current.getBoundingClientRect();
    // ပထမဆုံး render အတွက် ယာယီ နေရာ — useLayoutEffect တွင် တိုင်းတာပြီး အတိအကျ ညှိမည် (paint မဖြစ်မီ)
    setPos({ top: r.bottom + 8, left: Math.max(8, r.right - 260) });
    setOpen((o) => !o);
  };

  // Popup ကို ခလုတ်နား နေရာလွတ်ပေါ် မူတည်၍ ထားရန် —
  // အပေါ်/အောက်: အောက်မှာ နေရာမလောက်လျှင် အပေါ်သို့ လှန် · ဘယ်/ညာ: ညာဘက် နေရာပိုရှိလျှင် ညာညှိ၊ မဟုတ်လျှင် ဘယ်ညှိ
  // (useLayoutEffect — paint မဖြစ်မီ ပြေးသောကြောင့် ယာယီနေရာကို မမြင်ရပါ)
  useLayoutEffect(() => {
    if (!open || !popRef.current || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const pw = popRef.current.offsetWidth;
    const ph = popRef.current.offsetHeight;
    const m = 8;
    const preferLeft = r.left > window.innerWidth - r.right; // ဘယ်ဘက် နေရာပိုရှိသလား
    let left = preferLeft ? r.left : r.right - pw;
    left = Math.max(m, Math.min(left, window.innerWidth - pw - m));
    let top = r.bottom + ph + m <= window.innerHeight ? r.bottom + m : Math.max(m, r.top - ph - m);
    setPos((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left }));
  }, [open]);

  // popup ဖွင့်နေစဉ် — popup နဲ့ trigger နှစ်ခုလုံး အပြင် နှိပ်လျှင် / Escape / scroll / resize ဆိုလျှင် ပိတ်
  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => {
      const inWrap = wrapRef.current && wrapRef.current.contains(e.target);
      const inPop = popRef.current && popRef.current.contains(e.target);
      if (!inWrap && !inPop) setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onScroll = () => setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const targets = shareTargets(url, title, doCopy);

  return (
    <span className="share-menu" ref={wrapRef} onClick={(e) => e.stopPropagation()}>
      {cloneElement(trigger, { ref: btnRef, onClick: openMenu, 'aria-haspopup': 'true', 'aria-expanded': open })}
      {open && pos && createPortal(
        <div className="share-pop" style={pos} ref={popRef} role="menu" aria-label={t('မျှဝေရန်')}>
          {image && (
            <div className="share-pop-preview">
              <img src={image} alt="" aria-hidden="true" />
            </div>
          )}
          <div className="share-pop-title">{t('မျှဝေရန်')}</div>
          <div className="share-pop-grid">
            {targets.map((x) => (
              x.onClick ? (
                <button key={x.key} type="button" className="share-pop-item" role="menuitem"
                  onClick={x.onClick} title={x.label}>
                  {x.img ? <IconImg size="share" src={x.img} alt="" /> : x.svg}
                  <span>{x.label}</span>
                </button>
              ) : (
                <a key={x.key} className="share-pop-item" role="menuitem" href={x.href}
                  target="_blank" rel="noreferrer" title={x.label} onClick={(e) => e.stopPropagation()}>
                  {x.img ? <IconImg size="share" src={x.img} alt="" /> : x.svg}
                  <span>{x.label}</span>
                </a>
              )
            ))}
          </div>
          <button type="button" className={`share-pop-copy${copied ? ' copied' : ''}`} role="menuitem" onClick={doCopy}>
            {copied ? '✅' : '🔗'} {copied ? t('လင့်ကို ကူးယူပြီးပါပြီ') : t('လင့် ကူးယူ')}
          </button>
        </div>,
        document.body
      )}
    </span>
  );
}
