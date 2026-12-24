import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const backupMod = await import('../src/routes/backup.js');
const {
  RESTORE_STAGING_ROOT,
  RESTORE_REPLACED_ROOT,
  inspectRestoreRecovery,
  recoveryResponse,
} = backupMod;

function uid(prefix) {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

function rm(...paths) {
  for (const p of paths) {
    try { fs.rmSync(p, { recursive: true, force: true }); } catch {}
  }
}

function createJournal(id, journal, { withStage = true, withReplaced = false } = {}) {
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  let replacedDir = null;
  if (withStage) {
    fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(stageDir, 'media.bin'), 'staged-media');
  }
  if (withReplaced) {
    replacedDir = path.join(RESTORE_REPLACED_ROOT, `replaced-${id}`);
    fs.mkdirSync(replacedDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(replacedDir, 'media.bin'), 'original-media');
  }
  const fullJournal = {
    status: journal.status,
    createdAt: '2026-12-24T00:00:00.000Z',
    ...(withStage ? { stageDir } : {}),
    ...(withReplaced ? { replacedDir, replaced: [{ rel: 'photo/media.bin' }] } : {}),
    promoted: [],
    rollbackErrors: [],
    restoreAttemptId: `attempt-${id}`,
    ...journal,
  };
  if (withStage) fs.writeFileSync(journalPath, JSON.stringify(fullJournal));
  return { id, stageDir, journalPath, replacedDir, cleanup: () => rm(stageDir, journalPath, replacedDir) };
}

function scanApi(id) {
  const findings = inspectRestoreRecovery({ source: 'outcome-accuracy-test' });
  const finding = findings.find((f) => f.recoveryId === id);
  assert.ok(finding, `missing recovery finding for ${id}`);
  const api = recoveryResponse([finding])[0];
  return { finding, api };
}

test('Scenario A — normal transaction rollback reports rolled-back database outcome', () => {
  const id = uid('outcome-a');
  const fx = createJournal(id, {
    status: 'failed',
    databaseOutcome: 'rolled-back',
    restoreKind: 'upload-json',
    error: 'Restore failed',
  });
  try {
    const { finding, api } = scanApi(id);
    assert.equal(finding.state, 'failed');
    assert.equal(api.state, 'failed');
    assert.equal(api.databaseOutcome, 'rolled-back');
    assert.equal(api.databaseCommittedAt, null);
    assert.equal(api.filesystemOutcome, 'not-started');
    assert.equal(api.originalMediaRestored, null);
    assert.equal(api.stagingArtifactsRetained, true);
    assert.equal(api.replacedArtifactsRetained, false);
    assert.equal(api.operatorReconciliationRequired, false);
    assert.equal(api.reconciliationStatus, 'not-applicable');
    assert.match(api.guidance, /rolled back/i);
  } finally {
    fx.cleanup();
  }
});

test('Scenario B — successful restore reports committed database outcome', () => {
  const id = uid('outcome-b');
  const committedAt = '2026-12-24T00:00:01.000Z';
  const fx = createJournal(id, {
    status: 'completed',
    databaseOutcome: 'committed',
    dbCommittedAt: committedAt,
    promoted: ['photo/media.bin'],
  });
  try {
    const { finding, api } = scanApi(id);
    assert.equal(finding.state, 'completed-with-retained-artifacts');
    assert.equal(api.state, 'completed-with-retained-artifacts');
    assert.equal(api.databaseOutcome, 'committed');
    assert.equal(api.databaseCommittedAt, committedAt);
    assert.equal(api.filesystemOutcome, 'completed');
    assert.equal(api.originalMediaRestored, null);
    assert.equal(api.stagingArtifactsRetained, true);
    assert.equal(api.operatorReconciliationRequired, false);
    assert.equal(api.reconciliationStatus, 'not-applicable');
    assert.match(api.guidance, /Restore completed/i);
  } finally {
    fx.cleanup();
  }
});

