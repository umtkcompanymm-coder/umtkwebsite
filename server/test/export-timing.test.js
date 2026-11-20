// ============================================================
//  ⏱️ Export timing (Server-Timing) guard — 2026-11-20
// ------------------------------------------------------------
//  §13 ၏ ကန့်သတ်ချက် — export latency ကို browser မှ တိုင်းသဖြင့် WAN RTT ပါ ပါသည်။
//  ဤ guard က စစ်သည် —
//    (၁) phase များ (data · buildq · build · queue · cpu · prep) header ထဲ ပါကြောင်း
//    (၂) request တစ်ခုချင်းစီ သီးခြား ရေတွက်ကြောင်း (AsyncLocalStorage — တပြိုင်နက် မ ရောရ）
//    (၃) export/download မ ဟုတ်သော route တွင် ဘာမ မ လုပ်ကြောင်း (overhead ၀)
//    (၄) CPU pool က queue/cpu ကို worker ၏ `ms` ဖြင့် ခွဲမှတ်ကြောင်း · pdf.js က buildq/build
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addPhase, startTiming, serverTimingValue, exportTimingMiddleware,
} from '../src/lib/exportTiming.js';

const SERVER_DIR = new URL('..', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, SERVER_DIR), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeRes() {
  const headers = {};
  const listeners = {};
  const res = {
    headersSent: false,
    statusCode: 200,
    setHeader(k, v) { if (res.headersSent) throw new Error('headers already sent'); headers[k] = v; },
    writeHead() { res.headersSent = true; return res; },
    once(ev, fn) { (listeners[ev] ||= []).push(fn); return res; },
    emit(ev) { for (const fn of listeners[ev] || []) fn(); },
  };
  return { res, headers };
}

describe('export timeline — static wiring', () => {
  const timing = read('src/lib/exportTiming.js');
  const pool = read('src/lib/cpuPool.js');
  const worker = read('src/workers/cpuWorker.js');
  const pdf = read('src/lib/pdf.js');
  const index = read('src/index.js');

  it('phase ၆ ခု ကို အစဉ်လိုက် header ထဲ ထည့်ရမည်', () => {
    assert.match(timing, /const ORDER = \['data', 'buildq', 'build', 'queue', 'cpu'\];/);
    assert.match(timing, /parts\.push\(`prep;dur=/);
    assert.match(timing, /`\$\{name\};dur=\$\{v\.toFixed\(1\)\}`/);
  });

  it('middleware က export/download route တွင်သာ လုပ်ရမည်', () => {
    assert.match(timing, /if \(!\/\\\/\(export\|download\)\(\\\/\|\$\)\/\.test\(req\.path\)\) return next\(\);/);
    assert.match(timing, /res\.writeHead = function writeHeadWithTiming/);
    assert.match(timing, /res\.setHeader\('Server-Timing', serverTimingValue\(t\)\)/);
    assert.match(index, /app\.use\('\/api', exportTimingMiddleware\);/);
  });

  it('CPU pool က queue (စောင့်ချိန်) နှင့် cpu (worker လုပ်ချိန်) ကို ခွဲမှတ်ရမည်', () => {
    assert.match(pool, /import \{ addPhaseTo, currentTiming \} from '\.\/exportTiming\.js';/);
    assert.match(pool, /enqueuedAt: performance\.now\(\), postedAt: null, timing: currentTiming\(\),/);
    assert.match(pool, /job\.postedAt = performance\.now\(\);/);
    // worker message callback တွင် ALS store မ ရှိသဖြင့် job.timing ကို တိုက်ရိုက် သုံးရမည်
    assert.match(pool, /if \(job\.timing && job\.enqueuedAt != null && job\.postedAt != null\)/);
    assert.match(pool, /addPhaseTo\(job\.timing, 'queue', job\.postedAt - job\.enqueuedAt\);/);
    assert.match(pool, /addPhaseTo\(job\.timing, 'cpu', msg\.ms != null \? msg\.ms : performance\.now\(\) - job\.postedAt\);/);
    // worker က ကိုယ်တိုင် တိုင်းသည့် ကြာချိန် ပြန်ပို့ရမည် (ok နှင့် error နှစ်လမ်းလုံး)
    assert.match(worker, /ms: performance\.now\(\) - t0 \}/);
    assert.equal((worker.match(/ms: performance\.now\(\) - t0 \}/g) || []).length, 2);
  });

  it('PDF build slot စောင့်ချိန် (buildq) နှင့် HTML build (build) ကို မှတ်ရမည်', () => {
    assert.match(pdf, /addPhase\('buildq', performance\.now\(\) - tq\);/);
    assert.match(pdf, /addPhase\('build', performance\.now\(\) - tb\);/);
  });

  it('reports export route များတွင် data phase ရှိရမည်', () => {
    const reports = read('src/routes/reports.js');
    assert.match(reports, /import \{ addPhase \} from '\.\.\/lib\/exportTiming\.js';/);
    assert.equal((reports.match(/addPhase\('data', performance\.now\(\) - td\);/g) || []).length, 2);
  });
});

describe('export timeline — functional', () => {
  it('header တွင် phase များ + prep ပါသည်', () => {
    const { res, headers } = fakeRes();
    const req = { method: 'GET', path: '/api/reports/export' };
    const t = startTiming('x');
    // middleware အတွင်း run ဖြစ်ကြောင်း သေချာရန် next ထဲတွင် phase ထည့်သည်
    exportTimingMiddleware(req, res, () => {
      addPhase('data', 12.34);
      addPhase('queue', 0.5);
      addPhase('cpu', 21);
      res.writeHead();
    });
    assert.match(headers['Server-Timing'], /^data;dur=12\.3, queue;dur=0\.5, cpu;dur=21\.0, prep;dur=\d+\.\d$/);
    assert.ok(serverTimingValue(t).includes('prep;dur='));
  });

  it('တပြိုင်နက် request နှစ်ခု မ ရောရ (ALS isolation)', async () => {
    const a = fakeRes();
    const b = fakeRes();
    await Promise.all([
      new Promise((done) => exportTimingMiddleware({ method: 'GET', path: '/api/properties/export/pdf' }, a.res, async () => {
        await sleep(40);
        addPhase('cpu', 11);
        a.res.writeHead();
        done();
      })),
      new Promise((done) => exportTimingMiddleware({ method: 'GET', path: '/api/properties/export/pdf' }, b.res, async () => {
        await sleep(5);
        addPhase('cpu', 55);
        b.res.writeHead();
        done();
      })),
    ]);
    assert.match(a.headers['Server-Timing'], /cpu;dur=11\.0/);
    assert.match(b.headers['Server-Timing'], /cpu;dur=55\.0/);
    assert.ok(!/cpu;dur=55\.0/.test(a.headers['Server-Timing']), 'request တစ်ခု၏ phase အခြားတစ်ခုသို့ မ ကူးရ');
  });

  it('export မ ဟုတ်သော route တွင် header မ တပ် · writeHead မ ထိ', () => {
    const { res, headers } = fakeRes();
    const before = res.writeHead;
    let nextCalled = false;
    exportTimingMiddleware({ method: 'GET', path: '/api/properties' }, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    assert.equal(res.writeHead, before, 'ရိုးရိုး API တွင် header hook မ တပ်ရ');
    assert.equal(headers['Server-Timing'], undefined);
  });
});
