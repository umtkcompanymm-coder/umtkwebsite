import { useState, useEffect, useRef } from 'react';
import { NavLink, Outlet, useNavigate, Link, useLocation } from 'react-router-dom';
import '../../styles/admin.css';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { ToastProvider } from '../../components/Toast.jsx';
import { api } from '../../api.js';
import LangSwitch from '../../components/LangSwitch.jsx';
import {
  IconDashboard, IconHome, IconPlus, IconDownload, IconMail, IconSettings, IconHelp,
  IconGlobe, IconLogout, IconMenu, IconCard, IconAlert,
} from '../../components/Icons.jsx';

// 🏪 Company/Agent Portal — sidebar layout (Public Marketplace)
// ပြင်ပ Agent များအတွက် ကိုယ်ပိုင် dashboard — ကိုယ့်စာရင်းများကိုသာ စီမံနိုင်
export default function PortalLayout() {
  const { user, logout } = useAuth();
  const { settings } = useSettings();
  const { t, ensureAdminDict } = useLang();

  // 🌐 portal စာမျက်နှာများ၏ English ဘာသာပြန် အပိုင်းကို ဆွဲ (website က မ ဆွဲပါ)
  useEffect(() => { ensureAdminDict(); }, [ensureAdminDict]);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [me, setMe] = useState(null);
  const [openMobile, setOpenMobile] = useState(false);
  const burgerRef = useRef(null);
  const sidebarRef = useRef(null);

  useEffect(() => {
    const loadMe = () => api.get('/api/agent/me').then(setMe).catch(() => {});
    loadMe();
    const onInquiriesChanged = () => loadMe();
    window.addEventListener('portal-inquiries-changed', onInquiriesChanged);
    return () => window.removeEventListener('portal-inquiries-changed', onInquiriesChanged);
  }, []);

  // ♿ Mobile drawer: Escape ပိတ် + focus trap + focus return (burger button)
  useEffect(() => {
    if (!openMobile) return;
    const focusables = () => Array.from(
      sidebarRef.current?.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])') || []
    ).filter((el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true');
    requestAnimationFrame(() => { focusables()[0]?.focus(); });
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); setOpenMobile(false); burgerRef.current?.focus(); return; }
      if (e.key === 'Tab') {
        const items = focusables();
        if (!items.length) return;
        const first = items[0]; const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openMobile]);

  const nav = [
    { to: '/portal', end: true, label: 'ဒက်ရှ်ဘုတ်', icon: <IconDashboard /> },
    { to: '/portal/properties', label: 'ကျွန်ုပ်၏ စာရင်းများ', icon: <IconHome /> },
    { to: '/portal/properties/new', label: 'စာရင်းအသစ် တင်ရန်', icon: <IconPlus /> },
    { to: '/portal/import', label: 'Post မှ စာရင်း တင်သွင်းရန်', icon: <IconDownload /> },
    { to: '/portal/inquiries', label: 'မေးမြန်းချက်များ', icon: <IconMail /> },
    { to: '/portal/settings', label: 'ပရိုဖိုင် / ဆက်တင်', icon: <IconSettings /> },
    { to: '/portal/help', label: 'လမ်းညွှန် (Help)', icon: <IconHelp /> },
  ];

  // Active nav တစ်ခုထဲ ဖြစ်ရန် — အရှည်ဆုံး prefix match က အနိုင်ယူသည်
  // (ဥပမာ — /portal/properties/new တွင် 'စာရင်းအသစ်' ကပဲ active ဖြစ်ပြီး
  //  'ကျွန်ုပ်၏ စာရင်းများ' လည်း အတူ active မဖြစ်စေရ)
  const { pathname } = useLocation();
  const prefixMatches = nav.filter((n) =>
    n.end ? pathname === n.to : pathname === n.to || pathname.startsWith(n.to + '/')
  );
  const activeTo = prefixMatches.reduce(
    (best, n) => (!best || n.to.length > best.length ? n.to : best),
    null
  );

  const activeItem = nav.find((n) => n.to === activeTo);
  const pageTitle = activeItem ? t(activeItem.label) : t('ကုမ္ပဏီ/အကျိုးဆောင် Portal');

  const doLogout = async () => {
    await logout();
    navigate('/login'); // unified login (form တစ်ခုတည်း)
  };

  // 💳 Quota — server /api/agent/me မှ (listing limit enforce နှင့် တူညီသော တွက်ချက်မှု)
  const used = me?.quota?.used ?? me?.stats?.active ?? 0;
  const listingLimit = Number.isFinite(me?.quota?.limit) ? me.quota.limit : Infinity;
  const atLimit = Number.isFinite(listingLimit) && used >= listingLimit;

  return (
    <div className="admin-shell portal">
      {/* ♿ Skip link — keyboard ဖြင့် အဓိက အကြောင်းအရာသို့ တိုက်ရိုက် (WCAG 2.4.1) */}
      <a className="skip-link" href="#main">{t('အဓိက အကြောင်းအရာ')}</a>
      {openMobile && <div className="sidebar-backdrop show" onClick={() => { setOpenMobile(false); burgerRef.current?.focus(); }} />}
      <aside id="portal-sidebar" ref={sidebarRef} className={`sidebar ${openMobile ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="sidebar-logo">
            {me?.user?.agency_logo
              ? <img src={me.user.agency_logo} alt="logo" style={{ objectFit: 'contain' }} />
              : settings?.logo
                ? <img src={settings.logo} alt="logo" />
                : <img src="/icons/umtk-logo.png" alt={settings?.company_name || 'UMTK Real Estate'} />}
          </div>
          <div className="name">{t('ကုမ္ပဏီ/အကျိုးဆောင် Portal')}</div>
          <div className="sub">{me?.user?.agency_name || me?.user?.full_name || settings?.tagline || ''}</div>
          {me && (
            <div className="portal-quota" style={{ marginTop: 8 }}>
              <div className="portal-quota-text" style={atLimit ? { color: 'var(--warning-readable)', fontWeight: 700 } : undefined}>
                <IconCard /> {t('စာရင်းတင်ခြင်း')}: {used}{Number.isFinite(listingLimit) ? ` / ${listingLimit}` : ''}
              </div>
              {atLimit && (
                <div className="text-xs" style={{ marginTop: 4 }}>
                  <span style={{ color: 'var(--warning-readable)', fontWeight: 600 }}><IconAlert /> {t('အဆင့်မြှင့်ရန် Company ကို ဆက်သွယ်ပါ')}</span>
                </div>
              )}
            </div>
          )}
        </div>
        <nav className="sidebar-nav">
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}
              // function form — v6 က string ပေးလျှင် auto 'active' ထပ်ထည့်တာ ကာကွယ်ရန်
              className={() => `nav-item ${activeTo === item.to ? 'active' : ''}`}
              onClick={() => setOpenMobile(false)}>
              {item.icon}
              {t(item.label)}
              {item.to === '/portal/inquiries' && Number(me?.stats?.new_inquiries) > 0 && (
                <span className="badge" style={{ marginLeft: 8, background: 'var(--danger)', color: '#fff' }} aria-label={`${me.stats.new_inquiries} ${t('အသစ်')}`}>{me.stats.new_inquiries}</span>
              )}
            </NavLink>
          ))}
          {user && (
            <a className="nav-item" href={`/agent/${user.id}`} target="_blank" rel="noreferrer"><IconGlobe /> {t('ကျွန်ုပ်၏ Public Profile')}</a>
          )}
        </nav>
        <div className="sidebar-foot">
          <NavLink to="/" className="nav-item" onClick={() => setOpenMobile(false)}><IconHome /> {t('Website သို့')}</NavLink>
          <button className="nav-item" style={{ background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', width: '100%' }} onClick={doLogout}><IconLogout /> {t('ထွက်မည်')}</button>
        </div>
      </aside>
      <div className="admin-main">
        <header className="admin-topbar">
          <button ref={burgerRef} className="icon-btn burger" aria-label={t('မီနူး')} title={t('မီနူး')} aria-expanded={openMobile} aria-controls="portal-sidebar" onClick={() => setOpenMobile((v) => !v)}><IconMenu /></button>
          <div className="page-title">{pageTitle}</div>
          <div className="spacer" />
          <LangSwitch className="lang-switch-topbar" withIcon />
          <div className="topbar-user">
            <span className="badge" style={{ background: 'var(--brand)', color: '#fff' }}><IconCard /> {me?.plan?.label || 'Free'}</span>
            <Link to="/portal/settings" className="btn-link">{me?.user?.full_name || user?.full_name || ''}</Link>
          </div>
        </header>
        <main className="admin-content" id="main" tabIndex={-1}>
          <ToastProvider>
            <Outlet />
          </ToastProvider>
        </main>
      </div>
    </div>
  );
}
