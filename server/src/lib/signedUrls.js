// ============================================================
// 🔐 F-07 — Signed document URLs — HMAC-SHA256 ဖြင့် လက်မှတ်ထိုးထားသော
//    တိုတောင်းသော သက်တမ်းရှိ download link များ
//
// ဘာကြောင့် — document (ပိုင်ရှင်/ID/စာချုပ်) များကို login + ownership စစ်၍သာ ကျွေးသည်။
// သို့သော် <iframe src>, window.open, <a href download> များသည် browser top-level
// navigation ဖြစ်၍ cookie ပါလာသော်လည်း တချို့ context (embed/print) တွင် အခက်ရှိနိုင်သည်။
// Signed URL က —
//  · login ပြီးသား user က sign request (ownership/perm စစ်) → ကြာချိန် ၅ မိနစ်သာ ရသော URL
//  · URL တွင် user_id · table · id · exp ပါပြီး HMAC (JWT_SECRET) ဖြင့် လက်မှတ်ထိုး —
//    တံဆိပ် မကိုက် / သက်တမ်းကုန် / တန်ဖိုး ပြောင်းလဲမှု အားလုံး 404
//  · URL ယိုစိပါက ၅ မိနစ်အတွင်း သာ အလုပ်လုပ်သည် (session နှင့် မဆိုင် — ယိုစိနှုန်း နိမ့်)
// ============================================================
import crypto from 'crypto';
import { getSecret } from '../middleware/auth.js';

const MAX_TTL_MS = 15 * 60 * 1000;      // အများဆုံး ၁၅ မိနစ်
export const DEFAULT_TTL_MS = 5 * 60 * 1000; // default ၅ မိနစ်

function hmac(payload) {
  return crypto.createHmac('sha256', getSecret()).update(payload).digest('base64url');
}

/**
 * Signed URL ဖန်တီး — `/api/media/document/:table/:id?exp=…&u=…&sig=…`
 * @param {string} table — property_media | transaction_media | client_media
 * @param {number} id
 * @param {number} userId — sign လုပ်သူ (audit/context)
 * @param {number} [ttlMs] — 5min default · max 15min
 * @returns {{ url: string, expiresAt: number }}
 */
export function signDocumentUrl(table, id, userId, ttlMs = DEFAULT_TTL_MS) {
  const ttl = Math.min(Math.max(Number(ttlMs) || DEFAULT_TTL_MS, 1000), MAX_TTL_MS);
  const exp = Date.now() + ttl;
  const payload = `${table}.${id}.${userId}.${exp}`;
  const sig = hmac(payload);
  return {
    url: `/api/media/document/${table}/${id}?u=${userId}&exp=${exp}&sig=${sig}`,
    expiresAt: exp,
  };
}

/**
 * Signed URL အတည်ပြု — မှန်လျှင် { table, id, userId } · မမှန်လျှင် null
 * (timing-safe compare သုံးသည်)
 */
export function verifyDocumentSignature(table, id, userId, exp, sig) {
  if (!table || !id || !userId || !exp || !sig) return null;
  const expNum = Number(exp);
  const idNum = Number(id);
  const uNum = Number(userId);
  if (!Number.isInteger(idNum) || idNum <= 0 || !Number.isInteger(uNum) || uNum <= 0) return null;
  if (!Number.isFinite(expNum) || expNum < Date.now()) return null; // သက်တမ်းကုန်
  if (String(sig).length > 128) return null;
  const expected = hmac(`${table}.${idNum}.${uNum}.${expNum}`);
  const a = Buffer.from(String(sig));
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { table: String(table), id: idNum, userId: uNum };
}
