// ============================================================
//  ခွင့်ပြုချက် (Permission) စာရင်း — server/src/lib/permissions.js နှင့် တူညီရမည်
// ============================================================
export const PERMISSION_GROUPS = [
  {
    key: 'general', label: 'အထွေထွေ',
    perms: [
      { key: 'dashboard', label: 'Dashboard ကြည့်ရန်' },
    ],
  },
  {
    key: 'properties', label: 'အိမ်ခြံမြေစာရင်း',
    perms: [
      { key: 'properties.view', label: 'စာရင်းကြည့်ရန်' },
      { key: 'properties.create', label: 'အသစ်ထည့်ရန်' },
      { key: 'properties.edit', label: 'ပြင်ဆင်ရန်' },
      { key: 'properties.delete', label: 'ဖျက်ရန်', adminOnly: true },
      { key: 'properties.import', label: 'Excel တင်သွင်းရန်' },
      { key: 'properties.export', label: 'Excel / PDF ထုတ်ရန်' },
      { key: 'map.view', label: 'မြေပုံပေါ်ကြည့်ရန်' },
    ],
  },
  {
    key: 'transactions', label: 'ရောင်း/ငှား မှတ်တမ်း',
    perms: [
      { key: 'transactions.view', label: 'ကြည့်ရန်' },
      { key: 'transactions.create', label: 'အသစ်ထည့်ရန်' },
      { key: 'transactions.edit', label: 'ပြင်ဆင်ရန်' },
      { key: 'transactions.delete', label: 'ဖျက်ရန်', adminOnly: true },
    ],
  },
  {
    key: 'clients', label: 'Client CRM',
    perms: [
      { key: 'clients.view', label: 'ကြည့်ရန်' },
      { key: 'clients.create', label: 'အသစ်ထည့်ရန်' },
      { key: 'clients.edit', label: 'ပြင်ဆင်ရန်' },
      { key: 'clients.delete', label: 'ဖျက်ရန်', adminOnly: true },
    ],
  },
  {
    key: 'reports', label: 'အစီရင်ခံစာများ',
    perms: [
      { key: 'reports.view', label: 'ကြည့်ရန်' },
      { key: 'reports.manage', label: 'ဈေးကွက်/နှစ်ဟောင်း စာရင်း စီမံရန်' },
    ],
  },
  {
    key: 'history', label: 'မှတ်တမ်းများ',
    perms: [
      { key: 'history.view', label: 'ပြောင်းလဲမှုမှတ်တမ်း ကြည့်ရန်' },
      { key: 'activity.view', label: 'အသုံးပြုသူ လုပ်ဆောင်ချက်မှတ်တမ်း ကြည့်ရန်' },
    ],
  },
  {
    key: 'admin', label: 'စနစ် (Administration)',
    perms: [
      { key: 'users.manage', label: 'User များ စီမံခန့်ခွဲရန်' },
      { key: 'groups.manage', label: 'User အဖွဲ့များ စီမံခန့်ခွဲရန်' },
      { key: 'locations.manage', label: 'နေရာစာရင်းများ စီမံရန်' },
      { key: 'settings.manage', label: 'အမှတ်တံဆိပ် & ဆက်တင်များ စီမံရန်' },
      { key: 'announcements.manage', label: 'ကြော်ငြာ/သတင်းများ စီမံရန်' },
      { key: 'inquiries.manage', label: 'Website မေးမြန်းချက်များ စီမံရန်' },
      { key: 'wanted.manage', label: 'ဝယ်လိုသူ စာရင်းများ (Wanted) စီမံရန်' },
      { key: 'chatbot.manage', label: 'AI Chatbot FAQ များ စီမံရန်' },
      { key: 'backup.manage', label: 'Backup & Restore' },
    ],
  },
];

export const ALL_PERMS = PERMISSION_GROUPS.flatMap((g) => g.perms.map((p) => p.key));

export const PERM_LABELS = PERMISSION_GROUPS.flatMap((g) => g.perms).reduce(
  (acc, p) => { acc[p.key] = p.label; return acc; },
  {}
);

// ခွင့်ပြုချက်ရှိမရှိ စစ်ဆေးရန် — perm တစ်ခု သို့မဟုတ် စာရင်း (ဘယ်တစ်ခုရှိရင် ရသည်)
export function can(perms, perm) {
  if (!perms) return false;
  if (Array.isArray(perm)) return perm.some((p) => perms.includes(p));
  return perms.includes(perm);
}
