#!/usr/bin/env node
// ============================================================
//  ARCHITECTURE-REVIEW §၁ (coupling/cohesion) + §၂.၁.၃ (collector) — ကိန်း တိုက်စစ် guard
//
//  ဘာကြောင့် လိုသည် — §၁ ၏ ကိန်းဂဏန်း (edge · fan-in/out · table↔route ·
//  shared fan-in · ဖိုင် အရွယ်) သည် **ကုဒ် ပြောင်းတိုင်း ဟောင်းသွားသည်**။
//  2026-11-25 တွင် တစ်ခါသုံး script ဖြင့် ၅၄ ခုကို ပြန်တွက်ပြီး မှား ၉ ခု
//  ပြင်ခဲ့သည် — ထို script ကို ဖျက်လိုက်သဖြင့် နောက်တစ်ကြိမ် ကုဒ် ပြောင်းလျှင်
//  စာတမ်း ကိန်း လွဲသွားသည်ကို မည်သူမှ မ သိရ။ ဤ guard က ထို အလုပ်ကို
//  repo ထဲတွင် အမြဲ ရှိစေသည် (CI job `arch-review-numbers` က run သည်)။
//
//  အသုံးပြုပုံ —
//    node scripts/check-arch-review-numbers.mjs           # စစ် (ကွဲလျှင် exit 1)
//    node scripts/check-arch-review-numbers.mjs --report  # ကိန်းအားလုံး ပြ (ကွဲလျှင် exit 1)
//    node scripts/check-arch-review-numbers.mjs --json    # machine-readable
//    node scripts/check-arch-review-numbers.mjs --self-test  # anchor guard ကိုယ်တိုင် ဖမ်းကြောင်း သက်သေ
//    node scripts/check-arch-review-numbers.mjs --diff    # ကိန်း ညှိမည့် diff ပြ (ဖိုင် မ ပြင်)
//    node scripts/check-arch-review-numbers.mjs --update  # diff ပြ + §၁/§၂.၁.៳ ကိန်း ကို ကုဒ်မှ ရေး
//  §၃.၃ test ကိန်း — client/server ၂ ဖက်လုံး **static ကြေညာ** (`test(`/`it(`) ကိုသာ စစ်သည်
//  (ရင်းမြစ် တူညီရန် · run ကိန်း ကို မ စစ် — `.each` ချဲ့ချက်ကြောင့် run ≠ static)
//    node scripts/check-arch-review-numbers.mjs --pending # untracked source စာရင်း (CI နှင့် ကွဲနိုင်သည့် ဖိုင်) ပြ
//    node scripts/check-arch-review-numbers.mjs --pending=<f1>,<f2>  # ထို ဖိုင်များ သာ စစ် (ကျန် မ ပြ)
//    node scripts/check-arch-review-numbers.mjs --traffic=<hourly.tsv>  # §၂.၁.၃ collector ကိန်း ပါ စစ်
//      (env `ARCH_REVIEW_TRAFFIC_TSV` · default `docs/umtk-traffic-hourly.tsv`) — TSV မ ရှိလျှင်
//      §၂.၁.၃ ကိန်း ၁၄ ခုကို “မ စစ်နိုင်” ဟု ရှင်းရှင်း ပြ (exit 0 · ကျန် စစ်ချက် မ ထိ)။
//      anchor ambiguous/missing ရှိလျှင် (သို့) anchor နေရာ မ ရှာနိုင်လျှင် **တစ်ခုမှ မ ပြင်**ဘဲ ငြင်းသည် (exit 1)။
//      `--diff` နှင့် တွဲလျှင် (`--update --diff`) မ ပြင် — diff သာ ပြ။
//
// ⚠️ working-tree — 2026-11-30 မှစ၍ **tracked ဖိုင် ရော untracked source (`server/src` · `client/src` · `shared/`)
//    ပါ ရေတွက်သည်** (fs ကို တိုက်ရိုက် ဖတ်)။ ယခင် tracked-only မူဝါဒက `pages/admin/panel/*` ကဲ့သို့
//    untracked WIP ဖိုင်ကို ချန်သဖြင့် local run တွင် စာတမ်း ကိန်း ၇ ခု ကွဲနေခဲ့သည်။
//    CI သည် clean checkout ဖြစ်သဖြင့် untracked ဖိုင် မ ရှိ — ကိန်း တူညီရန် ထို ဖိုင်များကို doc နှင့် အတူ commit ရမည်။
//    untracked source ရှိလျှင် run တိုင်း ⚠️ ဖြင့် ပြသည် (commit မတိုင်မီ CI ကွဲနိုင်ကြောင်း သတိပေးရန်)။
//
//  ⚠️ anchor တစ်ခုသည် စာတမ်းထဲ **တစ်နေရာတည်း** ကိုက်ရမည်။ နှစ်နေရာ ကိုက်လျှင်
//     first match ကို ယူခြင်းက “anchor လွဲပြီး အခြား ကိန်း ဖတ်မိခြင်း” ကို ဖုံးသွားနိုင်သဖြင့်
//     FAIL ဖြစ်သည် (2026-11-25)။
//
//  မူ — **စာတမ်း က ရင်းမြစ်**။ guard သည် ကုဒ်မှ ကိန်းကို တွက်ပြီး
//  `docs/ARCHITECTURE-REVIEW.md` ထဲက တန်ဖိုးနှင့် တိုက်စစ်သည်။ ကုဒ် ပြောင်း
//  လျှင် စာတမ်းကို ပြင်ရမည် — မပြင်လျှင် CI ကျပြီး ဘယ် ကိန်း ဘယ်လောက်
//  ကွာသည်ကို အတိအကျ ပြသည်။
//
//  ⚠️ ဤ guard သည် **static scan** သာ (dynamic import · runtime · SQL string
//     ပေါင်းခြင်း မ ပါ) — §၁.၄ နှင့် တူညီသည့် နည်းလမ်း။ နည်းလမ်း ပြောင်း
//     လျှင် စာတမ်းပါ ကိန်းများ အားလုံး ပြန်တွက်ရမည်။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC_PATH = path.join(ROOT, 'docs/ARCHITECTURE-REVIEW.md');
let DOC = '';
try {
  DOC = fs.readFileSync(DOC_PATH, 'utf8');
} catch {
  console.error(`❌ စာတမ်း မ တွေ့: ${DOC_PATH}\n   → §၁/§၂.၁.៳ ကိန်း guard သည် စာတမ်းနှင့် တိုက်စစ်သဖြင့် ဖိုင် ရှိရမည် (docs/ARCHITECTURE-REVIEW.md)`);
  process.exit(2);
}

const args = new Set(process.argv.slice(2));
const REPORT = args.has('--report') || args.has('--json');
const JSON_OUT = args.has('--json');
const SELF_TEST = args.has('--self-test');
const UPDATE = args.has('--update');
const DIFF = args.has('--diff');
const PENDING_ARG = [...args].find((a) => a.startsWith('--pending=')) || null;
const PENDING = args.has('--pending') || PENDING_ARG !== null;
const TRAFFIC_ARG = [...args].find((a) => a.startsWith('--traffic=')) || null;

// ---------- Myanmar ဂဏန်း → Arabic ----------
// စာတမ်းတွင် “၅၁” နှင့် “2,398” နှစ်မျိုးလုံး ရောနေသည် — နှိုင်းယှဉ်ရန် ပြောင်းရမည်။
const MM_DIGITS = '၀၁၂၃၄၅၆၇၈၉';
function toArabic(s) {
  return String(s).replace(/[၀-၉]/g, (d) => String(MM_DIGITS.indexOf(d)));
}
function num(s) {
  return Number(toArabic(s).replace(/,/g, '').trim());
}

// ---------- စာတမ်းမှ တန်ဖိုး ဖတ် ----------
// anchor တစ်ခုချင်း ကိုက်သည့် အနေရာ ကို ရေတွက်ပြီး **တစ်နေရာတည်း** ဖြစ်မှ ကိန်း ယူသည်။
// `doc.match(re)` က ပထမ တစ်ခုကို ချက်ချင်း ပြန်သဖြင့် anchor နှစ်နေရာ ကိုက်လျှင်
// မှား‌သော နေရာမှ ကိန်း ဖတ်မိလျှင်ပင် pass ဖြစ်နိုင်သည် — ထို အလွတ် pass ကို ပိတ်သည်။
const missingAnchors = [];
const ambiguousAnchors = [];
const ANCHOR_REGEXES = [];
const anchorsGlobal = (re) => new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
const anchorsFirst = (re) => new RegExp(re.source, re.flags.replace(/g/g, ''));
function countAnchorHits(doc, re) {
  let n = 0;
  for (const _ of doc.matchAll(anchorsGlobal(re))) n++;
  return n;
}
function anchorVerdict(doc, re) {
  const hits = countAnchorHits(doc, re);
  return hits === 0 ? 'missing' : hits === 1 ? 'ok' : 'ambiguous';
}
function docNum(label, re, group = 1) {
  const rec = { label, re, group, value: null };
  ANCHOR_REGEXES.push(rec);
  const verdict = anchorVerdict(DOC, re);
  if (verdict === 'missing') {
    missingAnchors.push(label);
    return null;
  }
  if (verdict === 'ambiguous') {
    ambiguousAnchors.push({ label, hits: countAnchorHits(DOC, re) });
    return null;
  }
  const m = DOC.match(anchorsFirst(re));
  rec.value = num(m[group]);
  return rec.value;
}

// `--update`/`--diff` — anchor ကိုက်သည့် ကိန်း တိတိ၏ နေရာ (index) ကို ရှာသည်။
// `d` flag ဖြင့် ဖမ်းသည့် group ၏ အတိအကျ index ကို ယူသဖြင့် စာသား ထပ်နေသည့် လိုင်းတွင်ပင်
// မှားသည့် နေရာ မ ပြင်မိစေရ။
function locateAnchor(doc, re, group = 1) {
  const flags = [...new Set(`${re.flags}gd`)].join('');
  const all = [...doc.matchAll(new RegExp(re.source, flags))];
  if (all.length !== 1) return null;
  const span = all[0].indices && all[0].indices[group];
  if (!span) return null;
  return { start: span[0], end: span[1], text: doc.slice(span[0], span[1]) };
}

// စာတမ်းထဲက ကိန်း ပုံစံ (ကော်မာ · မြန်မာ ဂဏန်း) ကို ထိန်း၍ အစားထိုးတန်ဖိုး ဖန်တီး
function formatLikeDocNumber(token, value) {
  const grouped = token.includes(',') ? Number(value).toLocaleString('en-US') : String(value);
  if (/[၀-၉]/.test(token)) return grouped.replace(/[0-9]/g, (d) => MM_DIGITS[Number(d)]);
  return grouped;
}

// ---------- ကုဒ် ဖတ်ခြင်း utils ----------
const SKIP_DIRS = new Set(['node_modules', '__tests__', 'dist', 'build', '.git']);
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      walk(path.join(dir, e.name), out);
    } else out.push(path.join(dir, e.name));
  }
  return out;
}
const isSource = (f) => /\.(js|jsx)$/.test(f) && !/\.(test|spec)\./.test(path.basename(f));

