// ============================================================
//  🔒 MA-01 Phase 5 — extracted shutdown module behavior
// ------------------------------------------------------------
//  Verifies registerShutdownHandlers() in isolation (child process).
//  Does NOT signal or exit the test runner process.
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(__dirname, '..');

function runCase(scenario) {
  const code = `
import { registerShutdownHandlers } from './src/lib/shutdown.js';

const events = [];
const handlers = new Map();
const origOn = process.on.bind(process);
const realExit = process.exit.bind(process);
process.on = (name, fn) => { handlers.set(name, fn); events.push({ type: 'on', name }); return process; };
process.exit = (code) => { events.push({ type: 'exit', code }); /* do not exit */ };

const scenario = ${JSON.stringify(scenario)};
let megaCalls = 0;
let browserCalls = 0;
let browserResolved = false;

const closeMega = () => { megaCalls += 1; events.push({ type: 'closeMega', n: megaCalls }); };
const closeSharedBrowser = () => {
  browserCalls += 1;
  events.push({ type: 'closeSharedBrowser', n: browserCalls });
  if (scenario.browser === 'hang') return new Promise(() => {}); // never resolves
  if (scenario.browser === 'reject') return Promise.reject(new Error('boom'));
  return Promise.resolve().then(() => { browserResolved = true; events.push({ type: 'browserResolved' }); });
};

registerShutdownHandlers({ closeMega, closeSharedBrowser });

// Trigger the requested signal handler.
const sig = scenario.signal || 'SIGTERM';
const handler = handlers.get(sig);
if (!handler) {
  console.log(JSON.stringify({ ok: false, reason: 'missing-handler', events, megaCalls, browserCalls }));
  realExit(0);
} else {
  handler();
  // Let microtasks/timers settle.
  const waitMs = scenario.waitMs ?? 50;
  await new Promise((r) => setTimeout(r, waitMs));
  console.log(JSON.stringify({
    ok: true,
    events,
    megaCalls,
    browserCalls,
    browserResolved,
    hasSIGTERM: handlers.has('SIGTERM'),
    hasSIGINT: handlers.has('SIGINT'),
    handlerCount: ['SIGTERM','SIGINT'].filter((s) => handlers.has(s)).length,
  }));
  realExit(0);
}
`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: SERVER,
    encoding: 'utf8',
    timeout: 15000,
    env: { ...process.env },
  });
  assert.equal(r.status, 0, `child failed: status=${r.status} signal=${r.signal}\nstdout=${r.stdout}\nstderr=${r.stderr}`);
  const lines = (r.stdout || '').trim().split(/\r?\n/).filter(Boolean);
  const last = lines[lines.length - 1];
  return JSON.parse(last);
}

test('registerShutdownHandlers registers SIGTERM and SIGINT', () => {
  const out = runCase({ signal: 'SIGTERM', browser: 'resolve', waitMs: 50 });
  assert.equal(out.hasSIGTERM, true);
  assert.equal(out.hasSIGINT, true);
  assert.equal(out.handlerCount, 2);
});

test('shutdown handler calls closeMega and closeSharedBrowser (SIGTERM)', () => {
  const out = runCase({ signal: 'SIGTERM', browser: 'resolve', waitMs: 50 });
  assert.equal(out.megaCalls, 1);
  assert.equal(out.browserCalls, 1);
  assert.equal(out.browserResolved, true);
  const megaIdx = out.events.findIndex((e) => e.type === 'closeMega');
  const browserIdx = out.events.findIndex((e) => e.type === 'closeSharedBrowser');
  assert.ok(megaIdx > -1 && browserIdx > -1);
  assert.ok(megaIdx < browserIdx, 'closeMega must run before browser cleanup starts');
});

test('shutdown handler also works for SIGINT', () => {
  const out = runCase({ signal: 'SIGINT', browser: 'resolve', waitMs: 50 });
  assert.equal(out.megaCalls, 1);
  assert.equal(out.browserCalls, 1);
});

test('shutdown exits 0 after cleanup resolves', () => {
  const out = runCase({ signal: 'SIGTERM', browser: 'resolve', waitMs: 80 });
  const exitEvent = out.events.find((e) => e.type === 'exit');
  assert.ok(exitEvent, 'process.exit should be called');
  assert.equal(exitEvent.code, 0);
});

test('shutdown exits 0 even when browser cleanup rejects', () => {
  const out = runCase({ signal: 'SIGTERM', browser: 'reject', waitMs: 80 });
  const exitEvent = out.events.find((e) => e.type === 'exit');
  assert.ok(exitEvent, 'process.exit should be called on rejection');
  assert.equal(exitEvent.code, 0);
  assert.equal(out.megaCalls, 1);
});

test('shutdown still exits 0 after 10s timeout when browser cleanup hangs', () => {
  const out = runCase({ signal: 'SIGTERM', browser: 'hang', waitMs: 10200 });
  assert.equal(out.megaCalls, 1);
  assert.equal(out.browserCalls, 1);
  const exitEvent = out.events.find((e) => e.type === 'exit');
  assert.ok(exitEvent, 'process.exit should be called after timeout');
  assert.equal(exitEvent.code, 0);
});
