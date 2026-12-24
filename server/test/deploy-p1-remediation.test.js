// ============================================================
//  P1 production-release remediation guards (2026-12-24)
// ------------------------------------------------------------
//  Static + synthetic checks only — ဤ test များသည် server ပေါ် deploy script ကို
//  မ run ပါ (backup runner ကို temp directory နှင့် synthetic credential ဖြင့်သာ စမ်းသည်)။
//  စစ်သည့် အချက် — systemd-only architecture · Ubuntu 24.04/PG16/Node 24 ·
//  Redis/shared-storage fail-closed · protected backup credentials · fixed default removed.
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const DEPLOY = (name) => read(path.join('deploy', name));

const BACKUP = path.join(ROOT, 'deploy', 'backup-daily.sh');
const LEGACY_DEFAULT = new RegExp('U' + 'MTK(?:@|%40)[A-Za-z0-9]');
// Historical fixed default value — assertion များတွင် value ကို မ ရေးရ။

describe('P1-01 — systemd-only deployment model', () => {
  const setup = DEPLOY('setup.sh');
  const update = DEPLOY('update.sh');
  const rollback = DEPLOY('rollback.sh');
  const unit = DEPLOY('re-app@.service');
  const enable2 = DEPLOY('enable-instance2.sh');

  it('setup/update/rollback တွင် PM2 လုံးဝ မ ကျန်ရ', () => {
    for (const [name, src] of [['setup.sh', setup], ['update.sh', update], ['rollback.sh', rollback]]) {
      assert.doesNotMatch(src, /\bpm2\b/i, `${name} — PM2 မ သုံးရ`);
      assert.doesNotMatch(src, /ecosystem\.config\.cjs/i, `${name} — ecosystem PM2 config မ သုံးရ`);
    }
  });

  it('setup.sh က template install + re-app@3001 enable/start + non-root user လုပ်ရမည်', () => {
    assert.match(setup, /install -m 644 "\$APP_DIR\/deploy\/re-app@\.service" \/etc\/systemd\/system\/re-app@\.service/);
    assert.match(setup, /systemctl daemon-reload/);
    assert.match(setup, /systemctl enable --now re-app@3001/);
    assert.match(setup, /systemctl restart re-app@3001/);
    assert.match(setup, /useradd[^\n]*re-app|id -u "\$APP_USER"/);
    // instance 2 ကို fresh setup တွင် enable မ လုပ်ရ
    assert.doesNotMatch(setup, /systemctl enable[^\n]*re-app@3002/);
    assert.doesNotMatch(setup, /systemctl (enable|start|restart)[^\n]*re-app@3002/);
  });

  it('unit template — non-root User/Group + WorkingDirectory + instance PORT', () => {
    assert.match(unit, /^User=re-app$/m);
    assert.match(unit, /^Group=re-app$/m);
    assert.match(unit, /^WorkingDirectory=\/opt\/realestate\/server$/m);
    assert.match(unit, /^Environment=PORT=%i$/m);
    assert.match(unit, /^ExecStart=\/usr\/bin\/node src\/index\.js$/m);
    assert.match(unit, /^Environment=DOTENV_NO_OVERRIDE=1$/m);
  });

  it('update.sh သည် တကယ့် instance unit ကိုသာ စစ်/restart/journalctl လုပ်ရမည်', () => {
    assert.match(update, /PRIMARY_UNIT="re-app@3001"/);
    assert.match(update, /systemctl cat "\$PRIMARY_UNIT"/);
    assert.match(update, /systemctl restart "\$unit"/);
    assert.match(update, /systemctl is-enabled --quiet re-app@3002/);
    assert.match(update, /journalctl -u "\$PRIMARY_UNIT" -n/);
    // base re-app.service (nonexistent) မ ခေါ်ရ
    assert.doesNotMatch(update, /systemctl (cat|restart|start|stop|reload) re-app(?!@|-)/);
  });

  it('rollback.sh သည် instance units ကိုသာ stop/restart လုပ်ပြီး base re-app.service မ ခေါ်ရ', () => {
    assert.match(rollback, /PRIMARY_UNIT="\$\{PRIMARY_UNIT:-re-app@3001\}"/);
    assert.match(rollback, /systemctl cat "\$PRIMARY_UNIT"/);
    assert.match(rollback, /systemctl is-enabled --quiet re-app@3002/);
    assert.match(rollback, /APP_UNITS\+=\("\$PRIMARY_UNIT"\)/);
    assert.match(rollback, /systemctl stop "\$unit"/);
    assert.match(rollback, /systemctl restart "\$unit"/);
    assert.doesNotMatch(rollback, /systemctl (cat|restart|start|stop|reload) re-app(?!@|-)/);
  });

  it('Ubuntu 24.04 + PostgreSQL 16 + Node 24 ကို setup/update/rollback တွင် စစ်ရမည်', () => {
    for (const [name, src] of [['setup.sh', setup], ['update.sh', update], ['rollback.sh', rollback]]) {
      assert.match(src, /ID:-.*ubuntu|ubuntu.*VERSION_ID|VERSION_ID:-.*24\.04/, `${name} — Ubuntu 24.04 စစ်ချက် မ ရှိပါ`);
      assert.match(src, /Ubuntu 24\.04 LTS is required/, `${name} — Ubuntu 24.04 fail message မ ရှိပါ`);
      assert.match(src, /psql --version/, `${name} — psql version check မ ရှိပါ`);
      assert.match(src, /(PG_MAJOR|pg_major).*16/, `${name} — PostgreSQL 16 major check မ ရှိပါ`);
      assert.match(src, /Node\.js 24(\+ required| or newer is required)/, `${name} — Node 24 check မ ရှိပါ`);
    }
    assert.match(setup, /postgresql-16/);
    assert.match(setup, /postgresql-client-16/);
  });

  it('multi-instance enable က Redis + shared storage မပြည့်လျှင် fail closed ဖြစ်ရမည်', () => {
    assert.match(enable2, /require_env_value REDIS_URL/);
    assert.match(enable2, /new Redis\(url/);
    assert.match(enable2, /client\.ping\(\)/);
    assert.match(enable2, /pong !== "PONG"/);
    assert.match(enable2, /MULTI_INSTANCE/);
    assert.match(enable2, /RESTORE_REQUIRE_SHARED_STORAGE/);
    assert.match(enable2, /SINGLE_INSTANCE/);
    for (const key of ['UPLOAD_DIR', 'BACKUP_DIR', 'RESTORE_STAGING_ROOT', 'RESTORE_REPLACED_ROOT']) {
      assert.match(enable2, new RegExp(key), `shared root ${key} စစ်ချက် မ ရှိပါ`);
    }
    assert.match(enable2, /\[ -d "\$value" && ! -L "\$value" \]/);
    assert.match(enable2, /runuser -u "\$APP_USER" -- test -w "\$value"/);
    assert.doesNotMatch(enable2, /--force|FORCE=1/);
    assert.match(enable2, /systemctl enable --now "re-app@\$PORT2"/);
  });
});

describe('P1-02 — protected backup credentials + no fixed default', () => {
  const setup = DEPLOY('setup.sh');
  const backup = fs.readFileSync(BACKUP, 'utf8');
  const rotate = DEPLOY('rotate-db-password.sh');
  const provision = DEPLOY('provision-zcom.py');

  it('setup.sh က protected backup.pgpass + non-secret config + root-only runner တပ်ရမည်', () => {
    assert.match(setup, /BACKUP_CRED_DIR="\/etc\/umtk-realestate"/);
    assert.match(setup, /BACKUP_PGPASS_FILE="\$BACKUP_CRED_DIR\/backup\.pgpass"/);
    assert.match(setup, /BACKUP_CONFIG_FILE="\$BACKUP_CRED_DIR\/backup\.conf"/);
    assert.match(setup, /chown root:root "\$BACKUP_PGPASS_FILE"/);
    assert.match(setup, /chmod 600 "\$BACKUP_PGPASS_FILE"/);
    assert.match(setup, /chown root:root "\$BACKUP_CONFIG_FILE"/);
    assert.match(setup, /chmod 600 "\$BACKUP_CONFIG_FILE"/);
    assert.match(setup, /install -m 700 -o root -g root "\$APP_DIR\/deploy\/backup-daily\.sh" \/usr\/local\/sbin\/umtk-realestate-backup/);
    assert.match(setup, /chown root:root \/etc\/cron\.d\/realestate-backup/);
    assert.match(setup, /chmod 644 \/etc\/cron\.d\/realestate-backup/);
  });

  it('cron definitions တွင် DB password / password-bearing URL / env password မ ပါရ', () => {
    const setupStart = setup.indexOf('cat > /etc/cron.d/realestate-backup');
    assert.ok(setupStart > 0);
    const setupCron = setup.slice(setupStart, setup.indexOf('\nEOF', setupStart) + 4);
    assert.match(setupCron, /root \/usr\/local\/sbin\/umtk-realestate-backup/);
    const rotateStart = rotate.indexOf('cat > "$CRON_FILE" <<CRON');
    assert.ok(rotateStart > 0);
    const rotateCron = rotate.slice(rotateStart, rotate.indexOf('\nCRON', rotateStart) + 5);
    for (const [name, block] of [['setup cron', setupCron], ['rotate cron', rotateCron]]) {
      assert.doesNotMatch(block, /PGPASSWORD/i, `${name} — PGPASSWORD မ ပါရ`);
      assert.doesNotMatch(block, /DATABASE_URL/i, `${name} — DATABASE_URL မ ပါရ`);
      assert.doesNotMatch(block, /postgres(?:ql)?:\/\//i, `${name} — password URL မ ပါရ`);
      assert.doesNotMatch(block, /UMTK(?:@|%40)/i, `${name} — fixed credential မ ပါရ`);
    }
  });

  it('backup runner က credential ownership/permission/symlink ကို fail-closed စစ်ရမည်', () => {
    assert.match(backup, /validate_credential_file\(\)/);
    assert.match(backup, /\[\[ ! -L "\$file" \]\]/);
    assert.match(backup, /\[\[ -f "\$file" \]\]/);
    assert.match(backup, /stat -c '%u:%g:%a'/);
    assert.match(backup, /\[\[ "\$uid" == "0" && "\$gid" == "0" \]\]/);
    assert.match(backup, /8#\$mode & 8#077/);
    assert.match(backup, /backup credential file must be owned by root:root/);
    assert.match(backup, /permissions must be 0600/);
    assert.match(backup, /unset PGPASSWORD PGSERVICE PGUSER PGDATABASE PGPORT PGHOST/);
    assert.match(backup, /export PGPASSFILE="\$BACKUP_PGPASS_FILE"/);
    assert.doesNotMatch(backup, /postgres(?:ql)?:\/\//);
    assert.doesNotMatch(backup, /echo[^\n]*\$DB_PASS|\$DB_PASS/);
    assert.doesNotMatch(backup, /UMTK(?:@|%40)/i);
  });

  it('setup/provision/rotate တွင် command-line password option နှင့် password printing မ ရှိရ', () => {
    assert.doesNotMatch(setup, /--db-pass/i);
    assert.equal(LEGACY_DEFAULT.test(setup), false, 'setup.sh — fixed legacy default credential မ ရှိရ');
    assert.doesNotMatch(provision, /--db-pass|make_password|import secrets|db_pass_fresh/);
    assert.doesNotMatch(provision, /PostgreSQL password \(.*\)/);
    assert.doesNotMatch(provision, /print\([^\n]*\{db_pass\}/);
    assert.match(provision, /systemctl is-active re-app@3001/);
    assert.match(provision, /journalctl -u re-app@3001/);
    assert.match(rotate, /\/usr\/local\/sbin\/umtk-realestate-backup/);
    assert.match(rotate, /PRIMARY_UNIT="\$\{PRIMARY_UNIT:-re-app@3001\}"/);
    assert.doesNotMatch(rotate, /APP_SERVICE|PM2_NAME|pm2 /i);
  });

  it('deployment docs/scripts တွင် fixed legacy default DB password မ ကျန်ရ', () => {
    const files = [
      'DEPLOYMENT.md',
      'docs/deploy-zcom.md',
      'docs/Deploy-Runbook.md',
      'docs/RUNBOOK-P0.md',
      'docs/CODE-CHANGELOG.md',
      'deploy/setup.sh',
      'deploy/provision-zcom.py',
      'deploy/rotate-db-password.sh',
      'deploy/backup-daily.sh',
    ];
    for (const rel of files) {
      const text = read(rel);
      assert.equal(LEGACY_DEFAULT.test(text), false, `${rel} — fixed legacy default credential ကျန်နေသည်`);
    }
  });

  it('deployment docs က systemd/24.04/PG16/Node24/protected credentials ကို ဖော်ပြရမည်', () => {
    const docs = ['DEPLOYMENT.md', 'docs/deploy-zcom.md', 'docs/Deploy-Runbook.md', 'docs/RUNBOOK-P0.md'];
    for (const rel of docs) {
      const text = read(rel);
      assert.doesNotMatch(text, /\bpm2\b/i, `${rel} — systemd-only ဖြစ်ရမည်`);
    }
    for (const rel of ['DEPLOYMENT.md', 'docs/deploy-zcom.md']) {
      const text = read(rel);
      assert.match(text, /Ubuntu 24\.04/);
      assert.match(text, /PostgreSQL 16/);
      assert.match(text, /Node\.js 24/);
      assert.match(text, /re-app@3001/);
      assert.match(text, /re-app@3002/);
      assert.match(text, /\/etc\/umtk-realestate\/backup\.pgpass/);
      assert.match(text, /root:root/);
      assert.match(text, /0600/);
      assert.match(text, /umtk-realestate-backup/);
      assert.match(text, /rotate-db-password\.sh/);
    }
    const deployDoc = read('docs/deploy-zcom.md');
    assert.match(deployDoc, /REDIS_URL/);
    assert.match(deployDoc, /RESTORE_STAGING_ROOT/);
    assert.match(deployDoc, /RESTORE_REPLACED_ROOT/);
    assert.match(deployDoc, /backup\.conf/);
  });
});

describe('P1-02 — backup runner synthetic fail-closed checks', () => {
  const withTemp = (fn) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-backup-p1-'));
    try {
      return fn(dir);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  const runRunner = (dir, pgpassPath) => {
    const conf = path.join(dir, 'backup.conf');
    const backups = path.join(dir, 'backups');
    const uploads = path.join(dir, 'uploads');
    fs.mkdirSync(backups, { recursive: true });
    fs.mkdirSync(uploads, { recursive: true });
    const fwd = (s) => s.replace(/\\/g, '/');
    const lines = [
      `BACKUP_DIR=${fwd(backups)}`,
      `UPLOAD_DIR=${fwd(uploads)}`,
      `BACKUP_PGPASS_FILE=${fwd(pgpassPath)}`,
      'DB_HOST=localhost',
      'DB_PORT=5432',
      'DB_USER=reapp',
      'DB_NAME=realestate_db',
    ];
    fs.writeFileSync(conf, lines.join('\n') + '\n');
    return spawnSync('bash', [BACKUP], {
      encoding: 'utf8',
      env: { ...process.env, BACKUP_CONFIG: conf },
    });
  };

  it('missing credential file → fail closed (no pg_dump fallback)', () => {
    withTemp((dir) => {
      const r = runRunner(dir, path.join(dir, 'missing.pgpass'));
      if (r.error) return; // bash မ ရှိသည့် စက်
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, /backup credential file is missing or not a regular file/);
    });
  });

  it('credential path က directory/symlink မ ဖြစ်ရ → fail closed', () => {
    withTemp((dir) => {
      const asDir = path.join(dir, 'cred-dir');
      fs.mkdirSync(asDir, { mode: 0o700 });
      const r = runRunner(dir, asDir);
      if (r.error) return;
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, /missing or not a regular file/);
    });
  });

  it('regular credential file ဖြစ်သော်လည်း root:root 0600 မ ဖြစ်လျှင် fail closed — content ကို မ print', () => {
    withTemp((dir) => {
      const cred = path.join(dir, 'backup.pgpass');
      const secret = 'synthetic-bk-pass-9471';
      fs.writeFileSync(cred, `localhost:5432:realestate_db:reapp:${secret}\n`, { mode: 0o600 });
      const r = runRunner(dir, cred);
      if (r.error) return;
      // Linux root-owned 0600 မဟုတ်လျှင် ownership/permission error; root အောက်တွင်
      // credential မှန်၍ pg_dump မ ရှိလျှင် pg_dump error ဖြစ်နိုင်သည် — နှစ်ခုလုံး fail-closed.
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, /root:root|permissions must be 0600|pg_dump is not installed/);
      assert.equal((r.stdout + r.stderr).includes(secret), false, 'credential content ကို output တွင် မ ပြရ');
    });
  });
});
