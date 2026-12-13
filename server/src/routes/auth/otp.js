// ============================================================
// 🧩 auth/otp.js — OTP ပေးပို့ခြင်း / စစ်ဆေးခြင်း / channel list (auth/shared.js မှ ခွဲထုတ်သည် · 2026-12-12)
// ------------------------------------------------------------
// Login OTP · Register OTP · Resend/Switch အားလုံး ဤနေရာတွင် တစ်ခုတည်းဖြစ်သည် (single source)။
// behavior ပြောင်းလဲမှု မရှိပါ — code ကို နေရာသာ ရွှေ့ထားခဲ့ပါသည် (client import မ ပြောင်း)။
// ============================================================
import crypto from 'crypto';
import { q1 } from '../../db.js';
import { getSetting } from '../../lib/settings.js';
import { getSmtpConfig, sendMail, escapeHtml } from '../../lib/mail.js';
import { isTelegramOtpEnabled, sendOtp as tgSendOtp } from '../../lib/telegram.js';
import { isSmsEnabled, sendOtpSms } from '../../lib/sms.js';
import { authError } from '../../lib/authErrors.js';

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
