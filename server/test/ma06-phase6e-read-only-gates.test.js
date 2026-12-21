// ============================================================
// MA-06 Phase 6E — isolated Phase 6E regression tests (not the full test suite)
// ------------------------------------------------------------
// Copies the essential Phase 6E assertions from
// read-only-startup-gates.test.js, limited to the Phase 6E scope.
// Never accesses prohibited test files.
// Synthetic DB integration tests run ONLY when
// MA06_SYNTHETIC_DB_URL + MA06_SYNTHETIC_DB_PORT are set and pass
// the isolation guard (loopback, dedicated non-5432 port, dedicated
// synthetic user/database, never DATABASE_URL).
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, rmSync, mkdtempSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import pg from 'pg';
import {
  READ_ONLY_STARTUP_ENV,
  parseReadOnlyStartup,
  isReadOnlyStartup,
  assertReadOnlyStartupConfig,
  readOnlySideEffectGate,
} from '../src/lib/readOnlyStartup.js';
import {
  assertSyntheticDbUrl,
  assertVerifiedSyntheticTarget,
  SYNTHETIC_DB_URL_ENV,
  SYNTHETIC_DB_PORT_ENV,
} from './helpers/ma06SyntheticDb.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.join(__dirname, '..');
const FIXTURE_PATH = path.join(__dirname, 'fixtures', 'ma06-synthetic-schema.sql');
const CANDIDATE_WORKFLOW = process.env.MA06_CANDIDATE_WORKFLOW || '';

const read = (rel) => readFileSync(path.join(__dirname, '..', rel), 'utf8');

// ---------------- Packages C: read-only configuration ----------------

test('read-only config: absent defaults to normal mode', () => {
  const p = parseReadOnlyStartup({});
  assert.equal(p.mode, 'normal');
  assert.equal(p.enabled, false);
  assert.equal(p.valid, true);
  assert.equal(isReadOnlyStartup({}), false);
});

test('read-only config: "1" enables, "0" and "" disable', () => {
  assert.equal(parseReadOnlyStartup({ [READ_ONLY_STARTUP_ENV]: '1' }).enabled, true);
  assert.equal(parseReadOnlyStartup({ [READ_ONLY_STARTUP_ENV]: '1' }).mode, 'readonly');
  assert.equal(parseReadOnlyStartup({ [READ_ONLY_STARTUP_ENV]: '0' }).enabled, false);
  assert.equal(parseReadOnlyStartup({ [READ_ONLY_STARTUP_ENV]: '0' }).valid, true);
  assert.equal(parseReadOnlyStartup({ [READ_ONLY_STARTUP_ENV]: '' }).enabled, false);
  assert.equal(parseReadOnlyStartup({ [READ_ONLY_STARTUP_ENV]: '' }).valid, true);
  // deterministic trim of surrounding whitespace
  assert.equal(parseReadOnlyStartup({ [READ_ONLY_STARTUP_ENV]: ' 1 ' }).enabled, true);
});

test('read-only config: ambiguous truthy values are invalid and fail fast', () => {
  for (const bad of ['true', 'TRUE', 'yes', 'on', '2', 'enabled', 'false']) {
    const p = parseReadOnlyStartup({ [READ_ONLY_STARTUP_ENV]: bad });
    assert.equal(p.valid, false, `${bad} must be invalid`);
    assert.equal(p.mode, 'invalid');
    assert.equal(p.enabled, false);
    assert.throws(
      () => assertReadOnlyStartupConfig({ [READ_ONLY_STARTUP_ENV]: bad }),
      /INVALID_MA06_READ_ONLY_STARTUP|invalid MA06_READ_ONLY_STARTUP/,
    );
  }
});

test('read-only config: deterministic, no hidden state', () => {
  const env = { [READ_ONLY_STARTUP_ENV]: '1' };
  assert.equal(isReadOnlyStartup(env), true);
  assert.equal(isReadOnlyStartup(env), true);
  env[READ_ONLY_STARTUP_ENV] = '0';
  assert.equal(isReadOnlyStartup(env), false);
  assert.equal(assertReadOnlyStartupConfig({}), false);
});

