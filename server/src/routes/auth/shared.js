import { Router } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { query, q1 } from '../../db.js';
import { getSetting } from '../../lib/settings.js';
import { requireAuth, signToken, getTokenFromReq, getSecret, revokeUserSessions } from '../../middleware/auth.js';
import { setSessionCookie, clearSessionCookie, clearCsrfCookie, isSecureReq } from '../../lib/cookies.js';
import { rotateCsrf } from '../../middleware/csrf.js';
import { getEffectivePermissions } from '../../lib/permissions.js';
import { logActivity, logSecurityEvent } from '../../lib/audit.js';
import { isPrimaryAdmin, setZipPassword } from '../../lib/zipPassword.js';
import { getSmtpConfig, sendMail, escapeHtml } from '../../lib/mail.js';
import { upload, UPLOAD_DIR, imageToDbPayload, verifyUploadContent, verifyUploadSize } from '../../middleware/upload.js';
import { rateLimit, trackFailures } from '../../lib/rateLimit.js';
import { normalizeIdentifier, findUserByIdentifier, passwordPaddingFix } from '../../lib/loginIdentity.js';
import QRCode from 'qrcode';
import {
  genSecret, verifyTotp, otpauthUri, genHashedBackupCodes, consumeBackupCode,
} from '../../lib/totp.js';
// isTelegramEnabled — "bot ချိတ်ဆက်ပြီးပြီလား" (link/status) · isTelegramOtpEnabled — "OTP လမ်းကြောင်း ဖွင့်ထားလား"
// (API Keys tab မှ tick)။ နှစ်ခုလုံး လိုသည် — တစ်ခုသာ import လုပ်မိလျှင် အသုံးပြုနေသည့် နေရာများ crash ဖြစ်သည် (2026-09-29)
import { isTelegramEnabled, isTelegramOtpEnabled, sendOtp as tgSendOtp, getWebhookSecret } from '../../lib/telegram.js';
import { isSmsEnabled, sendOtpSms, normalizeMyanmarPhone } from '../../lib/sms.js';
// 🔐 M-11 — register CAPTCHA (Cloudflare Turnstile) — bot account mass-creation ကာကွယ်
import { verifyCaptcha, captchaEnabled, captchaSiteKey } from '../../lib/captcha.js';
import {
  DEVICE_COOKIE, DEVICE_REMEMBER_MS, DEVICE_REMEMBER_DAYS,
  newDeviceToken, hashDeviceToken, saveDeviceToken, findDeviceToken,
} from '../../lib/deviceTokens.js';
import { parseCookies } from '../../lib/cookies.js';
// 🔐 Login OTP ကို မေးသင့်/မမေးသင့် ဆုံးဖြတ်ချက် — single source of truth (admin audit နှင့် အတူတူ)
import { otpSkipReason, otpSkipExplanation } from '../../lib/otpChannels.js';
// 🛡️ Trusted-IP fallback — OTP ပို့မှု fail အခါ ယုံကြည်ရိုင်းသော network ကနေ password နဲ့ ဝင်ခွင့်ပြု
import { isTrustedRequestIp } from '../../lib/trustedLoginIps.js';
// 🌐 error `code` → မြန်မာ မူရင်း စာသား (client က code ဖြင့် en/zh ဘာသာပြန် — lib/authErrors.js)
import { authError, LOCKED_CODE } from '../../lib/authErrors.js';

const router = Router();

// Login identifier — username · email · phone ဘယ်တစ်ခုမဆို (normalize လုပ်ပြီး အတူတူ သုံးသည်)
// implementation → lib/loginIdentity.js (DB မလိုဘဲ unit-test လုပ်နိုင်ရန် ခွဲထားသည်)
export { normalizeIdentifier };

