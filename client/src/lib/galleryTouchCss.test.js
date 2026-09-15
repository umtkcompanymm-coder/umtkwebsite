// ============================================================
//  Gallery action buttons (⭐ မူလပုံ / 🎯 ပြသပုံချိန် / 🗑 ဖျက်) — Touch & Keyboard guard
//
//  ⚠️ မူလ အခြေအနေ (bug): `.gallery-item .g-overlay { opacity: 0 }` ＋ `.gallery-item:hover .g-overlay`
//  ဖြင့်သာ ဖော်ထုတ်ထားသဖြင့် —
//   1. ဖုန်း/Tablet (hover မရှိ) တွင် ခလုတ်များ လုံးဝ မရောက်နိုင် (tap လုပ်လျှင် lightbox သာ ပွင့်သည်)၊
//      Touch Laptop တွင်လည်း လက်ချောင်းဖြင့် မရနိုင် (mouse လိုသည်)။
//   2. `opacity: 0` သည် hit-test ကို မပိတ်သဖြင့် မမြင်ရသော 🗑/⭐ ကို မတော်တဆ ထိမိနိုင်သည်
//      (⭐ = မူလပုံ သတ်မှတ် — confirm dialog မရှိ၊ ချက်ချင်း ပြောင်းသွားသည်)။
//   3. Keyboard ဖြင့် tab ရောက်လည်း ခလုတ် မမြင်ရ (focus ပြမှု မရှိ)။
//
//  ယခု စည်းမျဉ်း — (က) မမြင်ရချိန် `pointer-events: none` (ဘေးထွက် မထိမိရ)
//  (ခ) hover · `:focus-within` (keyboard) ဖြင့် ဖော်ထုတ် (ဂ) `hover: none` / `pointer: coarse` /
//  `any-pointer: coarse` (Touch Laptop အပါ) တွင် overlay အမြဲပေါ် ＋ ခလုတ် 40px (လက်ချောင်း အရွယ်)။
//
//  jsdom က media query / pointer ကို တွက်မပေးသဖြင့် CSS ကို text အဖြစ် စစ်သည်
//  (logoSizeCss.test.js နည်းတူ)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// မှတ်ချက် (/* … */) များကို ဖယ်သည် — မဟုတ်လျှင် မှတ်ချက်ထဲက စာသားများ စစ်ဆေးမှုကို လွဲမှားစေသည်
const ADMIN_CSS = fs
  .readFileSync(path.join(__dirname, '..', 'styles', 'admin.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

/** selector တစ်ခု၏ ပထမဆုံး declaration block (rule တစ်ခုချင်း) */
function blockOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const m = ADMIN_CSS.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : null;
}

/** `@media …` block တစ်ခုလုံး (brace အရေအတွက် မှန်အောင် ရေတွက်၍ ဖြတ်သည်) */
function mediaBlock(headerRe) {
  const m = headerRe.exec(ADMIN_CSS);
  if (!m) return null;
  const start = ADMIN_CSS.indexOf('{', m.index);
  let depth = 0;
  for (let i = start; i < ADMIN_CSS.length; i++) {
    if (ADMIN_CSS[i] === '{') depth++;
    else if (ADMIN_CSS[i] === '}') { depth--; if (depth === 0) return ADMIN_CSS.slice(start + 1, i); }
  }
  return null;
}

function decls(block) {
  return String(block || '').split(';').map((d) => d.trim()).filter(Boolean);
}
const hasDecl = (block, re) => decls(block).some((d) => re.test(d));

// ⚠️ admin.css တွင် `@media (hover: none)` အခြား (prop-table ဇယား အတွက် — ဤ project ၏
// မူလ pattern) လည်း ရှိသည် · ဤ test က gallery အတွက် သီးသန့် media query ကိုသာ စစ်သည်
const GALLERY_MEDIA_RE = /@media\s*\(hover:\s*none\)\s*,\s*\(pointer:\s*coarse\)\s*,\s*\(any-pointer:\s*coarse\)\s*\{/;

describe('gallery ခလုတ်များ — Touch / Keyboard ရောက်နိုင်မှု', () => {
  const base = () => blockOf('.gallery-item .g-overlay');

  test('မမြင်ရချိန်တွင် ခလုတ်များကို နှိပ်၍ မရရမည် (မမြင်ရသော 🗑/⭐ ကို မတော်တဆ ထိမိခြင်း ရှောင်)', () => {
    const b = base();
    expect(b, '.gallery-item .g-overlay rule ရှိရမည်').toBeTruthy();
    expect(hasDecl(b, /^opacity\s*:\s*0$/), 'မူလအတိုင်း ဖုံးထားသည်').toBe(true);
    expect(hasDecl(b, /^pointer-events\s*:\s*none$/), 'opacity:0 သာဖြစ်လျှင် နှိပ်လို့ရနေမည်').toBe(true);
  });

  test('hover နှင့် keyboard (:focus-within) နှစ်မျိုးလုံးဖြင့် ဖော်ထုတ်ပြီး နှိပ်နိုင်ရမည်', () => {
    expect(ADMIN_CSS).toMatch(/\.gallery-item:hover\s+\.g-overlay\s*,\s*\.gallery-item:focus-within\s+\.g-overlay\s*\{[^}]*opacity\s*:\s*1/);
    expect(ADMIN_CSS).toMatch(/\.gallery-item:hover\s+\.g-overlay\s*,\s*\.gallery-item:focus-within\s+\.g-overlay\s*\{[^}]*pointer-events\s*:\s*auto/);
    // hover အတွက် သီးသန့် rule က မကျန်ရ (focus-within နှင့် တွဲထားရမည်)
    expect(ADMIN_CSS).not.toMatch(/\.gallery-item:hover\s+\.g-overlay\s*\{\s*opacity\s*:\s*1;\s*\}/);
  });

  test('hover မရှိသော ကိရိယာ (ဖုန်း) ＋ coarse pointer (Touch Laptop အပါ) တွင် overlay အမြဲ ပေါ်ရမည်', () => {
    expect(ADMIN_CSS, 'gallery အတွက် (hover: none) · (pointer: coarse) · (any-pointer: coarse) media query ရှိရမည်').toMatch(GALLERY_MEDIA_RE);
    const media = mediaBlock(GALLERY_MEDIA_RE);
    expect(media, 'media query block ဖတ်လို့မရပါ').toBeTruthy();
    expect(media).toMatch(/\.gallery-item\s+\.g-overlay\s*\{[^}]*opacity\s*:\s*1/);
    expect(media).toMatch(/\.gallery-item\s+\.g-overlay\s*\{[^}]*pointer-events\s*:\s*auto/);
  });

  test('touch တွင် ခလုတ်အရွယ် ≥ 40px (လက်ချောင်းဖြင့် နှိပ်ရလွယ်ရန်)', () => {
    const media = mediaBlock(GALLERY_MEDIA_RE) || '';
    const btn = media.match(/\.gallery-item\s+\.g-overlay\s+\.del\s*\{([^}]*)\}/);
    expect(btn, 'touch media query ထဲတွင် ခလုတ်အရွယ် သတ်မှတ်ရမည်').toBeTruthy();
    const body = btn[1];
    const w = Number((body.match(/width\s*:\s*(\d+)px/) || [])[1]);
    const h = Number((body.match(/height\s*:\s*(\d+)px/) || [])[1]);
    expect(w, 'width ≥ 40px').toBeGreaterThanOrEqual(40);
    expect(h, 'height ≥ 40px').toBeGreaterThanOrEqual(40);
  });
});
