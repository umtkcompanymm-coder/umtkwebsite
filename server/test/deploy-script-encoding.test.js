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
