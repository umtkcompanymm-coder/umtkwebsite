// ============================================================
//  i18n audit scanner — `t()` အပြင်ဘက် ကျန်နေသည့် မြန်မာစာ ရှာဖွေခြင်း
// ------------------------------------------------------------
//  ဤ module သည် **Node-only** (fs) ဖြစ်သည် — app bundle ထဲ မပါပါ။
//  `i18nCoverage.js` နည်းတူ **dependency မလိုဘဲ** ကိုယ်ပိုင် lexer ဖြင့် ဖတ်သည်
//  (comment · string · JSX text ကို ခွဲထုတ်ပြီး အဘိဓာန် key နှင့် တိုက်စစ်သည်)။
//
//  သုံးသည့်နေရာ ၂ ခု:
//    · `scripts/i18n-audit.mjs` — `npm run i18n:audit` (admin/portal audit အစီရင်ခံစာ)
//    · `i18nAudit.test.js`      — lexer/ခွဲခြားမှု guard
//
//  ⚠️ ဤ scanner သည် **candidate** ရှာသည့်အဆင့်သာ — ရလဒ်ကို လူက အတည်ပြုရမည်။
//  အဘိဓာန် key နှင့် **တိတိကျကျ** တူသည့် စာသားကိုသာ "wrap လုပ်နိုင်သည်" ဟု သတ်မှတ်သည်
//  (မဟုတ်လျှင် comment/ဒေတာ အတွင်းက စာသားများ အမှား ပါလာမည်)။
//  ⚠️ Template literal (`…${x}…`) အတွင်းပိုင်းကို ဖတ်မည် မဟုတ်ပါ — `${}` ထဲက ကုဒ်ကို
//  စာသားအဖြစ် သတ်မှတ်ထားသဖြင့် ထို အတွင်းက ဘာသာပြန် ခေါ်မှုကို ချန်သွားမည် (false negative သာ၊ false positive မဖြစ်)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { SRC_DIR, readDictionaries, sourceFiles, translatorNames } from './i18nCoverage.js';

/** audit စစ်သည့် ဖိုင် အမြစ်များ (SRC_DIR အောက်) */
export const AUDIT_DIRS = ['pages/admin', 'pages/portal'];

/**
 * admin/portal ထဲတွင် ရှိသော်လည်း audit မှ ချန်ထားသည့် ဖိုင်များ —
 * Help လက်စွဲ content (admin က တည်းဖြတ်၍ PDF ထုတ်သည့် **ဒေတာ** ဖြစ်သည် · UI chrome မဟုတ်)။
 */
export const CONTENT_FILES = new Set(['pages/admin/HelpPage.jsx', 'pages/portal/PortalHelpPage.jsx']);

/** JSX attribute အနေဖြင့် wrap ရန် ဘေးကင်းသော (UI စာသားသာ) အမည်များ */
export const SAFE_ATTRS = new Set(['placeholder', 'title', 'aria-label', 'alt']);

/** UI စာသား ပေးသည့် helper ခေါ်မှုများ (argument ကို wrap ရန်) */
export const UI_CALLS = new Set(['toast', 'alert', 'confirm', 'notify', 'showToast']);

/**
 * render ဖြစ်သည့် prop အမည်များ — `label: '…'` ကဲ့သို့ config ဇယား တန်ဖိုးများ
 * (render site က `t(item.label)` / `labelMap()` ဖြင့် ဘာသာပြန်သည်)။
 */
export const TEXT_PROPS = new Set([
  'label', 'title', 'desc', 'subtitle', 'hint', 'help', 'tooltip', 'emptyLabel', 'okText', 'cancelText',
]);

/** JSX attribute အနေဖြင့် ပေါ်သည့် စာသား (placeholder · alt · title · aria-label) */
export const TEXT_ATTRS = new Set(['placeholder', 'alt', 'title', 'aria-label']);