// git ရှိလျှင် untracked source ဖိုင် စာရင်း ယူသည် — ကိန်း ထဲ ပါပြီးဖြစ်သော်လည်း
// commit မတိုင်မီ CI (clean checkout) တွင် ထို ဖိုင် မ ပါ ⇒ doc ကိန်း CI နှင့် ကွဲနိုင်သည်။
let GIT_OK = false;
let UNTRACKED_SOURCES = [];
try {
  const { execSync } = await import('node:child_process');
  const others = execSync('git ls-files -z --others --exclude-standard', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  GIT_OK = true;
  UNTRACKED_SOURCES = others
    .split('\0')
    .filter(Boolean)
    .filter((f) => /^(?:server\/src|client\/src|shared)\//.test(f) && /\.(js|jsx)$/.test(f) && !/\.(test|spec)\./.test(path.basename(f)));
} catch {
  GIT_OK = false;
  UNTRACKED_SOURCES = [];
}
const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const readText = (p) => fs.readFileSync(p, 'utf8');
function lineCount(p) {
  const t = readText(p);
  // ဖိုင် အဆုံးတွင် newline ရှိလျှင် split က အလွတ် တစ်ခု ထပ်ပေးသည် — မ ရေတွက်ရ
  const lines = t.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.length;
}

// ---------- §၂.၁.၃ — collector `hourly.tsv` ဖတ်/တွက် (pure · self-test လုပ်နိုင်) ----------
// ကော်လံ အစီအစဉ် (deploy/umtk-nginx-collect.sh နှင့် တူရမည်) —
// hour_utc · requests · rps · peak_rps · peak_min · s2xx · s3xx · s4xx · s5xx · get · post · probe · unique_ip
function parseHourlyTsv(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue; // မှတ်ချက်
    const f = line.split('\t');
    if (f[0] === 'hour_utc') continue; // column header
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}$/.test(f[0])) continue; // ဖိုင် ပျက် လိုင်း
    const n = (i) => Number(f[i] || 0);
    out.push({
      hour: f[0],
      requests: n(1), rps: Number(f[2] || 0), peak_rps: n(3), peak_min: n(4),
      s2xx: n(5), s3xx: n(6), s4xx: n(7), s5xx: n(8),
      get: n(9), post: n(10), probe: n(11), unique_ip: n(12),
    });
  }
  return out;
}
// စာတမ်းပါ ကာလ (`first` → `last`) အတွင်းသာ ရေတွက်သည် — collector ၏ `--hours` rolling နှင့် တူညီစေရန်
function summarizeTraffic(all, first, last) {
  const rows = all.filter((r) => r.hour >= first && r.hour <= last);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const requests = sum('requests');
  const probe = sum('probe');
  return {
    hours: rows.length,
    total_rows: all.length,
    requests,
    avg_rps: rows.length ? Number((requests / (rows.length * 3600)).toFixed(3)) : 0,
    peak_rps: rows.reduce((a, r) => Math.max(a, r.peak_rps), 0),
    peak_min: rows.reduce((a, r) => Math.max(a, r.peak_min), 0),
    s2xx: sum('s2xx'), s3xx: sum('s3xx'), s4xx: sum('s4xx'), s5xx: sum('s5xx'),
    get: sum('get'), post: sum('post'),
    probe,
    probe_pct: requests ? Math.round((probe * 100) / requests * 10) / 10 : 0,
    unique_ip: rows.reduce((a, r) => Math.max(a, r.unique_ip), 0),
  };
}

// TSV ကို default/arg/env မှ ရှာ — မ ရှိလျှင် `ok:false` + အကြောင်းရင်း (စစ်ချက် မ ကျ)
const TRAFFIC_PATH = TRAFFIC_ARG
  ? path.resolve(ROOT, TRAFFIC_ARG.slice('--traffic='.length))
  : path.resolve(ROOT, process.env.ARCH_REVIEW_TRAFFIC_TSV || 'docs/umtk-traffic-hourly.tsv');
