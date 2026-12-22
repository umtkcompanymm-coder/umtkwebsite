import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setupTestDb, dropTestDb, testDbUrl } from './helpers.js';

let store;
let pool;
let roots;

function makeRoots() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-restore-confirm-db-'));
  const made = {
    base,
    uploadRoot: path.join(base, 'uploads'),
    stagingRoot: path.join(base, 'staging'),
    replacedRoot: path.join(base, 'replaced'),
    backupRoot: path.join(base, 'backups'),
  };
  for (const key of ['uploadRoot', 'stagingRoot', 'replacedRoot', 'backupRoot']) {
    fs.mkdirSync(made[key], { recursive: true, mode: 0o700 });
  }
  store.configureRestoreConfirmations(made);
  return made;
}

function makeUpload(overrides = {}) {
  const stagingDir = fs.mkdtempSync(path.join(roots.stagingRoot, 'stage-'));
  const stagedPath = path.join(stagingDir, `upload-${crypto.randomUUID()}.up`);
  fs.writeFileSync(stagedPath, 'zip');
  return {
    userId: 1,
    restoreKind: 'upload',
    backupId: null,
    stagedPath,
    stagingDir,
    replacedDir: null,
    originalName: 'upload.zip',
    stagedFiles: [],
    ...overrides,
  };
}

function makeById(backupId = 7, overrides = {}) {
  const stagingDir = fs.mkdtempSync(path.join(roots.stagingRoot, 'byid-'));
  fs.writeFileSync(path.join(roots.backupRoot, 'backup.json'), '{}');
  return {
    userId: 1,
    restoreKind: 'by-id',
    backupId,
    stagedPath: null,
    stagingDir,
    replacedDir: null,
    originalName: 'backup.json',
    stagedFiles: [],
    ...overrides,
  };
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

test.before(async () => {
  process.env.DOTENV_NO_OVERRIDE = '1';
  await setupTestDb();
  const dbUrl = testDbUrl();
  const dbName = new URL(dbUrl).pathname.replace(/^\//, '');
  assert.match(dbName, /^realestate_test_\d+$/);
  assert.notEqual(dbName, 'realestate');
  process.env.DATABASE_URL = dbUrl;
  const dbMod = await import('../src/db.js');
  pool = dbMod.pool;
  store = await import('../src/lib/restoreConfirmations.js');
  roots = makeRoots();
  await pool.query(`INSERT INTO users (id, username, password_hash, role) VALUES (1, 'admin', 'x', 'admin') ON CONFLICT (id) DO NOTHING`);
  await pool.query(`INSERT INTO backups (id, filename) VALUES (7, 'backup.json') ON CONFLICT (id) DO NOTHING`);
});

test.after(async () => {
  await dropTestDb().catch(() => {});
  if (roots?.base) fs.rmSync(roots.base, { recursive: true, force: true });
});

test('issue stores only token hash and binds user/operation', async () => {
  const issued = await store.issueRestoreConfirmation(makeUpload());
  assert.ok(issued.confirmationToken);
  assert.match(issued.confirmationToken, /^[0-9a-f]{64}$/);
  const rows = await pool.query('SELECT token_hash FROM restore_confirmations');
  assert.ok(rows.rows.some((r) => r.token_hash !== issued.confirmationToken));
  const row = await pool.query('SELECT * FROM restore_confirmations WHERE token_hash=$1', [hashToken(issued.confirmationToken)]);
  assert.equal(row.rows.length, 1);
  assert.equal(row.rows[0].user_id, 1);
  assert.equal(row.rows[0].restore_kind, 'upload');
  const rawInDb = await pool.query('SELECT * FROM restore_confirmations WHERE token_hash=$1', [issued.confirmationToken]);
  assert.equal(rawInDb.rows.length, 0);
});

test('wrong user rejected', async () => {
  const issued = await store.issueRestoreConfirmation(makeUpload());
  await assert.rejects(() => store.getValidRestoreConfirmation(issued.confirmationToken, 2), (e) => e.status === 403);
  await assert.rejects(() => store.consumeRestoreConfirmation(issued.confirmationToken, 2), (e) => e.status === 403);
});

test('expired token rejected using DB clock', async () => {
  const issued = await store.issueRestoreConfirmation(makeUpload());
  await pool.query(
    "UPDATE restore_confirmations SET expires_at = now() - interval '1 second' WHERE token_hash=$1",
    [hashToken(issued.confirmationToken)]
  );
  await assert.rejects(() => store.getValidRestoreConfirmation(issued.confirmationToken, 1), (e) => e.status === 400);
  await assert.rejects(() => store.consumeRestoreConfirmation(issued.confirmationToken, 1), (e) => e.status === 400);
});

test('already consumed cannot be reused', async () => {
  const issued = await store.issueRestoreConfirmation(makeUpload());
  const first = await store.consumeRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'upload', backupId: null });
  assert.ok(first.consumedAt);
  await assert.rejects(() => store.consumeRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'upload', backupId: null }), (e) => e.status === 400);
});