// ---------------- လုံခြုံရေး: brute-force ကာကွယ်မှု ----------------
// IP တစ်ခုမှ username အမျိုးမျိုး စမ်းနေတာကို ကန့်သတ်
export const loginIpLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: 'login-ip', code: 'login_locked' });
// username+IP တွဲအတွက် စကားဝှက်မှား ကြိုးစားမှု ၅ ကြိမ် → ၁၅ မိနစ် lock
export const loginFailTracker = trackFailures({
  windowMs: 15 * 60 * 1000,
  maxFailures: 3,
  lockMsForFailures: (failures) => {
    // ဖုန်း lock screen ပုံစံ — ၃ ကြိမ်တိုင်း lock duration တိုးပြီး အများဆုံး ၁ ရက်
    if (failures <= 3) return 60 * 1000;
    if (failures === 4) return 5 * 60 * 1000;
    if (failures === 5) return 15 * 60 * 1000;
    if (failures === 6) return 60 * 60 * 1000;
    return 24 * 60 * 60 * 1000;
  },
  keyFn: (req) => `login:${req.ip || req.socket?.remoteAddress || '?'}:${normalizeIdentifier(req.body?.username).id.toLowerCase() || normalizeIdentifier(req.body?.username).phone || ''}`,
  code: 'login_locked',
});
// OTP code မှားယွင်းမှု ၅ ကြိမ် → ၁၅ မိနစ် lock
export const otpFailTracker = trackFailures({
  windowMs: 15 * 60 * 1000,
  maxFailures: 5,
  keyFn: (req) => `otp:${req.ip || req.socket?.remoteAddress || '?'}:${String(req.body?.username || '').trim().toLowerCase()}`,
  code: 'otp_locked',
});
// forgot-password — email ကို spam မပို့ရအောင် IP အလိုက် ကန့်သတ်
export const forgotLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, keyPrefix: 'forgot', code: 'forgot_rate_limited' });
// reset link တိုက်စစ်မှု (POST /reset-password) — token 256-bit မို့ brute-force မဖြစ်နိုင်သော်လည်း
// (audit L-table note) ဖမ်းဆီးထားသော/ကူးထားသော link ဖြင့် အစမ်းသပ် probing ကို ကန့်သတ်သည် (၁ နာရီ/၁၀ · per-IP)
export const resetPwLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, keyPrefix: 'reset-pw', code: 'reset_locked' });
// OTP resend — 30 စက္ကန့်တစ်ခါသာ ပြန်ပို့ခွင့် (SMS/email cost ကာကွယ် + spam မဖြစ်စေရန်)
export const resendOtpLimit = rateLimit({ windowMs: 30 * 1000, max: 1, keyPrefix: 'resend-otp', code: 'otp_rate_limited' });

// 🔐 Telegram webhook — Telegram မှ update များကို လက်ခံရန် (C-2 fix — secret_token စစ်ပြီး
// rate-limit ထည့်ထား — attacker မှ အတု update ပို့၍ မရတော့)
export const telegramWebhookLimit = rateLimit({ windowMs: 60 * 1000, max: 30, keyPrefix: 'tg-webhook', code: 'rate_limited' });

// timing-safe string နှိုင်းယှဉ်မှု (header secret ကို brute-force မလုပ်နိုင်ရန်)
export function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

// OTP code အသစ် ဖန်တီး + သိမ်း + ပို့ (login / register OTP / resend / switch အားလုံး ပြန်သုံးသည်)
// prefer === null — method ရွေးချယ်မှု login အရင်အအတိုင်း (authenticator/telegram ရွေးထားသူ မထိခိုက် ·
//   SMS ပို့မရလျှင် email သို့ အလိုအလျောက် ကျဆင်း — PHONE-OTP-PLAN.md)
// prefer === 'sms' | 'email' — user တောင်းထားသော channel သာ သုံးသည် (switch feature) —
//   ထို channel မရလျှင် error ပြန်သည် (user ကိုယ်တိုင် ရွေးထားသောကြောင့် တစ်ဖက်သို့ တိတ်တိတ် မကျဆင်း)
// return — { ok:true, method } | { ok:false, error }
// ⚠️ OTP ပို့မှု မအောင်မြင်သည့် error message ကို **မူရင်းအတိုင်း မပြန်ပါ** —
//    `Invalid login: 535-5.7.8 … support.google.com/mail/?p=BadCredentials … - gsmtp` စတဲ့
//    provider internals (လိပ်စာ၊ message-id၊ IPv4 retry) သည် အသုံးပြုသူကို ပြသနိုင်ခြင်းနှင့်
//    လုံခြုံရေးအချက်အလက် ဖုန်းလာသည်။ server log တွင်မှ အမှန်တကယ်သော error ကို ရေးပါ။
//    ပို့လိုသည့် channel မှားကြောင်းကို client က သိရန် `channel` ပြန်ပေးသည်။
export function otpDeliveryError(e, channel) {
  console.error(`[otp] ${channel} delivery failed:`, e?.code || e?.message || e);
  return {
    ok: false,
    channel,
    error: `${channel === 'email' ? 'Email' : 'SMS'} ပို့၍မရပါ (ဆက်တင်သွားပါပေး) — Admin → ဆက်တင် → Email/SMS ကို စစ်ပါ`,
  };
}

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

