// ============================================================
//  ⚙️ CPU pool — CPU-bound အလုပ်များ worker thread ပေါ် တကယ် ရောက်ကြောင်း guard
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် (2026-11-18) — Puppeteer PDF · ExcelJS xlsx · pdf-lib watermark · sharp
//  thumbnail များသည် main event loop ပေါ်တွင် ပြေးသဖြင့် export တစ်ခု လုပ်နေစဉ်
//  API တစ်ခုလုံး (health · login · listing) ရပ်နေခဲ့သည်။ ဤ test က —
//   ① pool က တကယ် worker thread ထဲ ပြေးကြောင်း
//   ② lib တိုင်း (excel · pdf-html · images) က pool မှတဆင့် dispatch ကြောင်း
//   ③ worker registry တွင် task အမျိုးအစား အားလုံး ရှိကြောင်း
//   ④ CPU_POOL=0 ဖြင့် ပိတ်နိုင်ကြောင်း (inline fallback ကျန်ရှိကြောင်း)
//  ကို တိုက်စစ်သည်။ (Puppeteer ကို ဤ test တွင် မ run — Chrome မရှိသော CI တွင်လည်
//  guard မ ကျစေရ။ PDF လမ်းကြောင်းကို `task types` စစ်ချက်ဖြင့် ဖုံးသည်။)
// ============================================================
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  runTask,
  cpuPoolStats,
  _setMemGate, cpuPoolEnabled, shutdownCpuPool } from '../src/lib/cpuPool.js';
import { xlsxBuffer, xlsxBufferDirect } from '../src/lib/excel.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const WORKER_SRC = read('src/workers/cpuWorker.js');
const POOL_SRC = read('src/lib/cpuPool.js');

after(async () => { await shutdownCpuPool({ waitMs: 2000 }); });

describe('cpu pool — worker thread', () => {
  it('task သည် main thread မဟုတ်ဘဲ worker ထဲ ပြေးသည်', async () => {
    assert.equal(cpuPoolEnabled(), true, 'default တွင် pool ဖွင့်ထားရမည်');
    const r = await runTask('cpu.echo', { value: 42 });
    assert.equal(r.value, 42);
    assert.equal(r.thread, 'worker');
    assert.equal(cpuPoolStats().workers >= 1, true);
  });

  it('xlsx.buffer — worker မှ တရားဝင် xlsx (zip) ပြန်သည်', async () => {
    const buf = await runTask('xlsx.buffer', { sheets: [{ name: 'T', rows: [{ a: 1, b: 'မြန်မာ' }] }] });
    assert.ok(Buffer.isBuffer(buf) && buf.length > 500, 'xlsx buffer မ ရ');
    assert.equal(buf[0], 0x50); // 'P'
    assert.equal(buf[1], 0x4b); // 'K'  → PK zip = xlsx
  });

  it('xlsxBuffer (public) သည် pool မှတဆင့် တူညီသော ရလဒ် ပေးသည်', async () => {
    const sheets = [{ name: 'T', rows: [{ a: 1 }, { a: 2 }] }];
    const viaPool = await xlsxBuffer({ sheets });
    const inline = await xlsxBufferDirect({ sheets });
    assert.ok(Buffer.isBuffer(viaPool) && viaPool.length === inline.length);
    assert.equal(viaPool.subarray(0, 2).toString(), 'PK');
  });

  it('တစ်ပြိုင်နက် ၄ task — queue က အားလုံးကို ပြီးစီးစေသည် (တစ်ခုမှ ကျန်မ နေ)', async () => {
    const out = await Promise.all(Array.from({ length: 4 }, (_, i) => runTask('cpu.echo', { value: i, delayMs: 40 })));
    assert.deepEqual(out.map((r) => r.value).sort(), [0, 1, 2, 3]);
    const st = cpuPoolStats();
    assert.equal(st.queued, 0);
    assert.equal(st.busy, 0);
  });
});

