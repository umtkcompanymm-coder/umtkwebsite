// ============================================================
//  ♿ Homepage banner (`.banner-pause`) + Knowledge search (`.kn-search`) — a11y P1 guard
//  WCAG 2.2.2 (auto-advance ကို ရပ်နိုင်ရမည်) + 2.4.7 (focus visible)
//
//  · BannerSlider (Home.jsx) — auto-advance interval ကို pause/play ခလုတ်နှင့်
//    hover/focus တွင် ရပ်နိုင်ရမည် · `prefers-reduced-motion` တွင် မရွေ့ရ
//  · .kn-search input — `outline: 0` ဖြစ်သဖြင့် wrap ပေါ်တွင် `:focus-within` ring ရှိရမည်
//    (မရှိလျှင် keyboard user သည် caret မှလွဲ၍ focus ကို မမြင်ရ — 2.4.7 ကျ)
//  jsdom က `:focus-within` computed style ကို တွက်မပေးသဖြင့် (mapSearchFocusCss.test.js နည်းတူ)
//  site.css / Home.jsx ကို text အဖြစ် စစ်သည် — CSS comment များကို ဖယ်၍ စစ်သည်။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_CSS = fs
  .readFileSync(path.join(__dirname, '..', 'styles', 'site.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const HOME_JSX = fs.readFileSync(path.join(__dirname, '..', 'pages', 'public', 'Home.jsx'), 'utf8');

/** selector တစ်ခု၏ ပထမဆုံး declaration block */
function blockOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const m = SITE_CSS.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : null;
}

function decls(block) {
  return String(block || '').split(';').map((d) => d.trim()).filter(Boolean);
}
const hasDecl = (block, re) => decls(block).some((d) => re.test(d));

describe('♿ Knowledge search — keyboard focus ကို မြင်သာစွာ ပြရမည် (WCAG 2.4.7)', () => {
  it('.kn-search:focus-within — မြင်သာသော ring ရှိရမည်', () => {
    const block = blockOf('.kn-search:focus-within');
    expect(block, '.kn-search:focus-within ရှိရမည်').toBeTruthy();
    expect(hasDecl(block, /^outline-color\s*:/), 'outline-color ရှိရမည်').toBe(true);
  });

  it('.kn-search base — focus မရှိချိန် transparent outline နေရာယူထားရမည် (layout shift မဖြစ်စေရ)', () => {
    const base = blockOf('.kn-search');
    expect(base).toBeTruthy();
    expect(hasDecl(base, /^outline\s*:\s*2px\s+solid\s+transparent/)).toBe(true);
  });

  it('.kn-search input — outline ကို ဆက်ဖယ်ထားရမည် (ring နှစ်ထပ် မဖြစ်စေရ)', () => {
    const input = blockOf('.kn-search input');
    expect(input).toBeTruthy();
    expect(hasDecl(input, /^outline\s*:\s*0/)).toBe(true);
  });
});

describe('♿ Homepage banner — auto-advance ကို ရပ်နိုင်ရမည် (WCAG 2.2.2)', () => {
  it('pause/play ခလုတ် — aria-label + aria-pressed ပါရမည်', () => {
    expect(HOME_JSX).toMatch(/banner-pause/);
    expect(HOME_JSX).toMatch(/aria-pressed=\{userPaused\}/);
    expect(HOME_JSX).toMatch(/t\('ခဏရပ်မည်'\)/);
    expect(HOME_JSX).toMatch(/t\('ဆက်ဖွင့်မည်'\)/);
  });

  it('hover/focus တွင် ယာယီရပ်ခြင်း + reduced-motion တွင် မရွေ့ခြင်း logic ရှိရမည်', () => {
    expect(HOME_JSX).toMatch(/onMouseEnter=\{\(\) => setInteracting\(true\)\}/);
    expect(HOME_JSX).toMatch(/onFocusCapture=\{\(\) => setInteracting\(true\)\}/);
    expect(HOME_JSX).toMatch(/prefers-reduced-motion: reduce/);
    expect(HOME_JSX).toMatch(/if \(items\.length < 2 \|\| autoPaused\) return undefined;/);
  });

  it('.banner-pause style — touch target ≥32px + focus-visible ring ရှိရမည်', () => {
    const block = blockOf('.banner-pause');
    expect(block, '.banner-pause ရှိရမည်').toBeTruthy();
    expect(hasDecl(block, /^width\s*:\s*38px/)).toBe(true);
    expect(hasDecl(block, /^height\s*:\s*38px/)).toBe(true);
    const focus = blockOf('.banner-pause:focus-visible');
    expect(focus, '.banner-pause:focus-visible ရှိရမည်').toBeTruthy();
  });

  it('prefers-reduced-motion — Ken Burns animation ကို ရပ်ရမည်', () => {
    expect(SITE_CSS).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.banner-slide\.on \.banner-bg/);
  });
});
