// ============================================================
//  🛡️ ဆူပါ အက်ဒမင် (Super Admin) ခန့်/ဖျက် — break-glass CLI
//
//  ဘာကြောင့် လိုအပ်လဲ — ဆူပါ အက်ဒမင် တစ်ဦးမှ မရှိသေးသော (fresh install) အခါ
//  Admin UI ထဲက User စီမံမှုက role='superadmin' ကို သတ်မှတ်ခွင့် မပြုပါ
//  (escalation ကာကွယ်ရန် — routes/admin.js)။ ထို့ကြောင့် ပထမဆုံး ဆူပါ အက်ဒမင်
//  ကို database မှ တိုက်ရိုက် ခန့်ရန်သာ လမ်းရှိသည် — ဤ script က ထို အလုပ်ကို
//  လုံခြုံစွာ (session အားလုံး ဖြတ် + activity log မှတ်) ပြုလုပ်ပေးသည်။
//
//  Usage (server/ ထဲမှ):
//    npm run superadmin                     — admin/manager စာရင်း + role ကြည့်
//    npm run superadmin -- grant hzk        — @hzk ကို ဆူပါ အက်ဒမင် ခန့်
//    npm run superadmin -- revoke hzk       — @hzk ကို အက်ဒမင် (admin) သို့ ပြန်ချ
//
//  ⚠️ production တွင် — `npm run superadmin -- grant <username>` ကို server ပေါ်၌သာ
//     run ပါ (DB credential လိုသည်)။ role ပြောင်းလျှင် ဝင်ထားသော session များကို
//     ဖြတ်သဖြင့် ချက်ချင်း သက်ရောက်သည်။
// ============================================================
import { q1, query, pool } from '../src/db.js';
import { SUPERADMIN_ROLE } from '../../shared/roles.js';
import { logActivity } from '../src/lib/audit.js';

const [, , action, username] = process.argv;

async function list() {
  const { rows } = await query(
    `SELECT username, full_name, role, active FROM users
     WHERE role IN ('superadmin','admin','manager') ORDER BY role, id`
  );
  console.log('\n👥 စီမံခန့်ခွဲအဆင့် အကောင့်များ:');
  for (const r of rows) {
    const badge = r.role === SUPERADMIN_ROLE ? '🛡️ ဆူပါ အက်ဒမင်' : r.role === 'admin' ? '✅ အက်ဒမင်  ' : '▫️ မန်နေဂျာ ';
    console.log(`   ${badge} @${r.username}${r.full_name ? ` (${r.full_name})` : ''}${r.active ? '' : ' — ⛔ ပိတ်ထား'}`);
  }
  if (!rows.some((r) => r.role === SUPERADMIN_ROLE)) {
    console.log('\n   ⚠️ ဆူပါ အက်ဒမင် မရှိသေးပါ — IP Ban/Security ကို မည်သူမှ မစီမံနိုင်ပါ။');
    console.log('      ခန့်ရန်:  npm run superadmin -- grant <username>\n');
  } else {
    console.log('\n   ℹ️ ခန့်ရန်: npm run superadmin -- grant <username> · ပြန်ချရန်: … revoke <username>\n');
  }
}

async function setRole(nextRole) {
  if (!username) {
    console.error(`\n❌ username လိုသည် — ဥပမာ: npm run superadmin -- ${nextRole === SUPERADMIN_ROLE ? 'grant' : 'revoke'} hzk\n`);
    process.exit(1);
  }
  const user = await q1('SELECT id, username, role FROM users WHERE username = $1', [String(username).trim()]);
  if (!user) {
    console.error(`\n❌ User @${username} မတွေ့ပါ\n`);
    process.exit(1);
  }
  if (user.role === nextRole) {
    console.log(`\nℹ️ @${user.username} သည် ${nextRole} ဖြစ်ပြီးသား — ဘာမှ မပြောင်းပါ\n`);
    return;
  }
  await q1('UPDATE users SET role = $1 WHERE id = $2', [nextRole, user.id]);
  // session အားလုံး ဖြတ် — role အသစ် (Security ခွင့်ပြုချက်) ကို ချက်ချင်း သက်ရောက်စေရ
  await query('DELETE FROM user_sessions WHERE user_id = $1', [user.id]);
  await logActivity({ id: user.id, username: user.username }, 'role_change', 'user', user.id,
    { from: user.role, to: nextRole, via: 'cli' });
  console.log(`\n✅ @${user.username} — ${user.role} → ${nextRole} (session အားလုံး ဖြတ်ပြီး)\n`);
}

try {
  if (!action || action === 'list' || action === 'status') await list();
  else if (action === 'grant') await setRole(SUPERADMIN_ROLE);
  else if (action === 'revoke') await setRole('admin');
  else {
    console.error(`\n❌ မသိသော command: ${action} — list · grant <username> · revoke <username>\n`);
    process.exitCode = 1;
  }
} catch (e) {
  console.error('\n❌', e.message, '\n');
  process.exitCode = 1;
} finally {
  await pool.end().catch(() => {});
}