test('Scenario C — promotion failure after DB commit reports committed with media restored', () => {
  const id = uid('outcome-c');
  const committedAt = '2026-12-24T00:00:02.000Z';
  const fx = createJournal(id, {
    status: 'failed-rolled-back',
    databaseOutcome: 'committed',
    dbCommittedAt: committedAt,
    rollbackErrors: [],
  }, { withReplaced: true });
  try {
    const { finding, api } = scanApi(id);
    assert.equal(finding.state, 'failed-rolled-back-artifacts-retained');
    assert.equal(api.state, 'failed-rolled-back-artifacts-retained');
    assert.equal(api.databaseOutcome, 'committed');
    assert.notEqual(api.databaseOutcome, 'rolled-back');
    assert.equal(api.databaseCommittedAt, committedAt);
    assert.equal(api.filesystemOutcome, 'promotion-failed-media-restored');
    assert.equal(api.originalMediaRestored, true);
    assert.equal(api.stagingArtifactsRetained, true);
    assert.equal(api.replacedArtifactsRetained, true);
    assert.equal(api.operatorReconciliationRequired, true);
    assert.equal(api.reconciliationStatus, 'pending');
    assert.match(api.guidance, /Database restore committed/i);
    assert.match(api.guidance, /Do not repeat the database restore automatically/i);
    assert.match(api.guidance, /original media files were restored/i);
    assert.match(api.guidance, /Preserve evidence until reconciliation is complete/i);
    const serialized = JSON.stringify(api);
    assert.equal(serialized.includes(RESTORE_STAGING_ROOT), false);
    assert.equal(serialized.includes(RESTORE_REPLACED_ROOT), false);
    assert.equal(serialized.includes(fx.stageDir), false);
    assert.equal(serialized.includes(fx.replacedDir), false);
  } finally {
    fx.cleanup();
  }
});

test('Scenario C legacy — failed-rolled-back journal with commit timestamp reports committed', () => {
  const id = uid('outcome-c-legacy');
  const committedAt = '2026-12-24T00:00:03.000Z';
  const fx = createJournal(id, {
    status: 'failed-rolled-back',
    dbCommittedAt: committedAt,
  }, { withReplaced: true });
  try {
    const { api } = scanApi(id);
    assert.equal(api.databaseOutcome, 'committed');
    assert.equal(api.databaseCommittedAt, committedAt);
    assert.equal(api.filesystemOutcome, 'promotion-failed-media-restored');
    assert.equal(api.originalMediaRestored, true);
    assert.equal(api.operatorReconciliationRequired, true);
  } finally {
    fx.cleanup();
  }
});

test('Scenario D — incomplete filesystem recovery keeps database committed and flags reconciliation', () => {
  for (const status of ['failed-rollback-incomplete', 'failed-rollback-incomplete-lock-lost']) {
    const id = uid(`outcome-d-${status}`);
    const fx = createJournal(id, {
      status,
      databaseOutcome: 'committed',
      dbCommittedAt: '2026-12-24T00:00:04.000Z',
      rollbackErrors: ['restore replacement failed'],
    }, { withReplaced: true });
    try {
      const { api } = scanApi(id);
      assert.equal(api.databaseOutcome, 'committed');
      assert.equal(api.filesystemOutcome, 'promotion-failed-media-rollback-incomplete');
      assert.equal(api.originalMediaRestored, false);
      assert.equal(api.operatorReconciliationRequired, true);
      assert.equal(api.reconciliationStatus, 'pending');
      assert.match(api.guidance, /Database restore committed/i);
      assert.match(api.guidance, /rollback is incomplete/i);
      assert.match(api.guidance, /Do not repeat the database restore automatically/i);
      assert.doesNotMatch(api.guidance, /fully recovered/i);
    } finally {
      fx.cleanup();
    }
  }
});

test('Scenario E — unknown database outcome stays unknown', () => {
  const id = uid('outcome-e');
  const fx = createJournal(id, {
    status: 'commit-outcome-unknown',
    databaseOutcome: 'unknown',
    restoreKind: 'upload',
    recovery: {
      dbMayBeRestored: true,
      filesystemPromotionStarted: false,
    },
  });
  try {
    const { api } = scanApi(id);
    assert.equal(api.state, 'commit-outcome-unknown');
    assert.equal(api.databaseOutcome, 'unknown');
    assert.equal(api.databaseCommittedAt, null);
    assert.equal(api.filesystemOutcome, 'not-started');
    assert.equal(api.originalMediaRestored, null);
    assert.equal(api.operatorReconciliationRequired, true);
    assert.equal(api.reconciliationStatus, 'pending');
    assert.match(api.guidance, /Database commit outcome is unknown/i);
    assert.match(api.guidance, /Do not retry automatically/i);
    assert.match(api.guidance, /durable restore attempt marker/i);
  } finally {
    fx.cleanup();
  }
});

