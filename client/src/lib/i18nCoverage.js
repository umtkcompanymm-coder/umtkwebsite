// ============================================================
//  i18n coverage scanner — `t(မြန်မာ…)` key ↔ dictionary key
// ------------------------------------------------------------
//  ဤ module သည် **Node-only** (fs) ဖြစ်သည် — app bundle ထဲ မပါပါ။
//  သုံးသည့်နေရာ ၂ ခု:
//    · `i18nCoverage.test.js` (vitest guard — CI မှ run သည်)
//    · `scripts/i18n-coverage-baseline.mjs` (baseline ပြန်ထုတ်သည့် script)
//
//  ဘာကို ရှာသည်လဲ —
//   (က) `t('…')` / `tr('…')` / `T('…')` ကဲ့သို့ ဘာသာပြန် ဖွင့်သည့် ခေါ်မှု အားလုံးထဲက
//       **မြန်မာစာ literal** (နောက်ထပ် `+` ဖြင့် ဆက်ထားသည့် partial များ ချန်)
//   (ခ) ဘာသာပြန် အဘိဓာန် key များ — lang-en.js · lang-zh.js (lazy) + LangContext.jsx
//       ထဲက EN_SITE · ZH_SITE (first paint)။ Runtime က `dicts[lang] → SITE_DICTS[lang]`
//       အစီအစဉ်အတိုင်း ရှာသဖြင့် နှစ်ခုလုံးကို ပေါင်းစည်းစစ်သည်။
//
//  ⚠️ alias — `const { t: tr } = useLang()` ဖြင့် နာမည်ပြောင်းထားသည့် ခေါ်မှု (510 ×
//     admin စာမျက်နှာများတွင် `tr(...)`) ကို လွတ်လျှင် guard သည် အဓိကအပိုင်းကို
//     လုံးဝ မစစ်တော့ပါ — ထို့ကြောင့် ဖိုင် တစ်ခုချင်း၏ alias ကို ဖတ်ပြီး အမည်စာရင်း ထည့်သည်။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** `client/src` */
export const SRC_DIR = path.join(HERE, '..');
/** `client/src/context` — အဘိဓာန် ဖိုင်များ ရှိရာ */
export const CONTEXT_DIR = path.join(SRC_DIR, 'context');
/** ratchet baseline (ဤဖိုင်) */
export const BASELINE_FILE = path.join(HERE, 'i18nCoverage.baseline.json');

// ------------------------------------------------------------
//  အပိုင်း ၁ — ဖောက်သည် တိုက်ရိုက် မြင်ရသည့် (strict) ဖိုင်များ
//  ဤဖိုင်များတွင် ဘာသာပြန် **လုံးဝ** လွတ်မကျရ — baseline ဖြင့် ဖုံးလို့ မရပါ။
//  (ကျန် admin/portal များသည် တစ်ခုချင်း ဘာသာပြန် ဖြည့်နေဆဲ ဖြစ်သဖြင့် ratchet — အောက်တွင်)
// ------------------------------------------------------------
export const STRICT_PREFIXES = ['pages/public/', 'pages/Login.jsx', 'pages/ResetPassword.jsx'];

/** SRC_DIR အောက် ဖိုင် path (posix) — strict scope ထဲ ပါ/မပါ */
export function isStrict(file) {
  return STRICT_PREFIXES.some((p) => file === p || file.startsWith(p));
}

// ------------------------------------------------------------
//  အပိုင်း ၂ — ကုဒ် ဖတ်ခြင်း
// ------------------------------------------------------------
/** မြန်မာ စာလုံး (U+1000–U+109F) တစ်လုံးမှ ပါသလား */
const MYANMAR = /[\u1000-\u109F]/;

/** မူရင်း ခေါ်မည် အမည်များ (alias များကို ဖိုင် တစ်ခုချင်း ဖတ်ပြီး ထပ်ထည့်သည်) */
const DEFAULT_CALLEES = ['t', 'T', 'tr', 'translate', 'tf', '_t'];

/**
 * ထို ဖိုင်တွင် ဘာသာပြန် ဖွင့်သည့် အမည်များ —
 *   · `const { t: tr } = useLang()`  → `tr`
 *   · `const tr = t` / `const x = T` → `x`
 */
