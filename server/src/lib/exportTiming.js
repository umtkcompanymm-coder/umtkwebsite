// ============================================================
//  ⏱️ Export route timing — WAN RTT ကို server-side phase မှ ခွဲထုတ်ရန်
// ------------------------------------------------------------
//  ပြဿနာ (§13) — export latency ကို browser မှ တိုင်းသဖြင့် WAN RTT + download
//  ပါ ပါနေသည်။ server-side ကို ခွဲ မ တိုင်းနိုင်လျှင် "နှေးသည်မှာ server လား
//  ကွန်ရက် လား" ကို မ ပြနိုင်ပါ။
//
//  ဤ module က **request တစ်ခုစီ** ၏ phase များကို AsyncLocalStorage ဖြင့်
//  စုပြီး `Server-Timing` header ပြန်ပေးသည် (browser DevTools → Network →
//  Timing တွင် တိုက်ရိုက် မြင်; curl / soak script ကလည်း ဖတ်နိုင်)။
//    · `data`  — DB row များ ဆွဲချိန် (route)
//    · `buildq` — PDF build slot (PDF_BUILD_LIMIT) လွတ်သည်အထိ စောင့်ချိန် (`pdf.js`)
//    · `build` — main thread တွင် HTML string ဆောက်ချိန် (`pdf.js`)
//    · `queue` — CPU pool တွင် worker လွတ်သည်အထိ စောင့်ချိန် (`cpuPool`)
//    · `cpu`   — worker က အလုပ် တကယ် လုပ်ချိန် (Chrome render / exceljs)
//    · `prep`  — request စ → ပထမ byte ပို့ခါနီး = server-side တစ်ခုလုံး
//                (send/download မ ပါ)
//  ⇒ `client total − prep` = ကွန်ရက် (WAN RTT + download) + client overhead
//
//  ⚠️ phase များကို header မပို့မီ ပြီးရမည် — file stream စပြီးလျှင် header မ ပြောင်းနိုင်။
// ============================================================
import { AsyncLocalStorage } from 'node:async_hooks';

const als = new AsyncLocalStorage();

/** လက်ရှိ request ၏ timing (request အပြင် ဖြစ်လျှင် null) */
export function currentTiming() {
  return als.getStore() || null;
}

export function startTiming(label) {
  return { label, t0: performance.now(), phases: new Map() };
}

/**
 * လက်ရှိ request ၏ phase တစ်ခုသို့ အချိန် ထည့်သည် (ထပ် ထည့်လျှင် ပေါင်း)။
 * request context မ ရှိလျှင် (job/cron/worker) ဘာမ မ လုပ် — ခေါ်သူက စစ်ရန် မလို။
 */
export function addPhase(name, ms) {
  addPhaseTo(als.getStore(), name, ms);
}

/**
 * timing object တစ်ခုသို့ တိုက်ရိုက် ထည့်သည် — worker message callback တွင် ALS store မ ရှိတော့သဖြင့်
 * job နှင့်အတူ ယူထားသည့် timing ကို ဤ function ဖြင့် ပြန်လည် ရေးရသည်။
 */
export function addPhaseTo(t, name, ms) {
  if (!t || !(ms >= 0)) return;
  t.phases.set(name, (t.phases.get(name) || 0) + ms);
}

const ORDER = ['data', 'buildq', 'build', 'queue', 'cpu'];

/** header တန်ဖိုး — `data;dur=12.1, build;dur=0.0, queue;dur=0.3, cpu;dur=21.4, prep;dur=38.0` */
export function serverTimingValue(t) {
  const parts = [];
  for (const name of ORDER) {
    const v = t.phases.get(name);
    if (v != null) parts.push(`${name};dur=${v.toFixed(1)}`);
  }
  parts.push(`prep;dur=${(performance.now() - t.t0).toFixed(1)}`);
  return parts.join(', ');
}

/** ops log — journal တွင် export တစ်ခုစီ၏ phase ကို ကျန်စေရ */
export function logTiming(t, status) {
  const list = [...ORDER.map((n) => [n, t.phases.get(n)])]
    .filter(([, v]) => v != null)
    .map(([n, v]) => `${n}=${v.toFixed(1)}`);
  const prep = (performance.now() - t.t0).toFixed(1);
  console.log(`[export-timing] ${status} ${t.label} · ${list.join(' ')} prep=${prep} ms`);
}

/**
 * Export/download route များအတွက် Express middleware — header ကို
 * `writeHead` ချိန်တွင် တပ်သည် (route ကို မ ပြင်ရဘဲ phase အားလုံး ပါလာသည်)။
 */
export function exportTimingMiddleware(req, res, next) {
  if (!/\/(export|download)(\/|$)/.test(req.path)) return next();
  const t = startTiming(`${req.method} ${req.path}`);
  const origWriteHead = res.writeHead;
  res.writeHead = function writeHeadWithTiming(...args) {
    try {
      if (!res.headersSent) res.setHeader('Server-Timing', serverTimingValue(t));
    } catch { /* header မ ရေးနိုင်လျှင် export ကို မ ရပ်ရ */ }
    return origWriteHead.apply(this, args);
  };
  res.once('finish', () => logTiming(t, res.statusCode));
  als.run(t, next);
}
