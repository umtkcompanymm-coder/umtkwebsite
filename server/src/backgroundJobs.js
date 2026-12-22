import { startCloudAutoBackup } from './routes/backup.js';
import { startTempSweeper } from './lib/tempArtifacts.js';
import { sweepOrphanedSessions } from './lib/importSessions.js';
import { runAlertJob } from './lib/propertyAlerts.js';
import { startViewLogCleanup } from './lib/views.js';
import { startAuditLogCleanup } from './lib/retention.js';
import { runFollowUpReminders } from './lib/followUpReminders.js';
import { runPlanExpiryReminders } from './lib/planExpiryReminders.js';
import { isReadOnlyStartup } from './lib/readOnlyStartup.js';

// Recurring background-job registration — extracted from index.js (MA-01 Phase 6).
// Behavior, registration order, scheduling intervals, arguments, gate usage,
// logging, and error handling are preserved exactly.
export function registerBackgroundJobs({ gate }) {
  // 🔒 MA-06 Phase 6E — defense in depth: never register jobs in read-only mode.
  if (isReadOnlyStartup()) {
    console.log('[background-jobs] skipped (MA06_READ_ONLY_STARTUP=1)');
    return;
  }
  // Cloud Auto Backup — cloud ကိုပဲ (Telegram/MEGA) — server စတင်ပြီးနောက် ၅ မိနစ်မှ ပထမဆုံးအကြိမ်
  startCloudAutoBackup({ wrap: gate('cloud-auto-backup', 20 * 60 * 60 * 1000) }).catch((e) => { console.error('[cloud-backup] scheduler startup failed:', e?.message || String(e)); });
  // 🗂️ Temp artifact sweeper — backup ZIP / PDF / report temp များ crash ကြောင့် ကွက်ကျန်ခဲ့ပါက
  // boot ချိန် + ၃ နာရီတစ်ခါ အလိုအလျောက် ရှင်းသည် (uploads/ နှင့် DB ကို လုံးဝ မထိ)
  startTempSweeper({ wrap: gate('temp-sweeper', 150 * 60 * 1000) });
  // 🗂️ QGIS import staging — crash/restart ကြောင့် ကွက်ကျန်ခဲ့သော session ဖိုဒါများကို boot ချိန် တစ်ကြိမ် ရှင်းသည်
  // (အသက်ရှင်နေသော session များကို မထိပါ — TTL ၏ ၂ ဆ ထက် ဟောင်းသည့် ဖိုဒါများသာ)
  sweepOrphanedSessions()
    .then((r) => { if (r.removed) console.log(`[temp] swept ${r.removed} orphaned import session(s)`); })
    .catch(() => {});
  // Property Alerts — စာရင်းအသစ် အကြောင်းကြားချက် — ၁၀ မိနစ်တစ်ခါ
  // (server restart ဖြစ်လျှင် ၂၄ နာရီအတွင်း စာရင်းများကို ပြန်စစ်၍ လွတ်သွားသော အကြောင်းကြားချက် ရှိလျှင် ပို့ပေးသည်)
  const ALERT_INTERVAL = 10 * 60 * 1000;
  const alertsJob = gate('property-alerts', 8 * 60 * 1000)(runAlertJob);
  alertsJob().catch(() => {});
  setInterval(alertsJob, ALERT_INTERVAL);
  // Follow-up အလိုအလျောက် သတိပေးချက် — ရက်ကျော်နေသော follow-ups — နာရီတိုင်း
  const followUpJob = gate('follow-up', 50 * 60 * 1000)(runFollowUpReminders);
  followUpJob().catch(() => {});
  setInterval(followUpJob, 60 * 60 * 1000);
  // Plan ကုန်ခါနီး အကြောင်းကြားချက် — portal အကောင့် plan_until မကုန်မီ 30/7/1 ရက်ကျန်ချိန် — နာရီတိုင်း
  // (plan_expiry_notifications ဇယားက duplicate မပို့စေရန် ကာကွယ်သည် — server restart ဖြစ်လျှင်လည်း လွတ်သွားသော သတိပေးချက် ရှိလျှင် ပို့ပေးသည်)
  const planExpiryJob = gate('plan-expiry', 50 * 60 * 1000)(runPlanExpiryReminders);
  planExpiryJob().catch(() => {});
  setInterval(planExpiryJob, 60 * 60 * 1000);
  // View-log အဟောင်းများ ရှင်းလင်း — ၆ နာရီတစ်ခါ (L-7 — ယခင် 5%-probability နည်း အစား background job)
  startViewLogCleanup({ wrap: gate('viewlog-cleanup', 5 * 60 * 60 * 1000) });
  // 🗄️ activity_logs အဟောင်း ရှင်းလင်း — ၂၄ နာရီတစ်ခါ (AUDIT_LOG_RETENTION_DAYS — default 365)
  startAuditLogCleanup({ wrap: gate('auditlog-cleanup', 23 * 60 * 60 * 1000) });
}