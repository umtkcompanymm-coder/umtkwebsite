import { useEffect, useState, useRef } from 'react';
import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import SocialLinks from '../../components/SocialLinks.jsx';
import ThemeBar from '../../components/ThemeBar.jsx';
import AIChatWidget from '../../components/AIChatWidget.jsx';
import { IconSettings, IconUser, IconMenu, IconX } from '../../components/Icons.jsx';
import { useFavorites } from '../../hooks/useFavorites.js';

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
  const { lang, setLang, t } = useLang();
  const { ids: favIds } = useFavorites();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const menuBtnRef = useRef(null);
  const menuRef = useRef(null); // mobile menu panel — ၎င်း အတွင်းနှိပ်လျှင် menu မပိတ်စေရန်
  const loginRef = useRef(null); // login dropdown — အပြင်နှိပ်လျှင် ပိတ်ရန်
  const location = useLocation();
  // Website — ဝင်ထားသော User ရှိလျှင် သူ၏ ကိုယ်ပိုင်ရွေးချယ်မှု (Admin နှင့် ထပ်တူ)၊
  // မရှိလျှင် guest (website visitor) — Dark Mode / Glass / Theme တစ်ခါချိန်းနှင့် နှစ်ဖက်လုံး သက်ရောက်ရန်
  useEffect(() => { setPersonalScope?.(user ? String(user.id) : 'guest'); }, [user?.id]);
  // စာမျက်နှာ ပြောင်းတိုင်း menu ပိတ်သည် (link click ဖြင့် navigate ဖြစ်သောအခါ)
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);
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
    const onDoc = (e) => {
      if (isInsideRefs(e, [menuBtnRef, menuRef])) return;
      setMenuOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('click', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);
  // Login dropdown — အပြင်နှိပ်/Esc နှိပ်လျှင် ပိတ်သည်
  useEffect(() => {
    if (!loginOpen) return;
    const onDoc = (e) => { if (isInsideRefs(e, [loginRef])) return; setLoginOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setLoginOpen(false); };
    document.addEventListener('click', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [loginOpen]);
  return (
    <div className="site-page" style={{ '--site-width': SITE_WIDTHS[s.site_width] || '1200px' }}>
      <nav className="site-nav">
        <div className="site-nav-inner">
          <Link to="/" className="site-logo">
            {s.logo ? <img src={s.logo} alt="" aria-hidden="true" /> : <img src="/icons/umtk-logo.png" alt="" aria-hidden="true" />}
            <span>{s.company_name || 'အိမ်ခြံမြေစနစ်'}</span>
          </Link>
          <div className="site-links">
            <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>{t('ပင်မ')}</NavLink>
            <NavLink to="/properties" className={({ isActive }) => (isActive ? 'active' : '')}>{t('အိမ်ခြံမြေများ')}</NavLink>
            <NavLink to="/knowledge" className={({ isActive }) => (isActive ? 'active' : '')}>{t('အသိပညာ')}</NavLink>
            <NavLink to="/loan-calculator" className={({ isActive }) => (isActive ? 'active' : '')}>{t('ချေးငွေတွက်စက်')}</NavLink>
            <NavLink to="/about" className={({ isActive }) => (isActive ? 'active' : '')}>{t('အကြောင်း')}</NavLink>
            <NavLink to="/contact" className={({ isActive }) => (isActive ? 'active' : '')}>{t('ဆက်သွယ်ရန်')}</NavLink>
            <NavLink to="/agents" className={({ isActive }) => (isActive ? 'active' : '')}>{t('အကျိုးဆောင်များ')}</NavLink>
          </div>
          <div className="site-actions">
            <NavLink to="/favorites" className={({ isActive }) => `nav-fav${isActive ? ' active' : ''}`} title={t('သိမ်းထားသော စာရင်းများ')}>
              ❤️{favIds.length > 0 ? <span className="fav-count">{favIds.length}</span> : null}
            </NavLink>
            <ThemeBar topbar />
            <div className="site-login" ref={loginRef}>
              <button type="button" className={`site-login-btn${loginOpen ? ' open' : ''}`} aria-expanded={loginOpen} aria-haspopup="true" onClick={(e) => { e.stopPropagation(); setLoginOpen((o) => !o); }}>
                <IconUser /> {t('ဝင်ရန်')}
              </button>
              {loginOpen && (
                <div className="site-login-menu">
                  <Link to="/login" onClick={() => setLoginOpen(false)}><IconSettings /> {t('Staff / Admin')}</Link>
                  <Link to="/portal/login" onClick={() => setLoginOpen(false)}>🏪 {t('Agent / Company')}</Link>
                </div>
              )}
            </div>
          </div>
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
          <NavLink to="/knowledge" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}>{t('အသိပညာ')}</NavLink>
          <NavLink to="/loan-calculator" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}>{t('ချေးငွေတွက်စက်')}</NavLink>
          <NavLink to="/about" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}>{t('အကြောင်း')}</NavLink>
          <NavLink to="/contact" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}>{t('ဆက်သွယ်ရန်')}</NavLink>
          <NavLink to="/agents" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}>{t('အကျိုးဆောင်များ')}</NavLink>
          <NavLink to="/favorites" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMenuOpen(false)}>❤️ {t('သိမ်းထားသော စာရင်းများ')}{favIds.length > 0 ? ` (${favIds.length})` : ''}</NavLink>
          <div className="mobile-login">
            <Link to="/login" onClick={() => setMenuOpen(false)}><IconSettings /> {t('Staff / Admin ဝင်ရန်')}</Link>
            <Link to="/portal/login" onClick={() => setMenuOpen(false)}>🏪 {t('Agent / Company ဝင်ရန်')}</Link>
          </div>
          {/* ဘာသာစကား ပြောင်းရန် — footer မသွားရဘဲ ချက်ချင်း */}
          <div className="mobile-lang">
            {/* text node တစ်ခုတည်း — server prerender (home-shell-parts.js) နှင့် hydration ယှဉ်ရန် */}
            <span className="mobile-lang-label">{`🌐 ${t('ဘာသာစကား')}`}</span>
            <div className="mobile-lang-toggle" role="group" aria-label={t('ဘာသာစကား')}>
              <button type="button" className={lang === 'my' ? 'on' : ''}
                aria-pressed={lang === 'my'}
                onClick={() => setLang('my')}>မြန်မာ</button>
              <button type="button" className={lang === 'en' ? 'on' : ''}
                aria-pressed={lang === 'en'}
                onClick={() => setLang('en')}>English</button>
            </div>
          </div>
        </div>
      </nav>

      {/* main landmark — Lighthouse accessibility (screen reader အတွက် page content နေရာ) */}
      <main id="main">
        <Outlet />
      </main>

      <footer className="site-foot">
        {/* ယုံကြည်စိတ်ချရမှု အချက် ၄ ခု — ကြည့်လိုက်တာနဲ့ Company ကို ယုံကြည်စိတ်ချစေရန် */}
        <div className="foot-trust">
          <span className="ft-item"><span className="ft-ico">✅</span>{t('လိုင်စင်ရ အိမ်ခြံမြေ ဝန်ဆောင်မှု')}</span>
          <span className="ft-item"><span className="ft-ico">📍</span>{t('မြေပုံပေါ်တွင် နေရာအတိအကျ')}</span>
          <span className="ft-item"><span className="ft-ico">🤝</span>{t('ပွင့်လင်းသော ဈေးနှုန်း')}</span>
          <span className="ft-item"><span className="ft-ico">⏱️</span>{t('မြန်ဆန်သော တုံ့ပြန်မှု')}</span>
        </div>
        <div className="site-foot-inner">
          <div>
            {/* h3 — page content ၏ နောက်ဆုံးခေါင်းစဉ် (h2) မှ ဆက်ရန် (h2→h4 skip ကို ရှောင်) */}
            {/* h2 — h1/h2 ပြီးနောက် skip မဖြစ်ရန် (footer h3 က h1-only စာမျက်နှာများတွင် h1→h3 skip ဖြစ်သည်) */}
            <div className="foot-brand">
              {s.logo ? <img src={s.logo} alt="" aria-hidden="true" /> : <img src="/icons/umtk-logo.png" alt="" aria-hidden="true" />}
              <div>
                <h2>{s.company_name || 'အိမ်ခြံမြေစနစ်'}</h2>
                {s.tagline ? <div className="foot-tagline">{s.tagline}</div> : null}
              </div>
            </div>
            <p style={{ fontSize: 13.5, lineHeight: 1.7 }}>{s.about || s.tagline || 'အိမ်၊ ခြံ၊ မြေ အကျိုးဆောင်။ ယုံကြည်စိတ်ချရသော ဝန်ဆောင်မှု။'}</p>
          </div>
          <div>
            <h2>{t('လင့်များ')}</h2>
            <Link to="/">{t('ပင်မ')}</Link>
            <Link to="/properties">{t('အိမ်ခြံမြေများ')}</Link>
            <Link to="/knowledge">{t('အသိပညာ')}</Link>
            <Link to="/loan-calculator">💰 {t('ချေးငွေတွက်စက်')}</Link>
            <Link to="/about">{t('အကြောင်း')}</Link>
            <Link to="/contact">{t('ဆက်သွယ်ရန်')}</Link>
            <Link to="/agents">🏪 {t('အကျိုးဆောင်များ')}</Link>
            <Link to="/portal/login">🏪 Agent Portal</Link>
            <Link to="/login">⚙️ Admin</Link>
            {/* ဆိုရှယ်မီဒီယာ — Links ကော်လံအောက်တွင် (သီးခြားကော်လံ မဟုတ်) */}
            <div className="foot-social-block">
              <h2>{t('ဆိုရှယ်မီဒီယာ')}</h2>
              <SocialLinks s={s} socialOnly />
            </div>
          </div>
          <div>
            <h2>{`🌐 ${lang === 'my' ? 'Language' : 'ဘာသာစကား'}`}</h2>
            <div className="lang-switch-row">
              <span className={`lang-label ${lang === 'my' ? 'on' : ''}`}>မြန်မာ</span>
              <button type="button" role="switch" aria-checked={lang === 'en'}
                className={`lang-switch ${lang === 'en' ? 'on' : ''}`}
                aria-label={lang === 'my' ? 'Switch to English' : 'မြန်မာဘာသာသို့ ပြောင်းရန်'}
                title={lang === 'my' ? 'Switch to English' : 'မြန်မာဘာသာသို့ ပြောင်းရန်'}
                onClick={() => setLang(lang === 'my' ? 'en' : 'my')}>
                <span className="lang-switch-knob" />
              </button>
              <span className={`lang-label ${lang === 'en' ? 'on' : ''}`}>English</span>
            </div>
          </div>
          <div>
            <h2>{t('ဆက်သွယ်ရန်')}</h2>
            <SocialLinks s={s} contactOnly withAddress />
            {!s.phone && !s.email && !s.address && !s.whatsapp && !s.viber && !s.telegram && !s.facebook && (
              <span className="foot-empty-hint">{t('ဆက်သွယ်ရန် အချက်အလက် မရရှိနိုင်သေးပါ — မကြာမီ ထည့်သွင်းပေးပါမည်')}</span>
            )}
          </div>
        </div>
        <div className="copy">{`© ${new Date().getFullYear()} ${s.company_name || 'အိမ်ခြံမြေစနစ်'} — All rights reserved`}</div>
      </footer>

      {/* Website AI Chat — floating widget (မြန်မာလို ရိုက်ရုံနဲ့ အိမ်ခြံမြေ ရှာပေး) */}
      <AIChatWidget />
    </div>
  );
}
