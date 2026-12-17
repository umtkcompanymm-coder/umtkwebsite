// Graceful shutdown — MEGA session cleanup + PDF (Chromium) child process cleanup.
// Extracted from index.js (MA-01 Phase 5). Behavior/timing preserved.
export function registerShutdownHandlers({ closeMega, closeSharedBrowser }) {
  const shutdown = () => {
    console.log('shutting down…');
    closeMega();
    // PDF (Chromium) child process ကို ပိတ်သည် — မပိတ်လျှင် restart တိုင်း Chrome တစ်ခုစီ ကျန်နေပြီး
    // memory စုပုံလာသည် (dynamic import — PDF_WARM=0 ဖြင့် puppeteer ကို လုံးဝ မဆွဲစေရ)
    // ⚠️ ယခင် 4s race သည် pool ၏ 5s wait ကို ဖြတ်သဖြင့် browser.close() မ ရောက်ဘဲ
    // Chrome ကျန်ခဲ့သည် (systemd "left-over process (chrome)")။ ယခု worker များကို
    // browser ပိတ်ခိုင်းပြီး (ack 3s) မှ ရပ်သည် — စုစုပေါင်း 10s အထိ ခွင့်ပြု။
    const cleanup = (typeof closeSharedBrowser === 'function')
      ? closeSharedBrowser()
      : import('./pdf-html.js').then((m) => m.closeSharedBrowser());
    Promise.race([
      Promise.resolve(cleanup).then(() => {}).catch(() => {}),
      new Promise((r) => setTimeout(r, 10_000)),
    ]).finally(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
