// ============================================================
//  Scheduler gate — job function တစ်ခုကို leader-lock ဖြင့် ပတ်ပေးသည်
// ------------------------------------------------------------
//  ဘာကြောင့် ခွဲထားသည် — `index.js` ထဲတွင် တိုက်ရိုက် ရေးလျှင် စမ်းလို့ မရ
//  (index.js က server ကို စတင်သည် · DB/Redis လိုသည်)။ ဤ helper သည်
//  `lock` ကို inject လုပ်နိုင်သဖြင့် fake lock ဖြင့် unit test လုပ်နိုင်သည်။
//
//  အသုံးပြုပုံ —
//    const gated = createSchedulerGate({ lock: schedulerLock, disabled: SINGLE_INSTANCE });
//    const gatedAlerts = gated('property-alerts', 8 * 60 * 1000);   // (fn) => fn
//    setInterval(gatedAlerts(runAlertJob), 10 * 60 * 1000);
//
//  · `disabled` (index.js တွင် `SINGLE_INSTANCE=1`) ဖြစ်လျှင် fn ကို
//    ပြောင်းလဲဘဲ ပြန်ပေးသည် — lock လုံးဝ မ စစ် (rollback လမ်း)
//  · lock မ ရလျှင် `withLeader` က fn ကို မ ခေါ်သဖြင့် duplicate မ ဖြစ်
//  · ပြန်ရသည့် function သည် promise ပြန်သည် — ခေါ်သူက `.catch()` ထားရမည်
// ============================================================

/**
 * @param {object} opts
 * @param {{ withLeader: (job:string, ttlMs:number, fn:Function) => Promise<any> }} opts.lock
 * @param {boolean} [opts.disabled] true = lock မ သုံး (single instance / rollback)
 * @returns {(job: string, ttlMs: number) => (fn: Function) => Function}
 */
export function createSchedulerGate({ lock, disabled = false } = {}) {
  return function gate(job, ttlMs) {
    return function wrap(fn) {
      if (disabled) return fn;
      // job အမည်/ttl ကို boot ချိန်တွင် တစ်ခါ သတ်မှတ်ပြီး — tick တိုင်း တူညီသည်
      return () => lock.withLeader(job, ttlMs, fn);
    };
  };
}

export default createSchedulerGate;
