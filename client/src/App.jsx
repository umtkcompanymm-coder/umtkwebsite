import { Suspense, lazy, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import { PageSkeleton } from './components/Skeleton.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';

// Core shell — ပထမဆုံး ပြသရန် လိုအပ်သော အပိုင်းများ (eager)
import SiteLayout from './pages/public/SiteLayout.jsx';
// About (/about · /contact → /about#contact) ကို **eager** — ဤစာမျက်နှာကို hash ဖြင့် တိုက်ရိုက်
// ဖွင့်လျှင် browser က #contact သို့ scroll ဆင်းသဖြင့် footer သည် viewport ထဲ ရှိနေသည်။
// lazy chunk ဖြစ်နေလျှင် content နောက်မှ ရောက်လာ၍ footer ကို တွန်းချသည် (CLS 0.49 — 2026-12-07
// Lighthouse · /contact perf 0.79)။ Home ကဲ့သို့ပင် တိုက်ရိုက် render လုပ်လျှင် nav+content+footer
// သည် ပထမဆုံး commit တည်းက အတူ ပေါ်သဖြင့် ရွေ့ခြင်း မ ရှိတော့ပါ (chunk ~10KB သာ)။
import SiteAbout from './pages/public/SiteAbout.jsx';
// 🔐 ကိုယ်ရေးအချက်အလက် မူဝါဒ — footer လင့်မှ ဝင်သည် (lazy မဟုတ် — /about နည်းတူ သေး၍ CLS မဖြစ်စေရ)
import SitePrivacy from './pages/public/SitePrivacy.jsx';
// Login/Reset — homepage (LCP) မှ မလိုအပ်သော စာမျက်နှာများ — lazy: /login, /reset-password ဝင်မှသာ load
const Login = lazy(() => import('./pages/Login.jsx'));
const ResetPassword = lazy(() => import('./pages/ResetPassword.jsx'));
// Admin shell — lazy: admin.css (62KB) ကို admin app (/app) ဝင်မှသာ load (homepage payload မပါစေရန်)
const AdminLayout = lazy(() => import('./components/AdminLayout.jsx'));
// Home က landing page (ပေါ့ပါးသော — recharts/leaflet မပါတော့) — lazy လုပ်ထားလျှင် chunk load ကြားကာလတွင်
// page တို၍ footer က viewport အောက်ခြေမှ ခုန်ပြီး CLS ဖြစ်သည် — ထို့ကြောင့် eager load လုပ်သည်
import Home from './pages/public/Home.jsx';
import { ToastProvider } from './components/Toast.jsx';
// 🔐 စကားဝှက်တွင် space/ZWSP ပါနေသဖြင့် padding ဖယ်သည့် ဗားရှင်း ဖြင့် ဝင်ခဲ့လျှင် ဝင်ပြီးချိန် သတိပေးချက်
import PaddedPasswordNotice from './components/PaddedPasswordNotice.jsx';
import { can } from './lib/permissions.js';

// Route စာမျက်နှာများ — lazy (code-split) — စာမျက်နှာဖွင့်မှ load ဖြစ်သည်။
// ဒါကြောင့် ပထမဆုံး load မှာ leaflet/turf/recharts ပါသော စာမျက်နှာများ မလိုအပ်ဘဲ ဆွဲမချတော့ပါ။
const Dashboard = lazy(() => import('./pages/admin/Dashboard.jsx'));
const Properties = lazy(() => import('./pages/admin/Properties.jsx'));
const PropertyForm = lazy(() => import('./pages/admin/PropertyForm.jsx'));
const PropertyDetail = lazy(() => import('./pages/admin/PropertyDetail.jsx'));
const MapPage = lazy(() => import('./pages/admin/MapPage.jsx'));
const AiPage = lazy(() => import('./pages/admin/AiPage.jsx'));
const AdminSocialImport = lazy(() => import('./pages/admin/AdminSocialImport.jsx'));
const PropertyFormAdmin = lazy(() => import('./pages/admin/PropertyForm.jsx'));
const Transactions = lazy(() => import('./pages/admin/Transactions.jsx'));
const Agents = lazy(() => import('./pages/admin/Agents.jsx'));
const AgentDetail = lazy(() => import('./pages/admin/AgentDetail.jsx'));
const AgentsManage = lazy(() => import('./pages/admin/AgentsManage.jsx'));
const PortalAccounts = lazy(() => import('./pages/admin/PortalAccounts.jsx'));
const Clients = lazy(() => import('./pages/admin/Clients.jsx'));
const Reports = lazy(() => import('./pages/admin/Reports.jsx'));
const SalesStats = lazy(() => import('./pages/admin/SalesStats.jsx'));
const MarketWatch = lazy(() => import('./pages/admin/MarketWatch.jsx'));
const HistoryPage = lazy(() => import('./pages/admin/HistoryPage.jsx'));
const AdminPanel = lazy(() => import('./pages/admin/AdminPanel.jsx'));
// 🛡️ ဆူပါ အက်ဒမင် သီးသန့် — IP Ban + security alert (API/Email) ဆက်တင်
// (စာမျက်နှာ ကိုယ်တိုင်က role='superadmin' စစ်သည် · server ကလည်း 403 ပြန်သည်)
const SuperAdminSecurity = lazy(() => import('./pages/admin/SuperAdminSecurity.jsx'));
const SettingsPage = lazy(() => import('./pages/admin/SettingsPage.jsx'));
const AboutPageAdmin = lazy(() => import('./pages/admin/AboutPageAdmin.jsx'));
const BackupPage = lazy(() => import('./pages/admin/BackupPage.jsx'));
const IndexUsagePage = lazy(() => import('./pages/admin/IndexUsagePage.jsx'));
const InquiriesPage = lazy(() => import('./pages/admin/InquiriesPage.jsx'));
// 💬 Website Live Chat — ဖောက်သည်နှင့် တိုက်ရိုက် စကားပြော inbox (polling)
const ChatInbox = lazy(() => import('./pages/admin/ChatInbox.jsx'));
const InquiryDetail = lazy(() => import('./pages/admin/InquiryDetail.jsx'));
const AccountSettings = lazy(() => import('./pages/admin/AccountSettings.jsx'));
const HelpPage = lazy(() => import('./pages/admin/HelpPage.jsx'));
const Knowledge = lazy(() => import('./pages/admin/Knowledge.jsx'));
const Translations = lazy(() => import('./pages/admin/Translations.jsx'));
const ChatbotFaqs = lazy(() => import('./pages/admin/ChatbotFaqs.jsx'));
const Announcements = lazy(() => import('./pages/admin/Announcements.jsx'));
// ⭐ ဖောက်သည်ချီးကျူးစာများ (ယခင် Administration tab) — sidebar → Website
const Testimonials = lazy(() => import('./pages/admin/Testimonials.jsx'));
// 🔔 စာရင်းအသစ် အကြောင်းကြားချက် စာရင်းသွင်းသူများ (ယခင် Administration tab) — sidebar → ဆက်သွယ်ရေး
const AlertSubscribers = lazy(() => import('./pages/admin/AlertSubscribers.jsx'));
// 📣 ဝယ်သူ/ငှားသူ များထံ ကြေညာချက် ပို့ခြင်း (website ခေါင်းလောင်းထဲ ရောက်သည်)
const CustomerBroadcasts = lazy(() => import('./pages/admin/CustomerBroadcasts.jsx'));
const Listing = lazy(() => import('./pages/public/Listing.jsx'));
const SitePropertyDetail = lazy(() => import('./pages/public/SitePropertyDetail.jsx'));
const FavoritesPage = lazy(() => import('./pages/public/FavoritesPage.jsx'));
const AccountPage = lazy(() => import('./pages/public/AccountPage.jsx'));

const SiteWanted = lazy(() => import('./pages/public/SiteWanted.jsx'));
const PlacementPage = lazy(() => import('./pages/public/PlacementPage.jsx'));
const SiteKnowledge = lazy(() => import('./pages/public/SiteKnowledge.jsx'));
const LoanCalculator = lazy(() => import('./pages/public/LoanCalculator.jsx'));
const ComparePage = lazy(() => import('./pages/public/ComparePage.jsx'));
const AgentProfile = lazy(() => import('./pages/public/AgentProfile.jsx'));
const AgentsDirectory = lazy(() => import('./pages/public/AgentsDirectory.jsx'));
// 🏪 Public Marketplace — Agent/Company Portal (ပြင်ပ အကျိုးဆောင်များအတွက်)
const PortalLayout = lazy(() => import('./pages/portal/PortalLayout.jsx'));
const PortalDashboard = lazy(() => import('./pages/portal/PortalDashboard.jsx'));
const PortalListings = lazy(() => import('./pages/portal/PortalListings.jsx'));
const PortalInquiries = lazy(() => import('./pages/portal/PortalInquiries.jsx'));
const PortalSettings = lazy(() => import('./pages/portal/PortalSettings.jsx'));
const PortalSocialImport = lazy(() => import('./pages/portal/PortalSocialImport.jsx'));
const PortalHelpPage = lazy(() => import('./pages/portal/PortalHelpPage.jsx'));
// Admin — ပြင်ပ စာရင်း/လိုအပ်ချက် စီမံမှု (public marketplace)
const PropertyReportsPage = lazy(() => import('./pages/admin/PropertyReportsPage.jsx'));
const WantedPage = lazy(() => import('./pages/admin/WantedPage.jsx'));

function PageLoader({ variant }) {
  return <PageSkeleton variant={variant} />;
}

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <PageSkeleton variant="generic" />;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

// 🏪 Agent Portal — agent role ရှိမှသာ ဝင်နိုင်သည် (staff/admin → /app · မဝင်ရသေးလျှင် /login — unified)
function RequireAgent({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <PageSkeleton variant="generic" />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'agent') return <Navigate to="/app" replace />;
  return children;
}

// ခွင့်ပြုချက် (permission) မရှိသော လမ်းကြောင်းများကို Dashboard သို့ ပြန်ညွှန်သည်
function RequirePerm({ perm, children }) {
  const { user, loading } = useAuth();
  if (loading) return <PageSkeleton variant="generic" />;
  if (!user) return <Navigate to="/login" replace />;
  if (!can(user.permissions || [], perm)) return <Navigate to="/app" replace />;
  return children;
}

// Scroll-to-top on route change — SPA ဖြင့် စာမျက်နှာပြောင်းလျှင် browser သည် scroll position ကို
// နေရာတွင်ထားတတ်သည် — ရှည်သော စာမျက်နှာမှ တိုသော စာမျက်နှာသို့ သွားလျှင် အောက်ဆုံးသို့ clamp ဖြစ်၍
// စာမျက်နှာ၏ အလယ်/အောက်ခြေကို မြင်နေရသည် — pathname ပြောင်းတိုင်း အပေါ်ဆုံးသို့ ပြန်ပို့သည်
function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    // hash ရှိလျှင် ထို section သို့ တိုက်ရိုက် (ဥပမာ /contact → /about#contact) — hash မရှိလျှင် အပေါ်သို့
    if (hash) {
      const id = hash.slice(1);
      let raf = 0;
      let tries = 0;
      const timers = [];
      // ⚠️ lazy page (Suspense) ဖြစ်လျှင် ဤ effect ပထမအကြိမ်တွင် section မရှိသေးပါ —
      // ချက်ချင်း scrollTo(0,0) လုပ်လိုက်လျှင် hash လင့် (/contact) သည် အပေါ်သို့သာ ရောက်ပြီး
      // ဆက်သွယ်ရန် အပိုင်းကို မမြင်ရပါ — ပေါ်လာသည်အထိ frame အလိုက် ပြန်ရှာသည် (~1.5s အထိ)
      const seek = () => {
        const el = document.getElementById(id);
        if (!el) {
          if (tries++ < 90) raf = requestAnimationFrame(seek); else window.scrollTo(0, 0);
          return;
        }
        el.scrollIntoView({ block: 'start' });
        const landing = window.scrollY;
        // ပုံ/font load ပြီးလျှင် အပေါ်အပိုင်း ရှည်လာ၍ section က အောက်သို့ ရွေ့တတ်သည် —
        // ထို့ကြောင့် ခဏနေမှ ပြန်ချိန်သည်။ သုံးစွဲသူ ကိုယ်တိုင် scroll လုပ်ထားလျှင် မထိပါ (scrollY ကွာလျှင် ရပ်)
        for (const ms of [350, 900]) {
          timers.push(setTimeout(() => {
            if (Math.abs(window.scrollY - landing) > 4) return;
            const again = document.getElementById(id);
            if (again && Math.abs(again.getBoundingClientRect().top) > 8) again.scrollIntoView({ block: 'start' });
          }, ms));
        }
      };
      seek();
      return () => { cancelAnimationFrame(raf); for (const t of timers) clearTimeout(t); };
    }
    window.scrollTo(0, 0);
    return undefined;
  }, [pathname, hash]);
  return null;
}

