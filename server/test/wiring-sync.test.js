// ============================================================
//  Wiring sync guard — server/src module graph
//
//  (၁) src/**/*.js ဖိုင် တိုင်းသည် တစ်နေရာရာမှ import ဖြစ်ရမည် — မဟုတ်လျှင် dead module
//      (ချွင်းချက် — npm script မှ တိုက်ရိုက် run သော entry point များနှင့် လူက run သော
//       one-off maintenance tool များ — အောက်ပါ ENTRY_POINTS / MANUAL_TOOLS တွင် ရေးထားသည်)
//
//  (၂) src/routes/*.js ဖိုင် တိုင်း index.js မှ import ဖြစ်ရမည် **သာမက** app.use() ဖြင့်
//      mount ဖြစ်ရမည် — route ဖိုင် ရေးထားပြီး mount မလုပ်လျှင် API အားလုံး 404 ဖြစ်သည်
//      (browser/UI test လုပ်မှသာ ပေါ်တတ်သည် — ဤ guard က static ဖြင့် ချက်ချင်း ဖမ်းသည်)။
//
//  (၃) relative import တိုင်း disk ပေါ်တွင် တကယ်ရှိရမည် — ဖိုင် ဖျက်ခြင်း/အမည်ပြောင်းခြင်းက
//      import အချို့ကို ကျိုးကျန်ခဲ့လျှင် (boot crash) static ဖြင့် ဖမ်းသည်။
//
//  Note — client side တွင် တူညီသော guard: client/src/lib/routeCoverage.test.js
//  (page ဖိုင် တိုင်း App.jsx မှ route ဖြစ်ရမည်)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, '../src');
const INDEX_PATH = path.join(SRC, 'index.js');
const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));

// npm script (server/package.json) မှ တိုက်ရိုက် run သော ဖိုင်များ — import ခံရမည် မဟုတ်
// (အောက်တွင် script တွင် တကယ်ပါဝင်ကြောင်း ပြန်စစ်သည် — စာရင်း ဟောင်းမသွားစေရန်)
const ENTRY_POINTS = [
  'index.js',            // npm start  → node src/index.js
  'setup.js',            // npm run setup
  'seed.js',             // npm run seed
  'migrations/cli.js',   // npm run migrate
];

// လူက လိုအပ်လျှင် တစ်ကြိမ်တည်း run သော maintenance script များ — import ခံရမည် မဟုတ်သော်လည်း
// header တွင် အသုံးပြုပုံ (usage) ရေးထားရမည် — မဟုတ်လျှင် ဘယ်သူမှ ရှာမတွေ့တော့ပါ
const MANUAL_TOOLS = ['repair-mojibake.js'];

/**
 * comment များကို ဖယ်ထားသည် — comment ထဲက `import './x.js'` က ရည်ညွှန်းချက် မဖြစ်စေရ။
 * မှတ်ချက် — regex တစ်ခုတည်းဖြစ် `/* … *​/` ကို ဖျက်လျှင် **မဖြစ်ပါ** — `'https://*.tile…'` ထဲက
 * `/*` ကို block comment အစ ထင်ပြီး နောက်မှ အပိတ်ရှာဖျက်လိုက်သဖြင့် code အပိုင်းကြီး ပျောက်သွားသည်)
 * ထို့ကြောင့် line အလိုက်သာ ဖယ်သည်။
 */
function stripComments(source) {
  const out = [];
  let inBlock = false;
  for (const line of source.split('\n')) {
    const t = line.trim();
    if (inBlock) {
      if (t.includes('*/')) inBlock = false;
      continue;
    }
    if (t.startsWith('/*')) {
      if (!t.includes('*/')) inBlock = true;
      continue;
    }
    if (t.startsWith('//') || t.startsWith('*')) continue; // line comment / JSDoc အဆက်
    out.push(line);
  }
  return out.join('\n');
}

/** src အောက်ရှိ .js ဖိုင် အားလုံး (`routes/x.js` ပုံစံ posix path) */
function walkJs(dir = SRC, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkJs(full, out);
    else if (e.name.endsWith('.js')) out.push(path.relative(SRC, full).split(path.sep).join('/'));
  }
  return out;
}

/**
 * ဖိုင်တစ်ခုထဲက import/export/require အားလုံး — { spec, bindings } အဖြစ်
 *   import a, { b as c } from './x.js' · import './x.js' · export { d } from './y.js'
 *   await import('./z.js') · require('./w.js')
 * `bindings` သည် index.js မှာ mount ဖြစ်နေသော variable နာမည် စစ်ရန် လိုသည်
 */