// return — { ok:true, method } | { ok:false, error }
export async function sendNewOtp(user, req, prefer = null) {
  const companyName = (await getSetting('company_name')) || '';
  // 🔐 Authenticator — code ပို့စရာ မလို (ဖုန်းထဲက App မှ ကိုယ်တိုင် ဖတ်သည်) — switch လုပ်ခွင့်
  if (prefer === 'authenticator') {
    if (!(user.totp_enabled && user.totp_secret)) {
      return { ok: false, error: 'ဤအကောင့်တွင် Authenticator မချိတ်ထားပါ — Email/SMS/Telegram OTP ဖြင့် ဝင်ပါ' };
    }
    return { ok: true, method: 'authenticator' };
  }
  // 📱 Telegram — chat_id (Bot ကို /start နှိပ်၍ ချိတ်ထား) ရှိမှ ပို့နိုင်သည် · username မလို
  if (prefer === 'telegram') {
    if (!user.telegram_chat_id) {
      return { ok: false, error: 'ဤအကောင့်တွင် Telegram မချိတ်ထားပါ — Account Settings → Telegram OTP မှ Bot ကို /start နှိပ်၍ ချိတ်ပါ' };
    }
    if (!(await isTelegramOtpEnabled())) return { ok: false, error: 'Telegram OTP ပိတ်ထားပါသည် — Admin ကို ဆက်သွယ်ပါ' };
    const code = genOtp();
    await q1("UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0, otp_last_channel = 'telegram' WHERE id = $2", [code, user.id]);
    if (!(await tgSendOtp(user.telegram_chat_id, code, companyName))) return { ok: false, error: 'Telegram ဖြင့် code ပို့၍မရပါ — Bot ကို စစ်ပါ' };
    return { ok: true, method: 'telegram', code };
  }
  // 🔄 switch (SMS⇄Email) — user တောင်းထားသော channel ဖြင့်သာ ပို့သည်
  if (prefer === 'sms' || prefer === 'email') {
    if (prefer === 'sms') {
      if (!user.phone) return { ok: false, error: 'ဤအကောင့်တွင် ဖုန်းနံပါတ် မရှိပါ — email OTP ဖြင့် ဝင်ပါ' };
      if (!(await isSmsEnabled())) return { ok: false, error: 'SMS စနစ် မဖွင့်ရသေးပါ — Admin ဆက်တင်ကို စစ်ပါ' };
      const code = genOtp();
      await q1("UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0, otp_last_channel = 'sms' WHERE id = $2", [code, user.id]);
      if (!(await sendOtpSms(user.phone, code, companyName))) return { ok: false, error: 'SMS ဖြင့် code ပို့၍မရပါ — ခဏအကြာ ပြန်ကြိုးစားပါ' };
      return { ok: true, method: 'sms', code };
    }
    if (!user.email) return { ok: false, error: 'ဤအကောင့်တွင် email မရှိပါ — SMS OTP ဖြင့် ဝင်ပါ' };
    const code = genOtp();
    await q1("UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0, otp_last_channel = 'email' WHERE id = $2", [code, user.id]);
    try {
      // MAIL_DEV_CONSOLE=1 — SMTP မရှိသော dev/test အတွက် console transport (register flow နှင့် အတူတူ)
      const devMail = process.env.MAIL_DEV_CONSOLE === '1';
      const cfg = devMail ? { kind: 'dev' } : await getSmtpConfig();
      if (!cfg) return { ok: false, error: 'Email ဆက်တင် (SMTP) မဖွင့်ရသေးပါ — Admin → ဆက်တင် → Email တွင် ဖွင့်ပြီး ပြန်ကြိုးစားပါ' };
      await sendMail(cfg, {
        to: user.email,
        subject: `🔐 သင့် Login Code — ${companyName || 'အိမ်ခြံမြေစနစ်'}`,
        html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden"><div style="background:#1d4ed8;color:#fff;padding:14px 20px"><b>🔐 Login OTP အတည်ပြုချက်</b></div><div style="padding:20px"><p>မင်္ဂလာပါ <b>${escapeHtml(user.full_name || user.username)}</b>၊</p><p>သင့် login code မှာ:</p><p style="font-size:28px;letter-spacing:8px;font-weight:800;color:#1d4ed8">${code}</p><p style="color:#64748b;font-size:13px">Code သည် ၅ မိနစ်အတွင်း သက်တမ်းကုန်မည်။ သင်မဝင်ခဲ့ပါက ဤ email ကို လျစ်လျူရှုနိုင်ပါသည်။</p></div></div>`,
      });
    } catch (e) {
      return otpDeliveryError(e, 'email');
    }
    return { ok: true, method: 'email', code };
  }
  // Authenticator (TOTP) — code ပို့စရာ မလို (ဖုန်းထဲက App မှ ကိုယ်တိုင် ဖတ်ရသည်)
  if (user.otp_method === 'authenticator' && user.totp_enabled && user.totp_secret) {
    return { ok: true, method: 'authenticator' };
  }
  // Telegram OTP — 🔧 API Keys tab (Telegram card → "OTP (Telegram)" tick) မှ otp_method_enabled ဖြင့် ဖွင့်/ပိတ်
  if (user.otp_method === 'telegram' && user.telegram_chat_id && (await isTelegramOtpEnabled())) {
    const code = genOtp();
    await q1("UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0, otp_last_channel = 'telegram' WHERE id = $2", [code, user.id]);
    if (!(await tgSendOtp(user.telegram_chat_id, code, companyName))) return { ok: false, error: 'Telegram ဖြင့် code ပို့၍မရပါ — Bot ကို စစ်ပါ' };
    return { ok: true, method: 'telegram', code };
  }
  // 📱 SMS default — ဖုန်းနံပါတ် ရှိပြီး SMS ဖွင့်ထားလျှင် ဖုန်းနံပါတ်သို့ ပို့သည်
  if (user.otp_method !== 'authenticator' && user.otp_method !== 'telegram' && user.phone && (await isSmsEnabled())) {
    const code = genOtp();
    await q1("UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0, otp_last_channel = 'sms' WHERE id = $2", [code, user.id]);
    if (await sendOtpSms(user.phone, code, companyName)) return { ok: true, method: 'sms', code };
    // SMS မရ — email ရှိလျှင် အောက်မှ email OTP ဆက်လုပ်သည် (မရှိလျှင် SMS error သာ)
    if (!user.email) return { ok: false, error: 'SMS ဖြင့် code ပို့၍မရပါ — SMS ဆက်တင် စစ်ပါ' };
  }
  // ပုံမှန် Email OTP
  // dead-end error အစား — လုပ်ရမည့်အရာကို တိကျစွာ ပြောသည် (Admin က ဖြေရှင်းပေးနိုင်သည်)
  if (!user.email) return { ok: false, error: 'ဤအကောင့်တွင် OTP လက်ခံနိုင်သော email/ဖုန်း မရှိပါ — OTP မပို့နိုင်ပါ။ Admin → အသုံးပြုသူ စီမံခန့်ခွဲမှုတွင် email/ဖုန်း ထည့်ပြီး Email/SMS ဆက်တင် ဖွင့်ထားပါ' };
  const code = genOtp();
  await q1("UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0, otp_last_channel = 'email' WHERE id = $2", [code, user.id]);
  try {
    // MAIL_DEV_CONSOLE=1 — SMTP မရှိသော dev/test အတွက် console transport (register flow နှင့် အတူတူ)
    const devMail = process.env.MAIL_DEV_CONSOLE === '1';
    const cfg = devMail ? { kind: 'dev' } : await getSmtpConfig();
    if (!cfg) return { ok: false, error: 'SMTP မဖွင့်ရသေးပါ — Admin ဆက်တင်တွင် အီးမေးလ်ဖွင့်ပါ' };
    await sendMail(cfg, {
      to: user.email,
      subject: `🔐 သင့် Login Code — ${companyName || 'အိမ်ခြံမြေစနစ်'}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden"><div style="background:#1d4ed8;color:#fff;padding:14px 20px"><b>🔐 Login OTP အတည်ပြုချက်</b></div><div style="padding:20px"><p>မင်္ဂလာပါ <b>${escapeHtml(user.full_name || user.username)}</b>၊</p><p>သင့် login code မှာ:</p><p style="font-size:28px;letter-spacing:8px;font-weight:800;color:#1d4ed8">${code}</p><p style="color:#64748b;font-size:13px">Code သည် ၅ မိနစ်အတွင်း သက်တမ်းကုန်မည်။ သင်မဝင်ခဲ့ပါက ဤ email ကို လျစ်လျူရှုနိုင်ပါသည်။</p></div></div>`,
    });
  } catch (e) {
    return otpDeliveryError(e, 'email');
  }
  return { ok: true, method: 'email', code };
}