// Suspense wrapper — lazy စာမျက်နှာ load နေစဉ် စာမျက်နှာပုံစံ skeleton ပြသည်
// variant ကို route တစ်ခုချင်းစီက သူ့ပုံစံ (dashboard/listing/detail/form…) ပေးနိုင်သည်
// ErrorBoundary — chunk load မအောင် (network ပြတ်) ပါက skeleton မှာ ရစ်နေမည့်အစား ပြန်စမ်းရန် ခလုတ်ပြသည်
function Page({ children, variant }) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageLoader variant={variant} />}>{children}</Suspense>
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <>
    <ScrollToTop />
    <PaddedPasswordNotice />
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      {/* 🔐 Unified login — /portal/login သည် /login ဆီ ပြန်ညွှန် (form တစ်ခုတည်း) */}
      <Route path="/portal/login" element={<Navigate to="/login" replace />} />
      <Route
        path="/portal"
        element={
          <RequireAgent>
            <Page variant="generic">
              <PortalLayout />
            </Page>
          </RequireAgent>
        }
      >
        <Route index element={<Page variant="dashboard"><PortalDashboard /></Page>} />
        <Route path="properties" element={<Page variant="table"><PortalListings /></Page>} />
        <Route path="properties/new" element={<Page variant="form"><PropertyFormAdmin /></Page>} />
        <Route path="properties/:id/edit" element={<Page variant="form"><PropertyFormAdmin /></Page>} />
        <Route path="import" element={<Page variant="form"><PortalSocialImport /></Page>} />
        <Route path="inquiries" element={<Page variant="table"><PortalInquiries /></Page>} />
        <Route path="settings" element={<Page variant="form"><PortalSettings /></Page>} />
        <Route path="help" element={<Page><PortalHelpPage /></Page>} />
      </Route>

      {/* Public customer-view website */}
      <Route path="/" element={<ToastProvider><SiteLayout /></ToastProvider>}>
        {/* Home က eager (lazy မဟုတ်) — Suspense/Page wrapper ထည့်လျှင် hydration က fallback နှင့်
            ရောထွေး၍ mismatch ဖြစ်သည် (static pre-render shell နှင့် မကိုက်ညီ) → တိုက်ရိုက် render */}
        <Route index element={<Home />} />
        <Route path="properties" element={<Page variant="listing"><Listing /></Page>} />
        <Route path="properties/:id" element={<Page variant="detail"><SitePropertyDetail /></Page>} />
        <Route path="favorites" element={<Page><FavoritesPage /></Page>} />
        <Route path="account" element={<Page><AccountPage /></Page>} />
        {/* ဆက်သွယ်ရန် — /about (“ဆက်သွယ်ရန်” အပိုင်း) ထဲ ပေါင်းထားသည် (header tab ၁ ခု လျှော့ရန်)။
            လင့်ဟောင်း (Facebook post · email signature စသည်) မကျိုးရန် /contact → /about#contact */}
        <Route path="contact" element={<Navigate to="/about#contact" replace />} />
        <Route path="about" element={<Page><SiteAbout /></Page>} />
        <Route path="privacy" element={<Page><SitePrivacy /></Page>} />
        <Route path="wanted" element={<Page><SiteWanted /></Page>} />
        <Route path="knowledge" element={<Page><SiteKnowledge /></Page>} />
        <Route path="loan-calculator" element={<Page><LoanCalculator /></Page>} />
        <Route path="compare" element={<Page><ComparePage /></Page>} />
        <Route path="agents" element={<Page><AgentsDirectory /></Page>} />
        <Route path="agent/:id" element={<Page><AgentProfile /></Page>} />
        <Route path="ad/:placement" element={<Page><PlacementPage /></Page>} />
      </Route>

      {/* Admin app */}
      <Route
        path="/app"
        element={
          <RequireAuth>
            <Page variant="generic">
              <AdminLayout />
            </Page>
          </RequireAuth>
        }
      >
        <Route index element={<RequirePerm perm="dashboard"><Page variant="dashboard"><Dashboard /></Page></RequirePerm>} />
        <Route path="properties" element={<RequirePerm perm="properties.view"><Page variant="table"><Properties /></Page></RequirePerm>} />
        <Route path="properties/new" element={<RequirePerm perm="properties.create"><Page variant="form"><PropertyForm /></Page></RequirePerm>} />
        <Route path="social-import" element={<RequirePerm perm="properties.create"><Page variant="form"><AdminSocialImport /></Page></RequirePerm>} />
        <Route path="properties/:id" element={<RequirePerm perm="properties.view"><Page variant="detail"><PropertyDetail /></Page></RequirePerm>} />
        <Route path="properties/:id/edit" element={<RequirePerm perm="properties.edit"><Page variant="form"><PropertyForm /></Page></RequirePerm>} />
        <Route path="map" element={<RequirePerm perm="map.view"><Page variant="map"><MapPage /></Page></RequirePerm>} />
        <Route path="transactions" element={<RequirePerm perm="transactions.view"><Page variant="table"><Transactions /></Page></RequirePerm>} />
        <Route path="agents" element={<RequirePerm perm="agents.manage"><Page variant="table"><Agents /></Page></RequirePerm>} />
        <Route path="agents/manage" element={<RequirePerm perm="agents.manage"><Page variant="table"><AgentsManage /></Page></RequirePerm>} />
        <Route path="portal-accounts" element={<RequirePerm perm="agents.manage"><Page variant="table"><PortalAccounts /></Page></RequirePerm>} />
        <Route path="agents/:id" element={<RequirePerm perm="agents.manage"><Page variant="detail"><AgentDetail /></Page></RequirePerm>} />
        <Route path="clients" element={<RequirePerm perm="clients.view"><Page variant="table"><Clients /></Page></RequirePerm>} />
        <Route path="reports" element={<RequirePerm perm="reports.view"><Page variant="dashboard"><Reports /></Page></RequirePerm>} />
        <Route path="ai" element={<RequirePerm perm="reports.view"><Page variant="dashboard"><AiPage /></Page></RequirePerm>} />
        <Route path="sales-stats" element={<RequirePerm perm="reports.manage"><Page variant="table"><SalesStats /></Page></RequirePerm>} />
        <Route path="ads" element={<RequirePerm perm="properties.view"><Page variant="table"><MarketWatch /></Page></RequirePerm>} />
        <Route path="history" element={<RequirePerm perm={['history.view', 'activity.view']}><Page variant="table"><HistoryPage /></Page></RequirePerm>} />
        <Route path="admin" element={<RequirePerm perm={['users.manage', 'groups.manage', 'locations.manage', 'settings.manage', 'announcements.manage', 'inquiries.manage']}><Page variant="form"><AdminPanel /></Page></RequirePerm>} />
        {/* 🛡️ ဆူပါ အက်ဒမင် — Security (IP Ban · alert email/threshold) */}
        <Route path="security" element={<RequirePerm perm="settings.manage"><Page variant="form"><SuperAdminSecurity /></Page></RequirePerm>} />
        <Route path="chat" element={<RequirePerm perm="chat.manage"><Page variant="table"><ChatInbox /></Page></RequirePerm>} />
        <Route path="inquiries" element={<RequirePerm perm="inquiries.manage"><Page variant="table"><InquiriesPage /></Page></RequirePerm>} />
        <Route path="inquiries/:id" element={<RequirePerm perm="inquiries.manage"><Page variant="detail"><InquiryDetail /></Page></RequirePerm>} />
        <Route path="settings" element={<RequirePerm perm="settings.manage"><Page variant="form"><SettingsPage /></Page></RequirePerm>} />
        <Route path="about-page" element={<RequirePerm perm="settings.manage"><Page variant="form"><AboutPageAdmin /></Page></RequirePerm>} />
        <Route path="backup" element={<RequirePerm perm="backup.manage"><Page><BackupPage /></Page></RequirePerm>} />
        {/* 📊 index အသုံးပြုမှု trend — server script မ ပြေးဘဲ ကြည့်ရန် */}
        <Route path="index-usage" element={<RequirePerm perm="settings.manage"><Page variant="table"><IndexUsagePage /></Page></RequirePerm>} />
        <Route path="account" element={<Page variant="form"><AccountSettings /></Page>} />
        <Route path="help" element={<Page><HelpPage /></Page>} />
        <Route path="knowledge" element={<RequirePerm perm="knowledge.manage"><Page variant="table"><Knowledge /></Page></RequirePerm>} />
        <Route path="chatbot" element={<RequirePerm perm="chatbot.manage"><Page variant="table"><ChatbotFaqs /></Page></RequirePerm>} />
        <Route path="announcements" element={<RequirePerm perm="announcements.manage"><Page variant="table"><Announcements /></Page></RequirePerm>} />
        <Route path="testimonials" element={<RequirePerm perm="testimonials.manage"><Page variant="table"><Testimonials /></Page></RequirePerm>} />
        <Route path="alert-subscribers" element={<RequirePerm perm="settings.manage"><Page variant="table"><AlertSubscribers /></Page></RequirePerm>} />
        <Route path="translations" element={<RequirePerm perm={['properties.edit', 'announcements.manage', 'knowledge.manage', 'chatbot.manage', 'testimonials.manage', 'locations.manage', 'settings.manage', 'users.manage']}><Page variant="form"><Translations /></Page></RequirePerm>} />
        <Route path="broadcasts" element={<RequirePerm perm="announcements.manage"><Page variant="form"><CustomerBroadcasts /></Page></RequirePerm>} />
        <Route path="property-reports" element={<RequirePerm perm="properties.edit"><Page variant="table"><PropertyReportsPage /></Page></RequirePerm>} />
        <Route path="wanted" element={<RequirePerm perm="wanted.manage"><Page variant="table"><WantedPage /></Page></RequirePerm>} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
