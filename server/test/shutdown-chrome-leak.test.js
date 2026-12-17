// ============================================================
//  🔒 Guard — graceful shutdown တွင် Chrome (Puppeteer) မ ကျန်ရ
// ------------------------------------------------------------
//  တကယ့် ပြဿနာ (production): CPU pool က Chrome ကို **worker thread** ထဲ ထားသည်။
//  shutdown က worker ကို `terminate()` လုပ်ရုံဖြင့် Chrome child process က orphan ဖြစ်ကျန်ပြီး
//  systemd က restart တိုင်း "Found left-over process (chrome)" ဟု မှတ်တမ်းတင်သည် (memory စုပုံ)။
//  ဤ test သည် fix ၏ အစိတ်အပိုင်း ၄ ခု မပျောက်ကြောင်း static စစ်သည် (Chrome မ လိုအပ်)။
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const workerSrc = read('../src/workers/cpuWorker.js');
const poolSrc = read('../src/lib/cpuPool.js');
const pdfSrc = read('../src/lib/pdf-html.js');
const shutdownSrc = read('../src/lib/shutdown.js');
const indexSrc = read('../src/index.js');

test('cpuWorker — cpu.shutdown message ကို browser ပိတ်ခြင်းဖြင့် ဖြေ', () => {
  assert.match(workerSrc, /type === 'cpu\.shutdown'/, 'worker က cpu.shutdown ကို လက်ခံရမည်');
  assert.match(workerSrc, /m\.closeSharedBrowser\(\)/, 'worker ကိုယ်တိုင် browser ပိတ်ရမည်');
  // handler dispatch မတိုင်မီ ကိုင်ရမည် (unknown task error မ ဖြစ်ရ)
  const shutdownAt = workerSrc.indexOf("type === 'cpu.shutdown'");
  const dispatchAt = workerSrc.indexOf('const fn = handlers[type];');
  assert.ok(shutdownAt > -1 && shutdownAt < dispatchAt, 'cpu.shutdown ကို handlers dispatch မတိုင်မီ ကိုင်ရမည်');
});

test('cpuPool — terminate မတိုင်မီ worker တိုင်းကို browser ပိတ်ခိုင်းရမည်', () => {
  assert.match(poolSrc, /function askWorkerClose\(/, 'askWorkerClose helper ရှိရမည်');
  assert.match(poolSrc, /type: 'cpu\.shutdown'/, 'worker သို့ cpu.shutdown ပို့ရမည်');
  const shutdownFn = poolSrc.slice(poolSrc.indexOf('export async function shutdownCpuPool'));
  const askAt = shutdownFn.indexOf('askWorkerClose(');
  const terminateAt = shutdownFn.indexOf('retire(r)');
  assert.ok(askAt > -1, 'shutdownCpuPool က askWorkerClose ကို ခေါ်ရမည်');
  assert.ok(askAt < terminateAt, 'browser ပိတ်ခိုင်းခြင်းက terminate() မတိုင်မီ ဖြစ်ရမည်');
});

test('closeSharedBrowser — ပိတ်မရလျှင် SIGKILL · pool wait က ≤ 3s', () => {
  const fn = pdfSrc.slice(pdfSrc.indexOf('export async function closeSharedBrowser'));
  assert.match(fn, /b\.close\(\)/, 'browser.close() ကို ခေါ်ရမည်');
  assert.match(fn, /proc\.kill\('SIGKILL'\)/, 'မ သေသေးလျှင် အတင်းသတ်ရမည်');
  assert.match(fn, /shutdownCpuPool\(\{ waitMs: 2500 \}\)/, 'pool wait ကို 2.5s ထားရမည် (ယခင် 5s က race ဖြင့် ဖြတ်ခံရသည်)');
});

test('index shutdown — 4s race ကို ဖယ် · စုစုပေါင်း ≥ 8s ခွင့်ပြုရမည်', () => {
  const fn = shutdownSrc.slice(shutdownSrc.indexOf('const shutdown = ()'));
  assert.match(fn, /closeSharedBrowser\(\)/, 'shutdown က closeSharedBrowser ကို ခေါ်ရမည်');
  const m = fn.match(/setTimeout\(r, ([\d_]+)\)/);
  assert.ok(m, 'shutdown timeout ရှိရမည်');
  assert.ok(Number(m[1].replace(/_/g, '')) >= 8000, `timeout က ≥ 8000ms ဖြစ်ရမည် (လက်ရှိ ${m[1]})`);
});

test('index.js wires extracted shutdown (MA-01 Phase 5)', () => {
  assert.match(indexSrc, /registerShutdownHandlers\s*\(\s*\{/, 'index.js က registerShutdownHandlers ကို ခေါ်ရမည်');
  assert.match(indexSrc, /closeMega,/, 'closeMega ကို pass ရမည်');
  assert.match(indexSrc, /closeSharedBrowser:\s*\(\)\s*=>\s*import\(['"]\.\/lib\/pdf-html\.js['"]\)\.then\(\(m\)\s*=>\s*m\.closeSharedBrowser\(\)\)/, 'dynamic pdf-html import ကို shutdown wiring တွင် ထိန်းရမည်');
  assert.doesNotMatch(indexSrc, /process\.on\('SIGTERM',\s*shutdown\)/, 'inline shutdown handler index.js တွင် မကျန်ရ');
});
