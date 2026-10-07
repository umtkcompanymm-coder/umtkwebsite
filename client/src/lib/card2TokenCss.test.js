// ============================================================
//  --card-2 design token guard — base.css + PropertyForm confirm modal
//
//  ရှေးက `var(--card-2, #f8fafc)` ကို နေရာအများအပြား (Admin confirm modal ၏ description
//  preview · social-pre · AI chat list စသည်) တွင် သုံးထားသော်လည်း `--card-2` ကို
//  **တစ်နေရာမှ မသတ်မှတ်ထား**သဖြင့် fallback (#f8fafc — အဖြူနီး) သာ အမြဲ ထွက်ခဲ့သည်။
//
//  dark mode တွင် `--text-2` သည် #c7d2e0 (ပေါ့သော) ဖြစ်သောကြောင့် အဖြူ box ပေါ်၌
//  contrast ~1.2:1 သာ ရှိရာ စာသား လုံးဝ နီးပါး မမြင်ရဖြစ်ခဲ့သည် (Admin →
//  PropertyForm → "အတည်းပြုပါ" modal ထဲက caption/description preview)။
//
//  ဤ test က token ကို light/dark နှစ်ဘီးလုံး သတ်မှတ်ထားမှုနှင့် dark တန်ဖိုးသည်
//  dark-mode စာသားနှင့် WCAG AA (≥4.5:1) မီအောင် နက်မှုကို စောင့်ကြည့်သည်။
//  (jsdom က stylesheet cascade ကို တွက်မပေးသဖြင့် CSS ကို text အဖြစ် စစ်သည် —
//   logoSizeCss.test.js / galleryTouchCss.test.js နည်းတူ။)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// မှတ်ချက် (/* … */) များ ဖယ် — မှတ်ချက်ထဲက hex များ စစ်ဆေးမှုကို လွဲမှားစေသည်
const BASE_CSS = fs
  .readFileSync(path.join(__dirname, '..', 'styles', 'base.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const FORM_JSX = fs.readFileSync(
  path.join(__dirname, '..', 'pages', 'admin', 'PropertyForm.jsx'),
  'utf8'
);

/** `selector { … }` match အားလုံးကို ပေါင်းယူ — selector တူတူ block အများအပြား ရှိနိုင်သည်
   (ဥပမာ base.css တွင် `.dark-mode {` block နှစ်ခု — skeleton tokens နှင့် main theme tokens) */
function blockOf(css, selectorRe) {
  const re = new RegExp(`${selectorRe.source}\\s*\\{([^}]*)\\}`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(css))) out.push(m[1]);
  return out.join(';');
}

/** block ထဲမှ custom property တန်ဖိုး (မရှိလျှင် null) */
function varIn(block, name) {
  const m = block.match(new RegExp(`--${name}\\s*:\\s*([^;]+);`));
  return m ? m[1].trim() : null;
}

/** `#rrggbb` → relative luminance (WCAG) */
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** ရောင်နှစ်ခုကြား contrast ratio (WCAG) */
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const rootBlock = blockOf(BASE_CSS, /:root/);
const darkBlock = blockOf(BASE_CSS, /\.dark-mode/);

describe('--card-2 token is defined for both themes', () => {
  test(':root တွင် --card-2 သတ်မှတ်ထားသည် (အဖြူနီး box)', () => {
    const light = varIn(rootBlock, 'card-2');
    expect(light, ':root ထဲ --card-2 မရှိ — var(--card-2, #f8fafc) fallback သာ ပြန်ဖြစ်နေသည်').toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(luminance(light), 'light mode --card-2 သည် ပေါ့သော (အဖြူနီး) ဖြစ်ရမည်').toBeGreaterThan(0.8);
  });

  test('.dark-mode တွင် --card-2 သတ်မှတ်ထားသည် (နက်သော box)', () => {
    const dark = varIn(darkBlock, 'card-2');
    expect(dark, '.dark-mode ထဲ --card-2 မရှိ — dark mode တွင် အဖြူ box ပြန်ဖြစ်မည်').toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(luminance(dark), 'dark mode --card-2 သည် အနက်ဘက် ဖြစ်ရမည်').toBeLessThan(0.15);
  });

  test('dark mode တွင် --card-2 ပေါ်က --text-2 စာသားသည် AA (≥4.5:1) မီသည်', () => {
    const darkCard = varIn(darkBlock, 'card-2');
    const darkText = varIn(darkBlock, 'text-2') || varIn(rootBlock, 'text-2');
    expect(darkCard && darkText).toBeTruthy();
    expect(contrast(darkCard, darkText)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('PropertyForm confirm modal သည် theme token ကို သုံးသည်', () => {
  test('description/caption preview box သည် var(--card-2) ကို သုံးသည် (အဖြူ hardcode မရှိ)', () => {
    // preview box ၏ inline style ကို တိုက်ရိုက် ဆွဲထုတ်သည် (မှတ်ချက်စာသားများနှင့် မရောစေရ)
    const m = FORM_JSX.match(/<div style=\{\{([^}]*)\}\}>\s*\{form\.description\.slice\(0, 200\)\}/);
    expect(m, 'confirm modal ထဲက description preview box မတွေ့ပါ').toBeTruthy();
    const style = m[1];
    expect(style, 'preview box နောက်ခံသည် theme token ဖြစ်ရမည်').toMatch(/background:\s*'var\(--card-2\)'/);
    expect(style, 'fallback အဖြူ (#f8fafc) hardcode ပြန်မထည့်ရ — dark mode တွင် မမြင်ရပြန်မည်').not.toMatch(/#f8fafc/i);
  });
});
