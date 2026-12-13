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

// 🧩 auth/shared.js — compatibility barrel (2026-12-12 split)
// ------------------------------------------------------------
// လက်ရှိ import များ (login/password/totp/telegram/profile) သည် './shared.js' မှတစ်ဆင့် ဆက်ရယူနိုင်သည် —
// အစစ် implementation သည် အောက်ပါ module သုံးခုတွင် ရှိသည်:
//   · limits.js  — rateLimit / trackFailures / normalizeIdentifier (+ registerLimit)
//   · otp.js     — sendNewOtp / genOtp / otpChannelList / countWrongOtpCode / otpAttemptBudget / devOtpEcho / codeResetResponse / safeEqual
//   · session.js — completeLogin / safeUser / failResponse
// ဤဖိုင်သည် re-export သာလုပ်ပြီး ကိုယ်ပိုင် logic မရှိပါ (behavior ပြောင်းလဲမှု မရှိ)။
export { loginIpLimit, loginFailTracker, otpFailTracker, forgotLimit, resetPwLimit, resendOtpLimit, telegramWebhookLimit, registerLimit, normalizeIdentifier } from './limits.js';
export { sendNewOtp, otpChannelList, genOtp, OTP_MAX_ATTEMPTS, otpAttemptBudget, codeResetResponse, countWrongOtpCode, devOtpEcho, otpDeliveryError, safeEqual } from './otp.js';
export { completeLogin, safeUser, failResponse } from './session.js';

export default router;

// shared ကို မှီသည့် module များ အတွက် import များ ပြန် export
export { DEVICE_COOKIE, DEVICE_REMEMBER_DAYS, DEVICE_REMEMBER_MS, LOCKED_CODE, QRCode, Router, UPLOAD_DIR, authError, bcrypt, captchaEnabled, captchaSiteKey, clearCsrfCookie, clearSessionCookie, consumeBackupCode, crypto, escapeHtml, findDeviceToken, findUserByIdentifier, fs, genHashedBackupCodes, genSecret, getEffectivePermissions, getSecret, getSetting, getSmtpConfig, getTokenFromReq, getWebhookSecret, hashDeviceToken, imageToDbPayload, isPrimaryAdmin, isSecureReq, isSmsEnabled, isTelegramEnabled, isTelegramOtpEnabled, isTrustedRequestIp, jwt, logActivity, logSecurityEvent, newDeviceToken, normalizeMyanmarPhone, otpSkipExplanation, otpSkipReason, otpauthUri, parseCookies, passwordPaddingFix, path, q1, query, rateLimit, requireAuth, revokeUserSessions, rotateCsrf, saveDeviceToken, sendMail, sendOtpSms, setSessionCookie, setZipPassword, signToken, tgSendOtp, trackFailures, upload, verifyCaptcha, verifyTotp, verifyUploadContent, verifyUploadSize };
