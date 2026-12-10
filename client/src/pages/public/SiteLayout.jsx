import { useEffect, useState, useRef } from 'react';
import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import LangSwitch from '../../components/LangSwitch.jsx';
import SocialLinks from '../../components/SocialLinks.jsx';
import ThemeBar from '../../components/ThemeBar.jsx';
import AIChatWidget from '../../components/AIChatWidget.jsx';
import { IconUser, IconMenu, IconX, IconShield, IconPin, IconMoney, IconClock, IconHeart, IconGlobe, IconAgent, IconSettings } from '../../components/Icons.jsx';
import { useFavorites } from '../../hooks/useFavorites.js';
import { prefetchOnIdle } from '../../lib/routePrefetch.js';
import CustomerBell from '../../components/CustomerBell.jsx';

// Website အကြောင်းအရာ အကျယ် — Administration → ဆက်တင်မှ ရွေးနိုင်သည် (site_width)
// --site-width ကို root မှာ inline ထားလို့ site.css ရှိ max-width အားလုံး ချက်ချင်း သက်ရောက်သည် (flash မရှိ)
const SITE_WIDTHS = {
  '1200': '1200px',
  '1400': '1400px',
  '1600': '1600px',
  'auto': 'min(94%, 1600px)',
};

// click သည် ref များထဲမှ တစ်ခုခု အတွင်းမှ လာလျှင် true — အပြင်နှိပ်မှသာ menu ပိတ်ရန်။
// composedPath ကို သုံးသောကြောင့် click ဖြင့် React re-render (icon swap) ကြောင့် target က DOM မှ
// ဖြုတ်ခံရလျှင်ပင် မူလ နှိပ်ခဲ့သော path (button/menu အတွင်း) ကို မှန်ကန်စွာ သိသည် —
// contains(e.target) သည် target detached ဖြစ်လျှင် false ပြန်ပြီး menu ကို မှားယွင်းစွာ ပိတ်တတ်သည်။
export function isInsideRefs(e, refs) {
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  return refs.some((ref) => ref.current && (path.includes(ref.current) || ref.current.contains(e.target)));
}