const MYANMAR = /[\u1000-\u109F]/;
/**
 * JSX text run တစ်ခု ဆုံးသည့် နေရာ — JSX delimiter များ + `;`
 * ⚠️ `(` `)` `,` `=` ကို **မထည့်ရ** — အဘိဓာန် key ၅၇၃ ခုတွင် `(` ပါသည် ("(မတွဲပါ)" ကဲ့သို့)၊
 * `=` ပါသည့် key ၃၄ ခု ရှိသည်။ `;` ပါသည့် key မရှိသဖြင့် `;` ကို ထည့်နိုင်သည် (ကုဒ်စာ ရောမလာစေရ)။
 */
const RUN_STOP = new Set(['{', '}', '<', '>', '"', "'", '`', ';']);

/** ကုဒ်/ဒေတာ ဟု ထင်ရသည့် string (CSS selector · URL · object dump) — UI စာသား မဟုတ် */
const CODEISH = /[\[\]{}]|:\/\/|->/;

/** line အစ offset များ (binary search ဖြင့် line number ရန် — O(n²) မဖြစ်စေရ) */
export function lineIndex(code) {
  const starts = [0];
  for (let i = 0; i < code.length; i += 1) if (code[i] === '\n') starts.push(i + 1);
  return starts;
}

/** offset → line number (1-based) */
export function lineOf(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/**
 * ကုဒ်ကို တစ်ခါ ဖတ်ပြီး —
 *   · `masked` — comment နှင့် string/template အတွင်းပိုင်းကို space ဖြင့် ဖုံးထားသည့် ကုဒ်စာ
 *   · `strings` — comment ထဲ မပါသည့် string literal များ (value + position + quote)
 * ပြန်သည်။ `masked` သည် မူရင်း စာလုံး အရေအတွက်အတိအက် တူညီသည် (position များ တိုက်ရိုက် နှိုင်းနိုင်)။
 */
export function lexSource(code) {
  const out = code.split('');
  const starts = lineIndex(code);
  const strings = [];
  const blank = (from, to) => {
    for (let k = from; k < to && k < code.length; k += 1) out[k] = code[k] === '\n' ? '\n' : ' ';
  };
  let i = 0;
  while (i < code.length) {
    const c = code[i];
    if (c === '/' && code[i + 1] === '/') {
      const eol = code.indexOf('\n', i);
      const to = eol < 0 ? code.length : eol;
      blank(i, to);
      i = to;
      continue;
    }
    if (c === '/' && code[i + 1] === '*') {
      const close = code.indexOf('*/', i + 2);
      const to = close < 0 ? code.length : close + 2;
      blank(i, to);
      i = to;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < code.length) {
        if (code[j] === '\\') { j += 2; continue; }
        if (code[j] === c) break;
        j += 1;
      }
      const end = Math.min(j, code.length);
      strings.push({
        value: code.slice(i + 1, end),
        start: i + 1,
        end,
        quote: c,
        template: c === '`',
        line: lineOf(starts, i),
      });
      blank(i, Math.min(end + 1, code.length));
      i = Math.min(end + 1, code.length);
      continue;
    }
    i += 1;
  }
  return { masked: out.join(''), strings };
}

/**
 * ကုဒ်/string/comment မဟုတ်ဘဲ **တိုက်ရိုက် ရေးထားသည့် မြန်မာစာ run** များ
 * (ဤ codebase တွင် ၎င်းသည် JSX text သာ — `{t('…')}` ဖြင့် wrap ရမည့်အပိုင်း)။
 */
