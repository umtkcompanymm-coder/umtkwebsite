import { q1 } from '../db.js';
import { PERMISSION_GROUPS, ALL_PERMS, ADMIN_ONLY_PERMS } from '../../../shared/permissions-catalog.js';
import { isAdminRole, isSuperAdminRole, SUPERADMIN_ROLE } from '../../../shared/roles.js';

// ============================================================
//  Permission catalog — Single source: shared/permissions-catalog.js (H-3 fix)
//  Client (client/src/lib/permissions.js) နှင့် ဤဖိုင်က နှစ်ခုလုံး ထိုဖိုင်ကိုသာ import လုပ်သည် —
//  စာရင်း ကွဲ (drift) မဖြစ်နိုင် · sync test: server/test/permissions-sync.test.js
// ============================================================
export { PERMISSION_GROUPS, ALL_PERMS, ADMIN_ONLY_PERMS };
export { isAdminRole, isSuperAdminRole, SUPERADMIN_ROLE };

// Dashboard ကို စနစ်ဝင်သူတိုင်း မြင်နိုင်သည်
const ALWAYS_PERMS = ['dashboard'];

// User ၏ ထိရောက်သော ခွင့်ပြုချက်စာရင်း = အဖွဲ့ (group) ခွင့်ပြုချက် ∪ ကိုယ်ပိုင် (per-user) ခွင့်ပြုချက်
export async function getEffectivePermissions(userId) {
  const user = await q1('SELECT id, role, group_id, permissions FROM users WHERE id = $1', [userId]);
  if (!user) return [];
  // 🆕 superadmin သည် admin ၏ ခွင့်ပြုချက်အားလုံး ရသည် (Security ကို သီးသန့် ထပ်ရသည်)
  if (isAdminRole(user.role)) return [...ALL_PERMS];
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
      if (perms.some((p) => ADMIN_ONLY_PERMS.includes(p)) && !isAdminRole(req.user.role)) {
        return res.status(403).json({ error: 'ဖျက်ခြင်းကို စီမံခန့်ခွဲသူ (Admin) သာ လုပ်နိုင်ပါသည်' });
      }
      const effective = await getEffectivePermissions(req.user.id);
      req.effectivePermissions = effective;
      if (isAdminRole(req.user.role) || perms.some((p) => effective.includes(p))) return next();
      return res.status(403).json({ error: 'ခွင့်ပြုချက် မရှိပါ — ဤလုပ်ဆောင်ချက်ကို လုပ်ပိုင်ခွင့်မရှိပါ' });
    } catch (e) {
      // 🔐 H-4 — အတွင်းပိုင်း error message ကို client သို့ မပြန် — central error handler (index.js) ကို
      // လွှဲပြီး generic 500 + server log ဖြင့် ကိုင်တွယ်သည်
      return next(e);
    }
  };
}

// 🔐 Super Admin သီးသန့် — Security (IP Ban · security alert email/threshold) ဆိုင်ရာ
// လုပ်ဆောင်ချက်များအတွက်။ သာမန် admin (role='admin') ပါ ငြင်းပယ်သည်။
export function requireSuperAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  if (!isSuperAdminRole(req.user.role)) {
    return res.status(403).json({ error: 'ဤလုပ်ဆောင်ချက်ကို ဆူပါ အက်ဒမင် (Super Admin) သာ လုပ်နိုင်ပါသည်' });
  }
  next();
}