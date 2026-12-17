#!/usr/bin/env node
// ============================================================
//  🧪 Test runner — lock + sweep + node --test
// ------------------------------------------------------------
//  အသုံးပြုပုံ — `cd server && node test/run-tests.mjs full`
//              `cd server && node test/run-tests.mjs guards`
//
//  ဤ script သည် test run တစ်ခုလုံးအတွက် lock တစ်ခုသာ ယူသည်။
//  lock ရပြီးမှသာ stale test DB sweep လုပ်သည်။
//  sweep function ကိုယ်တိုင် lock မယူပါ။
// ============================================================
import { spawn } from 'node:child_process';
import { acquireTestRunLock, releaseTestRunLock, resolveTestRunLockPath } from './test-run-lock.mjs';
import { sweepStaleTestDbs } from './helpers.js';

const SUITES = {
  full: {
    args: ['--test', '--test-force-exit', '--test-concurrency=3', 'test/inquiry-assign.test.js', 'test/inquiry-ops-report.test.js', 'test/lead-unlock.test.js', 'test/plot-import-log.test.js', 'test/plot-import-session.test.js', 'test/plot-prev-style.test.js', 'test/index-usage-history.test.js', 'test/qgis-export.test.js', 'test/manual-plots.test.js', 'test/plots-api.test.js', 'test/plot-search.test.js', 'test/api.test.js', 'test/api-sync.test.js', 'test/permissions-sync.test.js', 'test/schema-sync.test.js', 'test/wiring-sync.test.js', 'test/logo-resolve.test.js', 'test/import-money.test.js', 'test/property-price-repair.test.js', 'test/property-status-sync.test.js', 'test/report-timeline-kind.test.js', 'test/api-numeric-types.test.js', 'test/market-trend-units.test.js', 'test/pdf-money-unit.test.js', 'test/pdf-page-options.test.js', 'test/gemini.test.js', 'test/secretCrypto.test.js', 'test/envOverride.test.js', 'test/broadcast-audience.test.js', 'test/background-jobs.test.js', 'test/i18n.test.js', 'test/i18n-fill.test.js', 'test/lh-budget.test.js', 'test/static-cache-policy.test.js', 'test/deploy-hardening.test.js', 'test/auth-error-codes.test.js', 'test/cpu-pool.test.js', 'test/area.test.js', 'test/area-display.test.js', 'test/qgis-plots.test.js', 'test/csp-geocoder.test.js', 'test/captcha.test.js', 'test/public-pii-guard.test.js', 'test/public-unsubscribe.test.js', 'test/secret-leak-guard.test.js', 'test/env-failfast.test.js', 'test/db-ssl.test.js', 'test/signed-doc-urls.test.js', 'test/register-otp-hardening.test.js', 'test/plan-per-account.test.js', 'test/free-plan-override.test.js', 'test/trusted-login-ip.test.js', 'test/trust-proxy.test.js', 'test/cors-origins.test.js', 'test/otp-login-identifier.test.js', 'test/agent-analytics.test.js', 'test/deploy-script-encoding.test.js', 'test/chat-rag.test.js', 'test/chat-tags-answer.test.js', 'test/chat-announcement-link.test.js', 'test/ai-providers.test.js', 'test/temp-artifacts.test.js', 'test/export-temp-files.test.js', 'test/public-map-view.test.js', 'test/plot-cache-policy.test.js', 'test/superadmin-ip-ban.test.js', 'test/property-reports.test.js', 'test/history-grouping.test.js', 'test/cloud-split.test.js', 'test/live-chat.test.js', 'test/agentmail-webhook.test.js', 'test/scheduler-lock.test.js', 'test/property-alerts-watermark.test.js', 'test/alert-idempotency.test.js', 'test/scheduler-gate.test.js', 'test/report-queries.test.js', 'test/transaction-sort.test.js', 'test/settings-keys.test.js', 'test/read-replica.test.js', 'test/deploy-pitr.test.js', 'test/deploy-rotate-db-password.test.js', 'test/deploy-offsite-wal.test.js'],
  },
  guards: {
    args: ['--test', '--test-concurrency=3', 'test/wiring-sync.test.js', 'test/api-sync.test.js', 'test/logo-resolve.test.js', 'test/import-money.test.js', 'test/property-price-repair.test.js', 'test/static-cache-policy.test.js', 'test/deploy-hardening.test.js', 'test/auth-error-codes.test.js', 'test/cpu-pool.test.js', 'test/area.test.js', 'test/area-display.test.js', 'test/qgis-plots.test.js', 'test/qgis-export.test.js', 'test/manual-plots.test.js', 'test/plot-search.test.js', 'test/csp-geocoder.test.js', 'test/public-pii-guard.test.js', 'test/public-unsubscribe.test.js', 'test/secret-leak-guard.test.js', 'test/env-failfast.test.js', 'test/db-ssl.test.js', 'test/signed-doc-urls.test.js', 'test/market-trend-units.test.js', 'test/pdf-money-unit.test.js', 'test/plan-per-account.test.js', 'test/trusted-login-ip.test.js', 'test/deploy-script-encoding.test.js', 'test/schema-sync.test.js', 'test/export-temp-files.test.js', 'test/plot-cache-policy.test.js', 'test/superadmin-ip-ban.test.js', 'test/report-queries.test.js', 'test/transaction-sort.test.js', 'test/settings-keys.test.js', 'test/read-replica.test.js', 'test/deploy-pitr.test.js', 'test/deploy-rotate-db-password.test.js', 'test/deploy-offsite-wal.test.js'],
  },
};

