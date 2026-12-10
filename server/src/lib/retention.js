// ============================================================
//  🗄️ Data retention — activity_logs အဟောင်း ရှင်းလင်းခြင်း
// ------------------------------------------------------------
//  ဘာကြောင့် — activity_logs သည် အသုံးပြုသူ အမည် · IP · UA ပါသဖြင့်
//  ကိုယ်ရေးအချက်အလက် ဖြစ်သည်။ ကာလ အကန့်အသတ် မရှိ သိမ်းထားလျှင်
//  ဒေတာ ပမာဏနှင့် ပေါက်ကြားမှု အန္တရာယ် တိုးသည် (privacy retention မူ)။
//  view log (၃၀ ရက် · lib/views.js) နှင့် ပုံစံ တူ job ဖြစ်သည်။
//
//  · ကာလ — env `AUDIT_LOG_RETENTION_DAYS` (default 365 · အနည်းဆုံး 30)
//    ဥပမာ ရှည်ထားလိုလျှင် 730 · 0/မမှန်လျှင် default သုံးသည်
//  · ဖျက်ခြင်း — run တိုင်း ကာလကျော် row များသာ (index: created_at DESC)
//  · scheduler leader-lock (`wrap`) — instance ၂ ခု တွင် တစ်ချိန်တည်း မဖျက်ရ
// ============================================================
import { query } from '../db.js';

export const DEFAULT_AUDIT_RETENTION_DAYS = 365;
const MIN_DAYS = 30;
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // တစ်ရက် တစ်ချက်

/** env မှ ကာလ (ရက်) — မမှန်/အတိုလွန်းလျှင် default */
export function auditRetentionDays() {
  const n = parseInt(process.env.AUDIT_LOG_RETENTION_DAYS || '', 10);
  return Number.isFinite(n) && n >= MIN_DAYS ? n : DEFAULT_AUDIT_RETENTION_DAYS;
}

/**
 * ကာလကျော် activity_logs ကို ဖျက်သည်။
 * @param {{ days?: number }} [opts]
 * @returns {Promise<number>} ဖျက်လိုက်သည့် row အရေအတွက်
 */
export async function runAuditLogCleanup({ days = auditRetentionDays() } = {}) {
  try {
    const r = await query(
      `DELETE FROM activity_logs WHERE created_at < now() - ($1::int * interval '1 day')`,
      [days]
    );
    const n = r.rowCount || 0;
    if (n > 0) console.log(`[retention] activity_logs — ${n} row (ကာလ ${days} ရက် ကျော်) ဖျက်ပြီး`);
    return n;
  } catch (e) {
    // cleanup မအောင်လျှင် server အလုပ်ကို မထိခိုက်စေရ — log သာ
    console.error('[retention] activity_logs cleanup failed:', e.message);
    return 0;
  }
}

/**
 * @param {object} [opts]
 * @param {(fn: Function) => Function} [opts.wrap] — index.js က scheduler leader-lock ဖြင့် ပတ်ရန်
 */
export function startAuditLogCleanup({ wrap = null } = {}) {
  const run = wrap ? wrap(runAuditLogCleanup) : runAuditLogCleanup;
  // boot ပြီး ၁၅ မိနစ်အကြာ ပထမဆုံး (DB setup/backup နှင့် မရှုပ်စေရန်)
  const firstMs = parseInt(process.env.AUDIT_CLEANUP_FIRST_MS || '', 10);
  const first = setTimeout(() => {
    run();
    setInterval(() => run(), CLEANUP_INTERVAL_MS).unref();
  }, Number.isFinite(firstMs) && firstMs >= 0 ? firstMs : 15 * 60 * 1000);
  first.unref();
}