function importsOf(source) {
  const out = [];
  let m;
  const withBindings = /(?:^|[\s;])(?:import|export)\s+([^'";]+?)\s*from\s*(['"])([^'"]+)\2/g;
  while ((m = withBindings.exec(source))) {
    out.push({ spec: m[3], bindings: m[1].match(/[A-Za-z0-9_$]+/g) || [] });
  }
  const bare = /(?:^|[\s;{(])import\s*(['"])([^'"]+)\1/g;
  while ((m = bare.exec(source))) out.push({ spec: m[2], bindings: [] });
  const dynamic = /import\(\s*(['"])([^'"]+)\1\s*\)/g;
  while ((m = dynamic.exec(source))) out.push({ spec: m[2], bindings: [] });
  const required = /require\(\s*(['"])([^'"]+)\1\s*\)/g;
  while ((m = required.exec(source))) out.push({ spec: m[2], bindings: [] });
  return out;
}

/** relative specifier → src အတွင်းရှိ path (posix) */
function resolveInSrc(fromFile, spec) {
  return path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), spec));
}

const FILES = walkJs();
const SOURCES = new Map(FILES.map((f) => [f, stripComments(fs.readFileSync(path.join(SRC, f), 'utf8'))]));

/** target ဖိုင် → ရည်ညွှန်းသည့် ဖိုင် စာရင်း */
const referencedBy = new Map();
/** disk ပေါ်တွင် မရှိသော relative import များ */
const unresolved = [];
for (const f of FILES) {
  for (const { spec } of importsOf(SOURCES.get(f))) {
    if (!spec.startsWith('.')) continue;
    const target = resolveInSrc(f, spec);
    if (target.startsWith('..')) continue; // src အပြင်ဘက် (shared/ shim စသည်) — ကိုယ်ပိုင် module မဟုတ်
    if (!FILES.includes(target)) { unresolved.push({ file: f, spec }); continue; }
    if (!referencedBy.has(target)) referencedBy.set(target, []);
    referencedBy.get(target).push(f);
  }
}

const INDEX_SRC = SOURCES.get('index.js');
const ROUTE_FILES = FILES.filter((f) => f.startsWith('routes/'));

/**
 * `src/` အပြင်ဘက် (`scripts/` · `test/`) မှ ရည်ညွှန်းခံရသည့် module များ။
 * `src` အတွင်း import မဖြစ်သော်လည်း CLI script က သုံးသည့် library များရှိသည် (ဥပမာ
 * `lib/i18nFill.js` ← `scripts/i18n-fill.mjs` + `test/i18n-fill.test.js`) — ၎င်းတို့ကို
 * "dead module" ဟု မှား၍ မှတ်ခြင်း မဖြစ်စေရ။ **တကယ် ရည်ညွှန်းကြောင်း စစ်သည်**
 * (allow-list မဟုတ် — ရည်ညွှန်းချက် ဖျက်ခံရလျှင် ဤစာရင်း မှ ကျပြီး guard က ဖမ်းသည်)။
 */
function referencedOutsideSrc() {
  const refs = new Set();
  for (const dir of ['scripts', 'test']) {
    const root = path.join(__dirname, '..', dir);
    if (!fs.existsSync(root)) continue;
    for (const name of fs.readdirSync(root)) {
      if (!/\.(mjs|js)$/.test(name)) continue;
      const code = stripComments(fs.readFileSync(path.join(root, name), 'utf8'));
      for (const f of FILES) if (code.includes(`src/${f}`)) refs.add(f);
    }
  }
  return refs;
}

describe('wiring sync — server/src module graph', () => {
  it('guard ကိုယ်တိုင် အလုပ်လုပ်နေသည် (walk / regex ပျက်လျှင် အလွတ် pass မဖြစ်စေရ)', () => {
    assert.ok(FILES.length > 50, `src အောက်မှ .js ဖိုင် ရှာမတွေ့သလောက် — guard ပျက်နေသည် (${FILES.length})`);
    assert.ok(referencedBy.size > 50, `ရည်ညွှန်းချက် ရှာမတွေ့သလောက် — guard ပျက်နေသည် (${referencedBy.size})`);
    assert.ok(ROUTE_FILES.length >= 25, `route ဖိုင် ရှာမတွေ့သလောက် — guard ပျက်နေသည် (${ROUTE_FILES.length})`);
  });

  it('entry point စာရင်း ဟောင်းမသွားရ — npm script တွင် တကယ် ပါဝင်ရမည်', () => {
    const scripts = Object.values(PKG.scripts).join('\n');
    for (const entry of ENTRY_POINTS) {
      assert.ok(fs.existsSync(path.join(SRC, entry)), `entry point ဖိုင် မရှိတော့ပါ: src/${entry}`);
      assert.ok(
        scripts.includes(`src/${entry}`),
        `src/${entry} သည် npm script များတွင် မပါတော့ပါ — script ဖျက်ခံရလျှင် entry point စာရင်းမှာလည်း ပြင်ပါ`,
      );
    }
  });

  it('manual tool တိုင်း header တွင် အသုံးပြုပုံ (usage) ရေးထားရမည် — ဘယ်သူမှ ရှာမတွေ့ဘဲ မကျန်စေရ', () => {
    for (const tool of MANUAL_TOOLS) {
      assert.ok(fs.existsSync(path.join(SRC, tool)), `manual tool ဖိုင် မရှိတော့ပါ: src/${tool} — စာရင်းမှ ဖယ်ပါ`);
      // header သည် comment ဖြစ်သဖြင့် (strip ပြီးသား SOURCES မဟုတ်ဘဲ) မူရင်းစာသားကို ဖတ်သည်
      const head = fs
        .readFileSync(path.join(SRC, tool), 'utf8')
        .split('\n')
        .slice(0, 15)
        .join('\n');
      assert.match(head, /(အသုံးပြုပုံ|Usage)/, `src/${tool} တွင် အသုံးပြုပုံ မရေးထား — run ပုံ မသိနိုင်တော့ပါ`);
    }
  });

  it('import ခံရမှုမရှိသော (dead) module မရှိရ — src/scripts/test အားလုံးမှ ရှာသည်', () => {
    const allowed = new Set([...ENTRY_POINTS, ...MANUAL_TOOLS]);
    const outside = referencedOutsideSrc();
    assert.ok(outside.size > 0, 'scripts/test မှ src module ရည်ညွှန်းချက် ရှာမတွေ့ — guard ပျက်နေသည်');
    const dead = FILES.filter((f) => !referencedBy.has(f) && !allowed.has(f) && !outside.has(f));
    assert.deepEqual(
      dead,
      [],
      `တစ်နေရာမှ import မဖြစ်သော module — ဖျက်ပါ (သို့) တကယ် လိုအပ်လျှင် ENTRY_POINTS/MANUAL_TOOLS တွင် အကြောင်းရင်းနှင့်တကွ ထည့်ပါ:\n  ${dead.join('\n  ')}`,
    );
  });

  it('route ဖိုင် တိုင်း index.js မှ import ဖြစ်ပြီး app.use() ဖြင့် mount ဖြစ်ရမည် (404 မဖြစ်စေရ)', () => {
    const mounted = new Set();
    const mountRe = /app\.use\(\s*(['"])([^'"]+)\1\s*,\s*([A-Za-z0-9_$]+)/g;
    let m;
    while ((m = mountRe.exec(INDEX_SRC))) mounted.add(m[3]);

    // 2026-12-02 — route ဖိုင် များကို ဖိုဒါ အဖြစ် ခွဲပြီး (`routes/plots/*` · `routes/ai/*` …) မိခင်
    // router က `router.use(sub)` ဖြင့် တပ်သဖြင့် — index.js မှ တိုက်ရိုက် mount မ ဟုတ်ဘဲ
    // **import ကွင်းဆက်** ဖြင့် ရောက်နိုင်လျှင်လည် mount ဖြစ်သည်ဟု မှတ်သည် (အထပ် ၅ အထိ)။
    // (route 404 မဖြစ်ကြောင်း api-sync.test.js က path အလိုက် သီးခြား စစ်ဆဲဖြစ်သည်။)
    const indexImports = importsOf(INDEX_SRC);
    const reachable = new Set(
      indexImports.filter((i) => i.spec.startsWith('.')).map((i) => resolveInSrc('index.js', i.spec)),
    );
    for (let depth = 0; depth < 5; depth++) {
      let added = false;
      for (const rel of [...reachable]) {
        const full = path.join(SRC, rel);
        if (!fs.existsSync(full)) continue;
        for (const imp of importsOf(fs.readFileSync(full, 'utf8'))) {
          if (!imp.spec.startsWith('.')) continue;
          const target = resolveInSrc(rel, imp.spec);
          if (target && !reachable.has(target)) {
            reachable.add(target);
            added = true;
          }
        }
      }
      if (!added) break;
    }
    const unmounted = ROUTE_FILES.filter((rf) => !reachable.has(rf));
    assert.deepEqual(
      unmounted,
      [],
      `route ဖိုင် ရှိသော်လည်း index.js တွင် mount မဖြစ် — API အားလုံး 404 ဖြစ်မည်:\n  ${unmounted.join('\n  ')}`,
    );
    assert.ok(mounted.size >= 25, `mount ဖြစ်သော router စာရင်း မမှန် (${mounted.size})`);
  });

  it('relative import တိုင်း disk ပေါ်တွင် ရှိရမည် (ဖိုင်ဖျက်ခြင်း/အမည်ပြောင်းခြင်းကြောင့် ကျိုးကျန်ခဲ့သော import မရှိရ)', () => {
    assert.deepEqual(
      unresolved,
      [],
      `မရှိတော့သော ဖိုင်ကို ရည်ညွှန်းနေသည် (boot ပျက်မည်) — import ကို ဖျက်ပါ / path ပြင်ပါ:\n  ${unresolved
        .map((u) => `${u.file} → ${u.spec}`)
        .join('\n  ')}`,
    );
  });
});
