// ============================================================
//  🔐 H-2 — settings ထဲ **plaintext** ကျန်နေသော secret များကို စစ်/စာဝှက် (re-encrypt)
//
//  ဘာကြောင့် လိုအပ်လဲ — `SETTINGS_ENCRYPTION_KEY` မချိတ်ရသေးသည့် (သို့) key မထည့်မီကာလတွင်
//  သိမ်းခဲ့သော secret များ (smtp_pass · mail_api_key · tg_token · mega_password ·
//  gemini_api_key · zip_password · tg_webhook_secret · google_maps_api_key) သည် DB ထဲ
//  plaintext အဖြစ် ကျန်နေသည်။ key ချိတ်ထားလျှင်လည်း ဟောင်း row များက prefix မပါသဖြင့်
//  အလိုအလျောက် ပြန်မစာဝှက်ပါ — **တစ်ကြိမ် လက်ဖြင့်/script ဖြင့် ပြန်စာဝှက်ရမည်**။
//
//  Usage (server/ ထဲမှ):
//    npm run secrets:encrypt                 — အခြေအနေ စစ်ရုံ (plaintext ရှိလျှင် exit code 1)
//    npm run secrets:encrypt -- --apply      — plaintext များကို လက်ရှိ .env key ဖြင့် စာဝှက်၍ ပြန်ရေး
//
//  ⚠️ `--apply` မတိုင်မီ DB backup ယူထားပါ (docs/H2-Secrets-Encryption-Key-Runbook.md §3)။
//  ⚠️ စာဝှက်ပြီးနောက် `--apply` ကို ပြန်ပြေးလျှင် ဘာမှ မထိ (prefix ရှိသော value များကို ကျော်)。
// ============================================================

import { q1, query, pool } from '../src/db.js';
import {
  SECRET_KEYS, encryptSecret, isEncryptedSecret, plaintextSecretKeys,
  encryptionKeyConfigured, encryptionKeyProblem,
} from '../src/lib/secretCrypto.js';

const APPLY = process.argv.includes('--apply');

async function main() {
  if (!encryptionKeyConfigured()) {
    console.error(`\n❌ ${encryptionKeyProblem() || 'SETTINGS_ENCRYPTION_KEY မကောင်းပါ'}`);
    console.error('   key ဖန်တီး: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
    console.error('   → server/.env တွင် SETTINGS_ENCRYPTION_KEY=<hex> ထည့်ပြီး ပြန်ပြေးပါ (docs/H2-Secrets-Encryption-Key-Runbook.md)\n');
    process.exitCode = 1;
    return;
  }

  const { rows } = await query('SELECT key, value FROM settings WHERE key = ANY($1::text[])', [SECRET_KEYS]);
  const values = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  // 🔐 H-2 helpers များ — boot log (index.js) / admin report နှင့် တူညီသော အဓိပ္ပာယ်
  const plain = plaintextSecretKeys(values);
  const encrypted = SECRET_KEYS.filter((k) => isEncryptedSecret(values[k]));
  const absent = SECRET_KEYS.filter((k) => !values[k]);

  console.log('\n🔐 settings secrets — အခြေအနေ:');
  console.log(`   ✅ စာဝှက်ပြီး (${encrypted.length}): ${encrypted.join(', ') || '—'}`);
  console.log(`   ⚠️  plaintext  (${plain.length}): ${plain.join(', ') || '—'}`);
  console.log(`   ·  ဗလာ/မရှိ  (${absent.length}): ${absent.join(', ') || '—'}`);

  if (!plain.length) {
    console.log('\n✅ plaintext အဖြစ် ကျန်နေသော secret မရှိပါ — လုပ်စရာ မလိုပါ။\n');
    return;
  }

  if (!APPLY) {
    console.log(`\nℹ️  ${plain.length} ခုကို စာဝှက်ရန်: npm run secrets:encrypt -- --apply`);
    console.log('   (သို့) Settings → 🔑 API Keys တွင် တစ်ခုချင်း ပြန်သိမ်းပါ — ရလဒ် တူညီသည်');
    console.log('   ⚠️ plaintext အဖြစ် သိမ်းခဲ့သည့် ကာလအတွင်း DB backup/dump ပေါက်ကြားခဲ့လျှင်');
    console.log('      credential များကို **rotate** လုပ်ပါ (runbook §4)\n');
    process.exitCode = 1; // deploy/CI မှ စစ်ဆေးနိုင်ရန်
    return;
  }

  for (const k of plain) {
    try {
      const enc = encryptSecret(String(values[k]));
      await q1(
        `INSERT INTO settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [k, enc]
      );
      console.log(`   ✅ ${k} — စာဝှက်ပြီး`);
    } catch (e) {
      console.error(`   ❌ ${k} — ${e.message}`);
      process.exitCode = 1;
    }
  }
  console.log('\nℹ️  ပြီးပါပြီ — `npm run secrets:encrypt` ဖြင့် ပြန်စစ်ပါ (plaintext 0 ရမည်)။');
  console.log('   ⚠️ ဤ secret များကို plaintext အဖြစ် သိမ်းခဲ့သည့် ကာလအတွင်း backup ပေါက်ကြားခဲ့လျှင် rotate လုပ်ပါ (runbook §4)\n');
}

try {
  await main();
} catch (e) {
  console.error(`\n❌ မအောင်မြင်ပါ: ${e.message}`);
  console.error('   DATABASE_URL (server/.env) ကို စစ်ပါ — DB ချိတ်မရလျှင် ဤ script မပြေးနိုင်ပါ။\n');
  process.exitCode = 1;
} finally {
  await pool.end();
}