describe('cpu pool — dispatch wiring (source guard)', () => {
  it('worker registry တွင် pdf/xlsx/render/thumb/watermark task အားလုံး ရှိရမည်', () => {
    for (const type of ['pdf.file', 'pdf.buffer', 'pdf.watermark', 'render.png', 'pdf.warm',
      'xlsx.buffer', 'xlsx.file', 'xlsx.read', 'image.thumb']) {
      assert.ok(WORKER_SRC.includes(`'${type}':`), 'worker registry တွင် မ တွေ့: ' + type);
    }
  });

  it('worker သည် DB pool ကို ၁ connection သာ ခွင့်ပြုရမည်', () => {
    // images.js → db.js ကို worker က ဆွဲမိလျှင် worker တိုင်း PG_POOL_MAX connections ဖွင့်မည်
    assert.ok(WORKER_SRC.includes("process.env.PG_POOL_MAX = process.env.PG_POOL_MAX || '1'"),
      'worker ထဲတွင် PG_POOL_MAX=1 မသတ်မှတ်ရသေး');
  });

  it('lib တိုင်းတွင် pool dispatch + inline fallback (*Direct) ရှိရမည်', () => {
    const excel = read('src/lib/excel.js');
    const pdf = read('src/lib/pdf-html.js');
    const img = read('src/lib/images.js');
    for (const [src, name] of [
      [excel, 'xlsxBufferDirect'], [excel, 'xlsxFileDirect'], [excel, 'readSheetDirect'],
      [pdf, 'htmlToPdfDirect'], [pdf, 'htmlToPdfFileDirect'], [pdf, 'renderHtmlPngDirect'],
      [img, 'makePhotoThumbDirect'], [img, 'applyPdfWatermarkDirect'],
    ]) {
      assert.ok(src.includes(`export async function ${name}`) || src.includes(`export const ${name}`),
        name + ' — inline fallback မ ရှိ (CPU_POOL=0 တွင် ကျမည်)');
      assert.ok(src.includes('cpuPoolEnabled()'), 'pool ကို မ စစ်ဘဲ ခေါ်နေသည် (' + name + ')');
    }
  });

  it('PDF/render task များကို CPU_PDF_PARALLEL (default 1 · ≤ pool size) ဖြင့် ကန့်သတ်ရမည်', () => {
    for (const t of ['pdf.file', 'pdf.buffer', 'render.png']) {
      assert.ok(POOL_SRC.includes(`'${t}': PDF_PARALLEL`), t + ' — PDF_PARALLEL ကို မ သုံး');
    }
    assert.ok(POOL_SRC.includes("'pdf.watermark': 1"), 'pdf.watermark က တစ်ခုချင်း ဆက်ဖြစ်ရမည် (memory)');
    assert.ok(POOL_SRC.includes("intEnv('CPU_PDF_PARALLEL', 1)"), 'default က ၁ ဖြစ်ရမည်');
    assert.ok(/Math\.min\(4, SIZE\)/.test(POOL_SRC), 'ကန့်သတ်ချက်ကို pool size ထက် မ ကျော်စေရ');
    assert.ok(POOL_SRC.includes("CPU_POOL !== '0'"), 'CPU_POOL=0 ဖြင့် ပိတ်နိုင်ရမည်');
  });

  it('cpuPoolStats — pdf ကန့်သတ်ချက်ကို ops မြင်ရမည်', () => {
    const st = cpuPoolStats();
    assert.ok(st.limits && typeof st.limits.pdf === 'number', 'limits.pdf မ ပါ');
    assert.equal(st.limits.pdf, 1, 'default က ၁ ဖြစ်ရမည်');
  });

  it('memory-aware gate — default 900MB · health တွင် ပြ · 0 = ပိတ်', () => {
    const st = cpuPoolStats();
    assert.equal(st.memGateMb, 900, 'default က 900MB ဖြစ်ရမည်');
    assert.equal(typeof st.memMb, 'number', 'memMb မ ပါ');
    assert.equal(typeof st.memGateHits, 'number', 'memGateHits မ ပါ');
    assert.ok(POOL_SRC.includes("'CPU_MEMORY_HIGH_MB', 900"), 'env key မ တွေ့');
    assert.ok(POOL_SRC.includes("'pdf.file', 'pdf.buffer', 'render.png'"), 'Chrome task စာရင်း မ တွေ့');
    assert.ok(/CPU_MEMORY_MAX_WAIT_MS/.test(POOL_SRC), 'deadlock ကာကွယ်ချက် မ ရှိ');
  });

  it('gate ပိတ်ထားလျှင် (mb=0) Chrome task ကို မ ဆိုင်းရမည်', async () => {
    // memory ကြီးဟု ပြနေသော်လည်း gate ပိတ်ထားလျှင် ချက်ချင်း ခွင့်ပြုရမည်
    _setMemGate({ mb: 0, reader: () => 99999 });
    const before = cpuPoolStats().memGateHits;
    await runTask('pdf.buffer', { html: '<p>gate-off</p>', footer: '', pdf: {} }).catch(() => {});
    const hits = cpuPoolStats().memGateHits;
    _setMemGate({ mb: 900, maxWaitMs: 300000, reader: null });
    assert.equal(hits, before, 'gate ပိတ်ထားလျှင် မ ဆိုင်းရ (memGateHits မ တိုးရ)');
  });

  it('gate ထိလျှင် ဆိုင်းပြီး max wait နောက် ဆက်လုပ်ရမည် (deadlock မ ဖြစ်ရ)', async () => {
    _setMemGate({ mb: 1, maxWaitMs: 500, reader: () => 5000 });
    const before = cpuPoolStats().memGateHits;
    const t = Date.now();
    await runTask('pdf.buffer', { html: '<p>gate-wait</p>', footer: '', pdf: {} }).catch(() => {});
    const ms = Date.now() - t;
    const hits = cpuPoolStats().memGateHits;
    _setMemGate({ mb: 900, maxWaitMs: 300000, reader: null });
    assert.ok(ms >= 450, `gate က မ ဆိုင်းခဲ့ — ${ms}ms`);
    assert.ok(hits > before, 'memGateHits မ ရေတွက်ခဲ့');
  });

  it('CPU_PDF_PARALLEL env ကို တကယ် လိုက်နာရမည် (2 · clamp)', async () => {
    const { execFileSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const cwd = fileURLToPath(new URL('..', import.meta.url));
    // Color off: under full-suite load Node may color inspect() output in the child,
    // which turns "2" into "\x1B[33m2\x1B[39m" and breaks the strict numeric check.
    const cleanEnv = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' };
    const run = (envVal) => execFileSync(process.execPath, ['--input-type=module', '-e',
      "const m = await import('./src/lib/cpuPool.js'); console.log(m.cpuPoolStats().limits.pdf);"],
    { cwd, encoding: 'utf8', env: { ...cleanEnv, ...(envVal ? { CPU_PDF_PARALLEL: envVal } : {}) } }).trim();
    assert.equal(run('2'), '2');
    assert.equal(run('9'), '2', 'pool size (2) ထက် မ ကျော်ရ');
    assert.equal(run('0'), '1', '0 သည် ၁ အထိ တင်ရမည်');
    assert.equal(run('abc'), '1', 'မမှန်သော တန်ဖိုး — default ၁');
  });

  it('PDF pipeline semaphore — HTML build ပါ တစ်ချိန်တည်း ၁ ခု (default)', async () => {
    const m = await import('../src/lib/pdf.js');
    const st = m.pdfPipelineStats();
    assert.equal(st.limit, 1, 'default build limit က ၁ ဖြစ်ရမည်');
    assert.equal(st.active, 0);
    assert.equal(typeof st.waiting, 'number');
    const src = read('src/lib/pdf.js');
    assert.ok(src.includes('await acquirePdfSlot()'), 'semaphore acquire မ ရှိ');
    assert.ok(/finally \{\s*releasePdfSlot\(\)/.test(src), 'semaphore release မ ရှိ (finally ထဲ)');
  });

  it('idle retire — Chrome ပိတ်ပြီးမှ worker ရပ် (orphan Chrome ~220MB မ ကျန်ရ)', () => {
    // 2026-11-19 တွင် တွေ့သည် — idle timer က terminate() ကို တိုက်ရိုက်ခေါ်သဖြင့် Chrome child process
    // ကျန်ခဲ့ပြီး sustained export ၃၀ မိနစ်အတွင်း Chrome ၃ ခု (anon ~660MB) စုပုံခဲ့သည်။
    const m = POOL_SRC.match(/rec\.idleTimer = setTimeout\(async \(\) => \{[\s\S]*?\}, IDLE_MS\)/);
    assert.ok(m, 'idle timer ကို မ တွေ့');
    const body = m[0];
    const closeAt = body.indexOf('askWorkerClose');
    const retireAt = body.indexOf('retire(rec)');
    assert.ok(closeAt > -1, 'idle retire က askWorkerClose မ ခေါ်');
    assert.ok(retireAt > closeAt, 'terminate သည် browser ပိတ်ပြီးမှ ဖြစ်ရမည်');
    assert.ok(body.includes('rec.retiring = true'), 'retiring အမှတ်အသား မ ရှိ (အလုပ်အသစ် ဝင်နိုင်)');
    assert.match(POOL_SRC, /!r\.job && !r\.retiring/, 'freeWorker က ရပ်မည့် worker ကို မ ရွေးရ');
  });

  it('/api/health တွင် cpu pool stats ပြရမည် (ops စစ်ရန်)', () => {
    const health = read('src/routes/health.js');
    assert.ok(health.includes('cpu: cpuPoolStats()'), 'health တွင် cpu stats မ ပါ');
    assert.ok(health.includes("import { cpuPoolStats } from '../lib/cpuPool.js'"));
  });
});
