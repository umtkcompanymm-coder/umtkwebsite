// ============================================================
//  🆘 OTP ဆက်တင် အရေးပေါ် ဖွင့်/ပိတ် (break-glass)
//
//  ဘာကြောင့် လိုအပ်လဲ — `otp_enabled=1` + `register_otp_enabled=1` ဖြစ်နေပြီး
//  Email (SMTP) / SMS ဆက်တင် မရှိသော (သို့) မှားနေသော အခြေအနေတွင်
//  register/login နှစ်မျိုးလုံး ပိတ်သွားနိုင်သည် (fail-closed)။
//  Admin UI ထဲ ဝင်လို့မရတော့သော အခါ ဤ script ဖြင့် အပြင်မှ ပြန်ဖွင့်နိုင်သည် —
//  (ဆက်တင် key များကို DB ထဲ တိုက်ရိုက် ရေးသည် — Admin login မလိုပါ)
//
//  Usage (server/ ထဲမှ):
//    npm run otp:status            — လက်ရှိ တန်ဖိုးများ ကြည့်
//    npm run otp:off               — login OTP + register OTP ပိတ် (အရေးပေါ်)
//    npm run otp:on                — နှစ်ခုလုံး ဖွင့်
//    node scripts/otp-toggle.mjs off sms   — SMS OTP ကိုပါ ပိတ်
// ============================================================

import { q1, query, pool } from '../src/db.js';

// OTP နှင့် သက်ဆိုင်သော setting key များ (routes/settings.js DEFAULTS နှင့် တူ)
const KEYS = {
  otp_enabled: 'ဝင်ရောက်မှု OTP / 2FA (login ပြီးနောက် code)',
  register_otp_enabled: 'အကောင့်အသစ်ဖွင့်ချိန် OTP (Agent · Customer ၂ မျိုးလုံး)',
  otp_sms_enabled: 'SMS ဖြင့် OTP ပို့ခြင်း',
};

const [, , action, extra] = process.argv;

async function current() {
  const { rows } = await query('SELECT key, value FROM settings WHERE key = ANY($1)', [Object.keys(KEYS)]);
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

async function showStatus() {
  const cur = await current();
  console.log('\n📋 OTP ဆက်တင် အခြေအနေ:');
  for (const [key, label] of Object.entries(KEYS)) {
    // key မရှိသေးလျှင် default '0' ဖြစ်သည် (routes/settings.js DEFAULTS)
    const v = cur[key] ?? '0';
    console.log(`   ${v === '1' ? '✅ ဖွင့်' : '⛔ ပိတ်'}  ${key} — ${label}`);
  }
  console.log('\n   ℹ️  ဆက်တင်ပြောင်းရန်: npm run otp:off  (သို့)  npm run otp:on\n');
}

async function setKeys(on) {
  const keys = Object.keys(KEYS).filter((k) => (k === 'otp_sms_enabled' ? extra === 'sms' : true));
  for (const key of keys) {
    // row မရှိသေးလျှင် ဖန်တီး · ရှိလျှင် အသစ်ဖြင့် အစားထိုး (idempotent)
    await q1(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
       RETURNING key`,
      [key, on ? '1' : '0']
    );
  }
  console.log(`\n${on ? '✅ ဖွင့်ပြီး' : '⛔ ပိတ်ပြီး'}: ${keys.join(', ')}`);
  await showStatus();
}

try {
  if (action === 'status') await showStatus();
  else if (action === 'on') await setKeys(true);
  else if (action === 'off') await setKeys(false);
  else {
    console.log(`
🆘 OTP break-glass — အသုံးပြုနည်း:
   npm run otp:status          လက်ရှိ အခြေအနေ
   npm run otp:off             login OTP + register OTP ပိတ် (အရေးပေါ် ပြန်ဝင်ရန်)
   npm run otp:on              နှစ်ခုလုံး ဖွင့်
   node scripts/otp-toggle.mjs off sms   SMS OTP ကိုပါ ပိတ်
`);
    process.exitCode = 1;
  }
} catch (e) {
  console.error(`\n❌ မအောင်မြင်ပါ: ${e.message}`);
  console.error('   DATABASE_URL (server/.env) ကို စစ်ပါ — DB ချိတ်မရလျှင် ဤ script မပြေးနိုင်ပါ။\n');
  process.exitCode = 1;
} finally {
  await pool.end();
}