test('read-only config: import-time gate rejects invalid values before filesystem side effects', async () => {
  assert.throws(
    () => readOnlySideEffectGate({ [READ_ONLY_STARTUP_ENV]: 'yes' }),
    /INVALID_MA06_READ_ONLY_STARTUP|invalid MA06_READ_ONLY_STARTUP/,
  );
  assert.equal(readOnlySideEffectGate({ [READ_ONLY_STARTUP_ENV]: '1' }), true);
  assert.equal(readOnlySideEffectGate({}), false);
  const root = mkdtempSync(path.join(os.tmpdir(), 'ma06-ro-gate-'));
  const uploadDir = path.join(root, 'uploads');
  try {
    const res = await runNodeOnce(
      ['--input-type=module', '-e', "await import('./src/middleware/upload.js');"],
      { MA06_READ_ONLY_STARTUP: 'yes', UPLOAD_DIR: uploadDir },
    );
    assert.notEqual(res.code, 0, 'invalid flag must fail import');
    assert.match(res.out + res.err, /INVALID_MA06_READ_ONLY_STARTUP|invalid MA06_READ_ONLY_STARTUP/);
    assert.equal(existsSync(uploadDir), false, 'invalid flag must not create UPLOAD_DIR');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ---------------- Packages C/D: static gate/security wiring ----------------

test('startup gates: index.js implements read-only gates and keeps security controls', () => {
  const src = read('src/index.js');
  assert.match(src, /assertReadOnlyStartupConfig\(\)/);
  assert.match(src, /if \(!READ_ONLY_STARTUP && process\.env\.AUTO_SETUP === 'true'\)/);
  assert.match(src, /suppressed — MA06_READ_ONLY_STARTUP=1 wins over AUTO_SETUP=true/);
  assert.match(src, /webhook registration skipped \(read-only mode\)/);
  assert.match(src, /warm-up skipped \(read-only mode\)/);
  assert.match(src, /read-only mode: skipped Redis warm-up/);
  assert.match(src, /read-only mode — skipped UPLOAD_DIR creation/);
  assert.match(src, /\[background-jobs\] skipped \(MA06_READ_ONLY_STARTUP=1\)/);
  assert.match(src, /if \(!READ_ONLY_STARTUP && process\.env\.NODE_ENV !== 'production' && process\.env\.SETTINGS_ENCRYPTION_KEY === undefined\)/);
  // Security controls preserved (not disabled by read-only mode)
  assert.match(src, /app\.use\(helmet\(/);
  assert.match(src, /app\.use\(csrfProtect\)/);
  assert.match(src, /requireStrongSecret\(\)/);
  assert.match(src, /registerShutdownHandlers\(/);
  assert.match(src, /app\.use\('\/api\/auth', authRoutes\)/);
  // Import-time filesystem creation is also gated (upload middleware, brand dir, backup dir).
  const uploadSrc = read('src/middleware/upload.js');
  assert.match(uploadSrc, /if \(readOnlySideEffectGate\(\)\)/);
  assert.match(uploadSrc, /skipped upload middleware directory creation/);
  const settingsSrc = read('src/routes/settings.js');
  assert.match(settingsSrc, /if \(readOnlySideEffectGate\(\)\)/);
  assert.match(settingsSrc, /skipped BRAND_DIR creation/);
  const backupSrc = read('src/routes/backup.js');
  assert.match(backupSrc, /if \(readOnlySideEffectGate\(\)\)/);
  assert.match(backupSrc, /skipped BACKUP_DIR creation/);
});

test('background jobs: read-only guard exists before first job registration', () => {
  const src = read('src/backgroundJobs.js');
  const guardAt = src.indexOf('if (isReadOnlyStartup())');
  const firstJobAt = src.indexOf('startCloudAutoBackup({ wrap:');
  assert.ok(guardAt > -1, 'read-only guard must exist');
  assert.ok(firstJobAt > guardAt, 'guard must run before job registration');
  assert.match(src, /import \{ isReadOnlyStartup \} from '\.\/lib\/readOnlyStartup\.js'/);
});

test('shutdown: SIGTERM/SIGINT handler preserved with bounded cleanup', () => {
  const src = read('src/lib/shutdown.js');
  assert.match(src, /process\.on\('SIGTERM', shutdown\)/);
  assert.match(src, /process\.on\('SIGINT', shutdown\)/);
  assert.match(src, /setTimeout\(r, 10_000\)/);
  assert.match(src, /process\.exit\(0\)/);
});

// ---------------- Startup fail-fast (child processes, no DB) ----------------

function runNodeOnce(args, env, timeoutMs = 15000) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: SERVER_DIR,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, timeoutMs);
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, out, err });
    });
  });
}