// 🔄 အကောင့် ချိတ်ဆက်ထားသော OTP channel အားလုံး — Login မှာ တစ်ခု မရလျှင် ကျန်တစ်ခုသို့ ပြောင်းနိုင်ရန်
// · SMS — ဖုန်းနံပါတ် + SMS ဆက်တင် ဖွင့်ထား
// · Email — email ရှိ
// · Telegram — Bot ကို /start ဖြင့် chat_id ချိတ်ထား + Telegram OTP ဖွင့်ထား
// · Authenticator — TOTP ချိတ်ထား (code ပို့စရာ မလို)
// preferred — လက်ရှိ ပို့ထားသော method ကို ရှေ့တင်သည် (UI တွင် ပထမ ပြရန်)
export async function otpChannelList(user, preferred) {
  const list = [];
  if (user.phone && (await isSmsEnabled())) list.push('sms');
  if (user.email) list.push('email');
  if (user.telegram_chat_id && (await isTelegramOtpEnabled())) list.push('telegram');
  if (user.totp_enabled && user.totp_secret) list.push('authenticator');
  if (!list.length) return [];
  return preferred && list.includes(preferred)
    ? [preferred, ...list.filter((m) => m !== preferred)]
    : list;
}

// 6 လုံး OTP code
export function genOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