export function scanTextRuns(masked) {
  const starts = lineIndex(masked);
  const runs = [];
  // တစ်ကြောင်း (line) အလိုက်၊ JSX delimiter များဖြင့် ပိုင်းထားသည့် segment များကို
  // တစ်ခါတည်း (O(n)) ဖတ်သည် — နောက်ပြန် ချဲ့ခြင်း မလုပ်သဖြင့် ဖိုင် ကြီးလျှင်လည်း မနှေးပါ။
  let lastNonWs = '';
  let segStart = 0;
  let segStartPrev = '';
  for (let i = 0; i <= masked.length; i += 1) {
    const ch = i < masked.length ? masked[i] : '\n';
    const isBreak = i === masked.length || ch === '\n' || RUN_STOP.has(ch);
    if (!isBreak) continue;

    const seg = masked.slice(segStart, i);
    if (MYANMAR.test(seg)) {
      const lead = seg.length - seg.trimStart().length;
      const inSeg = seg.slice(0, lead).replace(/\s+$/, '');
      const prevChar = inSeg ? inSeg[inSeg.length - 1] : segStartPrev;
      // ဘယ်ဘက် နယ်စည်းသည် JSX child boundary (`>` / `}`) သို့မဟုတ် စာသား၏ ဆက်လက်မှု ဖြစ်ရမည် —
      // မဟုတ်လျှင် `);` ကဲ့သို့ ကုဒ်စာ နောက်ဆက်တွဲ ဖြစ်သဖြင့် JSX text အဖြစ် မမှတ်ပါ
      const text = seg.trim();
      const bounded = prevChar === '' || prevChar === '>' || prevChar === '}' || MYANMAR.test(prevChar);
      if (bounded && text) runs.push({ text, start: segStart + lead, end: i, line: lineOf(starts, segStart + lead) });
    }

    for (const c of seg) if (!/\s/.test(c)) lastNonWs = c;
    if (i < masked.length && !/\s/.test(ch)) lastNonWs = ch;
    segStartPrev = lastNonWs;
    segStart = i + 1;
  }
  return runs;
}

/**
 * String literal တစ်ခု ဘယ်လို ခေါ်မှု/နေရာ ထဲ ရှိလဲ —
 *   `{ kind: 'wrapped' | 'ui-call' | 'attr' | 'obj' | 'array' | 'expr', name }`
 */
