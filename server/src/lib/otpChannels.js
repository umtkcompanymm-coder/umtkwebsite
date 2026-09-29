// ============================================================
//  🔐 Login OTP — "ဤအကောင့်ကို OTP မေးမလား" ဆုံးဖြတ်ချက် (single source of truth)
//
//  ပြဿနာ (မူလ): otp_enabled='1' ဖြစ်လျှင် အကောင့်အားလုံးကို OTP မေးခဲ့သည် — ဒါပေမယ့်
//  code ပို့စရာ လမ်း (email/SMS/Telegram) မရှိသော အကောင့်များတွင် 400 error ဖြင့်
//  လုံးဝ ဝင်လို့မရ (dead-end) ဖြစ်နေသည် — အထူးသဖြင့် Company/Agent နှင့် Customer အကောင့်များ။
//
//  ဖြေရှင်းချက် — OTP ကို "ပို့နိုင်သောအခါမှသာ" မေးသည်။ မပို့နိုင်လျှင် password ဖြင့် ဝင်ခွင့်ပြုပြီး
//  အကြောင်းရင်းကို audit log (login_otp_skipped) တွင် မှတ်ကာ Admin ကို
//  Admin → အသုံးပြုသူ စီမံခန့်ခွဲမှု (OTP status) တွင် သတိပေးပြသည်။
//
//  ဤဖိုင်ကို auth/login နှင့် admin/otp-channel-audit နှစ်ခုလုံး ပြန်သုံးသည် —
//  စည်းမျဉ်း ကွဲ (drift) မဖြစ်စေရန်။
// ============================================================
import { isSmsEnabled } from './sms.js';
import { isTelegramOtpEnabled } from './telegram.js';
import { getSmtpConfig } from './mail.js';

// 🏪 Company/အကျိုးဆောင် (agent) နှင့် ဝယ်သူ/ငှားသူ (customer) — website မှ ဝင်သော ပြင်ပ အကောင့်များ
// password ဖြင့်သာ ဝင်သည် (OTP မမေးပါ) · သူတို့ကိုယ်တိုင် Authenticator ဖွင့်ထားလျှင်သာ မေးသည်
export const OTP_EXEMPT_ROLES = new Set(['agent', 'customer']);

// OTP မေးမလား —
//   null ပြန်လျှင် → OTP မေးမည် (code ပို့နိုင်သော လမ်း ရှိသည်)
//   string ပြန်လျှင် → OTP မေးမည် မဟုတ်။ ပြန်သော string သည် အကြောင်းရင်း code ဖြစ်သည်:
//     'role:agent' | 'role:customer' — ပြင်ပ အကောင့်များ (role အရ ကျော်)
//     'no_delivery_channel'          — email/phone/Telegram မရှိ (သို့) Email/SMS ဆက်တင် မဖွင့်ထားခြင်း
//  ⚠️ sendNewOtp() (routes/auth.js) ၏ delivery logic နှင့် တစ်ထပ်တည်း ဖြစ်ရမည်
export async function otpSkipReason(user) {
  // ကိုယ်တိုင် Authenticator (TOTP) ဖွင့်ထားသူ — role မခွဲဘဲ အမြဲ မေးသည် (user ရွေးချယ်မှု)
  if (user.otp_method === 'authenticator' && user.totp_enabled && user.totp_secret) return null;
  if (OTP_EXEMPT_ROLES.has(String(user.role || ''))) return `role:${user.role}`;
  // Telegram — bot ဖွင့်ထားပြီး chat ချိတ်ထားလျှင် ပို့နိုင်သည် (🔧 API Keys tab — "OTP (Telegram)" tick ဖြင့် ဖွင့်/ပိတ်)
  if (user.otp_method === 'telegram' && user.telegram_chat_id && (await isTelegramOtpEnabled())) return null;
  // SMS — ဖုန်းနံပါတ် + SMS ဆက်တင် ရှိလျှင် ပို့နိုင်သည်
  if (user.otp_method !== 'telegram' && user.phone && (await isSmsEnabled())) return null;
  // Email — email ရှိပြီး SMTP (သို့) HTTP Mail API ဖွင့်ထားလျှင် ပို့နိုင်သည်
  // (dev/test — MAIL_DEV_CONSOLE=1 ဆိုလျှင် console transport ဖြင့် ပို့နိုင်သည်)
  if (user.email && (process.env.MAIL_DEV_CONSOLE === '1' || (await getSmtpConfig()))) return null;
  return 'no_delivery_channel';
}

// အကြောင်းရင်း code → Admin/user အတွက် ဖတ်ရလွယ်သော ရှင်းလင်းချက်
// (dead-end error အစား — ဘာလုပ်ရမည်ကို ပြောသည်)
export function otpSkipExplanation(reason) {
  if (reason === 'no_delivery_channel') {
    return 'ဤအကောင့်တွင် OTP ပို့နိုင်သော လမ်း (email/ဖုန်း/Telegram) မရှိ (သို့) Email/SMS ဆက်တင် မဖွင့်ထားပါ — ထို့ကြောင့် စကားဝှက်ဖြင့်သာ ဝင်ခွင့်ပြုသည်။ Admin မှ email/ဖုန်း ထည့်ပေးပြီး Email/SMS ဆက်တင် ဖွင့်ပါ။';
  }
  if (String(reason).startsWith('role:')) {
    const role = String(reason).slice(5);
    return role === 'customer'
      ? 'ဝယ်သူ/ငှားသူ (customer) အကောင့် — website မှ ဝင်သောကြောင့် OTP မမေးပါ။'
      : 'Company/အကျိုးဆောင် (agent) အကောင့် — website မှ ဝင်သောကြောင့် OTP မမေးပါ။';
  }
  return '';
}

// OTP လိုအပ်သော အကောင့်များစာရင်းအတွက် — user row တစ်ခုချင်းစီ၏ အခြေအနေ
// (Admin → OTP status သတိပေးချက်/စာရင်းတွင် ပြရန် · users list ကို one pass ဖြင့် စစ်သည်)
export async function auditOtpChannels(users) {
  const smsOn = await isSmsEnabled();
  const tgOn = await isTelegramOtpEnabled();
  const mailOn = Boolean(await getSmtpConfig());
  const devMail = process.env.MAIL_DEV_CONSOLE === '1';
  const atRisk = [];
  for (const u of users) {
    const hasAuthenticator = u.otp_method === 'authenticator' && u.totp_enabled && u.totp_secret;
    if (hasAuthenticator) continue; // 2FA ကိုယ်တိုင် ဖွင့်ထားသူ — OTP ရနိုင်သည်
    const roleExempt = OTP_EXEMPT_ROLES.has(String(u.role || ''));
    const hasTelegram = u.otp_method === 'telegram' && u.telegram_chat_id && tgOn;
    const hasSms = u.otp_method !== 'telegram' && u.phone && smsOn;
    const hasEmail = Boolean(u.email) && (devMail || mailOn);
    if (roleExempt) {
      atRisk.push({ ...u, skip_reason: `role:${u.role}` });
    } else if (!hasTelegram && !hasSms && !hasEmail) {
      atRisk.push({ ...u, skip_reason: 'no_delivery_channel' });
    }
  }
  return {
    sms_enabled: smsOn,
    telegram_enabled: tgOn,
    mail_enabled: devMail || mailOn,
    at_risk: atRisk,
  };
}
