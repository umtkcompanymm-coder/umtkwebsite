import { useState, useEffect } from 'react';
import { NavLink, Outlet, useNavigate, Link } from 'react-router-dom';
import '../../styles/admin.css';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { ToastProvider } from '../../components/Toast.jsx';
import { api } from '../../api.js';

// 🏪 Agent / Company Portal — sidebar layout (Public Marketplace)
// ပြင်ပ Agent များအတွက် ကိုယ်ပိုင် dashboard — ကိုယ့်စာရင်းများကိုသာ စီမံနိုင်
export default function PortalLayout() {
  const { user, logout } = useAuth();
  const { settings } = useSettings();
  const { t } = useLang();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [me, setMe] = useState(null);
  const [openMobile, setOpenMobile] = useState(false);

  useEffect(() => {
    api.get('/api/agent/me').then((r) => setMe(r)).catch(() => {});
  }, []);

  const nav = [
    { to: '/portal', end: true, label: '📊 Dashboard' },
    { to: '/portal/properties', label: '🏠 ကျွန်ုပ်၏ စာရင်းများ' },
    { to: '/portal/properties/new', label: '➕ စာရင်းအသစ် တင်ရန်' },
    { to: '/portal/import', label: '📥 Social Post Import' },
    { to: '/portal/inquiries', label: '📩 မေးမြန်းချက်များ' },
    { to: '/portal/settings', label: '⚙️ ပရိုဖိုင်/ဆက်တင်' },
  ];

  const doLogout = async () => {
    await logout();
    navigate('/portal/login');
  };

  const used = me?.stats?.total ?? 0;

  return (
    <div className="admin-shell portal">
      {openMobile && <div className="sidebar-backdrop show" onClick={() => setOpenMobile(false)} />}
      <aside className={`sidebar ${openMobile ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="sidebar-logo">
            {settings?.logo ? <img src={settings.logo} alt="logo" /> : <span>🏪</span>}
          </div>
          <div className="name">{t('Agent Portal')}</div>
          <div className="sub">{me?.user?.agency_name || me?.user?.full_name || settings?.tagline || ''}</div>
          {me && (
            <div className="portal-quota" style={{ marginTop: 8 }}>
              <div className="portal-quota-text">🎫 {t('စာရင်းတင်ခြင်း — အခမဲ့ · အကန့်အသတ်မဲ့')} · {t('စာရင်း')}: {used}</div>
            </div>
          )}
        </div>
        <nav className="sidebar-nav">
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              onClick={() => setOpenMobile(false)}>
              {item.label}
            </NavLink>
          ))}
          {user && (
            <a className="nav-item" href={`/agent/${user.id}`} target="_blank" rel="noreferrer">🌐 {t('ကျွန်ုပ်၏ Public Profile')}</a>
          )}
        </nav>
        <div className="sidebar-foot">
          <NavLink to="/" className="nav-item" onClick={() => setOpenMobile(false)}>🏠 {t('Website သို့')}</NavLink>
          <button className="nav-item" style={{ background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', width: '100%' }} onClick={doLogout}>🚪 {t('ထွက်မည်')}</button>
        </div>
      </aside>
      <div className="admin-main">
        <header className="admin-topbar">
          <button className="btn btn-ghost burger" onClick={() => setOpenMobile(!openMobile)}>☰</button>
          <div className="page-title">{t('🏪 Agent / Company Portal')}</div>
          <div className="topbar-user">
            <span className="badge" style={{ background: 'var(--primary,#14532d)', color: '#fff' }}>🎫 {t('စာရင်းတင်ခြင်း အခမဲ့')}</span>
            <Link to="/portal/settings" className="btn-link">{me?.user?.full_name || user?.full_name || ''}</Link>
          </div>
        </header>
        <main className="admin-content" id="main">
          <ToastProvider>
            <Outlet />
          </ToastProvider>
        </main>
      </div>
    </div>
  );
}
