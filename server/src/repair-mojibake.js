// One-time maintenance script — မြန်မာစာ ဖိုင်နာမည်များ ပျက်နေသော (mojibake) မှတ်တမ်းများကို ပြုပြင်သည်
// အသုံးပြုပုံ:  node src/repair-mojibake.js   (server/ အောက်မှ)
// ဘေးကင်းသည် — ပျက်စီးသည်ဟု သေချာသော စာလုံးများသာ ပြုပြင်သည် (U+FFFD ရှိလျှင် မပြောင်း)
import pg from 'pg';
import { fixMojibake } from './middleware/upload.js';
import { loadServerEnv } from './lib/loadEnv.js';

// .env ကို process env ထက် ဦးစားပေး (cwd ကို မမှီခိုဘဲ server/.env ကို absolute path ဖြင့် တွေ့သည်)
loadServerEnv();

const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();

let total = 0;
for (const t of ['property_media', 'client_media', 'transaction_media']) {
  const r = await c.query(`SELECT id, original_name FROM ${t}`);
  let fixed = 0;
  for (const row of r.rows) {
    const n = fixMojibake(row.original_name);
    if (n !== row.original_name) {
      await c.query(`UPDATE ${t} SET original_name = $2 WHERE id = $1`, [row.id, n]);
      fixed++;
      console.log(`${t} #${row.id}: ${JSON.stringify(row.original_name)} → ${JSON.stringify(n)}`);
    }
  }
  console.log(`${t}: fixed ${fixed} of ${r.rows.length}`);
  total += fixed;
}
console.log(`Done — total fixed: ${total}`);
await c.end();
