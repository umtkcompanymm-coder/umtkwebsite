// ============================================================
//  🔒 MA-01 Phase 6 — background jobs registration extraction
// ------------------------------------------------------------
//  Static guard: verifies the eight recurring jobs moved into
//  server/src/backgroundJobs.js with order/interval/promise
//  handling preserved, and index.js wiring intact.
//  No intervals or background jobs are created by this test.
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const bgSrc = read('../src/backgroundJobs.js');
const indexSrc = read('../src/index.js');

test('backgroundJobs exports registerBackgroundJobs({ gate })', () => {
  assert.match(bgSrc, /export\s+function\s+registerBackgroundJobs\s*\(\s*\{\s*gate\s*\}\s*\)/);
});

const jobs = [
  'startCloudAutoBackup',
  'startTempSweeper',
  'sweepOrphanedSessions',
  'runAlertJob',
  'runFollowUpReminders',
  'runPlanExpiryReminders',
  'startViewLogCleanup',
  'startAuditLogCleanup',
];

test('all eight job starters are imported and present', () => {
  for (const j of jobs) {
    assert.match(bgSrc, new RegExp(j), `${j} must be present`);
  }
});

test('registration order is unchanged', () => {
  const body = bgSrc.slice(bgSrc.indexOf('export function registerBackgroundJobs'));
  const positions = jobs.map((j) => body.indexOf(j));
  for (let i = 0; i < positions.length; i++) {
    assert.ok(positions[i] > -1, `${jobs[i]} must be registered`);
  }
  for (let i = 1; i < positions.length; i++) {
    assert.ok(
      positions[i - 1] < positions[i],
      `${jobs[i - 1]} must be registered before ${jobs[i]}`
    );
  }
});

test('alert interval remains 10 * 60 * 1000', () => {
  assert.match(bgSrc, /const\s+ALERT_INTERVAL\s*=\s*10\s*\*\s*60\s*\*\s*1000/);
  assert.match(bgSrc, /setInterval\(alertsJob,\s*ALERT_INTERVAL\)/);
});

test('follow-up and plan-expiry intervals remain hourly', () => {
  assert.match(bgSrc, /setInterval\(followUpJob,\s*60\s*\*\s*60\s*\*\s*1000\)/);
  assert.match(bgSrc, /setInterval\(planExpiryJob,\s*60\s*\*\s*60\s*\*\s*1000\)/);
});

test('sweepOrphanedSessions retains promise handling', () => {
  assert.match(bgSrc, /sweepOrphanedSessions\(\)/);
  assert.match(bgSrc, /\.then\(/);
  assert.match(bgSrc, /\.catch\(\(\)\s*=>\s*\{\}\)/);
});

test('initial invocations are preserved', () => {
  assert.match(bgSrc, /alertsJob\(\)\.catch\(\(\)\s*=>\s*\{\}\)/);
  assert.match(bgSrc, /followUpJob\(\)\.catch\(\(\)\s*=>\s*\{\}\)/);
  assert.match(bgSrc, /planExpiryJob\(\)\.catch\(\(\)\s*=>\s*\{\}\)/);
});

test('index.js invokes registerBackgroundJobs({ gate }) inside listen callback', () => {
  const listenAt = indexSrc.indexOf('app.listen(PORT');
  const regAt = indexSrc.indexOf('registerBackgroundJobs({ gate })');
  assert.ok(listenAt > -1, 'app.listen must exist');
  assert.ok(regAt > listenAt, 'registration must be inside listen callback');
});

test('gate creation and memory-mode warning remain before job registration', () => {
  const regAt = indexSrc.indexOf('registerBackgroundJobs({ gate })');
  const gateAt = indexSrc.indexOf('const gate = createSchedulerGate');
  const memWarnAt = indexSrc.indexOf("schedulerLock.backend === 'memory'");
  assert.ok(gateAt > -1 && gateAt < regAt, 'gate must be created before registration');
  assert.ok(memWarnAt > -1 && memWarnAt < regAt, 'memory-mode warning must precede registration');
});

test('shutdown registration remains after listen callback setup', () => {
  const regAt = indexSrc.indexOf('registerBackgroundJobs({ gate })');
  const shutdownAt = indexSrc.indexOf('registerShutdownHandlers({');
  assert.ok(shutdownAt > regAt, 'shutdown registration must follow listen setup');
});

test('index.js no longer imports moved job functions', () => {
  for (const name of ['startCloudAutoBackup', 'startTempSweeper', 'sweepOrphanedSessions', 'runAlertJob', 'runFollowUpReminders', 'runPlanExpiryReminders', 'startViewLogCleanup', 'startAuditLogCleanup']) {
    assert.doesNotMatch(indexSrc, new RegExp(name), `index.js must not reference ${name}`);
  }
});