// ============================================================
//  🅰️ Company Name font — Helvetica + Bold guard
// ------------------------------------------------------------
//  တောင်းဆိုချက် — “Helvetica ကို Company Name မှာ သုံးရန် · Company Name ကို Bold တင်နိုင်ရန်”.
//  Helvetica @font-face ရှိသော်လည်း ကုမ္ပဏီအမည် ပြသည့် နေရာ ၆ ခုက "Pyidaungsu" သို့ ပြန်ပြောင်းခံရဖူးသဖြင့်
//  (၂၀၂၆-၁၁-၁၇ တွင် တွေ့ — font ဖိုင် ရှိပေမဲ့ တစ်နေရာမှ မ သုံး) CSS မှ မပျောက်စေရန် ဤ test က ကာထားသည်.
//
//  jsdom က computed style မတွက်သဖြင့် CSS ဖိုင်များကို text အဖြစ် စစ်သည် (plotLabelCss.test.js နည်းတူ).
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const dir = path.dirname(fileURLToPath(import.meta.url));

/** CSS ဖိုင် ဖတ်၍ မှတ်ချက် (/* … *​/) များ ဖယ်သည် */
function readCss(name) {
  let s = fs.readFileSync(path.join(dir, '..', 'styles', name), 'utf8');
  let out = '';
  let i = 0;
  while (i < s.length) {
    const a = s.indexOf('/*', i);
    if (a === -1) { out += s.slice(i); break; }
    out += s.slice(i, a);
    const b = s.indexOf('*/', a + 2);
    if (b === -1) break;
    i = b + 2;
  }
  return out;
}

const BASE = readCss('base.css');
const SITE = readCss('site.css');
const ADMIN = readCss('admin.css');
const ALL = [BASE, SITE, ADMIN].join('\n');

/** selector ၏ ပထမဆုံး declaration block (ရှာမတွေ့လျှင် null) */
function blockOf(css, selector) {
  const at = css.indexOf(selector + ' {');
  if (at === -1) return null;
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open + 1);
  if (open === -1 || close === -1) return null;
  return css.slice(open + 1, close);
}
/** block တွင် `name: value` ပါ/မပါ */
function hasDecl(block, name, valuePrefix) {
  const decls = String(block || '').split(';').map((d) => d.trim());
  return decls.some((d) => {
    const c = d.indexOf(':');
    if (c === -1) return false;
    if (d.slice(0, c).trim() !== name) return false;
    return valuePrefix ? d.slice(c + 1).trim().startsWith(valuePrefix) : true;
  });
}

describe('🅰️ Company Name — Helvetica + Bold', () => {
  it('`--brand-font` token ရှိရမည် — Helvetica ပထမ · မြန်မာ အတွက် Pyidaungsu fallback', () => {
    const at = BASE.indexOf('--brand-font:');
    expect(at, '--brand-font မရှိ').toBeGreaterThan(-1);
    const stack = BASE.slice(at, BASE.indexOf(';', at));
    expect(stack).toContain('"Helvetica"');
    expect(stack.indexOf('"Helvetica"')).toBeLessThan(stack.indexOf('"Pyidaungsu"'));
  });

  it('Helvetica @font-face သည် 400–800 weight range ဖြင့် ကြေညာရမည် (Bold တင်နိုင်ရန်)', () => {
    const at = BASE.indexOf('font-family: "Helvetica"');
    expect(at, 'Helvetica @font-face မရှိ').toBeGreaterThan(-1);
    const block = BASE.slice(BASE.lastIndexOf('{', at), BASE.indexOf('}', at));
    expect(hasDecl(block, 'font-weight', '400 800')).toBe(true);
  });

  it('ကုမ္ပဏီအမည် ပြသည့် နေရာ အားလုံး `var(--brand-font)` ကို သုံးရမည်', () => {
    const spots = [
      [SITE, '.site-logo span'],
      [SITE, '.foot-brand h2'],
      [SITE, '.brand-hero-name'],
      [ADMIN, '.sidebar-brand .name'],
      [ADMIN, '.admin-topbar .page-title'],
      [BASE, '.pl-brand-name'],
    ];
    for (const [css, sel] of spots) {
      const block = blockOf(css, sel);
      expect(block, sel + ' rule မရှိ').toBeTruthy();
      expect(hasDecl(block, 'font-family', 'var(--brand-font)'), sel + ' သည် --brand-font မ သုံး').toBe(true);
    }
  });

  it('ထို နေရာများတွင် font-weight (Bold) သတ်မှတ်ထားရမည်', () => {
    const spots = [
      [SITE, '.site-logo span'],
      [SITE, '.foot-brand h2'],
      [SITE, '.brand-hero-name'],
      [ADMIN, '.sidebar-brand .name'],
      [ADMIN, '.admin-topbar .page-title'],
      [BASE, '.pl-brand-name'],
    ];
    for (const [css, sel] of spots) {
      const block = blockOf(css, sel);
      const bold = ['700', '800', '900'].some((w) => hasDecl(block, 'font-weight', w));
      expect(bold, sel + ' font-weight မ ရှိ').toBe(true);
    }
  });

  it('`font-family: "Helvetica"` ကို တိုက်ရိုက် မ ရေးရ — token မှတဆင့်သာ', () => {
    // @font-face ၏ ကြေညာချက် တစ်ခုသာ ခွင့်ပြု (ကျန် နေရာ အားလုံး `var(--brand-font)`)
    const hits = ALL.split('font-family: "Helvetica"').length - 1;
    expect(hits).toBe(1);
  });
});
