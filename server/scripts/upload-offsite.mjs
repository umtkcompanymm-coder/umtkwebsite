#!/usr/bin/env node
// ============================================================
//  ☁️  DB-only dump ကို off-site (Telegram / MEGA) သို့ ပို့ (A4)
// ------------------------------------------------------------
//  ဘာကြောင့် — ယခင် cloud backup (`settings.cloud_auto_*`) က **full ZIP**
//  (DB + media · 773 MB) သာ ပို့သဖြင့် RPO က ၂၄ နာရီ ဖြစ်ပြီး ပြန်တင်ရာတွင်
//  media ပါ ဆွဲရသည်။ ဤ script က **DB-only dump (~1–5 MB)** ကို နေ့စဉ် ပို့သည် —
//  host ပျက်လျှင် ဒေတာကို မိနစ်ပိုင်းအတွင်း ပြန်တင်နိုင်ရန်။
//
//  ⚠️ `cloud_status` (Admin → Backup တွင် ပြသည့် full-backup status) ကို **မ ထိ** —
//  `pushCloudFile()` ကို မ သုံးဘဲ destination နှစ်ခုကို တိုက်ရိုက် ခေါ်သည်။
//
//  သုံးပုံ (server/ ထဲမှ) —
//    node scripts/upload-offsite.mjs /opt/realestate-backups/offsite/db-2026-11-30.dump.gz
//  exit — 0 = destination အနည်းဆုံး ၁ ခု အောင် · 1 = အားလုံး ကျ/မ ချိတ်
// ============================================================
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { cloudConfig, uploadTelegramDocument, uploadMegaFile } from '../src/lib/cloudBackup.js';
import { pool } from '../src/db.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(HERE, '../.env') });

const file = process.argv[2];
if (!file || !fs.existsSync(file)) {
  console.error('❌ ဖိုင် မ တွေ့ပါ — node scripts/upload-offsite.mjs <dump.gz>');
  process.exit(2);
}
const name = path.basename(file);
const size = fs.statSync(file).size;

let ok = 0;
let tried = 0;
try {
  const cfg = await cloudConfig();
  const hasTg = cfg.tg_enabled === '1' && cfg.tg_token && cfg.tg_chat_id;
  const hasMega = cfg.mega_enabled === '1' && cfg.mega_email && cfg.mega_password;
  if (!hasTg && !hasMega) {
    console.error('❌ off-site destination မ ချိတ်ထား — Admin → Settings တွင် Telegram/MEGA ဖွင့်ပါ');
    process.exitCode = 1;
  }
  if (hasTg) {
    tried++;
    try {
      // ⚠️ uploadTelegramDocument ၏ option များမှာ {maxBytes,partBytes,maxParts} သာ —
      // caption မ ပါသဖြင့် ဖိုင် အမည်ထဲမှာပဲ ရက်/အမျိုးအစား ပါသည် (db-YYYY-MM-DD.dump.gz)
      const r = await uploadTelegramDocument(cfg.tg_token, cfg.tg_chat_id, file, name);
      console.log(`✅ Telegram — ${name} (${size} bytes · parts ${r.parts || 1})`);
      ok++;
    } catch (e) {
      console.error(`❌ Telegram — ${e.message}`);
    }
  }
  if (hasMega) {
    tried++;
    try {
      await uploadMegaFile(cfg, file, name, size);
      console.log(`✅ MEGA — ${name}`);
      ok++;
    } catch (e) {
      console.error(`❌ MEGA — ${e.message}`);
    }
  }
  console.log(`== off-site — အောင် ${ok}/${tried} · ${name} (${(size / 1048576).toFixed(2)} MB)`);
  process.exitCode = ok > 0 ? 0 : 1;
} finally {
  // pg pool ကို ပိတ်မှ process ကုန်မည် (မဟုတ်လျှင် cron က မ ပြီးဘဲ ဆွဲထားမည်)
  try { await pool.end(); } catch { /* မ ဆိုးရွား */ }
}
