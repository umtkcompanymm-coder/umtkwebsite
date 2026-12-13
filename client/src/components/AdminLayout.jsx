import { useState, useEffect, useRef } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
// Admin app စတင်မှသာ load — main bundle တွင် admin.css မပါတော့ (homepage payload သေးရန်)
import '../styles/admin.css';
import { useAuth } from '../context/AuthContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import ThemeBar from './ThemeBar.jsx';
import ForcePasswordChange from './ForcePasswordChange.jsx';
import { can } from '../lib/permissions.js';
import { useLang } from '../context/LangContext.jsx';
import LangSwitch from './LangSwitch.jsx';
import { ToastProvider } from './Toast.jsx';
import NotificationsBell from './NotificationsBell.jsx';
import ChatAlerts from './ChatAlerts.jsx';
import UserAvatar from './UserAvatar.jsx';
import {
  IconDashboard, IconHome, IconMap, IconChart, IconUsers, IconHistory, IconShield,
  IconBackup, IconMenu, IconLogout, IconSettings, IconDoc, IconHelp, IconGlobe, IconMail, IconAgent, IconTag, IconTrend, IconPie, IconTrendUp, IconBulb,
  IconWanted, IconFlag, IconDownload, IconChevronDown, IconBuilding, IconSparkle, IconUser, IconSend,
  IconStar, IconBell, IconChat,
} from './Icons.jsx';
import { api } from '../api.js';
import { prefetchOnIdle } from '../lib/routePrefetch.js';