export function translatorNames(code) {
  const names = new Set(DEFAULT_CALLEES);
  for (const m of code.matchAll(/\bt\s*:\s*([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  for (const m of code.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:t|T)\b/g)) names.add(m[1]);
  return names;
}

/**
 * quote တစ်ခုမှ စပြီး literal တန်ဖိုး (escape ဖြေပြီး) + ပြီးဆုံးသည့် index ကို ပြန်သည်။
 * JSX/JS သည် escape များကို တကယ် ဖြေသဖြင့် `\u200b` (ZWSP) ပါသည့် key များလည်း ကိုက်သည်။
 */
export function readLiteral(code, start) {
  const quote = code[start];
  let out = '';
  let i = start + 1;
  while (i < code.length) {
    const c = code[i];
    if (c === '\\') {
      const n = code[i + 1];
      if (n === 'u' && /^[0-9a-fA-F]{4}$/.test(code.slice(i + 2, i + 6))) {
        out += String.fromCharCode(parseInt(code.slice(i + 2, i + 6), 16));
        i += 6;
        continue;
      }
      if (n === 'x' && /^[0-9a-fA-F]{2}$/.test(code.slice(i + 2, i + 4))) {
        out += String.fromCharCode(parseInt(code.slice(i + 2, i + 4), 16));
        i += 4;
        continue;
      }
      out += n === 'n' ? '\n' : n === 't' ? '\t' : n;
      i += 2;
      continue;
    }
    if (c === quote) return { value: out, end: i + 1 };
    out += c;
    i += 1;
  }
  return { value: out, end: i };
}

const lineAt = (code, index) => code.slice(0, index).split('\n').length;

/**
 * ကုဒ် တစ်ဖိုင်ထဲက ဘာသာပြန် ခေါ်မှုများမှ မြန်မာစာ key များ → `[{ key, line }]`
 * ချန်ထားသည်များ — member call (`obj.t()`), template literal, ကိန်းရင်း (variable),
 * `t('က' + x)` ကဲ့သို့ `+` ဖြင့် ဆက်ထားသည့် partial (မြန်မာစာ မပြည့်သဖြင့် key မဟုတ်)။
 */
export function scanCode(code) {
  const names = translatorNames(code);
  const out = [];
  const re = /([A-Za-z_$][\w$]*)\s*\(/g;
  let m;
  while ((m = re.exec(code))) {
    if (!names.has(m[1])) continue;
    if (code[m.index - 1] === '.') continue; // member call — t() မဟုတ်
    let i = re.lastIndex;
    while (i < code.length && /\s/.test(code[i])) i += 1;
    const quote = code[i];
    if (quote !== "'" && quote !== '"') continue; // backtick/variable → မစစ်နိုင်
    const lit = readLiteral(code, i);
    let j = lit.end;
    while (j < code.length && /\s/.test(code[j])) j += 1;
    if (code[j] === '+') continue; // ဆက်စပ်နေသည့် အပိုင်းအစ — key မဟုတ်
    if (!MYANMAR.test(lit.value)) continue;
    out.push({ key: lit.value, line: lineAt(code, m.index) });
  }
  return out;
}

/** `client/src` အောက် စစ်ရမည့် ဖိုင်များ (အဘိဓာန် · test ဖိုင်များ ချန်) */
export function sourceFiles() {
  const out = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name !== '__tests__' && ent.name !== 'node_modules') walk(full);
      } else if (/\.(jsx?|mjs)$/.test(ent.name)) {
        if (/^lang-.*\.js$/.test(ent.name) || /\.test\./.test(ent.name)) continue;
        out.push(path.relative(SRC_DIR, full).split(path.sep).join('/'));
      }
    }
  };
  walk(SRC_DIR);
  return out.sort();
}

/** `src` တစ်ခုလုံးမှ သုံးနေသည့် key များ → `[{ key, file, line }]` */
export function scanUsedKeys() {
  const used = [];
  for (const file of sourceFiles()) {
    const code = fs.readFileSync(path.join(SRC_DIR, file), 'utf8');
    for (const hit of scanCode(code)) used.push({ ...hit, file });
  }
  for (const hit of optionLabelValues()) used.push(hit);
  return used;
}