const TRAFFIC_WINDOW_RE = /^\*\*ကာလ\*\* — `([^`]+)` → `([^`]+)` UTC/m;
const traffic = (() => {
  const wm = DOC.match(TRAFFIC_WINDOW_RE);
  const window = wm ? [wm[1], wm[2]] : null;
  if (!fs.existsSync(TRAFFIC_PATH)) {
    // တိုက်ရိုက် ပေးထားသည့် path ဖြစ်လျှင် မ ရှိခြင်းကို မ ဖုံးရ (typo ဖြင့် အလွတ် pass မ ဖြစ်စေရ)
    if (TRAFFIC_ARG) {
      console.error(`❌ --traffic= ဖိုင် မ တွေ့: ${TRAFFIC_PATH}`);
      process.exit(2);
    }
    return { ok: false, source: rel(TRAFFIC_PATH), reason: 'TSV မ ရှိ', window };
  }
  if (!window) return { ok: false, source: rel(TRAFFIC_PATH), reason: 'စာတမ်းတွင် ကာလ window မ တွေ့', window };
  const all = parseHourlyTsv(readText(TRAFFIC_PATH));
  if (!all.length) return { ok: false, source: rel(TRAFFIC_PATH), reason: 'TSV ထဲ ဒေတာ လိုင်း မ ရှိ', window };
  return { ok: true, source: rel(TRAFFIC_PATH), window, ...summarizeTraffic(all, window[0], window[1]) };
})();
const tv = (key) => (traffic.ok ? traffic[key] : null);
const trafficSkip = { skip: !traffic.ok };

// ---------- §३.४ / §४.४ — ကုဒ်/စာတမ်းမှ တိုက်ရိုက် တွက်နိုင်သည့် ကိန်း ----------
// §३.४ row တွင် ရေးထားသည့် **settings repository** နှင့် **icon-only ခလုတ်** ကို static scan ဖြင့်
// ပြန်တွက်သည်; ဇယား row အရေအတွက်ကို ခေါင်းစဉ်ပါ `row **N**` နှင့် တိုက်စစ်သည်။
// icon-only control (button/Link) တိုင်း — test ဖိုင် ထဲ string assertion ကို မ ရေတွက်
function jsxTagEnd(t, start) {
  let q = null;
  let depth = 0;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '\\') { i++; continue; }
      if (c === q) q = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '{') { depth++; continue; }
    if (c === '}') { depth--; continue; }
    if (c === '>' && depth === 0) return i;
  }
  return -1;
}
// icon-only ခလုတ် (`icon-btn` class) ကို tag တစ်ခုချင်း ဖတ်သည် — **pure** (self-test လုပ်နိုင်)
// static `className="icon-btn…"` **နှင့်** template literal `` className={`icon-btn …`} `` နှစ်မျိုးလုံး
// ပါဝင်ရမည် — NotificationsBell ၏ bell ကဲ့သို့ template literal ဖြစ်နေသည့် ခလုတ်ကို static regex က မ မိခဲ့သည့် bug (2026-11-27) ကြောင့် ဤ ပုံစံ ဖြစ်လာသည်။
function scanIconButtons(src) {
  const out = { total: 0, missing: [] };
  for (const m of src.matchAll(/className=(?:"icon-btn[^"]*"|\{`icon-btn[^`]*`\})/g)) {
    const s0 = src.lastIndexOf('<', m.index);
    if (s0 < 0 || !/^[A-Za-z]/.test(src[s0 + 1] || '')) continue;
    out.total++;
    const e = jsxTagEnd(src, s0);
    const tag = e > s0 ? src.slice(s0, e + 1) : '';
    if (!/\baria-label=/.test(tag)) out.missing.push(src.slice(0, m.index).split('\n').length);
  }
  return out;
}
// in-process scheduler ကိန်း — `server/src/index.js` မှ recurring job ကို static ရေတွက် (pure · self-test လုပ်နိုင်)
//
// ဘာကြောင့် လိုသည် — စာတမ်းတွင် “scheduler ၃ ခု/၆ ခု” ဟု ကိန်း ရေးထားပြီး ၅ နေရာ ကွဲနေသည်။
// job အသစ် ထည့်/ဖျက်တိုင်း ကိန်း လွဲမည် ⇒ guard က ကုဒ်မှ တွက်၍ စာတမ်း ၅ နေရာ နှင့် တိုက်သည်။
//
// သတ်မှတ်ချက် — ① `setInterval(` ခေါ်ချက် ② `start<Job>(` ဖြင့် စသည့် helper (backup/sweeper/view-log)
// ⇒ ၃ + ၃ = ၆ (index.js ၏ ယခု အခြေအနေ)
//   · comment လိုင်း (`//…` · `/*…*/`) ကို ဖယ်သည် (comment ထဲက စာသား ကို မ ရေတွက်)
//   · `setTimeout(` ကို မ ရေတွက် (အချိန်တိုင် တစ်ကြိမ် သာ — recurring မ ဟုတ်)
//   · ခေါ်ချက် အရေအတွက် ဖြစ်သည် (တူညီသည့် starter ကို ၂ ကြိမ် ခေါ်လျှင် ၂)
function stripJsLineComments(src) {
  const out = [];
  let inBlock = false;
  for (const line of src.split('\n')) {
    const t = line.trim();
    if (inBlock) { if (t.includes('*/')) inBlock = false; continue; }
    if (t.startsWith('/*')) { if (!t.includes('*/')) inBlock = true; continue; }
    if (t.startsWith('//') || t.startsWith('*')) continue;
    out.push(line);
  }
  return out.join('\n');
}
function scanSchedulerTimers(src) {
  const code = stripJsLineComments(src);
  const timers = (code.match(/\bsetInterval\s*\(/g) || []).length;
  const starters = (code.match(/\bstart(?:CloudAutoBackup|TempSweeper|ViewLogCleanup)\s*\(/g) || []).length;
  return { timers, starters, total: timers + starters };
}
const schedulerTimers = scanSchedulerTimers(readText(path.join(ROOT, 'server/src/index.js')));

// route SQL — **`WHERE` မ ပါဘဲ `LIMIT` လည်း မ ပါသော `SELECT`** statement များ (pure · self-test လုပ်နိုင်)
//
// ဘာကြောင့် လိုသည် — ထို query များသည် row အားလုံး ပြန်နိုင်သဖြင့် ဇယား ကြီးလာလျှင် နှေးလာမည်။
// ကုဒ် ဖတ်၍ လက်ဖြင့် ရေတွက်ရာတွင် လွဲတတ်သဖြင့် guard က static စစ်သည် —
// **ကိန်း တိုးလျှင်** FAIL ⇒ ထို query ကို `WHERE`/`LIMIT` ထည့်ရန် (သို့) စာတမ်း ကိန်း ညှိရန် ရှင်းရှင်း ဆွေးနွေးရမည်။
//
// သတ်မှတ်ချက် (တိတိကျကျ — self-test ဖြင့် ကာအပ်ထားသည်):
//   · SQL literal (`…` သို့ '…') ထဲမှ `;` ဖြင့် ခွဲပြီး `SELECT` ဖြင့် **စသည့်** statement သာ
//   · `WHERE` **သို့** `LIMIT` ပါလျှင် မ ရေတွက် (တစ်ခုခု ပါလျှင် ကန့်သတ်ပြီးသား)
//   · subquery ကို သီးခြား statement အဖြစ် မ ခွဲပါ (ပြင်ပ statement တစ်ခုသာ)
//   · `multiRow` = aggregate (COUNT/SUM/…) မ ဟုတ် **နှင့်** `id = $n` point-query မ ဟုတ်
//
// ⚠️ `WHERE` ကို ကုဒ်ထဲ တွဲ၍ ထည့်သည့် dynamic SQL (`if (x) sql += ' WHERE …'`) သည်
// static scan တွင် “မ ပါ” ဟု လာနိုင်မည် — ထို case ကို လက်ဖြင့် စစ်ရမည် (ကိန်း မ တိုးစေရုံသာ ကာသည်)။
/**
 * JS comment များကို **အလျား မ ပြောင်းဘဲ** နေရာလွတ်ဖြင့် ဖုံးသည် (offset ကို ထိန်းရန် — လိုင်း နံပါတ်
 * ပြနိုင်ရမည်)။
 *
 * ဘာကြောင့် — scanner သည် backtick/quote span တိုင်းကို SQL literal အဖြစ် ဖတ်သည်။ ကုဒ် ထဲက
 * **ရှင်းလင်းချက်** တွင် ပါသော `` `SELECT ${…}` `` ကဲ့သို့ စာသားကို SQL အဖြစ် မှားယွင်း ရေတွက်ခဲ့သည်
 * (2026-12-07 — `routes/public/listings.js` တွင် “SELECT ${…} interpolation” ဟု ရေးထားသည့် comment
 * ကြောင့် §၂.၅ ကိန်း 0 → 1 ဖြစ်ခဲ့သည်; တကယ့် query မှာ WHERE/LIMIT ပါသည်)။
 * template literal အတွင်းရှိ `/* arch:full-scan *\/` marker ကို မ ဖုံးရ — ထို့ကြောင့် string/template
 * အတွင်းတွင် မည့်သည့် စာလုံးကိုမျှ မ ဖျက်ပါ။
 */
function stripJsComments(src) {
  let out = '';
  let i = 0;
  let state = 'code'; // code | line | block | single | double | template
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (state === 'code') {
      if (c === '/' && n === '/') { out += '  '; i += 2; state = 'line'; continue; }
      if (c === '/' && n === '*') { out += '  '; i += 2; state = 'block'; continue; }
      if (c === "'") state = 'single';
      else if (c === '"') state = 'double';
      else if (c === '`') state = 'template';
      out += c;
      i += 1;
      continue;
    }
    if (state === 'line') {
      if (c === '\n') { state = 'code'; out += '\n'; } else out += ' ';
      i += 1;
      continue;
    }
    if (state === 'block') {
      if (c === '*' && n === '/') { out += '  '; i += 2; state = 'code'; continue; }
      out += c === '\n' ? '\n' : ' ';
      i += 1;
      continue;
    }
    // string/template အတွင်း — မူရင်း အတိုင်း ကူးသည် (escape ကို ခုန်သည်)
    if (c === '\\' && i + 1 < src.length) { out += c + src[i + 1]; i += 2; continue; }
    if ((state === 'single' && c === "'") || (state === 'double' && c === '"') || (state === 'template' && c === '`')) {
      state = 'code';
    }
    out += c;
    i += 1;
  }
  return out;
}

function scanUnguardedSelects(srcRaw) {
  const out = [];
  const blobs = [];
  // comment ကို အရင် ဖုံး — ကုဒ် ဖတ်သူအတွက် ရေးထားသည့် စာသား SQL အဖြစ် မ ရေတွက်ရ
  // (offset ကို မ ပြောင်းသဖြင့် လိုင်း နံပါတ် တိတိကျကျ ကျန်)
  const src = stripJsComments(srcRaw);
  for (const m of src.matchAll(/`([^`]*)`/g)) blobs.push({ text: m[1], base: m.index + 1 });
  for (const m of src.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) blobs.push({ text: m[1], base: m.index + 1 });
  for (const { text: blob, base } of blobs) {
    // `arch:full-scan` — backup dump / restore ကဲ့သို့ **အားလုံး လိုအပ်သည်**ဟု ကုဒ်တွင် တမင် မှတ်ထားသော query
    // (LIMIT ထည့်လျှင် backup မ ပြည့်ဘဲ တိတ်တဆိတ် ဒေတာ ပျောက်မည်) — ထို statement များကို မ ရေတွက်ပါ
    if (blob.includes('arch:full-scan')) continue;
    // offset ကို တိုးရင်း မှတ်သည် (`;` ၁ လုံး ခွဲပြီး ⇒ +1) — `indexOf` ဖြင့် ပြန် ရှာရန် မလို
    let rel = 0;
    for (const raw of blob.split(';')) {
      const start = base + rel;   // statement ၏ `src` offset
      rel += raw.length + 1;      // `;` တစ်လုံး အပါ — နောက် statement အတွက်
      const sql = raw.trim();
      if (!/^select\b/i.test(sql)) continue;
      if (/\bwhere\b/i.test(sql) || /\blimit\b/i.test(sql)) continue;
      const multiRow = !/\b(count|sum|avg|min|max)\s*\(/i.test(sql) && !/\bid\s*=\s*\$\d/i.test(sql);
      out.push({
        sql: sql.replace(/\s+/g, ' '), multiRow,
        // `src` ထဲ SELECT ၏ ပထမ စာလုံး offset (အပိုက်ကွက် ဖွင့်ပြီးနောက် + space ဖြတ်ပြီး)
        at: start + (raw.length - raw.trimStart().length),
      });
    }
  }
  return out;
}
function routeUnguardedSelects() {
  const out = [];
  for (const f of walk(path.join(ROOT, 'server/src/routes'))) {
    if (!/\.js$/.test(f) || /\.(test|spec)\./.test(path.basename(f))) continue;
    const src = readText(f);
    for (const hit of scanUnguardedSelects(src)) {
      // လိုင်း နံပါတ် = `at` အထိ ဖြတ်ပြီး `\n` ရေတွက် + 1 — FAIL ချိန် `file:line` ဖြင့် တိုက်ရိုက် ပြနိုင်ရန်
      out.push({ ...hit, file: rel(f), line: src.slice(0, hit.at).split('\n').length });
    }
  }
  return out;
}
const unguardedSelects = routeUnguardedSelects();

function iconBtnStats() {
  let total = 0;
  const missing = [];
  for (const f of walk(path.join(ROOT, 'client/src'))) {
    if (!/\.(js|jsx)$/.test(f) || /\.(test|spec)\./.test(path.basename(f))) continue;
    const r = scanIconButtons(readText(f));
    total += r.total;
    for (const line of r.missing) missing.push(`${rel(f)}:${line}`);
  }
  return { total, missing };
}
const iconStats = iconBtnStats();
// စာသား လုံးဝ မပါ (emoji/icon သာ) **နှင့်** accessible name မ ရှိ (`aria-label` · `title` မ ပါ) သည့်
// `<button>` — 2026-11-27 တွင် emoji-only ခလုတ် ၃ နေရာ (ChatInbox 🔊 · PropertyDetail 🔄 ×၂)
// တွေ့၍ ပြင်ခဲ့သည်။ ထပ် မ ဖြစ်စေရန် static စစ်ချက်။
// (pure — self-test တွင် စာသား အတု ဖြင့် စမ်းနိုင်)
// inner ကို "စာသား ရှိ/မ ရှိ" အဖြစ် ဆုံးဖြတ်သည် —
// `{expr}` ကို အလကား ဖျက်လိုက်လျှင် `{busy ? <S/> : 'သိမ်းမည်'}` ပါ ထပ်ပြီး false positive ဖြစ်သည် (ပထမ run: ၁၆၂)။
// ထို့ကြောင့် — ① string literal ရှိလျှင် ထို literal ကို သာ စာသားအဖြစ် ယူ (emoji-only literal = စာသား မ ရှိ)
// ② literal မ ရှိဘဲ identifier ကျန်လျှင် (`{count}` · `{label}`) “မ သိ” ဟု သတ်မှတ်၍ မ ဖမ်း (false positive ကို ရှောင်)
function buttonInnerText(inner) {
  const body = inner.replace(/<[^>]*>/g, '').replace(/&[a-zA-Z]+;|&#\d+;/g, '');
  let known = '';
  let unknown = false;
  for (const m of body.matchAll(/\{([^{}]*)\}/g)) {
    const expr = m[1];
    const lits = [...expr.matchAll(/'([^']*)'|"([^"]*)"|`([^`]*)`/g)].map((x) => x[1] ?? x[2] ?? x[3]);
    if (lits.length) { known += lits.join(''); continue; }
    const rest = expr.replace(/[^A-Za-z_$]/g, '');
    if (rest) unknown = true;
  }
  const staticText = body.replace(/\{[^{}]*\}/g, '').replace(/[{}]/g, '');
  return { text: staticText + known, unknown };
}
function scanNamelessButtons(src) {
  const hits = [];
  // attr ကို regex `[^>]*` ဖြင့် ဖတ်လျှင် `onClick={() => …}` ထဲက `>` တွင် ရပ်သွားသဖြင့်
  // jsxTagEnd (quote/brace depth) ဖြင့် tag အဆုံး ကို ရှာသည်။
  for (const m of src.matchAll(/<button\b/g)) {
    const start = m.index;
    const tagEnd = jsxTagEnd(src, start);
    if (tagEnd < 0) continue;
    const attrs = src.slice(start, tagEnd);
    if (/\baria-label\s*=/.test(attrs) || /\btitle\s*=/.test(attrs)) continue;
    const close = src.indexOf('</button>', tagEnd);
    if (close < 0) continue;
    const { text, unknown } = buttonInnerText(src.slice(tagEnd + 1, close));
    if (unknown) continue; // စာသား ထုတ်နိုင်/မ နိုင် မ သိ — မ ဖမ်း
    // စာသား (မြန်မာ/လက်တင်/CJK) **နှင့်** ဂဏန်း ပါလျှင် accessible name ရှိသည် (pagination “1” ကဲ့သို့)
    if (/[A-Za-z0-9\u1000-\u109F\u4e00-\u9fff\u3040-\u30ff]/.test(text)) continue;
    hits.push(src.slice(0, start).split('\n').length);
  }
  return hits;
}
function namelessBtnStats() {
  const out = [];
  for (const f of walk(path.join(ROOT, 'client/src'))) {
    if (!/\.(js|jsx)$/.test(f) || /\.(test|spec)\./.test(path.basename(f))) continue;
    for (const line of scanNamelessButtons(readText(f))) out.push(`${rel(f)}:${line}`);
  }
  return out;
}
const namelessButtons = namelessBtnStats();
// စစ်ချက် ကျလျှင် ဘယ်နေရာ ဆိုသည်ကို တိုက်ရိုက် သိရအောင် (stderr — stdout/json ကို မ ထိ)
if (namelessButtons.length) {
  console.error(`ℹ️ စာသား မပါ + aria-label/title မ ရှိ ခလုတ် ${namelessButtons.length}: ${namelessButtons.join(' · ')}`);
}
// route ဖိုင် ထဲ raw `settings` SQL ကျန်/မ ကျန် — refactor (16 → 1) ကို ကာထားသည့် စစ်ချက်
function routeRawSettingsSql() {
  const re = /\b(?:FROM|INTO|UPDATE|DELETE\s+FROM)\s+settings\b/;
  let n = 0;
  for (const f of walk(path.join(ROOT, 'server/src/routes'))) {
    if (!/\.js$/.test(f) || /\.(test|spec)\./.test(path.basename(f))) continue;
    if (re.test(readText(f))) n++;
  }
  return n;
}
// Test **ဖိုင်** အရေအတွက် + server **test ကြေညာ** အရေအတွက် (static scan)
// — ဖိုင် ကိန်း နှင့် server ၏ `test(`/`it(` ကြေညာ ကိန်း ကို static စစ်နိုင်သည်။
// — **၂ ဖက်လုံး** ကို static ရေတွက်သည် (ရင်းမြစ် တူညီရန်)။ `.each` ကဲ့သို့ loop ချဲ့ချက်ကြောင့်
// static ကြေညာ ကိန်း သည် run ကိန်းထက် နည်းနိုင်သည် — ထို ကွာခြားချက်ကို စာတမ်းတွင် ရှင်းထားသည်။
function testFileStats() {
  // ⚠️ `walk()` သည် `__tests__/` ကို ကျော်သည် (code graph အတွက် မှန်) — သို့သော်
  // test ဖိုင် ရေတွက်ရာတွင် ထို ဖိုဒါ ပါရမည် (vitest က run သည်)။ ထို့ကြောင့်
  // node_modules/dist/.git သာ ကျော်သည့် သီးခြား walk ကို သုံးသည်။
  const walkTests = (dir, out = []) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (['node_modules', 'dist', 'build', '.git'].includes(e.name)) continue;
        walkTests(p, out);
      } else out.push(p);
    }
    return out;
  };
  const declCount = (src) => (src.match(/(^|[^a-zA-Z0-9_.])(it|test)(\.(each|skip|only|todo))?\s*\(/g) || []).length;
  // client — vitest က run သည့် test ဖိုင် (*.test.jsx?) ၏ static ကြေညာ
  const clientFiles = walkTests(path.join(ROOT, 'client/src')).filter((f) => /\.test\.jsx?$/.test(f));
  const clientCases = clientFiles.reduce((n, f) => n + declCount(fs.readFileSync(f, 'utf8')), 0);
  const serverDir = path.join(ROOT, 'server/test');
  const serverFiles = fs.existsSync(serverDir)
    ? fs.readdirSync(serverDir).filter((f) => /\.test\.js$/.test(f)).map((f) => path.join(serverDir, f))
    : [];
  const serverCases = serverFiles.reduce((n, f) => n + declCount(fs.readFileSync(f, 'utf8')), 0);
  return { client: clientFiles.length, clientCases, server: serverFiles.length, serverCases };
}
const testFiles = testFileStats();
// ဇယား ၏ ဒေတာ row အရေအတွက် (header + separator ကို ချ)
function docTableRows(heading) {
  const i = DOC.indexOf(heading);
  if (i < 0) return -1;
  const after = DOC.indexOf('\n', i + heading.length);
  if (after < 0) return -1;
  let n = 0;
  for (const l of DOC.slice(after + 1).split('\n')) {
    const t = l.trim();
    if (t.startsWith('|')) { n++; continue; }
    if (t === '' && n === 0) continue; // ခေါင်းစဉ် နောက် သင်္ကေတ လိုင်း ကြား
    break; // ဇယား ဆုံး
  }
  return n - 2; // header + separator
}
// ကုဒ်မှ မ တွက်နိုင်သည့် (သမိုင်း) ကိန်း — output တွင် ရှင်းရှင်း ချန်
const NOT_CHECKED = [
  { label: 'client test **run** ကိန်း (1,220 · 2026-11-27 vitest)', why: 'run ကိန်း ကို guard မ စစ် — စာတမ်းတွင် ရင်းမြစ် တူညီသော static ကြေညာ ကိန်းကိုသာ စစ်သည် (.each ချဲ့ချက် ပါဝင်သဖြင့် run ≠ static)' },
  { label: 'settings SQL နေရာ **၁၆**', why: 'refactor မတိုင်မီ ကုဒ် မ ရှိတော့ ⇒ သမိုင်း ကိန်း (ယခု route ထဲ raw SQL ကို စစ်သည်)' },
  { label: 'aria-label **၄၄ / ၅၃** (2026-11-17)', why: 'ထို commit ချိန် ကိန်း; ယခု ခလုတ် အရေအတွက်ကိုသာ စစ်သည် (aria အနီး ရှာ/မ ရှာ heuristic ကို guard မ စစ်)' },
  { label: 'ပြင်သည့် ဖိုင် **၁၈**', why: 'ထို commit ၏ ဖိုင် စာရင်း — ကုဒ် ထဲ မ ကျန် ⇒ သမိုင်း ကိန်း' },
];