test('startup: invalid MA06_READ_ONLY_STARTUP value exits 1 before listening', async () => {
  const res = await runNodeOnce(['src/index.js'], {
    MA06_READ_ONLY_STARTUP: 'yes',
    NODE_ENV: 'test',
    DOTENV_NO_OVERRIDE: '1',
    JWT_SECRET: 'x'.repeat(64),
    SETTINGS_ENCRYPTION_KEY: 'a'.repeat(64),
    DATABASE_URL: 'postgres://ma06_synth_user:x@127.0.0.1:59996/ma06_synthetic_never',
  });
  assert.equal(res.code, 1);
  assert.match(res.out + res.err, /invalid MA06_READ_ONLY_STARTUP/);
  assert.doesNotMatch(res.out, /Real Estate API running/);
});

test('startup: security initialization still fails fast in read-only mode', async () => {
  const res = await runNodeOnce(['src/index.js'], {
    MA06_READ_ONLY_STARTUP: '1',
    NODE_ENV: 'test',
    DOTENV_NO_OVERRIDE: '1',
    JWT_SECRET: 'short',
    SETTINGS_ENCRYPTION_KEY: 'a'.repeat(64),
    DATABASE_URL: 'postgres://ma06_synth_user:x@127.0.0.1:59996/ma06_synthetic_never',
  });
  assert.equal(res.code, 1);
  assert.match(res.out + res.err, /JWT_SECRET/);
});

// ---------------- Package E guard unit tests ----------------

test('synthetic DB guard rejects unsafe targets', () => {
  const env = { [SYNTHETIC_DB_PORT_ENV]: '55439', DATABASE_URL: 'postgres://prod:pw@prod.example.com:5432/realestate' };
  const good = 'postgres://ma06_synth_user:pw@127.0.0.1:55439/ma06_synthetic_test1';
  const parsed = assertSyntheticDbUrl(good, env);
  assert.equal(parsed.port, 55439);
  assert.equal(parsed.database, 'ma06_synthetic_test1');

  const bads = [
    'postgres://ma06_synth_user:pw@prod.example.com:55439/ma06_synthetic_test1',
    'postgres://ma06_synth_user:pw@127.0.0.1:5432/ma06_synthetic_test1',
    'postgres://ma06_synth_user:pw@127.0.0.1:55439/realestate_prod',
    'postgres://postgres:pw@127.0.0.1:55439/ma06_synthetic_test1',
    'postgres://ma06_synth_user:pw@127.0.0.1:55439/ma06_synthetic_prod',
    'mysql://ma06_synth_user:pw@127.0.0.1:55439/ma06_synthetic_test1',
    env.DATABASE_URL,
  ];
  for (const bad of bads) {
    assert.throws(() => assertSyntheticDbUrl(bad, env), /MA06_SYNTHETIC_DB_REJECTED|ma06-synthetic-db/);
  }
  assert.throws(() => assertSyntheticDbUrl('', env), /MA06_SYNTHETIC_DB_REJECTED|ma06-synthetic-db/);
});

// ---------------- Package F: shutdown handler bounds (child) ----------------

test('shutdown: SIGTERM handler exits 0 and cleanup is bounded', async () => {
  const script = `
    import { registerShutdownHandlers } from './src/lib/shutdown.js';
    let closed = false;
    registerShutdownHandlers({
      closeMega: () => { closed = true; },
      closeSharedBrowser: () => new Promise(() => {}),
    });
    process.emit('SIGTERM');
    setInterval(() => {}, 1000);
    setTimeout(() => { console.error('handler did not exit; closed=' + closed); process.exit(3); }, 14000).unref();
  `;
  const started = Date.now();
  const res = await runNodeOnce(['--input-type=module', '-e', script], {}, 16000);
  const elapsed = Date.now() - started;
  assert.equal(res.code, 0, `expected exit 0, got ${res.code} (${res.err})`);
  assert.ok(elapsed < 13000, `bounded cleanup exceeded 13s (${elapsed}ms)`);
});

