// ============================================================
//  UMTK — alert sender (watchdog → လက်ရှိ Telegram channel)
//
//  ဘာကြောင့် ဤလမ်း — bot token ကို settings ထဲ (encrypt) ရှိပြီးသား
//  ဖြစ်သဖြင့် **ဒုတိယ မိတ္တူ ဖိုင် မ ဖန်တီးရ** (secret ဖိုင် မလိုပါ)။
//  app ကို မ ဖြတ်ဘဲ DB မှ တိုက်ရိုက် ဖတ်သည် — app ကျနေချိန်တွင်လည်း
//  alert ပို့နိုင်ရန်။
//
//  တပ်ရန်: install -o root -g root -m 0755 deploy/umtk-alert.mjs /usr/local/sbin/umtk-alert.mjs
//  ခေါ်ပုံ: /usr/local/sbin/umtk-alert "စာသား"   (env: /opt/realestate/server/.env)
// ============================================================
import { cloudConfig, sendTelegramMessage } from '/opt/realestate/server/src/lib/cloudBackup.js';

const text = process.argv.slice(2).join(' ').trim();
if (!text) {
  console.error('usage: umtk-alert "message"');
  process.exit(64);
}

let cfg;
try {
  cfg = await cloudConfig();
} catch (e) {
  console.error('[alert] settings ဖတ်၍ မ ရ —', e.message);
  process.exit(2);
}

if (cfg.tg_enabled !== '1' || !cfg.tg_token || !cfg.tg_chat_id) {
  console.error('[alert] Telegram သတ်မှတ်မထားပါ (Admin → Backup → Telegram)');
  process.exit(3);
}

try {
  // Telegram ၄၀၉၆ ကန့်သတ် — ၃,၉၀၀ တွင် ဖြတ်
  await sendTelegramMessage(cfg.tg_token, cfg.tg_chat_id, text.slice(0, 3900));
  console.log('[alert] sent');
} catch (e) {
  console.error('[alert] ပို့ မ အောင် —', e.message);
  process.exit(4);
}
process.exit(0);
