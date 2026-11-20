// ============================================================
//  ⚙️ CPU worker — CPU-bound task များကို main event loop မှ ခွဲထုတ်ထားသော thread
// ------------------------------------------------------------
//  Task တိုင်းကို **lazy import** လုပ်သည် — xlsx တစ်ခုတည်း လုပ်သည့် worker က
//  Puppeteer/Chrome module များကို မ ဆွဲစေရ (memory/startup)။
//
//  ⚠️ worker ထဲတွင် DB pool ကို တစ် connection သာ ခွင့်ပြု — images.js → db.js ကို
//  ဆွဲမိလျှင် worker တိုင်း connection ၂၀ ဖွင့်မိပြီး PostgreSQL max_connections ကျော်နိုင်သည်။
// ============================================================
import { parentPort } from 'node:worker_threads';

process.env.PG_POOL_MAX = process.env.PG_POOL_MAX || '1';

/** Buffer → transfer လုပ်နိုင်သော Uint8Array (Buffer pool slice ကို detach မ ဖြစ်စေရ) */
function transferable(buf) {
  return new Uint8Array(buf);
}

const handlers = {
  // ---------- ExcelJS ----------
  'xlsx.buffer': async ({ sheets }) => {
    const m = await import('../lib/excel.js');
    return { buf: transferable(await m.xlsxBufferDirect({ sheets })) };
  },
  'xlsx.file': async ({ sheets }) => {
    const m = await import('../lib/excel.js');
    return { value: await m.xlsxFileDirect({ sheets }) };
  },
  'xlsx.read': async ({ buffer }) => {
    const m = await import('../lib/excel.js');
    return { value: await m.readSheetDirect(Buffer.from(buffer)) };
  },

  // ---------- Puppeteer / Chromium ----------
  'pdf.file': async ({ html, footer, outPath, pdf }) => {
    const m = await import('../lib/pdf-html.js');
    return { value: await m.htmlToPdfFileDirect(html, { footer, outPath, pdf }) };
  },
  'pdf.buffer': async ({ html, footer, pdf }) => {
    const m = await import('../lib/pdf-html.js');
    return { buf: transferable(await m.htmlToPdfDirect(html, { footer, pdf })) };
  },
  'pdf.watermark': async ({ filePath, logoBuf, companyName, opts }) => {
    const m = await import('../lib/images.js');
    return { value: await m.applyPdfWatermarkDirect(filePath, logoBuf, companyName, opts) };
  },
  'render.png': async ({ html, selector }) => {
    const m = await import('../lib/pdf-html.js');
    const buf = await m.renderHtmlPngDirect(html, selector);
    return buf ? { buf: transferable(buf) } : { value: null };
  },
  'pdf.warm': async () => {
    const m = await import('../lib/pdf-html.js');
    await m.warmUpPdfDirect();
    return { value: true };
  },

  // ---------- sharp (thumbnail / logo) ----------
  'image.thumb': async ({ input, filename }) => {
    const m = await import('../lib/images.js');
    return { value: await m.makePhotoThumbDirect(input, filename) };
  },
  // ---------- test helper (pool wiring ကို စမ်းရန်) ----------
  'cpu.echo': async ({ value, delayMs = 0 }) => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    return { value: { value, thread: 'worker' } };
  },
};

parentPort.on('message', async ({ id, type, payload }) => {
  // 🔴 Shutdown — Chrome က ဤ **worker thread** ထဲတွင် ရှိသည်။ thread ကို terminate() လုပ်ရုံဖြင့်
  // Chrome child process က orphan ဖြစ်ကျန်သည် (systemd က restart တိုင်း "left-over process (chrome)")။
  // ထို့ကြောင့် ရပ်မည့်အခါ browser ကို worker ကိုယ်တိုင် ပိတ်ရမည် — pool က ack ကို စောင့်သည်။
  if (type === 'cpu.shutdown') {
    try {
      const m = await import('../lib/pdf-html.js');
      await Promise.race([
        m.closeSharedBrowser(),
        new Promise((r) => setTimeout(r, 2500)),
      ]);
      parentPort.postMessage({ id, ok: true, value: true });
    } catch (e) {
      parentPort.postMessage({ id, ok: true, value: false });
    }
    return;
  }
  const fn = handlers[type];
  if (!fn) {
    parentPort.postMessage({ id, ok: false, error: `unknown cpu task: ${type}` });
    return;
  }
  // ⏱️ handler ကြာချိန် — pool က export ၏ `cpu` phase အဖြစ် သုံးသည်
  const t0 = performance.now();
  try {
    const out = await fn(payload || {});
    const msg = { id, ok: true, value: out.value, ms: performance.now() - t0 };
    const transfer = [];
    if (out.buf) {
      msg.buf = out.buf;
      transfer.push(out.buf.buffer);
    }
    parentPort.postMessage(msg, transfer);
  } catch (e) {
    parentPort.postMessage({ id, ok: false, error: e?.message || String(e), ms: performance.now() - t0 });
  }
});
