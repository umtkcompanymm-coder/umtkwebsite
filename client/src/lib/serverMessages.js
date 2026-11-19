// ============================================================
//  🌐 Server error → i18n
//
//  Server က error များကို **မြန်မာ မူရင်း** ဖြင့် ပြန်သည် (UI default ဘာသာစကား)။
//  English/中文 UI တွင်လည် မှန်ကန်စွာ ပေါ်ရန် response ၏ `code` ကို i18n key (မြန်မာမူရင်း) သို့
//  ပြန်ပေးသည် — code မပါလျှင် server စာသားအတိုင်း ပြသည် (မူလ အပြုအမူ မ ပြောင်း)။
// ============================================================

/** server `code` → i18n key (မြန်မာ မူရင်း စာသား — dict များတွင် ထို စာသားကို key အဖြစ် သုံးသည်) */
export const SERVER_ERROR_KEYS = {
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
  // ---- rate limit (login · OTP · forgot · reset · generic) ----
  rate_limited: 'လုပ်ဆောင်ချက် များလွန်းနေပါသည် — ခဏအကြာတွင် ပြန်ကြိုးစားပါ',
  forgot_rate_limited: 'ပြန်လည်သတ်မှတ်ရန် တောင်းဆိုမှု များလွန်းသည် — ၁ နာရီအကြာတွင် ပြန်ကြိုးစားပါ',
  reset_locked: 'စကားဝှက်ပြန်သတ်မှတ်မှု ကြိုးစားမှု များလွန်းသည် — ၁ နာရီအကြာတွင် ပြန်ကြိုးစားပါ',
  otp_rate_limited: 'Code ပြန်ပို့ရန် ခဏစောင့်ပါ — 30 စက္ကန့်အကြာ ပြန်ကြိုးစားပါ',
  // ---- forgot / username ----
  username_required: 'Username ထည့်ပါ',
  forgot_email_required: 'Email ထည့်ပါ',
  forgot_link_invalid: 'Link မှန်ကန်မှု သို့မဟုတ် စကားဝှက် (အနည်းဆုံး 8 လုံး) စစ်ပါ',
  forgot_link_expired: 'Link သက်တမ်းကုန်သွားပါပြီ — ပြန်လည်တောင်းခံပါ',
};

/**
 * error object → ပြရမည့် စာသား (ဘာသာပြန် စနစ်ဖြင့်)
 * @param {{message?: string, code?: string, data?: {code?: string, error?: string}}} err
 * @param {(key: string) => string} t  useLang() မှ t — provider မ ရှိလျှင် မူရင်းအတိုင်း ပြန်သည်
 */
export function serverErrorText(err, t) {
  if (!err) return '';
  const code = (err.data && err.data.code) || err.code || '';
  const key = code ? SERVER_ERROR_KEYS[code] : '';
  if (key) return typeof t === 'function' ? t(key) : key;
  return err.message || (err.data && err.data.error) || '';
}