// 🔐 OTP code တစ်ခုအတွက် အများဆုံး မှားယွင်း ကြိုးစားခွင့် — ကျော်လျှင် ကုဒ် ပျက်သွားသည် (ပြန်ပို့မှ ရ)
// ယခင် lock သည် IP+username အပေါ် သာ မူတည်သဖြင့် IP များစွာ/username များစွာ ဖြင့် ဖြန့်တိုက်လျှင်
// code တစ်ခုကို ကြိုးစားခွင့် ကန့်သတ်ချက် မ ရှိခဲ့ပါ — ဤ helper က ထို ကွက်လပ်ကို ဖြည့်သည်။
export const OTP_MAX_ATTEMPTS = 3;
/**
 * 🔑 client UI က “ကျန် ကြိုးစားခွင့် ၃/၃” ကို ကြိုတင် ပြနိုင်ရန် — code အသစ် ထုတ်တိုင်း budget ကို ပြန်ပို့သည်
 * (`verify-otp` ၏ error response တွင် ပါသည့် `otp_attempts_left` နှင့် တူညီသော စကေး)
 */
export function otpAttemptBudget() {
  return { otp_attempts_left: OTP_MAX_ATTEMPTS, otp_max_attempts: OTP_MAX_ATTEMPTS };
}

/**
 * ကုဒ် မရှိ/သက်တမ်းကုန်/၃ ကြိမ် ပြည့် — client က “ကုဒ် ပြန်ပို့” ကို ချက်ချင်း နှိပ်နိုင်ရန် (`code_reset`)
 */
export function codeResetResponse(res, code) {
  // code — client က ဘာသာပြန်ပြရန် (otp_expired / otp_attempts_reset)
  return res.status(401).json(authError(code, { code_reset: true, otp_attempts_left: 0 }));
}

/**
 * မှားသည့် code တစ်ကြိမ် မှတ် → { left, reset } · reset=true လျှင် ကုဒ်ကို ဖျက်ပြီး attempts ပြန်သုည (ကုဒ်အသစ် အတွက်)။
 * · **atomic** — အရေအတွက်ကို DB ထဲမှာတင် တွက်သည်။ JS ထဲတွင် `user.otp_attempts + 1` လုပ်လျှင်
 *   တစ်ပြိုင်နက် ပို့သည့် ကြိုးစားမှုများက တူညီသော တန်ဖိုးကို ရေးသဖြင့် ၃ ကြိမ် ပြည့်ရန် ၃ ဆ ပိုလိုသည် (limit ကျော်နိုင်)။
 * · `AND otp_code = $2` — ရှာဖွေခဲ့သည့် ကုဒ် ပြိုင်တိုက် resend ကြောင့် ပြောင်းသွားလျှင် ကုဒ်အသစ်ကို မ ဖျက်ရ။
 */
