// MA-06 Phase 6E — executable regression tests for the Linux validation
// workflow's runtime wiring and its final summary / evidence shell scripts.
//
// These tests parse `.github/workflows/ma06-phase6e-linux-validation.yml`,
// extract the real `run:` blocks, and execute only the side-effect-free ones
// (runtime isolation preflight, final summary, evidence collection) with bash
// using synthetic step outcomes and a temporary evidence directory. No
// database, network, service, SIGTERM, or production path is touched.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import {
  assertSyntheticDbUrl,
  assertVerifiedSyntheticTarget,
  SYNTHETIC_DB_PORT_ENV,
  SYNTHETIC_DB_URL_ENV,
  SYNTHETIC_CONTAINER_MODE_ENV,
} from './helpers/ma06SyntheticDb.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const WORKFLOW_PATH = path.join(
  REPO_ROOT,
  '.github',
  'workflows',
  'ma06-phase6e-linux-validation.yml',
);
const EVIDENCE_PATH = '/tmp/ma06-evidence';

const workflowText = fs.readFileSync(WORKFLOW_PATH, 'utf8');
const workflow = yaml.load(workflowText);
const job = workflow.jobs['ma06-phase6e-linux-validation'];
const steps = job.steps;
const stepById = (id) => steps.find((s) => s.id === id);
const summaryStep = stepById('final_summary');
const evidenceStep = stepById('evidence_collect');
const preflightStep = stepById('runtime_preflight');

const REQUIRED_KEYS = [
  'PREFLIGHT',
  'CHECKOUT',
  'NODE_SETUP',
  'NODE_VERIFY',
  'DEPS_ROOT',
  'DEPS_SERVER',
  'DEPS_CLIENT',
  'NATIVE_SHARP',
  'NATIVE_CANVAS',
  'NATIVE_ROLLUP',
  'NATIVE_LDD',
  'CHROME_DEPS',
  'PDF_SMOKE',
  'ISOLATED_DIRS',
  'RUNTIME_PREFLIGHT',
  'SYNTHETIC_DB',
  'RUNTIME_START',
  'STARTUP_SMOKE',
  'RUNTIME_SIGTERM',
  'RUNTIME_ORPHANS',
  'SYNTAX_CHECKS',
  'FOCUSED_TESTS',
];
const RUNTIME_IDS = [
  'runtime_preflight',
  'synthetic_db',
  'runtime_start',
  'startup_smoke',
  'runtime_sigterm',
  'runtime_orphans',
];
const SYNTH_PORT = job.env[SYNTHETIC_DB_PORT_ENV];
const SYNTH_URL = job.env[SYNTHETIC_DB_URL_ENV];

function resolveBash() {
  const candidates = [
    process.env.MA06_TEST_BASH,
    'bash',
    'C:/Program Files/Git/bin/bash.exe',
    'C:/Program Files/Git/usr/bin/bash.exe',
    'C:/Program Files (x86)/Git/bin/bash.exe',
    '/usr/bin/bash',
    '/bin/bash',
  ].filter(Boolean);
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ['-c', 'echo ok'], { encoding: 'utf8' });
    if (!probe.error && probe.status === 0 && (probe.stdout || '').includes('ok')) {
      return candidate;
    }
  }
  return null;
}

const BASH_BIN = resolveBash();
const hasBash = BASH_BIN !== null;

function toPosix(p) {
  return p.replaceAll('\\', '/');
}

function baseSummaryEnv() {
  const env = {};
  for (const key of REQUIRED_KEYS) env[key] = 'success';
  return env;
}

function buildEnv(overrides = {}) {
  const merged = {
    ...process.env,
    ...baseSummaryEnv(),
    ...overrides,
  };
  for (const key of Object.keys(merged)) {
    if (merged[key] === undefined || merged[key] === null) delete merged[key];
  }
  return merged;
}

function runScriptBlock(
  runBlock,
  tmpDir,
  evidenceDir,
  env,
  substitutions = [],
  cwd = undefined,
) {
  let script = runBlock.replaceAll(EVIDENCE_PATH, evidenceDir);
  for (const [pattern, replacement] of substitutions) {
    script = script.replaceAll(pattern, replacement);
  }
  const scriptPath = toPosix(
    path.join(tmpDir, `step-${Math.random().toString(36).slice(2)}.sh`),
  );
  fs.writeFileSync(scriptPath, script, 'utf8');
  return spawnSync(BASH_BIN, [scriptPath], {
    cwd,
    env: buildEnv(env),
    encoding: 'utf8',
  });
}