// ============================================================
// Sidebar — Business Module အလိုက် စနစ်တကျ ခွဲထားသည် (ChatGPT အကြံပြုပုံစံ)
// မို်ဒျူး ၆ ခုသာ အမြဲ ပေါ် — item များကို ခေါင်းစဉ်နှိပ်၍ expand/collapse လုပ်နိုင်သည်
// (ခေါင်းစဉ်/နေရာ ချိန်လိုပါက ဤ NAV စာရင်းကိုသာ ပြင်ပါ)
// ============================================================
const NAV = [
  {
    id: 'dash', icon: <IconDashboard />, label: 'ဒက်ရှ်ဘုတ်', flat: true, // flat — single link, module ခေါင်းစဉ် မလို
    items: [
      { to: '/app', end: true, icon: <IconDashboard />, label: 'ဒက်ရှ်ဘုတ်', perm: 'dashboard' },
    ],
  },
  {
    id: 're', icon: <IconHome />, label: 'အိမ်ခြံမြေ',
    items: [
      { to: '/app/properties', icon: <IconHome />, label: 'အိမ်ခြံမြေစာရင်း', perm: 'properties.view' },
      { to: '/app/social-import', icon: <IconDownload />, label: 'Post မှ စာရင်း တင်သွင်းရန်', perm: 'properties.create' },
      { to: '/app/map', icon: <IconMap />, label: 'မြေပုံကြည့်ရန်', perm: 'map.view' },
      { to: '/app/transactions', icon: <IconChart />, label: 'ရောင်း/ငှား မှတ်တမ်း', perm: 'transactions.view' },
      { to: '/app/reports', icon: <IconPie />, label: 'အစီရင်ခံစာ', perm: 'reports.view' },
      { to: '/app/sales-stats', icon: <IconTrendUp />, label: 'ဈေးကွက် စာရင်းများ', perm: 'reports.manage' },
      { to: '/app/property-reports', icon: <IconFlag />, label: 'စာရင်း သတင်းပို့မှုများ', perm: 'properties.edit' },
    ],
  },
  {
    id: 'crm', icon: <IconUsers />, label: 'CRM',
    items: [
      { to: '/app/clients', icon: <IconUsers />, label: 'ဖောက်သည် CRM', perm: 'clients.view', badge: 'followups' },
      { to: '/app/wanted', icon: <IconWanted />, label: 'ဝယ်လိုသူ စာရင်းများ', perm: 'wanted.manage', badge: 'wanted' },
    ],
  },
  {
    id: 'agt', icon: <IconBuilding />, label: 'အကျိုးဆောင်/Portal',
    items: [
      { to: '/app/portal-accounts', icon: <IconUser />, label: 'Portal အကောင့်များ', perm: 'agents.manage' },
      { to: '/app/agents', icon: <IconAgent />, label: 'အကျိုးဆောင်များ', perm: 'agents.manage', end: true },
    ],
  },
  {
    id: 'web', icon: <IconGlobe />, label: 'Website',
    items: [
      { to: '/app/announcements', icon: <IconTag />, label: 'ကြော်ငြာများ', perm: 'announcements.manage' },
      { to: '/app/testimonials', icon: <IconStar />, label: 'ဖောက်သည်ချီးကျူးစာများ', perm: 'testimonials.manage' },
      { to: '/app/translations', icon: <IconGlobe />, label: 'ဘာသာပြန် (English/中文)', perm: ['properties.edit', 'announcements.manage', 'knowledge.manage', 'chatbot.manage', 'testimonials.manage', 'locations.manage', 'settings.manage', 'users.manage'] },
      { to: '/app/knowledge', icon: <IconDoc />, label: 'အသိပညာ', perm: 'knowledge.manage' },
      { to: '/app/about-page', icon: <IconGlobe />, label: 'About စာမျက်နှာ', perm: 'settings.manage' },
    ],
  },
  {
    id: 'com', icon: <IconMail />, label: 'ဆက်သွယ်ရေး',
    items: [
      { to: '/app/chat', icon: <IconChat />, label: 'Website Live Chat', perm: 'chat.manage', badge: 'chat' },
      { to: '/app/inquiries', icon: <IconMail />, label: 'Website မေးမြန်းချက်များ', perm: 'inquiries.manage', badge: 'inquiries' },
      { to: '/app/broadcasts', icon: <IconSend />, label: 'ဝယ်သူ အသိပေးချက်များ', perm: 'announcements.manage' },
      { to: '/app/alert-subscribers', icon: <IconBell />, label: 'စာရင်းအသစ် အကြောင်းကြားချက်', perm: 'settings.manage' },
      { to: '/app/ads', icon: <IconTag />, label: 'ကြော်ငြာ မှတ်တမ်း', perm: 'properties.view' },
      { to: '/app/chatbot', icon: <IconBulb />, label: 'Chatbot FAQ', perm: 'chatbot.manage' },
    ],
  },
  {
    id: 'ai', icon: <IconSparkle />, label: 'AI',
    items: [
      { to: '/app/ai', icon: <IconTrend />, label: 'AI လက်ထောက်', perm: 'reports.view' },
    ],
  },
  {
    id: 'sys', icon: <IconSettings />, label: 'စနစ်',
    items: [
      { to: '/app/settings', icon: <IconSettings />, label: 'ဆက်တင်', perm: 'settings.manage' },
      { to: '/app/admin', icon: <IconShield />, label: 'စနစ် စီမံခန့်ခွဲမှု', perm: ['users.manage', 'groups.manage', 'locations.manage', 'agents.manage', 'settings.manage', 'announcements.manage', 'inquiries.manage'] },
      { to: '/app/history', icon: <IconHistory />, label: 'မှတ်တမ်းများ', perm: ['history.view', 'activity.view'] },
      { to: '/app/backup', icon: <IconBackup />, label: 'Backup & ပြန်သွင်း', perm: 'backup.manage' },
      { to: '/app/index-usage', icon: <IconTrend />, label: 'Index အသုံးပြုမှု', perm: 'settings.manage' },
    ],
  },
];

// လက်ရှိ လမ်းကြောင်း → Help အပိုင်း key (ထိပ်ဆုံး "?" ခလုတ်အတွက်)
function helpKeyForPath(pathname) {
  const p = pathname.replace(/^\/app/, '').replace(/\/$/, '');
  if (p === '' || p === '/dashboard') return 'dashboard';
  if (p.startsWith('/properties')) return 'properties';
  if (p.startsWith('/social-import')) return 'social-import';
  if (p.startsWith('/property-reports')) return 'property-reports';
  if (p.startsWith('/map')) return 'map';
  if (p.startsWith('/transactions')) return 'transactions';
  if (p.startsWith('/agents')) return 'agents';
  if (p.startsWith('/portal-accounts')) return 'portal-accounts';
  if (p.startsWith('/clients')) return 'clients';
  if (p.startsWith('/wanted')) return 'wanted';
  if (p.startsWith('/reports')) return 'reports';
  if (p.startsWith('/sales-stats')) return 'sales-stats';
  if (p.startsWith('/ai')) return 'ai';
  if (p.startsWith('/ads')) return 'market';
  if (p.startsWith('/announcements')) return 'announcements';
  if (p.startsWith('/testimonials')) return 'testimonials';
  if (p.startsWith('/broadcasts')) return 'broadcasts';
  if (p.startsWith('/alert-subscribers')) return 'alert-subscribers';
  if (p.startsWith('/about-page')) return 'about-page';
  if (p.startsWith('/translations')) return 'translations';
  if (p.startsWith('/knowledge')) return 'knowledge';
  if (p.startsWith('/history')) return 'history';
  if (p.startsWith('/settings')) return 'settings';
  if (p.startsWith('/admin')) return 'admin';
  if (p.startsWith('/chat')) return 'chat';
  if (p.startsWith('/inquiries')) return 'inquiries';
  if (p.startsWith('/backup')) return 'backup';
  if (p.startsWith('/index-usage')) return 'settings'; // Help အပိုင်း — ဆက်တင်/စနစ် အောက်တွင်
  if (p.startsWith('/account')) return 'account';
  if (p.startsWith('/help')) return null; // Help စာမျက်နှာပေါ်တွင် "?" ခလုတ် မလို
  return 'dashboard';
}

