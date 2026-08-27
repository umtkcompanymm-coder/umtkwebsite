// Backup ZIP များကို ကာကွယ်ရန် admin (အဓိက ပိုင်ရှင်) ၏ စကားဝှက်ကို settings တွင် သိမ်းဆည်း/ဖတ်ခြင်း
// ⚠️ ဤတန်ဖိုးသည် backup ZIP များကို ဖွင့်ရန် လိုအပ်သည် (auto backup — လူမရှိဘဲ run သောကြောင့်
//     plaintext သိမ်းရသည်) · admin ၏ စကားဝှက် ပြောင်းသည့်အခါတိုင်း ဤနေရာတွင်လည်း အလိုအလျောက်
//     update လုပ်ပေးသည် (auth/admin routes များမှ ခေါ်သည်)။
import { q1 } from '../db.js';

export const ZIP_PASSWORD_KEY = 'zip_password';

// အဓိက admin = အစောဆုံး ဖန်တီးထားသော admin-role အကောင့် (owner) — ဤအကောင့်၏ စကားဝှက်သာ
// backup ZIP password အဖြစ် သုံးသည်
export async function primaryAdminId() {
  const r = await q1(`SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1`);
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
    [ZIP_PASSWORD_KEY, plain]
  );
}

export async function getZipPassword() {
  const r = await q1(`SELECT value FROM settings WHERE key = $1`, [ZIP_PASSWORD_KEY]);
  return r?.value || '';
}
