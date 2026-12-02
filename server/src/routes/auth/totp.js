// ⚙️ routes/auth/totp.js — auth.js မှ ခွဲထုတ် (2026-12-02)
import { Router } from 'express';
import { QRCode, genHashedBackupCodes, genSecret, getSetting, isSmsEnabled, isTelegramOtpEnabled, logActivity, otpauthUri, q1, requireAuth, safeUser, verifyTotp } from './shared.js';

const router = Router();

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

router.post('/totp/disable', requireAuth, async (req, res) => {
  await q1("UPDATE users SET totp_secret = NULL, totp_backup_codes = '{}', totp_enabled = false, otp_method = 'email' WHERE id = $1", [req.user.id]);
  await logActivity(req.user, 'totp_disable', 'user', req.user.id);
  const row = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  res.json({ user: await safeUser(row) });
});

export default router;
