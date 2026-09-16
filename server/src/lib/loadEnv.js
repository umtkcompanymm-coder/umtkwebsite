// ============================================================
//  server/.env loader — **process env ထက် server/.env ကို ဦးစားပေးသည် (override)**
//
//  ဘာကြောင့်: dotenv ၏ မူလအမူအကျင့်က "ရှိပြီးသား process env ကို မလွှမ်းမိုး" ဖြစ်သည်။
//  ထို့ကြောင့် စက်ပတ်ဝန်းကျင် (shell / IDE / desktop app / hosting panel) တွင်
//  `PORT=0` သို့မဟုတ် အခြား မှားယွင်းသော တန်ဖိုး တစ်ခု ကျန်နေခဲ့လျှင် —
//  server/.env ထဲ PORT=3001 ရှိလျက်နှင့်ပင် API က port 0 (random) တွင် တက်သွားပြီး
//  client Vite proxy (localhost:3001) နှင့် မကိုက် → browser မှ API request အားလုံး 500
//  ဖြစ်သည်။ ဒီအမှားက **တိတ်တဆိတ်** ဖြစ်တတ်သည် (log တွင် သတိမထားမိ)။
//
//  ဖြေရှင်းချက်:
//   · .env ဖိုင်ထဲ ပါသော key များသည် process env ကို လွှမ်းမိုးသည် (override)
//   · လွှမ်းမိုးမှု ဖြစ်တိုင်း key တစ်ခုချင်း အလိုက် **ရှင်းလင်းသော သတိပေးချက်** ထုတ်သည်
//     (လျှို့ဝှက် တန်ဖိုးများ — JWT_SECRET / DATABASE_URL / *_TOKEN … — ကို ဖုံးထားသည်)
//   · DOTENV_NO_OVERRIDE=1 (သို့ DOTENV_STRICT_ENV=1) ထားလျှင် အနှောင်အဖွဲ့ကို ပြောင်းပြန် —
//     platform env က ဦးစားပေးသည်။ Render/Heroku ကဲ့သို့ PORT ကို platform က ပေးသော host
//     များအတွက်၊ နှင့် test/e2e များအတွက် (env ဖြင့် PORT/DATABASE_URL ကို ရည်ရွယ်ချက်ရှိရှိ
//     အစားထိုးသည်) ဖြစ်သည်။
//   · .env ဖိုင် မရှိလျှင် ဘာမှ မလုပ်ပါ (production တွင် env ကို platform/PM2 က ပေးသည်)
//   · module တစ်ခုလုံးအတွက် တစ်ကြိမ်သာ run သည် (idempotent) — db.js/index.js/setup.js …
//     အားလုံး ခေါ်နိုင်သည်၊ warning ထပ်မထုတ်
//
//  ⚠️ cwd ကို မမှီခိုစေရန် **absolute path** (module အနေအထားမှ တွက်သည်) ကို သုံးသည် —
//     `npm run migrate` / scripts များက မည်သည့် cwd မှ run လည်း server/.env ကို တွေ့သည်
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** server/.env (module အနေအထားမှ တွက်ထားသော absolute path) */
export const ENV_PATH = path.join(__dirname, '..', '..', '.env');

const truthy = (v) => ['1', 'true', 'yes', 'on'].includes(String(v ?? '').trim().toLowerCase());

// လျှို့ဝှက် တန်ဖိုး — log တွင် တိုက်ရိုက် မဖော်ပြရ
const SECRET_KEY = /(SECRET|PASSWORD|_PASS$|PASS_|TOKEN|API_?KEY|ENCRYPTION_KEY|DATABASE_URL|REDIS_URL|SITE_URLS?$)/i;

/** Log ထဲ ပြရန် ဘေးကင်းသော တန်ဖိုး — လျှို့ဝှက်ဆိုလျှင် ဖုံးသည် */
function safeValue(key, value) {
  const v = String(value ?? '');
  if (!SECRET_KEY.test(key)) return JSON.stringify(v);
  // DATABASE_URL — password ဖုံး၍ host/db/port သာ ပြ (ကွဲပြားမှုကို ခွဲခြားနိုင်ရန်)
  if (key === 'DATABASE_URL') {
    try {
      const u = new URL(v);
      if (u.password) u.password = '***';
      return JSON.stringify(u.toString());
    } catch { return '"***"'; }
  }
  return v ? `"***" (${v.length} chars)` : '""';
}

// run ပြီးသား path များ (idempotent — warning ထပ်မထုတ်ရန်)
const applied = new Set();

/**
 * server/.env ကို load — process env ထဲက တူညီသော key များကို .env က လွှမ်းမိုးသည်
 *
 * @param {object} [opts]
 * @param {string} [opts.path]     ဖတ်မည့် .env လမ်းကြောင်း (default: server/.env) — test အတွက်
 * @param {boolean} [opts.override] true = .env က လွှမ်းမိုးသည် (default) · false = platform env က ဦးစားပေး
 * @returns {{ loaded: number, overridden: { key: string }[], skipped: boolean, fileFound: boolean }}
 */
export function loadServerEnv(opts = {}) {
  const envPath = path.resolve(opts.path || ENV_PATH);
  if (applied.has(envPath)) return { loaded: 0, overridden: [], skipped: true, fileFound: false };
  applied.add(envPath);

  const fileFound = fs.existsSync(envPath);
  const fileVars = fileFound ? dotenv.parse(fs.readFileSync(envPath)) : {};

  // flag ဖြင့် ပိတ်နိုင်သည် (platform က env ကို ထိန်းချုပ်သော host — Render / Heroku …)
  const optOut = truthy(process.env.DOTENV_NO_OVERRIDE) || truthy(process.env.DOTENV_STRICT_ENV);
  const doOverride = opts.override === undefined ? !optOut : opts.override !== false && !optOut;

  // .env မှ လွှမ်းမိုးမည့် key များကို အရင် စာရင်းပြုစုသည် (override မတိုင်မီ တန်ဖိုး နှိုင်းယှဉ်ရန်)
  const overridden = [];
  if (doOverride) {
    for (const [k, v] of Object.entries(fileVars)) {
      const before = process.env[k];
      if (before !== undefined && before !== v) overridden.push({ key: k, from: before, to: v });
    }
  }

  if (fileFound) dotenv.config({ path: envPath, override: doOverride });

  if (overridden.length) {
    // PORT ကို အရင်ဆုံး ပြသည် (အဖြစ်အများဆုံး ပြဿနာ — API port လွဲခြင်း)
    overridden.sort((a, b) => (a.key === 'PORT' ? -1 : b.key === 'PORT' ? 1 : a.key.localeCompare(b.key)));
    console.warn('🟡 [env] process env ထဲက တန်ဖိုးကို server/.env က လွှမ်းမိုးလိုက်သည်:');
    for (const o of overridden) {
      console.warn(`   · ${o.key}: process ${safeValue(o.key, o.from)} → .env ${safeValue(o.key, o.to)}`);
    }
    console.warn(`   (${envPath})`);
    console.warn('   ℹ️ platform env ကို ဦးစားပေးလိုလျှင် server/.env တွင် DOTENV_NO_OVERRIDE=1 ထားပါ');
  }

  return { loaded: Object.keys(fileVars).length, overridden, skipped: false, fileFound };
}

export default loadServerEnv;