// relative import များ (static `from '…'`) — ဖိုင် တစ်ခုအတွင်း dedupe
const FROM_RE = /\bfrom\s*['"](\.[^'"]*)['"]/g;
const SIDE_EFFECT_RE = /(^|\n)\s*import\s*['"](\.[^'"]+)['"]/g;
function importSpecs(file) {
  const t = readText(file);
  const specs = new Set();
  for (const m of t.matchAll(FROM_RE)) specs.add(m[1]);
  return [...specs];
}
function resolveSpec(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  const cands = [
    base,
    `${base}.js`,
    `${base}.jsx`,
    `${base}.mjs`,
    path.join(base, 'index.js'),
    path.join(base, 'index.jsx'),
  ];
  for (const c of cands) {
    try {
      if (fs.statSync(c).isFile()) return c;
    } catch {
      /* မ ရှိ */
    }
  }
  return null;
}

// graph တည်ဆောက် (resolved target → importers · file → targets)
function buildGraph(files) {
  const importers = new Map(); // target → Set(importer)
  const targets = new Map(); // file → Set(target)
  for (const f of files) {
    const set = new Set();
    for (const spec of importSpecs(f)) {
      const r = resolveSpec(f, spec);
      const key = r || `${f}::${spec}`;
      set.add(key);
      if (r) {
        if (!importers.has(r)) importers.set(r, new Set());
        importers.get(r).add(f);
      }
    }
    targets.set(f, set);
  }
  return { importers, targets, files };
}
function fanIn(g, absPath) {
  return (g.importers.get(absPath) || new Set()).size;
}
function fanOut(g, file) {
  return (g.targets.get(file) || new Set()).size;
}
function findFile(files, suffix) {
  const p = files.find((f) => rel(f).endsWith(suffix));
  if (!p) throw new Error(`file မ တွေ့: ${suffix}`);
  return p;
}
function countCycles(files) {
  // 0 ဖြစ်ရမည် — circular dependency ရှိလျှင် module ရွှေ့/ဖျက် ရ ခက်
  const color = new Map();
  let cycles = 0;
  const visit = (f) => {
    color.set(f, 1);
    for (const spec of importSpecs(f)) {
      const r = resolveSpec(f, spec);
      if (!r) continue;
      const c = color.get(r) || 0;
      if (c === 1) cycles++;
      else if (c === 0) visit(r);
    }
    color.set(f, 2);
  };
  for (const f of files) if (!color.get(f)) visit(f);
  return cycles;
}

// ---------- ကုဒ်မှ တွက်သည့် ကိန်းများ ----------
// untracked WIP ဖိုင်ပါ ရေတွက်သည် (working-tree) — `pages/admin/panel/*` များ ကဲ့သို့ commit မဖြစ်သေးသည့်
// ဖိုင်ကို ချန်ထားလျှင် local ကိန်းနှင့် စာတမ်း ကိန်း ကွဲသည်။
const serverFiles = walk(path.join(ROOT, 'server/src')).filter(isSource);
const clientFiles = walk(path.join(ROOT, 'client/src')).filter(isSource);
const serverGraph = buildGraph(serverFiles);
const clientGraph = buildGraph(clientFiles);
const serverEdges = serverFiles.reduce((a, f) => a + fanOut(serverGraph, f), 0);
const clientEdges = clientFiles.reduce((a, f) => a + fanOut(clientGraph, f), 0);
const clientSideEffect = clientFiles.reduce((a, f) => {
  const t = readText(f);
  let n = (clientGraph.targets.get(f) || new Set()).size;
  for (const m of t.matchAll(SIDE_EFFECT_RE)) n += 1; // `from` မပါသည့် import
  return a + n;
}, 0);

const serverFanIn = (suffix) => fanIn(serverGraph, findFile(serverFiles, suffix));
const clientFanIn = (suffix) => fanIn(clientGraph, findFile(clientFiles, suffix));
const serverFanOut = (suffix) => fanOut(serverGraph, findFile(serverFiles, suffix));
const clientFanOut = (suffix) => fanOut(clientGraph, findFile(clientFiles, suffix));

// table ↔ route coupling
// ⚠️ 2026-11-25 — `settings` SQL ကို `lib/settings.js` repository သို့ ရွှေ့ပြီး။
// ထို့ကြောင့် route တစ်ခုက repository ကို import လျှင် `settings` ကို ထိ
// သည်ဟု မှတ်သည် (direct SQL ၀ ဖြစ်သော်လည်း data coupling ရှိနေဆဲ)။
const schemaSql = readText(path.join(ROOT, 'server/src/schema.sql'));
const schemaTables = [...schemaSql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?([a-z_][a-z0-9_]*)/gi)].map((m) => m[1]);
const schemaTableSet = new Set(schemaTables);
const routeFiles = fs
  .readdirSync(path.join(ROOT, 'server/src/routes'))
  .filter((f) => f.endsWith('.js'));
const SQL_TABLE_RE = /\b(?:from|join|into|update)\s+([a-z_][a-z0-9_]*)/gi;
const tablesByRoute = new Map();
for (const f of routeFiles) {
  const abs = path.join(ROOT, 'server/src/routes', f);
  const set = new Set();
  const src = readText(abs);
  for (const m of src.matchAll(SQL_TABLE_RE)) {
    if (schemaTableSet.has(m[1])) set.add(m[1]);
  }
  if (/from\s+['"][^'"]*lib\/settings(\.js)?['"]/.test(src)) set.add('settings');
  tablesByRoute.set(f, set);
}
const routesTouching = (table) => [...tablesByRoute.values()].filter((s) => s.has(table)).length;
// “table တစ်ခုတည်းကို route တစ်ခုတည်း ထိ” = route **တစ်ခုတည်း** က ထိ သည့် table အရေ
const singleRouteTables = schemaTables.filter((t) => routesTouching(t) === 1).length;
const tablesInRoute = (f) => (tablesByRoute.get(f) || new Set()).size;
const dbTables = schemaTables.length + (/schema_migrations/.test(serverFiles.map(readText).join('\n')) ? 1 : 0);

// §၂.၁ — `schema.sql` ၏ table/index ကိန်း နှင့် **migration-only index** (schema drift)
// — ပြန်လမ်း (migration → schema.sql) drift ကို `test/schema-sync.test.js` (M-4b) က ယခု စစ်ပြီးသည်။
// ဤနေရာတွင်မူ စာတမ်း §၂.၁ ၏ ကိန်း (index · drift) နှင့် ကိုက်/မ ကိုက် စစ်ရန် ရေတွက်သည်
// (live `pg_indexes` ကိန်း ကို CI တွင် မ ရနိုင်)
const schemaIndexNames = new Set(
  [...schemaSql.matchAll(/^CREATE\s+(?:UNIQUE\s+)?INDEX(?:\s+IF NOT EXISTS)?\s+"?([a-z0-9_]+)"?/gim)].map((m) => m[1].toLowerCase()),
);
const migrationIndexNames = new Set();
// ⚠️ `serverFiles` သည့် JS/JSX သာ (.sql မ ပါ) ⇒ migrations ကို သီးခြား walk
for (const f of walk(path.join(ROOT, 'server/src/migrations')).filter((x) => /up\.sql$/.test(x))) {
  for (const m of readText(f).matchAll(/CREATE\s+(?:UNIQUE\s+)?INDEX(?:\s+IF NOT EXISTS)?\s+"?([a-z0-9_]+)"?/gi)) {
    migrationIndexNames.add(m[1].toLowerCase());
  }
}
const schemaStats = {
  tables: schemaTables.length,
  indexes: schemaIndexNames.size,
  migrationOnly: [...migrationIndexNames].filter((n) => !schemaIndexNames.has(n)),
};

// shared/ fan-in
const sharedImporters = (files) =>
  files.filter((f) => importSpecs(f).some((s) => resolveSpec(f, s) && rel(resolveSpec(f, s)).startsWith('shared/')));
const sharedClient = sharedImporters(clientFiles);
const sharedServer = sharedImporters(serverFiles);
const sharedModuleCount = (files, moduleName) =>
  files.filter((f) => importSpecs(f).some((s) => (resolveSpec(f, s) && rel(resolveSpec(f, s)).endsWith(`shared/${moduleName}`)))).length;

// permissions catalog — pure data ဖိုင် (dynamic import လုံခြုံသည်)
const catalog = await import(pathToFileURL(path.join(ROOT, 'shared/permissions-catalog.js')).href);
const permissionGroups = catalog.PERMISSION_GROUPS.length;
const permissionCount = catalog.PERMISSION_GROUPS.reduce((a, g) => a + g.perms.length, 0);

// i18n dictionary — ထိပ် level key များ (`const EN = { "…": "…" }`)
function dictKeys(p) {
  const t = readText(p);
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  const body = t.slice(start + 1, end);
  // key များကို double quote (`"မြန်မာ…"`) နှင့် single quote (`'မြန်မာ…'`) နှစ်မျိုး သုံးသည်
  return [...body.matchAll(/^\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*:/gm)].length;
}

// guard မ ဖမ်းသေးသည့် ချိုးဖောက်မှုများ (§၁.၅)
const routeToRoute = serverFiles.filter(
  (f) =>
    rel(f).startsWith('server/src/routes/') &&
    importSpecs(f).some((s) => {
      const r = resolveSpec(f, s);
      return r && r !== f && rel(r).startsWith('server/src/routes/');
    })
).length;
const libToMiddleware = serverFiles.filter(
  (f) =>
    rel(f).startsWith('server/src/lib/') &&
    importSpecs(f).some((s) => {
      const r = resolveSpec(f, s);
      return r && rel(r).startsWith('server/src/middleware/');
    })
).length;
const pageToPage = clientFiles.filter(
  (f) =>
    rel(f).startsWith('client/src/pages/') &&
    importSpecs(f).some((s) => {
      const r = resolveSpec(f, s);
      return r && r !== f && rel(r).startsWith('client/src/pages/');
    })
).length;
const violations = routeToRoute + libToMiddleware + pageToPage;

const file = (p) => path.join(ROOT, p);