test('upload confirmation cannot be consumed as by-ID and is not burned', async () => {
  const issued = await store.issueRestoreConfirmation(makeUpload());
  await assert.rejects(
    () => store.consumeRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'by-id', backupId: 7 }),
    (e) => e.status === 400
  );
  const row = await pool.query('SELECT consumed_at FROM restore_confirmations WHERE token_hash=$1', [hashToken(issued.confirmationToken)]);
  assert.equal(row.rows[0].consumed_at, null);
  const ok = await store.consumeRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'upload', backupId: null });
  assert.ok(ok.consumedAt);
});

test('by-ID confirmation cannot be consumed on upload route or wrong backup id', async () => {
  const issued = await store.issueRestoreConfirmation(makeById(7));
  await assert.rejects(
    () => store.consumeRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'upload', backupId: null }),
    (e) => e.status === 400
  );
  await assert.rejects(
    () => store.consumeRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'by-id', backupId: 8 }),
    (e) => e.status === 400
  );
  const row = await pool.query('SELECT consumed_at FROM restore_confirmations WHERE token_hash=$1', [hashToken(issued.confirmationToken)]);
  assert.equal(row.rows[0].consumed_at, null);
  const ok = await store.consumeRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'by-id', backupId: 7 });
  assert.equal(ok.backupId, 7);
});

test('wrong restore kind rejected by getValid without consuming', async () => {
  const issued = await store.issueRestoreConfirmation(makeUpload());
  await assert.rejects(
    () => store.getValidRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'by-id', backupId: 7 }),
    (e) => e.status === 400
  );
  const plan = await store.getValidRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'upload', backupId: null });
  assert.equal(plan.restoreKind, 'upload');
});

test('concurrent consumers produce exactly one success', async () => {
  const issued = await store.issueRestoreConfirmation(makeUpload());
  const results = await Promise.allSettled([
    store.consumeRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'upload', backupId: null }),
    store.consumeRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'upload', backupId: null }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
});

test('unsafe persisted staged path is rejected before consume and does not burn token', async () => {
  const plan = makeUpload();
  const issued = await store.issueRestoreConfirmation(plan);
  const hash = hashToken(issued.confirmationToken);
  const unsafe = path.join(roots.stagingRoot, '..', 'outside.zip');
  await pool.query('UPDATE restore_confirmations SET staged_path=$2 WHERE token_hash=$1', [hash, unsafe]);
  await assert.rejects(
    () => store.consumeRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'upload', backupId: null }),
    (e) => e.status === 400
  );
  const row = await pool.query('SELECT consumed_at FROM restore_confirmations WHERE token_hash=$1', [hash]);
  assert.equal(row.rows[0].consumed_at, null);
  // Restore the valid path; the same token still works.
  await pool.query('UPDATE restore_confirmations SET staged_path=$2 WHERE token_hash=$1', [hash, path.join(plan.stagingDir, 'valid-again.up')]);
  const ok = await store.consumeRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'upload', backupId: null });
  assert.ok(ok.consumedAt);
});

test('instance restart does not lose valid confirmation', async () => {
  const issued = await store.issueRestoreConfirmation(makeUpload());
  const store2 = await import('../src/lib/restoreConfirmations.js');
  store2.configureRestoreConfirmations(roots);
  const plan = await store2.getValidRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'upload', backupId: null });
  assert.equal(plan.restoreKind, 'upload');
});

test('cleanup removes expired unconsumed artifacts and row, and retry is safe', async () => {
  const plan = makeUpload();
  const issued = await store.issueRestoreConfirmation({ ...plan, ttlMs: 1000 });
  const hash = hashToken(issued.confirmationToken);
  await pool.query("UPDATE restore_confirmations SET expires_at = now() - interval '10 minutes' WHERE token_hash=$1", [hash]);
  assert.equal(fs.existsSync(plan.stagingDir), true);
  assert.equal(fs.existsSync(plan.stagedPath), true);
  const summary = await store.pruneExpiredRestoreConfirmations();
  assert.ok(summary.deletedExpired >= 1);
  assert.equal(fs.existsSync(plan.stagingDir), false);
  assert.equal(fs.existsSync(plan.stagedPath), false);
  const row = await pool.query('SELECT 1 FROM restore_confirmations WHERE token_hash=$1', [hash]);
  assert.equal(row.rows.length, 0);
  // Retry after interruption/previous cleanup is safe.
  const again = await store.pruneExpiredRestoreConfirmations();
  assert.ok(again.acquired);
});