function withTempDir(fn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ma06-summary-'));
  const evidenceDir = toPosix(path.join(tmpDir, 'evidence'));
  try {
    return fn(tmpDir, evidenceDir);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function runSummary(tmpDir, evidenceDir, overrides = {}) {
  return runScriptBlock(summaryStep.run, tmpDir, evidenceDir, overrides);
}

function readEvidence(evidenceDir, name) {
  const p = path.join(evidenceDir.replaceAll('/', path.sep), name);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}

function lineFor(stdout, label) {
  return stdout
    .split(/\r?\n/)
    .find((line) => line.startsWith(`${label}:`));
}

function assertSummaryCompleted(result) {
  assert.equal(result.error, undefined, `spawn error: ${result.error}`);
  assert.ok(
    result.stdout.includes('FINAL STATUS:'),
    `FINAL STATUS missing.\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
}

function preparePreflightRoot(tmpDir) {
  const helperSrc = path.join(
    REPO_ROOT,
    'server',
    'test',
    'helpers',
    'ma06SyntheticDb.js',
  );
  const helperDstDir = path.join(tmpDir, 'server', 'test', 'helpers');
  fs.mkdirSync(helperDstDir, { recursive: true });
  fs.copyFileSync(helperSrc, path.join(helperDstDir, 'ma06SyntheticDb.js'));
}

function runPreflight(tmpDir, evidenceDir, overrides = {}) {
  return runScriptBlock(
    preflightStep.run,
    tmpDir,
    evidenceDir,
    {
      DATABASE_URL: undefined,
      AUTO_SETUP: undefined,
      [SYNTHETIC_DB_URL_ENV]: SYNTH_URL,
      [SYNTHETIC_DB_PORT_ENV]: SYNTH_PORT,
      ...overrides,
    },
    [],
    tmpDir,
  );
}

const SERVER_DIR = path.join(REPO_ROOT, 'server');
const SUMMARY_TEST_STUB_FILES = {
  node: `#!/usr/bin/env bash
set -u
if [ "\${1:-}" = "--input-type=module" ] || [ "\${1:-}" = "--check" ]; then
  exec "\${MA06_REAL_NODE}" "$@"
fi
MODE="\${MA06_STUB_NODE_MODE:-run}"
if [ "$MODE" = "exit-before-ready" ]; then
  echo "stub node exiting before ready" >&2
  exit 1
fi
echo '[startup] MA06_READ_ONLY_STARTUP=1 — read-only startup mode active (boot side effects suppressed)'
echo '[telegram] webhook registration skipped (read-only mode)'
echo '[pdf-html] warm-up skipped (read-only mode)'
echo '[rate-limit] read-only mode: skipped Redis warm-up (memory backend)'
echo '[background-jobs] skipped (MA06_READ_ONLY_STARTUP=1)'
echo '[uploads] read-only mode — skipped UPLOAD_DIR creation'
trap 'exit "\${MA06_STUB_NODE_TERM_EXIT:-0}"' TERM
while :; do sleep 0.1; done
`,
  curl: `#!/usr/bin/env bash
set -u
out=""
dump=""
wfmt=""
url=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2 ;;
    -D) dump="$2"; shift 2 ;;
    -w) wfmt="$2"; shift 2 ;;
    --connect-timeout|--max-time) shift 2 ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
if [[ "$url" == */api/health ]]; then
  if [ "\${MA06_STUB_CURL_FAIL_HEALTH:-0}" = "1" ]; then exit 7; fi
  sleep 0.3
  if [ -n "$out" ]; then printf '%s' '{"ok":true,"db":"ok","rateLimit":"memory"}' > "$out"; fi
  if [ -n "$dump" ]; then printf 'HTTP/1.1 200 OK\r\nContent-Security-Policy: default-src self\r\n\r\n' > "$dump"; fi
  if [ -n "$wfmt" ]; then printf '200'; fi
  exit 0
fi
if [[ "$url" == */api/public/properties ]]; then
  if [ "\${MA06_STUB_CURL_FAIL_PROPERTIES:-0}" = "1" ]; then
    if [ -n "$out" ]; then printf '%s' '{"items":[]}' > "$out"; fi
    if [ -n "$wfmt" ]; then printf '200'; fi
    exit 0
  fi
  if [ -n "$out" ]; then printf '%s' '{"items":[{"code":"MA06-SYNTH-0001"}]}' > "$out"; fi
  if [ -n "$wfmt" ]; then printf '200'; fi
  exit 0
fi
if [[ "$url" == */api/backup ]]; then
  if [ -n "$wfmt" ]; then printf '401'; fi
  exit 0
fi
exit 0
`,
  ss: `#!/usr/bin/env bash
set -u
counter="\${MA06_STUB_SS_COUNTER:-}"
if [ -n "$counter" ]; then
  n=0
  if [ -f "$counter" ]; then n=$(cat "$counter"); fi
  n=$((n + 1))
  echo "$n" > "$counter"
  if [ "\${MA06_STUB_SS_BUSY_ON_CALL:-0}" = "$n" ]; then
    echo "LISTEN 0 511 0.0.0.0:3099 0.0.0.0:*"
  fi
fi
exit 0
`,
  pgrep: `#!/usr/bin/env bash
set -u
show=""
pattern=""
for arg in "$@"; do
  case "$arg" in
    -f) ;;
    -af) show="1" ;;
    *) pattern="$arg" ;;
  esac
done
if [[ "$pattern" == *chrome* ]] && [ "\${MA06_STUB_PGREP_CHROME:-0}" = "1" ]; then
  if [ -n "$show" ]; then echo "99999 chrome-stub"; else echo "99999"; fi
  exit 0
fi
if [[ "$pattern" == *"node src/index"* ]] && [ "\${MA06_STUB_PGREP_NODE:-0}" = "1" ]; then
  if [ -n "$show" ]; then echo "88888 node src/index.js"; else echo "88888"; fi
  exit 0
