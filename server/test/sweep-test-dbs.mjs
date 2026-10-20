#!/usr/bin/env node
// ============================================================
//  🧹 Test DB sweeper — `npm test` မစမီ တစ်ကြိမ် run သည်
// ------------------------------------------------------------
//  အသုံးပြုပုံ — `npm test` / `npm run test:guards` (package.json) မှ အလိုအလျောက် ·
//              ကိုယ်တိုင် run လိုလျှင် `cd server && node test/sweep-test-dbs.mjs`
//
//  ဘာလုပ်သည် — ကွက်ကျန်ခဲ့သော test DB များ (`realestate_test` · `realestate_test_<pid>`) ကို ဖျက်သည်။
//  test ဖိုင် (worker) တိုင်း ကိုယ်ပိုင် DB သုံးသဖြင့် run တစ်ခု ကြားဖြတ် ရပ်လျှင် (Ctrl+C ·
//  watchdog · process crash) ကိုယ့် DB ကို ပြန်မဖျက်နိုင်ဘဲ ကျန်ခဲ့သည် — ထို့ကြောင့် မစမီ ရှင်းသည်။
//
//  ⚠️ worker တိုင်း ဤ sweeper ကို မ run ပါ — တစ်ပြိုင်နက် run နေသည့် အခြား worker ၏ DB ကို
//     ဖျက်မိမည် (ထို့ကြောင့် run တစ်ခု မစမီ တစ်ကြိမ်သာ)။
// ============================================================
import { sweepStaleTestDbs } from './helpers.js';

try {
  const dropped = await sweepStaleTestDbs();
  console.log(
    dropped.length
      ? `🧹 ကွက်ကျန်ခဲ့သော test DB ${dropped.length} ခု ရှင်းပြီး — ${dropped.join(', ')}`
      : '🧹 ကွက်ကျန်ခဲ့သော test DB မရှိပါ'
  );
} catch (e) {
  // DB မရှိသည့် စက် (static/unit-only run) တွင် မပေါက်စေရ — ကျန် test များ ဆက်လက် run နိုင်ရမည်
  console.warn(`⚠️ test DB ရှင်းလို့ မရပါ (${e.message || e.code || 'connection failed'}) — ဆက်လက်သည်`);
}
