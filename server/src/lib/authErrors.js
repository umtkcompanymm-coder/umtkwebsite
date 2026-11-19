// ============================================================
//  🌐 Auth error codes — server → client (i18n)
// ------------------------------------------------------------
//  Server က error တိုင်းတွင် **`code`** ကို ပါပို့သည်။ စာသား (`error`) ကို မြန်မာ မူရင်းဖြင့်
//  ပြန်သည် (default UI ဘာသာစကား)။ Client က `code` ကို ကြည့်၍ en/zh သို့ ဘာသာပြန်ပြသည်
//  (client/src/lib/serverMessages.js · SERVER_ERROR_KEYS)။
//
//  ⚠️ ဤ ဖိုင်၏ code တစ်ခုချင်းစီသည် client map + lang-en/lang-zh တွင် ရှိရမည် —
//     `server/test/auth-error-codes.test.js` က တိုက်စစ်သည် (code အသစ် ထည့်လျှင် သတိပေးမည်)။
// ============================================================

/** error code → **မြန်မာ မူရင်း** စာသား (client dict များတွင် ဤ စာသားကို key အဖြစ် သုံးသည်) */
export const AUTH_ERROR_MESSAGES = {
  // ---- login ----
  login_fields_required: 'အသုံးပြုသူအမည် နှင့် စကားဝှက် ထည့်ပါ',
  login_invalid: 'အသုံးပြုသူအမည် သို့မဟုတ် စကားဝှက် မမှန်ပါ',
  login_locked: 'ကြိုးစားမှု များလွန်းသည် — ခဏစောင့်ပြီး ပြန်ကြိုးစားပါ',
  // ---- OTP (verify-otp / resend-otp) ----
  otp_fields_required: 'Code ထည့်ပါ',
  otp_invalid: 'Code မမှန်ပါ — ပြန်စမ်းပါ',
  otp_locked: 'ကြိုးစားမှု များလွန်းသည် — ခဏစောင့်ပြီး ပြန်ကြိုးစားပါ',
  otp_expired: 'ကုဒ် သက်တမ်းကုန်သွားပါပြီ — “ကုဒ် ပြန်ပို့” နှိပ်ပြီး အသစ် ရယူပါ',
  otp_attempts_reset: 'Code မှားယွင်းမှု ၃ ကြိမ် ပြည့်သဖြင့် ဤကုဒ် ပျက်သွားပါပြီ — “ကုဒ် ပြန်ပို့” နှိပ်ပြီး အသစ် ရယူပါ',
  otp_send_failed: 'ကုဒ် ပို့၍မရပါ — ခဏအကြာ ပြန်ကြိုးစားပါ (သို့) Admin ကို ဆက်သွယ်ပါ',
  // ---- rate limit (login/OTP/forgot/reset) ----
  rate_limited: 'လုပ်ဆောင်ချက် များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ',
  forgot_rate_limited: 'ပြန်လည်သတ်မှတ်ရန် တောင်းဆိုမှု များလွန်းသည် — ၁ နာရီအကြာတွင် ပြန်ကြိုးစားပါ',
  reset_locked: 'စကားဝှက်ပြန်သတ်မှတ်မှု ကြိုးစားမှု များလွန်းသည် — ၁ နာရီအကြာတွင် ပြန်ကြိုးစားပါ',
  otp_rate_limited: 'Code ပြန်ပို့ရန် ခဏစောင့်ပါ — 30 စက္ကန့်အကြာ ပြန်ကြိုးစားပါ',
  // ---- username / password reset (Login page ၏ forgot mode) ----
  username_required: 'Username ထည့်ပါ',
  forgot_email_required: 'Email ထည့်ပါ',
  forgot_link_invalid: 'Link မှန်ကန်မှု သို့မဟုတ် စကားဝှက် (အနည်းဆုံး 8 လုံး) စစ်ပါ',
  forgot_link_expired: 'Link သက်တမ်းကုန်သွားပါပြီ — ပြန်လည်တောင်းခံပါ',
};

/** failResponse lock branch — မူလ code ကို lock code သို့ ပြောင်း (client က သီးခြား စာသား ပြရန်) */
export const LOCKED_CODE = {
  login_invalid: 'login_locked',
  otp_invalid: 'otp_locked',
};

/**
 * error response body — `{ error: <မြန်မာ မူရင်း>, code, ...extra }`
 * @param {keyof typeof AUTH_ERROR_MESSAGES | string} code
 * @param {Record<string, unknown>} [extra] — attempts_left · retry_after_seconds စသည်
 */
export function authError(code, extra = {}) {
  return { error: AUTH_ERROR_MESSAGES[code] || String(code), code, ...extra };
}