test('Scenario F — legacy failed journals without transaction metadata report unknown', () => {
  const legacyRolledBack = createJournal(uid('outcome-f-rolled'), {
    status: 'failed-rolled-back',
  }, { withReplaced: true });
  const legacyFailed = createJournal(uid('outcome-f-failed'), {
    status: 'failed',
    restoreKind: 'upload-json',
  });
  try {
    const first = scanApi(legacyRolledBack.id);
    assert.equal(first.finding.state, 'failed-rolled-back-artifacts-retained');
    assert.equal(first.api.databaseOutcome, 'unknown');
    assert.notEqual(first.api.databaseOutcome, 'committed');
    assert.notEqual(first.api.databaseOutcome, 'rolled-back');
    assert.equal(first.api.databaseCommittedAt, null);
    assert.equal(first.api.filesystemOutcome, 'promotion-failed-media-restored');
    assert.equal(first.api.originalMediaRestored, true);
    assert.equal(first.api.operatorReconciliationRequired, true);
    assert.equal(first.api.reconciliationStatus, 'pending');
    assert.match(first.api.guidance, /Database commit outcome is unknown/i);

    const second = scanApi(legacyFailed.id);
    assert.equal(second.finding.state, 'failed');
    assert.equal(second.api.databaseOutcome, 'unknown');
    assert.equal(second.api.databaseCommittedAt, null);
    assert.equal(second.api.filesystemOutcome, 'unknown');
    assert.equal(second.api.originalMediaRestored, null);
    assert.equal(second.api.operatorReconciliationRequired, true);
    assert.match(second.api.guidance, /Database commit outcome is unknown/i);
  } finally {
    legacyRolledBack.cleanup();
    legacyFailed.cleanup();
  }
});

test('Scenario G — legacy post-commit statuses report committed while ambiguous failure states stay unknown', () => {
  const postCommit = [
    ['completed', 'completed', false],
    ['db-committed', 'not-started', true],
    ['promoting', 'promotion-in-progress-or-interrupted', true],
    ['failed-lock-lost-after-db-commit', 'not-started', true],
  ];
  for (const [status, filesystemOutcome, reconciliationRequired] of postCommit) {
    const id = uid(`outcome-g-post-${status}`);
    const fx = createJournal(id, { status });
    try {
      const { api } = scanApi(id);
      assert.equal(api.databaseOutcome, 'committed', `legacy ${status} must report committed`);
      assert.equal(api.databaseCommittedAt, null);
      assert.equal(api.filesystemOutcome, filesystemOutcome);
      assert.equal(api.operatorReconciliationRequired, reconciliationRequired);
      assert.equal(api.reconciliationStatus, reconciliationRequired ? 'pending' : 'not-applicable');
    } finally {
      fx.cleanup();
    }
  }

  const ambiguous = [
    ['staged', 'not-started', null],
    ['failed-lock-lost-during-promotion', 'promotion-in-progress-or-interrupted', null],
    ['failed-rollback-incomplete', 'promotion-failed-media-rollback-incomplete', false],
  ];
  for (const [status, filesystemOutcome, mediaRestored] of ambiguous) {
    const id = uid(`outcome-g-ambiguous-${status}`);
    const fx = createJournal(id, { status });
    try {
      const { api } = scanApi(id);
      assert.equal(api.databaseOutcome, 'unknown', `legacy ${status} must stay unknown`);
      assert.notEqual(api.databaseOutcome, 'rolled-back');
      assert.equal(api.databaseCommittedAt, null);
      assert.equal(api.filesystemOutcome, filesystemOutcome);
      assert.equal(api.originalMediaRestored, mediaRestored);
      assert.equal(api.operatorReconciliationRequired, true);
      assert.equal(api.reconciliationStatus, 'pending');
      assert.match(api.guidance, /Database commit outcome is unknown/i);
      assert.match(api.guidance, /durable restore attempt marker/i);
    } finally {
      fx.cleanup();
    }
  }
});
