import { Router } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { query, q1 } from '../db.js';
import { getSetting } from '../lib/settings.js';
import { requireAuth, signToken, getTokenFromReq, getSecret, revokeUserSessions } from '../middleware/auth.js';
import { setSessionCookie, clearSessionCookie, clearCsrfCookie, isSecureReq } from '../lib/cookies.js';
import { rotateCsrf } from '../middleware/csrf.js';
import { getEffectivePermissions } from '../lib/permissions.js';
import { logActivity, logSecurityEvent } from '../lib/audit.js';
import { isPrimaryAdmin, setZipPassword } from '../lib/zipPassword.js';
import { getSmtpConfig, sendMail, escapeHtml } from '../lib/mail.js';
import { upload, UPLOAD_DIR, imageToDbPayload, verifyUploadContent, verifyUploadSize } from '../middleware/upload.js';
import { rateLimit, trackFailures } from '../lib/rateLimit.js';
import { normalizeIdentifier, findUserByIdentifier, passwordPaddingFix } from '../lib/loginIdentity.js';
import QRCode from 'qrcode';
import {
  genSecret, verifyTotp, otpauthUri, genHashedBackupCodes, consumeBackupCode,
} from '../lib/totp.js';
// isTelegramEnabled — "bot ချိတ်ဆက်ပြီးပြီလား" (link/status) · isTelegramOtpEnabled — "OTP လမ်းကြောင်း ဖွင့်ထားလား"
// (API Keys tab မှ tick)။ နှစ်ခုလုံး လိုသည် — တစ်ခုသာ import လုပ်မိလျှင် အသုံးပြုနေသည့် နေရာများ crash ဖြစ်သည် (2026-09-29)
import { isTelegramEnabled, isTelegramOtpEnabled, sendOtp as tgSendOtp, getWebhookSecret } from '../lib/telegram.js';
import { isSmsEnabled, sendOtpSms, normalizeMyanmarPhone } from '../lib/sms.js';
// 🔐 M-11 — register CAPTCHA (Cloudflare Turnstile) — bot account mass-creation ကာကွယ်
import { verifyCaptcha, captchaEnabled, captchaSiteKey } from '../lib/captcha.js';
import {
  DEVICE_COOKIE, DEVICE_REMEMBER_MS, DEVICE_REMEMBER_DAYS,
  newDeviceToken, hashDeviceToken, saveDeviceToken, findDeviceToken,
} from '../lib/deviceTokens.js';
import { parseCookies } from '../lib/cookies.js';
// 🔐 Login OTP ကို မေးသင့်/မမေးသင့် ဆုံးဖြတ်ချက် — single source of truth (admin audit နှင့် အတူတူ)
import { otpSkipReason, otpSkipExplanation } from '../lib/otpChannels.js';
// 🛡️ Trusted-IP fallback — OTP ပို့မှု fail အခါ ယုံကြည်ရိုင်းသော network ကနေ password နဲ့ ဝင်ခွင့်ပြု
import { isTrustedRequestIp } from '../lib/trustedLoginIps.js';
// 🌐 error `code` → မြန်မာ မူရင်း စာသား (client က code ဖြင့် en/zh ဘာသာပြန် — lib/authErrors.js)
import { authError, LOCKED_CODE } from '../lib/authErrors.js';

const router = Router();

// Login identifier — username · email · phone ဘယ်တစ်ခုမဆို (normalize လုပ်ပြီး အတူတူ သုံးသည်)
// implementation → lib/loginIdentity.js (DB မလိုဘဲ unit-test လုပ်နိုင်ရန် ခွဲထားသည်)
export { normalizeIdentifier };

// ---------------- လုံခြုံရေး: brute-force ကာကွယ်မှု ----------------
// IP တစ်ခုမှ username အမျိုးမျိုး စမ်းနေတာကို ကန့်သတ်
const loginIpLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: 'login-ip', code: 'login_locked' });
// username+IP တွဲအတွက် စကားဝှက်မှား ကြိုးစားမှု ၅ ကြိမ် → ၁၅ မိနစ် lock
const loginFailTracker = trackFailures({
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
const otpFailTracker = trackFailures({
  windowMs: 15 * 60 * 1000,
  maxFailures: 5,
  keyFn: (req) => `otp:${req.ip || req.socket?.remoteAddress || '?'}:${String(req.body?.username || '').trim().toLowerCase()}`,
  code: 'otp_locked',
});
// forgot-password — email ကို spam မပို့ရအောင် IP အလိုက် ကန့်သတ်
const forgotLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, keyPrefix: 'forgot', code: 'forgot_rate_limited' });
// reset link တိုက်စစ်မှု (POST /reset-password) — token 256-bit မို့ brute-force မဖြစ်နိုင်သော်လည်း
// (audit L-table note) ဖမ်းဆီးထားသော/ကူးထားသော link ဖြင့် အစမ်းသပ် probing ကို ကန့်သတ်သည် (၁ နာရီ/၁၀ · per-IP)
const resetPwLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, keyPrefix: 'reset-pw', code: 'reset_locked' });
// OTP resend — 30 စက္ကန့်တစ်ခါသာ ပြန်ပို့ခွင့် (SMS/email cost ကာကွယ် + spam မဖြစ်စေရန်)
const resendOtpLimit = rateLimit({ windowMs: 30 * 1000, max: 1, keyPrefix: 'resend-otp', code: 'otp_rate_limited' });

// 🔐 Telegram webhook — Telegram မှ update များကို လက်ခံရန် (C-2 fix — secret_token စစ်ပြီး
// rate-limit ထည့်ထား — attacker မှ အတု update ပို့၍ မရတော့)
const telegramWebhookLimit = rateLimit({ windowMs: 60 * 1000, max: 30, keyPrefix: 'tg-webhook', code: 'rate_limited' });

