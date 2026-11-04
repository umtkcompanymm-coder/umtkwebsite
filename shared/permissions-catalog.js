// ============================================================
//  Permission catalog — Single source of truth (H-3 fix)
//  Server (server/src/lib/permissions.js) နှင့် Client (client/src/lib/permissions.js)
//  နှစ်ဖက်စလုံးက ဤဖိုင်ကို import လုပ်ရမည် — စာရင်း ကွဲ (drift) မဖြစ်ရ။
//  ဤဖိုင်သည် pure data သာ — server (db) / browser (bundler) မှီခိုမှု မရှိ။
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
      { key: 'clients.export', label: 'Excel ထုတ်ရန်' },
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
      { key: 'agents.manage', label: 'အကျိုးဆောင်များ စီမံရန်' },
      { key: 'settings.manage', label: 'အမှတ်တံဆိပ် & ဆက်တင်များ စီမံရန်' },
      { key: 'announcements.manage', label: 'ကြော်ငြာ/သတင်းများ စီမံရန်' },
      { key: 'knowledge.manage', label: 'အသိပညာ စာမျက်နှာ စီမံရန်' },
      { key: 'testimonials.manage', label: 'ဖောက်သည် ချီးကျူးစာများ (Testimonials) စီမံရန်' },
      { key: 'inquiries.manage', label: 'Website မေးမြန်းချက်များ စီမံရန်' },
      { key: 'wanted.manage', label: 'ဝယ်လိုသူ စာရင်းများ (Wanted) စီမံရန်' },
      { key: 'chatbot.manage', label: 'AI Chatbot FAQ များ စီမံရန်' },
      { key: 'chat.manage', label: 'Website Live Chat (ဝန်ထမ်းနှင့် စကားပြော) စီမံရန်' },
      { key: 'backup.manage', label: 'Backup & Restore' },
    ],
  },
];

export const ALL_PERMS = PERMISSION_GROUPS.flatMap((g) => g.perms.map((p) => p.key));

// ဖျက်ခြင်းနှင့်သက်ဆိုင်သော ခွင့်ပြုချက်များ — admin သီးသန့်သာ (ဝန်ထမ်း အကောင့်များမှ ဒေတာ မဖျက်နိုင်)
// အဖွဲ့/User အတွက် ဤခွင့်ပြုချက်များ ပေးထားသည်တိုင် server က ငြင်းပယ်မည်
export const ADMIN_ONLY_PERMS = ALL_PERMS.filter((p) => p.endsWith('.delete'));