// ---------------- CI truthfulness (candidate workflow) ----------------

test('CI candidate workflow: truthfulness, concurrency, no false green', { skip: !CANDIDATE_WORKFLOW }, () => {
  const src = readFileSync(CANDIDATE_WORKFLOW, 'utf8');
  // Package B — concurrency
  assert.match(src, /concurrency:\s*\n\s*group:\s*ma06-phase6d-\$\{\{\s*github\.workflow\s*\}\}-\$\{\{\s*github\.ref\s*\}\}/);
  assert.match(src, /cancel-in-progress:\s*false/);
  // Package A — statuses and failure preservation
  assert.match(src, /PASS \| FAIL \| WARN \| BLOCKED \| SKIPPED/);
  assert.match(src, /FINAL STATUS: \$OVERALL/);
  assert.match(src, /if \[ "\$FAILED" -eq 1 \]; then OVERALL=FAIL/);
  assert.match(src, /elif \[ "\$BLOCKED" -eq 1 \]; then OVERALL=BLOCKED/);
  assert.match(src, /elif \[ "\$SKIPPED" -eq 1 \]; then OVERALL=SKIPPED/);
  assert.match(src, /elif \[ "\$WARNED" -eq 1 \]; then OVERALL=WARN/);
  assert.match(src, /if \[ "\$OVERALL" != "PASS" \]; then[\s\S]*?exit 1/);
  assert.match(src, /id: final_summary\n\s+if: always\(\)/);
  // No summary masking: required step outcomes are aggregated; failures set FAILED=1.
  assert.match(src, /emit "\$name: FAIL"/);
  assert.match(src, /if \[ "\$required" = "1" \]; then FAILED=1; fi/);
  assert.match(src, /if \[ "\$required" = "1" \]; then SKIPPED=1; fi/);
  // Runtime checks are wired and bounded; container identity + anchored orphan pattern.
  for (const id of ['runtime_preflight', 'synthetic_db', 'runtime_start', 'startup_smoke', 'runtime_sigterm', 'runtime_orphans']) {
    assert.match(src, new RegExp(`id: ${id}`));
  }
  assert.match(src, /MA06_SYNTHETIC_CONTAINER_MODE: '1'/);
  assert.match(src, /assertVerifiedSyntheticTarget\(client, target, process\.env\)/);
  assert.match(src, /--connect-timeout 2 --max-time 5/);
  assert.ok(src.includes("pgrep -f '^node src/index\\.js$'"));
  assert.match(src, /runtime server did not start/);
  // Evidence collection/upload still execute after failure.
  assert.match(src, /- name: Collect evidence\n\s+id: evidence_collect\n\s+if: always\(\)/);
  assert.match(src, /- name: Upload evidence artifact\n\s+if: always\(\)/);
  // Artifact name is run-scoped (no collision).
  assert.match(src, /name: ma06-phase6d-evidence-\$\{\{\s*github\.run_id\s*\}\}-\$\{\{\s*github\.run_attempt\s*\}\}/);
  // Review findings removed/fixed
  assert.doesNotMatch(src, /RUN_STARTUP_SMOKE/);
  assert.doesNotMatch(src, /sort \| head -60/);
  assert.match(src, /command -v gpgv/);
  assert.match(src, /orphan 'node src\/index\.js' processes found \(acceptance criterion: 0\)/);
});

// ---------------- Integration: synthetic DB + real HTTP + shutdown ----------------

const SYNTH_URL = process.env[SYNTHETIC_DB_URL_ENV] || '';
const HAS_SYNTH = Boolean(SYNTH_URL && process.env[SYNTHETIC_DB_PORT_ENV]);

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      return res;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error(`timeout waiting for ${url}`);
}

function startServer(env) {
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_DIR,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  return { child, logs: () => out + err };
}