fi
exit 1
`,
};

function toBashPath(nativePath) {
  if (process.platform !== 'win32') return toPosix(nativePath);
  const converted = spawnSync(BASH_BIN, ['-c', 'cygpath -u "$1"', 'bash', nativePath], { encoding: 'utf8' });
  const out = (converted.stdout || '').trim();
  return out || toPosix(nativePath);
}

function createRuntimeStubBin(tmpDir) {
  const bin = path.join(tmpDir, 'stub-bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const [name, body] of Object.entries(SUMMARY_TEST_STUB_FILES)) {
    const file = path.join(bin, name);
    fs.writeFileSync(file, body.replaceAll('\r\n', '\n'), 'utf8');
    fs.chmodSync(file, 0o755);
  }
  return bin;
}

function runtimeSubstitutions(tmpDir) {
  const rt = toPosix(path.join(tmpDir, 'rt'));
  fs.mkdirSync(path.join(tmpDir, 'rt'), { recursive: true });
  return [
    ['/tmp/ma06-server', `${rt}/ma06-server`],
    ['/tmp/ma06-runtime-uploads', `${rt}/ma06-runtime-uploads`],
    ['/tmp/ma06-runtime-temp', `${rt}/ma06-runtime-temp`],
  ];
}

function runtimeEnv(tmpDir, overrides = {}) {
  const stubPath = createRuntimeStubBin(tmpDir);
  const basePath = process.env.PATH || '';
  const sep = path.delimiter;
  return {
    DATABASE_URL: undefined,
    MA06_SYNTHETIC_DB_URL: SYNTH_URL,
    MA06_SYNTHETIC_DB_PORT: SYNTH_PORT,
    MA06_SYNTHETIC_CONTAINER_MODE: '1',
    MA06_REAL_NODE: process.execPath,
    MA06_READ_ONLY_STARTUP: '1',
    PDF_WARM: '0',
    SKIP_RATE_LIMITS: '0',
    PATH: `${stubPath}${sep}${basePath}`,
    ...overrides,
  };
}

function runRuntimeStep(id, tmpDir, evidenceDir, overrides = {}) {
  return runScriptBlock(
    stepById(id).run,
    tmpDir,
    evidenceDir,
    runtimeEnv(tmpDir, overrides),
    runtimeSubstitutions(tmpDir),
    SERVER_DIR,
  );
}

function runtimeFile(tmpDir, name) {
  const p = path.join(tmpDir, 'rt', name);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}

function isBashPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  const res = spawnSync(BASH_BIN, ['-c', `kill -0 ${n} 2>/dev/null`]);
  return res.status === 0;
}

function killStubPids(tmpDir) {
  for (const name of ['ma06-server.pid', 'ma06-server-wrapper.pid']) {
    const raw = runtimeFile(tmpDir, name);
    const pid = Number(String(raw || '').trim());
    if (!Number.isInteger(pid) || pid <= 0) continue;
    spawnSync(BASH_BIN, ['-c', `kill -TERM ${pid} 2>/dev/null || true; sleep 0.1; kill -KILL ${pid} 2>/dev/null || true`]);
  }
}

test('workflow YAML parses and preserves manual-only, pinned-action, and concurrency guards', () => {
  assert.equal(workflow.on?.workflow_dispatch !== undefined, true);
  assert.equal(workflow.on?.push, undefined);
  assert.equal(workflow.on?.pull_request, undefined);
  assert.equal(workflow.permissions?.contents, 'read');
  assert.equal(workflow.concurrency?.['cancel-in-progress'], false);
  assert.match(workflow.concurrency?.group || '', /ma06-phase6e/);
  assert.ok(summaryStep, 'final_summary step exists');
  assert.equal(summaryStep.if, 'always()');
  assert.ok(evidenceStep, 'evidence_collect step exists');
  assert.equal(evidenceStep.if, 'always()');
  const uses = steps.map((s) => s.uses).filter(Boolean);
  assert.ok(uses.length > 0);
  for (const ref of uses) {
    assert.match(ref, /@[0-9a-f]{40}\b/, `action must be pinned to a commit SHA: ${ref}`);
  }
  assert.equal(steps.some((s) => s.if === false), false, 'no disabled if: false steps remain');
});

test('workflow synthetic DB configuration is isolated and passes the guard', () => {
  assert.equal(Object.hasOwn(job.env, 'DATABASE_URL'), false);
  const svc = job.services.postgres;
  assert.equal(svc.image, 'postgres:16');
  assert.equal(svc.env.POSTGRES_USER, 'ma06_synth_ci');
  assert.equal(svc.env.POSTGRES_DB, 'ma06_synthetic_ci');
  const ports = svc.ports.map(String);
  assert.equal(ports.length, 1);
  const [hostPort, containerPort] = ports[0].split(':');
  assert.equal(containerPort, '5432');
  assert.equal(hostPort, SYNTH_PORT);
  assert.notEqual(hostPort, '5432');
  const url =
    `postgres://${svc.env.POSTGRES_USER}:${svc.env.POSTGRES_PASSWORD}` +
    `@127.0.0.1:${hostPort}/${svc.env.POSTGRES_DB}`;
  assert.equal(url, SYNTH_URL);
  const parsed = assertSyntheticDbUrl(SYNTH_URL, {
    [SYNTHETIC_DB_PORT_ENV]: SYNTH_PORT,
  });
  assert.equal(parsed.host, '127.0.0.1');
  assert.equal(parsed.port, Number(SYNTH_PORT));
  assert.equal(parsed.database, 'ma06_synthetic_ci');
  assert.equal(parsed.user, 'ma06_synth_ci');
  assert.equal(job.env[SYNTHETIC_CONTAINER_MODE_ENV], '1');
  assert.match(stepById('synthetic_db').run, /assertVerifiedSyntheticTarget\(client, target, process\.env\)/);
  assert.throws(
    () =>
      assertSyntheticDbUrl(SYNTH_URL, {
        [SYNTHETIC_DB_PORT_ENV]: SYNTH_PORT,
        DATABASE_URL: SYNTH_URL,
      }),
    /MA06_SYNTHETIC_DB_REJECTED|ma06-synthetic-db/,
  );
  assert.ok(preflightStep.run.includes('if [ -n "${DATABASE_URL:-}" ]'));
  assert.match(preflightStep.run, /DATABASE_URL must not be set/);
  assert.match(preflightStep.run, /server\/\.env must not exist/);
  // DATABASE_URL is only exported to the server child after guard validation.
  const start = stepById('runtime_start');
  assert.match(start.run, /assertSyntheticDbUrl\(process\.env\.MA06_SYNTHETIC_DB_URL, process\.env\)/);
  assert.ok(start.run.includes('export DATABASE_URL="$MA06_SYNTHETIC_DB_URL"'));
});

