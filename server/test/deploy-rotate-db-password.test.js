// rotate-db-password.sh (R4/A2) static guard — script ကို **မ run** ဘဲ ဖွဲ့စည်းမှု စစ်သည်
// ဘာကြောင့် — app က PgBouncer (6432) ဖြင့် ချိတ်သဖြင့် `reapp` password ကို လဲပြီး
// `/etc/pgbouncer/userlist.txt` ကို မ ပြင်လျှင် app တစ်ခုလုံး ကျမည် (`fe_sendauth: no password supplied`)။
// ဤ test က ထို အဆင့် ပါ/မ ပါ ကို ကုဒ် ဖတ်၍ စစ်သည် (password တန်ဖိုး ကို မ ထိ)။
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '../..');
const SCRIPT = resolve(ROOT, 'deploy', 'rotate-db-password.sh');
const src = readFileSync(SCRIPT, 'utf8');

describe('rotate-db-password.sh — ဖွဲ့စည်းမှု', () => {
  it('`bash -n` အောင် (syntax)', () => {
    const r = spawnSync('bash', ['-n', SCRIPT], { encoding: 'utf8' });
    if (r.error) return; // bash မ ရှိသည့် စက် — syntax စစ်ကို ကျော်
    assert.equal(r.status, 0, r.stderr);
  });

  it('`set -euo pipefail` + dry-run default + password ကို မ print', () => {
    assert.match(src, /^set -euo pipefail$/m);
    assert.match(src, /--dry-run/);
    assert.match(src, /တန်ဖိုး မ print/);
  });

  it('transaction အားလုံး — ALTER ROLE · backup.pgpass 600 · .env URL · protected runner cron', () => {
    assert.match(src, /ALTER ROLE/);
    assert.match(src, /chmod 600 "\$PGPASS_FILE"/);
    assert.match(src, /DATABASE_URL=/);
    assert.match(src, /\/usr\/local\/sbin\/umtk-realestate-backup/);
    assert.match(src, /chown root:root "\$CRON_FILE"/);
    assert.match(src, /chmod 644 "\$CRON_FILE"/);
  });

  // A2 PgBouncer ကို မ ပြင်လျှင် password လဲပြီးနောက် app ကျ — 2026-12-02 တွင် userlist
  // `"reapp" "<plain>"` တစ်လိုင်း တည်း ရှိသည်ကို တွေ့သဖြင့် ဤ အဆင့် မဖြစ်မနေ လိုသည်။
  it('PgBouncer userlist — လဲ/ထည့် + backup + 640 + reload', () => {
    assert.match(src, /PGBOUNCER_USERLIST="\$\{PGBOUNCER_USERLIST:-\/etc\/pgbouncer\/userlist\.txt\}"/);
    assert.match(src, /pgbouncer-userlist-backup-\$STAMP/);
    assert.match(src, /chmod 640 "\$PGBOUNCER_USERLIST"/);
    assert.match(src, /systemctl reload "\$PGBOUNCER_SERVICE"/);
  });

  // ကြိုတင် မ စစ်လျှင် — ALTER ROLE ပြီးမှ helper မ ရှိသည်ကို တွေ့နိုင် ⇒ app တစ်ဝက် တစ်ပြတ်
  it('ပြောင်းမပြီး **helper ရှိ/မရှိ** ကြိုတင် စစ်သည် (exit 2)', () => {
    assert.match(src, /update-pgbouncer-userlist\.mjs မ တွေ့/);
    assert.match(src, /ကြိုတင် စစ် \(ပြောင်းပြီး တစ်ဝက် တစ်ပြတ် မ ဖြစ်ရ\)/);
  });

  it('လဲပြီးနောက် 6432 ဖြင့် တကယ် စစ်သည်', () => {
    assert.match(src, /-p 6432 -U "\$CUR_USER"/);
  });

  it('rollback မိတ္တူများ ရှိ (env · cron · userlist)', () => {
    assert.ok(existsSync(SCRIPT));
    assert.match(src, /\/root\/env-backup-\$STAMP/);
    assert.match(src, /\/root\/cron-backup-\$STAMP/);
    assert.match(src, /\/root\/pgbouncer-userlist-backup-\$STAMP/);
  });
});

describe('update-pgbouncer-userlist.mjs — အလုပ်', () => {
  const HELPER = resolve(ROOT, 'deploy', 'update-pgbouncer-userlist.mjs');
  const run = (file, user, pass) =>
    spawnSync(process.execPath, [HELPER, file, user, pass], { encoding: 'utf8' });
  const withFile = (body, fn) => {
    const dir = mkdtempSync(resolve(tmpdir(), 'umtk-pgbouncer-'));
    const file = resolve(dir, 'userlist.txt');
    writeFileSync(file, body);
    try {
      return fn(file);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('user တစ်ခု၏ လိုင်း သာ လဲ — အခြား user ကို မ ထိ', () => {
    withFile('"reapp" "old"\n"other" "keep"\n', (file) => {
      assert.equal(run(file, 'reapp', 'newpass').status, 0);
      assert.equal(readFileSync(file, 'utf8'), '"reapp" "newpass"\n"other" "keep"\n');
    });
  });

  it('user မ ရှိလျှင် ထည့် · ထပ် run လျှင် ထပ်ခုန်မ ဖြစ် (idempotent)', () => {
    withFile('"other" "keep"\n', (file) => {
      assert.equal(run(file, 'fresh', 'p1').status, 0);
      assert.match(readFileSync(file, 'utf8'), /"other" "keep"\n"fresh" "p1"\n$/);
      assert.equal(run(file, 'fresh', 'p1').status, 0);
      assert.equal(
        readFileSync(file, 'utf8').split('\n').filter((l) => l.startsWith('"fresh"')).length,
        1,
      );
    });
  });

  it('arg မ ပြည့်လျှင် exit 2 + help', () => {
    const r = spawnSync(process.execPath, [HELPER], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /သုံးပုံ/);
  });

  it('password ကို stdout ထဲ မ print', () => {
    withFile('"reapp" "old"\n', (file) => {
      const r = run(file, 'reapp', 'supersecret9');
      assert.equal(r.status, 0);
      assert.doesNotMatch(r.stdout + r.stderr, /supersecret9/);
    });
  });
});
