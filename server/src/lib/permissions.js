import { q1 } from '../db.js';

// ============================================================
//  Permission catalog — User အလိုက် / User Group အလိုက် ခွင့်ပြုချက်များ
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
      { key: 'backup.manage', label: 'Backup & Restore' },
    ],
  },
];

export const ALL_PERMS = PERMISSION_GROUPS.flatMap((g) => g.perms.map((p) => p.key));

// ဖျက်ခြင်းနှင့်သက်ဆိုင်သော ခွင့်ပြုချက်များ — admin သီးသန့်သာ (ဝန်ထမ်း အကောင့်များမှ ဒေတာ မဖျက်နိုင်)
// အဖွဲ့/User အတွက် ဤခွင့်ပြုချက်များ ပေးထားသည်တိုင် server က ငြင်းပယ်မည်
export const ADMIN_ONLY_PERMS = ALL_PERMS.filter((p) => p.endsWith('.delete'));

// Dashboard ကို စနစ်ဝင်သူတိုင်း မြင်နိုင်သည်
const ALWAYS_PERMS = ['dashboard'];

// User ၏ ထိရောက်သော ခွင့်ပြုချက်စာရင်း = အဖွဲ့ (group) ခွင့်ပြုချက် ∪ ကိုယ်ပိုင် (per-user) ခွင့်ပြုချက်
export async function getEffectivePermissions(userId) {
  const user = await q1('SELECT id, role, group_id, permissions FROM users WHERE id = $1', [userId]);
  if (!user) return [];
  if (user.role === 'admin') return [...ALL_PERMS];
  const set = new Set(ALWAYS_PERMS);
  if (Array.isArray(user.permissions)) {
    for (const p of user.permissions) if (ALL_PERMS.includes(p)) set.add(p);
  }
  if (user.group_id) {
    const g = await q1('SELECT permissions FROM user_groups WHERE id = $1', [user.group_id]);
    if (g && Array.isArray(g.permissions)) {
      for (const p of g.permissions) if (ALL_PERMS.includes(p)) set.add(p);
    }
  }
  // admin မဟုတ်သူများအတွက် ဖျက်ခွင့်များ ဖယ်ထုတ်
  for (const p of ADMIN_ONLY_PERMS) set.delete(p);
  return [...set];
}

// ခွင့်ပြုချက် စစ်ဆေးသည့် middleware — admin role က အမြဲ အကုန်ခွင့်ပြုသည်
export function requirePerm(...perms) {
  return async (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    try {
      // ဖျက်ခြင်းဆိုင်ရာ ခွင့်ပြုချက် လိုအပ်လျှင် admin သာလျှင် လုပ်နိုင်သည်
      if (perms.some((p) => ADMIN_ONLY_PERMS.includes(p)) && req.user.role !== 'admin') {
        return res.status(403).json({ error: 'ဖျက်ခြင်းကို စီမံခန့်ခွဲသူ (Admin) သာ လုပ်နိုင်ပါသည်' });
      }
      const effective = await getEffectivePermissions(req.user.id);
      req.effectivePermissions = effective;
      if (req.user.role === 'admin' || perms.some((p) => effective.includes(p))) return next();
      return res.status(403).json({ error: 'ခွင့်ပြုချက် မရှိပါ — ဤလုပ်ဆောင်ချက်ကို လုပ်ပိုင်ခွင့်မရှိပါ' });
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  };
}