export default function SiteLayout() {
  const { settings, setPersonalScope } = useSettings() || {};
  const s = settings || {};
  const { user } = useAuth();
  const { lang, t } = useLang();
  const { ids: favIds } = useFavorites();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuBtnRef = useRef(null);
  const menuRef = useRef(null); // mobile menu panel — ၎င်း အတွင်းနှိပ်လျှင် menu မပိတ်စေရန်
  const location = useLocation();
  // Website — ဝင်ထားသော User ရှိလျှင် သူ၏ ကိုယ်ပိုင်ရွေးချယ်မှု (Admin နှင့် ထပ်တူ)၊
  // မရှိလျှင် guest (website visitor) — Dark Mode / Glass / Theme တစ်ခါချိန်းနှင့် နှစ်ဖက်လုံး သက်ရောက်ရန်
  useEffect(() => { setPersonalScope?.(user ? String(user.id) : 'guest'); }, [user?.id]);
  // စာမျက်နှာ ပြောင်းတိုင်း menu ပိတ်သည် (link click ဖြင့် navigate ဖြစ်သောအခါ)
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);
  // ♿ WCAG 4.1.3 — route ပြောင်းတိုင်း document.title ကို aria-live region သို့ ကြေညာ
  // (SPA navigation တွင် screen reader က စာမျက်နှာ ပြောင်းကြောင်း မသိရသဖြင့်)
  const [routeAnnouncement, setRouteAnnouncement] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setRouteAnnouncement(document.title || ''), 50);
    return () => clearTimeout(t);
  }, [location.pathname]);
  // ⚡ တူညီသော route chunk များကို ကြိုဆွဲထားသည် (မြေပုံ — leaflet ~216KB + map.css)။
  // ဖုန်းတွင် hover မရှိ၍ link intent မရနိုင်သဖြင့် — မူလစာမျက်နှာ (/) တွင် ခဏနေသူသည်
  // စာရင်းကြည့်ရန် နှိပ်လျှင် ချက်ချင်း ပေါ်သည်။ Data Saver/2G ဖြစ်လျှင် မဆွဲပါ (routePrefetch)
  useEffect(() => {
    if (location.pathname !== '/') return undefined;
    return prefetchOnIdle('/properties', { delay: 4000 });
  }, [location.pathname]);
  // menu ဖွင့်ထားစဉ် — အပြင်နှိပ်လျှင် / Esc နှိပ်လျှင် ပိတ်သည်
  // ⚠️ touchstart/mousedown မဟုတ်ဘဲ 'click' ကိုသာ သုံးသည် — ဖုန်းတွင် touchstart ဖြင့် menu ကို အရင်ပိတ်လိုက်လျှင်
  // panel ထဲက Language toggle / Admin link ၏ click ပျောက်သွားပြီး နှိပ်လို့မရတော့ပါ (click က element ၏ onClick
  // ပြီးမှသာ document သို့ ရောက်သည် — ထို့ကြောင့် onClick က အမြဲ အရင်အလုပ်လုပ်သည်)
  // ⚠️ button ၏ onClick တွင် e.stopPropagation() ထည့်ထားသည် — React 18.3 က discrete event ပြီးနောက်
  // passive effect (ဤ doc listener) ကို event က document သို့ မရောက်မီ flush လုပ်တတ်သည်။ icon ပြောင်းလဲမှုကြောင့်
  // နှိပ်လိုက်သော SVG node က ဖြုတ်ခံရလျှင် contains(e.target) က false ပြန်ပြီး menu ချက်ချင်း ပြန်ပိတ်တတ်သည် —
  // stopPropagation ဖြင့် button ၏ click ကို ဤ listener သို့ လုံးဝ မရောက်အောင် တားထားသည်။
  useEffect(() => {
    if (!menuOpen) return;
    const focusables = () => Array.from(
      menuRef.current?.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])') || []
    ).filter((el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true');
    // mobile menu ပွင့်လာလျှင် ပထမ link သို့ focus ပို့ (keyboard user အတွက်)
    requestAnimationFrame(() => { focusables()[0]?.focus(); });
    const onDoc = (e) => {
      if (isInsideRefs(e, [menuBtnRef, menuRef])) return;
      setMenuOpen(false);
      menuBtnRef.current?.focus();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuBtnRef.current?.focus();
        return;
      }
      if (e.key === 'Tab') {
        const items = focusables();
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('click', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);
  return (
    <div className="site-page" style={{ '--site-width': SITE_WIDTHS[s.site_width] || '1200px' }}>
      {/* ♿ Skip link — keyboard ဖြင့် nav လင့်များ ကျော်ပြီး အဓိက အကြောင်းအရာသို့ (WCAG 2.4.1) */}
      <a className="skip-link" href="#main">{t('အဓိက အကြောင်းအရာ')}</a>
      <nav className="site-nav">
        <div className="site-nav-inner">
          <Link to="/" className="site-logo">
            {s.logo ? <img src={s.logo} alt="" aria-hidden="true" /> : <img src="/icons/umtk-logo.png" alt="" aria-hidden="true" />}
            <span>{s.company_name || t('အိမ်ခြံမြေစနစ်')}</span>
          </Link>
          <div className="site-links">
            <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>{t('ပင်မ')}</NavLink>
            <NavLink to="/properties" className={({ isActive }) => (isActive ? 'active' : '')}>{t('အိမ်ခြံမြေများ')}</NavLink>
            <NavLink to="/wanted" className={({ isActive }) => (isActive ? 'active' : '')}>{t('ဝယ်လိုသည့် စာရင်း')}</NavLink>
            <NavLink to="/knowledge" className={({ isActive }) => (isActive ? 'active' : '')}>{t('အသိပညာ')}</NavLink>
            <NavLink to="/about" className={({ isActive }) => (isActive ? 'active' : '')}>{t('အကြောင်း')}</NavLink>
            {/* ပေါင်းထားသော စာမျက်နှာများ — tab လျှော့ရန် (ဖောက်သည်က လင့်လမ်းကြောင်း ဆက်ရှိသည့်အတိုင်း)
                · ဆက်သွယ်ရန် → “အကြောင်း” စာမျက်နှာအတွင်း (အချက်အလက် + မက်ဆေ့ချ် ဖောင်) — လင့်ဟောင်း /contact → /about#contact
                · နှိုင်းယှဉ်ရန် → ❤️ သိမ်းထားသော စာရင်းများ စာမျက်နှာ၏ ⚖️ ခလုတ် (နှိုင်းယှဉ်ရန် စာရင်းက favorites မှ ဆွဲတာဖြစ်၍)
                နှစ်မျိုးလုံး footer ၏ လင့်များ ကော်လံတွင် တိုက်ရိုက် လင့် ဆက်ရှိသည် (ဖျောက်မထားပါ) */}
            <NavLink to="/favorites" className={({ isActive }) => `nav-fav${isActive ? ' active' : ''}`} title={t('သိမ်းထားသော စာရင်းများ')}>
              <IconHeart aria-hidden="true" />{favIds.length > 0 ? <span className="fav-count">{favIds.length}</span> : null}
            </NavLink>
            {/* ဝင်ရန် — customer ဝင်ထားလျှင် 🔔 bell + အကောင့်လင့် · မဝင်ရသေးလျှင် “ဝင်ရန်” pill တစ်လုံးတည်း
                (/login တွင် register tab — Customer/Agent ရွေးလျှင် ရသည်) */}
            {user && user.role === 'customer' ? (
              <>
                <CustomerBell />
                <Link to="/account" className="admin-link" title={t('အကောင့်')}><IconUser /> {user.full_name || user.username}</Link>
              </>
            ) : (
              <Link to="/login" className="admin-link" title={t('ဝင်ရန် (သို့) အကောင့်ဖွင့်ရန်')}><IconUser /> {t('ဝင်ရန်')}</Link>
            )}
          </div>
          <ThemeBar topbar />
          <button type="button" ref={menuBtnRef}
            className={`site-menu-btn ${menuOpen ? 'open' : ''}`}
            aria-label={t('မီနူး')} aria-expanded={menuOpen}
            onClick={(e) => { e.stopPropagation(); setMenuOpen((o) => !o); }}>
            {menuOpen ? <IconX /> : <IconMenu />}
          </button>
        </div>
        {/* ဖုန်း — hamburger dropdown menu */}
        <div ref={menuRef} className={`site-mobile-menu ${menuOpen ? 'open' : ''}`}>
          <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}>{t('ပင်မ')}</NavLink>
          <NavLink to="/properties" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}>{t('အိမ်ခြံမြေများ')}</NavLink>
          <NavLink to="/wanted" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}>{t('ဝယ်လိုသည့် စာရင်း')}</NavLink>
          <NavLink to="/knowledge" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}>{t('အသိပညာ')}</NavLink>
          <NavLink to="/about" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}>{t('အကြောင်း')}</NavLink>
          {/* ဆက်သွယ်ရန် / နှိုင်းယှဉ်ရန် — desktop header နှင့် တူညီစေရန် ဤနေရာတွင်လည်း tab မထားတော့ပါ
              (footer တွင် လင့် ၂ ခုလုံး ရှိသည် · ဆက်သွယ်ရေးက “အကြောင်း” ထဲ · နှိုင်းယှဉ်သည် ❤️ စာရင်းထဲ) */}
          <NavLink to="/loan-calculator" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}>{t('ချေးငွေ/အရစ်ကျ တွက်စက်')}</NavLink>
          <NavLink to="/favorites" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}><IconHeart aria-hidden="true" /> {t('သိမ်းထားသော စာရင်းများ')}{favIds.length > 0 ? ` (${favIds.length})` : ''}</NavLink>
          {user && user.role === 'customer' ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 4px' }}><CustomerBell /><span className="text-sm muted">{t('အသိပေးချက်များ')}</span></div>
              <Link to="/account" className="admin-link" onClick={() => setMenuOpen(false)}><IconUser /> {user.full_name || user.username}</Link>
            </>
          ) : (
            <Link to="/login" className="admin-link" title={t('ဝင်ရန် (သို့) အကောင့်ဖွင့်ရန်')} onClick={() => setMenuOpen(false)}><IconUser /> {t('ဝင်ရန်')}</Link>
          )}
          {/* ဘာသာစကား ပြောင်းရန် — footer မသွားရဘဲ ချက်ချင်း */}
          <div className="mobile-lang">
            {/* text node တစ်ခုတည်း — server prerender (home-shell-parts.js) နှင့် hydration ယှဉ်ရန် */}
            <span className="mobile-lang-label"><IconGlobe aria-hidden="true" /> {t('ဘာသာစကား')}</span>
            {/* ရွေးထားသည့် ဘာသာစကား တစ်ခုသာ ပြ · click လုပ်မှ စာရင်း ပွင့်သည်
                (prerender shell mirror: server/src/home-shell-parts.js — ပိတ်ထား state ကို တူညီစေရ) */}
            <LangSwitch className="lang-switch-menu-v" />
          </div>
        </div>
      </nav>

      {/* ♿ WCAG 4.1.3 — route ပြောင်းတိုင်းတွင် စာမျက်နှာခေါင်းစဉ်ကို screen reader က ကြေညာရန် */}
      <span aria-live="polite" aria-atomic="true" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
        {routeAnnouncement}
      </span>

      {/* main landmark — Lighthouse accessibility (screen reader အတွက် page content နေရာ) */}
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>

      <footer className="site-foot">
        {/* ယုံကြည်စိတ်ချရမှု အချက် ၄ ခု — ကြည့်လိုက်တာနဲ့ Company ကို ယုံကြည်စိတ်ချစေရန် */}
        <div className="foot-trust">
          <span className="ft-item"><span className="ft-ico"><IconShield aria-hidden="true" /></span>{t('လိုင်စင်ရ အိမ်ခြံမြေ ဝန်ဆောင်မှု')}</span>
          <span className="ft-item"><span className="ft-ico"><IconPin aria-hidden="true" /></span>{t('မြေပုံပေါ်တွင် နေရာအတိအကျ')}</span>
          <span className="ft-item"><span className="ft-ico"><IconMoney aria-hidden="true" /></span>{t('ပွင့်လင်းသော ဈေးနှုန်း')}</span>
          <span className="ft-item"><span className="ft-ico"><IconClock aria-hidden="true" /></span>{t('မြန်ဆန်သော တုံ့ပြန်မှု')}</span>
        </div>
        <div className="site-foot-inner">
          <div>
            {/* h3 — page content ၏ နောက်ဆုံးခေါင်းစဉ် (h2) မှ ဆက်ရန် (h2→h4 skip ကို ရှောင်) */}
            {/* h2 — h1/h2 ပြီးနောက် skip မဖြစ်ရန် (footer h3 က h1-only စာမျက်နှာများတွင် h1→h3 skip ဖြစ်သည်) */}
            <div className="foot-brand">
              {s.logo ? <img src={s.logo} alt="" aria-hidden="true" /> : <img src="/icons/umtk-logo.png" alt="" aria-hidden="true" />}
              <div>
                <h2>{s.company_name || t('အိမ်ခြံမြေစနစ်')}</h2>
                {/* 🌐 tagline — ဆိုက်ဆက်တင် (settings.i18n) မှ ဘာသာပြန် ရောက်လာပြီးသား ·
                    dictionary တွင်ပါ ရှိနိုင်သဖြင့် t() ဖြင့် ထပ်စစ်သည် */}
                {s.tagline ? <div className="foot-tagline">{t(s.tagline)}</div> : null}
              </div>
            </div>
            {/* 🌐 about/tagline (settings data) + မူရင်း စာသား fallback — t() ဖြင့် ဘာသာပြန်
                (မြန်မာ default တွင် t() က မူရင်းကိုပင် ပြန်သဖြင့် SSR shell parity မထိ) */}
            <p style={{ fontSize: 13.5, lineHeight: 1.7 }}>{t(s.about || s.tagline || 'အိမ်၊ ခြံ၊ မြေ အကျိုးဆောင်။ ယုံကြည်စိတ်ချရသော ဝန်ဆောင်မှု။')}</p>
          </div>
          <div>
            <h2>{t('လင့်များ')}</h2>
            <Link to="/">{t('ပင်မ')}</Link>
            <Link to="/properties">{t('အိမ်ခြံမြေများ')}</Link>
            {/* ဖျောက်ထားခဲ့သည့် page မဟုတ်တော့ရန် — /agents (အကျိုးဆောင် စာရင်း) ကို လင့်ထည့်သည် */}
            <Link to="/agents">{t('အကျိုးဆောင်များ')}</Link>
            <Link to="/wanted">{t('ဝယ်လိုသည့် စာရင်း')}</Link>
            <Link to="/knowledge">{t('အသိပညာ')}</Link>
            <Link to="/about">{t('အကြောင်း')}</Link>
            {/* 🔐 ကိုယ်ရေးအချက်အလက် မူဝါါဒ — home-shell-parts.js တွင် ဤလင့်ကို byte-exact mirror လုပ်ထားသည် */}
            {/* Admin ၏ `privacy_page_on` = '0' လျှင် လင့် ဖျောက်သည် — shell (home-shell-parts.js) ကလည်း ဖျောက်သည် / ၂ ဖိုင် ကိုက်ရမည် */}
            {String(s.privacy_page_on) !== '0' ? <Link to="/privacy">{t('ကိုယ်ရေးအချက်အလက် မူဝါဒ')}</Link> : null}
            <Link to="/contact">{t('ဆက်သွယ်ရန်')}</Link>
            <Link to="/compare">{t('နှိုင်းယှဉ်ရန်')}</Link>
            <Link to="/loan-calculator">{t('ချေးငွေ/အရစ်ကျ တွက်စက်')}</Link>
            {/* 🌐 text node တစ်ခုတည်း (template literal) — နေရာလွတ်ပါ ထည့်သည်။
                {t()} ကို သီးသန့် expression အနေဖြင့် ထားလျှင် React က text node ၂ ခု ဖြစ်၍
                `<!-- -->` separator ထည့်သည် — server shell (PORTAL_LINK) က text node တစ်ခုတည်းမို့
                hydration mismatch ဖြစ်မည် */}
            <Link to="/login"><IconAgent aria-hidden="true" />{` ${t('ကုမ္ပဏီ/အကျိုးဆောင် Portal')}`}</Link>
            <Link to="/login" className="foot-admin"><IconSettings aria-hidden="true" /> Admin</Link>
            {/* ဆိုရှယ်မီဒီယာ — Links ကော်လံအောက်တွင် (သီးခြားကော်လံ မဟုတ်) */}
            <div className="foot-social-block">
              <h2>{t('ဆိုရှယ်မီဒီယာ')}</h2>
              <SocialLinks s={s} socialOnly />
            </div>
          </div>
          <div>
            <h2><IconGlobe aria-hidden="true" /> {lang === 'my' ? 'Language' : t('ဘာသာစကား')}</h2>
            {/* ရွေးထားသည့် ဘာသာစကား တစ်ခုသာ ပြ — dropdown (prerender shell: home-shell-parts.js) */}
            <LangSwitch className="lang-switch-footer" menuUp />
          </div>
          <div>
            <h2>{t('ဆက်သွယ်ရန်')}</h2>
            <SocialLinks s={s} contactOnly withAddress />
            {!s.phone && !s.email && !s.address && !s.whatsapp && !s.viber && !s.telegram && !s.facebook && (
              <span className="foot-empty-hint">{t('ဆက်သွယ်ရန် အချက်အလက် မရရှိနိုင်သေးပါ — မကြာမီ ထည့်သွင်းပေးပါမည်')}</span>
            )}
          </div>
        </div>
        <div className="copy">{`© ${new Date().getFullYear()} ${s.company_name || t('အိမ်ခြံမြေစနစ်')} — All rights reserved`}</div>
      </footer>

      {/* Website AI Chat — floating widget (မြန်မာလို ရိုက်ရုံနဲ့ အိမ်ခြံမြေ ရှာပေး) */}
      <AIChatWidget />
    </div>
  );
}
