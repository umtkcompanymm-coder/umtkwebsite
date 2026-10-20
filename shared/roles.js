// ============================================================
//  Role catalog — Single source of truth (server + client)
//
//  · superadmin — ဆူပါ အက်ဒမင် · admin ၏ ခွင့်ပြုချက်အားလုံး + Security (IP Ban ·
//    security alert email/threshold) ကို သီးသန့် စီမံနိုင်သူ။
//  · admin      — အက်ဒမင် (ခွင့်ပြုချက်အားလုံး — Security မှလွဲ၍)
//
//  ⚠️ users.role CHECK နှင့် တူညီရမည် — server/src/schema.sql + migration 035
//  ⚠️ ဤဖိုင်သည် pure data/logic သာ — server (db) / browser မှီခိုမှု မရှိ။
// ============================================================

export const SUPERADMIN_ROLE = 'superadmin';

// အစီအစဉ်သည် UI select ၏ အစီအစဉ်လည်း ဖြစ်သည် (ဆူပါ အက်ဒမင် ထိပ်)
export const ROLES = ['superadmin', 'admin', 'manager', 'staff', 'viewer', 'agent', 'customer'];

// admin အဆင့် (ခွင့်ပြုချက်အားလုံး) — superadmin ပါဝင်သည်
export const ADMIN_ROLES = ['superadmin', 'admin'];

// ခွင့်ပြုချက်စစ်ချက် အားလုံးတွင် admin နှင့် superadmin ကို အတူတူ ဆက်ဆံရန်
// (settings secrets · delete perms · merge guard · media ownership …)
export function isAdminRole(role) {
  return role === 'admin' || role === SUPERADMIN_ROLE;
}

// Security ဆိုင်ရာ (IP Ban · alert email/threshold) ကို ဤ role သာ စီမံနိုင်သည်
export function isSuperAdminRole(role) {
  return role === SUPERADMIN_ROLE;
}