test('cleanup retains live-confirmation, journal, replaced-dir, and unsafe artifacts', async () => {
  const live = makeUpload();
  const liveIssued = await store.issueRestoreConfirmation(live);

  // Expired row sharing staging dir with a live confirmation.
  const shared = makeUpload({ stagingDir: live.stagingDir, stagedPath: path.join(live.stagingDir, 'shared-expired.up') });
  fs.writeFileSync(shared.stagedPath, 'x');
  const sharedIssued = await store.issueRestoreConfirmation({ ...shared, ttlMs: 1000 });
  await pool.query("UPDATE restore_confirmations SET expires_at = now() - interval '10 minutes' WHERE token_hash=$1", [hashToken(sharedIssued.confirmationToken)]);

  // Expired row with a recovery journal.
  const journalPlan = makeUpload();
  const journalIssued = await store.issueRestoreConfirmation({ ...journalPlan, ttlMs: 1000 });
  const journalPath = `${journalPlan.stagingDir}.json`;
  fs.writeFileSync(journalPath, '{"status":"staged"}');
  await pool.query("UPDATE restore_confirmations SET expires_at = now() - interval '10 minutes' WHERE token_hash=$1", [hashToken(journalIssued.confirmationToken)]);

  // Expired row with an existing replaced dir (recovery evidence).
  const replacedPlan = makeUpload();
  const replacedDir = path.join(roots.replacedRoot, `replaced-${crypto.randomUUID()}`);
  fs.mkdirSync(replacedDir, { recursive: true });
  const replacedIssued = await store.issueRestoreConfirmation({ ...replacedPlan, replacedDir, ttlMs: 1000 });
  await pool.query("UPDATE restore_confirmations SET expires_at = now() - interval '10 minutes' WHERE token_hash=$1", [hashToken(replacedIssued.confirmationToken)]);

  // Expired row with traversal path (unsafe; must be retained).
  const unsafePlan = makeUpload();
  const unsafeIssued = await store.issueRestoreConfirmation({ ...unsafePlan, ttlMs: 1000 });
  await pool.query(
    'UPDATE restore_confirmations SET staged_path=$2, expires_at = now() - interval \'10 minutes\' WHERE token_hash=$1',
    [hashToken(unsafeIssued.confirmationToken), path.join(roots.stagingRoot, '..', 'outside-do-not-delete.zip')]
  );
  const outsideTarget = path.join(roots.base, 'outside-do-not-delete.zip');
  fs.writeFileSync(outsideTarget, 'keep');

  const summary = await store.pruneExpiredRestoreConfirmations();
  assert.ok(summary.retainedExpired >= 3);
  const sharedRow = await pool.query('SELECT 1 FROM restore_confirmations WHERE token_hash=$1', [hashToken(sharedIssued.confirmationToken)]);
  assert.equal(sharedRow.rows.length, 1, 'expired row sharing a live staging dir is retained');
  assert.ok(fs.existsSync(live.stagingDir));
  assert.ok(fs.existsSync(shared.stagedPath));
  assert.ok(fs.existsSync(`${journalPlan.stagingDir}.json`));
  assert.ok(fs.existsSync(replacedDir));
  assert.ok(fs.existsSync(outsideTarget));
  const livePlan = await store.getValidRestoreConfirmation(liveIssued.confirmationToken, 1, { restoreKind: 'upload', backupId: null });
  assert.ok(livePlan);
});

