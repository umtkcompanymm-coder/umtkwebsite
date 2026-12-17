#!/usr/bin/env node
// ============================================================
//  🧹 Test DB sweeper — `npm test` မစမီ တစ်ကြိမ် run သည်
// ------------------------------------------------------------
//  အသုံးပြုပုံ — `npm test` / `npm run test:guards` (run-tests.mjs) မှ အလိုအလျောက် ·
//              ကိုယ်တိုင် run လိုလျှင် `cd server && node test/sweep-test-dbs.mjs`
//
//  ဘာလုပ်သည် — ကွက်ကျန်ခဲ့သော test DB များ (`realestate_test` · `realestate_test_<pid>`) ကို ဖျက်သည်။
//  test ဖိုင် (worker) တိုင်း ကိုယ်ပိုင် DB သုံးသဖြင့် run တစ်ခု ကြားဖြတ် ရပ်လျှင် (Ctrl+C ·
//  watchdog · process crash) ကိုယ့် DB ကို ပြန်မဖျက်နိုင်ဘဲ ကျန်ခဲ့သည် — ထို့ကြောင့် မစမီ ရှင်းသည်။
//
//  ⚠️ run တစ်ခုလုံးကို test-run lock က ကာကွယ်သည် — lock မရလျှင် sweep မလုပ်။
//  shared sweep function သည် lock ကို မယူပါ; ဤ entrypoint သည် direct-sweep lock ကို တစ်ကြိမ်သာ ယူသည်။
// ============================================================
import { acquireTestRunLock, releaseTestRunLock, resolveTestRunLockPath } from './test-run-lock.mjs';
import { sweepStaleTestDbs } from './helpers.js';

let lock = null;
try {
  lock = acquireTestRunLock({ kind: 'direct-sweep', lockPath: resolveTestRunLockPath() });
} catch (e) {
  console.error(`❌ test DB sweep lock မရပါ — ${e.message || e}`);
  process.exit(1);
}

try {
  const { dropped, skipped } = await sweepStaleTestDbs();
  console.log(
    dropped.length
      ? `🧹 ကွက်ကျန်ခဲ့သော test DB ${dropped.length} ခု ရှင်းပြီး — ${dropped.join(', ')}`
      : '🧹 ကွက်ကျန်ခဲ့သော test DB မရှိပါ'
  );
  if (skipped.length) {
    console.log(`ℹ️ ကျော်ထားသော test DB ${skipped.length} ခု — ${skipped.map((s) => `${s.datname} (${s.reason})`).join(', ')}`);
  }
} catch (e) {
  // DB မရှိသည့် စက် (static/unit-only run) တွင် မပေါက်စေရ — ကျန် test များ ဆက်လက် run နိုင်ရမည်
  console.warn(`⚠️ test DB ရှင်းလို့ မရပါ (${e.message || e.code || 'connection failed'}) — ဆက်လက်သည်`);
} finally {
  try {
    releaseTestRunLock(lock);
  } catch (e) {
    console.error(`❌ test DB sweep lock release မအောင်မြင် — ${e.message || e}`);
    process.exit(1);
  }
}
