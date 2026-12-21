// Backup ZIP များကို ကာကွယ်ရန် admin (အဓိက ပိုင်ရှင်) ၏ စကားဝှက်ကို settings တွင် သိမ်းဆည်း/ဖတ်ခြင်း
// ⚠️ ဤတန်ဖိုးသည် backup ZIP များကို ဖွင့်ရန် လိုအပ်သည် (auto backup — လူမရှိဘဲ run သောကြောင့်
//     plaintext သိမ်းရသည်) · admin ၏ စကားဝှက် ပြောင်းသည့်အခါတိုင်း ဤနေရာတွင်လည်း အလိုအလျောက်
//     update လုပ်ပေးသည် (auth/admin routes များမှ ခေါ်သည်)။
import { q1 } from '../db.js';
// 🔐 M-5 — zip_password ကို settings table ထဲ စာဝှက် သိမ်း/ဖတ် (key မချိတ်ရသေးလျှင် plaintext ဆက်သုံး)
import { encryptSecret, decryptSecret } from './secretCrypto.js';

export const ZIP_PASSWORD_KEY = 'zip_password';

// အဓိက admin = အစောဆုံး ဖန်တီးထားသော admin-role အကောင့် (owner) — ဤအကောင့်၏ စကားဝှက်သာ
// backup ZIP password အဖြစ် သုံးသည်
export async function primaryAdminId() {
  const r = await q1(`SELECT id FROM users WHERE role IN ('admin','superadmin') ORDER BY id ASC LIMIT 1`);
  return r?.id ?? null;
}

export async function isPrimaryAdmin(userId) {
  const id = await primaryAdminId();
  return id !== null && Number(userId) === Number(id);
}

export async function setZipPassword(plain) {
  if (!plain) return;
  await q1(
    `INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [ZIP_PASSWORD_KEY, encryptSecret(String(plain))]
  );
}

export async function getZipPassword() {
  const r = await q1(`SELECT value FROM settings WHERE key = $1`, [ZIP_PASSWORD_KEY]);
  const stored = r?.value;
  if (!stored) {
    const err = new Error('Backup encryption is not configured');
    err.status = 503;
    throw err;
  }
  let plain;
  try {
    plain = decryptSecret(stored);
  } catch (e) {
    // fail-closed: do not expose key/decrypt details or fall back to plaintext
    console.error('[zipPassword] settings[zip_password] decrypt မရ:', e.message);
    const err = new Error('Backup encryption is not available');
    err.status = 503;
    throw err;
  }
  if (!plain) {
    const err = new Error('Backup encryption is not configured');
    err.status = 503;
    throw err;
  }
  return plain;
}

export async function isZipPasswordConfigured() {
  try {
    await getZipPassword();
    return true;
  } catch {
    return false;
  }
}
