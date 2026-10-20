#!/usr/bin/env node
// ============================================================
//  🧾 Change-record guard — "ပြင်တိုင်း မှတ်တမ်း" ကို လူက ထပ်ပြောစရာ မလိုအောင် စက်က စစ်သည်
// ------------------------------------------------------------
//  ဘာကာလဲ — `docs/CODE-CHANGELOG.md` သည် ကုဒ်/ဒေတာ ပြင်ဆင်မှုမှတ်တမ်း ဖြစ်သည် (စည်းမျဉ်း: AGENTS.md §1①)။
//  စည်းမျဉ်းကို လူသာ သိထားလျှင် မေ့လွယ်သည် — ဤ script က commit range တစ်ခုအတွင်း
//   ① `client/src` · `server/src` · `shared/` ကို ပြင်ပြီး မှတ်တမ်း မပြင်လျှင် ကျသည်
//   ② migration အသစ် (`server/src/migrations/<name>/`) ပါလျှင် `<name>` ကို မှတ်တမ်း §4 တွင်
//      အမည်ဖြင့် ရေးရမည် (ဒေတာ ပြောင်းလဲမှု မှတ်တမ်း မကျန်စေရ)
//
//  သုံးပုံ —
//    · CI   : `node scripts/check-code-changelog.mjs --base=<sha>`   (range = base...HEAD)
//    · Local: `node scripts/check-code-changelog.mjs --worktree`     (commit မလုပ်ရသေးသည့် အလုပ်ကို စစ်)
//    · `--warn` — မကျစေဘဲ အစီရင်ခံသာ (ရှာဖွေ/စမ်းသပ်ရန်)
//
//  မှတ်တမ်း မလိုသည့် အလုပ် (စာတမ်း/typo/format) ဖြစ်လျှင် commit message ထဲ `[skip-changelog]` ထည့်ပါ။
// ============================================================
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const ARGS = process.argv.slice(2);
const has = (name) => ARGS.includes(`--${name}`);
const value = (name) => {
  const hit = ARGS.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
};