export async function countWrongOtpCode(user) {
  const row = await q1(
    `UPDATE users
        SET otp_attempts = CASE WHEN otp_attempts + 1 >= $3 THEN 0 ELSE otp_attempts + 1 END,
            otp_code = CASE WHEN otp_attempts + 1 >= $3 THEN NULL ELSE otp_code END,
            otp_code_expires = CASE WHEN otp_attempts + 1 >= $3 THEN NULL ELSE otp_code_expires END
      WHERE id = $1 AND otp_code = $2
      RETURNING otp_attempts`,
    [user.id, user.otp_code, OTP_MAX_ATTEMPTS]
  );
  // row မ ရ → ကုဒ်ကို အခြား request က အလျင်ပြောင်း/ဖျက်ပြီ — ကုဒ်အသစ်တွင် အပြည့် budget ရှိသည်
  if (!row) return { left: OTP_MAX_ATTEMPTS, reset: false };
  // RETURNING တွင် ပြန်လာသည်က **ရေတွက်ပြီး အရေအတွက်** — ပြည့်လျှင် 0 သို့ ပြန်သတ်မှတ်ထားသည်
  const used = Number(row.otp_attempts);
  return used === 0 ? { left: 0, reset: true } : { left: OTP_MAX_ATTEMPTS - used, reset: false };
}

// 🔧 Dev-only — OTP code ကို API response ထဲ ပြန်ထည့် (`OTP_DEV_ECHO=1` နှင့် production မဟုတ်ချိန်သာ)။
// mail/SMS provider မရှိသေးသော local/testing မှာ OTP flow ကို အဆုံးထိ စမ်းနိုင်ရန် —
// `NODE_ENV=production` ဖြစ်နေသရွေ့ code သည် response ထဲ လုံးဝ မပါပါ (flag လွတ်ထားလျှင်လည်း မပါ)။
// 🔐 F-04 — production တွင် ဤ flag ဖြင့် boot လုပ်လျှင် **fail-fast** (OTP echo သည် အကောင့် အားလုံး၏
//  ဝင်ခွင့် ကုဒ်ကို လေထဲ ချထားသလို ဖြစ်စေနိုင်သည် — ထို့ကြောင့် သတိပေးရုံမဟုတ်ဘဲ ရပ်သည်)
if (process.env.OTP_DEV_ECHO === '1' && String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
  console.error('🚨🔴 [SECURITY] OTP_DEV_ECHO=1 ကို PRODUCTION တွင် ဖွင့်ထားသည် — OTP code များ API response ထဲ ပြန်ထွက်မည်။ server/.env မှ ဖယ်ပြီး ပြန်စပါ။ (F-04 fail-fast)');
  process.exit(1);
}
export function devOtpEcho(code) {
  if (process.env.OTP_DEV_ECHO !== '1') return {};
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') return {};
  return { dev_code: code };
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
export const registerLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, keyPrefix: 'register', code: 'rate_limited' });

// 🔐 M-11 — Turnstile site key (public — browser widget render လုပ်ရန်) · ပိတ်ထားလျှင် enabled:false




// စကားဝှက်မေ့လျှင် — email သို့ reset link ပို့


// Reset link မှ စကားဝှက်အသစ် သတ်မှတ်


// ---------------- Authenticator App (TOTP) စီမံခန့်ခွဲမှု ----------------

// 1) Setup — secret + QR + backup codes ထုတ် (ဤအချိန်တွင် totp_enabled=false — confirm ပြီးမှ ဖွင့်)


// 2) Confirm — App မှ code စစ် → အောင်လျှင် totp_enabled=true + otp_method='authenticator'


// 3) Method ပြောင်း — 'email' | 'authenticator' (authenticator ဆိုရင် totp_enabled ရှိမှ)


// 4) Disable — secret + backup codes ဖျက်၊ email method ပြန်


// ---------------- Telegram OTP ----------------