test('integration: synthetic DB fixture + read-only HTTP/shutdown/filesystem', { skip: !HAS_SYNTH }, async (t) => {
  const target = assertSyntheticDbUrl(SYNTH_URL, process.env);
  const client = new pg.Client({ connectionString: target.url, ssl: false });
  await client.connect();
  try {
    await assertVerifiedSyntheticTarget(client, target);
    const fixtureSql = readFileSync(FIXTURE_PATH, 'utf8');
    await client.query(fixtureSql);
  } finally {
    await client.end();
  }

  const uploadDir = path.join(SERVER_DIR, 'tmp-ma06-nonexistent-uploads-' + process.pid);
  const tempDir = path.join(SERVER_DIR, 'tmp-ma06-nonexistent-temp-' + process.pid);
  assert.equal(existsSync(uploadDir), false);
  assert.equal(existsSync(tempDir), false);

  const port = await getFreePort();
  const serverEnv = {
    NODE_ENV: 'test',
    DOTENV_NO_OVERRIDE: '1',
    MA06_READ_ONLY_STARTUP: '1',
    DATABASE_URL: target.url,
    DB_SSL: 'false',
    JWT_SECRET: 'b'.repeat(64),
    SETTINGS_ENCRYPTION_KEY: 'a'.repeat(64),
    PORT: String(port),
    UPLOAD_DIR: uploadDir,
    TEMP_DIR: tempDir,
    PDF_WARM: '1',
    SITE_URL: 'https://ma06-telegram.invalid.example',
    AUTO_SETUP: 'true',
    SINGLE_INSTANCE: '1',
    REDIS_URL: '',
    SKIP_RATE_LIMITS: '0',
  };
  const { child, logs } = startServer(serverEnv);
  t.after(() => {
    try { child.kill('SIGKILL'); } catch {}
    try { rmSync(uploadDir, { recursive: true, force: true }); } catch {}
    try { rmSync(tempDir, { recursive: true, force: true }); } catch {}
  });

  const healthRes = await waitForHttp(`http://127.0.0.1:${port}/api/health`);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.db, 'ok');
  assert.equal(health.rateLimit, 'memory');
  assert.ok(healthRes.headers.get('content-security-policy'), 'helmet CSP header must be present');
  assert.equal(healthRes.headers.get('x-powered-by'), null);

  const propsRes = await fetch(`http://127.0.0.1:${port}/api/public/properties`);
  assert.equal(propsRes.status, 200);
  const props = await propsRes.json();
  assert.ok(Array.isArray(props.items));
  assert.ok(props.items.some((p) => p.code === 'MA06-SYNTH-0001'), 'synthetic property must be listed');

  // Required auth middleware remains enabled.
  const protectedRes = await fetch(`http://127.0.0.1:${port}/api/backup`);
  assert.equal(protectedRes.status, 401);

  // Filesystem safety: read-only startup created no upload/temp directories.
  assert.equal(existsSync(uploadDir), false, 'UPLOAD_DIR must not be created in read-only mode');
  assert.equal(existsSync(tempDir), false, 'TEMP_DIR must not be created in read-only mode');

  // Side-effect suppression logs.
  const logText = logs();
  assert.match(logText, /\[auto-setup\] suppressed — MA06_READ_ONLY_STARTUP=1 wins over AUTO_SETUP=true/);
  assert.match(logText, /\[telegram\] webhook registration skipped \(read-only mode\)/);
  assert.match(logText, /\[pdf-html\] warm-up skipped \(read-only mode\)/);
  assert.match(logText, /\[rate-limit\] read-only mode: skipped Redis warm-up/);
  assert.match(logText, /\[background-jobs\] skipped \(MA06_READ_ONLY_STARTUP=1\)/);
  assert.match(logText, /\[uploads\] read-only mode — skipped UPLOAD_DIR creation/);
  assert.doesNotMatch(logText, /\[auto-setup\] done/);

  // Shutdown: terminate and confirm process is gone (no orphan).
  const exitPromise = new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal })));
  child.kill();
  const exited = await exitPromise;
  assert.ok(exited.code !== null || exited.signal !== null, 'server process must exit');
  await new Promise((r) => setTimeout(r, 300));
  let alive = true;
  try { process.kill(child.pid, 0); } catch { alive = false; }
  assert.equal(alive, false, 'no orphan server process may remain');
});
