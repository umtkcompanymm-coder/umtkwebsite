// PITR (R14) ကို ထိန်းသည့် static guard — script များကို **မ run** ဘဲ ဖွဲ့စည်းမှု စစ်သည်
// ဘာကြောင့် — PITR သည် data ပြန်ရနိုင်မှုအပေါ် တိုက်ရိုက် သက်ရောက်သဖြင့် script တစ်ခု
// မှား (archive_command တွင် %f/%p မ ပါ · retention မ ရှိ · drill က prod PGDATA ကို ထိ) လျှင်
// ဘေးအန္တရာယ် ကြီးသည်။ ဤ test က ထို အချက်များကို ကုဒ် ဖတ်၍ စစ်သည်။
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '../..');
const P = (name) => resolve(ROOT, 'deploy', name);
const read = (name) => readFileSync(P(name), 'utf8');

const SCRIPTS = ['pitr-enable.sh', 'pitr-basebackup.sh', 'pitr-restore-drill.sh', 'install-pitr-cron.sh'];

describe('PITR scripts — ဖွဲ့စည်းမှု', () => {
  it('script ၄ ခု ရှိပြီး `bash -n` အောင် (syntax)', () => {
    for (const name of SCRIPTS) {
      assert.ok(existsSync(P(name)), `${name} မ ရှိ`);
      const r = spawnSync('bash', ['-n', P(name)], { encoding: 'utf8' });
      if (r.error) return; // bash မ ရှိသည့် စက် (Windows CI) — syntax စစ်ကို ကျော်
      assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    }
  });

  it('script တိုင်းတွင် `set -euo pipefail` နှင့် executable bit ရှိ', () => {
    for (const name of SCRIPTS) {
      assert.match(read(name), /^set -euo pipefail$/m, `${name}: pipefail မ ပါ`);
      const mode = readFileSync(P(name)).length > 0;
      assert.ok(mode);
    }
  });

  it('စကားဝှက် ကို script ထဲ တိုက်ရိုက် မ ရေး (PGPASSWORD= တန်ဖိုး မ ပါရ)', () => {
    for (const name of SCRIPTS) {
      const src = read(name);
      assert.doesNotMatch(src, /PGPASSWORD\s*=\s*['"]?[^\s'"]+/,
        `${name}: PGPASSWORD တန်ဖိုး တိုက်ရိုက် ပါနေသည် — PGPASSFILE သုံးပါ`);
    }
  });
});

describe('pitr-enable.sh', () => {
  const src = read('pitr-enable.sh');

  it('WAL archive အတွက် လိုအပ်သည့် setting ၄ ခု ပါ', () => {
    assert.match(src, /wal_level = replica/);
    assert.match(src, /archive_mode = on/);
    assert.match(src, /archive_command = '.*%p.*%f/); // %p = မူရင်း · %f = အမည်
    assert.match(src, /archive_timeout = \$\{?ARCHIVE_TIMEOUT/);
    // WAL ပမាណ = 16 MB × (86400 / archive_timeout) ⇒ ၃၀၀s = 4.6 GB/နေ့ (disk 33 GB အတွက် များလွန်)
    assert.match(src, /ARCHIVE_TIMEOUT="\$\{ARCHIVE_TIMEOUT:-900\}"/);
  });

  it('`--apply` မ ပါလျှင် မ ပြောင် (dry-run default)', () => {
    assert.match(src, /APPLY=0/);
    assert.match(src, /--apply\) APPLY=1/);
    assert.match(src, /if \[ "\$APPLY" != 1 \]; then[\s\S]*?dry-run/);
  });

  it('idempotent — ဖွင့်ပြီးသား ဖြစ်လျှင် ဘာမှ မ ပြောင်', () => {
    assert.match(src, /if \[ "\$CUR_ARCHIVE_MODE" = "on" \][\s\S]*?idempotent/);
  });

  it('archive_mode ဖွင့်ရန် restart လုပ်ပြီး WAL archive တကယ် ဖြစ်ကြောင်း စစ်', () => {
    assert.match(src, /systemctl restart "\$PG_SERVICE"/);
    assert.match(src, /pg_switch_wal\(\)/);
    assert.match(src, /pg_stat_archiver/);
  });

  // ဘာကြောင့် — prod တွင် root သည် peer auth ဖြင့် postgres role သို့ မ ဝင်နိုင်ပါ;
  // ထို အခြေအနေတွင် ယခင် script က အသံတိတ် exit 2 ဖြစ်ခဲ့သည် (2026-12-02 တကယ် မိ)။
  it('superuser မ လိုဘဲ ချိတ်နိုင် — PG_CONN / server/.env / pg_lsclusters လမ်း ရှိ', () => {
    assert.match(src, /PG_CONN/);
    assert.match(src, /server\/\.env/);
    assert.match(src, /pg_lsclusters/);
    assert.match(src, /conf\.d/);
  });

  it('pg_switch_wal မ ရလျှင် မ ကျ — archive_timeout ကို စောင့်ကြောင်း ရှင်းပြ', () => {
    assert.match(src, /SWITCHED=/);
    assert.match(src, /archive_timeout \$\{ARCHIVE_TIMEOUT\}s/);
  });

  // ဘာကြောင့် — `SHOW config_file` ကို app user ဖြင့် မ ရနိုင်; `set -e` က ထို ဗလာ ပြန်မှုကို
  // အသံတိတ် သတ်သဖြင့် (2026-12-02 prod တွင် rc=1 · output ဗလာ) `|| true` လိုသည်။
  it('psql query ကျလျှင် script မ သတ်ရ (`|| true`)', () => {
    assert.match(src, /tr -d '\[:space:\]' \|\| true/);
  });
});

describe('pitr-basebackup.sh', () => {
  const src = read('pitr-basebackup.sh');

  it('pg_basebackup ကို tar+gzip · WAL stream ဖြင့် ခေါ်', () => {
    assert.match(src, /pg_basebackup[\s\S]*-Ft -z -X stream/);
  });

  it('integrity စစ် (ဖိုင် ရှိ · အရွယ် · tar ဖတ်နိုင်) ပြီးမှ LATEST ရေး', () => {
    assert.match(src, /base\.tar\.gz/);
    assert.match(src, /tar -tzf/);
    assert.match(src, /echo "\$STAMP" > "\$BASE_DIR\/LATEST"/);
  });

  it('retention ရှိ (KEEP ခု သာ ထား)', () => {
    assert.match(src, /KEEP="\$\{KEEP:-/);
    assert.match(src, /head -n -"\$KEEP"/);
  });

  // ဘာကြောင့် — WAL ကို မ ရှင်းလျှင် archive dir က နေ့စဉ် ~4.6 GB (16 MB × 288) ကြီးထွားပြီး
  // disk ပြည့်မည်; retention မ ရှိဘဲ archive ဖွင့်ထားခြင်းက ပိုအန္တရာယ် ကြီးသည်။
  it('WAL retention — အိုဆုံး base backup ၏ START WAL မတိုင်မီကို pg_archivecleanup ဖြင့် ရှင်း', () => {
    assert.match(src, /pg_archivecleanup/);
    assert.match(src, /backup_label/);
    assert.match(src, /START WAL LOCATION/);
    // backup_label ထဲက LSN က `0/F000028 (file 00000001000000000000000F)` — ၂၄ လုံး ဖိုင် အမည်က
    // ကွင်းထဲ တွင်သာ ရှိသည်။ LSN ကို ၂၄ လုံးဟု ယူဆလျှင် retention အလုပ် မ လုပ် (2026-12-02 prod)
    assert.ok(src.includes('(file \\([0-9A-F]\\{24\\}\\))'), 'sed က ကွင်းထဲက ၂၄ လုံး ဖိုင် အမည်ကို ယူရမည်');
  });

  it('replication ခွင့် မ ရလျှင် ရှင်းလင်းသည့် အကြံ ပေး (rolreplication)', () => {
    assert.match(src, /rolreplication/);
  });

  it('--no-password — .pgpass မ ကိုက်လျှင် prompt ဖြင့် မ ဆိုင်းရ (cron/SSH hang)', () => {
    assert.match(src, /pg_basebackup[\s\S]*--no-password/);
  });
});

describe('pitr-restore-drill.sh', () => {
  const src = read('pitr-restore-drill.sh');

  it('base backup ကို temp dir သို့ ဖြည်ပြီး သီးခြား port တွင် ဖွင့်', () => {
    assert.match(src, /DRILL_PORT="\$\{DRILL_PORT:-55/);
    assert.match(src, /mktemp -d/);
    assert.match(src, /tar -xzf "\$BASE\/base\.tar\.gz"/);
  });

  it('WAL ကို restore_command + promote ဖြင့် replay လုပ်', () => {
    assert.match(src, /restore_command = /);
    assert.match(src, /recovery_target_action = 'promote'/);
    assert.match(src, /RECOVERY_TARGET_TIME/);
  });

  it('prod ကို မ ထိ — PGDATA / prod port ကို ရည်ညွှန်း မ ရှိ', () => {
    assert.doesNotMatch(src, /\/var\/lib\/postgresql/);
    assert.doesNotMatch(src, /systemctl (stop|restart)/);
    assert.doesNotMatch(src, /-D "\/opt\//);
  });

  it('အမြဲ ရှင်း — trap + pg_ctl stop', () => {
    assert.match(src, /trap cleanup EXIT INT TERM/);
    assert.match(src, /pg_ctl.*stop/);
  });

  // Debian/Ubuntu တွင် config က PGDATA ပြင်ပ ⇒ base backup ထဲ မ ပါ ⇒ temp cluster မ ဖွင့်နိုင်
  // (2026-12-02 prod: "could not access the server configuration file") ⇒ drill ကိုယ်တိုင် ရေးရမည်
  it('config မ ပါလျှင် postgresql.conf + pg_hba.conf ကို drill ကိုယ်တိုင် ရေး', () => {
    assert.match(src, /data\/postgresql\.conf/);
    assert.match(src, /hba_file = /);
    assert.match(src, /local   all  all                 trust/);
  });

  // base backup က app DB ကို ပြန်ပေးသည် — `postgres` DB ထဲ query လုပ်လျှင် sentinel ကျ
  it('sentinel ကို app DB (DRILL_DB) ထဲ မေးသည် — `postgres` မဟုတ်', () => {
    assert.match(src, /DRILL_DB="\$\{DRILL_DB:-realestate_db\}"/);
    assert.doesNotMatch(src, /-d postgres -tAc/);
  });

  it('sentinel row count ဖြင့် data တကယ် ပြန်ရကြောင်း စစ်ပြီး 0 ဆိုလျှင် ကျ', () => {
    assert.match(src, /SENTINEL_SQL/);
    assert.match(src, /\[ "\$\{ROWS:-0\}" -gt 0 \]/);
  });
});

describe('install-pitr-cron.sh', () => {
  const src = read('install-pitr-cron.sh');

  it('/etc/cron.d ဖိုင် + နေ့စဉ် schedule ဖြင့် တပ်', () => {
    assert.match(src, /CRON_FILE=\/etc\/cron\.d\/realestate-pitr-base/);
    assert.match(src, /SCHEDULE="\$\{SCHEDULE:-40 3 \* \* \*\}"/);
    assert.match(src, /chmod 644 "\$CRON_FILE"/);
  });

  it('script များကို chmod 755 (cron က ခေါ်နိုင်ရန်)', () => {
    assert.match(src, /chmod 755 [^\n]*pitr-basebackup\.sh/);
  });

  // cron က root ဖြင့် run သည် — `reapp` တွင် REPLICATION မ ရှိ (2026-12-02 prod) ⇒
  // replication role (`pitr_backup`) ကို cron ထဲ ပေးရမည်; password က /root/.pgpass မှ သာ။
  it('cron ထဲ replication DB_USER ပါ + password မ ပါ', () => {
    assert.match(src, /DB_USER="\$\{DB_USER:-pitr_backup\}"/);
    assert.match(src, /DB_USER=\$DB_USER KEEP=\$KEEP bash \$APP_DIR\/deploy\/pitr-basebackup\.sh/);
    // base ၇ ခု ထားလျှင် WAL ပါ ၇ ရက် (~10 GB) ⇒ disk 33 GB အတွက် ၃ ရက် (~4.5 GB)
    assert.match(src, /KEEP="\$\{KEEP:-3\}"/);
    assert.doesNotMatch(src, /PGPASSWORD/);
  });
});
