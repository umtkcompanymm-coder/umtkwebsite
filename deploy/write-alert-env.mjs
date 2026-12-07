#!/usr/bin/env node
// ============================================================
//  UMTK — bot token ကို settings (DB, encrypt) မှ `/etc/umtk-alert.env` သို့ ရွှေ့သည်
//
//  ဘာကြောင့် — watchdog က alert ကို `umtk-alert.mjs` ဖြင့် ပို့သည်။ ယခင် ထို script သည်
//  token ကို settings DB မှ ဖတ်သဖြင့် **postgresql ကျ / pgbouncer ကျ** ချိန် alert ကိုယ်တိုင်
//  မ ပို့နိုင်ခဲ့သည် (M-2)။ ယခု `umtk-alert.mjs` သည် env (`TG_TOKEN`/`TG_CHAT_ID`) ကို
//  အရင် စစ်ပြီး မရှိမှ DB သို့ ရောက်သည် — ထို env ကို ဤ script က တစ်ခါ တည်း ဖြည့်ပေးသည်။
//
//  လုံခြုံရေး — ဖိုင်ကို root 0600 ဖြင့် ရေးသည် · token ကို stdout/log/status ထဲ
//  **လုံးဝ** မ ရေးရ · stdout တွင် ဖိုင်လမ်းနှင့် key အမည်များ သာ ပြသည်။
//  `TRAFFIC_ALERTS` ကဲ့သို့ ဖိုင် ထဲ ရှိပြီးသား လိုင်း (threshold) ကို မ ဖျက်ပါ —
//  `TG_TOKEN=`/`TG_CHAT_ID=` လိုင်း ၂ ခုသာ အစားထိုး/ထည့်သည်။
//
//  တပ်ရန် (server · root):
//    install -o root -g root -m 0755 deploy/umtk-alert.mjs      /usr/local/sbin/umtk-alert.mjs
//    install -o root -g root -m 0755 deploy/write-alert-env.mjs   /usr/local/sbin/write-alert-env.mjs
//  run (server · root) — settings မှ token ကို ဖိုင်သို့ ရွှေ့ (တစ်ခါသာ · rotate လျှင် ပြန် run):
//    node --env-file=/opt/realestate/server/.env /usr/local/sbin/write-alert-env.mjs
//  စစ်ရန်:
//    ls -l /etc/umtk-alert.env            # -rw------- root root
//    /usr/local/sbin/umtk-watchdog --test # Telegram test ပို့
//  ⚠️ token rotate လုပ်တိုင်း (Admin → Backup → Telegram) ဤ script ကို ပြန် run ရမည် —
//     မဟုတ်လျှင် ဖိုင်ထဲက token အဟောင်းဖြင့် alert မ ပို့နိုင်တော့ပါ။
// ============================================================
import fs from 'node:fs';
import { cloudConfig } from '/opt/realestate/server/src/lib/cloudBackup.js';

const FILE = process.env.ALERT_ENV || '/etc/umtk-alert.env';

if (typeof process.getuid === 'function' && process.getuid() !== 0) {
  console.error('❌ root သာ run နိုင်သည် (ဖိုင်ကို 0600 root ဖြင့် ရေးသည်) — sudo node …');
  process.exit(1);
}

let cfg;
try {
  cfg = await cloudConfig();
} catch (e) {
  console.error('[alert-env] settings ဖတ်၍ မ ရ —', e.message);
  process.exit(2);
}

if (cfg.tg_enabled !== '1' || !cfg.tg_token || !cfg.tg_chat_id) {
  console.error('[alert-env] Telegram သတ်မှတ်မထားပါ (Admin → Backup → Telegram) — ဖိုင် မ ရေးရ');
  process.exit(3);
}

// ရှိပြီးသား ဖိုင်မှ အခြား လိုင်း (TRAFFIC_ALERTS · HEARTBEAT_URL …) ကို မ ထိဘဲ သိမ်းသည် —
// ထို လိုင်း ၂ ခုသာ အစားထိုးသည် (`grep -v` ကဲ့သို့ · key အမည် အတိအကျဖြင့် သာ)
let kept = [];
try {
  kept = fs.readFileSync(FILE, 'utf8').split('\n').filter((line) => {
    if (/^\s*#/.test(line)) return true;
    const key = line.split('=')[0].trim();
    return key !== 'TG_TOKEN' && key !== 'TG_CHAT_ID';
  });
} catch (e) {
  if (e.code !== 'ENOENT') {
    console.error('[alert-env] ဖိုင် ဖတ်၍ မ ရ —', e.message);
    process.exit(4);
  }
}

// နောက်ဆုံး အလွတ်လိုင်း များကို ဖယ်ပြီး လိုင်း အသစ် ၂ ခု ထည့်သည်
while (kept.length && kept[kept.length - 1].trim() === '') kept.pop();
kept.push(`TG_TOKEN=${cfg.tg_token}`, `TG_CHAT_ID=${cfg.tg_chat_id}`);
const content = kept.join('\n') + '\n';

try {
  fs.writeFileSync(FILE, content, { mode: 0o600 });
  fs.chmodSync(FILE, 0o600); // ရှိပြီးသား ဖိုင်ဖြစ်လျှင် mode ကို တကယ် 0600 သို့ ချိန်
} catch (e) {
  console.error('[alert-env] ဖိုင် ရေး၍ မ ရ —', e.message);
  process.exit(5);
}

console.log(`[alert-env] ✅ ${FILE} — TG_TOKEN · TG_CHAT_ID ရေးပြီး (root 0600 · token ကို မ ပြပါ)`);
process.exit(0);
