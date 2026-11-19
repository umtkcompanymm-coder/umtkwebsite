#!/usr/bin/env node
// ============================================================
//  🧱 Import boundary guard — တစ်လွှာ (layer) တစ်ခု ပြင်လျှင် အခြား လွှာထဲ
//     တိတ်ဆိတ်စွာ မဝင်နိုင်ရ (no silent cross-layer breakage)
// ------------------------------------------------------------
//  ဘာကာလဲ — ကုဒ် တစ်ခု ပြင်တိုင်း အခြား ကုဒ် ထိခိုက်ခြင်း ကို လုံးဝ ရပ်တန့်လို့
//  မရနိုင်ပါ (contract များဖြင့် ချိတ်ထားသည်)။ ရပ်တန့်နိုင်သည်က — **မမြင်ဘဲ** ကျိုးကျခြင်း
//  ဖြစ်သည်။ ဤ guard က ထို အမျိုးအစားကို ဖမ်းသည် — ဥပမာ `client/src/lib/plots.js`
//  (pure · test လွယ် · DOM မပါ) က UI component တစ်ခုကို import လိုက်လျှင် မြေပုံ logic
//  တစ်ခုလုံး node/jsdom မလိုဘဲ စမ်းလို့ မရတော့ဘဲ (44 test ကျိုး) အမှားက 'တစ်နေရာ' မှ
//  မဟုတ်ဘဲ **အားလုံး** ကို ပျံ့သည်။
//
//  အသုံးပြုပုံ —
//    node scripts/check-import-boundaries.mjs            # စစ်ပြီး ကျလျှင် exit 1
//    node scripts/check-import-boundaries.mjs --list     # စည်းမျဉ်း စာရင်း သာ ပြ
//    node scripts/check-import-boundaries.mjs --json      # machine-readable
//
//  ⚠️ စည်းမျဉ်း အသစ် ထည့်သည့်အခါ **လက်ရှိ ကုဒ် ကျော်လွန်မလား** အရင် စစ်ပါ —
//  မဟုတ်လျှင် ဤ guard ကိုယ်တိုင် အလွတ် pass ဖြစ်စေသည့် ဆန့်ကျင်ဘက် အခြေအနေ ဖြစ်လာသည်။
//  (guard ကိုယ်တိုင် အလုပ်လုပ်ကြောင်း guard test က စစ်သည် — `--self-test`)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIR = /(^|\/)(node_modules|dist|build|\.git|uploads)(\/|$)/;
const CODE_RE = /\.(js|jsx|mjs|cjs)$/;
// Test များသည် ရည်ရွယ်ချက်ရှိရှိ လွှာ ဖြတ်ခွင့် ရသည် (fixture · real API · guard စသည်)
const TEST_RE = /(^|\/)(test|tests|__tests__)(\/|$)|\.test\.(js|jsx|mjs)$/;

/**
 * စည်းမျဉ်း တစ်ခု —
 *   applies(f)  — ဤ စည်းမျဉ်း သက်ရောက်သည့် ဖိုင် (repo-relative, `/` ဖြင့်)
 *   denyRel     — ဖိုင် လမ်းကြောင်း (resolve ပြီး) ခေါ်ခွင့် မရသည့် regex များ
 *   denyBare    — ခေါ်ခွင့် မရသည့် package/module အမည် တိုက်ရိုက် (express · leaflet …)
 */
/**
 * ⚠️ ချွင်းချက် (allowlist) — ရှိပြီးသား ကုဒ်တွင် တကယ် လိုအပ်သဖြင့် ရည်ရွယ်ချက်ရှိရှိ
 * ခွင့်ပြုထားသည့် ဖိုင်များသာ။ **အသစ် ထပ်ထည့်လျှင် ဤနေရာတွင် အကြောင်းရင်း ရေးရမည်** —
 * မဟုတ်လျှင် guard က ကျသည် (ဆိုလိုသည်မှာ ချိတ်ဆက်မှု အသစ် တစ်ခု တိတ်ဆိတ်စွာ
 * မဖြစ်စေရ — ရည်ရွယ်ချက်ရှိရှိ ကြေညာရမည်)။
 */
