// ============================================================
//  Remember Device (OTP/2FA ခဏခဏ မမေးရအောင်)
//  verify-otp အောင်မြင်လျှင် ကိရိယာ token ထုတ်ပြီး httpOnly cookie
//  ထဲ သိမ်းသည် (30 ရက်) — login ပြန်လာသူများ ထိုကိရိယာတွင် OTP ကျော်ရန်
// ============================================================

import { randomBytes, createHash } from 'node:crypto';
import { query } from '../db.js';

// 30 ရက် — cookie maxAge နှင့် DB expiry နှစ်ခုလုံး ဤအချိန်အတွင်း
export const DEVICE_REMEMBER_DAYS = 30;
export const DEVICE_REMEMBER_MS = DEVICE_REMEMBER_DAYS * 24 * 60 * 60 * 1000;
export const DEVICE_COOKIE = 're_device';

// Device token တစ်ခု ဖန်တီးသည် (ရှားပါး random 64-hex)
export function newDeviceToken() {
  return randomBytes(32).toString('hex');
}

// Token → hash (DB တွင် hash သာ သိမ်း — DB ယိုစိမ်လျှင်ပါ လုံခြုံရန်)
export function hashDeviceToken(token) {
  return createHash('sha256').update(String(token || '')).digest('hex');
}

// device_tokens row သိမ်းသည် (hashed)
export async function saveDeviceToken(userId, tokenHash, ua, ip, days = DEVICE_REMEMBER_DAYS) {
  await query(
    `INSERT INTO device_tokens (user_id, token_hash, user_agent, ip, expires_at)
     VALUES ($1, $2, $3, $4, now() + ($5 || ' days')::interval)`,
    [userId, tokenHash, String(ua || '').slice(0, 300), String(ip || '').slice(0, 100), String(Math.max(1, Math.round(days)))]
  );
}

// Cookie တန်ဖိုး (hashed form) ဖြင့် ကိုက်စစ် — မှန်လျှင် user_id ပြန်သည်
export async function findDeviceToken(tokenHash) {
  if (!tokenHash) return null;
  const r = await query(
    `SELECT user_id FROM device_tokens WHERE token_hash = $1 AND expires_at > now() LIMIT 1`,
    [tokenHash]
  );
  return r.rows?.[0]?.user_id ?? null;
}
