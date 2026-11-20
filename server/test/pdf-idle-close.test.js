// ============================================================
//  🕰️ PDF_IDLE_MS — shared Chrome idle timeout guard (2026-11-20)
// ------------------------------------------------------------
//  Photo/PDF တစ်ခါ ခေါ်ပြီးနောက် Puppeteer Chrome သည် ~200–300 MB ကိုင်ထားသည်။
//  ဤ guard က စစ်သည် —
//    (၁) `PDF_IDLE_MS` ဖတ်ပုံ (default 5 မိနစ် · 0 = ပိတ် · အနည်းဆုံး ၁ စက္ကန့်)
//    (၂) idle timer က `unref()` ဖြစ်ပြီး worker thread ထဲတွင် မ ဖွင့်ကြောင်း
//    (၃) CPU pool ရှိလျှင် `closeWorkerBrowsers()` (pool ကို မ ရပ်) · မရှိလျှင် `closeSharedBrowser()`
//    (၄) တကယ် local တွင် — PDF တစ်ခု ထုတ်ပြီး idle ကြာလျှင် Chrome ပိတ် · ထပ် ထုတ်လျှင်
//        lazy ပြန်ဖွင့်ပြီး PDF ရကြောင်း (real Chrome)
// ============================================================
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SERVER_DIR = new URL('..', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, SERVER_DIR), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('PDF_IDLE_MS — static wiring', () => {
  const src = read('src/lib/pdf-html.js');
  const poolSrc = read('src/lib/cpuPool.js');

  it('`PDF_IDLE_MS` env ကို ဖတ်ပြီး default ၅ မိနစ် · 0 = ပိတ် · အနည်းဆုံး ၁ စက္ကန့်', () => {
    assert.match(src, /const PDF_IDLE_MS = \(\(\) => \{/);
    assert.match(src, /return 5 \* 60_000;/);
    assert.match(src, /if \(n === 0\) return 0;/);
    assert.match(src, /return Math\.max\(1_000, Math\.round\(n\)\);/);
  });

  it('idle timer က unref + worker thread ထဲ မ ဖွင့်ရ', () => {
    assert.match(src, /idleTimer\.unref\?\.\(\)/);
    assert.match(src, /function armIdleTimer\(\) \{\s*\n\s*if \(!isMainThread \|\| PDF_IDLE_MS === 0\) return;/);
    assert.match(src, /const track = isMainThread && PDF_IDLE_MS > 0;/);
  });

  it('pool ရှိလျှင် closeWorkerBrowsers · main browser ရှိလျှင် closeLocalBrowser (pool ကို မ ရပ်)', () => {
    assert.match(src, /if \(cpuPoolEnabled\(\)\) \{\s*\n\s*const r = await closeWorkerBrowsers\(\{ waitMs: 4000 \}\);/);
    assert.match(src, /if \(browserPromise\) \{\s*\n\s*const r2 = await closeLocalBrowser\(\);/);
    assert.match(poolSrc, /export async function closeWorkerBrowsers\(/);
    // idle လမ်းကြောင်းက shutdownCpuPool (အပြီးအပိုင် ပိတ်) ကို မ ခေါ်ရ
    const idle = src.slice(src.indexOf('async function closeIdleBrowserNow'), src.indexOf('function armIdleTimer'));
    assert.ok(!/shutdownCpuPool|closeSharedBrowser/.test(idle), 'idle close က pool/shared shutdown ကို မ ခေါ်ရ');
  });

  it('closeWorkerBrowsers က pool ကို မ ရပ်ရ (shuttingDown မ ပြောင်း) · အလုပ်လုပ်နေသော worker ကို မ ထိရ', () => {
    const at = poolSrc.indexOf('export async function closeWorkerBrowsers');
    assert.ok(at > -1, 'closeWorkerBrowsers မ ရှိ');
    const body = poolSrc.slice(at, poolSrc.indexOf('\n}', at));
    assert.ok(!/shuttingDown = true/.test(body), 'pool ကို ရပ်လိုက်လျှင် နောက် export လုံးဝ မ လုပ်နိုင်တော့ပါ');
    assert.match(body, /!r\.job/, 'အလုပ်လုပ်နေသော worker ကို မ ပိတ်ရ');
  });

  it('render entry point များ idle clock ကို လှုပ်ရှားရမည်', () => {
    assert.match(src, /export async function htmlToPdfFile[\s\S]{0,220}withRenderTracking\(async \(\) => \{/);
    assert.match(src, /export async function htmlToPdfDirect[\s\S]{0,160}withRenderTracking\(/);
    assert.match(src, /export async function renderHtmlPng[\s\S]{0,160}withRenderTracking\(/);
    assert.match(src, /\.finally\(\(\) => \{ if \(activeRenders === 0\) armIdleTimer\(\); \}\)/);
  });
});

describe('PDF_IDLE_MS — တကယ် local စမ်း (real Chrome)', () => {
  let mod = null;
  let chromeOk = true;

  it('PDF ထုတ် → idle ကြာ → Chrome ပိတ် → ထပ် ထုတ်လျှင် lazy ပြန်ဖွင့်', { timeout: 120_000 }, async () => {
    process.env.CPU_POOL = '0';              // main-thread browser (ရိုးရှင်း · worker မ လို)
    process.env.PDF_IDLE_MS = '1500';
    mod = await import('../src/lib/pdf-html.js');

    const s0 = mod._pdfIdleStats();
    assert.equal(s0.idle_ms, 1500, 'PDF_IDLE_MS=1500 ဖတ်ရမည်');
    assert.equal(s0.closed, 0);

    let first;
    try {
      first = await mod.htmlToPdfDirect('<p style="font-size:20px">idle test</p>');
    } catch (e) {
      chromeOk = false;
      console.log('   (Chrome မ ရနိုင် — functional အပိုင်း ကျော်:', e.message, ')');
      return;
    }
    assert.ok(first.length > 100, 'PDF buffer ရမည်');
    const s1 = mod._pdfIdleStats();
    assert.equal(s1.active, 0, 'render ပြီးလျှင် active=0');
    assert.equal(s1.timer_armed, true, 'idle timer ဖွင့်ထားရမည်');

    // idle 1.5s + browser close (အနည်းဆုံး 2.5s race) ⇒ စောင့်ဆဲ အချိန်တိုင် ဖြစ်တတ်သဖြင့် poll လုပ်သည်
    const deadline = Date.now() + 15_000;
    while (mod._pdfIdleStats().closed === 0 && Date.now() < deadline) await sleep(250);
    const s2 = mod._pdfIdleStats();
    assert.equal(s2.closed, 1, 'idle ပြီးလျှင် Chrome တစ်ကြိမ် ပိတ်ရမည်');
    assert.equal(s2.last_close_via, 'idle');
    assert.equal(s2.timer_armed, false, 'ပိတ်ပြီးနောက် timer မ ကျန်ရ');

    // lazy ပြန်ဖွင့် — ထပ် ထုတ်နိုင်ရမည်
    const second = await mod.htmlToPdfDirect('<p style="font-size:20px">again</p>');
    assert.ok(second.length > 100, 'idle ပြီးနောက် ထပ် ထုတ်နိုင်ရမည် (lazy relaunch)');
    assert.equal(mod._pdfIdleStats().active, 0);
  });

  after(async () => {
    if (mod && chromeOk) await mod.closeSharedBrowser().catch(() => {});
  });
});
