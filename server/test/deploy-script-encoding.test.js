// ============================================================
//  📜 Deploy script encoding guard — Windows မှာ ကျော်မယ့် အမျိုးအစား bug ကာကွယ်ရန်
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် (2026-10-06) — `deploy/rollback-zcom.bat` ကို နှစ်ချက်နေတဲ့အခါ terminal မှာ
//      'မရှိသော' is not recognized as an internal or external command,
//      'မလုပ်ပါနဲ့' is not recognized as an internal or external command,
//  ပြီးတော့ "Server IP" prompt ကျော်သွားပြီး ရပ်ကောင်းနေခဲ့။
//
//  အကြောင်းရင်း — cmd.exe သည် batch ဖိုင်ကို **byte offset** အလိုက် ဖတ်ပြီး တစ်လျှောက်ကြောက်ချင်း
//  chcp 65001 (UTF-8) နဲ့ multi-byte စာသား (မြန်မာ) ပါတဲ့အခါ character အလယ်မှာ နေရာမှန်မြင့်
//  sync ပျက်သွားပြီး စာကြောင်းအစိတ်အပိုင်းကို **command** လို့ အမှာတ်ထုတ်ပြီး "'…' is not
//  recognized as an internal or external command" ဆိုပြီး သာမန် ကျန်တဲ့ batch ကို မ run ဖြစ်တော့ဘူး။
//  → **bat ဖိုင်အားး 7-bit ASCII သာ ဖြစ်ရမည်**။ မြန်မာစာသားကို သက်ဆိုင်ရှိသည့်
//  Python driver (rollback-zcom.py) မှာပဲ ထားရမည် (Python က UTF-8 ကို ကောင်းစွာ handle လုပ်သည်)။
//
//  ဒီတစ်ခုတိုင်းမှာ **အခြားလည်း bug** ရှိသည် — `core.autocrlf=true` အတွက်
//  worktree ရယူထားသော `deploy/*.sh` များသည် CRLF ဖြစ်နေပါက SFTP ဖြင့် server သို့
//  byte-for-byte တင်သွားပြီး Linux bash တွင် `$'\r': command not found` ဖြစ်မည်။
//  .gitattributes + `sftp_put_text()` ဖြင့် ဖြေပြီး — ဤ guard က ပြန်လည် ကျော်မယ့်အခြေအနေ မဖြစ်ရန် စစ်သည်။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(here, '..', '..');
const DEPLOY_DIR = path.join(REPO_ROOT, 'deploy');

const listByExt = (ext) =>
  fs.readdirSync(DEPLOY_DIR).filter((f) => f.toLowerCase().endsWith(ext)).sort();

const BATS = listByExt('.bat');
const SHELL = listByExt('.sh');
const PY = listByExt('.py');
const readBytes = (f) => fs.readFileSync(path.join(DEPLOY_DIR, f));

// non-ASCII byte တွေရှိတဲ့ line ကို ဖတ်နိုင်အောင် ကူညီပေးခြင်း
/** `def <name>(` မှ နောက် top-level `def`/`class`/EOF အထိ — driver ဖိုင်များ၏ function body ကို ဖြတ်ယူရန် */
const funcBody = (src, name) => {
  const start = src.indexOf(`def ${name}(`);
  if (start < 0) return '';
  const rest = src.slice(start + 1);
  const next = rest.search(/\ndef |\nclass /);
  return next < 0 ? rest : rest.slice(0, next);
};

const offendingLines = (buf) =>
  buf
    .toString('utf8')
    .split(/\r?\n/)
    .map((line, i) => ({ line, n: i + 1 }))
    .filter(({ line }) => /[^\x00-\x7F]/.test(line))
    .map(({ n, line }) => `line ${n}: ${line.trim().slice(0, 80)}`)
    .slice(0, 5);

describe('deploy/*.bat — cmd.exe က ASCII + CRLF သာ လက်ခံရမည်', () => {
  it('bat ဖိုင်များ ရှိရမည် (deploy / update / rollback)', () => {
    assert.ok(BATS.length >= 3, `deploy/*.bat များ မတွေ့ပါ — ${DEPLOY_DIR}`);
    for (const f of ['deploy-zcom.bat', 'update-zcom.bat', 'rollback-zcom.bat']) {
      assert.ok(BATS.includes(f), `${f} မရှိပါ`);
    }
  });

  for (const f of BATS) {
    it(`${f} — 7-bit ASCII သာ (Burmese/emoji မပါရ)`, () => {
      const buf = readBytes(f);
      const nonAscii = [...buf].filter((b) => b > 0x7f);
      assert.equal(
        nonAscii.length,
        0,
        `${f} တွင် non-ASCII byte ${nonAscii.length} ခု ပါသည် — cmd.exe က batch ကို ` +
          `byte-offset ဖတ်သဖြင့် "'…' is not recognized" error ပေါ်မည်။\n  ` +
          offendingLines(buf).join('\n  ') +
          `\n  → မြန်မာစာသားကို deploy/<driver>.py မှာ ရွှေ့ပါ။`
      );
    });

    it(`${f} — CRLF line endings (lone LF မရှိရ)`, () => {
      const buf = readBytes(f);
      const crlf = buf.toString('binary').split('\r\n').length - 1;
      const lf = buf.toString('binary').split('\n').length - 1;
      assert.ok(crlf > 0, `${f} — CRLF မရှိပါ`);
      assert.equal(lf - crlf, 0, `${f} — lone LF ${lf - crlf} ခု ရှိသည် (LF ပဲဖြစ်နေသည်)`);
    });

    it(`${f} — @echo off + chcp 65001 စတင်ထားသည်`, () => {
      const src = readBytes(f).toString('latin1');
      assert.ok(/^@echo off\r?\n/.test(src), `${f} — "@echo off" ဖြင့် စတင်မထားပါ`);
      assert.ok(/chcp 65001 >nul/.test(src), `${f} — "chcp 65001 >nul" မရှိပါ (Python output ကို မြန်မာ မှန်မှန် ပေါ်ရန်)`);
    });
  }
});