// ------------------------------------------------------------
//  အပိုင်း ၂+ — ရွေးချယ်စရာ (option) label များ — `Labels.jsx`
// ------------------------------------------------------------
//  `FEATURE_OPTIONS` · `DOC_TYPE_OPTIONS` ကဲ့သို့ array များ၏ တန်ဖိုးသည် **DB ထဲ ရောက်သည့်
//  မြန်မာမူရင်း** ဖြစ်သဖြင့် `t('…')` ဖြင့် တိုက်ရိုက် ရေးလို့ မရပါ — UI မှာ `T(v)` / `labelOptions()`
//  ဖြင့် ဘာသာပြန်သည်။ ထို့ကြောင့် regex scan (`t('…')`) က ဤစာသားများကို **လုံးဝ မမြင်ပါ** —
//  အဘိဓာန် မထည့်မိလျှင် dropdown/badge များတွင် မြန်မာစာ ကျန်နေမည် (doc_type · features မျိုး)။
//  ဤ function က `Labels.jsx` ထဲက မြန်မာစာ literal အားလုံးကို ရွေးချယ်စရာ label အဖြစ် သတ်မှတ်သည်
//  (ထို ဖိုင်သည် constants ဖိုင်သာ ဖြစ်သဖြင့် မြန်မာစာ literal တိုင်း = UI မှာ ပေါ်သည့် စာသား)။
export const LABELS_FILE = 'components/Labels.jsx';

export function optionLabelValues() {
  const code = stripLineComments(fs.readFileSync(path.join(SRC_DIR, LABELS_FILE), 'utf8'));
  const out = [];
  const re = /'([^'\\]*)'/g;
  let m;
  while ((m = re.exec(code))) {
    const key = renderedLabel(m[1]);
    if (!MYANMAR.test(key)) continue;
    out.push({ key, line: lineAt(code, m.index), file: LABELS_FILE });
  }
  return out;
}

/**
 * `'banner:ပင်မစာမျက်နှာ Banner (slider)'` — placement စာရင်း (key:label) ပုံစံ။ Runtime က
 * (placementLabel) **`:` နောက်ပိုင်းသာ** ဘာသာပြန်သဖြင့် guard ကလည်း ထို အပိုင်းကို ယူသည် —
 * မဟုတ်လျှင် အဘိဓာန်ထဲ တစ်ခါမှ ရှာမည် မဟုတ်သည့် key ကို "ဘာသာပြန် လိုသည်" ဟု မှားတောင်းမည်။
 */
function renderedLabel(literal) {
  const i = literal.indexOf(':');
  if (i < 1) return literal;
  const head = literal.slice(0, i);
  if (!/^[\w-]+$/.test(head) || MYANMAR.test(head)) return literal;
  return literal.slice(i + 1);
}

