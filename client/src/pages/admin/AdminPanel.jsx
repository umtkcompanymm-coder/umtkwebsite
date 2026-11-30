// ⚙️ စနစ် စီမံခန့်ခွဲမှု (Administration) — tab hub
// 2026-11-28 — module ခွဲ: ယခင် ဖိုင် တစ်ခုတည်း (၂,၃၉၈ လိုင်း) ထဲက tab တစ်ခုချင်းကို
// `pages/admin/panel/` အောက်တွင် ဖိုင် သီးခြား ရွှေ့ပြီး — AdminPanel က tab ရွေးချယ်မှု
// (?tab= deep link · ခွင့်ပြုချက် · legacy link လွှဲခြင်း) ကိုသာ ကိုင်သည်။
import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { IconShield, IconPin, IconUsers } from '../../components/Icons.jsx';
import { can } from '../../lib/permissions.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import SuperAdminSecurity from './SuperAdminSecurity.jsx';
import { UsersTab } from './panel/UsersTab.jsx';
import { GroupsTab } from './panel/GroupsTab.jsx';
import { UnitSettingsTab } from './panel/UnitSettingsTab.jsx';
import { LocationsTab } from './panel/LocationsTab.jsx';

// ♻️ ယခင်အတိုင်း import လုပ်နိုင်ရန် ပြန် export (PortalAccounts · SettingsPage · ApiKeysHub.test)
export { PlanModal, UserFormModal, ResetModal } from './panel/UserModals.jsx';
export { SettingsTab } from './panel/SettingsTab.jsx';
export { ApiKeysTab } from './panel/ApiKeysTab.jsx';

// အမှတ်တံဆိပ် / Theme သည် "စနစ် ဆက်တင်" (/app/settings — SettingsPage) တွင်သာ ရှိသည် —
// Administration တွင် User/Group · Unit စာရင်း · နေရာစာရင်း · Security (Super Admin သီးသန့်) — အားလုံး tab အဖြစ်
// ကျန် အပိုင်းများကို sidebar စာမျက်နှာများအဖြစ် ရွှေ့ထားသည် —
//   · ကြော်ငြာများ + အသိပညာ → "Website" အဖွဲ့ (Announcements.jsx / Knowledge.jsx)
//   · ဖောက်သည်ချီးကျူးစာများ → "Website" အဖွဲ့ (Testimonials.jsx)
//   · စာရင်းအသစ် အကြောင်းကြားချက် → "ဆက်သွယ်ရေး" အဖွဲ့ (AlertSubscribers.jsx)
const ADMIN_TABS = [
  { key: 'users', label: 'User များ', icon: <IconShield />, perm: 'users.manage' },
  { key: 'groups', label: 'User အဖွဲ့များ', icon: <IconUsers />, perm: 'groups.manage' },
  { key: 'units', label: 'Unit စာရင်းများ', icon: '📋', perm: 'settings.manage' },
  { key: 'locations', label: 'နေရာစာရင်းများ', icon: <IconPin />, perm: 'locations.manage' },
  // 🛡️ ဆူပါ အက်ဒမင် သီးသန့် — IP Ban + security alert ဆက်တင် (API/Email)
  // (သာမန် admin/manager များအတွက် tab လုံးဝ မပေါ် — superadminOnly)
  { key: 'security', label: 'Security (Super Admin)', icon: '🛡️', superadminOnly: true },
];

// 🧭 ယခင် Administration tab များ (bookmark · အခြား စာမျက်နှာမှ လင့်များ) —
// sidebar စာမျက်နှာ အသစ်များသို့ လွှဲပေးသည် (မလွှဲလျှင် ?tab=testimonials သည် ပထမ tab သို့ ကျမည်)
// ⚠️ security ကို ဤနေရာတွင် မ ထည့်ရ — ၎င်းသည် **tab အဖြစ်** ဤစာမျက်နှာထဲတွင်သာ ပြသည်
// (အသုံးပြုသူ တိုင်ချက် — “Security နှိတ်ရင် Tab မ ဟုတ်ဘဲ စာမျက်နှာ တစ်ခုသို့ ရောက်သွားသည်”)
const LEGACY_TAB_PAGES = {
  testimonials: '/app/testimonials',
  alerts: '/app/alert-subscribers',
};

export default function AdminPanel() {
  const { t: tr } = useLang();
  const { user } = useAuth();
  const perms = user?.permissions || [];
  const tabs = ADMIN_TABS.filter((t) => (!t.perm || can(perms, t.perm)) && (!t.superadminOnly || user?.role === 'superadmin'));
  // ?tab=units ကဲ့သို့ deep link — ခွင့်မရှိသော/မမှန်သော (သို့) ဖျက်လိုက်ပြီးသား tab ဖြစ်လျှင် ပထမ tab
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState(() => {
    const w = searchParams.get('tab');
    return tabs.some((x) => x.key === w) ? w : (tabs[0]?.key || 'users');
  });
  // 🧭 ?tab=testimonials / ?tab=alerts (အဟောင်း) — စာမျက်နှာ အသစ်သို့ လွှဲသည် (crash/ပထမ tab ကျခြင်း မဖြစ်စေရ)
  const legacyPage = LEGACY_TAB_PAGES[searchParams.get('tab') || ''];
  // tab ပြောင်းတိုင်း ?tab= ကို အမှန်အတိုင်း ထားသည် — refresh လုပ်လျှင် မှန်သော tab ပြန်ရောက်ရန်
  // (deep link /app/admin?tab=units ကဲ့သို့ လင့်များ အလုပ်လုပ်သည်)
  const pickTab = (k) => {
    setTab(k);
    const n = new URLSearchParams(searchParams);
    n.set('tab', k);
    setSearchParams(n, { replace: true });
    // tab အသစ်၏ အပေါ်ဆုံးမှ စပြရန် (ရှည်သော tab မှ တိုသော tab သို့ ကူးလျှင် scroll က အလယ်တွင် ကျန်တတ်သည်)
    window.scrollTo(0, 0);
  };
  if (legacyPage) return <Navigate to={legacyPage} replace />;
  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{tr('စနစ် စီမံခန့်ခွဲမှု')}</h1>
          <div className="muted text-sm">{tr('User များ / User အဖွဲ့များ ခွင့်ပြုချက် သတ်မှတ်မှု · Unit စာရင်းများ · နေရာစာရင်း')}</div>
        </div>
      </div>
      <div className="tabs">
        {tabs.map((t) => (
          <button key={t.key} className={`tab ${tab === t.key ? 'active' : ''}`} onClick={() => pickTab(t.key)}>{t.icon} {tr(t.label)}</button>
        ))}
      </div>
      {tab === 'users' && <UsersTab />}
      {tab === 'groups' && <GroupsTab />}
      {tab === 'units' && <UnitSettingsTab />}
      {tab === 'locations' && <LocationsTab />}
      {/* 🛡️ ဆူပါ အက်ဒမင် — သီးသန့် စာမျက်နှာ မ ဟုတ်ဘဲ tab အဖြစ် (`embedded` — စာမျက်နှာ ခေါင်းစဉ် မပြ) */}
      {tab === 'security' && <SuperAdminSecurity embedded />}
    </div>
  );
}

