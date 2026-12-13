// ============================================================
// 🧩 auth/session.js — Session ပြီးစီးမှု / safeUser / failResponse (auth/shared.js မှ ခွဲထုတ်သည် · 2026-12-12)
// ------------------------------------------------------------
// completeLogin · safeUser · failResponse တို့သည် session/token နှင့် ဆိုင်သည်။
// behavior ပြောင်းလဲမှု မရှိပါ — code ကို နေရာသာ ရွှေ့ထားခဲ့ပါသည် (client import မ ပြောင်း)။
//
// ⚠️ completeLogin သည် otp.js ၏ sendNewOtp ကို မှီခိုခြင်းမရှိပါ — နှစ်မျိုးလုံး shared barrel မှတစ်ဆင့် သုံးသည်။
import jwt from 'jsonwebtoken';
import { q1 } from '../../db.js';
import { signToken } from '../../middleware/auth.js';
import { setSessionCookie } from '../../lib/cookies.js';
import { rotateCsrf } from '../../middleware/csrf.js';
import { getEffectivePermissions } from '../../lib/permissions.js';
import { logActivity, logSecurityEvent } from '../../lib/audit.js';
import { isTelegramEnabled } from '../../lib/telegram.js';
import { authError, LOCKED_CODE } from '../../lib/authErrors.js';

// 🔐 Session တစ်ခုတည်းတည်း ပေးပြီး ပြန်ပေးသည် —
//    (ပုံမှန် password login နှင့် 🛡️ trusted-IP fallback နှစ်လမ်းက ကြိုးပြန်သုံးသည်)
// ⚠️ token ကို response body ထဲ မထည့်ပါ — httpOnly cookie ဖြင့်သာ ပေးပါသည် (XSS ကာကွယ်)
export async function completeLogin(req, res, user, extra = {}) {
  await q1('UPDATE users SET last_login = now() WHERE id = $1', [user.id]);
  await logActivity({ id: user.id, username: user.username }, 'login', 'user', user.id);
  const permissions = await getEffectivePermissions(user.id);
  const token = signToken(user);
  const payload = jwt.decode(token);
  await q1(
    `INSERT INTO user_sessions (user_id, token_jti, user_agent, ip) VALUES ($1,$2,$3,$4)`,
    [user.id, payload.jti, req.headers['user-agent'] || '', req.ip || req.socket?.remoteAddress || '']
  );
  setSessionCookie(res, req, token);
  rotateCsrf(res, req); // login ပြီးတိုင်း CSRF token အသစ်လှည့်သည်
  return res.json({ user: { ...(await safeUser(user)), permissions }, ...extra });
}

// failure တစ်ကြိမ် မှတ်ပြီး — UI အတွက် ကျန်ကြိုးစားခွင့် (သို့) lock စောင့်ချိန် ပါသော response ပြန်
export async function failResponse(req, res, tracker, code, extra = {}) {
  const lock = await tracker.isLocked(req);
  if (lock.locked) {
    const wait = Math.max(1, Math.ceil(lock.waitMs / 1000));
    res.set('Retry-After', String(wait));
    // 🔐 M-10 — brute-force lock စဖွင့်ချိန် (429) ကို security log တွင် မှတ်သည် —
    // path (login / verify-otp …) ပါထည့်သည် — tracker မည်သည့် flow က သောက်သုံးသည် ခွဲမြင်ရန်
    logSecurityEvent(req, 'brute_force_lock', { path: req.originalUrl || req.url || '', wait_seconds: wait });
    return res.status(429).json(authError(LOCKED_CODE[code] || 'login_locked', {
      retry_after_seconds: wait,
      attempts_left: 0,
      locked: true,
      ...extra,
    }));
  }
  const left = Math.max(0, tracker.maxFailures - (await tracker.failCount(req)));
  return res.status(401).json(authError(code, { attempts_left: left, locked: false, ...extra }));
}

// OTP code အတည်ပြု → token ထုတ်ပေး (email OTP / Authenticator TOTP / backup code)

// 🔄 OTP code ပြန်ပို့ / channel ရွေးပြန်ပို့ (SMS ⇄ Email switch) — 30 စက္ကန့်တစ်ခါ ခွင့်ပြုသည်
// login OTP နှင့် register OTP နှစ်မျိုးလုံး အလုပ်လုပ်သည် (username သာ လိုသည် — password မလို)
// method မပါ — login အရင်အအတိုင်း (SMS fail → email ကျဆင်း) · method='sms'|'email' —
// user ရွေးထားသော channel သာ ပို့သည် (switch) — မရလျှင် error ပြန်သည် (တိတ်တိတ် မကျဆင်း)

// 🏪 ပြင်ပ အကျိုးဆောင်/ကုမ္ပဏီ/အေဂျင်စီများ ကိုယ်တိုင် စာရင်းဖွင့်နိုင်သည် (role='agent') —
// Admin ခွင့်ပြုချက် မလို · စာရင်းတင်ခြင်း အခမဲ့ · အောင်သည်နှင့် အလိုအလျောက် ဝင်ပြီးသား (auto-login)

export async function safeUser(u) {
  return {
    id: u.id, username: u.username, full_name: u.full_name, email: u.email,
    phone: u.phone, role: u.role, active: u.active, avatar: u.avatar || '', last_login: u.last_login, created_at: u.created_at,
    otp_method: u.otp_method || 'email',
    totp_enabled: !!u.totp_enabled,
    telegram_linked: !!(u.telegram_chat_id && (await isTelegramEnabled())),
    must_change_password: !!u.must_change_password,
  };
}