const suiteName = process.argv[2];
const suite = SUITES[suiteName];
const testOnlyArgsJson = process.env.TEST_RUNNER_ARGS_JSON;
const testOnlySkipSweep = process.env.TEST_RUNNER_SKIP_SWEEP === '1';
if (!suite && !testOnlyArgsJson) {
  console.error(`Usage: node test/run-tests.mjs <${Object.keys(SUITES).join('|')}>`);
  process.exit(2);
}
const suiteArgs = testOnlyArgsJson ? JSON.parse(testOnlyArgsJson) : suite.args;

let lock = null;
let child = null;
let childExitPromise = null;
let shuttingDown = false;
let exitCode = 1;

function waitForChildExit(proc) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (code, signal) => {
      if (settled) return;
      settled = true;
      resolve({ code, signal });
    };
    proc.once('error', (err) => {
      console.error(`❌ test runner child process error — ${err.message || err}`);
      finish(1, null);
    });
    proc.once('close', (code, signal) => finish(code, signal));
  });
}

function forwardSignal(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  // Forward to child and wait for child exit. Do NOT release lock here.
  if (child && !child.killed) {
    try {
      if (process.platform === 'win32') {
        // On Windows Node maps signals loosely; SIGINT is the safest forward.
        child.kill('SIGINT');
      } else {
        child.kill(signal);
      }
    } catch (e) {
      console.error(`⚠️ signal forward failed (${signal}): ${e.message || e}`);
    }
  } else {
    // No child running (or already exited) — exit after finally.
    exitCode = signal === 'SIGINT' ? 130 : 143;
  }
}

process.on('SIGINT', () => forwardSignal('SIGINT'));
process.on('SIGTERM', () => forwardSignal('SIGTERM'));

try {
  lock = acquireTestRunLock({ kind: 'test-run', lockPath: resolveTestRunLockPath() });
} catch (e) {
  console.error(`❌ test-run lock မရပါ — ${e.message || e}`);
  process.exit(1);
}

try {
  if (!testOnlySkipSweep) {
    const { dropped, skipped } = await sweepStaleTestDbs();
    console.log(
      dropped.length
        ? `🧹 ကွက်ကျန်ခဲ့သော test DB ${dropped.length} ခု ရှင်းပြီး — ${dropped.join(', ')}`
        : '🧹 ကွက်ကျန်ခဲ့သော test DB မရှိပါ'
    );
    if (skipped.length) {
      console.log(`ℹ️ ကျော်ထားသော test DB ${skipped.length} ခု — ${skipped.map((s) => `${s.datname} (${s.reason})`).join(', ')}`);
    }
  }

  child = spawn(process.execPath, suiteArgs, {
    stdio: 'inherit',
    env: process.env,
  });
  childExitPromise = waitForChildExit(child);
  const { code, signal } = await childExitPromise;

  if (signal) {
    // Preserve signal-based exit semantics as much as possible.
    exitCode = signal === 'SIGINT' ? 130 : 143;
  } else {
    exitCode = typeof code === 'number' ? code : 1;
  }
} catch (e) {
  console.error(`❌ test runner failed — ${e.message || e}`);
  exitCode = 1;
} finally {
  // If child exists but has not exited (unexpected path), wait for it before releasing lock.
  if (child && childExitPromise && child.exitCode === null && child.signalCode === null) {
    try {
      const { code, signal } = await childExitPromise;
      if (signal) exitCode = signal === 'SIGINT' ? 130 : 143;
      else exitCode = typeof code === 'number' ? code : exitCode;
    } catch {
      // keep existing exitCode
    }
  }
  try {
    releaseTestRunLock(lock);
  } catch (e) {
    console.error(`❌ test-run lock release မအောင်မြင် — ${e.message || e}`);
    if (exitCode === 0) exitCode = 1;
  }
}

process.exit(exitCode);
