// ============================================================
//  🏷 `.plot-label` — CSS ဗဟိုချက်ချိန် guard (forced reflow ကာကွယ်ရေး)
// ------------------------------------------------------------
//  PlotsLayer သည် label (Leaflet permanent tooltip) တစ်ခုစီ၏ `_setPosition` ကို
//  **offsetWidth/Height မဖတ်**သည့် function ဖြင့် အစားထိုးသည် (@see plotLabelDom.js)။
//  ထို function က ဗဟိုချက်ချိန်ခြင်းကို လုံးဝ မလုပ်တော့သဖြင့် **CSS က လုပ်ရမည်** —
//  `.plot-label { translate: -50% -50% }` (Leaflet က `transform` ဖြင့် နေရာချသည် —
//  `translate` သည် သီးခြား property ဖြစ်သဖြင့် နှစ်ခု ပေါင်းလုပ်သည်)။
//
//  ⚠️ CSS နှင့် JS သည် တစ်နေရာတည်း (plotLabelDom.LABEL_CENTER_CSS) မှ ဆင်းသက်သည် မဟုတ်သဖြင့်
//  တစ်ဖက်တည်း ပြင်လျှင် label များ ဗဟိုချက် လွဲသွားမည်။ ဤ test က ထို ချိတ်ဆက်မှုကို စက်ဖြင့် စစ်သည်။
//
//  jsdom က layout/computed style မတွက်သဖြင့် map.css ကို text အဖြစ် စစ်သည်
//  (mapCornerStackCss.test.js နည်းတူ)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { haloStrokeOf, LABEL_CENTER_CSS } from './plotLabelDom.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// မှတ်ချက် (/* … */) များကို ဖယ်သည် — မဟုတ်လျှင် မှတ်ချက်ထဲက စာသားများ စစ်ဆေးမှုကို လွဲမှားစေသည်
const MAP_CSS = fs
  .readFileSync(path.join(__dirname, '..', 'styles', 'map.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

/** selector တစ်ခု၏ ပထမဆုံး declaration block */
function blockOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const m = MAP_CSS.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : null;
}

const decls = (block) => String(block || '').split(';').map((d) => d.trim()).filter(Boolean);
const hasDecl = (block, re) => decls(block).some((d) => re.test(d));

describe('🏷 .plot-label — CSS ဗဟိုချက်ချိန် (forced reflow ကာကွယ်ရေး)', () => {
  it('.plot-label တွင် translate: -50% -50% ရှိရမည် (plotLabelDom.LABEL_CENTER_CSS နှင့် တူ)', () => {
    const block = blockOf('.plot-label');
    expect(block, '.plot-label rule ရှိရမည်').toBeTruthy();
    expect(decls(block)).toContain(`translate: ${LABEL_CENTER_CSS}`);
  });

  it('.plot-label တွင် transform ကို ကိုယ်တိုင် မရေးရ — Leaflet ၏ transform (နေရာချခြင်း) ကို လွှမ်းမည်', () => {
    const block = blockOf('.plot-label');
    expect(hasDecl(block, /^transform\s*:/)).toBe(false);
  });

  it('translate သည် `.plot-label` တွင်သာ — ယေဘုယျ `.leaflet-tooltip` တွင် မပါရ (အခြား tooltip မလွဲစေရ)', () => {
    const generic = blockOf('.leaflet-tooltip');
    expect(generic, '.leaflet-tooltip rule ရှိရမည်').toBeTruthy();
    expect(hasDecl(generic, /^translate\s*:/)).toBe(false);
  });

  it('offset ချိန်ညှိမှု (margin) နှင့် မထိကြ — label offsetX/offsetY ဆက်အလုပ်လုပ်ရမည်', () => {
    // offset များသည် JS က marginLeft/marginTop ဖြင့် ရေးသည် — CSS က margin ကို ပြန်မလွှမ်းရ
    const block = blockOf('.plot-label');
    expect(hasDecl(block, /^margin\s*:\s*0/)).toBe(true);
    expect(blockOf('.plot-label::before')).toBeTruthy(); // Leaflet ၏ မြှား (ကွက်လေး) ပိတ်ထားဆဲ
  });

  it('PlotsLayer က label အားလုံးကို `plot-label` class ဖြင့် ချိတ်ရမည် (area label လည်း ပါ)', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'components', 'PlotsLayer.jsx'), 'utf8');
    expect(src).toMatch(/className: `plot-label\$\{set\.kind === 'plot' \? '' : ' plot-label-area'\}`/);
  });
});

// 🖍 ၂၀၂၆-၁၁-၁၆ — “နံပါတ် အနားလိုက်က stroke ထားချင်တာပါ” → halo ကို text-shadow (blur) မှ
// `-webkit-text-stroke` သို့ ပြောင်း။ အပြင် ဘက် `haloWidth` px ရရန် ၂× ပေးရသည်။
// `paint-order: stroke fill` (စာ မပါးစေရ) က label တိုင်း တူညီသဖြင့် `.plot-label` CSS ထဲ တစ်နေရာတည်း —
// JS က inline မ ရေးသဖြင့် CSS မှ မပျောက်စေရန် ဤ test က ကာထားသည်။
describe('🖍 နံပါတ် အနားလိုက် (halo) — stroke', () => {
  it('halo 2px အဖြူ → stroke 4px အဖြူ', () => {
    expect(haloStrokeOf('#ffffff', 2)).toBe('4px #ffffff');
  });

  it('အထူ ကိန်း စာသား ("3") / ဒသမ (1.5) ကိုလည် မှန် ပြောင်း', () => {
    expect(haloStrokeOf('#000', '3')).toBe('6px #000');
    expect(haloStrokeOf('#000', 1.5)).toBe('3px #000');
  });

  it('အထူ 0 · အရောင် ဗလာ · တန်ဖိုး မရှိ → ဗလာ (အနားလိုက် ပိတ် · ဟောင်း ရှင်းရန်)', () => {
    expect(haloStrokeOf('#fff', 0)).toBe('');
    expect(haloStrokeOf('', 3)).toBe('');
    expect(haloStrokeOf(null, null)).toBe('');
  });

  it('.plot-label တွင် paint-order: stroke fill ရှိရမည် (JS က မ ရေးတော့သဖြင့် ဤနေရာမှ သာ)', () => {
    expect(decls(blockOf('.plot-label'))).toContain('paint-order: stroke fill');
  });
});
