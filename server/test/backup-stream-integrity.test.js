// ============================================================
//  Streaming backup integrity regression test.
//  A backup created by /api/backup/create must carry an HMAC over the
//  canonical data object that /api/backup/restore validates.
//  Uses a disposable PostgreSQL test DB and isolated backup roots.
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, request, login,
} from './helpers.js';

test('streaming backup integrity HMAC is accepted by restore confirmation', async () => {
  await setupTestDb();
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-stream-integrity-'));
  const backupDir = path.join(fixture, 'backups');
  const stagingRoot = path.join(fixture, 'restore-staging');
  const replacedRoot = path.join(fixture, 'restore-replaced');
  let port = null;
  try {
    port = await startTestServer({
      BACKUP_DIR: backupDir,
      RESTORE_STAGING_ROOT: stagingRoot,
      RESTORE_REPLACED_ROOT: replacedRoot,
    });
    const admin = await login(port, 'admin', 'admin123');
    assert.ok(admin.cookie, `admin login failed: ${JSON.stringify(admin.body)}`);
    const cookie = admin.cookie;
    const csrf = admin.csrf;

    const created = await request(port, '/api/backup/create', {
      method: 'POST', cookie, csrfCookie: csrf, csrfHeader: csrf,
      body: { note: 'stream-integrity-regression' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const downloaded = await request(port, `/api/backup/${created.body.backup.id}/download`, {
      cookie, raw: true,
    });
    assert.equal(downloaded.status, 200);
    const backup = JSON.parse(downloaded.body.toString('utf8'));
    assert.equal(backup.integrity?.algorithm, 'hmac-sha256');
    assert.match(backup.integrity?.digest || '', /^[0-9a-f]{64}$/);

    const form = new FormData();
    form.append('file', new Blob([downloaded.body], { type: 'application/json' }), 'backup.json');
    const prepared = await request(port, '/api/backup/restore', {
      method: 'POST', cookie, csrfCookie: csrf, csrfHeader: csrf, form,
    });
    assert.equal(prepared.status, 409, JSON.stringify(prepared.body));
    assert.ok(prepared.body.confirmationToken, 'confirmation token expected');

    const confirmed = await request(port, '/api/backup/restore', {
      method: 'POST', cookie, csrfCookie: csrf, csrfHeader: csrf,
      body: { confirmationToken: prepared.body.confirmationToken, confirmationText: 'RESTORE' },
    });
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));

    const stagingEntries = fs.existsSync(stagingRoot) ? fs.readdirSync(stagingRoot) : [];
    assert.deepEqual(stagingEntries, [], 'successful restore must remove its staging directory');
  } finally {
    if (port) await stopTestServer().catch(() => {});
    await dropTestDb().catch(() => {});
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

// Regression: users.plan_id is added by ALTER TABLE ... REFERENCES plans(id).
// Restore must insert plans before users; inline CREATE TABLE parsing alone
// missed this dependency and broke real restores when a user had a plan_id.
test('restore TABLES order respects foreign keys added by ALTER TABLE (plans before users)', () => {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const backupSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'routes', 'backup.js'), 'utf8');
  const schemaSql = fs.readFileSync(path.join(__dirname, '..', 'src', 'schema.sql'), 'utf8');
  const tableBlock = backupSrc.match(/const TABLES = \[([\s\S]*?)\n\];/);
  assert.ok(tableBlock, 'TABLES array must be found in backup.js');
  const tables = [...tableBlock[1].replace(/\/\/[^\n]*/g, '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.equal(tables.length, 52, 'expected 52 backed-up tables');

  const deps = new Map(tables.map((t) => [t, new Set()]));
  for (const m of schemaSql.matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+([a-zA-Z_]+)\s*\(([\s\S]*?)\);/g)) {
    const table = m[1];
    for (const r of m[2].matchAll(/REFERENCES\s+([a-zA-Z_]+)\s*\(/g)) {
      if (r[1] !== table && deps.has(table)) deps.get(table).add(r[1]);
    }
  }
  for (const m of schemaSql.matchAll(/ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?([a-zA-Z_]+)([\s\S]*?);/g)) {
    const table = m[1];
    for (const r of m[2].matchAll(/REFERENCES\s+([a-zA-Z_]+)\s*\(/g)) {
      if (r[1] !== table && deps.has(table)) deps.get(table).add(r[1]);
    }
  }
  const pos = new Map(tables.map((t, i) => [t, i]));
  for (const table of tables) {
    for (const dep of deps.get(table) || []) {
      if (!pos.has(dep)) continue;
      assert.ok(pos.get(dep) < pos.get(table), `FK order violated: ${dep} must come before ${table}`);
    }
  }
  assert.ok(pos.get('plans') < pos.get('users'), 'plans must come before users');
  assert.equal(tables[tables.length - 1], 'backups', 'backups must be last');
});
