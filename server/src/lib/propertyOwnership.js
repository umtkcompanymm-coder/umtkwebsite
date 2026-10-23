// ============================================================
//  🔐 Property write ownership — ပိုင်ရှင်စစ်ချက် (2026-10-23)
//
//  ပြဿနာ — properties.edit / properties.create perm ရှိ non-admin တစ်ဦးချင်းစီ
//  (manager/staff) သည် အခြားသူ၏ အိမ်ခြံမြေစာရင်းကို ပြင်ဆင်ခြင်း · active/featured
//  ပြောင်းခြင်း · media တင်/ဖျက်ခြင်း အားလုံး လုပ်နိုင်ခဲ့သည် (ownership စစ်ချက်
//  မရှိသဖြင့် — agent portal တွင်သာ owner_user_id စစ်ခဲ့ရ)။
//
//  စည်းမျဉ်း —
//   · admin (superadmin အပါအဝင်) → အိမ်ခြံမြေ အားလုံး (company စာရင်း အပါအဝင်)
//   · non-admin → owner_user_id ကိုယ့်အကောင့်နှင့် တူသော စာရင်းသာ
//   · owner_user_id NULL (company/legacy စာရင်း) → admin အဆင့်သာ ပြင်နိုင်
//
//  အသုံးပြုသည် — routes/properties.js (PUT · PATCH active/featured · create)
//                 routes/media.js (property media write endpoints)
// ============================================================
import { isAdminRole } from '../../../shared/roles.js';

// prop — properties row (owner_user_id ပါရမည်) · user — req.user
export function canWriteProperty(user, prop) {
  if (!user || !prop) return false;
  if (isAdminRole(user.role)) return true;
  return prop.owner_user_id != null && Number(prop.owner_user_id) === Number(user.id);
}
