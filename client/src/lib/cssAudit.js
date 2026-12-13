// ============================================================
//  🧰 cssAudit — CSS ကို **text** အဖြစ် စစ်ရန် shared helper (Node-only · app bundle ထဲ မပါ)
// ------------------------------------------------------------
//  ဘာကြောင့် လိုလဲ — jsdom သည် layout, cascade, `@media` တွက်မပေးပါ။ ထို့ကြောင့် CSS guard
//  test များ (mapCornerStackCss · specCardCss · iconSizeCss · logoSizeCss …) သည် CSS ဖိုင်ကို
//  စာသားအဖြစ် ဖတ်၍ rule/declaration ကို ကိုယ်စီ regex ဖြင့် ဖြတ်နေရသည် — parser ၈ မျိုး
//  မိတ္တူ ဖြစ်နေသည်။ ဤ module က ထို parser ကို တစ်နေရာတည်း စုသည်
//  (UI regression suite: `uiRegression.test.js` က ဤ helper ကို သုံးသည်)။
//
//  ⚠️  *တကယ့်* browser layout ကို စစ်နိုင်သည့် အခြေအနေတွင် computed style/rect ဖြင့်
//      စစ်ရမည် (ဤ module သည် ၎င်း၏ အစားထိုး မဟုတ်ပါ — rule ပျောက်/ဆန့်ကျင်ခြင်းကို
//      ဖမ်းရန် ဖြစ်သည်)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** stylesheet များ ရှိသည့် ဖိုလ်ဒါ (client/src/styles) */
export const STYLE_DIR = path.resolve(HERE, '../styles');
/** စစ်လေ့ရှိသည့် stylesheet များ */
export const STYLES = ['base.css', 'site.css', 'admin.css', 'map.css', 'premium.css'];

/** repo root (client/src/lib → ၃ အဆင့် အပေါ်) — source ဖိုင်များ ဖတ်ရန် */
export const REPO_ROOT = path.resolve(HERE, '../../..');

/** `/* … *\/` မှတ်ချက်များ ဖယ် — မှတ်ချက် ထဲက “96px”/“object-fit: cover” များ စစ်ချက်ကို လွဲမှားစေသည် */
export function stripComments(css) {
  return String(css).replace(/\/\*[\s\S]*?\*\//g, '');
}

/** stylesheet ဖတ်ခြင်း (မှတ်ချက် ဖယ်ပြီး) */
export function readStyle(name, dir = STYLE_DIR) {
  return stripComments(fs.readFileSync(path.join(dir, name), 'utf8'));
}

/** repo root မှ ဖိုင် ဖတ်ခြင်း (JSX/CSS/JS — မရှိလျှင် null) */
export function readSource(rel) {
  try {
    return fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
  } catch {
    return null;
  }
}

/** ဖိုင် ရှိ/မရှိ */
export function fileExists(rel) {
  return fs.existsSync(path.join(REPO_ROOT, rel));
}

/** selector စာသားကို normalize (whitespace collapse) */
export const norm = (s) => String(s).replace(/\s+/g, ' ').trim();

/** group selector (`a, b > c`) ကို ခွဲထုတ် */
export function selectorList(selector) {
  return String(selector).split(',').map(norm).filter(Boolean);
}

/**
 * CSS ကို rule စာရင်း အဖြစ် ဖြတ်သည် — `{`/`}` depth ကို လိုက်၍ `@media` context ပါ မှတ်သည်။
 * @returns {{ selector: string, body: string, media: string|null }[]}
 */
export function rules(css) {
  const src = stripComments(css);
  const out = [];
  /** @type {{ at: string|null, sel: string|null, decls: string[] }[]} */
  const stack = [];
  let buf = '';
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '{') {
      const head = norm(buf);
      buf = '';
      const isAt = head.startsWith('@');
      stack.push({ at: isAt ? head : null, sel: isAt ? null : head, decls: [] });
      continue;
    }
    if (ch === '}') {
      const frame = stack.pop();
      if (frame && !frame.at) {
        const last = norm(buf);
        if (last) frame.decls.push(last);
        const media = stack.length ? stack.filter((s) => s.at).map((s) => s.at).pop() || null : null;
        out.push({ selector: frame.sel, body: frame.decls.join(';'), media });
      }
      buf = '';
      continue;
    }
    if (ch === ';' && stack.length && !stack[stack.length - 1].at) {
      const d = norm(buf);
      if (d) stack[stack.length - 1].decls.push(d);
      buf = '';
      continue;
    }
    buf += ch;
  }
  return out;
}

/** selector တစ်ခုနှင့် ကိုက်သည့် rule များ (group selector ထဲ ပါဝင်ခြင်းကိုပါ ရေတွက်) */
export function rulesFor(css, selector) {
  const want = norm(selector);
  return rules(css).filter((r) => selectorList(r.selector).includes(want));
}

/** selector ၏ declaration အားလုံး (rule များစွာ ရှိလျှင် `;` ဖြင့် ဆက် · မရှိလျှင် null) */
export function blockOf(css, selector) {
  const found = rulesFor(css, selector);
  return found.length ? found.map((r) => r.body).join(';') : null;
}

/** declaration block → declaration စာရင်း */
export function decls(block) {
  return String(block || '').split(';').map((d) => d.trim()).filter(Boolean);
}

/** declaration တစ်ခု၏ တန်ဖိုး (`prop: value` → `value` · မရှိလျှင် null) */
export function prop(block, name) {
  const re = new RegExp(`(?:^|;)\\s*${name}\\s*:([^;]+)`, 'i');
  const m = re.exec(String(block || ''));
  return m ? m[1].trim() : null;
}

/** declaration ရှိ/မရှိ (regex) */
export function hasDecl(block, re) {
  return decls(block).some((d) => re.test(d));
}

/** CSS တစ်ခုလုံးထဲက `:root { --x: … }` custom property များ */
export function cssVars(css) {
  const out = {};
  for (const r of rules(css)) {
    if (!/^:root\b/.test(r.selector)) continue;
    for (const d of decls(r.body)) {
      const m = /^(--[\w-]+)\s*:\s*(.+)$/.exec(d);
      if (m) out[m[1]] = m[2];
    }
  }
  return out;
}

/** stylesheet များကို တစ်ခုတည်း စာသား အဖြစ် စုသည် (ရွေးချယ်နိုင်သည်) */
export function allStyles(names = STYLES) {
  return names.map((n) => readStyle(n)).join('\n');
}