export const LIB_UI_EXCEPTIONS = [
  'client/src/lib/routePrefetch.js',   // 🚀 route chunk prefetch — component များကို တမင် import သည် (ရည်ရွယ်ချက်)
  'client/src/lib/mapMarkers.jsx',     // 🗺 Leaflet marker/JSX builder — DOM လိုအပ်သဖြင့် .jsx
  'client/src/lib/locationNames.js',   // 📍 တည်နေရာ အမည် ဘာသာပြန် + api fetch
  'client/src/lib/resumableImport.js', // 📡 upload session — api လိုအပ်သည်
];

/**
 * ⚠️ server/src/lib → middleware အတွက် **ကျဉ်းမြောင်းသည့်** ခွင့်ပြုစာရင်း —
 * ဖိုင် တစ်ခုလုံး မဟုတ်ဘဲ **specifier တစ်ခုချင်း** သာ ခွင့်ပြုသည်။ ထို import သည်
 * express handler (req/res/next) မဟုတ်ဘဲ တန်ဖိုး (const/getter) သက်သက် ဖြစ်ရမည် —
 * မဟုတ်လျှင် app မဖွင့်ဘဲ unit-test လုပ်လို့ မရသည့် အခြေအနေ ပြန်ရောက်သည်။
 * (ဤစာရင်းထဲက ဖိုင်၏ **အခြား** middleware import အားလုံး ကျဆဲ ဖြစ်သည်။)
 */
export const SERVER_LIB_IMPORTS = {
  // UPLOAD_DIR = path const တစ်ခုသာ — multer instance (`upload`) ကို မမှီပါ
  'server/src/lib/images.js': ['../middleware/upload.js'],
  'server/src/lib/sampleMedia.js': ['../middleware/upload.js'],
  // UPLOAD_DIR = path const တစ်ခုသာ — ဖျက်ခြင်း အတွက် media ဖိုင် လမ်းကြောင်း ဆောက်ရန်
  'server/src/lib/propertyDeletion.js': ['../middleware/upload.js'],
  // getSecret() = env getter — requireAuth handler ကို မမှီပါ
  'server/src/lib/signedUrls.js': ['../middleware/auth.js'],
};