test('consumed audit rows are retained for retention period and protected while artifacts remain', async () => {
  const issued = await store.issueRestoreConfirmation(makeUpload());
  const hash = hashToken(issued.confirmationToken);
  await store.consumeRestoreConfirmation(issued.confirmationToken, 1, { restoreKind: 'upload', backupId: null });
  const recent = await store.pruneExpiredRestoreConfirmations();
  assert.equal(recent.deletedConsumed, 0);
  let row = await pool.query('SELECT consumed_at FROM restore_confirmations WHERE token_hash=$1', [hash]);
  assert.equal(row.rows.length, 1);

  // Old consumed row with staging artifact still present is retained.
  await pool.query("UPDATE restore_confirmations SET consumed_at = now() - interval '8 days' WHERE token_hash=$1", [hash]);
  const withArtifact = await store.pruneExpiredRestoreConfirmations({ consumedRetentionMs: 0 });
  assert.ok(withArtifact.retainedConsumed >= 1);
  row = await pool.query('SELECT consumed_at FROM restore_confirmations WHERE token_hash=$1', [hash]);
  assert.equal(row.rows.length, 1);

  // Remove artifacts; old consumed row can now be deleted.
  const dbRow = await pool.query('SELECT staging_dir, staged_path FROM restore_confirmations WHERE token_hash=$1', [hash]);
  fs.rmSync(dbRow.rows[0].staging_dir, { recursive: true, force: true });
  if (dbRow.rows[0].staged_path && fs.existsSync(dbRow.rows[0].staged_path)) fs.unlinkSync(dbRow.rows[0].staged_path);
  const cleaned = await store.pruneExpiredRestoreConfirmations({ consumedRetentionMs: 0 });
  assert.ok(cleaned.deletedConsumed >= 1);
  row = await pool.query('SELECT 1 FROM restore_confirmations WHERE token_hash=$1', [hash]);
  assert.equal(row.rows.length, 0);
});

test('concurrent prune calls are safe and do not double-delete live files', async () => {
  const plan = makeUpload();
  const issued = await store.issueRestoreConfirmation({ ...plan, ttlMs: 1000 });
  const hash = hashToken(issued.confirmationToken);
  await pool.query("UPDATE restore_confirmations SET expires_at = now() - interval '10 minutes' WHERE token_hash=$1", [hash]);
  const [a, b] = await Promise.all([
    store.pruneExpiredRestoreConfirmations(),
    store.pruneExpiredRestoreConfirmations(),
  ]);
  assert.ok(a.acquired || b.acquired);
  assert.equal(fs.existsSync(plan.stagingDir), false);
});

test('confirmations survive restore-style deletion of users and backups', async () => {
  const upload = await store.issueRestoreConfirmation({ ...makeUpload(), userId: 999 });
  let row = await pool.query('SELECT user_id FROM restore_confirmations WHERE token_hash=$1', [hashToken(upload.confirmationToken)]);
  assert.equal(row.rows.length, 1, 'confirmation must be persistable without a live user FK row');
  await pool.query('DELETE FROM users WHERE id = 999');
  row = await pool.query('SELECT user_id FROM restore_confirmations WHERE token_hash=$1', [hashToken(upload.confirmationToken)]);
  assert.equal(row.rows.length, 1, 'deleting the user row must not delete the confirmation');

  const backupFilename = `confirm-fk-${crypto.randomUUID()}.json`;
  await pool.query('INSERT INTO backups (id, filename, created_by) VALUES (9999, $1, 1)', [backupFilename]);
  const byId = await store.issueRestoreConfirmation({ ...makeById(9999), userId: 1 });
  await pool.query('DELETE FROM backups WHERE id = 9999');
  row = await pool.query('SELECT backup_id FROM restore_confirmations WHERE token_hash=$1', [hashToken(byId.confirmationToken)]);
  assert.equal(row.rows.length, 1, 'deleting the backup row must not delete the confirmation');
  assert.equal(row.rows[0].backup_id, 9999, 'backup id binding must not be silently nulled');
});

test('every confirm route passes the expected operation binding', async () => {
  const source = fs.readFileSync(new URL('../src/routes/backup.js', import.meta.url), 'utf8');
  const uploadBindings = source.match(/confirmRestoreToken\(req, token, getConfirmationText\(req\.body \|\| \{\}\), \{ restoreKind: 'upload', backupId: null \}\)/g) || [];
  const byIdBindings = source.match(/confirmRestoreToken\(req, token, getConfirmationText\(req\.body \|\| \{\}\), \{ restoreKind: 'by-id', backupId: row\.id \}\)/g) || [];
  assert.ok(uploadBindings.length >= 2, `upload confirm routes must bind upload kind (found ${uploadBindings.length})`);
  assert.ok(byIdBindings.length >= 2, `by-ID confirm routes must bind by-id+backupId (found ${byIdBindings.length})`);
  assert.doesNotMatch(source, /confirmRestoreToken\(req, token, getConfirmationText\(req\.body \|\| \{\}\)\)/);
});

test('migration 053 down guard fails closed on active confirmations', async () => {
  const downSql = fs.readFileSync(new URL('../src/migrations/053_restore_confirmations/down.sql', import.meta.url), 'utf8');
  assert.match(downSql, /RAISE EXCEPTION/i);
  assert.match(downSql, /consumed_at IS NULL/i);
  assert.match(downSql, /expires_at > now\(\)/i);
  assert.match(downSql, /DROP TABLE IF EXISTS restore_confirmations/i);
});