const WARN = has('warn');
const WORKTREE = has('worktree');
const CHANGELOG = 'docs/CODE-CHANGELOG.md';
/** ဤ အမြစ်များအောက် ဖိုင် ပြင်လျှင် မှတ်တမ်း entry လိုသည် */
const CODE_PREFIXES = ['client/src/', 'server/src/', 'shared/'];
const MIGRATION_RE = /^server\/src\/migrations\/([^/]+)\//;
const SKIP_TOKEN = '[skip-changelog]';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const gitOk = (ref) => {
  try {
    execFileSync('git', ['cat-file', '-e', `${ref}^{commit}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

/** စစ်ရန် ဖိုင် စာရင်း + commit message များ ကို ရှာသည် */
function collect() {
  if (WORKTREE) {
    // commit မလုပ်ရသေး — tracked modified + untracked (gitignore မပါ)
    // ⚠️ ဤနေရာတွင် `git()` helper ကို **မသုံးရ** — helper သည် output တစ်ခုလုံးကို `.trim()`
    // လုပ်သည်။ `--porcelain` ၏ unstaged-modification လိုင်းသည် `" M path"` (leading space)
    // ဖြစ်သဖြင့် ထို trim သည် ပထမဆုံးလိုင်း၏ ပထမစာလုံးကို ဖြတ်ပစ်သည် —
    // `docs/CODE-CHANGELOG.md` → `ocs/CODE-CHANGELOG.md` ဖြစ်ကာ
    // `files.includes(CHANGELOG)` မှား၍ **မှတ်တမ်း ရေးထားပါလျက် false FAIL** ကျခဲ့သည်
    // (`docs/` သည် `client/` နှင့် `server/` အကြား alphabet ဖြစ်သဖြင့် client ဖိုင်ပါသော
    //  အလုပ်များတွင် မပေါ်ဘဲ `docs/` + `server/` ဖိုင် သီးသန့်တွင်သာ ပေါ်သည်)။
    const out = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
    const files = out
      .split('\n')
      .filter(Boolean)
      // `XY path` (rename ဖြစ်လျှင် `old -> new` — အသစ်ကိုသာ ယူ)
      .map((line) => line.slice(3).trim().split(' -> ').pop())
      .map((f) => f.replace(/^"|"$/g, ''));
    return { files, messages: '', range: 'worktree (commit မလုပ်ရသေး)', ok: true };
  }
  const requested = value('base') || process.env.CHANGELOG_BASE || 'HEAD~1';
  // branch အသစ် ဖြစ်လျှင် GitHub က before = 0000000… ပေးသည် (ထို sha မရှိ)
  const zero = /^0+$/.test(requested);
  let base = requested;
  if (zero || !gitOk(base)) {
    // branch အသစ် (before = 0000…) သို့ shallow clone — HEAD~1 သို့ ကျ
    if (gitOk('HEAD~1')) {
      base = 'HEAD~1';
      console.log(`ℹ️  base "${requested}" မရနိုင် — HEAD~1 ဖြင့် စစ်သည်`);
    } else {
      console.log(`ℹ️  base "${requested}" မရနိုင် · HEAD~1 လည်း မရ — စစ်လို့မရဘဲ ကျော်သွားသည်`);
      return { files: [], messages: '', range: null, ok: true };
    }
  }
  const range = `${base}...HEAD`;
  const files = git('diff', '--name-only', range).split('\n').filter(Boolean);
  const messages = git('log', '--format=%B', range);
  return { files, messages, range, ok: true, base };
}

const { files, messages, range } = collect();

if (!range) process.exit(0);

const codeFiles = files.filter((f) => CODE_PREFIXES.some((p) => f.startsWith(p)));
const changelogTouched = files.includes(CHANGELOG);
const migrations = [...new Set(files.map((f) => f.match(MIGRATION_RE)?.[1]).filter(Boolean))];
const skipped = messages.includes(SKIP_TOKEN);

console.log(`🧾 မှတ်တမ်း စစ်ဆေးချက် — ${WORKTREE ? range : `range ${range}`}`);
console.log(`   ပြင်သည့် ဖိုင် ${files.length} · ကုဒ်ဖိုင် ${codeFiles.length} · မှတ်တမ်း ${changelogTouched ? 'ပြင်ထားသည် ✓' : 'မပြင်ရသေး ✗'}`);

const problems = [];

if (codeFiles.length && !changelogTouched && !skipped) {
  problems.push(
    `${CHANGELOG} တွင် entry အသစ် ထည့်ရမည် (ကုဒ် ${codeFiles.length} ဖိုင် ပြင်ထားသည်)။\n`
    + `   ထည့်ရန် — §2 (session) သို့ §3 (commit) ဇယားထဲ အောက်ပါ ကော်လံ ၅ ခုဖြင့် လိုင်းတစ်ကြောင်း:\n`
    + '   | ရက်စွဲ/commit | ဖိုင် | ဘာပြင်တယ် | ဒေတာ/API ထိမှု | မိတ္တူ sync + စစ်ဆေးချက် |\n'
    + `   ပြင်သည့် ကုဒ်ဖိုင်များ (${Math.min(codeFiles.length, 10)} ခု ပြသည်):\n     `
    + codeFiles.slice(0, 10).join('\n     ')
    + (codeFiles.length > 10 ? `\n     … စုစုပေါင်း ${codeFiles.length}` : '')
    + `\n   (မှတ်တမ်း မလိုသည့် အလုပ်ဖြစ်လျှင် commit message ထဲ ${SKIP_TOKEN} ထည့်ပါ)`,
  );
}

if (migrations.length) {
  const doc = fs.existsSync(CHANGELOG) ? fs.readFileSync(CHANGELOG, 'utf8') : '';
  const unnamed = migrations.filter((m) => !doc.includes(m));
  if (unnamed.length) {
    problems.push(
      `migration အသစ် ${unnamed.join(', ')} ကို ${CHANGELOG} §4 (migration ↔ ဒေတာ ဇယား) တွင် အမည်ဖြင့် ရေးရမည် —\n`
      + '   migration သည် ဒေတာ (DB schema) ကို ပြောင်းသဖြင့် မှတ်တမ်းထဲ မကျန်ရ။',
    );
  }
}

if (problems.length) {
  const head = WARN ? '⚠️ မှတ်တမ်း စစ်ဆေးချက် (warn မုဒ် — CI မကျစေရ)' : '⛔ မှတ်တမ်း စစ်ဆေးချက် မအောင်';
  console.error(`\n${head}\n\n${problems.map((p, i) => `${i + 1}) ${p}`).join('\n\n')}`);
  process.exit(WARN ? 0 : 1);
}

console.log('   ✅ မှတ်တမ်း စစ်ဆေးချက် အောင် (ကုဒ်/ဒေတာ ပြောင်းလဲမှုများ မှတ်တမ်းထဲ ပါသည်)');