test('runtime steps are enabled, required, and use child-process SIGTERM + orphan checks', () => {
  for (const id of RUNTIME_IDS) {
    const step = stepById(id);
    assert.ok(step, `${id} exists`);
    assert.notEqual(step.if, false, `${id} must not be disabled`);
  }
  assert.equal(stepById('runtime_orphans').if, 'always()');
  assert.equal(summaryStep.if, 'always()');
  assert.equal(evidenceStep.if, 'always()');

  for (const key of [
    'RUNTIME_PREFLIGHT',
    'SYNTHETIC_DB',
    'RUNTIME_START',
    'STARTUP_SMOKE',
    'RUNTIME_SIGTERM',
    'RUNTIME_ORPHANS',
  ]) {
    assert.ok(summaryStep.env[key], `summary env has ${key}`);
  }
  assert.equal(
    Object.keys(summaryStep.env).some((k) => k.startsWith('TEMPLATE_')),
    false,
  );
  for (const label of [
    'RUNTIME synthetic DB isolation preflight',
    'RUNTIME synthetic fixture load + identity verification',
    'RUNTIME read-only server start + exit capture',
    'RUNTIME startup/health/public API/auth guard',
    'RUNTIME SIGTERM/bounded shutdown/port release',
    'RUNTIME orphan process cleanup',
  ]) {
    assert.ok(summaryStep.run.includes(label), `summary classifies: ${label}`);
  }

  const start = stepById('runtime_start');
  assert.match(start.run, /trap cleanup_on_error EXIT/);
  assert.ok(
    start.run.includes(
      "nohup bash -c 'node \"$0\" & child=$!; echo $child > /tmp/ma06-server.pid; wait $child; rc=$?; echo $rc > /tmp/ma06-server.exit' src/index.js",
    ),
    'exit-code wrapper records the real node PID without matching its own command line',
  );
  assert.match(start.run, /stop_pidfile \/tmp\/ma06-server\.pid/);
  assert.match(start.run, /stop_pidfile \/tmp\/ma06-server-wrapper\.pid/);
  assert.ok(start.run.includes('curl -sf --connect-timeout 2 --max-time 5'));
  const smokeRunForBounds = stepById('startup_smoke').run;
  assert.equal((smokeRunForBounds.match(/curl -sS /g) || []).length, 3);
  assert.equal((smokeRunForBounds.match(/--connect-timeout 2 --max-time 5/g) || []).length, 3);
  for (const id of ['runtime_preflight', 'synthetic_db', 'runtime_start', 'startup_smoke', 'runtime_sigterm', 'runtime_orphans']) {
    assert.equal(typeof stepById(id)['timeout-minutes'], 'number', `${id} has a step timeout`);
  }

  const smoke = stepById('startup_smoke');
  assert.match(smoke.run, /\/api\/health/);
  assert.match(smoke.run, /\/api\/public\/properties/);
  assert.match(smoke.run, /\/api\/backup/);
  assert.match(smoke.run, /MA06-SYNTH-0001/);
  assert.match(smoke.run, /content-security-policy/);
  assert.match(smoke.run, /x-powered-by/);
  assert.match(smoke.run, /MA06_READ_ONLY_STARTUP=1 — read-only startup mode active/);
  assert.match(smoke.run, /\[background-jobs\] skipped \(MA06_READ_ONLY_STARTUP=1\)/);

  const sigterm = stepById('runtime_sigterm');
  assert.match(sigterm.run, /kill -TERM "\$PID"/);
  assert.match(sigterm.run, /kill -0 "\$PID"/);
  assert.match(sigterm.run, /ELAPSED=\$\(\(END_EPOCH - START_EPOCH\)\)/);
  assert.match(sigterm.run, /if \[ "\$ELAPSED" -gt 15 \]/);
  assert.match(sigterm.run, /ss -tlnp 2>\/dev\/null \| grep -q ':3099 '/);
  assert.match(sigterm.run, /expected graceful exit code 0/);

  const orphans = stepById('runtime_orphans');
  assert.match(orphans.run, /if pgrep -f "chrome\|chromium" >\/dev\/null 2>&1; then/);
  assert.match(orphans.run, /orphan Chrome\/Chromium processes found \(acceptance criterion: 0\)/);
  assert.match(orphans.run, /orphan 'node src\/index\.js' processes found \(acceptance criterion: 0\)/);
  assert.match(orphans.run, /wc -l \| tr -d ' '/);
  assert.ok(orphans.run.includes("pgrep -f '^node src/index\\.js$'"));
  assert.match(orphans.run, /wrapper process \$WPID still alive/);
  assert.match(orphans.run, /runtime_started=\$STARTED/);
  assert.match(orphans.run, /status=not_applicable/);
});