/** `//` comment line များကို ဖယ်သည် (မှတ်ချက်ထဲက စာသားကို label မှတ်မိခြင်း မဖြစ်စေရ) */
function stripLineComments(source) {
  const blank = (s) => ' '.repeat(s.length);
  return source
    .split('\n')
    .map((line) => {
      const i = line.indexOf('//');
      if (i < 0) return line;
      // URL ('https://…') ကို comment အစ မမှတ်မိစေရ — စာလုံးတစ်ခု၏ အတွင်းဖြစ်လျှင် မဖျက်ပါ
      if (i > 0 && !/[\s,;({[=:]/.test(line[i - 1])) return line;
      return line.slice(0, i) + blank(line.slice(i));
    })
    .join('\n');
}

// ------------------------------------------------------------
//  အပိုင်း ၃ — အဘိဓာန် key များ
// ------------------------------------------------------------
// `  'မြန်မာ': 'English',` — langKeys.test.js နှင့် တူညီသော format (indent ကို တင်းကြပ် မစစ်)
const KEY_RE = /^\s+['"](.*?)['"]\s*:/;

/**
 * ဖိုင်/block တစ်ခုထဲက key များ
 * ⚠️ key ကို readLiteral ဖြင့် ဖတ်သည် — scanner (scanUsedKeys) ကလည်း escape ဖြေပြီးမှ နှိုင်းသဖြင့်
 * `\n` (new-line) · `\u200b` စသည့် escape ပါ key များ နှစ်ဘက် တူညီစွာ decode ဖြစ်ရမည်။
 */
export function dictionaryKeys(source) {
  const keys = new Set();
  for (const raw of source.split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (!KEY_RE.test(line)) continue;
    const qIdx = line.search(/['"]/);
    if (qIdx < 0) continue;
    keys.add(readLiteral(line, qIdx).value);
  }
  return keys;
}

/** LangContext.jsx ထဲက `const NAME = { … };` block (line number ကို hard-code မလုပ်ပါ) */
export function siteDictSource(src, name) {
  const start = src.indexOf(`const ${name} = {`);
  if (start < 0) throw new Error(`LangContext.jsx တွင် \`const ${name} = {\` ကို ရှာမတွေ့ပါ`);
  const end = src.indexOf('\n};', start);
  if (end < start) throw new Error(`${name} object ရဲ့ အဆုံး \`};\` ကို ရှာမတွေ့ပါ`);
  return src.slice(start, end);
}

/** runtime က ရှာသည့် နေရာ အားလုံး (lazy dict + first-paint dict) */
export function readDictionaries() {
  const read = (f) => fs.readFileSync(path.join(CONTEXT_DIR, f), 'utf8');
  const ctx = read('LangContext.jsx');
  // English dict က ၂ ပိုင်း ခွဲထားသည် (lang-en.js = website · lang-en-admin.js = admin/portal)
  // — runtime တွင် provider က ပေါင်းသဖြင့် coverage စစ်ချိန်တွင်လည်း ပေါင်းစည်းစစ်ရသည်
  const en = dictionaryKeys(read('lang-en.js'));
  for (const k of dictionaryKeys(read('lang-en-admin.js'))) en.add(k);
  const zh = dictionaryKeys(read('lang-zh.js'));
  for (const k of dictionaryKeys(siteDictSource(ctx, 'EN_SITE'))) en.add(k);
  for (const k of dictionaryKeys(siteDictSource(ctx, 'ZH_SITE'))) zh.add(k);
  return { en, zh };
}

// ------------------------------------------------------------
//  အပိုင်း ၄ — baseline (ratchet)
// ------------------------------------------------------------
export const BASELINE_NOTE =
  'i18n coverage ratchet — ဤစာရင်းထဲက key များသည် ဘာသာပြန် မရှိသေးသည့် '
  + 'ရှိရင်းစွဲ အကြွေး (admin/portal) များသာ။ တစ်ခုချင်း ဘာသာပြန် ဖြည့်ပြီး '
  + '`npm run i18n:baseline` ဖြင့် **ဖျက်** သွားရမည် — ထပ်ထည့် ခွင့် မရှိပါ (CI က ဖမ်းသည်)။ '
  + 'ဖောက်သည် မြင်ရသော စာမျက်နှာများ (pages/public) က baseline မထည့်ရ — ထို အပိုင်းသည် လုံးဝ လွတ်ကျ ခွင့် မရှိ။';

/** လက်ရှိ source ↔ အဘိဓာန် ကွာဟမှု (strict / ratchet ခွဲပြီး) */
export function computeMissing() {
  const { en, zh } = readDictionaries();
  const used = scanUsedKeys();
  const missingEn = [];
  const missingZh = [];
  const strictMissing = [];
  for (const hit of used) {
    const needsEn = !en.has(hit.key);
    const needsZh = !zh.has(hit.key);
    if (needsEn) missingEn.push(hit);
    if (needsZh) missingZh.push(hit);
    if ((needsEn || needsZh) && isStrict(hit.file)) strictMissing.push(hit);
  }
  return { used, en, zh, missingEn, missingZh, strictMissing };
}

export function readBaseline() {
  if (!fs.existsSync(BASELINE_FILE)) return { missingEn: [], missingZh: [] };
  const raw = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'));
  return { missingEn: raw.missingEn || [], missingZh: raw.missingZh || [] };
}

/**
 * baseline ကို လက်ရှိ အခြေအနေအတိုင်း ပြန်ရေးသည်။
 * ⚠️ strict (ဖောက်သည် မြင်ရသည့်) ဖိုင်များတွင် လွတ်နေသေးလျှင် **မရေးပါ** — baseline သည်
 * ထို အပိုင်းကို ဖုံးလို့ မရသဖြင့် တိတ်တဆိတ် ဝှက်ထားခြင်း မဖြစ်စေရ။
 */
export function writeBaseline(compute = computeMissing()) {
  if (compute.strictMissing.length) {
    const sample = compute.strictMissing.slice(0, 8)
      .map((h) => `  ${h.file}:${h.line}  ${h.key}`).join('\n');
    throw new Error(
      `ဖောက်သည် မြင်ရသည့် စာမျက်နှာ ${compute.strictMissing.length} နေရာတွင် ဘာသာပြန် လွတ်နေသည် — `
      + `baseline မထည့်ရပါ (အဘိဓာန်တွင် ဖြည့်ပါ):\n${sample}`,
    );
  }
  const uniq = (hits) => [...new Set(hits.map((h) => h.key))].sort();
  const body = {
    note: BASELINE_NOTE,
    missingEn: uniq(compute.missingEn),
    missingZh: uniq(compute.missingZh),
  };
  fs.writeFileSync(BASELINE_FILE, JSON.stringify(body, null, 2) + '\n');
  return body;
}