// ---------- စစ်ချက် စာရင်း ----------
// [label, doc anchor (regex, group), computed value]
const checks = [
  // ၁.၁ — permission catalog (single source)
  ['permission အုပ်စု', docNum('perm groups', /Permission \(အုပ်စု \*\*([0-9၀-၉]+)\*\* · perm \*\*[0-9၀-၉]+\*\*\)/), permissionGroups],
  ['permission အရေအတွက်', docNum('perm count', /Permission \(အုပ်စု \*\*[0-9၀-၉]+\*\* · perm \*\*([0-9၀-၉]+)\*\*\)/), permissionCount],

  // ၁.၃ — cohesion (ဖိုင် အရွယ်)
  ['AdminPanel line', docNum('AdminPanel', /AdminPanel\.jsx` \| \*\*([\d,]+)\*\*/), lineCount(file('client/src/pages/admin/AdminPanel.jsx'))],
  ['routes/properties.js line', docNum('properties.js', /properties\.js` \| \*\*([\d,]+)\*\*/), lineCount(file('server/src/routes/properties.js'))],
  ['routes/public.js line', docNum('public.js', /public\.js` \| \*\*([\d,]+)\*\*/), lineCount(file('server/src/routes/public.js'))],
  ['routes/admin.js line', docNum('admin.js', /admin\.js` \| \*\*([\d,]+)\*\*/), lineCount(file('server/src/routes/admin.js'))],
  ['lang-en line', docNum('lang-en lines', /lang-en\.js` \| \*\*([\d,]+)\*\* \(key [\d,]+\)/), lineCount(file('client/src/context/lang-en.js'))],
  ['lang-en key', docNum('lang-en keys', /lang-en\.js` \| \*\*[\d,]+\*\* \(key ([\d,]+)\)/), dictKeys(file('client/src/context/lang-en.js'))],
  ['plots.js line', docNum('plots.js', /plots\.js` \| ([\d,]+) \|/), lineCount(file('client/src/lib/plots.js'))],

  // ၁.၄ — dependency graph
  ['server/src ဖိုင်', docNum('server files', /\| ဖိုင် \| ([\d,]+) \| [\d,]+ \|/), serverFiles.length],
  ['client/src ဖိုင်', docNum('client files', /\| ဖိုင် \| [\d,]+ \| ([\d,]+) \|/), clientFiles.length],
  ['server import edge', docNum('server edges', /\| import edge \(`from '…'` static · dedupe\) \| \*\*([\d,]+)\*\* \| \*\*[\d,]+\*\* \|/), serverEdges],
  ['client import edge', docNum('client edges', /\| import edge \(`from '…'` static · dedupe\) \| \*\*[\d,]+\*\* \| \*\*([\d,]+)\*\* \|/), clientEdges],
  ['client edge (side-effect ပါ)', docNum('side-effect edges', /\| ↳ side-effect `import '…'` ပါ ရေတွက်လျှင် \(client\) \| [\d,]+ \| ([\d,]+) \|/), clientSideEffect],

  // ၁.၄ — fan-in
  ['server fan-in db.js', docNum('db fan-in', /\| ([\d]+) \([\d]+%\) \| `db\.js` \|/), serverFanIn('server/src/db.js')],
  ['server fan-in middleware/auth.js', docNum('auth fan-in', /\| ([\d]+) \| `middleware\/auth\.js` \|/), serverFanIn('server/src/middleware/auth.js')],
  ['server fan-in lib/audit.js', docNum('audit fan-in', /\| ([\d]+) \| `lib\/audit\.js` \|/), serverFanIn('server/src/lib/audit.js')],
  ['server fan-in lib/permissions.js', docNum('permissions fan-in', /\| ([\d]+) \| `lib\/permissions\.js` \|/), serverFanIn('server/src/lib/permissions.js')],
  ['server fan-in mail/upload', docNum('mail fan-in', /\| ([\d]+) \| `lib\/mail\.js` · `middleware\/upload\.js` \|/), serverFanIn('server/src/lib/mail.js')],
  ['client fan-in LangContext', docNum('LangContext fan-in', /\| \*\*([\d]+) \([\d]+%\)\*\* \| `context\/LangContext\.jsx` \|/), clientFanIn('client/src/context/LangContext.jsx')],
  ['client fan-out group: api.js', docNum('api fan-in', /\| [\d]+ \| `middleware\/auth\.js` \| ([\d]+) \| `api\.js` \|/), clientFanIn('client/src/api.js')],
  ['client fan-in Toast', docNum('Toast fan-in', /\| [\d]+ \| `lib\/audit\.js` \| ([\d]+) \| `components\/Toast\.jsx` \|/), clientFanIn('client/src/components/Toast.jsx')],
  ['client fan-in Icons', docNum('Icons fan-in', /\| [\d]+ \| `lib\/permissions\.js` \| ([\d]+) \| `components\/Icons\.jsx` \|/), clientFanIn('client/src/components/Icons.jsx')],
  ['client fan-in Labels', docNum('Labels fan-in', /\| ([\d]+) \| `components\/Labels\.jsx` \|/), clientFanIn('client/src/components/Labels.jsx')],
  ['client fan-in AuthContext', docNum('AuthContext fan-in', /\| ([\d]+) · [\d]+ \| `AuthContext` · `SettingsContext` \|/), clientFanIn('client/src/context/AuthContext.jsx')],
  ['client fan-in SettingsContext', docNum('SettingsContext fan-in', /\| [\d]+ · ([\d]+) \| `AuthContext` · `SettingsContext` \|/), clientFanIn('client/src/context/SettingsContext.jsx')],

  // ၁.၄ — fan-out
  ['server fan-out index.js', docNum('index fan-out', /`index\.js` \*\*([\d]+)\*\*/), serverFanOut('server/src/index.js')],
  ['server fan-out routes/properties.js', docNum('properties fan-out', /\n`routes\/properties\.js` ([\d]+)/), serverFanOut('server/src/routes/properties.js')],
  ['server fan-out routes/auth.js', docNum('auth route fan-out', /routes\/auth\.js` ([\d]+)/), serverFanOut('server/src/routes/auth.js')],
  ['server fan-out routes/settings.js', docNum('settings route fan-out', /routes\/settings\.js` ([\d]+)/), serverFanOut('server/src/routes/settings.js')],
  ['server fan-out routes/public.js', docNum('public route fan-out', /routes\/public\.js` ([\d]+)/), serverFanOut('server/src/routes/public.js')],
  ['client fan-out PropertyDetail', docNum('PropertyDetail fan-out', /`PropertyDetail` ([\d]+)/), clientFanOut('client/src/pages/admin/PropertyDetail.jsx')],
  ['client fan-out AdminPanel', docNum('AdminPanel fan-out', /`AdminPanel` ([\d]+)/), clientFanOut('client/src/pages/admin/AdminPanel.jsx')],
  ['client fan-out SitePropertyDetail', docNum('SitePropertyDetail fan-out', /`SitePropertyDetail` ([\d]+)/), clientFanOut('client/src/pages/public/SitePropertyDetail.jsx')],
  ['client fan-out PropertyForm', docNum('PropertyForm fan-out', /`PropertyForm` ([\d]+)။/), clientFanOut('client/src/pages/admin/PropertyForm.jsx')],

  // ၁.၄.၁ — table ↔ route
  ['schema table', docNum('schema tables', /table \*\*([0-9၀-၉]+)\*\* ခု/), schemaTables.length],
  ['route ဖိုင်', docNum('route files', /`routes\/\*\*` \(([0-9၀-၉]+) ဖိုင်\)/), routeFiles.length],
  ['DB table', docNum('db tables', /DB တွင် table \*\*([0-9၀-၉]+)\*\*/), dbTables],

  // ၂.၁ — schema.sql ကိန်း (static) နှင့် migration-only index (drift)
  ['§၂.၁ schema.sql table', docNum('s21 schema tables', /`schema\.sql` table \*\*([0-9၀-၉]+)\*\*/), schemaStats.tables],
  ['§၂.၁ schema.sql index', docNum('s21 schema index', /`schema\.sql` table \*\*[0-9၀-၉]+\*\* · index \*\*([0-9၀-၉]+)\*\*/), schemaStats.indexes],
  ['§၂.၁ migration-only index (drift)', docNum('s21 index drift', /migration-only \*\*([0-9၀-၉]+)\*\*/), schemaStats.migrationOnly.length],
  ['settings ထိ route', docNum('settings routes', /\*\*settings\*\* \| \*\*([0-9၀-၉]+) \/ [0-9၀-၉]+\*\*/), routesTouching('settings')],
  ['properties ထိ route', docNum('properties routes', /\*\*properties\*\* \| \*\*([0-9၀-၉]+)\*\*/), routesTouching('properties')],
  ['users ထိ route', docNum('users routes', /\*\*users\*\* \| ([0-9၀-၉]+) \|/), routesTouching('users')],
  ['transactions ထိ route', docNum('transactions routes', /\*\*transactions\*\* \| ([0-9၀-၉]+) \|/), routesTouching('transactions')],
  ['route တစ်ခုတည်း ထိ table', docNum('single-route tables', /route တစ်ခုတည်း ထိ \| \*\*([0-9၀-၉]+) \/ [0-9၀-၉]+\*\*/), singleRouteTables],
  ['public.js ထိ table', docNum('public tables', /`public\.js` \*\*([0-9၀-၉]+)\*\*/), tablesInRoute('public.js')],

  // ၁.၄.၂ — shared/ fan-in
  ['shared/ client ဖိုင်', docNum('shared client', /\| client \| \*\*([0-9၀-၉]+) \/ [0-9၀-၉]+ \([0-9၀-၉]+%\)\*\*/), sharedClient.length],
  ['shared/ server ဖိုင်', docNum('shared server', /\| server \| \*\*([0-9၀-၉]+) \/ [0-9၀-၉]+ \([0-9၀-၉]+%\)\*\*/), sharedServer.length],
  ['shared roles.js fan-in', docNum('shared roles', /`roles\.js` ([0-9၀-၉]+)/), sharedModuleCount(serverFiles, 'roles.js')],

  // ၁.၄.၃ — context consumer
  ['SettingsContext consumer', docNum('Settings consumer', /\| `SettingsContext` \| [^|]*\| ([\d]+) \|/), clientFanIn('client/src/context/SettingsContext.jsx')],
  ['AuthContext consumer', docNum('Auth consumer', /\| `AuthContext` \| [^|]*\| ([\d]+) \|/), clientFanIn('client/src/context/AuthContext.jsx')],
  ['FavoritesContext consumer', docNum('Favorites consumer', /\| `FavoritesContext` \| [^|]*\| ([\d]+) \|/), clientFanIn('client/src/context/FavoritesContext.jsx')],

  // ၁.၄ — circular dependency (0 ဖြစ်ရမည်) နှင့် edge စုစုပေါင်း
  ['server cycle', docNum('server cycle', /\| \*\*circular dependency\*\* \| \*\*([0-9]+)\*\* \| \*\*[0-9]+\*\* \|/), countCycles(serverFiles)],
  ['client cycle', docNum('client cycle', /\| \*\*circular dependency\*\* \| \*\*[0-9]+\*\* \| \*\*([0-9]+)\*\* \|/), countCycles(clientFiles)],
  ['edge စုစုပေါင်း', docNum('edge total', /edge \*\*([\d,]+)\*\* \([\d,]+ \+ [\d,]+\)/), serverEdges + clientEdges],

  // ၁.၅ — guard မ ဖမ်းသေးသည့် ချိုးဖောက်မှု စုစုပေါင်း
  ['ချိုးဖောက်မှု စုစုပေါင်း', docNum('violations', /ချိုးဖောက်မှု ([0-9၀-၉]+)/), violations],

  // ၂.၁.၃ — collector `hourly.tsv` မှ တွက်ချက်နိုင်သည့် ကိန်း (TSV မ ရှိလျှင် skipped)
  ['traffic request စုစုပေါင်း', docNum('traffic requests', /\| request စုစုပေါင်း \| \*\*([\d,]+)\*\* \|/), tv('requests'), trafficSkip],
  ['traffic ပျမ်းမျှ rps', docNum('traffic avg rps', /\| ပျမ်းမျှ \| \*\*([\d.]+) rps\*\* · ~[\d.]+ req\/min \|/), tv('avg_rps'), trafficSkip],
  ['traffic peak rps', docNum('traffic peak rps', /\| peak rps \(၁ စက္ကန့်\) \| \*\*([\d]+) rps\*\* \|/), tv('peak_rps'), trafficSkip],
  ['traffic peak req/min', docNum('traffic peak min', /\| peak req\/min \| \*\*([\d]+)\*\* \(`[^`]+` နာရီ\)/), tv('peak_min'), trafficSkip],
  ['traffic 2xx', docNum('traffic s2xx', /\| status \| 2xx \*\*([\d]+)\*\* · 3xx \*\*[\d]+\*\* · 4xx \*\*[\d]+\*\* · 5xx \*\*[\d]+\*\*/, 1), tv('s2xx'), trafficSkip],
  ['traffic 3xx', docNum('traffic s3xx', /\| status \| 2xx \*\*[\d]+\*\* · 3xx \*\*([\d]+)\*\* · 4xx \*\*[\d]+\*\* · 5xx \*\*[\d]+\*\*/, 1), tv('s3xx'), trafficSkip],
  ['traffic 4xx', docNum('traffic s4xx', /\| status \| 2xx \*\*[\d]+\*\* · 3xx \*\*[\d]+\*\* · 4xx \*\*([\d]+)\*\* · 5xx \*\*[\d]+\*\*/, 1), tv('s4xx'), trafficSkip],
  ['traffic 5xx', docNum('traffic s5xx', /\| status \| 2xx \*\*[\d]+\*\* · 3xx \*\*[\d]+\*\* · 4xx \*\*[\d]+\*\* · 5xx \*\*([\d]+)\*\*/, 1), tv('s5xx'), trafficSkip],
  ['traffic GET', docNum('traffic get', /\| method \| GET \*\*([\d]+)\*\* · POST \*\*[\d]+\*\* \|/, 1), tv('get'), trafficSkip],
  ['traffic POST', docNum('traffic post', /\| method \| GET \*\*[\d]+\*\* · POST \*\*([\d]+)\*\* \|/, 1), tv('post'), trafficSkip],
  ['traffic probe ကိန်း', docNum('traffic probe', /\| probe\/scan \| \*\*([\d]+) \([\d.]+%\)\*\* \|/, 1), tv('probe'), trafficSkip],
  ['traffic probe %', docNum('traffic probe pct', /\| probe\/scan \| \*\*[\d]+ \(([\d.]+)%\)\*\* \|/, 1), tv('probe_pct'), trafficSkip],
  ['traffic unique IP', docNum('traffic unique ip', /\| unique IP \(အများဆုံး နာရီ\) \| \*\*([\d]+)\*\*/, 1), tv('unique_ip'), trafficSkip],
  ['traffic backfill နာရီ (TSV လိုင်း)', docNum('traffic rows', /server တွင် ([0-9၀-၉]+) နာရီ backfill ✔/), tv('total_rows'), trafficSkip],

  // §३.४ / §४.४ — guard ဖြင့် စစ်နိုင် (ကျန် ကိန်းများကို NOT_CHECKED တွင် ပြ)
  ['§၃.၄ route ထဲ raw settings SQL', docNum('s34 settings sql', /route ထဲ raw settings SQL ([0-9၀-၉]+)\*\*/), routeRawSettingsSql()],
  ['§၃.၄ icon-only ခလုတ်', docNum('s34 icon btn', /icon-only ခလုတ် \*\*([0-9၀-၉]+)\*\* ခု/), iconStats.total],
  ['§၃.၄ icon-only aria-label မ ပါ', docNum('s34 icon aria', /`aria-label` မ ပါ \*\*([0-9၀-၉]+)\*\*/), iconStats.missing.length],
  ['§၃.၄ စာသား မပါ ခလုတ် (aria-label/title မရှိ)', docNum('s34 nameless btn', /`aria-label`\/`title` မရှိ ခလုတ် \*\*([0-9၀-၉]+)\*\*/), namelessButtons.length],
  // §၂.၄/§၂.၅/§၂.၆ — in-process scheduler ကိန်း (စာတမ်း ၅ နေရာ · `index.js` static)
  ['§၁ scorecard scheduler', docNum('s1 scheduler', /in-process scheduler ([0-9၀-၉]+) ခု · per-process cache · local disk/), schedulerTimers.total],
  ['§၂.၄ B3 scheduler', docNum('s24 scheduler', /\*\*B3\*\* \| \*\*in-process scheduler ([0-9၀-၉]+) ခု\*\*/), schedulerTimers.total],
  ['§၂.၅ scheduler row', docNum('s25 scheduler', /scheduler ([0-9၀-၉]+) ခု instance တိုင်း run/), schedulerTimers.total],
  ['§၂.၆ index.js scheduler', docNum('s26 scheduler index', /in-process scheduler \*\*([0-9၀-၉]+)\*\* ခု \(process နှင့် တွဲ\)/), schedulerTimers.total],
  ['§၂.၆ deploy scheduler', docNum('s26 scheduler deploy', /in-process scheduler ([0-9၀-၉]+) ခု · single upstream/), schedulerTimers.total],
  // §၂.၅ — route SQL ဇယား ကြီးလာလျှင် နှေးခြင်းကို ကာ (WHERE/LIMIT မ ပါသော SELECT)
  ['§၂.၅ route SELECT (WHERE/LIMIT မ ပါ)', docNum('s25 unguarded select', /`WHERE` မ ပါဘဲ `LIMIT` လည်း မ ပါသော `SELECT` statement \*\*([0-9၀-၉]+)\*\* ခု/), unguardedSelects.length],
  ['§၂.၅ route SELECT multi-row (WHERE/LIMIT မ ပါ)', docNum('s25 unguarded select multi', /multi-row — aggregate\/id `=\$n` မ ဟုတ်သည့် — \*\*([0-9၀-၉]+)\*\*/), unguardedSelects.filter((u) => u.multiRow).length],
  ['§၃.၄ ဇယား row', docNum('s34 rows', /### ၃\.၄ [^\n]*row \*\*([0-9၀-၉]+)\*\*/), docTableRows('### ၃.၄ ')],
  ['§၄.၄ ဇယား row', docNum('s44 rows', /### ၄\.၄ [^\n]*row \*\*([0-9၀-၉]+)\*\*/), docTableRows('### ၄.၄ ')],

  // §၃.၃ — test ကိန်း ၂ ဖက်လုံး **static ကြေညာ** (test(/it( ကို ရေတွက်) — ရင်းမြစ် တူညီရန်
  ['§၃.၃ client test ဖိုင်', docNum('s33 client test files', /client \*\*[\d,]+\*\* test \(\*\*([\d,]+)\*\* ဖိုင် · static ကြေညာ\)/), testFiles.client],
  ['§၃.၃ client test ကြေညာ', docNum('s33 client test cases', /client \*\*([\d,]+)\*\* test \(\*\*[\d,]+\*\* ဖိုင် · static ကြေညာ\)/), testFiles.clientCases],
  ['§၃.၃ server test ဖိုင်', docNum('s33 server test files', /server \*\*[\d,]+\*\* test \(\*\*([\d,]+)\*\* ဖိုင် · static ကြေညာ\)/), testFiles.server],
  ['§၃.၃ server test ကြေညာ', docNum('s33 server test cases', /server \*\*([\d,]+)\*\* test \(\*\*[\d,]+\*\* ဖိုင် · static ကြေညာ\)/), testFiles.serverCases],
];

// ---------- self-test — anchor တစ်နေရာတည်း ကိုက်ကြောင်း guard ကိုယ်တိုင် ဖမ်းကြောင်း သက်သေ ----------
if (SELF_TEST) {
  const cases = [];
  let checked = 0;
  const t = (name, got, want) => {
    checked++;
    cases.push({ name, got, want, ok: got === want });
  };
  t('anchor ၁ ကြိမ် → ok', anchorVerdict('a 5 b', /a (\d+)/), 'ok');
  t('anchor ၀ ကြိမ် → missing', anchorVerdict('zzz', /a (\d+)/), 'missing');
  t('anchor ၂ ကြိမ် → ambiguous', anchorVerdict('a 5 b\na 6 b', /a (\d+)/), 'ambiguous');
  t('ကိန်း မတူ နှစ်နေရာ (first-match pass) → ambiguous', anchorVerdict('| x | 5 |\n| x | 999 |', /\| x \| (\d+) \|/), 'ambiguous');

  // emoji-only · accessible name မ ရှိ ခလုတ် ကို scanner က တကယ် ဖမ်းကြောင်း (§၃.၄ စစ်ချက် အသစ်)
  t('emoji-only · aria-label မ ရှိ → ဖမ်း', scanNamelessButtons('<button className="b">🔄</button>').length, 1);
  t('emoji-only · aria-label ရှိ → မ ဖမ်း', scanNamelessButtons('<button aria-label="Refresh">🔄</button>').length, 0);
  t('emoji-only · title ရှိ → မ ဖမ်း', scanNamelessButtons('<button title="Refresh">🔄</button>').length, 0);
  t('စာသား ရှိ → မ ဖမ်း', scanNamelessButtons('<button>သိမ်းမည်</button>').length, 0);
  t('{t(…)} စာသား → မ ဖမ်း', scanNamelessButtons("<button>{t('သိမ်းမည်')}</button>").length, 0);
  t('Icon component သာ → ဖမ်း', scanNamelessButtons('<button className="icon-btn"><IconX /></button>').length, 1);
  t('attr လိုင်းဆင်း + 🔄 → ဖမ်း', scanNamelessButtons('<button\n  type="button"\n  className="btn"\n>🔄</button>').length, 1);

  // icon-btn scanner — static နှင့် **template literal** နှစ်မျိုးလုံး မိကြောင်း
  // (`total/missing` ဖြင့် တိုက်သည်) — template literal ကို static regex မ မိခဲ့သည့် bug ကို ကာသည်
  const iconCase = (src) => {
    const r = scanIconButtons(src);
    return `${r.total}/${r.missing.length}`;
  };
  t('icon-btn static · aria-label ပါ → 1/0', iconCase('<button className="icon-btn" aria-label="Menu">☰</button>'), '1/0');
  t('icon-btn static · aria-label မ ပါ → 1/1', iconCase('<button className="icon-btn">☰</button>'), '1/1');
  t('icon-btn template literal · aria-label ပါ → 1/0',
    iconCase("<button className={`icon-btn bell ${open ? 'active' : ''}`} aria-label=\"x\">🔔</button>"), '1/0');
  t('icon-btn template literal · aria-label မ ပါ → 1/1',
    iconCase("<button className={`icon-btn bell ${open ? 'active' : ''}`}>🔔</button>"), '1/1');
  t('icon-btn template · onClick ထဲက `>` ရှိသည့် case → aria-label မိ → 1/0',
    iconCase('<button className="icon-btn" onClick={() => set(o => !o)} aria-label="x">☰</button>'), '1/0');
  t('icon-btn ၂ ခု (တစ်ခု label ပါ) → 2/1',
    iconCase('<button className="icon-btn" aria-label="x">a</button>\n<button className="icon-btn danger">🗑</button>'), '2/1');
  t('icon-btn မ ဟုတ်သည့် class → 0/0', iconCase('<button className="btn btn-primary" aria-label="x">a</button>'), '0/0');
  t('template ဖြစ်သော်လည်း `icon-btn` မ ပါ → 0/0', iconCase("<button className={`btn ${x}`}>a</button>"), '0/0');

  // route SELECT scanner — WHERE/LIMIT မ ပါသော query ကို တကယ် ဖမ်းကြောင်း (§၂.၅ guard)
  // `total/multiRow` ဖြင့် တိုက်သည်
  const uq = (src) => {
    const r = scanUnguardedSelects(src);
    return `${r.length}/${r.filter((x) => x.multiRow).length}`;
  };
  t('SELECT · WHERE/LIMIT မ ပါ → ဖမ်း (1/1)', uq('db.query(`SELECT * FROM t`)'), '1/1');
  t('SELECT · WHERE ပါ → မ ဖမ်း (0/0)', uq('db.query(`SELECT * FROM t WHERE id = $1`)'), '0/0');
  t('SELECT · LIMIT ပါ → မ ဖမ်း (0/0)', uq('db.query(`SELECT * FROM t LIMIT 20`)'), '0/0');
  t('SELECT · aggregate → 1/0 (multiRow မ ဟုတ်)', uq('db.query(`SELECT COUNT(*)::int AS n FROM t`)'), '1/0');
  t('SELECT · template ${} ပါ → ၁ ခုသာ (1/1)', uq('db.query(`SELECT id FROM ${tbl} ORDER BY id`)'), '1/1');
  t('SELECT · single-quoted → ဖမ်း (1/1)', uq("db.query('SELECT a FROM t')"), '1/1');
  t('INSERT → မ ဖမ်း (0/0)', uq("db.query('INSERT INTO t (a) VALUES ($1)')"), '0/0');
  t('statement ၂ ခု တစ် literal ထဲ → 2/2', uq('db.query(`SELECT 1; SELECT 2`)'), '2/2');
  t('subquery ကို သီးခြား မ ခွဲ (1/1)', uq('db.query(`SELECT * FROM (SELECT id FROM t) s`)'), '1/1');
  t('point query (WHERE + LIMIT) → 0/0', uq('db.query(`SELECT * FROM t WHERE id = $1 LIMIT 1`)'), '0/0');
  t('arch:full-scan marker ပါ (backup dump) → မ ရေတွက် (0/0)', uq('db.query(`SELECT * FROM ${t} /* arch:full-scan */`)'), '0/0');
  // 2026-12-07 — comment ထဲက စာသားကို SQL အဖြစ် မ ဖတ်ရ (routes/public/listings.js ၏ “SELECT ${…}
  // interpolation” ရှင်းလင်းချက်ကြောင့် §၂.၅ ကိန်း မှား ၁ တိုးခဲ့သည် — ကုဒ်ကို မ ပြင်၊ scanner ကို ပြင်)
  t('line comment ထဲက backtick SELECT → မ ရေတွက် (0/0)', uq('// `SELECT ${cols} FROM t` — ရှင်းလင်းချက်\ndb.query(`SELECT id FROM t WHERE id = $1`)'), '0/0');
  t('block comment ထဲက SELECT → မ ရေတွက် (0/0)', uq('/* db.query(`SELECT * FROM t`) */\nconst x = 1;'), '0/0');
  t('comment ဖုံးလျှင် ပတ်ဝန်းကျင် SQL မ ပျက် (1/1)', uq('// SELECT ${x}\ndb.query(`SELECT * FROM t`)'), '1/1');
  t("string ထဲက // ကို comment မ မှတ် ('SELECT a FROM t // x' → 1/1)", uq("db.query('SELECT a FROM t -- x')"), '1/1');
  // 🔎 FAIL ချိန် `file:line` ပြနိုင်ရန် — `at` offset ကို လိုင်း နံပါတ်အဖြစ် ပြောင်းသည့် အပိုင်း
  const lineOfAt = (src, at) => src.slice(0, at).split('\n').length;
  const posSrc = 'a();\n\nb(); db.query(`SELECT * FROM t`);';
  t('SELECT · လိုင်း နံပါတ် (၃) မှန်', lineOfAt(posSrc, scanUnguardedSelects(posSrc)[0].at), 3);
  const posSql = 'db.query(`SELECT * FROM t`)';
  t('SELECT · SELECT စာလုံး offset မှန်', posSql.slice(scanUnguardedSelects(posSql)[0].at, scanUnguardedSelects(posSql)[0].at + 6), 'SELECT');
  const twoSql = 'db.query(`SELECT 1; SELECT 2`)';
  t('statement ၂ ခု · ဒုတိယ ၏ offset ပိုကြီး', scanUnguardedSelects(twoSql)[1].at > scanUnguardedSelects(twoSql)[0].at, true);

  // scheduler timer scanner — `setInterval(` + `start<Job>(` ကို မိ/မ မိ (§၂.၄/§၂.၅/§၂.၆ guard)
  // `timers/starters/total` ဖြင့် တိုက်သည်
  const st = (src) => {
    const r = scanSchedulerTimers(src);
    return `${r.timers}/${r.starters}/${r.total}`;
  };
  t('setInterval ၂ + starter ၁ → 2/1/3', st('setInterval(a, 10);\nsetInterval(b, 20);\nstartTempSweeper();'), '2/1/3');
  t('comment ထဲက setInterval → မ ရေတွက် (0/0/0)', st('// setInterval(a, 10)\n/* startTempSweeper() */'), '0/0/0');
  t('setTimeout → မ ရေတွက် (0/0/0)', st('setTimeout(a, 10);'), '0/0/0');
  t('ကျန် start* → မ ရေတွက် (0/0/0)', st('startServer(); startApp();'), '0/0/0');
  t('starter ၃ မျိုးလုံး → 0/3/3', st('startCloudAutoBackup(); startTempSweeper(); startViewLogCleanup();'), '0/3/3');
  t('တူညီ starter ၂ ကြိမ် → 0/2/2 (ခေါ်ချက် အရေအတွက်)', st('startTempSweeper(); startTempSweeper();'), '0/2/2');

  // လက်ရှိ စာတမ်း anchor တိုင်း — ၁ ကြိမ်တည်း ✔ · ထို စာတမ်းကို ကူးပြီး ကိုက်သည့် စာသား ထပ်ထည့်လျှင်
  // guard က ambiguous ဟု ဖမ်းရမည် (first-match pass မ ဖြစ်ရ)
  for (const a of ANCHOR_REGEXES) {
    checked += 2;
    const one = anchorVerdict(DOC, a.re);
    if (one !== 'ok') {
      cases.push({ name: `anchor “${a.label}” လက်ရှိ စာတမ်း`, got: one, want: 'ok', ok: false });
    }
    const m = DOC.match(anchorsFirst(a.re));
    if (!m) continue;
    const dup = anchorVerdict(`${DOC}\n${m[0]}`, a.re);
    if (dup !== 'ambiguous') {
      cases.push({ name: `anchor “${a.label}” နှစ်နေရာ စမ်း`, got: dup, want: 'ambiguous', ok: false });
    }
  }

  // §၂.၁.၃ — TSV parser/summary ကို ဆောက်ထားသည့် TSV ဖြင့် သက်သေ
  // `--update` round trip — ကော်မာ · ဒသမ · မြန်မာ ဂဏန်း ပုံစံ ထိန်း/မ ထိန်
  // (လက်ဖြင့် synthetic TSV ဖြင့် စမ်းခဲ့သည့် ကော်မာ/ဒသမ/မြန်မာ ကိန်းများကို guard ကိုယ်တိုင် သက်သေပြ)
  const mm = (s) => String(s).replace(/[0-9]/g, (d) => MM_DIGITS[Number(d)]);
  t('format — ကော်မာ ထိန် (1,111 → 1,234)', formatLikeDocNumber('1,111', 1234), '1,234');
  t('format — ကော်မာ မ ပါလျှင် မ ထည့် (444 → 1234)', formatLikeDocNumber('444', 1234), '1234');
  t('format — ဒသမ ၃ နေရာ (0.009 → 0.014)', formatLikeDocNumber('0.009', 0.014), '0.014');
  t('format — ဒသမ ၁ နေရာ (11.1 → 62.2)', formatLikeDocNumber('11.1', 62.2), '62.2');
  t('format — မြန်မာ ဂဏန်း ထိန်', formatLikeDocNumber(mm('99'), 24), mm('24'));
  t('format — မြန်မာ + ကော်မာ', formatLikeDocNumber(mm('1,111'), 1234), mm('1,234'));
  const roundTrip = (token, value) => num(formatLikeDocNumber(token, value)) === value;
  t('round trip — ကော်မာ', roundTrip('1,111', 1234), true);
  t('round trip — ဒသမ', roundTrip('0.009', 0.014), true);
  t('round trip — ဒသမ (probe %)', roundTrip('11.1', 62.2), true);
  t('round trip — မြန်မာ ဂဏန်း', roundTrip(mm('99'), 24), true);

  const SAMPLE_TSV = [
    '# test fixture',
    'hour_utc\trequests\trps\tpeak_rps\tpeak_min\ts2xx\ts3xx\ts4xx\ts5xx\tget\tpost\tprobe\tunique_ip',
    '2026-11-24T01\t100\t0.028\t2\t50\t90\t5\t5\t0\t98\t2\t60\t4',
    '2026-11-24T02\t200\t0.056\t5\t177\t150\t20\t30\t0\t190\t10\t100\t8',
    '2026-11-25T05\t999\t0.278\t9\t99\t900\t10\t89\t0\t950\t49\t10\t2',
  ].join('\n');
  const parsed = parseHourlyTsv(SAMPLE_TSV);
  t('TSV — # / header ကျော်', parsed.length, 3);
  const w = summarizeTraffic(parsed, '2026-11-24T01', '2026-11-24T02');
  t('TSV — window request', w.requests, 300);
  t('TSV — window avg rps', w.avg_rps, 0.042);
  t('TSV — window peak rps', w.peak_rps, 5);
  t('TSV — window peak req/min', w.peak_min, 177);
  t('TSV — window 3xx', w.s3xx, 25);
  t('TSV — window probe', w.probe, 160);
  t('TSV — window probe %', w.probe_pct, 53.3);
  t('TSV — window unique IP', w.unique_ip, 8);
  t('TSV — window ပြင်ပ row မ ပါ', w.hours, 2);
  t('TSV — backfill လိုင်း စုစုပေါင်း', w.total_rows, 3);
  // စာတမ်း ကိန်း လွဲလျှင် မိ/မ မိ (anchor ဖတ် + တိုက်စစ်)
  const REQ_RE = /\| request စုစုပေါင်း \| \*\*([\d,]+)\*\* \|/;
  t('TSV — မှန် ကိန်း ကိုက်', num('| request စုစုပေါင်း | **300** |'.match(REQ_RE)[1]), 300);
  t('TSV — လွဲ ကိန်း မိ', num('| request စုစုပေါင်း | **301** |'.match(REQ_RE)[1]), 301);

  const bad = cases.filter((c) => !c.ok);
  console.log(`🧪 self-test — ${checked} ခု (anchor ${ANCHOR_REGEXES.length} × တစ်နေရာ/နှစ်နေရာ + TSV parser + --update ကော်မာ/ဒသမ/မြန်မာ round trip)`);
  for (const c of bad) console.log(`  ✖ ${c.name}: got=${c.got} want=${c.want}`);
  if (bad.length) {
    console.log(`\n❌ self-test ကျ ${bad.length} ခု — anchor guard ကို မ ကာကွယ်နိုင်`);
    process.exit(1);
  }
  console.log('✅ anchor တိုင်း စာတမ်းထဲ တစ်နေရာတည်း ကိုက် · နှစ်နေရာ ဖြစ်လျှင် ambiguous ဟု ဖမ်းမိ');
  process.exit(0);
}

// ---------- တိုက်စစ် ----------
const rows = checks.map(([label, expected, actual, opts]) => ({
  label,
  expected,
  actual,
  // TSV မ ရှိသည့် §၂.၁.၃ ကိန်း — “မ စစ်နိုင်” (FAIL မ ဟုတ် · ရှင်းရှင်း ပြ)
  skipped: Boolean(opts && opts.skip),
  ok: expected !== null && expected === actual,
}));
const failed = rows.filter((r) => !r.ok && !r.skipped);
const skipped = rows.filter((r) => r.skipped);
const anchorIssues = [
  ...missingAnchors.map((label) => ({ label, kind: 'missing', hits: 0, expected: null, actual: null, ok: false })),
  ...ambiguousAnchors.map((a) => ({ label: a.label, kind: 'ambiguous', hits: a.hits, expected: null, actual: null, ok: false })),
];

// ---------- `--pending` — untracked source စာရင်း (CI clean checkout နှင့် ကွဲနိုင်သည့် ဖိုင်) ----------
// ကိန်း ထဲ ပါပြီးဖြစ်သဖြင့် ကိန်း မ ပြန်တွက်တော့ — commit မတိုင်မီ CI ကွဲနိုင်ကြောင်း သတိပေးရန်သာ။
if (PENDING) {
  if (JSON_OUT || UPDATE || DIFF || SELF_TEST) {
    console.error('❌ `--pending` ကို `--json`/`--update`/`--diff`/`--self-test` နှင့် တွဲ၍ မ သုံးရပါ');
    process.exit(2);
  }
  if (!GIT_OK) {
    console.error('❌ `--pending` အတွက် git လိုသည် — tracked/untracked ခွဲ၍ မ ရပါ');
    process.exit(2);
  }
  let files = UNTRACKED_SOURCES;
  if (PENDING_ARG) {
    files = PENDING_ARG.slice('--pending='.length).split(',').map((s) => s.trim()).filter(Boolean);
    const bad = files.filter((f) => !UNTRACKED_SOURCES.includes(f));
    if (bad.length) {
      console.error(`❌ untracked source မ ဟုတ်သည့် ဖိုင်: ${bad.join(' · ')}`);
      console.error('   (tracked ဖြစ်ပြီးသော် · source မ ဟုတ်သော ဖိုင် ဖြစ်နိုင်)');
      process.exit(2);
    }
  }
  if (!files.length) {
    console.log('✅ untracked source ဖိုင် မ ရှိ — commit ဖြစ်လျှင် ကိန်း မ ပြောင်းပါ');
    process.exit(0);
  }
  console.log(`ℹ️ untracked source ${files.length} ဖိုင် — ကိန်း ထဲ **ပါပြီး** (working-tree):`);
  for (const f of files) console.log(`   • ${f}`);
  console.log('\n⇒ ဤဖိုင်များ commit မတိုင်မီ CI (clean checkout) တွင် မ ပါ ⇒ §၁/§၂.၁.៳ ကိန်း CI နှင့် မကိုက်နိုင် —');
  console.log('   `docs/ARCHITECTURE-REVIEW.md` ကိန်း update နှင့် အတူ commit ပါ။');
  process.exit(0);
}

// ---------- `--update` / `--diff` — §၁/§၂.၁.៳ ကိန်းကို ကုဒ်မှ တိုက်ရိုက် ညှိ ----------
// anchor တစ်ခုချင်း တစ်နေရာတည်း ကိုက်ပြီး rows[i] ↔ ANCHOR_REGEXES[i] ကို စစ်ပြီးမှ သာ ရေးသည်။
// ambiguous/missing ရှိလျှင် (သို့) ကိန်း နေရာ မ ရှာနိုင်လျှင် **တစ်ခုမှ မ ပြင်**ဘဲ ငြင်းသည်။
if (UPDATE || DIFF) {
  if (JSON_OUT) {
    console.error('❌ `--json` နှင့် `--update`/`--diff` တွဲ၍ မ သုံးရပါ');
    process.exit(2);
  }
  const refuse = (why) => {
    console.error(`❌ ကိန်း မ ညှိ — ${why}`);
    console.error('   တစ်ခုမှ မ ပြင်ပါ။ anchor/regex ကို အရင် ညှိပြီးမှ `--update` ကို ပြန် run ပါ။');
    process.exit(1);
  };
  if (missingAnchors.length) refuse(`anchor မ တွေ့ ${missingAnchors.length} ခု (${missingAnchors.join(' · ')})`);
  if (ambiguousAnchors.length) {
    refuse(`anchor နှစ်နေရာ ကိုက် ${ambiguousAnchors.length} ခု (${ambiguousAnchors.map((a) => a.label).join(' · ')})`);
  }
  if (ANCHOR_REGEXES.length !== rows.length) refuse(`anchor ${ANCHOR_REGEXES.length} ≠ စစ်ချက် ${rows.length}`);

  const edits = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const anchor = ANCHOR_REGEXES[i];
    if (!anchor || anchor.value !== row.expected) refuse(`စစ်ချက် ↔ anchor မ ကိုက်: ${row.label}`);
    if (row.skipped) continue; // TSV မ ရှိသည့် ကိန်း — မ ပြင်
    if (row.expected === row.actual) continue;
    if (!Number.isFinite(row.actual)) refuse(`${row.label}: ကုဒ်ဘက် ကိန်း မ ရ`);
    const loc = locateAnchor(DOC, anchor.re, anchor.group);
    if (!loc) refuse(`${row.label}: စာတမ်းထဲ ကိန်း နေရာ မ ရှာ (anchor/regex)`);
    const replacement = formatLikeDocNumber(loc.text, row.actual);
    if (replacement === loc.text) continue;
    edits.push({ row, anchor, loc, replacement, line: DOC.slice(0, loc.start).split('\n').length });
  }

  if (!edits.length) {
    console.log('✅ ပြင် ရန် ကိန်း မ ရှိ — §၁/§၂.၁.៳ ကိန်းများ ကုဒ်နှင့် ကိုက်နေသည်');
    process.exit(0);
  }

  const sorted = [...edits].sort((a, b) => a.loc.start - b.loc.start);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].loc.start < sorted[i - 1].loc.end) refuse('ပြင်မည့် နေရာ ၂ ခု ထပ် နေသည်');
  }

  console.log(`🔧 ကိန်း ညှိမည် — ${edits.length} ခု${UPDATE && !DIFF ? ' (ရေးမည်)' : ' (diff သာ · မ ပြင်)'}`);
  for (const e of sorted) {
    const lineStart = DOC.lastIndexOf('\n', e.loc.start - 1) + 1;
    const oldLine = DOC.slice(lineStart, DOC.indexOf('\n', e.loc.start) === -1 ? DOC.length : DOC.indexOf('\n', e.loc.start));
    const newLine = oldLine.slice(0, e.loc.start - lineStart) + e.replacement + oldLine.slice(e.loc.end - lineStart);
    const clip = (s) => (s.length > 160 ? `${s.slice(0, 160)}…` : s);
    console.log(`  L${e.line} ${e.row.label}: ${e.loc.text} → ${e.replacement}`);
    console.log(`     - ${clip(oldLine.trim())}`);
    console.log(`     + ${clip(newLine.trim())}`);
  }

  let updated = DOC;
  for (const e of [...sorted].reverse()) {
    updated = updated.slice(0, e.loc.start) + e.replacement + updated.slice(e.loc.end);
  }
  // ရေးမည့် မတိုင်မီ ပြင်ပြီးသား စာသားတွင် anchor တိုင်း တစ်နေရာတည်း · တန်ဖိုး မှန်ကြောင်း ပြန် စစ်
  for (const e of sorted) {
    if (anchorVerdict(updated, e.anchor.re) !== 'ok') refuse(`ပြင် ပြီးနောက် anchor မ ကိုက်: ${e.row.label}`);
    const m = updated.match(anchorsFirst(e.anchor.re));
    if (!m || num(m[e.anchor.group]) !== e.row.actual) refuse(`ပြင် ပြီးနောက် ကိန်း မ ကိုက်: ${e.row.label}`);
  }

  if (UPDATE && !DIFF) {
    fs.writeFileSync(DOC_PATH, updated);
    console.log(`\n✅ ရေးပြီး — ${DOC_PATH}`);
    console.log(`   စစ်ရန်: node scripts/check-arch-review-numbers.mjs (${rows.length - skipped.length}/${rows.length - skipped.length} ဖြစ်ရမည်) · changelog တွင် မှတ်တမ်း ထည့်ပါ`);
  } else {
    console.log('\n(မ ပြင်ရသေး — ရေးရန် `--diff` မပါဘဲ `--update` ကို run ပါ)');
  }
  process.exit(0);
}

if (JSON_OUT) {
  const trafficInfo = { source: traffic.source, ok: traffic.ok, reason: traffic.reason || null, window: traffic.window || null, rows: traffic.total_rows ?? null };
  console.log(JSON.stringify({ total: rows.length, checked: rows.length - skipped.length, skipped: skipped.length, failed: failed.length, rows, missingAnchors, ambiguousAnchors, untrackedSources: UNTRACKED_SOURCES, traffic: trafficInfo, notChecked: NOT_CHECKED }, null, 2));
} else {
  const out = process.stdout;
  out.write(`🧮 ARCHITECTURE-REVIEW ကိန်း တိုက်စစ် — ${rows.length} ခု (စစ်နိုင် ${rows.length - skipped.length} · ချန် ${skipped.length})\n`);
  if (REPORT) {
    for (const r of rows) {
      out.write(`  ${r.skipped ? '⏭' : r.ok ? '✔' : '✖'} ${r.label}: doc=${r.expected} · code=${r.actual ?? '—'}\n`);
    }
  }
  if (skipped.length) {
    out.write(`\n⏭ §၂.၁.၃ collector ကိန်း ${skipped.length} ခု — မ စစ်နိုင်: ${traffic.reason || 'TSV မ ရှိ'}\n`);
    out.write(`   ရှာသည့် ဖိုင်: ${traffic.source} (သို့ \`--traffic=<hourly.tsv>\` · env \`ARCH_REVIEW_TRAFFIC_TSV\`)\n`);
    out.write(`   မ စစ်နိုင်သည့် ကိန်း: ${skipped.map((r) => r.label).join(' · ')}\n`);
    out.write('   TSV မှ မ တွက်နိုင်သည့် ကိန်း (စစ်ချက် ထဲ မ ပါ): RPS ceiling 215/205/274–295/85 · p50/p95 · PDF 0.6–1.0 s · DB 20 MB · property 82/240 · 2×/3× ခန့်မှန်းချက်\n');
  }
  if (failed.length || anchorIssues.length) {
    out.write(`\n❌ မကိုက် ${failed.length} ခု${missingAnchors.length ? ` · စာတမ်း anchor မ တွေ့ ${missingAnchors.length} ခု` : ''}${ambiguousAnchors.length ? ` · anchor နှစ်နေရာ ကိုက် ${ambiguousAnchors.length} ခု` : ''}\n`);
    for (const r of failed) {
      out.write(`   • ${r.label}: စာတမ်း ${r.expected ?? '—'} ≠ ကုဒ် ${r.actual ?? '—'}\n`);
    }
    // 🔎 ကိန်း မ ကိုက်လျှင် “ဘယ်နေရာ” ကို တိုက်ရိုက် ပြသည် (မဟုတ်လျှင် grep ဖြင့် လက်ဖြင့်
    // ရှာရသည် — ကိန်း တိုးလာချိန်တွင် အဲ့ဒါက အချိန် အများဆုံး ကုန်သည့် အပိုင်း)
    // (row label ဖြင့် မ စစ်တော့ — စာသား ပြောင်းလျှင် ပြတ် သွားမည့် ချိတ်ဆက်မှု မ ထားရ)
    if (unguardedSelects.length && failed.length) {
      out.write(`\n   🔎 WHERE/LIMIT မ ပါသော SELECT ${unguardedSelects.length} ခု:\n`);
      for (const u of unguardedSelects.slice(0, 10)) {
        out.write(`      · ${u.file}:${u.line} — ${u.sql.slice(0, 110)}${u.sql.length > 110 ? '…' : ''}\n`);
      }
      if (unguardedSelects.length > 10) out.write(`      · … ကျန် ${unguardedSelects.length - 10} ခု\n`);
      out.write('      → `WHERE`/`LIMIT` ထည့်ပါ (သို့) ဇယား တစ်ခုလုံး တကယ် လိုလျှင် SQL ထဲ `/* arch:full-scan */` မှတ်ပါ\n');
    }
    for (const a of missingAnchors) out.write(`   • anchor မ တွေ့: ${a}\n`);
    for (const a of ambiguousAnchors) out.write(`   • anchor နှစ်နေရာ ကိုက် (${a.hits} ကြိမ်): ${a.label}\n`);
    out.write('\n→ ကုဒ် ပြောင်းခဲ့လျှင် `docs/ARCHITECTURE-REVIEW.md` §၁/§၂.၁.៳ ကိန်းကို ပြင်ပါ (သို့) တိုင်းတာနည်း ပြောင်းလျှင် ဤ script ကို ညှိပါ။\n');
    process.exitCode = 1;
  } else if (!REPORT) {
    out.write(`✅ စစ်နိုင်သည့် ကိန်း အားလုံး ကိုက်သည် (${rows.length - skipped.length}/${rows.length - skipped.length})\n`);
  }
  if (NOT_CHECKED.length) {
    out.write(`\nℹ️ ကုဒ်မှ မ တွက်နိုင် (မ စစ်) ${NOT_CHECKED.length} ခု — `);
    out.write(NOT_CHECKED.map((c) => c.label).join(' · '));
    out.write('\n   အကြောင်း: ');
    out.write(NOT_CHECKED.map((c) => c.why).join(' / '));
    out.write('\n');
  }
  if (UNTRACKED_SOURCES.length) {
    const shown = UNTRACKED_SOURCES.slice(0, 5).join(' · ') + (UNTRACKED_SOURCES.length > 5 ? ' · …' : '');
    out.write(`\n⚠️ untracked source ${UNTRACKED_SOURCES.length} ဖိုင် (working-tree ကိန်း ထဲ ပါသည်): ${shown}\n`);
    out.write('   commit မတိုင်မီ CI (clean checkout) တွင် ထို ဖိုင် မ ပါ ⇒ doc ကိန်း CI နှင့် ကွဲနိုင်သည် — `--pending` ဖြင့် စာရင်း ကြည့်ပါ။\n');
  }
}