test('summary script has no unsafe && assignments and every run step passes bash syntax check; inline Node heredocs pass node --check', () => {
  assert.ok(hasBash, 'bash executable is required for these executable tests');
  assert.doesNotMatch(
    summaryStep.run,
    /\]\s*&&\s*(FAILED|SKIPPED|WARNED|BLOCKED)=/,
    'summary must not use `[ ... ] && VAR=1` under set -e',
  );
  assert.match(summaryStep.run, /if \[ "\$required" = "1" \]; then FAILED=1; fi/);
  assert.match(summaryStep.run, /if \[ "\$required" = "1" \]; then SKIPPED=1; fi/);
  // Status model keeps BLOCKED and WARN handling even though all checks are wired.
  assert.match(summaryStep.run, /if \[ "\$blocked" = "1" \] && \[ "\$outcome" = "success" \]/);
  assert.match(summaryStep.run, /elif \[ "\$BLOCKED" -eq 1 \]; then OVERALL=BLOCKED/);
  assert.match(summaryStep.run, /elif \[ "\$WARNED" -eq 1 \]; then OVERALL=WARN/);
  withTempDir((tmpDir, evidenceDir) => {
    let shellCount = 0;
    let nodeCount = 0;
    const heredocRe = /<<'NODE'\r?\n([\s\S]*?)\r?\nNODE(?:\r?\n|$)/g;
    for (const step of steps) {
      if (typeof step.run !== 'string') continue;
      shellCount += 1;
      const label = step.id || step.name || `step-${shellCount}`;
      const shellPath = toPosix(path.join(tmpDir, `step-${shellCount}.sh`));
      fs.writeFileSync(
        shellPath,
        step.run.replaceAll(EVIDENCE_PATH, evidenceDir),
        'utf8',
      );
      const check = spawnSync(BASH_BIN, ['-n', shellPath], { encoding: 'utf8' });
      assert.equal(
        check.status,
        0,
        `${label}: bash -n failed\n${check.stderr}`,
      );
      let match;
      while ((match = heredocRe.exec(step.run)) !== null) {
        nodeCount += 1;
        const jsPath = toPosix(path.join(tmpDir, `inline-${nodeCount}.mjs`));
        fs.writeFileSync(jsPath, match[1], 'utf8');
        const nodeCheck = spawnSync(process.execPath, ['--check', jsPath], {
          encoding: 'utf8',
        });
        assert.equal(
          nodeCheck.status,
          0,
          `${label}: inline node --check failed\n${nodeCheck.stderr}`,
        );
      }
    }
    assert.ok(shellCount >= 15, `expected many run steps, got ${shellCount}`);
    assert.ok(nodeCount >= 6, `expected inline node checks, got ${nodeCount}`);
  });
});

test('runtime preflight accepts the workflow synthetic configuration and rejects existing DATABASE_URL or server/.env', () => {
  assert.ok(hasBash, 'bash executable is required for these executable tests');

  withTempDir((tmpDir, evidenceDir) => {
    preparePreflightRoot(tmpDir);
    const ok = runPreflight(tmpDir, evidenceDir);
    assert.equal(
      ok.status,
      0,
      `preflight should pass\nstdout:\n${ok.stdout}\nstderr:\n${ok.stderr}`,
    );
    assert.match(
      ok.stdout,
      /PASS: synthetic DB guard accepted 127\.0\.0\.1:55439\/ma06_synthetic_ci/,
    );
  });

  withTempDir((tmpDir, evidenceDir) => {
    preparePreflightRoot(tmpDir);
    const existing = runPreflight(tmpDir, evidenceDir, {
      DATABASE_URL: 'postgres://prod:pw@prod.example.com:5432/realestate',
    });
    assert.equal(existing.status, 1);
    assert.match(existing.stdout + existing.stderr, /DATABASE_URL must not be set/);
  });

  withTempDir((tmpDir, evidenceDir) => {
    preparePreflightRoot(tmpDir);
    fs.writeFileSync(
      path.join(tmpDir, 'server', '.env'),
      'DATABASE_URL=postgres://prod:pw@prod.example.com:5432/realestate\n',
      'utf8',
    );
    const dotenv = runPreflight(tmpDir, evidenceDir);
    assert.equal(dotenv.status, 1);
    assert.match(dotenv.stdout + dotenv.stderr, /server\/\.env must not exist/);
  });

  withTempDir((tmpDir, evidenceDir) => {
    preparePreflightRoot(tmpDir);
    const defaultPort = runPreflight(tmpDir, evidenceDir, {
      [SYNTHETIC_DB_PORT_ENV]: '5432',
      [SYNTHETIC_DB_URL_ENV]:
        'postgres://ma06_synth_ci:pw@127.0.0.1:5432/ma06_synthetic_ci',
    });
    assert.equal(defaultPort.status, 1);
    assert.match(defaultPort.stdout + defaultPort.stderr, /port 5432 is refused/);
  });

  withTempDir((tmpDir, evidenceDir) => {
    preparePreflightRoot(tmpDir);
    const badUser = runPreflight(tmpDir, evidenceDir, {
      [SYNTHETIC_DB_URL_ENV]:
        'postgres://postgres:pw@127.0.0.1:55439/ma06_synthetic_ci',
    });
    assert.equal(badUser.status, 1);
    assert.match(
      badUser.stdout + badUser.stderr,
      /MA06_SYNTHETIC_DB_REJECTED|ma06-synthetic-db/,
    );
  });
});

