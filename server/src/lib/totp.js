// Authenticator App (TOTP) — RFC 6238 implementation with Node built-in crypto.
// No external dependency: base32 encode/decode + HMAC-SHA1 dynamic truncation.
import crypto from 'crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// ---------- base32 ----------
export function b32Encode(buf) {
  let bits = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
}

export function b32Decode(s) {
  let bits = '';
  const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, '');
  for (const c of clean) {
    const v = B32.indexOf(c);
    if (v < 0) throw new Error(`Invalid base32 char: ${c}`);
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

// ---------- TOTP ----------
export function genSecret(bytes = 20) {
  return b32Encode(crypto.randomBytes(bytes));
}

// Returns codes for [epoch - window .. epoch + window]
export function totpCodes(secret, { digits = 6, step = 30, epoch = Date.now(), window = 0 } = {}) {
  const key = b32Decode(secret);
  const counter = Math.floor(epoch / 1000 / step);
  const out = [];
  for (let w = -window; w <= window; w++) {
    const cnt = BigInt(counter + w);
    const msg = Buffer.alloc(8);
    msg.writeBigUInt64BE(cnt);
    const h = crypto.createHmac('sha1', key).update(msg).digest();
    const off = h[h.length - 1] & 0x0f;
    const code = ((h.readUInt32BE(off) & 0x7fffffff) % 10 ** digits).toString().padStart(digits, '0');
    out.push(code);
  }
  return out;
}

export function verifyTotp(secret, token, { digits = 6, window = 1 } = {}) {
  if (!secret || !token) return false;
  const t = String(token).trim();
  if (!/^\d+$/.test(t)) return false;
  return totpCodes(secret, { digits, window, epoch: Date.now() }).includes(t);
}

// otpauth:// URI — Google Authenticator / Authy စကင်ဖတ်ရန်
export function otpauthUri({ issuer, accountName, secret, digits = 6, period = 30 }) {
  const label = encodeURIComponent(`${issuer}:${accountName}`);
  const iss = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${iss}&digits=${digits}&period=${period}`;
}

// ---------- backup codes ----------
// 10 ခု — တစ်ခုစီ 10 လုံး (digit + uppercase) — sha256 hash နဲ့သာ သိမ်း
export function genBackupCodes(count = 10, len = 10) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // ရှုပ်ထွေးစေတဲ့ I/O/0/1 ဖယ်
  const codes = [];
  for (let i = 0; i < count; i++) {
    let c = '';
    for (let j = 0; j < len; j++) c += chars[crypto.randomInt(chars.length)];
    codes.push(c);
  }
  return codes;
}

export function hashBackupCode(code) {
  return crypto.createHash('sha256').update(String(code).trim().toUpperCase()).digest('hex');
}

export function genHashedBackupCodes(count = 10) {
  const plain = genBackupCodes(count);
  return { plain, hashed: plain.map(hashBackupCode) };
}

// user.totp_backup_codes (hashed array) တွင် code ရှိ/မရှိ စစ်ပြီး သုံးပြီးသားကို ဖျက်
export function consumeBackupCode(hashedCodes, code) {
  if (!Array.isArray(hashedCodes) || !code) return { ok: false };
  const target = hashBackupCode(code);
  const idx = hashedCodes.findIndex((h) => h === target);
  if (idx === -1) return { ok: false };
  const next = hashedCodes.slice();
  next.splice(idx, 1);
  return { ok: true, remaining: next };
}