// timing-safe string နှိုင်းယှဉ်မှု (header secret ကို brute-force မလုပ်နိုင်ရန်)
function safeEqual(a, b) {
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
function otpDeliveryError(e, channel) {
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
async function completeLogin(req, res, user, extra = {}) {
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
async function sendNewOtp(user, req, prefer = null) {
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
async function otpChannelList(user, preferred) {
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
function genOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

// 🔐 OTP code တစ်ခုအတွက် အများဆုံး မှားယွင်း ကြိုးစားခွင့် — ကျော်လျှင် ကုဒ် ပျက်သွားသည် (ပြန်ပို့မှ ရ)
// ယခင် lock သည် IP+username အပေါ် သာ မူတည်သဖြင့် IP များစွာ/username များစွာ ဖြင့် ဖြန့်တိုက်လျှင်
// code တစ်ခုကို ကြိုးစားခွင့် ကန့်သတ်ချက် မ ရှိခဲ့ပါ — ဤ helper က ထို ကွက်လပ်ကို ဖြည့်သည်။
const OTP_MAX_ATTEMPTS = 3;
/**
 * 🔑 client UI က “ကျန် ကြိုးစားခွင့် ၃/၃” ကို ကြိုတင် ပြနိုင်ရန် — code အသစ် ထုတ်တိုင်း budget ကို ပြန်ပို့သည်
 * (`verify-otp` ၏ error response တွင် ပါသည့် `otp_attempts_left` နှင့် တူညီသော စကေး)
 */
function otpAttemptBudget() {
  return { otp_attempts_left: OTP_MAX_ATTEMPTS, otp_max_attempts: OTP_MAX_ATTEMPTS };
}

/**
 * ကုဒ် မရှိ/သက်တမ်းကုန်/၃ ကြိမ် ပြည့် — client က “ကုဒ် ပြန်ပို့” ကို ချက်ချင်း နှိပ်နိုင်ရန် (`code_reset`)
 */
function codeResetResponse(res, code) {
  // code — client က ဘာသာပြန်ပြရန် (otp_expired / otp_attempts_reset)
  return res.status(401).json(authError(code, { code_reset: true, otp_attempts_left: 0 }));
}

/**
 * မှားသည့် code တစ်ကြိမ် မှတ် → { left, reset } · reset=true လျှင် ကုဒ်ကို ဖျက်ပြီး attempts ပြန်သုည (ကုဒ်အသစ် အတွက်)။
 * · **atomic** — အရေအတွက်ကို DB ထဲမှာတင် တွက်သည်။ JS ထဲတွင် `user.otp_attempts + 1` လုပ်လျှင်
 *   တစ်ပြိုင်နက် ပို့သည့် ကြိုးစားမှုများက တူညီသော တန်ဖိုးကို ရေးသဖြင့် ၃ ကြိမ် ပြည့်ရန် ၃ ဆ ပိုလိုသည် (limit ကျော်နိုင်)။
 * · `AND otp_code = $2` — ရှာဖွေခဲ့သည့် ကုဒ် ပြိုင်တိုက် resend ကြောင့် ပြောင်းသွားလျှင် ကုဒ်အသစ်ကို မ ဖျက်ရ။
 */
async function countWrongOtpCode(user) {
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
function devOtpEcho(code) {
  if (process.env.OTP_DEV_ECHO !== '1') return {};
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') return {};
  return { dev_code: code };
}

// failure တစ်ကြိမ် မှတ်ပြီး — UI အတွက် ကျန်ကြိုးစားခွင့် (သို့) lock စောင့်ချိန် ပါသော response ပြန်
async function failResponse(req, res, tracker, code, extra = {}) {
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

router.post('/login', loginIpLimit, loginFailTracker, async (req, res) => {
  const { username, password } = req.body || {};
  // 🌐 မြန်မာ မူရင်း + `code` — client က code ဖြင့် ဘာသာပြန် (en/zh) ပြသည်
  if (!username || !password) return res.status(400).json(authError('login_fields_required'));
  // Identifier lookup — username · email · phone ဘယ်တစ်ခုမဆို ဝင်နိုင်သည်
  // ⚠️ အစီအစဉ် တိကျစွာ: exact username → email → phone → case-insensitive username
  //    (OR + LIMIT 1 တစ်ခုတည်းဖြင့် ဆိုလျှင် identifier တူညီသည့် အကောင့် ၂ ခု ရှိပါက မှားသည့် row ရောက်နိုင်)
  const { user, matched } = await findUserByIdentifier(q1, username);
  if (!user) { await loginFailTracker.noteFailure(req); logSecurityEvent(req, 'login_fail', { reason: 'unknown_user' }); return failResponse(req, res, loginFailTracker, 'login_invalid'); }
  // 🔐 M-6 — inactive account ကိုပါ generic message သာ ပြန်သည် (user enumeration ကာကွယ်ရန် —
  //  အသေးစိတ် 'အကောင့် ပိတ်ထားပါသည်' message ဖြင့် ထို username ရှိကြောင်း ပြောင်းပြနေသည်)။
  //  password ကိုလည်း စစ်သည် — timing အနေနှင့် အောက်က valid-user path နှင့် အနီးစပ်ညီစေရန်
  //  (server log တွင် inactive rejection ကို ခွဲမှတ်သည် — စီမံခန့်ခွဲသူ စစ်ရန်)
  if (!user.active) {
    await loginFailTracker.noteFailure(req);
    await bcrypt.compare(password, user.password_hash).catch(() => false); // timing normalization
    console.warn(`[auth] login attempt on INACTIVE account: ${user.username}`);
    // 🔐 M-10 — inactive-account login attempt ကို security log တွင် မှတ်သည် (client response မှာ generic သာ)
    logSecurityEvent(req, 'login_inactive', { reason: 'inactive_account', identifier: user.username });
    return failResponse(req, res, loginFailTracker, 'login_invalid');
  }
  let ok = await bcrypt.compare(password, user.password_hash);
  // 🔐 စကားဝှက် အစ/အဆုံးတွင် space · ZWSP · NBSP (copy/paste မှ ပါလာတတ်သည်) ရှိလျှင်
  //    bcrypt က byte တိတိ နှိုင်းသဖြင့် မှန်သည့် စကားဝှက် ပင် “မမှန်” ဖြစ်သည်။
  //    ဖယ်ထားသည့် ဗားရှင်း ကိုက်လျှင် **ဝင်ခွင့် ပေးသည်** (အသုံးပြုသူ ပြဿနာ ချက်ချင်း ပြေရမည်) —
  //    သို့သော် `password_padded: true` ဖြင့် client ကို အသိပေးသဖြင့် ဝင်ပြီးချိန်တွင်
  //    “space ပါနေသည် — ပြန်သတ်မှတ်ပါ” သတိပေးချက် ပြသည် (လုံခြုံရေး မ ထိခိုက်စေရ — စိတ်ကူးဖြင့် မ ရိုက်နိုင်သော
  //    ဗားရှင်း ကိုယ်တိုင် bcrypt ဖြင့် ကိုက်မှသာ ဝင်ခွင့် ရသည်)။
  let paddedLogin = false;
  if (!ok) {
    const unpadded = passwordPaddingFix(password);
    if (unpadded && (await bcrypt.compare(unpadded, user.password_hash))) {
      ok = true;
      paddedLogin = true;
      logSecurityEvent(req, 'login_padded_password', { reason: 'password_edge_padding', role: user.role || '', matched: matched || '' });
    }
    await loginFailTracker.noteFailure(req);
    logSecurityEvent(req, 'login_fail', { reason: 'bad_password' });
    return failResponse(req, res, loginFailTracker, 'login_invalid');
  }
  loginFailTracker.clearFailures(req);
  // client က ဝင်ပြီးချိန်တွင် “space ပါနေသည်” သတိပေးချက် ပြရန် — success / OTP နှစ်လမ်းလုံးတွင် ပါသည်
  const pwFlag = paddedLogin ? { password_padded: true } : {};

  // Login OTP/2FA — ဆက်တင်တွင် ဖွင့်ထားလျှင် code ထည့်ရန် (email OTP သို့မဟုတ် Authenticator App)
  // (agent/customer အကောင့်များ — OTP မမေးပါ · otpAppliesToUser ကြည့်ပါ)
  const otpEnabled = (await getSetting('otp_enabled')) === '1';
  const otpSkip = otpEnabled ? await otpSkipReason(user) : null;
  if (otpEnabled && !otpSkip) {
    // 🔖 Remember Device — အရင် verify-otp မှာ "ကိရိယာ မှတ်မည်" နှိပ်ထားပါက ကိရိယာ token မှန်လျှင် OTP ကျော်
    const devTok = parseCookies(req.headers.cookie || '')[DEVICE_COOKIE];
    if (devTok && (await findDeviceToken(hashDeviceToken(devTok))) === user.id) {
      await q1('UPDATE users SET last_login = now() WHERE id = $1', [user.id]);
      await logActivity({ id: user.id, username: user.username }, 'login', 'user', user.id, { via: 'remembered_device' });
      const permissions2 = await getEffectivePermissions(user.id);
      const token2 = signToken(user);
      const payload2 = jwt.decode(token2);
      await q1(
        `INSERT INTO user_sessions (user_id, token_jti, user_agent, ip) VALUES ($1,$2,$3,$4)`,
        [user.id, payload2.jti, req.headers['user-agent'] || '', req.ip || req.socket?.remoteAddress || '']
      );
      setSessionCookie(res, req, token2);
      rotateCsrf(res, req);
      return res.json({ user: { ...(await safeUser(user)), permissions: permissions2 }, remembered_device: true, ...pwFlag });
    }
    // Authenticator (TOTP) ဖွင့်ထားသူ — email မလို၊ ဖုန်းထဲက App code ဖြင့် ဝင်သည်
    if (user.otp_method === 'authenticator' && user.totp_enabled && user.totp_secret) {
      return res.json({ otp_required: true, method: 'authenticator', username: user.username, ...pwFlag });
    }
    // Telegram OTP — Telegram Bot ဖြင့် code ပို့သည် · 🔧 API Keys tab (Telegram card) မှ otp_method_enabled ဖြင့် ဖွင့်/ပိတ်
    if (user.otp_method === 'telegram' && user.telegram_chat_id && (await isTelegramOtpEnabled())) {
      const code = genOtp();
      await q1("UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0, otp_last_channel = 'telegram' WHERE id = $2", [code, user.id]);
      const companyName = (await getSetting('company_name')) || '';
      const sent = await tgSendOtp(user.telegram_chat_id, code, companyName);
      if (!sent) return res.status(400).json(authError('otp_send_failed', { detail: 'telegram' }));
      // 🔄 Telegram မရလျှင် အခြား ချိတ်ထားသည့် channel (email/SMS/authenticator) သို့ ပြောင်းနိုင်ရန်
      return res.json({ otp_required: true, method: 'telegram', username: user.username, alt_methods: await otpChannelList(user, 'telegram'), ...otpAttemptBudget(), ...pwFlag });
    }
    // SMS default + Email OTP — sendNewOtp() helper သုံးသည် (resend-otp နှင့် တစ်ပြေးညီ ဖြစ်စေရန်)
    const sent = await sendNewOtp(user, req);
    if (!sent.ok) {
      // 🛡️ Trusted-IP fallback — OTP ပို့ရန် မဖြစ်သော်လည်း (Gmail App Password မှန်မမှန် · SMS credit ကုန်) Admin သတ်မှတ်ထားသော
      //    ယုံကြည်ရိုင်းသော network ကနေသာ password ဖြင့် ဝင်ခွင့်ပြုသည် — အခြား IP ကနေသေးဆိုလျှင် မဟုတ် (dead-end မဖြစ်စေရ)
      const trusted = await isTrustedRequestIp(req);
      logSecurityEvent(req, trusted ? 'login_otp_bypass_trusted_ip' : 'login_otp_delivery_failed', {
        reason: trusted ? 'trusted_ip_fallback' : 'delivery_failed',
        channel: sent.channel || '', role: user.role || '',
        ip: req.ip || req.socket?.remoteAddress || '',
      });
      if (!trusted) return res.status(400).json({ ...authError('otp_send_failed'), detail: sent.error });
      // ↓ trusted IP — password ဖြင့် ဆက်လက်သွားပါမည် (OTP မမေးဘဲ session ပေး)
      return completeLogin(req, res, user, { otp_bypassed: true, otp_bypass_reason: 'trusted_ip', ...pwFlag });
    }
    // ရွေးနိုင်သော OTP channels (SMS ⇄ Email switch UI အတွက်) — SMS default account များသာ
    const alt = await otpChannelList(user, sent.method);
    return res.json({ otp_required: true, method: sent.method, username: user.username, alt_methods: alt, ...otpAttemptBudget(), ...devOtpEcho(sent.code), ...pwFlag });
  } else if (otpEnabled) {
    // 🛡️ Strict mode (2026-10-04 — user ဆိုချက်) — OTP ဖွင့်ထားသောအခါ **code ပို့မှသာသောလမ်း** ဖြင့်သာ ဝင်ခွင့်ပေးပါမည်။
    //   · role:agent / role:customer — website အကောင့်များ → role အရ ကျော် (password ဖြင့်သာ ဝင်သည်)။
    //     ⚠️ agent/customer အကောင့်တိုင်းအတွက် OTP မမေးခြင်းသည် စနစ်၏ ရည်ရွယ်ချက် (OTP_EXEMPT_ROLES) —
    //       ဤအခြေအနေကို ပြောင်းလဲလိုပါက otpChannels.js ရှိ OTP_EXEMPT_ROLES ကို လျော့ရိုထားရမည်။
    //   · no_delivery_channel (staff/admin/manager/viewer) — code မပို့နိုင်သဖြင့် **ဝင်ခွင့် မပေး** (403)။
    //     ယခင် password ဖြင့်သာ ဝင်ခွင့်ပြုခြင်း (login_otp_skipped) ကို လုံးဝ ပျက်ပစ်ထားပါသည်။
    if (otpSkip === 'no_delivery_channel') {
      logSecurityEvent(req, 'login_otp_blocked', {
        reason: otpSkip, role: user.role || '', otp_method: user.otp_method || '',
        has_email: Boolean(user.email), has_phone: Boolean(user.phone),
        ip: req.ip || req.socket?.remoteAddress || '',
      });
      return res.status(403).json({
        error: otpSkipExplanation('no_delivery_channel'),
        code: 'otp_no_channel',
        otp_skipped_reason: 'no_delivery_channel',
      });
    }
    logSecurityEvent(req, 'login_otp_skipped', {
      reason: otpSkip, role: user.role || '', otp_method: user.otp_method || '',
      has_email: Boolean(user.email), has_phone: Boolean(user.phone),
    });
  }

  // otp_skipped_reason — OTP မမေးခဲ့သော အကြောင်းရင်း (client/tool များ သိရှိစေရန် · ပုံမှန် login တွင် မပါ)
  return completeLogin(req, res, user, otpSkip
    ? { otp_skipped_reason: otpSkip, otp_skipped_note: otpSkipExplanation(otpSkip), ...pwFlag }
    : { ...pwFlag });
});

// OTP code အတည်ပြု → token ထုတ်ပေး (email OTP / Authenticator TOTP / backup code)
router.post('/verify-otp', otpFailTracker, async (req, res) => {
  const { username, code, remember, method } = req.body || {};
  if (!username || !code) return res.status(400).json(authError('otp_fields_required'));
  // 🔑 login ကဲ့သို့ **username · email · ဖုန်း** ဘယ်တစ်ခုဖြင့် မဆို ရှာသည် (space ပါလျှင်လည်း ရှာ)
  // ⚠️ ယခင် `username` column အတိအကျသာ ရှာသဖြင့် **email ဖြင့် login ဝင်သူ** သည် OTP screen တွင်
  //    မှန်ကန်သော code ထည့်လျှင်ပင် “Code မမှန်” ရခဲ့သည် (user မ တွေ့ → attempts မတိုး · ကုဒ် မ ပျက်)
  const { user } = await findUserByIdentifier(q1, username);
  if (!user) { await otpFailTracker.noteFailure(req); return failResponse(req, res, otpFailTracker, 'otp_invalid'); }

  // 📱 Authenticator — code ကို စက်ကိုယ်တိုင် ၃၀ စက္ကန့်တစ်ခါ ပြောင်းသဖြင့် per-code limit မ သက်ဆိုင်ပါ
  // 🔐 Authenticator — otp_method မဟုတ်ဘဲ switch (login screen တွင် Authenticator ရွေးထားသူ) ဖြင့်လည်း လက်ခံသည်
  const usesTotp = !!user.totp_enabled && !!user.totp_secret
    && (method === 'authenticator' || user.otp_method === 'authenticator');
  // email · SMS · Telegram အားလုံး တူညီသော စစ်ဆေးမှု — ကုဒ် ရှိ · သက်တမ်း မ ကုန် · တူ
  const codeLive = !!user.otp_code && !!user.otp_code_expires && new Date(user.otp_code_expires) >= new Date();
  let valid = false;
  if (usesTotp) {
    if (verifyTotp(user.totp_secret, code)) {
      valid = true;
    } else {
      // backup code — ဖုန်းမရှိလျှင်
      const used = consumeBackupCode(user.totp_backup_codes, code);
      if (used.ok) {
        valid = true;
        await q1('UPDATE users SET totp_backup_codes = $1 WHERE id = $2', [used.remaining, user.id]);
        await logActivity({ id: user.id, username: user.username }, 'login_otp_backup', 'user', user.id);
      }
    }
  } else if (codeLive && String(user.otp_code) === String(code).trim()) {
    valid = true;
  }

  if (!valid) {
    otpFailTracker.noteFailure(req);
    if (usesTotp) return failResponse(req, res, otpFailTracker, 'otp_invalid');
    // ကုဒ် မရှိ/သက်တမ်းကုန်ပြီ — ခန့်မှန်းစရာ ကုဒ် မ ရှိသဖြင့် ကြိုးစားမှု မ ရေတွက်ရ၊ “ပြန်ပို့” ရုံသာ လိုသည်
    if (!codeLive) return codeResetResponse(res, 'otp_expired');
    const attempt = await countWrongOtpCode(user);
    if (!attempt.reset) {
      return failResponse(req, res, otpFailTracker, 'otp_invalid', { otp_attempts_left: attempt.left });
    }
    // 📝 ၃ ကြိမ် ပြည့် → security event + activity log (admin က “ဘာကြောင့် ကုဒ် မ ရတော့” ကို စစ်နိုင်ရန်)
    logSecurityEvent(req, 'otp_code_reset', {
      reason: 'per_code_attempt_limit',
      username: user.username,
      user_id: user.id,
      method: user.otp_method || 'email',
      attempts: OTP_MAX_ATTEMPTS,
    });
    await logActivity({ id: user.id, username: user.username }, 'login_otp_code_reset', 'user', user.id, {
      reason: 'per_code_attempt_limit',
      method: user.otp_method || 'email',
      attempts: OTP_MAX_ATTEMPTS,
    });
    return codeResetResponse(res, 'otp_attempts_reset');
  }
  otpFailTracker.clearFailures(req);
  // 📱 အဆင့် ၄ — OTP ကို SMS (ဖုန်း) ဖြင့် ပို့ပြီး အတည်ပြုမှု အောင်လျှင် — ဖုန်း အတည်ပြုပြီးကြောင်း အမှတ်သည်
  // (otp_last_channel — sendNewOtp / register-OTP / resend မှ မှတ်ထားသည် — 'sms' | 'email' | 'telegram' | '')
  await q1(
    `UPDATE users SET otp_code = NULL, otp_code_expires = NULL, otp_attempts = 0, last_login = now(),
       phone_verified_at = CASE WHEN otp_last_channel = 'sms' AND phone <> '' THEN now() ELSE phone_verified_at END
     WHERE id = $1`,
    [user.id]
  );
  await logActivity({ id: user.id, username: user.username }, 'login_otp', 'user', user.id);
  const permissions = await getEffectivePermissions(user.id);
  // session row ထည့်သည် (My Devices တွင် ပေါ်ရန်) — token ၏ jti နှင့် ကိုက်ညီ
  const token = signToken(user);
  const payload = jwt.decode(token);
  await q1(
    `INSERT INTO user_sessions (user_id, token_jti, user_agent, ip) VALUES ($1,$2,$3,$4)`,
    [user.id, payload.jti, req.headers['user-agent'] || '', req.ip || req.socket?.remoteAddress || '']
  );
  // httpOnly session cookie ထားပေးသည် (login ကဲ့သို့) — token ကို body ထဲ မထည့်တော့ပါ
  setSessionCookie(res, req, token);
  rotateCsrf(res, req);
  // 🔖 Remember Device — checkbox အဖွင့်ဆို 30 ရက် device token ထုတ်ပြီး httpOnly cookie ချထားသည်
  // (နောက် login များတွင် ဤကိရိယာအတွက် OTP မမေးတော့ပါ — password တစ်ခါတည်းနဲ့ ဝင်ရသည်)
  let remembered = false;
  if (remember) {
    try {
      const raw = newDeviceToken();
      await saveDeviceToken(user.id, hashDeviceToken(raw), req.headers['user-agent'], req.ip || req.socket?.remoteAddress || '', DEVICE_REMEMBER_DAYS);
      res.cookie(DEVICE_COOKIE, raw, { path: '/', sameSite: 'lax', secure: isSecureReq(req), httpOnly: true, maxAge: DEVICE_REMEMBER_MS });
      remembered = true;
    } catch (e) { console.error('device token save failed:', e.message); }
  }
  res.json({ user: { ...(await safeUser(user)), permissions }, remembered_device: remembered });
});

// 🔄 OTP code ပြန်ပို့ / channel ရွေးပြန်ပို့ (SMS ⇄ Email switch) — 30 စက္ကန့်တစ်ခါ ခွင့်ပြုသည်
// login OTP နှင့် register OTP နှစ်မျိုးလုံး အလုပ်လုပ်သည် (username သာ လိုသည် — password မလို)
// method မပါ — login အရင်အအတိုင်း (SMS fail → email ကျဆင်း) · method='sms'|'email' —
// user ရွေးထားသော channel သာ ပို့သည် (switch) — မရလျှင် error ပြန်သည် (တိတ်တိတ် မကျဆင်း)
router.post('/resend-otp', resendOtpLimit, async (req, res) => {
  const { username, method } = req.body || {};
  if (!username) return res.status(400).json(authError('username_required'));
  // 🔄 channel switch — email · sms · telegram · authenticator (အကောင့်တွင် ချိတ်ထားသည့် ဟာသာ)
  const prefer = ['sms', 'email', 'telegram', 'authenticator'].includes(method) ? method : null;
  // verify-otp နှင့် အတူတူ ရှာသည် — username · email · ဖုန်း ဘယ်တစ်ခုဖြင့် မဆို
  // (username အတိအကျသာ ရှာလျှင် email ဖြင့် ဝင်သူ၏ “ကုဒ် ပြန်ပို့” သည် တိတ်တိတ် ဘာမှ မ လုပ်ဘဲ ok သာ ပြန်)
  const { user } = await findUserByIdentifier(q1, username);
  // user မရှိလျှင်လည်း "ပို့ပြီးပါပြီ" သာ ပြန်သည် (OTP verify ကို ရိုက်ကြည့်နေသူ — user enumeration ကာကွယ်ရန်
  // မှန်ကန်သော အကောင့် မဟုတ်ကြောင်း မပေါက်စေရ) · rate limit (30s) က spam ကို ကာကွယ်ပြီးသား
  if (!user) return res.json({ ok: true, method: prefer || 'email' });
  // အကောင့် ပိတ်ထားလျှင် ပို့မည်မဟုတ် — အလားတူ မပေါက်စေရန် generic ok ပြန်သည်
  if (!user.active) return res.json({ ok: true, method: prefer || 'email' });
  const sent = await sendNewOtp(user, req, prefer);
  if (!sent.ok) return res.status(400).json({ error: sent.error });
  // authenticator ဆိုလျှင် code အသစ် မထုတ်ဘဲ ok သာ ပြန်သည် (client က method အသစ် ပြလိမ့်မည်)
  return res.json({ ok: true, method: sent.method, ...otpAttemptBudget(), ...devOtpEcho(sent.code) });
});

// 🏪 ပြင်ပ အကျိုးဆောင်/ကုမ္ပဏီ/အေဂျင်စီများ ကိုယ်တိုင် စာရင်းဖွင့်နိုင်သည် (role='agent') —
// Admin ခွင့်ပြုချက် မလို · စာရင်းတင်ခြင်း အခမဲ့ · အောင်သည်နှင့် အလိုအလျောက် ဝင်ပြီးသား (auto-login)
const registerLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, keyPrefix: 'register', code: 'rate_limited' });

// 🔐 M-11 — Turnstile site key (public — browser widget render လုပ်ရန်) · ပိတ်ထားလျှင် enabled:false
router.get('/captcha-config', (req, res) => {
  res.json({ enabled: captchaEnabled(), siteKey: captchaSiteKey() });
});

router.post('/register', registerLimit, async (req, res) => {
  // 🔐 M-11 — CAPTCHA gate — TURNSTILE_SITE_KEY/TURNSTILE_SECRET_KEY ချိတ်ထားမှ စစ်သည်
  // (မချိတ်ရသေးလျှင် ပိတ် — backward compatible) · bot က token မပါ/မမှန် ပို့လျှင် 400
  const captcha = await verifyCaptcha(req.body?.['cf-turnstile-response'], req.ip);
  if (!captcha.ok) {
    logSecurityEvent(req, 'captcha_fail', { route: 'register', reason: captcha.reason });
    return res.status(400).json({
      error: 'လူဖြစ်ကြောင်း အတည်ပြုမှု (CAPTCHA) မအောင်မြင်ပါ — စာမျက်နှာကို ပြန်ဖွင့်ပြီး ထပ်စမ်းပါ',
      captcha_failed: true,
    });
  }
  const { full_name, email, phone, password, agency_name, account_type } = req.body || {};
  // account_type — 'agent' (default, ယခင် အပြုအမူ) | 'customer' (public website ဝယ်သူ/ငှားသူ)
  const isCustomer = account_type === 'customer';
  if (!full_name || !String(full_name).trim()) return res.status(400).json({ error: 'အမည် ထည့်ပါ' });
  // 📱 အဆင့် ၄ — ကုမ္ပဏီ/အကျိုးဆောင် (agent) အကောင့်တွင် **Email နှင့် ဖုန်းနံပါတ် နှစ်ခုလုံး** လိုသည်
  // (2026-09-29 — owner သတ်မှတ်ချက်: email = OTP/အကောင့်ဝင်ရန် · ဖုန်း = ဆက်သွယ်ရန်)
  // (customer flow ယခင်အတိုင်း — email (သို့) ဖုန်း တစ်ခု ရရန် · ပေးလျှင် normalize + dup check သာ)
  const mail = String(email || '').trim().toLowerCase();
  if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return res.status(400).json({ error: 'Email မှန်ကန်စွာ ထည့်ပါ', field: 'email' });
  if (!isCustomer && !mail) {
    return res.status(400).json({
      error: 'Email ထည့်ပါ — ကုမ္ပဏီ/အကျိုးဆောင် အကောင့်အတွက် Email နှင့် ဖုန်းနံပါတ် နှစ်ခုလုံး လိုအပ်သည်',
      field: 'email',
    });
  }
  if (!isCustomer && (!phone || !String(phone).trim())) return res.status(400).json({ error: 'ဖုန်းနံပါတ် ထည့်ပါ', field: 'phone' });
  if (!password || password.length < 8) return res.status(400).json({ error: 'စကားဝှက် အနည်းဆုံး 8 လုံး ထည့်ပါ' });
  const phoneRaw = String(phone || '').trim();
  const phoneNorm = phoneRaw ? normalizeMyanmarPhone(phoneRaw) : '';
  if (phoneRaw && !phoneNorm) return res.status(400).json({ error: 'ဖုန်းနံပါတ် မှန်ကန်စွာ ထည့်ပါ — 09xxxxxxxxx သို့မဟုတ် +959xxxxxxxxx' });
  // 📱 Customer — email (သို့) ဖုန်းနံပါတ် — တစ်ခု ရှိရမည် (ဖုန်းသီးသန့် အကောင့် ခွင့်ပြု — username ကို ဖုန်းမှ ဖန်တီး)
  if (isCustomer && !mail && !phoneNorm) return res.status(400).json({ error: 'Email (သို့) ဖုန်းနံပါတ် — တစ်ခုစောင့် ထည့်ပါ' });
  // username — email ရှိလျှင် email (ယခင် အပြုအမူ) · မရှိလျှင် ဖုန်းနံပါတ်မှ ဖန်တီး (u09xxxxxxxxx)
  const usernameBase = mail || `u${phoneNorm}`;
  // dup check — username/email + ဖုန်းနံပါတ် + email ကိုယ်တိုင်
  // (email UNIQUE — username နှင့် မတူသော ရှေးဟောင်း username (ဥပမာ owncardtest_*) ရှိသည့်
  //  အကောင့်များနှင့်ပါ ထပ်မကျစေရန် email ကိုပါ သီးခြား စစ်သည်)
  const dup = await q1(
    `SELECT id FROM users WHERE LOWER(username) = $1 OR phone = $2 OR (email <> '' AND LOWER(email) = $3)`,
    [usernameBase.toLowerCase(), phoneNorm || '—none—', mail.toLowerCase()]
  );
  if (dup) return res.status(409).json({ error: 'ဤ ဖုန်းနံပါတ် (သို့) email ဖြင့် အကောင့် ရှိပြီးသားပါ — login လုပ်ပါ (သို့) အကောင့်များစွာ ဖွင့်ထားလျှင် Portal အကောင့်များ မှ Merge လုပ်ပါ' });
  // username collision (u09... ပုံစံ ရှိပြီးသား) — numeric suffix ထည့်သည်
  let username = usernameBase;
  let nSuffix = 0;
  while (await q1('SELECT id FROM users WHERE LOWER(username) = $1', [username.toLowerCase()])) {
    nSuffix++;
    username = `${usernameBase}${nSuffix}`;
    if (nSuffix > 50) return res.status(409).json({ error: 'Username ဖန်တီး၍မရပါ — နောက်တစ်ခါ ပြန်ကြိုးစားပါ' });
  }
  // 📱 Register OTP — Agent/Customer **၂ မျိုးလုံး** (register_otp_enabled ဖွင့်ထားလျှင်) အတွက်
  // channel အရင် စစ်သည် (အကောင့် မဖန်တီးမီ)။ ⚠️ fail-closed: SMS/Email channel မရှိလျှင် အကောင့် မဖွင့်ပေးတော့ပါ —
  // ယခင် အပြုအမူက OTP ကို တိတ်တဆိတ် ကျော်၍ auto-login ဖြစ်စေသည် (Admin ဖွင့်ထားသော လုံခြုံရေး ပျက်သည်)။
  // 🧹 code ပို့၍မရသော အခြေအနေများတွင် ဖန်တီးထားသော အကောင့်ကို **ဖျက်**သည် — active=false အဖြစ် ကျန်ခဲ့လျှင်
  // ထို email/ဖုန်းဖြင့် ပြန်ကြိုးစားတိုင်း 409 ("အကောင့် ရှိပြီးသားပါ") ဖြစ်၍ လုံးဝ ပြန်မလုပ်နိုင်တော့ပါ (dead-end)။
  const registerOtpOn = (await getSetting('register_otp_enabled')) === '1';
  const devMail = process.env.MAIL_DEV_CONSOLE === '1';
  const mailCfg = devMail ? { kind: 'dev' } : await getSmtpConfig();
  const canSms = !!(phoneNorm && (await isSmsEnabled()));
  const canMail = !!(mail && mailCfg);
  const acctLabel = isCustomer ? 'ဝယ်ယူသူ အကောင့်' : 'အကျိုးဆောင် အကောင့်';
  if (registerOtpOn && !canSms && !canMail) {
    logSecurityEvent(req, 'register_blocked_no_otp_channel', {
      account_type: isCustomer ? 'customer' : 'agent', sms_ready: canSms, mail_ready: Boolean(mailCfg),
    });
    // Email လမ်း ဖွင့်ထားပြီး registrant က email မထည့်ထားလျှင် — Email ထည့်ရုံဖြင့် ရနိုင်သည်
    // (SMS မချိတ်ထားသော site တွင် ဖုန်းသီးသန့် အကောင့်ဖွင့်သူများ dead-end မဖြစ်စေရ)
    if (mailCfg && !mail) {
      return res.status(400).json({
        error: 'အတည်ပြုကုဒ် ပို့ရန် Email ထည့်ပါ — SMS ဆက်တင် မဖွင့်ထားသေးပါ (Email ထည့်လျှင် အကောင့် ဖွင့်နိုင်သည်)',
        field: 'email',
      });
    }
    return res.status(400).json({
      error: 'အတည်ပြုကုဒ် (OTP) ပို့ရန် နည်းလမ်း မရှိသေးပါ — Admin ကို ဆက်သွယ်ပါ (Email သို့မဟုတ် SMS ဆက်တင် ဖွင့်ရန် လိုသည်)',
    });
  }
  const hash = await bcrypt.hash(password, 10);
  const row = await q1(
    `INSERT INTO users (username, password_hash, full_name, email, phone, role, agency_name, active, listing_limit)
     VALUES ($1,$2,$3,$4,$5,${isCustomer ? "'customer'" : "'agent'"},$6,true,${isCustomer ? 0 : 999999}) RETURNING *`,
    [username, hash, String(full_name).trim(), mail, phoneNorm, isCustomer ? '' : String(agency_name || '').trim()]
  );
  await logActivity({ id: row.id, username: row.username }, isCustomer ? 'customer_register' : 'agent_register', 'user', row.id, { via: 'public' });

  // 🔐 Register OTP အတည်ပြုမှု (Agent · Customer ၂ မျိုးလုံး — ဆက်တင်တွင် ဖွင့်ထားပါက) —
  // SMS channel ရှိလျှင် SMS · မရလျှင် Email — code ပို့ပြီး session မထုတ်တော့ပါ (verify-otp မှ ဝင်ရမည်)
  if (registerOtpOn) {
    const smsOn = canSms;
    let sentVia = null;
    if (smsOn) {
      const code = genOtp();
      await q1("UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0, otp_last_channel = 'sms' WHERE id = $2", [code, row.id]);
      const companyName = (await getSetting('company_name')) || '';
      sentVia = (await sendOtpSms(row.phone, code, companyName)) ? 'sms' : null;
      if (sentVia) {
        await logActivity({ id: row.id, username: row.username }, 'register_otp_sent_sms', 'user', row.id);
        // alt_methods — register OTP ကိုလည်း switch လုပ်နိုင်ရန် (SMS ⇄ Email)
        const alt = await otpChannelList(row, 'sms');
        return res.status(202).json({ otp_required: true, method: 'sms', username: row.username, register_otp: true, alt_methods: alt, ...otpAttemptBudget(), ...devOtpEcho(code) });
      }
    }
    // SMS ပို့၍မရပါက — Email သို့ ကျဆင်းသည် · Email channel လည်း မရှိလျှင် fail-closed (OTP မပို့နိုင်သော အကောင့်ကို မဖွင့်ပေး)
    if (!canMail) {
      // SMS မရ + email လမ်းလည်း မရှိ → ယာယီအကောင့်ကို ဖျက် (ချို့ယွင်းအကောင့် မကျန်စေရ)
      await q1('DELETE FROM users WHERE id = $1', [row.id]);
      await logActivity(null, 'register_otp_send_failed', 'user', null, {
        error: 'no email channel', username: row.username, phone: row.phone, account_type: isCustomer ? 'customer' : 'agent',
      });
      return res.status(400).json({ error: 'အတည်ပြုကုဒ် ပို့၍မရပါ — Email ထည့်ပြီး ပြန်စမ်းပါ (သို့) Admin ကို ဆက်သွယ်ပါ' });
    } else {
      const code = genOtp();
      await q1("UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0, otp_last_channel = 'email' WHERE id = $2", [code, row.id]);
      try {
        await sendMail(mailCfg, {
          to: row.email,
          subject: `🔐 ${acctLabel} အတည်ပြုချက် — ${(await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်'}`,
          html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden"><div style="background:#14532d;color:#fff;padding:14px 20px"><b>🔐 ${acctLabel} အတည်ပြုချက်</b></div><div style="padding:20px"><p>မင်္ဂလာပါ <b>${escapeHtml(row.full_name || row.username)}</b>၊</p><p>သင့် အကောင့်ဖွင့်ရန် အတည်ပြု code မှာ:</p><p style="font-size:28px;letter-spacing:8px;font-weight:800;color:#14532d">${code}</p><p style="color:#64748b;font-size:13px">Code သည် ၅ မိနစ်အတွင်း သက်တမ်းကုန်မည်။</p></div></div>`,
        });
      } catch (e) {
        // email မပို့နိုင် (SMTP ပျက်/ငြင်းခံ) — ယာယီအကောင့်ကို ဖျက်၍ ပြန်ကြိုးစားနိုင်စေရ +
        // admin သတိပြုနိုင်ရန် log (F-05 နည်းတူ — user ကို e.message မပြ)
        await q1('DELETE FROM users WHERE id = $1', [row.id]);
        await logActivity(null, 'register_otp_send_failed', 'user', null, {
          error: String(e.message || '').slice(0, 200), username: row.username, email: row.email, account_type: isCustomer ? 'customer' : 'agent',
        });
        logSecurityEvent(req, 'register_otp_mail_fail', { channel: 'email' });
        return res.status(400).json({ error: 'အတည်ပြုကုဒ် ပို့၍မရပါ — ခဏနေ ပြန်ကြိုးစားပါ (သို့) Admin ကို ဆက်သွယ်ပါ' });
      }
      // otp_required — ဤ response တွင် session cookie မပါ (OTP အတည်ပြုမှသာ ရမည်)
      // alt_methods — register OTP ကိုလည်း switch လုပ်နိုင်ရန် (SMS ⇄ Email)
      await logActivity({ id: row.id, username: row.username }, 'register_otp_sent_email', 'user', row.id);
      const alt = await otpChannelList(row, 'email');
      return res.status(202).json({ otp_required: true, method: 'email', username: row.username, register_otp: true, alt_methods: alt, ...otpAttemptBudget(), ...devOtpEcho(code) });
    }
  }

  // ချက်ချင်း login (auto-login) — session cookie + CSRF token
  const token = signToken(row);
  const payload = jwt.decode(token);
  await q1(
    `INSERT INTO user_sessions (user_id, token_jti, user_agent, ip) VALUES ($1,$2,$3,$4)`,
    [row.id, payload.jti, req.headers['user-agent'] || '', req.ip || req.socket?.remoteAddress || '']
  );
  setSessionCookie(res, req, token);
  rotateCsrf(res, req);
  const permissions = await getEffectivePermissions(row.id);
  res.status(201).json({ user: { ...(await safeUser(row)), permissions } });
});

// စကားဝှက်မေ့လျှင် — email သို့ reset link ပို့
router.post('/forgot-password', forgotLimit, async (req, res) => {
  const { email } = req.body || {};
  if (!email) return res.status(400).json(authError('forgot_email_required'));
  const user = await q1('SELECT * FROM users WHERE email = $1', [String(email).trim().toLowerCase()]);
  // user မရှိလျှင်လဲ "ပို့ပြီးပါပြီ" ဟုသာ ပြန် (email ရှာဖွေစစ်မခံရအောင်)
  if (user && user.email) {
    const cfg = await getSmtpConfig();
    if (!cfg) {
      // SMTP မဖွင့်ရသေးလျှင် — user ရှိ/မရှိ မပေါက်စေရန် အတူတူ "ပို့ပြီးပါပြီ" သာ ပြန် (user enumeration ကာကွယ်)
      return res.json({ ok: true, message: 'Email ရှိပါက reset link ပို့ပြီးပါပြီ — inbox ကို စစ်ပါ' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    await q1("UPDATE users SET reset_token = $1, reset_token_expires = now() + interval '1 hour' WHERE id = $2", [hash, user.id]);
    const base = (await getSetting('site_url')) || 'http://localhost:5173';
    const link = `${base.replace(/\/$/, '')}/reset-password?token=${token}`;
    // 📮 Spam ထဲ မရောက်စေရန် — HTML တစ်ခုတည်း (link တစ်ခုတည်း) မပို့ဘဲ စာသားဗားရှင်း တွဲပို့သည် ·
    // subject တွင် emoji မထည့် · link ကို စာသားအဖြစ်လည်း ဖော်ပြသည် (filter နှစ်ခုစလုံး လျှော့ချ)
    const company = (await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်';
    const who = user.full_name || user.username;
    const text = [
      `မင်္ဂလာပါ ${who}၊`,
      '',
      `${company} အကောင့်၏ စကားဝှက် ပြန်လည်သတ်မှတ်ရန် တောင်းဆိုချက် ရောက်လာပါသည်။`,
      'အောက်ပါ link ကို ဖွင့်၍ စကားဝှက်အသစ် သတ်မှတ်ပါ (၁ နာရီ သက်တမ်း):',
      '',
      link,
      '',
      'သင်မတောင်းခဲ့ပါက ဤ email ကို လျစ်လျူရှုပါ — စကားဝှက် မပြောင်းလဲပါ။',
      'ဤ link ကို မည်သူ့ကိုမျှ မ မျှဝေပါနှင့်။',
      '',
      company,
    ].join('\n');
    try {
      await sendMail(cfg, {
        to: user.email,
        subject: `${company} — စကားဝှက် ပြန်လည်သတ်မှတ်ရန်`,
        text,
        html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden"><div style="background:#14532d;color:#fff;padding:14px 20px"><b>စကားဝှက် ပြန်လည်သတ်မှတ်ရန်</b></div><div style="padding:20px"><p>မင်္ဂလာပါ <b>${escapeHtml(who)}</b>၊</p><p>${escapeHtml(company)} အကောင့်၏ စကားဝှက် ပြန်လည်သတ်မှတ်ရန် တောင်းဆိုချက် ရောက်လာပါသည်။ အောက်ပါ link ကို နှိပ်၍ စကားဝှက်အသစ် သတ်မှတ်ပါ (၁ နာရီ သက်တမ်း):</p><p><a href="${escapeHtml(link)}" style="background:#14532d;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">စကားဝှက် ပြန်လည်သတ်မှတ်မည်</a></p><p style="color:#475569;font-size:12px;word-break:break-all">${escapeHtml(link)}</p><p style="color:#64748b;font-size:13px">သင်မတောင်းခဲ့ပါက ဤ email ကို လျစ်လျူရှုပါ — စကားဝှက် မပြောင်းလဲပါ။ ဤ link ကို မည်သူ့ကိုမျှ မ မျှဝေပါနှင့်။</p><p style="color:#94a3b8;font-size:12px">${escapeHtml(company)}</p></div></div>`,
      });
      await logActivity({ id: user.id, username: user.username }, 'forgot_password', 'user', user.id);
    } catch (e) {
      // 🔐 F-05 — SMTP failure အသေးစိတ် (e.message — host/credentials/response code) ကို client သို့
      // မပြန် — အကောင့်ရှိသည့် request များတွင်သာ error ပြနေမှုသည် enumeration oracle ဖြစ်စေသည်။
      // generic success response ဖြင့် ဖုံးပြီး အသေးစိတ်ကို server log/security log သို့သာ ရေးသည်။
      console.error('[forgot-password] mail send failed:', e instanceof Error ? (e.stack || e.message) : e);
      logSecurityEvent(req, 'forgot_password_mail_fail', { reason: 'smtp_error' });
    }
  }
  res.json({ ok: true, message: 'Email ရှိပါက reset link ပို့ပြီးပါပြီ — inbox ကို စစ်ပါ' });
});

// Reset link မှ စကားဝှက်အသစ် သတ်မှတ်
router.post('/reset-password', resetPwLimit, async (req, res) => {
  const { token, new_password } = req.body || {};
  if (!token || !new_password || new_password.length < 8) {
    return res.status(400).json(authError('forgot_link_invalid'));
  }
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const user = await q1('SELECT * FROM users WHERE reset_token = $1', [hash]);
  if (!user || !user.reset_token_expires || new Date(user.reset_token_expires) < new Date()) {
    return res.status(400).json(authError('forgot_link_expired'));
  }
  const newHash = await bcrypt.hash(new_password, 10);
  await q1("UPDATE users SET password_hash = $1, reset_token = NULL, reset_token_expires = NULL, must_change_password = false WHERE id = $2", [newHash, user.id]);
  // 🔐 M-1 — reset ပြီးနောက် session + remember-device tokens အားလုံး ရုပ်သိမ်း
  // (ခိုးယူထားသော session cookie / မှတ်ထားသော ကိရိယာ token များက စကားဝှက်အသစ်နှင့် မသက်ဆိုင်တော့)
  await revokeUserSessions(user.id);
  await logActivity({ id: user.id, username: user.username }, 'reset_password_self', 'user', user.id);
  // အဓိက admin ဖြစ်ပါက backup ZIP password ကိုလည်း အသစ်နှင့် ထပ်တူပြုသည်
  // 🔐 H-2 — key မရှိ/အားနည်းလျှင် setZipPassword က encryptSecret() throw လုပ်သဖြင့် (plaintext မသိမ်း)
  // စကားဝှက် ပြောင်းလဲမှုကိုမူ မပျက်စေရ — log တွင် ရှင်းလင်းစွာ ဖော်ပြသည် (ZIP password သည် စကားဝှက်မှ
  // ဆင်းသက်လာသော တန်ဖိုးသာ · production တွင် boot fail-fast က ဤအခြေအနေသို့ မရောက်စေရ)
  if (await isPrimaryAdmin(user.id)) {
    try { await setZipPassword(new_password); }
    catch (e) { console.error('[H-2] reset-password — backup ZIP password ကို အသစ်နှင့် မထပ်တူပြုနိုင်ပါ:', e.message); }
  }
  res.json({ ok: true, message: 'စကားဝှက် ပြောင်းလဲပြီးပါပြီ — ဝင်နိုင်ပါပြီ' });
});

// ---------------- Authenticator App (TOTP) စီမံခန့်ခွဲမှု ----------------

// 1) Setup — secret + QR + backup codes ထုတ် (ဤအချိန်တွင် totp_enabled=false — confirm ပြီးမှ ဖွင့်)
router.post('/totp/setup', requireAuth, async (req, res) => {
  const secret = genSecret(20);
  const issuer = (await getSetting('company_name')) || 'RE-App';
  const uri = otpauthUri({ issuer, accountName: req.user.username, secret });
  let qr = '';
  try { qr = await QRCode.toDataURL(uri, { width: 220, margin: 1 }); } catch (e) { /* QR မရလျှင် secret ဖြင့်ပဲ */ }
  const { plain, hashed } = genHashedBackupCodes(10);
  await q1("UPDATE users SET totp_secret = $1, totp_backup_codes = $2, totp_enabled = false, otp_method = 'email' WHERE id = $3", [secret, hashed, req.user.id]);
  await logActivity(req.user, 'totp_setup', 'user', req.user.id);
  res.json({ secret, qr, uri, backup_codes: plain });
});

// 2) Confirm — App မှ code စစ် → အောင်လျှင် totp_enabled=true + otp_method='authenticator'
router.post('/totp/confirm', requireAuth, async (req, res) => {
  const { code } = req.body || {};
  const user = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  if (!user || !user.totp_secret) return res.status(400).json({ error: 'ဦးစွာ Authenticator setup လုပ်ပါ' });
  if (!verifyTotp(user.totp_secret, code)) return res.status(400).json({ error: 'Code မမှန်ပါ — ဖုန်းထဲက App ကို ကြည့်ပြီး ပြန်ရိုက်ပါ' });
  await q1("UPDATE users SET totp_enabled = true, otp_method = 'authenticator', otp_code = NULL, otp_code_expires = NULL, otp_attempts = 0 WHERE id = $1", [req.user.id]);
  await logActivity(req.user, 'totp_confirm', 'user', req.user.id);
  const row = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  res.json({ user: await safeUser(row) });
});

// 3) Method ပြောင်း — 'email' | 'authenticator' (authenticator ဆိုရင် totp_enabled ရှိမှ)
router.post('/totp/method', requireAuth, async (req, res) => {
  const { method } = req.body || {};
  if (method !== 'email' && method !== 'authenticator' && method !== 'telegram' && method !== 'sms') return res.status(400).json({ error: 'နည်းလမ်း မမှန်ပါ' });
  const user = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  if (method === 'authenticator' && !(user.totp_enabled && user.totp_secret)) {
    return res.status(400).json({ error: 'Authenticator ဦးစွာ setup + confirm လုပ်ပါ' });
  }
  if (method === 'telegram' && !(user.telegram_chat_id && (await isTelegramOtpEnabled()))) {
    return res.status(400).json({ error: 'Telegram ဦးစွာ link ချိတ်ပါ' });
  }
  // SMS — ဖုန်းနံပါတ်ရှိရမည် + provider ချိတ်ပြီးဖြစ်ရမည် (groundwork — မချိတ်ရသေးလျှင် ပယ်သည်)
  if (method === 'sms' && !(user.phone && (await isSmsEnabled()))) {
    return res.status(400).json({ error: 'SMS OTP မဖွင့်ရသေးပါ — SMS provider ဆက်တင် လိုအပ်သည် (docs/PHONE-OTP-PLAN.md)' });
  }
  await q1('UPDATE users SET otp_method = $1 WHERE id = $2', [method, req.user.id]);
  await logActivity(req.user, 'totp_method', 'user', req.user.id, { method });
  const row = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  res.json({ user: await safeUser(row) });
});

// 4) Disable — secret + backup codes ဖျက်၊ email method ပြန်
router.post('/totp/disable', requireAuth, async (req, res) => {
  await q1("UPDATE users SET totp_secret = NULL, totp_backup_codes = '{}', totp_enabled = false, otp_method = 'email' WHERE id = $1", [req.user.id]);
  await logActivity(req.user, 'totp_disable', 'user', req.user.id);
  const row = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  res.json({ user: await safeUser(row) });
});

// ---------------- Telegram OTP ----------------

// Telegram Bot ဖြင့် link — /start link ဖွင့်ပြီး chat_id ရယူရန်
// 🔐 C-2 fix — one-time link token (256-bit) ထုတ်ပေးသည် — webhook တွင် ဤ token ကို
// verify ပြီးမှသာ chat ID ချိတ်မည် (attacker က သူ့ဘာသာ /start link_<userId> ပို့၍
// အခြားသူ၏ OTP channel ကို ပြန်လွှဲ၍ မရတော့) · token သည် ၁၀ မိနစ်သာ သက်တမ်း
router.get('/telegram/link', requireAuth, async (req, res) => {
  if (!(await isTelegramEnabled())) return res.status(400).json({ error: 'Telegram Bot မဖွင့်ရသေးပါ' });
  const botName = String((await getSetting('telegram_bot_name')) || 'YourBot').replace(/^@+/, '');
  const linkToken = crypto.randomBytes(24).toString('hex');
  await q1(
    "UPDATE users SET telegram_link_token = $1, telegram_link_token_expires = now() + interval '10 minutes' WHERE id = $2",
    [linkToken, req.user.id]
  );
  const link = `https://t.me/${botName}?start=link_${req.user.id}_${linkToken}`;
  res.json({ link, bot_name: botName, expires_in_minutes: 10 });
});

// Telegram Bot webhook — /start link_<userId>_<token> (one-time token) မှ chat_id သိမ်းရန်
router.post('/telegram/webhook', telegramWebhookLimit, async (req, res) => {
  // 🔐 C-2 fix (1/2) — Telegram မှ ပို့သော update ဖြစ်ကြောင်း secret_token header ဖြင့် စစ်သည်
  // (setWebhook မှတ်ပုံတင်ချိန်တွင် ဤ secret ကို Telegram သို့ ပေးထားသည် —
  //  attacker မှ endpoint သို့ အတု POST ပို့လျှင် 403)
  const secret = await getWebhookSecret();
  if (!secret || !safeEqual(req.headers['x-telegram-bot-api-secret-token'], secret)) {
    return res.status(403).json({ error: 'Unauthorized webhook' });
  }
  try {
    const msg = req.body?.message || req.body?.my_chat_member;
    if (!msg) return res.json({ ok: true });
    const chatId = String(msg.chat?.id || '');
    const text = msg.text || '';
    // 🔐 C-2 fix (2/2) — token ပါမှသာ bind · /start link_<userId> (token မပါ) ဟောင်းပုံစံကို
    // လက်မခံတော့ပါ — token ကိုလည်း DB ရှိ one-time token နှင့် ကိုက်ညီမှသာ
    const m = /^\/start\s+link_(\d+)_([A-Za-z0-9]{16,})/.exec(text);
    if (m && chatId) {
      const userId = parseInt(m[1], 10);
      const linkToken = m[2];
      if (userId) {
        const user = await q1(
          `SELECT * FROM users WHERE id = $1 AND telegram_link_token = $2 AND telegram_link_token_expires >= now()`,
          [userId, linkToken]
        );
        if (user) {
          await q1(
            "UPDATE users SET telegram_chat_id = $1, telegram_link_token = '', telegram_link_token_expires = NULL WHERE id = $2",
            [chatId, userId]
          );
          const { sendMessage } = await import('../lib/telegram.js');
          await sendMessage(chatId, `✅ <b>Telegram ချိတ်ဆက်ပြီးပါပြီ!</b>\n\n${user.full_name || user.username} အတွက် OTP code များကို ဤ Bot မှ ပို့ပေးမည်။`);
          await logActivity({ id: user.id, username: user.username }, 'telegram_link', 'user', user.id, { chat_id: chatId });
        }
      }
    }
  } catch (e) {
    console.error('[telegram-webhook] error:', e.message);
  }
  res.json({ ok: true });
});

// Telegram unlink
router.post('/telegram/unlink', requireAuth, async (req, res) => {
  await q1("UPDATE users SET telegram_chat_id = '' WHERE id = $1", [req.user.id]);
  if (req.user.otp_method === 'telegram') {
    await q1("UPDATE users SET otp_method = 'email' WHERE id = $1", [req.user.id]);
  }
  await logActivity(req.user, 'telegram_unlink', 'user', req.user.id);
  const row = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  res.json({ user: await safeUser(row) });
});

// လက်ရှိ user ၏ password မှန်မမှန် စစ် — ဒေတာပြောင်းလဲမှုများမတိုင်မီ ပြန်အတည်ပြုရန်
// Logout — session cookie ကို server-side မှ ဖျက်သည်
// (httpOnly cookie ကို browser JS ဖြင့် မဖျက်နိုင်သောကြောင့် server လိုအပ်သည်)
router.post('/logout', requireAuth, async (req, res) => {
  // လက်ရှိ session ကို ဖျက်သည် (token ၏ jti — requireAuth က req.user.jti ထည့်ပေးသည်)
  try {
    await q1('DELETE FROM user_sessions WHERE user_id = $1 AND token_jti = $2', [req.user.id, req.user.jti || '']);
  } catch {}
  clearSessionCookie(res, req);
  clearCsrfCookie(res, req);
  res.json({ ok: true });
});

// CSRF token cookie ထုတ်ယူရန် GET endpoint —
// (csrfProtect middleware က cookie မရှိလျှင် ဤ response တွင်ပါ ထည့်ပေးသည်)
router.get('/csrf', (req, res) => res.json({ ok: true }));

// 🔄 OTP channel switch (SMS ⇄ Email) — resend-otp ၏ method param ဖြင့် လုပ်သည် ·
// login နှင့် register OTP နှစ်မျိုးလုံး အလုပ်လုပ်သည် · user တောင်းထားသော channel သာ ပို့သည်
// (prefer param ကြောင့် တစ်ဖက်သို့ တိတ်တိတ် မကျဆင်း — မရလျှင် error ပြန်သည်)

router.post('/verify-password', requireAuth, async (req, res) => {
  const { password } = req.body || {};
  if (!password) return res.status(400).json({ error: 'စကားဝှက် ထည့်ပါ' });
  const user = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'စကားဝှက် မမှန်ပါ' });
  res.json({ ok: true });
});

// Session စစ်ဆေးချက် — anonymous (session မရှိ/သက်တမ်းကုန်/မမှန်) ကို 200 { user: null } ပြန်သည်
// (ယခင်က 401 — browser console တွင် network error တက်ပြီး Lighthouse Best Practices ကျသည်။
//  AuthProvider က res.user ကို ဖတ်ရုံသာ — null ဆိုလျှင် logged-out ဟု သိသည်၊ အပြုအမူ မပြောင်း။
//  Admin ၏ session ကုန်မှုကို အခြား API 401 များမှ 'reauth' event ဖြင့် ဆက်ကိုင်သည်)
router.get('/me', async (req, res) => {
  const token = getTokenFromReq(req);
  if (!token) return res.json({ user: null });
  let payload;
  try { payload = jwt.verify(token, getSecret()); } catch { return res.json({ user: null }); }
  const user = await q1('SELECT * FROM users WHERE id = $1', [payload.id]);
  if (!user || !user.active) return res.json({ user: null });
  const permissions = await getEffectivePermissions(user.id);
  res.json({ user: { ...(await safeUser(user)), permissions } });
});

// မိမိကိုယ်ပိုင် ပရိုဖိုင် ပြင်ဆင်ခြင်း (Account Settings)
router.put('/profile', requireAuth, async (req, res) => {
  const b = req.body || {};
  const sets = [];
  const params = [];
  for (const f of ['full_name', 'email', 'phone']) {
    if (b[f] !== undefined) { params.push(String(b[f]).trim()); sets.push(`${f} = $${params.length}`); }
  }
  if (!sets.length) return res.status(400).json({ error: 'ပြင်ဆင်ရန် အချက်အလက် မရှိပါ' });
  params.push(req.user.id);
  const row = await q1(`UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
  await logActivity(req.user, 'update_profile', 'user', req.user.id, { fields: ['full_name', 'email', 'phone'].filter((f) => b[f] !== undefined) });
  res.json({ user: await safeUser(row) });
});

// မိမိကိုယ်ပိုင် ပရိုဖိုင် ပုံ (avatar) တင်ခြင်း — ပုံဖိုင်သာ လက်ခံသည်
router.post('/avatar', requireAuth, upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'ပုံဖိုင် လိုအပ်ပါသည်' });
  if (!String(req.file.mimetype || '').startsWith('image/')) {
    return res.status(400).json({ error: 'ပုံဖိုင် (JPG/PNG) သာ တင်နိုင်ပါသည်' });
  }
  const avatar = `/uploads/photo/${req.file.filename}`;
  // ပုံကို DB ထဲတွင်လည်း base64 သိမ်းသည်
  const { data, mime } = imageToDbPayload(req.file);
  // အဟောင်း ပရိုဖိုင်ပုံ ဖိုင် ဖျက် (best-effort) — orphan မကျန်စေရန် (အသစ်ဖြင့် အစားထိုးသည့်အခါ)
  const old = (await q1('SELECT avatar FROM users WHERE id = $1', [req.user.id]))?.avatar;
  await q1('UPDATE users SET avatar = $1, avatar_data = $2, avatar_mime = $3 WHERE id = $4', [avatar, data, mime, req.user.id]);
  if (old && old !== avatar) {
    const m = /^\/uploads\/photo\/([^/]+)$/.exec(old);
    if (m) { try { fs.unlinkSync(path.join(UPLOAD_DIR, 'photo', m[1])); } catch { /* ဖိုင် မရှိတော့လျှင် ဒုက္ခမရှိ */ } }
  }
  await logActivity(req.user, 'update_avatar', 'user', req.user.id);
  const row = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  res.json({ user: await safeUser(row) });
});

// မိမိကိုယ်ပိုင် ပရိုဖိုင် ပုံ (avatar) ဖျက်ခြင်း — users.avatar ကို ရှင်းပြီး ဖိုင်ကို ဖျက်သည် (best-effort)
router.delete('/avatar', requireAuth, async (req, res) => {
  const user = await q1('SELECT avatar FROM users WHERE id = $1', [req.user.id]);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.avatar) {
    const m = /^\/uploads\/photo\/([^/]+)$/.exec(user.avatar);
    if (m) {
      try { fs.unlinkSync(path.join(UPLOAD_DIR, 'photo', m[1])); } catch { /* ဖိုင် မရှိတော့လျှင် ဒုက္ခမရှိ */ }
    }
  }
  await q1(`UPDATE users SET avatar = NULL, avatar_data = '', avatar_mime = '' WHERE id = $1`, [req.user.id]);
  await logActivity(req.user, 'remove_avatar', 'user', req.user.id);
  const row = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  res.json({ user: await safeUser(row) });
});

router.post('/change-password', requireAuth, async (req, res) => {
  const { current_password, new_password } = req.body || {};
  const user = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  const ok = await bcrypt.compare(current_password || '', user.password_hash);
  if (!ok) return res.status(400).json({ error: 'လက်ရှိ စကားဝှက် မမှန်ပါ' });
  if (!new_password || new_password.length < 8) return res.status(400).json({ error: 'စကားဝှက်အသစ်သည် အနည်းဆုံး 8 လုံး ရှိရပါမည်' });
  const hash = await bcrypt.hash(new_password, 10);
  await q1('UPDATE users SET password_hash = $1, must_change_password = false WHERE id = $2', [hash, user.id]);
  // 🔐 M-1 — စကားဝှက် ပြောင်းပြီးနောက် အခြား session များ + remember-device tokens အားလုံး ရုပ်သိမ်း
  // (လက်ရှိ session (ဤ browser) ကိုမူ ချန်ထားသည် — user က လက်ရှိ စကားဝှက် မှန်ကန်စွာ ရိုက်ထည့်ပြီးဖြစ်၍)
  await revokeUserSessions(user.id, { keepJti: req.user.jti || null });
  await logActivity(user, 'change_password', 'user', user.id);
  // အဓိက admin ဖြစ်ပါက backup ZIP password ကိုလည်း အသစ်နှင့် ထပ်တူပြုသည်
  // 🔐 H-2 — key မရှိလျှင် encryptSecret throw → စကားဝှက် ပြောင်းလဲမှုကို မပျက်စေရ (အထက်တွင် ရှင်းလင်းထား)
  if (await isPrimaryAdmin(user.id)) {
    try { await setZipPassword(new_password); }
    catch (e) { console.error('[H-2] change-password — backup ZIP password ကို အသစ်နှင့် မထပ်တူပြုနိုင်ပါ:', e.message); }
  }
  res.json({ ok: true });
});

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