export function classifyString(masked, str, translators) {
  // အနီးဆုံး ၂၀၀ လုံးသာ ကြည့်သည် — ဖိုင် တစ်ခုလုံး slice လုပ်လျှင် O(n²) ဖြစ်မည်
  const window = `  ${masked.slice(Math.max(0, str.start - 200), str.start)}`.replace(/\s+$/, '');
  const before = window;
  const call = /([A-Za-z_$][\w$]*)\s*\($/.exec(before);
  if (call) {
    const name = call[1];
    if (translators.has(name)) return { kind: 'wrapped', name };
    if (UI_CALLS.has(name)) return { kind: 'ui-call', name };
    return { kind: 'expr', name };
  }
  const assign = /([A-Za-z_$][\w$-]*)\s*=$/.exec(before);
  if (assign && inTag(masked, str.start)) return { kind: 'attr', name: assign[1] };
  const prop = /([A-Za-z_$][\w$]*)\s*:$/.exec(before);
  if (prop) return { kind: 'obj', name: prop[1] };
  if (/[[,]\s*$/.test(before)) return { kind: 'array', name: null };
  return { kind: 'expr', name: null };
}

/** position တစ်ခုသည် JSX tag (`<…>`) အတွင်း ရှိသလား — အနီးဆုံး `<` / `>` ကို ကြည့်သည် */
function inTag(masked, pos) {
  for (let k = pos - 1; k >= 0 && pos - k < 4000; k -= 1) {
    const c = masked[k];
    if (c === '>' || c === ';' || c === '\n') return false;
    if (c === '<') return true;
  }
  return false;
}

/** key တစ်ခု အဘိဓာန် ၂ ခုထဲ ရှိမရှိ */
export function dictStatus(key, dicts) {
  return { hasEn: dicts.en.has(key), hasZh: dicts.zh.has(key) };
}

/**
 * ဖိုင် တစ်ခုကို စစ်ပြီး candidate များ ပြန်သည် —
 *   { file, line, key, kind, subtype, hasEn, hasZh }
 * kind —
 *   `jsx-text`  · တိုက်ရိုက် ရေးထားသည့် စာသား (အဘိဓာန်ထဲ ရှိ → wrap လုပ်နိုင်သည်)
 *   `jsx-unknown` · မြန်မာစာ run တစ်ခု ဖြစ်သော်လည်း အဘိဓာန် key မဟုတ် (partial စာကြောင်း / key အသစ် လိုသည်)
 *   `js-literal`  · JS/JSX-string literal (kind ခွဲ: wrapped/ui-call/attr/obj/array/expr)
 *   `label-read`  · JSX ထဲ `.label`/`.hint`/… ဖတ်ချက် — config label ဇယား တစ်ခုခုက လာသည့် တန်ဖိုး
 */
export function scanHardcodedFile(file, code, dicts) {
  const { masked, strings } = lexSource(code);
  const translators = translatorNames(code);
  const hits = [];

  for (const run of scanTextRuns(masked)) {
    const { hasEn, hasZh } = dictStatus(run.text, dicts);
    hits.push(withBucket({
      file,
      line: run.line,
      key: run.text,
      kind: hasEn || hasZh ? 'jsx-text' : 'jsx-unknown',
      subtype: null,
      hasEn,
      hasZh,
    }));
  }

  for (const str of strings) {
    // template literal (`…${x}…`) ကို မစစ်ပါ — `${}` ထဲက ကုဒ်ကို စာသားအဖြစ် မှတ်မိမည် (false positive)
    if (str.template || !str.value.trim() || !MYANMAR.test(str.value)) continue;
    const { kind: where, name } = classifyString(masked, str, translators);
    if (where === 'wrapped') continue;
    const { hasEn, hasZh } = dictStatus(str.value, dicts);
    hits.push(withBucket({
      file,
      line: str.line,
      key: str.value,
      kind: 'js-literal',
      subtype: CODEISH.test(str.value)
        ? 'code'
        : where === 'attr' ? `attr:${name}` : where === 'ui-call' ? `call:${name}` : where === 'obj' ? `obj:${name}` : where,
      hasEn,
      hasZh,
    }));
  }

  for (const read of scanLabelReads(masked)) {
    hits.push(withBucket({
      file, line: read.line, key: null, kind: 'label-read', subtype: read.expr, hasEn: null, hasZh: null,
    }));
  }

  hits.sort((a, b) => a.line - b.line);
  return hits;
}

/**
 * Candidate တစ်ခုကို လုပ်ဆောင်ရမည့် အစုအဝေးအလိုက် ခွဲသည် —
 *   `wrap-now`   · အဘိဓာန် key ရှိပြီး ချက်ချင်း `t()` ဖြင့် wrap လုပ်နိုင်သည် (JSX text · safe attr · UI call)
 *   `wrap-config`· အဘိဓာန် key ရှိသော်လည်း **ဇယား/array** ထဲက တန်ဖိုး — render site သို့မဟုတ် `labelMap()` ဖြင့်
 *   `needs-dict` · မြန်မာစာ ဖြစ်သော်လည်း အဘိဓာန်ထဲ မရှိ — ဘာသာပြန် အရင် ထည့်ရမည်
 *   `attr-data` · value/name ကဲ့သို့ attribute — DB ဒေတာ ဖြစ်နိုင်သဖြင့် ကိုယ်တိုင် စစ်ရမည်
 *   `code-data` · CSS selector/URL ကဲ့သို့ ကုဒ်စာသား — ဘာသာမပြန်ရ
 *   `label-read`· JSX ထဲ `.label` … ဖတ်ချက် — ဇယား ဘာသာပြန် မဖြစ်လျှင် ကျန်မည်
 */
export function bucketOf(hit) {
  if (hit.kind === 'jsx-text') return 'wrap-now';
  if (hit.kind === 'jsx-unknown') return 'needs-dict';
  if (hit.kind === 'label-read') return 'label-read';
  const has = hit.hasEn || hit.hasZh;
  if (hit.subtype === 'code') return 'code-data';
  if (hit.subtype?.startsWith('attr:')) {
    const name = hit.subtype.slice(5);
    return has && SAFE_ATTRS.has(name) ? 'wrap-now' : 'attr-data';
  }
  if (hit.subtype?.startsWith('call:')) return has ? 'wrap-now' : 'needs-dict';
  return has ? 'wrap-config' : 'needs-dict';
}

const withBucket = (hit) => ({ ...hit, bucket: bucketOf(hit) });

/**
 * JSX ထဲ `.label` / `.hint` / `.placeholder` ကဲ့သို့ config label ဖတ်ချက်များ —
 * ၎င်းတို့ လာသည့် ဇယား (`labelMap()` Proxy မဟုတ်လျှင်) ဘာသာပြန် မဖြစ်ဘဲ ကျန်နေမည်။
 */
export const LABEL_PROPS = ['label', 'emptyLabel', 'okText', 'cancelText', 'placeholder', 'hint', 'subtitle', 'help'];

export function scanLabelReads(masked) {
  const re = new RegExp(`\\{\\s*([A-Za-z_$][\\w$]*(?:\\.[A-Za-z_$][\\w$]*)?)\\.(${LABEL_PROPS.join('|')})\\s*\\}`, 'g');
  const starts = lineIndex(masked);
  const out = [];
  let m;
  while ((m = re.exec(masked))) {
    out.push({ expr: `${m[1]}.${m[2]}`, line: lineOf(starts, m.index) });
  }
  return out;
}

/** audit အတွက် ဖိုင် စာရင်း (SRC_DIR အောက် · posix path) */
export function auditFiles(dirs = AUDIT_DIRS, { includeContent = false } = {}) {
  const out = [];
  for (const dir of dirs) {
    const root = path.join(SRC_DIR, dir);
    if (!fs.existsSync(root)) continue;
    const walk = (d) => {
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, ent.name);
        if (ent.isDirectory()) walk(full);
        else if (/\.jsx?$/.test(ent.name) && !/\.test\./.test(ent.name)) {
          const rel = path.relative(SRC_DIR, full).split(path.sep).join('/');
          if (!includeContent && CONTENT_FILES.has(rel)) continue;
          out.push({ rel, abs: full });
        }
      }
    };
    walk(root);
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

/** ဖိုင်များ အားလုံးကို စစ်ပြီး `{ hits, files, failures }` ပြန်သည် */
export function scanHardcoded({ dirs = AUDIT_DIRS, includeContent = false } = {}) {
  const dicts = readDictionaries();
  const files = auditFiles(dirs, { includeContent });
  const hits = [];
  const failures = [];
  for (const { rel, abs } of files) {
    const code = fs.readFileSync(abs, 'utf8');
    try {
      hits.push(...scanHardcodedFile(rel, code, dicts));
    } catch (err) {
      failures.push({ file: rel, message: err.message });
    }
  }
  return { hits, files, failures };
}

// ------------------------------------------------------------
//  အင်္ဂလိပ်လို ကျန်နေသည့် UI စာသား (မြန်မာ mode တွင် အင်္ဂလိပ် ပေါ်နေသည့် အကြောင်းရင်း)
// ------------------------------------------------------------
//  `LangContext.t()` က `lang === 'my'` ဖြစ်လျှင် စာသားကို **အတိုင်း ပြန်** သည် (ဘာသာပြန်
//  အဘိဓာန် မဖွင့်)။ ဤ codebase ၏ key များသည် မြန်မာမူရင်း ဖြစ်သဖြင့် — key ကိုယ်တိုင်
//  အင်္ဂလိပ် ဖြစ်နေလျှင် **မြန်မာ UI တွင်လည်း အင်္ဂလိပ် အတိုင်း** ပေါ်နေမည် (အဘိဓာန်ထဲ EN/ZH
//  ရှိပါစေ — my mode က မဖတ်ပါ)။ ဤ scanner က ထို စာသားများကို ရှာသည်။
/** အင်္ဂလိပ် စာလုံး တစ်လုံး ပါသလား · ဒေတာ/ကုဒ် (URL · path · email · key) ဟု ထင်ရသလား */
const LATIN = /[A-Za-z]/;
const DATAISH = /^(?:https?:|mailto:|\/|\.|#|\w+@|\w+\.\w+$|\d[\d\s.,:/+-]*$|[A-Z0-9_]{3,}$)/;

export function scanEnglishFile(file, code, dicts) {
  const { masked, strings } = lexSource(code);
  const translators = translatorNames(code);
  const hits = [];
  for (const s of strings) {
    if (s.template) continue;
    const key = s.value.trim();
    if (!key || MYANMAR.test(key) || !LATIN.test(key) || DATAISH.test(key)) continue;
    const { kind, name } = classifyString(masked, s, translators);
    let where = null;
    if (kind === 'wrapped') where = 't()';
    else if (kind === 'obj' && TEXT_PROPS.has(name)) where = name;
    else if (kind === 'attr' && TEXT_ATTRS.has(name)) where = `attr:${name}`;
    if (!where) continue;
    hits.push({ file, line: s.line, key, where, hasEn: dicts.en.has(key), hasZh: dicts.zh.has(key) });
  }
  return hits;
}

/** `src` တစ်ခုလုံးကို စစ်ပြီး `{ hits, files }` ပြန်သည် (admin · portal · components · public အားလုံး) */
export function scanEnglishLabels(dicts = readDictionaries()) {
  const hits = [];
  const files = sourceFiles();
  for (const rel of files) {
    const code = fs.readFileSync(path.join(SRC_DIR, rel), 'utf8');
    hits.push(...scanEnglishFile(rel, code, dicts));
  }
  return { hits, files };
}

/** အင်္ဂလိပ် စာသား hit များကို ဖိုင်/key အလိုက် ရေတွက် (report အတွက်) */
export function summarizeEnglish(hits) {
  const keys = new Set(hits.map((h) => h.key));
  const byFile = new Map();
  for (const h of hits) byFile.set(h.file, (byFile.get(h.file) || 0) + 1);
  const sitesWhere = (pred) => hits.filter(pred).length;
  return {
    sites: hits.length,
    keyCount: keys.size,
    keys: [...keys].sort(),
    withEn: [...new Set(hits.filter((h) => h.hasEn).map((h) => h.key))].sort(),
    byFile: [...byFile.entries()].sort((a, b) => b[1] - a[1]),
    sitesByWhere: {
      wrapped: sitesWhere((h) => h.where === 't()'),
      props: sitesWhere((h) => TEXT_PROPS.has(h.where)),
      attrs: sitesWhere((h) => h.where.startsWith('attr:')),
    },
  };
}

/** `t`/`tr` ကို parameter အမည်အဖြစ် သုံးထားသည့် function များ (wrap လုပ်မီ ကိုယ်တိုင် စစ်ရန်) */
export function shadowingParams(code) {
  const { masked } = lexSource(code);
  const starts = lineIndex(masked);
  const out = [];
  for (const m of masked.matchAll(/\(([^()]*)\)\s*=>/g)) {
    const params = m[1].split(',').map((s) => s.trim()).filter(Boolean);
    if (params.includes('t') || params.includes('tr')) out.push({ line: lineOf(starts, m.index), params: params.join(',') });
  }
  return out;
}

/** hit များကို အစုအဝေး/ဖိုင် အလိုက် ရေတွက် (report အတွက်) */
export function summarizeHardcoded(hits) {
  const byBucket = new Map();
  const byFile = new Map();
  const bucket = (name) => {
    if (!byBucket.has(name)) byBucket.set(name, []);
    return byBucket.get(name);
  };
  for (const h of hits) {
    bucket(h.bucket).push(h);
    const f = byFile.get(h.file)
      || { total: 0, wrapNow: 0, wrapConfig: 0, needsDict: 0, attrData: 0, codeData: 0, labelReads: 0 };
    f.total += 1;
    if (h.bucket === 'wrap-now') f.wrapNow += 1;
    else if (h.bucket === 'wrap-config') f.wrapConfig += 1;
    else if (h.bucket === 'needs-dict') f.needsDict += 1;
    else if (h.bucket === 'attr-data') f.attrData += 1;
    else if (h.bucket === 'code-data') f.codeData += 1;
    else if (h.bucket === 'label-read') f.labelReads += 1;
    byFile.set(h.file, f);
  }
  return { byBucket, byFile };
}