describe('deploy/*.sh + *.py — server သို့ SFTP တင်သည့်အတွက် LF သာ', () => {
  it('shell script များ ရှိရမည်', () => {
    assert.ok(SHELL.length >= 3, `deploy/*.sh များ မတွေ့ပါ — ${DEPLOY_DIR}`);
  });

  for (const f of [...SHELL, ...PY]) {
    it(`${f} — CR မရှိရ (LF-only)`, () => {
      const buf = readBytes(f);
      const crCount = [...buf].filter((b) => b === 0x0d).length;
      assert.equal(
        crCount,
        0,
        `${f} တွင် CR ${crCount} ခု ရှိသည် — server သို့ တင်သွားပါက ` +
          `bash က "$'\\r': command not found" ဖြစ်မည်။ (sftp_put_text() normalizer ကိုလည်း မကယ်နိုင်သူး)`
      );
    });
  }

  // Windows checkout (core.autocrlf=true) မှာ deploy/*.sh များ CRLF ဖြစ်နိုင်သော်လည်း
  // SFTP ဖြင့် byte-for-byte တင်လျှင် Linux ပေါ် "$'\r': command not found" ဖြစ်မည် →
  // driver နှစ်ဖိုင်စလုံးတွင် CRLF→LF normalizer (sftp_put_text + _lf_bytes) ရှိရမည်။
  it('update-zcom.py / rollback-zcom.py — sftp_put_text() LF normalizer ရှိရမည်', () => {
    for (const f of ['update-zcom.py', 'rollback-zcom.py']) {
      const src = readBytes(f).toString('utf8');
      // sftp_put_text() body ကို ဖြတ်ယူ — CRLF → LF ပြောင်းမှု ရှိမှငည်စစ်ရမည်။
      //   (inline `replace(b"\r\n", b"\n")` သို့မဟုတ်လျှင် `_lf_bytes()` helper ခေါ်ခြင်း — နှစ်မျိုးလုံး လက်ခံသည်)
      const start = src.indexOf('def sftp_put_text');
      assert.ok(start >= 0, `${f} — sftp_put_text() မတွေ့ပါ`);
      const body = src.slice(start, src.indexOf('\ndef ', start + 1));
      const normalizes = /replace\(\s*b?["']\\r\\n["']/.test(body) || /_lf_bytes\(/.test(body);
      assert.ok(
        normalizes,
        `${f} — sftp_put_text() က CRLF → LF normalize မလုပ်ထားပါ ` +
          `(raw upload → server bash ပေါ် "$'\\r': command not found")`
      );
    }
  });
});

// ============================================================
//  🛟 Restore point ↔ Rollback plumbing (2026-10-07 bug)
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် — deploy/rollback-zcom.bat ကို နှိပ်တိုင်း "[1/5] … restore point မရှိသေး"
//  → "[FAIL] Rollback failed or aborted" ဖြင့် အမြဲ ကျရှုံးခဲ့သည်။ အကြောင်းရင်း နှစ်ခု:
//   ① `deploy-zcom.py` (One-Click **Deploy**) က `update.sh` တစ်ဖိုင်တည်း တင်သည် —
//      update.sh ၏ pre-deploy backup အဆင့်က deploy-snapshot.sh ကို **မဖြစ်မနေ** လိုသဖြင့်
//      server ပေါ်တွင် ထိုဖိုင် မရှိလျှင် deploy သည် 1/6 တွင် fail-closed ရပ်၍ restore point
//      တစ်ခုမှ **မ ဖန်တီး** → rollback ညနစ်ရာ အခြေအနေ မ ရှိ။
//   ② `rollback-zcom.py` သည် server scripts ကို refresh (bootstrap) မလုပ်မီ restore point
//      စာရင်းကို အရင် စစ်သဖြင့် — scripts မရှိသေးသည့် server ပေါ်တွင် bootstrap အဆင့်သို့
//      လုံးဝ မ ရောက်ဘဲ ချက်ချင်း ရပ်သွားသည် (အသုံးပြုသူ အကြောင်းရင်း မ သိနိုင်)။
// ============================================================
describe('🛟 restore point / rollback — deploy chain ချိတ်ဆက် မှန်ရမည်', () => {
  const read = (f) => fs.readFileSync(path.join(DEPLOY_DIR, f), 'utf8');

  it('deploy-zcom.py — update.sh သာမက rollback.sh + deploy-snapshot.sh ပါ တင်ရမည်', () => {
    const src = read('deploy-zcom.py');
    // server ပေါ် အသုံးပြုသည့် script အားလုံး မပေါ်လျှင် deploy 1/6 တွင် ရပ်၍ restore point မ ရ
    // (SERVER_SCRIPTS tuple ကို တိုက်ရိုက် ဖတ်၍ စစ်သည် — comment/စာသား ထဲက နာမည်ဖြင့် မ လည်ရ)
    const m = /SERVER_SCRIPTS\s*=\s*\(([^)]*)\)/.exec(src);
    assert.ok(m, 'deploy-zcom.py တွင် SERVER_SCRIPTS tuple မ တွေ့ပါ');
    const listed = m[1].split(',').map((s) => s.trim().replace(/["']/g, '')).filter(Boolean);
    for (const name of ['update.sh', 'rollback.sh', 'deploy-snapshot.sh']) {
      assert.ok(listed.includes(name),
        `deploy-zcom.py ၏ SERVER_SCRIPTS တွင် ${name} မ ပါပါ (${listed.join(', ')}) — ` +
        'server ပေါ် refresh မ ရောက်၍ restore point မ ဖန်တီးနိုင်');
    }
    // loop ဖြင့် တင်သည့် နေရာတွင် LF normalizer ပါရမည် (CRLF → bash ကျ)
    const put = funcBody(src, 'sftp_put_text');
    assert.ok(put, 'deploy-zcom.py တွင် sftp_put_text() မ တွေ့ပါ (script များအတွက် LF upload)');
    assert.match(put, /replace\(\s*b?["']\\r\\n["']/, 'sftp_put_text() က CRLF → LF normalize မ လုပ်ပါ');
  });

  it('rollback-zcom.py — restore point စာရင်း **မဆွဲမီ** server scripts ကို refresh/bootstrap လုပ်ရမည်', () => {
    const src = read('rollback-zcom.py');
    const mainStart = src.indexOf('def main(');
    assert.ok(mainStart > 0, 'main() မ တွေ့ပါ');
    const main = src.slice(mainStart);
    const bootstrap = main.indexOf('refresh_server_scripts(host, password');
    const firstRead = main.indexOf('read_points(host, password');
    assert.ok(bootstrap > 0, 'main() တွင် refresh_server_scripts() ကို မ ခေါ်ပါ — bootstrap မ ရောက်နိုင်');
    assert.ok(firstRead > 0, 'main() တွင် read_points() မ ခေါ်ပါ');
    assert.ok(bootstrap < firstRead,
      'refresh/boot ်သည် restore point စာရင်း ဆွဲပြီးမှ ဖြစ်နေသည် — scripts မရှိသည့် server ပေါ်တွင်' +
      ' အသုံးပြုသူက "restore point မရှိသေး" ဖြင့် ချက်ချင်း ရပ်သွားမည် (အကြောင်းရင်း မ မြင်ရ)');
  });

  it('rollback-zcom.py — restore point မ ရှိလျှင် အကြောင်းရင်း + လုပ်နိုင်သည့် လမ်း ပြရမည်', () => {
    const src = read('rollback-zcom.py');
    assert.ok(funcBody(src, 'preflight'), 'preflight() (server ပေါ် အခြေအနေ စစ်ချက်) မ တွေ့ပါ');
    assert.ok(funcBody(src, 'explain_no_points'), 'explain_no_points() (အကြောင်းရင်း ရှင်းလင်းချက်) မ တွေ့ပါ');
    const explain = funcBody(src, 'explain_no_points');
    // လက်ဖြင့် ပြန်တင်သည့် လမ်း (git reset --hard) ကို ပြရမည် — restore point မ ရှိချိန် တစ်ခုတည်းသော လမ်း
    assert.match(explain, /git reset --hard/, 'restore point မ ရှိချိန် လက်ဖြင့် ပြန်တင်သည့် command မ ပြပါ');
    // server /root/update.sh အဟောင်း (restore point အဆင့် မ ပါ) ကို ခွဲခြားပြရမည်
    assert.match(src, /update_has_snapshot/, 'server ၏ update.sh အဟောင်း/အသစ် ခွဲခြားစစ်ချက် မ ပါပါ');
  });

  it('rollback-zcom.py — restore point မ ဖန်တီးနိုင်ရခြင်း အကြောင်းရင်းများ (disk · pg_dump · DATABASE_URL) ကို စစ်ရမည်', () => {
    const pre = funcBody(read('rollback-zcom.py'), 'preflight');
    // deploy-snapshot.sh ကျရှုံးတတ်သည့် အချက်မ်ား — probe တွင် ဖတ်ရမည်
    for (const key of ['disk_free_kb', 'pg_dump', 'db_url_in_env', 'index_tsv']) {
      assert.ok(pre.includes(key), `preflight() probe တွင် ${key} မ ပါပါ — ကျရှုံးရခြင်း အကြောင်းရင်း မ သိနိုင်`);
    }
    const explain = funcBody(read('rollback-zcom.py'), 'explain_no_points');
    assert.match(explain, /512/, 'disk ကန့်သတ်ချက် (512MB) ကို မစစ်သည့်အတွက် disk ကြောင့် ကျသည့်' +
      ' အခြေအနေ ကို အသုံးပြုသူ မ သိနိုင်');
    assert.match(explain, /pg_dump/, 'pg_dump မ ရှိခြင်းကို စစ်ပြရမည်');
    assert.match(explain, /DATABASE_URL/, 'DATABASE_URL မ တွေ့ခြင်းကို စစ်ပြရမည်');
  });

  it('rollback-zcom.py — --snapshot-test ဖြင့် deploy-snapshot.sh ကို တကယ် run ကြည့်နိုင်ရမည်', () => {
    const src = read('rollback-zcom.py');
    assert.ok(funcBody(src, 'snapshot_test'), 'snapshot_test() မ တွေ့ပါ — အမှား အတိအကျ မ မြင်ရနိုင်');
    const body = funcBody(src, 'snapshot_test');
    // uploads/DB ကို မ ထိဘဲ restore point ယူသည့် script ကိုသာ ခေါ်ရမည်
    assert.match(body, /deploy-snapshot\.sh/, 'snapshot_test() က deploy-snapshot.sh ကို မ ခေါ်ပါ');
    const main = src.slice(src.indexOf('def main('));
    assert.match(main, /--snapshot-test/, 'main() တွင် --snapshot-test flag မ ဖတ်ပါ');
    assert.match(main, /snapshot_test\(host, password\)/, 'main() က snapshot_test() ကို မ ခေါ်ပါ');
  });
});

describe('.gitattributes — deploy eol စည်းမျဉ်း ရှိရမည်', () => {
  const ga = fs.readFileSync(path.join(REPO_ROOT, '.gitattributes'), 'utf8');

  it('deploy/*.sh နှင့် *.py → text eol=lf (Linux သို့ တိုက်ရိုက် upload)', () => {
    assert.match(ga, /deploy\/\*\.sh\s+text\s+eol=lf/);
    assert.match(ga, /deploy\/\*\.py\s+text\s+eol=lf/);
  });

  it('deploy/*.bat → text eol=crlf (cmd.exe)', () => {
    assert.match(ga, /deploy\/\*\.bat\s+text\s+eol=crlf/);
  });
});

// ============================================================
//  🙅 ပယ်ဖျက်လျှင် "[FAIL]" မ ပြရ (2026-10-07 bug)
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် — rollback-zcom.bat ကို run ပြီး 'ROLLBACK' ဟု မ ရိုက်မိဘဲ Enter (သို့)
//  မြန်မာ keyboard ဖြင့် ရိုက်မိလျှင် driver က exit code **1** ဖြင့် ဆုံးသဖြင့်
//  .bat က "[FAIL] Rollback failed or aborted" ကို ပြခဲ့သည်။ အမှန်က **ဘာမှ မ လုပ်ခြင်း**
//  (server ဘက် လုံးဝ မ ထိ — restore point/ကုဒ်/ဒေတာ ယခင် အတိုင်း) ဖြစ်သဖြင့်
//  အသုံးပြုသူက ကျရှုံးသည်ဟု ထင်ရသည်။ Cancel သည် failure မ ဟုတ်သဖြင့် exit 0
//  ဖြင့်သာ ဆုံးရမည် + ဘာဖြစ်သည်ကို ရှင်းရမည်။
// ============================================================
describe('🙅 rollback cancel — FAIL မ ပြရ · exit 0 · ရိုက်ထားသည့် စာသား ပြရ', () => {
  const read = (f) => fs.readFileSync(path.join(DEPLOY_DIR, f), 'utf8');

  it('rollback-zcom.py — cancel() သည် exit 0 ဖြစ်ရမည် (failure မ ဟုတ်) + ရှင်းလင်းသည့် စာသား', () => {
    const src = read('rollback-zcom.py');
    const body = funcBody(src, 'cancel');
    assert.ok(body, 'cancel() helper မ တွေ့ပါ — cancel လမ်းကြောင်း အားလုံး ဤတစ်နေရာတည်းမှ ဆုံးသင့်သည်');
    assert.match(body, /sys\.exit\(0\)/, 'cancel() သည် exit 0 မ ဖြစ်ပါ — .bat က [FAIL] ပြမည်');
    assert.match(body, /server/, 'cancel() သည် "server ဘက် ဘာမှ မ လုပ်" ကို မ ပြပါ');
    // ယခင် non-zero cancel လမ်းကြောင်း လုံးဝ မ ကျန်ရ (string exit = code 1)
    assert.equal(
      /sys\.exit\(\s*["']\s*→\s*ပယ်ဖျက်လိုက်သည်/.test(src),
      false,
      'exit code 1 ဖြင့် ဆုံးသည့် cancel လမ်းကြောင်း ကျန်နေသည် — .bat က [FAIL] ပြမည်'
    );
    // cancel လမ်းကြောင်း (restore point ရွေးချယ်မှု · mode ရွေးချယ်မှု · အတည်ပြုမှု) အားလုံး helper ကို ခေါ်ရမည်
    assert.ok(
      (src.match(/^\s*cancel\(/gm) || []).length >= 3,
      'cancel() ကို cancel လမ်းကြောင်း (၃ နေရာ) လုံးတွင် မ ခေါ်ပါ'
    );
  });

  it('rollback-zcom.py — ROLLBACK အတည်ပြုချက် case-insensitive + ရိုက်ထားသည့် စာသား ပြရမည်', () => {
    const src = read('rollback-zcom.py');
    const body = funcBody(src, 'confirm_rollback');
    assert.ok(body, 'confirm_rollback() မ တွေ့ပါ');
    assert.match(body, /\.upper\(\)/, 'confirm_rollback() သည် စာလုံး အကြီး/အသေး သည်းခံမ ပါ');
    assert.match(src, /confirm_rollback\(ans\)/, 'main() သည် confirm_rollback() ကို မ သုံးပါ (အတိအကျ String နှိုင်းယှဉ်မှု ပြန်ဖြစ်မည်)');
    assert.match(src, /'\{ans\}'/, 'မ ကိုက်လျှင် ရိုက်ထားသည့် စာသား ကို ပြန်မ ပြပါ (ဘာဖြစ်သည်ကို အသုံးပြုသူ မ သိနိုင်)');
    // အတည်ပြုရန် စကားလုံး — English keyboard ဖြင့် ရိုက်ရန် လမ်းညွှန် ပါရမည်
    assert.match(src, /English keyboard/, 'အတည်ပြုရန် လမ်းညွှန် (English keyboard) မ ပါပါ');
  });

  it('rollback-zcom.bat — cancel ကို "failed or aborted" လို့ မ ပြရ · ပုံမှန် update လမ်း ပြရမည်', () => {
    const bat = read('rollback-zcom.bat');
    assert.equal(/failed or aborted/i.test(bat), false,
      '.bat သည် cancel ကို ကျရှုံးမှု လို့ ဆက်ပြနေသည် — အသုံးပြုသူ လန့်သွားစေခဲ့သည်');
    assert.match(bat, /did not finish/i, '.bat တွင် ဘာဖြစ်သည်ကို ရှင်းသည့် စာသား ([STOP] …) မ ပါပါ');
    assert.match(bat, /update-zcom\.bat/, 'rollback-zcom.bat သည် "ပုံမှန် update = update-zcom.bat" ကို မ ပြပါ');
  });

  it('update-zcom.bat — ပုံမှန် update (ဒေတာ မ ထိ) ဖြစ်ကြောင်း ရှင်းရမည် · [FAIL] မ ပြရ', () => {
    const bat = read('update-zcom.bat');
    assert.match(bat, /data is never touched/i,
      'update-zcom.bat သည် "ဒေတာ မ ထိ" ကို မ ပြပါ (အသုံးပြုသူ စိတ်မ ချမ်းသာဖြစ်နေသည်)');
    // driver ကိုယ်တိုင် အမှား အတိအကျ (update.sh ဘယ်အဆင့်တွင် ရပ် · commit မ ကိုက်) ကို ပြသဖြင့်
    // .bat က "Update failed" ဟု ထပ်ဆင့် မ လန့်စေရ (အသုံးပြုသူ ဒေတာ မ ထိကြောင်း ရှင်းစေရ)
    assert.match(bat, /\[STOP\]/, 'update-zcom.bat တွင် [STOP] (ဘာဖြစ်သည်ကို ရှင်းသည့် စာသား) မ ပါပါ');
  });

  it('bat ၃ ခုစလုံး — "failed" မ သုံးရ (အသုံးပြုသူ လန့်စေခဲ့သည့် စာသား)', () => {
    for (const f of ['deploy-zcom.bat', 'update-zcom.bat', 'rollback-zcom.bat']) {
      const src = read(f);
      // အသုံးပြုသူ မြင်ရသည့် echo စာသားများသာ — `:failed` လို goto label များ မပါရ (၎င်းသည် ကုဒ် အတွင်းသာ)
      const echoes = src.split(/\r?\n/).filter((l) => /^\s*echo/i.test(l)).join('\n');
      assert.equal(/failed/i.test(echoes), false,
        `${f} ၏ echo စာသားတွင် "failed" ကျန်နေသည် — driver ကိုယ်တိုင် အမှား အသေးစိတ် ပြပြီးသား ဖြစ်သဖြင့် ထပ်ဆင့် လန့်စရာ မ လိုပါ`);
      assert.match(src, /\[STOP\]/, `${f} တွင် [STOP] (ရပ်သည့် အကြောင်းရင်း ပြသည့် စာသား) မ ပါပါ`);
    }
  });
});

// ============================================================
//  🔀 server history ကွဲနေလျှင် (unrelated histories) deploy မ ရပ်ရ — 2026-10-07 bug
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် — server HEAD (51c404f5b5b4) သည် local master ၏ မျိုးဆက် မ ဟုတ်တော့သဖြင့်
//  `git merge --ff-only FETCH_HEAD` က "fatal: refusing to merge unrelated histories" ဖြင့် ကျပြီး
//  update.sh သည် [2/6] တွင် abort ဖြစ်ခဲ့သည် (set -e ရှိသဖြင့် script တစ်ခုလုံး ရပ်)။
//  Server သည် deploy target သာဖြစ်သဖြင့် ထို အခြေအနေတွင် **bundle commit သို့ reset** လုပ်ရမည်။
//  `--allow-unrelated-histories` merge ဖြင့် ဖြေလျှင် merge commit ဖြစ်ပြီး အောက်ရှိ
//  "server HEAD == bundle commit" guard ကိုယ်တိုင် ကျမည် (deploy မ ပြီးမြောက်)။
// ============================================================
describe('🔀 update.sh — history ကွဲနေလျှင် bundle commit သို့ reset (deploy မ ရပ်ရ)', () => {
  const src = fs.readFileSync(path.join(DEPLOY_DIR, 'update.sh'), 'utf8');

  it('merge ကို `if !` ဖြင့် ကာထားရမည် — set -e ရှိသဖြင့် ကျလျှင် script abort ဖြစ်မည်', () => {
    assert.match(
      src,
      /if\s*!\s*MERGE_ERR="\$\(git merge --ff-only FETCH_HEAD/,
      'update.sh — `git merge --ff-only` သည် ထိပ်တန်း bare command အဖြစ် ကျန်နေသည် — ' +
        'history ကွဲသည့် server ပေါ်တွင် set -e ကြောင့် [2/6] တွင် deploy တစ်ခုလုံး abort ဖြစ်မည်'
    );
  });

  it('fast-forward မ ရလျှင် bundle commit သို့ reset (+ ဟောင်း HEAD ကို predeploy tag ဖြင့် မှတ်) ရမည်', () => {
    assert.match(
      src,
      /git reset --hard FETCH_HEAD/,
      'update.sh — ff မ ရသည့် အခါ bundle commit သို့ reset လုပ်သည့် လမ်း မ ရှိပါ (deploy ရပ်နေမည်)'
    );
    assert.match(
      src,
      /git tag -f "predeploy-/,
      'update.sh — reset မလုပ်မီ ဟောင်း HEAD ကို tag ဖြင့် မ မှတ်ထားပါ (ပြန်ဆွဲရန် အရန်လမ်း ကောင်း မ ကျန်)'
    );
    assert.equal(
      /allow-unrelated-histories/.test(src),
      false,
      'update.sh — merge commit ဖန်တီးသည့် လမ်းကို သုံးနေသည် — အောက်ရှိ HEAD == bundle guard ကျမည်'
    );
  });

  it('pull ပြီးနောက် server HEAD == bundle commit စစ်ချက် ကျန်ရမည်', () => {
    assert.match(
      src,
      /!=\s*"\$BUNDLE_COMMIT"/,
      'update.sh — pull ပြီးနောက် HEAD == bundle commit စစ်ချက် ပျောက်နေသည် (bundle မှား တင်နိုင်)'
    );
  });
});

// ============================================================
//  🧯 "'X' is not recognized as an internal or external command" မ ပေါ်ရ (2026-10-08)
// ------------------------------------------------------------
//  cmd.exe သည် run လို့ မရသည့် command တစ်ခုကို တွေ့လျှင်
//      'X' is not recognized as an internal or external command, operable program or batch file.
//  ကို ပြသည်။ `.bat` သုံးခုတွင် ပြင်ပ ခေါ်ဆိုမှု ၃ မျိုး ရှိသည် —
//    ① `python`              (driver ကို run ရန်)
//    ② `powershell`          (password ကို ဖျောက်၍ ဖတ်ရန်)
//    ③ `deploy/<driver>.py`  (driver ဖိုင် တကယ် ရှိမရှိ)
//  တစ်ခုချင်းစီကို **မ ခေါ်မီ စစ်ထားရမည်** — မဟုတ်လျှင် အသုံးပြုသူသည် ရိုးရိုး cmd error ကို
//  မြင်ရပြီး ဘာလုပ်ရမည် မ သိဘဲ ရပ်နေမည် (drive-by fix: 2026-10-08)။
// ============================================================
describe('🧯 .bat — ပြင်ပ command များကို မ ခေါ်မီ စစ်ရမည် (raw cmd error မ ပေါ်ရ)', () => {
  const read = (f) => fs.readFileSync(path.join(DEPLOY_DIR, f), 'utf8');
  const CASES = [
    ['deploy-zcom.bat', 'deploy-zcom.py'],
    ['update-zcom.bat', 'update-zcom.py'],
    ['rollback-zcom.bat', 'rollback-zcom.py'],
  ];

  for (const [bat, driver] of CASES) {
    it(`${bat} — driver ဖိုင် (${driver}) ရှိမရှိ မ ခေါ်မီ စစ်သည်`, () => {
      const src = read(bat);
      const guard = src.indexOf('if not exist "deploy\\' + driver + '"');
      const call = src.indexOf('python deploy\\' + driver);
      assert.ok(call >= 0, `${bat} — python ${driver} ကို မ ခေါ်ပါ (script ပျက်နေသည်)`);
      assert.ok(guard >= 0, `${bat} — driver ဖိုင် ရှိမရှိ စစ်ခြင်း မ ရှိပါ (ဖိုင် မ ရှိလျှင် python က ရှုပ်ထွေးသည့် error ပြမည်)`);
      assert.ok(guard < call, `${bat} — driver စစ်ချက်သည် ခေါ်ဆိုမှု အထက် ရှိရမည်`);
    });

    it(`${bat} — python မရှိလျှင် ရိုးရိုး cmd error မ ပြရ (where python guard)`, () => {
      const src = read(bat);
      const guard = src.indexOf('where python >nul 2>&1');
      const call = src.indexOf('python deploy\\' + driver);
      assert.ok(guard >= 0, `${bat} — "where python >nul 2>&1" မ ရှိပါ (Python မ ရှိလျှင် "'python' is not recognized…" ပေါ်မည်)`);
      assert.ok(guard < call, `${bat} — python ကို မ ခေါ်မီ စစ်ခြင်း မ ရှိပါ`);
      assert.match(src, /\[FAIL\] Python not found/, `${bat} — Python မ ရှိလျှင် ရှင်းလင်းသည့် စာသား မ ပြပါ`);
    });

    it(`${bat} — powershell မရှိလျှင် ရိုးရိုး cmd error မ ပြရ (guard + set /p fallback)`, () => {
      const src = read(bat);
      const guard = src.indexOf('where powershell >nul 2>&1');
      const use = src.indexOf('powershell -NoProfile');
      assert.ok(use >= 0, `${bat} — powershell ကို password prompt တွင် သုံးထားသည်`);
      assert.ok(guard >= 0, `${bat} — "where powershell >nul 2>&1" မ ရှိပါ (PowerShell မ ရှိလျှင် "'powershell' is not recognized…" ပေါ်မည်)`);
      assert.ok(guard < use, `${bat} — powershell ကို မ ခေါ်မီ စစ်ခြင်း မ ရှိပါ`);
      assert.match(src, /:password_plain/, `${bat} — PowerShell မ ရှိသည့် အခါအတွက် လမ်း (:password_plain) မ ရှိပါ`);
      assert.match(src, /set \/p "RE_ROOT_PASSWORD=Root password: "/, `${bat} — အကာအကွယ် လမ်းတွင် password ဖတ်ရန် set /p မ ရှိပါ`);
    });
  }

  it('deploy/*.bat အားလုံး — `python` ကို အကာအကွယ်မရှိဘဲ မ ခေါ်ရ', () => {
    for (const bat of BATS) {
      const src = read(bat);
      const call = src.indexOf('python deploy\\');
      if (call < 0) continue; // driver မ ခေါ်သည့် .bat (ရှိလျှင်)
      assert.ok(
        src.lastIndexOf('where python >nul 2>&1', call) >= 0,
        `${bat} — python ကို မစစ်ဘဲ ခေါ်နေသည် — raw cmd error ပြနိုင်သည်`
      );
    }
  });

  it('provision-zcom.bat — driver ဖိုင် ရှိမရှိ စစ်ပြီး `provision` driver ကို ခေါ်သည် (အသစ်)', () => {
    const src = read('provision-zcom.bat');
    assert.ok(
      src.indexOf('if not exist "deploy\\provision-zcom.py"') >= 0,
      'provision-zcom.bat — driver ဖိုင် ရှိမရှိ စစ်ခြင်း မ ရှိပါ'
    );
    assert.ok(
      src.indexOf('python deploy\\provision-zcom.py') >= 0,
      'provision-zcom.bat — provision-zcom.py ကို မ ခေါ်ပါ'
    );
    // `--force` / `--domain` ကဲ့သို့ flag များကို လက်ခံနိုင်ရ (re-run / repair)
    assert.match(src, /%\*/, 'provision-zcom.bat — %* (ဖြည့်စွက် flag) ကို မ လွှဲပါ — repair run မ ရနိုင်');
  });
});

// ============================================================
//  🍃 ဗလာ server provision + 🔁 update တိုင်း restart (2026-10-20)
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် — server အသစ် (app လုံးဝ မရှိ) တွင် deploy-zcom.bat က server ၏ git history
//  ကို လိုသဖြင့် မ ရခဲ့။ ပြီးတော့ update.sh က `pm2 restart` ကို မျက်ကန်းခေါ်သဖြင့်
//  process မရှိချိန် / restart ကျချိန်တွင် `set -e` က deploy တစ်ခုလုံးကို abort လုပ်ပြီး
//  site က ဟောင်းကုဒ်ဖြင့် ကျန်ခဲ့သည် (အသုံးပြုသူက "update မဖြစ်" ဟု ခံစားရသည်)။
//  ဒီ guard က ထို အခြေအနေ ၂ မျိုး ပြန် မဖြစ်စေရန် စစ်သည်။
// ============================================================
describe('🍃 provision-zcom.py — ဗလာ server ကို password တစ်ခုတည်းဖြင့် တင်နိုင်ရမည်', () => {
  const src = fs.readFileSync(path.join(DEPLOY_DIR, 'provision-zcom.py'), 'utf8');

  it('setup.sh + install-chrome-deps.sh ကို server သို့ တင်ရမည်', () => {
    const m = /SERVER_SCRIPTS\s*=\s*\(([^)]*)\)/.exec(src);
    assert.ok(m, 'provision-zcom.py တွင် SERVER_SCRIPTS tuple မ တွေ့ပါ');
    const listed = m[1].split(',').map((s) => s.trim().replace(/["']/g, '')).filter(Boolean);
    for (const name of ['setup.sh', 'install-chrome-deps.sh']) {
      assert.ok(
        listed.includes(name),
        `provision-zcom.py ၏ SERVER_SCRIPTS တွင် ${name} မ ပါပါ — setup.sh ကို run လို့ မ ရနိုင်`
      );
    }
  });

  it('local folder မှ full bundle ဆောက်ပြီး --bundle ဖြင့် setup.sh ကို ခေါ်ရမည်', () => {
    assert.ok(funcBody(src, 'build_full_bundle'), 'build_full_bundle() မ တွေ့ပါ — local history မရှိလျှင် bundle မ ဆောက်နိုင်');
    const body = funcBody(src, 'build_full_bundle');
    assert.match(body, /bundle", "create"|\["bundle", "create"/, 'build_full_bundle() က git bundle create မ ခေါ်ပါ');
    assert.match(src, /--bundle \{?REMOTE_BUNDLE\}?|--bundle \$?\{?REMOTE_BUNDLE/, 'setup.sh ကို --bundle ဖြင့် မ ခေါ်ပါ — server က GitHub မှ ဆွဲရန် ကြိုးစားမည်');
  });

  it('provision driver က DB password ကို မ ဖန်တီး/မ ပြရ — setup.sh က server ပေါ်တွင် ကိုင်တွယ်သည်', () => {
    assert.equal(funcBody(src, 'make_password'), '', 'provision-zcom.py — make_password() မ ကျန်ရ');
    assert.doesNotMatch(src, /--db-pass/, 'provision-zcom.py — --db-pass option မ ပါရ');
    assert.doesNotMatch(src, /db_pass_fresh|\{db_pass\}/, 'provision-zcom.py — DB password ကို မ print ရ');
    assert.match(src, /systemctl is-active re-app@3001/, 'provision-zcom.py — systemd re-app@3001 verify မ ရှိပါ');
  });

  it('shell script များကို LF ဖြင့် တင်ရမည် (CRLF → bash ကျ)', () => {
    const body = funcBody(src, 'sftp_put_text');
    assert.ok(body, 'provision-zcom.py တွင် sftp_put_text() မ တွေ့ပါ');
    assert.match(body, /replace\(\s*b?["']\\r\\n["']/, 'sftp_put_text() က CRLF → LF normalize မ လုပ်ပါ');
  });

  it('app ရှိပြီး အတက်နေလျှင် ဘာမှ မ လုပ်ဘဲ update/rollback လမ်း ပြရမည်', () => {
    assert.match(src, /already and app_up/, 'app ရှိပြီးသား စစ်ချက် မ ရှိပါ — ရှိပြီးသား server ကို ထပ် install လုပ်နိုင်သည်');
    assert.match(src, /update-zcom\.bat/, 'app ရှိပြီးသားဖြစ်လျှင် update-zcom.bat ကို မ ညွှန်ပါ');
  });
});

describe('🍃 setup.sh — လက်ဖြင့် ရိုက်ထည့်ရသည့် အရာ လုံးဝ မ ကျန်ရ', () => {
  const read = (f) => fs.readFileSync(path.join(DEPLOY_DIR, f), 'utf8');
  const setup = read('setup.sh');

  it('DB password ကို hard-code မ ထားရ (random ဖန်တီးရမည်)', () => {
    assert.equal(
      /DB_PASS="UMTK@/.test(setup),
      false,
      'setup.sh တွင် DB password hard-code ကျန်နေသည် — repo ဖတ်နိုင်သူ တိုင်း DB ဝင်နိုင်မည်'
    );
    assert.match(setup, /DB_PASS_GENERATED=0[\s\S]{0,400}\/dev\/urandom/, 'setup.sh — random DB password ဖန်တီးခြင်း မ ရှိပါ');
    // `tr | head -c` သည် pipefail အောက်တွင် SIGPIPE (141) ဖြင့် သေပြီး install ကို ရပ်စေသည်
    assert.equal(
      /tr -dc[\s\S]{0,60}\|\s*head -c/.test(setup),
      false,
      'setup.sh — `tr | head -c` သည် pipefail (set -o pipefail) အောက်တွင် 141 ဖြင့် ကျသည် — install ရပ်မည်'
    );
  });

  it('JWT_SECRET ကို မရှိ/အားနည်းလျှင် အလိုအလျောက် ဖန်တီးရမည်', () => {
    assert.match(setup, /upsert_env JWT_SECRET/, 'setup.sh — JWT_SECRET ကို မ ဖန်တီးပါ → fresh install တွင် server မ တက် (requireStrongSecret)');
    assert.match(setup, /_jwt_secret/, 'setup.sh — ရှိပြီးသား JWT_SECRET ကို စစ်ခြင်း မ ရှိပါ (rotate လိုက်လျှင် session အားလုံး ပျက်မည်)');
  });

  it('repo-root npm install ပါရမည် (shared/ zod)', () => {
    assert.match(
      setup,
      /cd "\$APP_DIR"\nnpm install[\s\S]{0,200}cd "\$APP_DIR\/server"/,
      'setup.sh — repo-root npm install မ ရှိပါ → shared/schemas.js ၏ zod မ တွေ့ဘဲ client build ကျမည်'
    );
  });

  it('systemd re-app@3001 ကို enable/restart လုပ်ပြီး health စစ်ရမည်', () => {
    assert.match(setup, /systemctl enable --now re-app@3001/, 'setup.sh — systemd re-app@3001 enable မ ရှိပါ');
    assert.match(setup, /\/api\/health/, 'setup.sh — app health check မ ရှိပါ (app မ တက်လျှင် အောင်မြင်သည်ဟု ထင်ရမည်)');
    assert.match(setup, /APP_HEALTHY/, 'setup.sh — health မရလျှင် exit 1 ပြုလုပ်သည့် လမ်း မ ရှိပါ');
  });

  it('git ကို system package ထဲ ထည့်ရမည် (bundle မှ clone ရန်)', () => {
    assert.match(setup, /apt-get install -y --no-install-recommends[^\n]*\bgit\b/, 'setup.sh — git မ ပါပါ → fresh Ubuntu တွင် clone/bundle ကျမည်');
  });

  it('setup.sh ကို upload မလိုဘဲ --bundle ဖြင့် clone နိုင်ရမည်', () => {
    assert.match(setup, /--bundle\)/, 'setup.sh — --bundle option မ ရှိပါ (provision က GitHub မလိုဘဲ တင်ရန် လိုသည်)');
    assert.match(setup, /git clone "\$BUNDLE_FILE"/, 'setup.sh — bundle မှ clone ခြင်း မ ရှိပါ');
  });
});

describe('🔁 update.sh — restart ကို အာမခံပြီး health မရလျှင် ကျရမည်', () => {
  const src = fs.readFileSync(path.join(DEPLOY_DIR, 'update.sh'), 'utf8');

  // systemd သည် တစ်ခုတည်းသော process manager — instance unit re-app@3001 ကိုသာ သုံးရမည်။
  it('systemd instance unit ရှိ/မရှိ စစ်ပြီး restart လုပ်ရမည်', () => {
    assert.doesNotMatch(src, /pm2/i, 'update.sh — PM2 မ သုံးရ');
    assert.match(src, /systemctl cat "\$PRIMARY_UNIT"/, 'update.sh — unit ရှိ/မရှိ စစ်ခြင်း မ ရှိပါ');
    assert.match(src, /systemctl restart "\$unit"/, 'update.sh — systemd restart မ ရှိပါ');
  });

  it('/api/health ကို စောင့်စစ်ပြီး မရလျှင် exit 1 ဖြစ်ရမည်', () => {
    assert.match(src, /\/api\/health/, 'update.sh — restart ပြီးနောက် health check မ ရှိပါ (process က ချက်ချင်း သေနိုင်သည်)');
    assert.match(src, /HEALTH_OK/, 'update.sh — health မရလျှင် ကျမှန်း ပြသည့် လမ်း မ ရှိပါ');
    assert.match(src, /journalctl -u "\$PRIMARY_UNIT" -n/, 'update.sh — ကျလျှင် journalctl log ကို မ ပြပါ (အကြောင်းရင်း မ သိနိုင်');
  });
});

// ============================================================
//  🗄 Deploy အလိုအလျောက် migration (2026-11-13)
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည် — `users.otp_attempts` column ကို schema.sql + migration 040 တွင် ထည့်ခဲ့သော်လည်း
//  deploy က `npm run setup` (src/setup.js) ကိုသာ run သဖြင့် လက်ရှိ production DB သို့ မ ရောက်ခဲ့ပါ။
//  ကုဒ်အသစ်က ထို column ကို ရေးလျှင် OTP ပို့ချိန် 500 ဖြစ်နိုင်သည် (ကိုယ်တိုင် ALTER လုပ်ရခဲ့သည်)။
//  → update.sh က restart မတိုင်မီ `npm run migrate` run ရမည် · deploy-zcom.py က pending စစ်ရမည်။
// ============================================================
describe('🗄 deploy — migration အလိုအလျောက် run ရမည် (column အသစ် DB သို့ ရောက်ရန်)', () => {
  const read = (f) => fs.readFileSync(path.join(DEPLOY_DIR, f), 'utf8');

  it('update.sh — server dir တွင် restart မတိုင်မီ `npm run migrate` run ရမည်', () => {
    const sh = read('update.sh');
    const m = /cd "\$APP_DIR\/server"\s*\nnpm run migrate/.exec(sh);
    assert.ok(m, 'update.sh တွင် `cd "$APP_DIR/server"` ပြီး `npm run migrate` မ တွေ့ပါ — ' +
      'schema.sql column အသစ်များ လက်ရှိ DB သို့ မ ရောက်ဘဲ ကုဒ်အသစ်က 500 ဖြစ်နိုင်သည်');
    const migrateAt = sh.search(/npm run migrate/);
    const restartAt = sh.search(/==> \d+\/\d+ restart app/);
    assert.ok(restartAt > 0, 'update.sh တွင် restart အဆင့် မ တွေ့ပါ');
    assert.ok(migrateAt < restartAt,
      'migration သည် restart ပြီးမှ ဖြစ်နေသည် — ကုဒ်အသစ် စတင်ချိန်တွင် column အသစ် မ ရှိသေးသဖြင့် 500 ဖြစ်မည်');
  });

  it('update.sh — migration ကျလျှင် restart မ လုပ်ရ (set -e · fail-closed)', () => {
    const sh = read('update.sh');
    assert.match(sh, /^set -e/m, 'update.sh တွင် `set -e` မ ပါ — migration ကျလျှင်လည် ဆက် run ၍ ' +
      'ကုဒ်အသစ်ကို DB အဟောင်းနှင့် တွဲမိနိုင်သည်');
  });

  it('deploy-zcom.py — deploy ပြီးနောက် migrate:status စစ်၍ pending ရှိလျှင် ကျရှုံးရမည်', () => {
    const src = read('deploy-zcom.py');
    assert.match(src, /migrate:status/, 'deploy-zcom.py တွင် `migrate:status` စစ်ဆေးချက် မ ပါပါ');
    assert.match(src, /0 pending/, 'pending ကျန်နေလျှင် ကျရှုံးစေသည့် စစ်ဆေးချက် (`0 pending`) မ ပါပါ');
  });
});