test('all required static and runtime checks pass: FINAL STATUS PASS, final-status.txt PASS, exit 0', () => {
  assert.ok(hasBash, 'bash executable is required for these executable tests');
  withTempDir((tmpDir, evidenceDir) => {
    const result = runSummary(tmpDir, evidenceDir);
    assertSummaryCompleted(result);
    assert.equal(
      result.status,
      0,
      `expected PASS exit 0\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
    );
    for (const line of result.stdout.split(/\r?\n/)) {
      if (line.startsWith('STATIC ') || line.startsWith('RUNTIME ')) {
        assert.match(line, /: PASS$/, `unexpected line: ${line}`);
      }
      assert.doesNotMatch(line, /: FAIL/);
    }
    assert.ok(result.stdout.includes('FINAL STATUS: PASS'));
    assert.ok(result.stdout.includes('PASS: all required'));
    assert.equal(readEvidence(evidenceDir, 'final-status.txt'), 'PASS\n');
    assert.match(readEvidence(evidenceDir, 'status-summary.txt'), /FINAL STATUS: PASS/);
  });
});

test('required runtime failure: FINAL STATUS FAIL, final-status.txt FAIL, exit 1', () => {
  assert.ok(hasBash, 'bash executable is required for these executable tests');
  withTempDir((tmpDir, evidenceDir) => {
    const result = runSummary(tmpDir, evidenceDir, {
      RUNTIME_SIGTERM: 'failure',
    });
    assertSummaryCompleted(result);
    assert.equal(result.status, 1);
    assert.equal(
      lineFor(result.stdout, 'RUNTIME SIGTERM/bounded shutdown/port release'),
      'RUNTIME SIGTERM/bounded shutdown/port release: FAIL',
    );
    assert.ok(result.stdout.includes('FINAL STATUS: FAIL'));
    assert.equal(readEvidence(evidenceDir, 'final-status.txt'), 'FAIL\n');
  });
});

test('required failure outranks skipped runtime steps', () => {
  assert.ok(hasBash, 'bash executable is required for these executable tests');
  withTempDir((tmpDir, evidenceDir) => {
    const result = runSummary(tmpDir, evidenceDir, {
      SYNTAX_CHECKS: 'failure',
      RUNTIME_ORPHANS: 'skipped',
    });
    assertSummaryCompleted(result);
    assert.equal(result.status, 1);
    assert.equal(
      lineFor(result.stdout, 'STATIC syntax checks'),
      'STATIC syntax checks: FAIL',
    );
    assert.ok(result.stdout.includes('FINAL STATUS: FAIL'));
    assert.equal(readEvidence(evidenceDir, 'final-status.txt'), 'FAIL\n');
  });
});

test('required runtime step skipped without failure: FINAL STATUS SKIPPED, exit 1', () => {
  assert.ok(hasBash, 'bash executable is required for these executable tests');
  withTempDir((tmpDir, evidenceDir) => {
    const result = runSummary(tmpDir, evidenceDir, {
      RUNTIME_START: 'skipped',
    });
    assertSummaryCompleted(result);
    assert.equal(result.status, 1);
    assert.equal(
      lineFor(result.stdout, 'RUNTIME read-only server start + exit capture'),
      'RUNTIME read-only server start + exit capture: SKIPPED',
    );
    assert.ok(result.stdout.includes('FINAL STATUS: SKIPPED'));
    assert.equal(readEvidence(evidenceDir, 'final-status.txt'), 'SKIPPED\n');
  });
});

test('warn outcome is reported as FINAL STATUS WARN, exit 1', () => {
  assert.ok(hasBash, 'bash executable is required for these executable tests');
  withTempDir((tmpDir, evidenceDir) => {
    const result = runSummary(tmpDir, evidenceDir, { PREFLIGHT: 'warn' });
    assertSummaryCompleted(result);
    assert.equal(result.status, 1);
    assert.equal(
      lineFor(result.stdout, 'STATIC safety preflight'),
      'STATIC safety preflight: WARN',
    );
    assert.ok(result.stdout.includes('FINAL STATUS: WARN'));
    assert.equal(readEvidence(evidenceDir, 'final-status.txt'), 'WARN\n');
  });
});

test('synthetic target identity: strict local mode, explicit container mapping, and unsafe rejection', async () => {
  const stubClient = (row) => ({ query: async () => ({ rows: [row] }) });
  const target = {
    url: SYNTH_URL,
    host: '127.0.0.1',
    port: Number(SYNTH_PORT),
    database: 'ma06_synthetic_ci',
    user: 'ma06_synth_ci',
  };
  const base = {
    database: 'ma06_synthetic_ci',
    username: 'ma06_synth_ci',
    server_addr: '127.0.0.1',
    server_port: 55439,
    data_directory: '/var/lib/postgresql/data',
  };
  await assert.doesNotReject(() => assertVerifiedSyntheticTarget(stubClient(base), target, {}));
  const container = { ...base, server_addr: '172.17.0.2', server_port: 5432 };
  await assert.rejects(
    () => assertVerifiedSyntheticTarget(stubClient(container), target, {}),
    /connected port 5432 != expected 55439/,
  );
  const containerEnv = { [SYNTHETIC_CONTAINER_MODE_ENV]: '1' };
  await assert.doesNotReject(() => assertVerifiedSyntheticTarget(stubClient(container), target, containerEnv));
  await assert.rejects(
    () => assertVerifiedSyntheticTarget(stubClient({ ...container, username: 'postgres' }), target, containerEnv),
    /connected user/,
  );
  await assert.rejects(
    () => assertVerifiedSyntheticTarget(stubClient({ ...container, database: 'realestate' }), target, containerEnv),
    /connected database/,
  );
  await assert.rejects(
    () => assertVerifiedSyntheticTarget(stubClient({ ...container, server_addr: '203.0.113.9' }), target, containerEnv),
    /expected isolated target/,
  );
  await assert.rejects(
    () => assertVerifiedSyntheticTarget(stubClient({ ...container, server_port: 55440 }), target, containerEnv),
    /connected port/,
  );
  await assert.rejects(
    () => assertVerifiedSyntheticTarget(stubClient({ ...container, server_addr: '10.1.2.3', server_port: 55439 }), target, containerEnv),
    /expected isolated target/,
  );
});

test('runtime scripts: start, smoke, SIGTERM, and orphan checks succeed with safe stubs', () => {
  assert.ok(hasBash, 'bash executable is required');
  withTempDir((tmpDir, evidenceDir) => {
    try {
      const start = runRuntimeStep('runtime_start', tmpDir, evidenceDir);
      assert.equal(start.status, 0, `start failed error=${start.error}\n${start.stdout}\n${start.stderr}`);
      const smoke = runRuntimeStep('startup_smoke', tmpDir, evidenceDir);
      assert.equal(smoke.status, 0, `smoke failed\n${smoke.stdout}\n${smoke.stderr}`);
      const sig = runRuntimeStep('runtime_sigterm', tmpDir, evidenceDir);
      assert.equal(sig.status, 0, `sigterm failed\n${sig.stdout}\n${sig.stderr}`);
      assert.equal((runtimeFile(tmpDir, 'ma06-server.exit') || '').trim(), '0');
      assert.match(readEvidence(evidenceDir, 'sigterm-result.txt') || '', /exit_code=0/);
      assert.match(readEvidence(evidenceDir, 'port-release.txt') || '', /port_released=true/);
      const orph = runRuntimeStep('runtime_orphans', tmpDir, evidenceDir);
      assert.equal(orph.status, 0, `orphans failed\n${orph.stdout}\n${orph.stderr}`);
      assert.match(readEvidence(evidenceDir, 'orphan-check.txt') || '', /runtime_started=1/);
      assert.match(readEvidence(evidenceDir, 'orphan-check.txt') || '', /status=pass/);
      assert.equal(fs.existsSync(path.join(tmpDir, 'rt', 'ma06-runtime-uploads')), false);
      assert.equal(fs.existsSync(path.join(tmpDir, 'rt', 'ma06-runtime-temp')), false);
    } finally {
      killStubPids(tmpDir);
    }
  });
});

test('runtime scripts: startup failure is reported and smoke failure cleans up node and wrapper', () => {
  assert.ok(hasBash, 'bash executable is required');
  withTempDir((tmpDir, evidenceDir) => {
    try {
      const failed = runRuntimeStep('runtime_start', tmpDir, evidenceDir, {
        MA06_STUB_NODE_MODE: 'exit-before-ready',
        MA06_STUB_CURL_FAIL_HEALTH: '1',
      });
      assert.equal(failed.status, 1);
      assert.match(failed.stdout + failed.stderr, /server exited before becoming ready/);
    } finally {
      killStubPids(tmpDir);
    }
  });
  withTempDir((tmpDir, evidenceDir) => {
    try {
      const start = runRuntimeStep('runtime_start', tmpDir, evidenceDir);
      assert.equal(start.status, 0, `start failed\n${start.stdout}\n${start.stderr}`);
      const nodePid = Number((runtimeFile(tmpDir, 'ma06-server.pid') || '').trim());
      const wrapperPid = Number((runtimeFile(tmpDir, 'ma06-server-wrapper.pid') || '').trim());
      const smoke = runRuntimeStep('startup_smoke', tmpDir, evidenceDir, { MA06_STUB_CURL_FAIL_PROPERTIES: '1' });
      assert.equal(smoke.status, 1);
      assert.match(smoke.stdout + smoke.stderr, /synthetic property MA06-SYNTH-0001 not listed/);
      assert.equal(isBashPidAlive(nodePid), false, 'node must be stopped on smoke failure');
      assert.equal(isBashPidAlive(wrapperPid), false, 'wrapper must be stopped on smoke failure');
    } finally {
      killStubPids(tmpDir);
    }
  });
});

test('runtime scripts: non-zero SIGTERM exit and port-release failure are reported', () => {
  assert.ok(hasBash, 'bash executable is required');
  withTempDir((tmpDir, evidenceDir) => {
    try {
      const start = runRuntimeStep('runtime_start', tmpDir, evidenceDir, { MA06_STUB_NODE_TERM_EXIT: '3' });
      assert.equal(start.status, 0, `start failed\n${start.stdout}\n${start.stderr}`);
      const sig = runRuntimeStep('runtime_sigterm', tmpDir, evidenceDir);
      assert.equal(sig.status, 1);
      assert.match(sig.stdout + sig.stderr, /expected graceful exit code 0, got 3/);
      assert.match(readEvidence(evidenceDir, 'sigterm-result.txt') || '', /exit_code=3/);
    } finally {
      killStubPids(tmpDir);
    }
  });
  withTempDir((tmpDir, evidenceDir) => {
    const counter = toPosix(path.join(tmpDir, 'ss-count'));
    try {
      const start = runRuntimeStep('runtime_start', tmpDir, evidenceDir, { MA06_STUB_SS_COUNTER: counter });
      assert.equal(start.status, 0, `start failed\n${start.stdout}\n${start.stderr}`);
      const sig = runRuntimeStep('runtime_sigterm', tmpDir, evidenceDir, {
        MA06_STUB_SS_COUNTER: counter,
        MA06_STUB_SS_BUSY_ON_CALL: '2',
      });
      assert.equal(sig.status, 1);
      assert.match(sig.stdout + sig.stderr, /port 3099 still in use after shutdown/);
    } finally {
      killStubPids(tmpDir);
    }
  });
});

test('runtime scripts: orphan detection failure and not-applicable status are reported', () => {
  assert.ok(hasBash, 'bash executable is required');
  withTempDir((tmpDir, evidenceDir) => {
    try {
      fs.mkdirSync(path.join(tmpDir, 'rt'), { recursive: true });
      fs.writeFileSync(path.join(tmpDir, 'rt', 'ma06-server.started'), '1', 'utf8');
      const orph = runRuntimeStep('runtime_orphans', tmpDir, evidenceDir, { MA06_STUB_PGREP_NODE: '1' });
      assert.equal(orph.status, 1);
      assert.match(orph.stdout + orph.stderr, /orphan 'node src\/index\.js' processes found/);
    } finally {
      killStubPids(tmpDir);
    }
  });
  withTempDir((tmpDir, evidenceDir) => {
    const orph = runRuntimeStep('runtime_orphans', tmpDir, evidenceDir);
    assert.equal(orph.status, 0, `orphans failed\n${orph.stdout}\n${orph.stderr}`);
    assert.match(readEvidence(evidenceDir, 'orphan-check.txt') || '', /status=not_applicable/);
  });
});

test('summary reports orphan check skipped when runtime start did not succeed', () => {
  assert.ok(hasBash, 'bash executable is required');
  withTempDir((tmpDir, evidenceDir) => {
    const result = runSummary(tmpDir, evidenceDir, {
      RUNTIME_START: 'failure',
      RUNTIME_ORPHANS: 'success',
    });
    assertSummaryCompleted(result);
    assert.equal(result.status, 1);
    assert.ok(result.stdout.includes('RUNTIME orphan process cleanup: SKIPPED (runtime server did not start)'));
    assert.ok(result.stdout.includes('FINAL STATUS: FAIL'));
  });
});

test('evidence collection runs after summary failure and records final status', () => {
  assert.ok(hasBash, 'bash executable is required for these executable tests');
  withTempDir((tmpDir, evidenceDir) => {
    const summary = runSummary(tmpDir, evidenceDir, { SYNTAX_CHECKS: 'failure' });
    assertSummaryCompleted(summary);
    assert.equal(summary.status, 1);
    assert.equal(readEvidence(evidenceDir, 'final-status.txt'), 'FAIL\n');

    const evidence = runScriptBlock(
      evidenceStep.run,
      tmpDir,
      evidenceDir,
      {},
      [
        [/\$\{\{\s*github\.run_id\s*\}\}/g, '900001'],
        [/\$\{\{\s*github\.run_attempt\s*\}\}/g, '1'],
      ],
    );
    assert.equal(evidence.error, undefined, `spawn error: ${evidence.error}`);
    assert.equal(
      evidence.status,
      0,
      `evidence step failed.\nstdout:\n${evidence.stdout}\nstderr:\n${evidence.stderr}`,
    );
    assert.match(readEvidence(evidenceDir, 'summary.txt'), /Final status: FAIL/);
    assert.ok(readEvidence(evidenceDir, 'node-version.txt') !== null);
    assert.ok(readEvidence(evidenceDir, 'process-snapshot.txt') !== null);
    assert.equal(readEvidence(evidenceDir, 'final-status.txt'), 'FAIL\n');
  });
});
