// ============================================================
//  SMS (ဖုန်းနံပါတ်) — OTP code ပို့ရန် groundwork
//  အခု အဆင့် — SMS provider မချိတ်ရသေးပါ။ ဒီ lib က "ချိတ်နေရာ" သာ ဖြစ်သည်။
//  ဖွင့်ရန် လိုအပ်သည် (အသေးစိတ် — docs/PHONE-OTP-PLAN.md):
//    ၁။ Admin → ဆက်တင် → OTP အပိုင်းတွင် "📱 OTP via SMS" ဖွင့် (settings: otp_sms_enabled = '1')
//    ၂။ server .env တွင် — SMS_HTTP_URL (template) + SMS_API_KEY + SMS_SENDER
//  interface သည် telegram.js နှင့် တူညီသည် (isSmsEnabled / sendOtpSms)
// ============================================================

import { query } from '../db.js';

/**
 * မြန်မာ ဖုန်းနံပါတ် normalizer — 09775541222 · +959775541222 · 09-775 541 222 → 09775541222
 * (auth.js ၏ normalizeIdentifier နှင့် တူညီသော စည်းမျဉ်း — register တွင် သိမ်းချိန် တစ်ဖြစ်လေစ်ဖြစ်စေရန်)
 * @param {string} raw
 * @returns {string} မှန်လျှင် 09... · မမှန်လျှင် ''
 */
export function normalizeMyanmarPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  let phone = digits;
  if (digits.startsWith('959') && digits.length > 9) phone = `0${digits.slice(2)}`;
  return phone.length >= 9 ? phone : '';
}

// SMS ဖွင့်ထားလား — setting (otp_sms_enabled='1') + env provider config နှစ်ခုလုံး ရှိမှ true
async function smsConfig() {
  try {
    const { rows } = await query(`SELECT value FROM settings WHERE key = 'otp_sms_enabled'`);
    if (rows[0]?.value !== '1') return null;
  } catch { return null; }
  const url = String(process.env.SMS_HTTP_URL || '').trim();
  return url ? { url } : null;
}

/**
 * SMS OTP သုံးနိုင်လား — provider env ချိတ်ပြီး setting ဖွင့်ထားမှသာ true
 * @returns {Promise<boolean>}
 */
export async function isSmsEnabled() {
  return Boolean(await smsConfig());
}

/**
 * OTP code ကို SMS ဖြင့် ပို့သည် — generic HTTP provider (Myanmar SMS gateway အများစု HTTP GET/POST)
 * env — SMS_HTTP_URL template: {phone} {sender} {message} {code} placeholder များ ပါဝင်ရမည်
 *       ဥပမာ — https://sms-provider.com/api/send?api_key=XXX&to={phone}&text={message}
 *       SMS_API_KEY (optional — Bearer header) · SMS_SENDER (optional — sender id)
 * @param {string} phone — normalized 09... ပုံစံ
 * @param {string} code — 6 လုံး OTP
 * @param {string} companyName
 * @returns {Promise<boolean>} ပို့အောင်မြင်လျှင် true
 */
export async function sendOtpSms(phone, code, companyName = '') {
  const c = await smsConfig();
  if (!c) return false;
  const msg = `${companyName ? companyName + ' — ' : ''}အကောင့်ဝင်ရန် OTP code: ${code} (၅ မိနစ် သက်တမ်း)`;
  const url = c.url
    .replaceAll('{phone}', encodeURIComponent(phone))
    .replaceAll('{sender}', encodeURIComponent(process.env.SMS_SENDER || ''))
    .replaceAll('{message}', encodeURIComponent(msg))
    .replaceAll('{code}', encodeURIComponent(code));
  const method = (process.env.SMS_HTTP_METHOD || 'GET').toUpperCase();
  try {
    const headers = {};
    if (process.env.SMS_API_KEY) headers.Authorization = `Bearer ${process.env.SMS_API_KEY}`;
    if (method === 'POST') headers['Content-Type'] = 'application/json';
    const res = await fetch(url, {
      method,
      headers,
      body: method === 'POST'
        ? JSON.stringify({ to: phone, sender: process.env.SMS_SENDER || '', message: msg })
        : undefined,
    });
    return res.ok;
  } catch {
    return false;
  }
}
