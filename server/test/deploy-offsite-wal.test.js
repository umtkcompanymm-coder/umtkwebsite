// WAL off-site sync (R14 နောက်ဆက်တွဲ) static guard — script များကို **မ run** ဘဲ ဖွဲ့စည်းမှု စစ်သည်
// ဘာကြောင့် — host ပျက်လျှင် base backup + WAL နှစ်ခုလုံး ပျောက်သဖြင့် WAL ကို off-site ပို့ရသည်။
// မှားလျှင် ဘေးအန္တရာယ် ကြီးသည့် အချက် — state ကို ပို့ **မ အောင်**ဘဲ တိုးခြင်း (WAL တစ်ပိုင်း
// ပျောက်ပြီး ပြန်လည်ရန် မ ရ) · အိုဆုံး base မတိုင်မီ WAL ပို့ခြင်း (အလကား) · အမည် နှိုင်းယှဉ် မှား၍
// ဖိုင် အသစ် မ ရွေးခြင်း။
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '../..');
const P = (n) => resolve(ROOT, 'deploy', n);

const SCRIPTS = ['offsite-wal-sync.sh', 'install-offsite-wal-cron.sh'];
const read = (n) => readFileSync(P(n), 'utf8');

describe('WAL off-site — ဖွဲ့စည်းမှု', () => {
  it('script ၂ ခု `bash -n` အောင် + pipefail', () => {
    for (const name of SCRIPTS) {
      const r = spawnSync('bash', ['-n', P(name)], { encoding: 'utf8' });
      if (r.error) continue; // bash မ ရှိသည့် စက် — syntax စစ်ကို ကျော်
      assert.equal(r.status, 0, `${name}: ${r.stderr}`);
      assert.match(read(name), /^set -euo pipefail$/m, `${name}: pipefail မ ပါ`);
    }
  });
});

describe('offsite-wal-sync.sh', () => {
  const src = read('offsite-wal-sync.sh');

  it('အိုဆုံး လိုအပ်သော WAL ကို base backup ၏ START WAL မှ သတ်မှတ် (အလကား မ ပို့)', () => {
    assert.match(src, /base\.tar\.gz/);
    assert.match(src, /START WAL LOCATION/);
    assert.match(src, /-v s="\$START_WAL"/);
  });

  it('အမည် နှိုင်းယှဉ်ကို string အဖြစ် အတင်း ပြောင်း (awk က ကိန်းအဖြစ် မ ယူရ)', () => {
    assert.ok(src.includes('n = $0 ""'), 'awk string coercion မ ပါ');
    assert.ok(src.includes('(n >= (s ""))'), 'string compare မ ပါ');
  });

  it('WAL ဖိုင်သာ — `.backup`/`.partial` ကို ဖယ်', () => {
    assert.match(src, /! -name '\*\.backup'/);
    assert.match(src, /! -name '\*\.partial'/);
  });

  it('A4 uploader ကို ပြန်သုံး (Telegram/MEGA credential တစ်နေရာတည်း)', () => {
    assert.match(src, /server\/scripts\/upload-offsite\.mjs/);
  });

  it('state ကို ပို့ **အောင်**မှ သာ တိုး (မ အောင်လျှင် ဖိုင် ချန် + exit)', () => {
    const failed = src.indexOf('UPLOAD_RC" != 0');
    const stateWrite = src.indexOf('> "$STATE"');
    assert.ok(failed > -1 && stateWrite > failed, 'state ကို ကျသည့် အခါပါ တိုးနေသည်');
    assert.match(src, /ကို ချန်ထား/);
  });

  it('bundle integrity (tar ထဲ ဖိုင် အရေအတွက်) စစ်ပြီးမှ ပို့', () => {
    assert.match(src, /tar -tzf/);
    assert.match(src, /IN_TAR/);
  });

  it('ဒေသတွင်း bundle retention (KEEP_BUNDLES)', () => {
    assert.match(src, /KEEP_BUNDLES="\$\{KEEP_BUNDLES:-/);
    assert.match(src, /tail -n \+"\$\(\(KEEP_BUNDLES \+ 1\)\)"/);
  });
});

describe('install-offsite-wal-cron.sh', () => {
  const src = read('install-offsite-wal-cron.sh');

  it('နာရီတိုင်း cron + log ဖိုင်', () => {
    assert.match(src, /CRON_FILE=\/etc\/cron\.d\/realestate-offsite-wal/);
    assert.match(src, /SCHEDULE="\$\{SCHEDULE:-20 \* \* \* \*\}"/);
    assert.match(src, /\/var\/log\/realestate-offsite-wal\.log/);
  });
});
