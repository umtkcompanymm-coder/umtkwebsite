// ============================================================
//  🔍 မြေပုံ ရှာဖွေရေး ဝင်း (`.map-search-input-wrap`) — focus အစိမ်း ကွက်ကြီး guard
//
//  ⚠️ မူလ အခြေအနေ (bug · ၂၀၂၆-၁၀-၀၈ တွင် အသုံးပြုသူ တိုင်လာသည်):
//    „အဲ့ Search မှာ စာရိုက်ဖို့ Courser ချလိုက်ရင် အဲ့ Selection Box အစိမ်း ကွက်ကြီးပြနေတယ်။”
//    → `.map-search-input-wrap:focus-within` က `border-color: var(--brand)` (#007a2d အစိမ်း)
//      နှင့် `box-shadow: 0 0 0 3px rgba(2,132,199,.18)` ring ကို ထည့်ထားသဖြင့် cursor ချလိုက်တိုင်း
//      အဖြူ box တစ်ခုလုံး အစိမ်းဘောင် + အစိမ်း အလင်း ကွက်ကြီး ဖြစ်သွားသည်။
//
//  ဖြေရှင်းချက် — အရောင် ring ကို ဖယ်၍ neutral slate (#94a3b8) ဘောင် + shadow အနည်းငယ်
//  ရှင်းစေမှုဖြင့်သာ focus ကို ပြသည် (အဖြူ box အပေါ် အစိမ်း မပေါ်ရ)။
//
//  jsdom က `:focus-within` computed style ကို တွက်မပေးသဖြင့် (galleryTouchCss.test.js နည်းတူ)
//  map.css ကို text အဖြစ် စစ်သည် — မှတ်ချက် (/* … */) များကို ဖယ်၍ စစ်သည်။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAP_CSS = fs
  .readFileSync(path.join(__dirname, '..', 'styles', 'map.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const MAP_SEARCH_JSX = fs.readFileSync(path.join(__dirname, '..', 'components', 'MapSearchBox.jsx'), 'utf8');
const SITE_LAYOUT_JSX = fs.readFileSync(path.join(__dirname, '..', 'pages', 'public', 'SiteLayout.jsx'), 'utf8');

/** selector တစ်ခု၏ ပထမဆုံး declaration block */
function blockOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const m = MAP_CSS.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : null;
}

function decls(block) {
  return String(block || '').split(';').map((d) => d.trim()).filter(Boolean);
}
const hasDecl = (block, re) => decls(block).some((d) => re.test(d));

describe('🔍 ရှာဖွေရေး ဝင်း — focus လုပ်လျှင် အစိမ်း ကွက်ကြီး မပေါ်ရ', () => {
  it(':focus-within block — brand (အစိမ်း) အရောင် လုံးဝ မပါရ', () => {
    const block = blockOf('.map-search-input-wrap:focus-within');
    expect(block, '.map-search-input-wrap:focus-within ရှိရမည်').toBeTruthy();
    // အစိမ်း ပြန်မပေါ်ရ — brand var / brand အရောင် / green ဟူသော စာသား မပါရ
    expect(block).not.toMatch(/var\(\s*--brand/);
    expect(block).not.toMatch(/#007a2d|#86efac|#22c55e|#16a34a|green/i);
    // အရောင် ring (0 0 0 Npx …) မထည့်ရ — ကွက်ကြီး ဖြစ်စေသည်
    expect(hasDecl(block, /^box-shadow\s*:\s*0\s+0\s+0/), 'အရောင် ring မထည့်ရ').toBe(false);
    // သို့သော် focus ရှိကြောင်း ပြရန် neutral ဘောင် ရှိရမည် (border ကို စွန့်လုံး မထားရ)
    expect(hasDecl(block, /^border-color\s*:/), 'neutral border-color ရှိရမည်').toBe(true);
  });

  it('base ဝင်းနှင့် input — focus ရှိကြောင်း ပြရန်/native outline မထွက်ရန်', () => {
    const base = blockOf('.map-search-input-wrap');
    expect(base).toBeTruthy();
    // base border သည်လည်း neutral (dark-mode var မယူ) — အဖြူ box ပေါ် အနက်ဘောင် ကြီး မဖြစ်ရ
    expect(hasDecl(base, /^border\s*:\s*1px\s+solid\s+#e2e8f0/)).toBe(true);

    const input = blockOf('.map-search-input');
    expect(input).toBeTruthy();
    // native focus ring ကို ပိတ်ထားရ (မဟုတ်လျှင် wrap ၏ focus style နှင့် ထပ်၍ ကွက်ကြီး ဖြစ်သည်)
    expect(hasDecl(input, /^outline\s*:\s*none/)).toBe(true);
  });

  it('⌨️ input ၏ focus ring — `:focus`/`:focus-visible` (specificity မြင့်) ဖြင့် အစဉ်မလိုက်ဘဲ ပိတ်ထားရ', () => {
    // ⚠️ ၂၀၂၆-၁၀-၁၃ — ဤ တိုင်ချက် ပြန်ပေါ်လာသည်: base.css ၏ universal
    // `:focus-visible { outline: 2px solid …var(--brand)… }` သည် specificity (0,1,0) ဖြစ်သဖြင့်
    // `.map-search-input { outline: none }` (0,1,0) နှင့် **တူညီ**သည် — ထိုအခါ CSS အစဉ်ကသာ
    // ဆုံးဖြတ်သည်။ build တွင် entry CSS က <style> အဖြစ် inline ဖြစ်သဖြင့် ကျော်လွှားနိုင်ခဲ့သည်၊
    // သို့သော် dev server / chunk အစဉ် ပြောင်းလျှင် base.css နောက်ကျဖြစ်ပြီး အစိမ်း ကွက် ပြန်ပေါ်သည်။
    // ထို့ကြောင့် (0,2,0) rule နှစ်ခု ရှိရမည် — မရှိလျှင် အစဉ်အပေါ် မူတည်နေဆဲ ဖြစ်သည်။
    for (const sel of ['.map-search-input:focus', '.map-search-input:focus-visible']) {
      const block = blockOf(sel);
      expect(block, `${sel} ရှိရမည် (cascade အစဉ်ကို မမှီရ)`).toBeTruthy();
      expect(hasDecl(block, /^outline\s*:\s*none/), `${sel} — outline: none ဖြစ်ရမည်`).toBe(true);
      expect(hasDecl(block, /^box-shadow\s*:\s*none/), `${sel} — box-shadow: none ဖြစ်ရမည်`).toBe(true);
    }
  });

  it('အခြား focus-visible ring များ (မြေပုံ ခလုတ်များ) — မထိခိုက်ရ', () => {
    for (const sel of ['.map-nav-btn:focus-visible', '.map-marker-popup .mm-nav:focus-visible']) {
      expect(blockOf(sel), `${sel} ရှိရမည်`).toBeTruthy();
    }
  });

  // ♿ P2 contrast/target (WCAG 1.4.11/1.4.3/2.5.8) — #94a3b8 (အဖြူပေါ် 2.56:1) ကို #64748b (4.76:1) သို့
  it('♿ :focus-within ဘောင် — အဖြူပေါ် ≥3:1 (#64748b) ဖြစ်ရမည် · မမြင်ရသော #94a3b8 မဟုတ်ရ', () => {
    const block = blockOf('.map-search-input-wrap:focus-within');
    expect(hasDecl(block, /^border-color\s*:\s*#64748b/)).toBe(true);
    expect(block).not.toMatch(/#94a3b8/);
  });

  it('♿ placeholder — အဖြူ/background ပေါ် ≥4.5:1 (#64748b) · #94a3b8 မဟုတ်ရ', () => {
    const block = blockOf('.map-search-input::placeholder');
    expect(block, '.map-search-input::placeholder ရှိရမည်').toBeTruthy();
    expect(hasDecl(block, /^color\s*:\s*#64748b/)).toBe(true);
    expect(block).not.toMatch(/#94a3b8/);
  });

  it('♿ clear ခလုတ် — touch target ≥24px (28px) + focus-visible ring ရှိရမည် (WCAG 2.5.8)', () => {
    const clear = blockOf('.map-search-clear');
    expect(clear, '.map-search-clear ရှိရမည်').toBeTruthy();
    expect(hasDecl(clear, /^width\s*:\s*28px/)).toBe(true);
    expect(hasDecl(clear, /^height\s*:\s*28px/)).toBe(true);
    expect(blockOf('.map-search-clear:focus-visible'), '.map-search-clear:focus-visible ရှိရမည်').toBeTruthy();
  });
});

describe('♿ aria-live — map ရလဒ် + route ပြောင်းခြင်း (WCAG 4.1.3)', () => {
  it('MapSearchBox — combobox/listbox/option + aria-expanded/controls ရှိရမည်', () => {
    expect(MAP_SEARCH_JSX).toMatch(/role="combobox"/);
    expect(MAP_SEARCH_JSX).toMatch(/aria-expanded=\{open\}/);
    expect(MAP_SEARCH_JSX).toMatch(/aria-controls="map-search-results-list"/);
    expect(MAP_SEARCH_JSX).toMatch(/id="map-search-results-list" role="listbox" aria-live="polite"/);
    expect(MAP_SEARCH_JSX).toMatch(/role="option"/);
  });

  it('SiteLayout — route announce aria-live region ရှိရမည်', () => {
    expect(SITE_LAYOUT_JSX).toMatch(/aria-live="polite" aria-atomic="true"/);
    expect(SITE_LAYOUT_JSX).toMatch(/routeAnnouncement/);
  });
});
