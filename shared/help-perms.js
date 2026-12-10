// ============================================================
//  📖 Help — စာမျက်နှာ တစ်ခုချင်းစီအတွက် လိုအပ်သော Permission
//
//  ဘာကြောင့် shared ထဲ — Help လမ်းညွှန်ကို နေရာ ၃ ခုတွင် ပြသည် —
//   ① client HelpPage (ဖတ်ရန်) ② GET /api/help (အခန်းစာရင်း) ③ GET /api/help/manual (PDF)
//  သုံးနေရာလုံး စစ်ထုတ်မှု တူညီရမည် — မဟုတ်လျှင် UI တွင် မ​မြင်ရသော လမ်းညွှန်ကို
//  PDF မှ ဖတ်နိုင်နေမည် (ခွင့်မပြုသည့် လုပ်ဆောင်ချက်၏ အသုံးပြုနည်း ပေါက်ကြားမှု)။
//
//  null = အကောင့်ဝင်ထားသူ တိုင်း ကြည့်နိုင် (Dashboard · အကောင့်ဆက်တင် · Website · အကောင့်ဝင်ခြင်း)။
//  AdminLayout ၏ menu perm နှင့် တူညီအောင် ထားသည် — menu တွင် မ​မြင်ရသော စာမျက်နှာက Help တွင်လည်း မ​ပေါ်ရ။
// ============================================================
export const HELP_SECTION_PERMS = {
  dashboard: 'dashboard',
  properties: 'properties.view',
  map: 'map.view',
  transactions: 'transactions.view',
  agents: 'agents.manage',
  clients: 'clients.view',
  followups: 'clients.view',
  reports: 'reports.view',
  'sales-stats': 'reports.manage',
  market: 'properties.view',
  history: ['history.view', 'activity.view'],
  admin: ['users.manage', 'groups.manage', 'locations.manage', 'agents.manage', 'settings.manage', 'announcements.manage', 'inquiries.manage'],
  settings: 'settings.manage',
  security: 'settings.manage',
  'index-usage': 'settings.manage',
  backup: 'backup.manage',
  account: null,
  knowledge: 'knowledge.manage',
  announcements: 'announcements.manage',
  inquiries: 'inquiries.manage',
  chat: 'chat.manage',
  chatbot: 'chatbot.manage',
  ai: 'reports.view',
  login: null,
  website: null,
  // Website မှ ဝင်လာသော ဒေတာ ခြုံငုံ — သက်ဆိုင်ရာ မီနူး တစ်ခုခုကို ခွင့်ရှိလျှင် ပြသည် (မီနူး တစ်ခုချင်းစီ၏ perm အတိုင်း)
  'website-flows': ['inquiries.manage', 'chat.manage', 'wanted.manage', 'properties.edit', 'settings.manage', 'announcements.manage', 'testimonials.manage', 'agents.manage'],
  wanted: 'wanted.manage',
  'property-reports': 'properties.edit',
  broadcasts: 'announcements.manage',
  'alert-subscribers': 'settings.manage',
  'portal-accounts': 'agents.manage',
  'social-import': 'properties.create',
  'about-page': 'settings.manage',
  testimonials: 'testimonials.manage',
  language: ['properties.edit', 'announcements.manage', 'knowledge.manage', 'chatbot.manage', 'testimonials.manage', 'locations.manage', 'settings.manage', 'users.manage'],
  translations: ['properties.edit', 'announcements.manage', 'knowledge.manage', 'chatbot.manage', 'testimonials.manage', 'locations.manage', 'settings.manage', 'users.manage'],
};

// ခွင့်ရှိမရှိ — key တစ်ခုအတွက် လိုအပ်သော perm ကို စစ်သည်။
// perms မ​ပါလျှင် (user မ​ရောက်သေး) → မ​ပြရန် false မ​ဟုတ်၊ အားလုံး ပြရန် true မ​ဟုတ် —
// ခေါ်သူက ဆုံးဖြတ်နိုင်ရန် `perms == null` ကို သီးသန့် ပြန်ပေးသည်။
export function sectionAllowed(perms, key) {
  const need = HELP_SECTION_PERMS[key];
  if (!need) return true;
  if (!Array.isArray(perms)) return false;
  return Array.isArray(need) ? need.some((p) => perms.includes(p)) : perms.includes(need);
}