// Telegram Bot ဖြင့် link — /start link ဖွင့်ပြီး chat_id ရယူရန်
// 🔐 C-2 fix — one-time link token (256-bit) ထုတ်ပေးသည် — webhook တွင် ဤ token ကို
// verify ပြီးမှသာ chat ID ချိတ်မည် (attacker က သူ့ဘာသာ /start link_<userId> ပို့၍
// အခြားသူ၏ OTP channel ကို ပြန်လွှဲ၍ မရတော့) · token သည် ၁၀ မိနစ်သာ သက်တမ်း


// Telegram Bot webhook — /start link_<userId>_<token> (one-time token) မှ chat_id သိမ်းရန်


// Telegram unlink


// လက်ရှိ user ၏ password မှန်မမှန် စစ် — ဒေတာပြောင်းလဲမှုများမတိုင်မီ ပြန်အတည်ပြုရန်
// Logout — session cookie ကို server-side မှ ဖျက်သည်
// (httpOnly cookie ကို browser JS ဖြင့် မဖျက်နိုင်သောကြောင့် server လိုအပ်သည်)


// CSRF token cookie ထုတ်ယူရန် GET endpoint —
// (csrfProtect middleware က cookie မရှိလျှင် ဤ response တွင်ပါ ထည့်ပေးသည်)


// 🔄 OTP channel switch (SMS ⇄ Email) — resend-otp ၏ method param ဖြင့် လုပ်သည် ·
// login နှင့် register OTP နှစ်မျိုးလုံး အလုပ်လုပ်သည် · user တောင်းထားသော channel သာ ပို့သည်
// (prefer param ကြောင့် တစ်ဖက်သို့ တိတ်တိတ် မကျဆင်း — မရလျှင် error ပြန်သည်)



// Session စစ်ဆေးချက် — anonymous (session မရှိ/သက်တမ်းကုန်/မမှန်) ကို 200 { user: null } ပြန်သည်
// (ယခင်က 401 — browser console တွင် network error တက်ပြီး Lighthouse Best Practices ကျသည်။
//  AuthProvider က res.user ကို ဖတ်ရုံသာ — null ဆိုလျှင် logged-out ဟု သိသည်၊ အပြုအမူ မပြောင်း။
//  Admin ၏ session ကုန်မှုကို အခြား API 401 များမှ 'reauth' event ဖြင့် ဆက်ကိုင်သည်)


// မိမိကိုယ်ပိုင် ပရိုဖိုင် ပြင်ဆင်ခြင်း (Account Settings)


// မိမိကိုယ်ပိုင် ပရိုဖိုင် ပုံ (avatar) တင်ခြင်း — ပုံဖိုင်သာ လက်ခံသည်


// မိမိကိုယ်ပိုင် ပရိုဖိုင် ပုံ (avatar) ဖျက်ခြင်း — users.avatar ကို ရှင်းပြီး ဖိုင်ကို ဖျက်သည် (best-effort)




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

export default router;

// shared ကို မှီသည့် module များ အတွက် import များ ပြန် export
export { DEVICE_COOKIE, DEVICE_REMEMBER_DAYS, DEVICE_REMEMBER_MS, LOCKED_CODE, QRCode, Router, UPLOAD_DIR, authError, bcrypt, captchaEnabled, captchaSiteKey, clearCsrfCookie, clearSessionCookie, consumeBackupCode, crypto, escapeHtml, findDeviceToken, findUserByIdentifier, fs, genHashedBackupCodes, genSecret, getEffectivePermissions, getSecret, getSetting, getSmtpConfig, getTokenFromReq, getWebhookSecret, hashDeviceToken, imageToDbPayload, isPrimaryAdmin, isSecureReq, isSmsEnabled, isTelegramEnabled, isTelegramOtpEnabled, isTrustedRequestIp, jwt, logActivity, logSecurityEvent, newDeviceToken, normalizeMyanmarPhone, otpSkipExplanation, otpSkipReason, otpauthUri, parseCookies, passwordPaddingFix, path, q1, query, rateLimit, requireAuth, revokeUserSessions, rotateCsrf, saveDeviceToken, sendMail, sendOtpSms, setSessionCookie, setZipPassword, signToken, tgSendOtp, trackFailures, upload, verifyCaptcha, verifyTotp, verifyUploadContent, verifyUploadSize };