// ဤ module မှ ထုတ်ယူထားသော key များသည် HelpPage ၏ HELP_SECTIONS key များနှင့်
// ကိုက်ညီကြောင်း guard test (helpCoverage.test.js) မှ စစ်ဆေးသည် — key အသစ် ထည့်လျှင်
// HELP_SECTIONS တွင်ပါ ထည့်ရန် မမေ့စေရန်
export { helpKeyForPath };

// ဖုန်း browser ၏ URL bar ပေါ်/ပိတ် ကြောင့် မျက်နှာပြင် မြင်ရသည့် အမြင့် (visible viewport height) ပြောင်းလဲချိန်တိုင်း
// sidebar drawer ကို real-time လိုက်ပြီး အတိအကျ ပြည့်စေရန် —
// 100dvh သည် အချို့ browser များတွင် update နှောင့်နှေးပြီး မြန်မြန်ဆွဲလျှင် အောက်ခြေ ခေတ္တ လွတ်တတ်သည်
function useVisibleViewportHeight(maxWidth = 1024) {
  const [h, setH] = useState(null);
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${maxWidth}px)`);
    const measure = () => {
      const vv = window.visualViewport;
      const px = (vv && vv.height) || window.innerHeight;
      setH(px ? Math.round(px) : null);
    };
    const apply = () => { if (mq.matches) measure(); else setH(null); };
    apply();
    if (mq.addEventListener) mq.addEventListener('change', apply);
    else mq.addListener(apply);
    window.addEventListener('resize', apply);
    window.addEventListener('orientationchange', apply);
    const vv = window.visualViewport;
    if (vv) { vv.addEventListener('resize', apply); vv.addEventListener('scroll', apply); }
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', apply);
      else mq.removeListener(apply);
      window.removeEventListener('resize', apply);
      window.removeEventListener('orientationchange', apply);
      if (vv) { vv.removeEventListener('resize', apply); vv.removeEventListener('scroll', apply); }
    };
  }, [maxWidth]);
  return h;
}

// Sidebar nav-item ဘေး live count badge (iOS-style) — action လိုမှသာ (count>0) ပေါ်
// - inquiries  : status='new' မေးမြန်းချက် အရေအတွက် (NotificationsBell နှင့် တူညီသော endpoint)
// - followups  : due follow-up အရေအတွက်
// Property စုစုပေါင်း ကဲ့သို့ passive count မပါ — sidebar သန့်စေရန်
function useNavCounts(perms) {
  const [counts, setCounts] = useState({ inquiries: 0, followups: 0, wanted: 0, chat: 0 });
  useEffect(() => {
    let alive = true;
    const load = () => {
      const ready = {};
      let any = false;
      const tasks = [];
      if (can(perms, 'inquiries.manage')) {
        any = true;
        tasks.push(api.get('/api/admin/inquiries/new-count').then((r) => { ready.inquiries = r.count || 0; }).catch(() => { ready.inquiries = 0; }));
      }
      if (can(perms, 'wanted.manage')) {
        any = true;
        tasks.push(api.get('/api/admin/wanted/new-count').then((r) => { ready.wanted = r.count || 0; }).catch(() => { ready.wanted = 0; }));
      }
      // 💬 Website Live Chat — မဖတ်ရသေး စကားပြောခန်း အရေအတွက်
      if (can(perms, 'chat.manage')) {
        any = true;
        tasks.push(api.get('/api/live-chat/unread-count').then((r) => { ready.chat = r.count || 0; }).catch(() => { ready.chat = 0; }));
      }
      if (can(perms, 'clients.view')) {
        any = true;
        tasks.push(api.get('/api/clients/follow-ups/due?limit=50').then((r) => { ready.followups = (r.items || []).length; }).catch(() => { ready.followups = 0; }));
      }
      if (!any) return;
      Promise.all(tasks).then(() => { if (alive) setCounts({ inquiries: 0, followups: 0, wanted: 0, chat: 0, ...ready }); });
    };
    load();
    // ⚡ 2026-12-03 (performance အဆင့် ၅) — tab ကို နောက်ခံ ထားလျှင် ၃၀ စက္ကန့်တိုင်း မ ခေါ်ရ
    //    (query ၄ ခု × hidden tab · battery/CPU · server load) — tab ပြန် ပေါ်လာချိန်တွင် ချက်ချင်း refresh
    const t = setInterval(() => { if (!document.hidden) load(); }, 30000); // ၃၀ စက္ကန့်တိုင်း refresh (မြင်နေမှ)
    const onVis = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [perms]); // eslint-disable-line react-hooks/exhaustive-deps
  return counts;
}

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const { settings, setPersonalScope } = useSettings();
  const { t, ensureAdminDict } = useLang();

  // 🌐 English/中文 ဖြစ်လျှင် admin ဘာသာပြန် အပိုင်း (lang-en-admin) ကို ဆွဲ — website က မ ဆွဲပါ
  useEffect(() => { ensureAdminDict(); }, [ensureAdminDict]);

  // Admin user တစ်ဦးစီ၏ ကိုယ်ပိုင် dark/glass ရွေးချယ်မှု သီးခြားသိမ်းရန်
  // (mount တိုင်း လည်း သတ်မှတ် — website မှ ပြန်ဝင်လျှင် guest scope မှ user scope သို့ ပြန်ပြောင်းရန်)
  useEffect(() => { setPersonalScope(user ? String(user.id) : 'guest'); }, [user?.id]);
  useEffect(() => { setPersonalScope(user ? String(user.id) : 'guest'); }, []);
  // ⚡ မြေပုံ ခွင့်ရှိသူဖြစ်လျှင် admin app တည်ငြိမ်ပြီးနောက် မြေပုံ chunk (leaflet + PlotsLayer) ကို
  // ကြိုဆွဲထားသည် — sidebar တွင် "မြေပုံကြည့်ရန်" နှိပ်ချိန် (ဖုန်းတွင် hover မရှိ) ချက်ချင်း ပေါ်လာရန်
  useEffect(() => {
    if (!can(user?.permissions, 'map.view')) return undefined;
    return prefetchOnIdle('/app/map', { delay: 3000 });
  }, [user]);
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const drawerH = useVisibleViewportHeight();
  const burgerRef = useRef(null);
  const sidebarRef = useRef(null);

  // 🗂️ Sidebar module expand/collapse — user ရွေးချယ်မှု မှတ်မိသည် (user scope) ·
  // စတင်စဉ် လက်ရှိ page ရှိသော module ကို auto-expand လုပ်သည်
  const LS_KEY = `umtk:nav:open:${user?.id || 'guest'}`;
  const [openMods, setOpenMods] = useState(() => {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; }
  });
  const modOfPath = (p) => {
    const seg = p.replace(/^\/app/, '').replace(/\/$/, '');
    if (seg === '' || seg === '/dashboard') return 'dash';
    if (seg.startsWith('/properties') || seg.startsWith('/social-import') || seg.startsWith('/map') || seg.startsWith('/transactions') || seg.startsWith('/reports') || seg.startsWith('/sales-stats') || seg.startsWith('/property-reports')) return 're';
    if (seg.startsWith('/clients') || seg.startsWith('/wanted')) return 'crm';
    if (seg.startsWith('/agents') || seg.startsWith('/portal-accounts')) return 'agt';
    if (seg.startsWith('/announcements') || seg.startsWith('/knowledge') || seg.startsWith('/about-page') || seg.startsWith('/translations')) return 'web';
    if (seg.startsWith('/inquiries') || seg.startsWith('/ads') || seg.startsWith('/chatbot')) return 'com';
    if (seg.startsWith('/ai')) return 'ai';
    if (seg.startsWith('/settings') || seg.startsWith('/admin') || seg.startsWith('/history') || seg.startsWith('/backup')) return 'sys';
    return null;
  };
  const activeMod = modOfPath(location.pathname);
  // page ပြောင်းတိုင်း ၎င်းနှင့်ဆိုင်သော module ကို ဖွင့်ပေးသည် —
  // 🎯 Accordion တစ်ခုတည်း ထိန်း — အခြား ဖွင့်ထားများ အလိုအလျောက် ပိတ် (toggleMod နှင့် အတူတူ)
  useEffect(() => {
    if (activeMod && activeMod !== 'dash') {
      setOpenMods((m) => {
        if (m[activeMod] && Object.keys(m).length === 1) return m;
        const n = { [activeMod]: true };
        try { localStorage.setItem(LS_KEY, JSON.stringify(n)); } catch {}
        return n;
      });
    }
  }, [location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleMod = (id) => {
    setOpenMods((m) => {
      // 🎯 Accordion — module အသစ် ဖွင့်လျှင် ကျန်များ အားလုံး အလိုအလျောက် ပိတ် (toggles မှာသာ ·
      // page navigation auto-expand က သူ့ဘာသာ ဆက်လုပ်သည်) · ပိတ်ရုံသာ နှိပ်လျှင် အားလုံး ပိတ်
      const opening = !m[id];
      const n = opening ? { [id]: true } : {};
      try { localStorage.setItem(LS_KEY, JSON.stringify(n)); } catch {}
      return n;
    });
  };

  const helpKey = helpKeyForPath(location.pathname);
  const openHelp = () => { const k = helpKeyForPath(location.pathname); if (k) navigate(`/app/help?page=${k}`); };

  const perms = user?.permissions || [];
  const navCounts = useNavCounts(perms);

  // ♿ Mobile drawer: Escape ပိတ် + focus trap + focus return (burger button)
  useEffect(() => {
    if (!open) return;
    const focusables = () => Array.from(
      sidebarRef.current?.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])') || []
    ).filter((el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true');
    requestAnimationFrame(() => { focusables()[0]?.focus(); });
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false); burgerRef.current?.focus(); return; }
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
  }, [open]);

  // 🔐 စကားဝှက် မပြောင်းရသေးသော အကောင့် — App အားလုံးကို ပိတ်ပြီး ပြောင်းရန် တောင်းဆိုသည်
  // ⚠️ ဤ conditional return သည် hooks အားလုံးပြီးမှသာ ဖြစ်ရမည် (useNavCounts ကို အပေါ်တွင် ခေါ်ထား) —
  //     မဟုတ်လျှင် password ပြောင်းပြီးနောက် "Rendered more hooks" error ဖြစ်သည်
  if (user?.must_change_password) {
    return (
      <ToastProvider>
        <ForcePasswordChange />
      </ToastProvider>
    );
  }
  const visibleNav = NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => can(perms, item.perm)),
  })).filter((group) => group.items.length > 0);

  return (
    <ToastProvider>
      <div className="admin-shell admin">
        {/* ♿ Skip link — keyboard ဖြင့် အဓိက အကြောင်းအရာသို့ တိုက်ရိုက် (WCAG 2.4.1) */}
        <a className="skip-link" href="#main">{t('အဓိက အကြောင်းအရာ')}</a>
        <div className={`sidebar-backdrop ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />
        <aside id="admin-sidebar" ref={sidebarRef} className={`sidebar ${open ? 'open' : ''}`} style={drawerH ? { height: drawerH } : undefined}>
          <div className={`sidebar-brand${settings?.brand_align === 'center' ? ' brand-center' : ''}`}>
            <div className="sidebar-logo">
              {settings?.logo ? <img src={settings.logo} alt="logo" /> : <img src="/icons/umtk-logo.png" alt={settings?.company_name || 'UMTK Real Estate'} />}
            </div>
            <div>
              <div className="name">{settings?.company_name || 'အိမ်ခြံမြေစနစ်'}</div>
              <div className="sub">{settings?.tagline || 'အကျိုးဆောင်'}</div>
            </div>
          </div>

          <nav className="sidebar-nav">
            {visibleNav.map((group) => {
              // flat module (Dashboard) — ခေါင်းစဉ်မလို၊ link တိုက်ရိုက်
              if (group.flat) {
                const item = group.items[0];
                const c = item.badge ? navCounts[item.badge] : 0;
                return (
                  <NavLink
                    key={group.id}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                    onClick={() => setOpen(false)}
                  >
                    {item.icon}
                    <span>{t(item.label)}</span>
                    {c > 0 && <span className={`nav-badge${item.badge === 'followups' ? ' nav-badge-accent' : ''}`}>{c > 99 ? '99+' : c}</span>}
                  </NavLink>
                );
              }
              const isOpen = !!openMods[group.id];
              const badgeSum = group.items.reduce((s, it) => s + (it.badge ? navCounts[it.badge] || 0 : 0), 0);
              const groupActive = group.id === activeMod;
              return (
                <div key={group.id} className="nav-mod">
                  <button
                    type="button"
                    className={`nav-mod-head ${isOpen ? 'open' : ''} ${groupActive ? 'mod-active' : ''}`}
                    onClick={() => toggleMod(group.id)}
                    aria-expanded={!!isOpen}
                  >
                    <span className="mod-ic">{group.icon}</span>
                    <span className="mod-name">{t(group.label)}</span>
                    {badgeSum > 0 && <span className="nav-badge nav-badge-accent">{badgeSum > 99 ? '99+' : badgeSum}</span>}
                    <IconChevronDown className="mod-caret" />
                  </button>
                  {isOpen && (
                    <div className="nav-mod-items">
                      {group.items.map((item) => {
                        const c = item.badge ? navCounts[item.badge] : 0;
                        return (
                          <NavLink
                            key={item.to}
                            to={item.to}
                            end={item.end}
                            className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                            onClick={() => setOpen(false)}
                          >
                            {item.icon}
                            <span>{t(item.label)}</span>
                            {c > 0 && <span className={`nav-badge${item.badge === 'followups' ? ' nav-badge-accent' : ''}`}>{c > 99 ? '99+' : c}</span>}
                          </NavLink>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            <div className="nav-label">{t('အကူအညီ')}</div>
            <NavLink to="/app/help" className="nav-item" onClick={() => setOpen(false)}>
              <IconHelp /> <span>{t('လမ်းညွှန် (Help)')}</span>
            </NavLink>
          </nav>

          <div className="sidebar-foot">
            <div className="user-chip" style={{ cursor: 'pointer' }} title="Account Settings" onClick={() => { setOpen(false); navigate('/app/account'); }}>
              <UserAvatar src={user?.avatar} name={user?.full_name || user?.username} size={36} />
              <div className="col" style={{ gap: 0, minWidth: 0 }}>
                <span style={{ fontWeight: 600, fontSize: 14 }}>{user?.full_name || user?.username}</span>
                <span className="text-xs" style={{ opacity: 0.7 }}>{user?.role}</span>
              </div>
              <button className="btn btn-sm btn-ghost" style={{ color: '#fff', marginLeft: 'auto' }} onClick={(e) => { e.stopPropagation(); logout(); }} title="Logout">
                <IconLogout />
              </button>
            </div>
          </div>
        </aside>

        <div className="admin-main">
          <header className="admin-topbar">
            <button ref={burgerRef} className="icon-btn burger" aria-label={t('မီနူး')} title={t('မီနူး')} aria-expanded={open} aria-controls="admin-sidebar" onClick={() => setOpen((v) => !v)}>
              <IconMenu />
            </button>
            <div className="page-title">{settings?.company_name || 'Dashboard'}</div>
            <div className="spacer" />
            {/* ဘာသာစကား — ရွေးထားသည့် တစ်ခုသာ ပြ · click လုပ်မှ စာရင်း ပွင့်သည် (LangSwitch) */}
            <LangSwitch className="lang-switch-topbar" withIcon />
            <NotificationsBell />
            <ThemeBar topbar />
            {helpKey && (
              <button className="icon-btn help-btn" aria-label={t('ဤစာမျက်နှာအတွက် လမ်းညွှန်')} title={t('ဤစာမျက်နှာအတွက် လမ်းညွှန်')} onClick={openHelp}>
                <IconHelp />
              </button>
            )}
            <button className="btn btn-sm btn-outline" title={t('Website')} onClick={() => navigate('/')}>
              <IconSettings /> <span className="topbar-btn-label">{t('Website')}</span>
            </button>
          </header>
          <main className="admin-content" id="main" tabIndex={-1}>
            <Outlet />
            {/* 🔔 Live Chat popup — မည်သည့် admin စာမျက်နှာတွင်မဆို (chat.manage ရှိသူ) */}
            <ChatAlerts />
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}
