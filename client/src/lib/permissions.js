// ============================================================
//  ခွင့်ပြုချက် (Permission) စာရင်း — Single source: shared/permissions-catalog.js (H-3 fix)
//  Server (server/src/lib/permissions.js) နှင့် ဤဖိုင်က နှစ်ခုလုံး ထိုဖိုင်ကိုသာ import လုပ်သည် —
//  စာရင်း ကွဲ (drift) မဖြစ်နိုင် · sync test: server/test/permissions-sync.test.js
// ============================================================
import { PERMISSION_GROUPS, ALL_PERMS, ADMIN_ONLY_PERMS } from '../../../shared/permissions-catalog.js';

export { PERMISSION_GROUPS, ALL_PERMS, ADMIN_ONLY_PERMS };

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