export const RULES = [
  {
    id: 'client-lib-is-bottom-layer',
    why: 'client/src/lib သည် UI နှင့် ခွဲထားသည့် အလွှာစုံ — မရှိလျှင် lib ကို node/jsdom မလိုဘဲ စမ်း၍ မရတော့ပါ (ချွင်းချက် ၄ ဖိုင် — LIB_UI_EXCEPTIONS)',
    applies: (f) => f.startsWith('client/src/lib/') && !LIB_UI_EXCEPTIONS.includes(f),
    denyRel: [
      /^client\/src\/components\//,
      /^client\/src\/pages\//,
      /^client\/src\/context\//,
      /^client\/src\/api\.js$/,
    ],
    denyBare: [],
  },
  {
    id: 'client-components-not-pages',
    why: 'reusable component သည် page တစ်ခုကို မီခွင့် မရ — မဟုတ်လျှင် ပြန်လှည့် (circular) ဖြစ်ပြီး test တွင် route တစ်ခုလုံး လိုလာသည်',
    applies: (f) => f.startsWith('client/src/components/'),
    denyRel: [/^client\/src\/pages\//],
    denyBare: [],
  },
  {
    id: 'client-never-server',
    why: 'client bundle ထဲ server code မရောက်ရ (secret · Node API ပါလာနိုင်)',
    applies: (f) => f.startsWith('client/'),
    denyRel: [/^server\//, /^shared\/.*\.server\./],
    denyBare: [],
  },
  {
    id: 'server-never-client',
    why: 'server သည် browser code ကို မမှီရ (build/bundle လမ်းကြောင်း မရှိ · deploy တွင် ကျိုးကျမည်)',
    applies: (f) => f.startsWith('server/'),
    denyRel: [/^client\//],
    denyBare: [],
  },
  {
    id: 'server-lib-pure',
    why: 'server/src/lib သည် pure helper အလွှာ — express/routes/middleware မှီလျှင် app မဖွင့်ဘဲ unit-test လုပ်လို့ မရတော့ပါ (တန်ဖိုး သက်သက် ခွင့်ပြုသည့် specifier — SERVER_LIB_IMPORTS)',
    applies: (f) => f.startsWith('server/src/lib/'),
    denyRel: [/^server\/src\/routes\//, /^server\/src\/middleware\//, /^server\/src\/index\.js$/],
    denyBare: [],
    allow: SERVER_LIB_IMPORTS,
  },
  {
    id: 'shared-is-neutral',
    why: 'shared/ ကို နှစ်ဖက်လုံး သုံးသဖြင့် ဘက်တစ်ဘက် code မှီလျှင် တစ်ဖက် ကျိုးသည်',
    applies: (f) => f.startsWith('shared/'),
    denyRel: [/^client\//, /^server\//],
    denyBare: [],
  },
];

// எல்லா code ဖိုင်ကို ရှာ (repo root မှ · SKIP_DIR ဖယ်)
function listCodeFiles() {
  const out = [];
  const walk = (dir, prefix) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (SKIP_DIR.test(rel)) continue;
      if (e.isDirectory()) { walk(path.join(dir, e.name), rel); continue; }
      if (CODE_RE.test(e.name)) out.push(rel);
    }
  };
  for (const top of ['client', 'server', 'shared']) {
    const abs = path.join(ROOT, top);
    if (fs.existsSync(abs)) walk(abs, top);
  }
  return out.sort();
}

// import ခေါ်သည့် အရာများ — `import x from 'm'` · `import 'm'` · `require('m')` · `import('m')`
function importSpecifiers(src) {
  const out = [];
  const re = /(?:^|[^\w$])(?:import\s+(?:[\s\S]*?\sfrom\s+)?|require\s*\(\s*|import\s*\(\s*)['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(src)) !== null) out.push({ spec: m[1], at: m.index });
  return out;
}

/** relative specifier ကို repo-relative path အဖြစ် ပြောင်း (extension မလိုအပ်) */
function resolveRel(fromRel, spec) {
  const base = path.posix.dirname(fromRel);
  const joined = path.posix.normalize(path.posix.join(base, spec));
  return joined.replace(/^\.\//, '');
}

export function findViolations({ files, readFile } = {}) {
  const list = files || listCodeFiles();
  const read = readFile || ((rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  const hits = [];
  for (const rel of list) {
    if (TEST_RE.test(rel)) continue;
    // ⚠️ `find` မဟုတ် — ဖိုင် တစ်ခု သက်ရောက်သည့် စည်းမျဉ်း **အားလုံး** စစ်ရမည်။
    // (ဥပမာ server/src/lib/x.js သည် server-lib-pure + server-never-client နှစ်ခုလုံး ခံရသည် —
    //  ပထမ စည်းမျဉ်းဖြင့် ရပ်လျှင် နောက်တစ်ခု အလွတ် pass ဖြစ်သွားသည်)
    const rules = RULES.filter((r) => r.applies(rel));
    if (!rules.length) continue;
    let src;
    try { src = read(rel); } catch { continue; }
    for (const { spec } of importSpecifiers(src)) {
      for (const rule of rules) {
        if (rule.allow && rule.allow[rel] && rule.allow[rel].includes(spec)) continue; // ကျဉ်းမြောင်းသည့် ခွင့်ပြုချက်
        if (rule.denyBare.includes(spec)) {
          hits.push({ file: rel, spec, resolved: spec, rule: rule.id, why: rule.why });
          continue;
        }
        if (!spec.startsWith('.')) continue; // package/bare — denyBare ဖြင့်သာ
        const resolved = resolveRel(rel, spec);
        if (rule.denyRel.some((re) => re.test(resolved))) {
          hits.push({ file: rel, spec, resolved, rule: rule.id, why: rule.why });
        }
      }
    }
  }
  return hits;
}

// ---- CLI ----
// ⚠️ test မှ import လုပ်လျှင် (guard test) ဤအပိုင်း မပြေးရ — ပြေးလျှင် process.exit ဖြင့်
// vitest ကိုယ်တိုင် ရပ်သွားမည်
const isMain = !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (!isMain) {
  // import ပြီးသား — findViolations/RULES ကို caller က သုံးမည်
} else {
const args = process.argv.slice(2);
if (args.includes('--list')) {
  for (const r of RULES) console.log(`• ${r.id}\n    ${r.why}`);
  process.exit(0);
}

// guard ကိုယ်တိုင် အလုပ်လုပ်ကြောင်း စမ်း — အတုအယောက် ဖိုင်ဖြင့် ချိုးဖောက်မှု ဖနောင်
if (args.includes('--self-test')) {
  const fake = {
    files: ['client/src/lib/fake.js', 'client/src/components/Fake.jsx', 'server/src/lib/fake.js', 'shared/fake.js'],
    readFile: (rel) => {
      if (rel.startsWith('client/src/lib/')) return "import Thing from '../components/Real.jsx';\n";
      if (rel.startsWith('client/src/components/')) return "import P from '../pages/SomePage.jsx';\n";
      if (rel.startsWith('server/src/lib/')) return "import R from '../routes/real.js';\n";
      return "import C from '../client/src/api.js';\n";
    },
  };
  const hits = findViolations(fake);
  const ids = new Set(hits.map((h) => h.rule));
  const expected = ['client-lib-is-bottom-layer', 'client-components-not-pages', 'server-lib-pure', 'shared-is-neutral'];
  const ok = expected.every((id) => ids.has(id));
  console.log(ok
    ? `✅ self-test — စည်းမျဉ်း ${expected.length} ခုလုံး ချိုးဖောက်မှု ${hits.length} ခုကို ဖမ်းမိသည် (${[...ids].join(' · ')})`
    : `⛔ self-test ကျ — guard သည် တကယ် မစစ်ပါ (မိသည့် စည်းမျဉ်း: ${[...ids].join(' · ') || 'တစ်ခုမှ မမိ'})`);
  process.exit(ok ? 0 : 1);
}

const violations = findViolations();
if (args.includes('--json')) {
  console.log(JSON.stringify({ count: violations.length, violations }, null, 2));
  process.exit(violations.length ? 1 : 0);
}

if (!violations.length) {
  console.log(`🧱 import boundary — ✅ ချိုးဖောက်မှု မရှိ (စည်းမျဉ်း ${RULES.length} ခု · ဖိုင် ${listCodeFiles().length})`);
  process.exit(0);
}
console.error(`🧱 import boundary — ⛔ ချိုးဖောက်မှု ${violations.length} ခု\n`);
for (const v of violations) {
  console.error(`  ⛔ ${v.file}`);
  console.error(`       ↳ import '${v.spec}'  →  ${v.resolved}`);
  console.error(`       ↳ စည်းမျဉ်း ${v.rule}: ${v.why}`);
}
console.error('\n  🔧 ဖြေရှင်းနည်း — မှီချင်သည့် အရာကို လွှာ မှန်ရာသို့ ရွှေ့ပါ (ဥပမာ pure helper → lib/။');
console.error('     သို့) မဖြစ်မနေ လိုလျှင် ဤဖိုင် ထိပ် RULES တွင် စည်းမျဉ်း/ချွင်းချက်ကို ရည်ရွယ်ချက်ရှိရှိ ရေးပါ။');
process.exit(1);
}
