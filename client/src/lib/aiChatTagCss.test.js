// ============================================================
//  🏷 AI Chat Bot — အဖြေ စာသားထဲက tag ကို နှိပ်လို့ရသော chip အဖြစ် ဆွဲမှု guard
// ------------------------------------------------------------
//  ဖောက်သည် တိုင်ချက် (၂၀၂၆-၁၀-၁၂) —
//    bot က “AI Chat Bot မှာ tag chip တွေကို နှိပ်ပြီး ရှာလို့ရပါတယ်” ဟု ဆိုသော်လည်း
//    **အဖြေ စာသားထဲ** ပါလာတဲ့ tag (ဥပမာ “ထောင့်ကွက်”) ကို နှိပ်လို့ မရခဲ့ပါ —
//    အောက်က chip စာရင်း (tag စာရင်း) မှာသာ နှိပ်လို့ ရသည်။
//
//  ဖြေရှင်းချက် — bot စာသားကို linkifyTags() ဖြင့် ခွဲပြီး tag အပိုင်းကို
//    `<button className="ai-tag-link">` အဖြစ် ဆွဲသည် (နှိပ်လျှင် ထို tag ဖြင့် ရှာသည်)။
//
//  jsdom က layout မတွက်ပေးသဖြင့် CSS + component source ကို text အဖြစ် စစ်သည်
//  (siteSegCss.test.js · mapCornerStackCss.test.js နည်းတူ)။
//  ⚠️ CSS ကို ပြန်ဖျက်လျှင် chip သည် နှိပ်လို့ရသော်လည်း chip ပုံစံ ပျောက်မည်
//     (ခလုတ်ဖြစ်ကြောင်း ဖောက်သည် မသိနိုင်) — ထို့ကြောင့် ဤ guard က CSS ကိုပါ ကာသည်။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (...rel) => fs.readFileSync(path.join(__dirname, '..', ...rel), 'utf8');
// မှတ်ချက် (/* … */) ကို ဖယ်သည် — မှတ်ချက်ထဲက စာသားများ စစ်ဆေးမှုကို လွဲမှားစေသည်
const SITE_CSS = read('styles', 'site.css').replace(/\/\*[\s\S]*?\*\//g, '');
const WIDGET = read('components', 'AIChatWidget.jsx');

/** selector တစ်ခု၏ ပထမဆုံး declaration block */
function blockOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const m = SITE_CSS.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : null;
}
const decls = (block) => String(block || '').split(';').map((d) => d.trim()).filter(Boolean);
const hasDecl = (block, re) => decls(block).some((d) => re.test(d));

describe('🏷 .ai-tag-link — စာသားထဲက tag chip ပုံစံ', () => {
  it('inline chip ဖြစ်ပြီး စာသား စီးဆင်းမှု မပျက်စေရ (inline-block + font: inherit)', () => {
    const block = blockOf('.ai-msg-text .ai-tag-link');
    expect(block, '.ai-msg-text .ai-tag-link သည် styles/site.css တွင် ရှိရမည်').toBeTruthy();
    expect(hasDecl(block, /^display\s*:\s*inline-block/), 'inline-block မရှိလျှင် စာကြောင်း ကျော်ထွက်မည်').toBe(true);
    expect(hasDecl(block, /^font\s*:\s*inherit/), 'font: inherit မရှိလျှင် bubble စာသားနှင့် မတူ').toBe(true);
    // ✅ နှိပ်လို့ရကြောင်း ဖောက်သည် သိစေရန် — cursor pointer မဖျက်ရ
    expect(hasDecl(block, /^cursor\s*:\s*pointer/), 'cursor: pointer မရှိလျှင် ခလုတ် ဖြစ်ကြောင်း မသိနိုင်').toBe(true);
  });

  it('hover · disabled · dark mode အခြေအနေများ ရှိရမည်', () => {
    expect(blockOf('.ai-msg-text .ai-tag-link:hover'), 'hover rule ရှိရမည်').toBeTruthy();
    expect(blockOf('.ai-msg-text .ai-tag-link:disabled'), 'disabled rule ရှိရမည်').toBeTruthy();
    expect(
      hasDecl(blockOf('.dark-mode .ai-msg-text .ai-tag-link'), /^background\s*:/),
      'dark mode rule ရှိရမည် (မဟုတ်လျှင် #1a2740 bubble ပေါ်မှာ chip မမြင်ရ)',
    ).toBe(true);
  });
});

describe('🏷 AIChatWidget — tag စာသားကို ခလုတ်အဖြစ် ဆွဲကြောင်း wiring', () => {
  it('linkifyTags ကို import လုပ်ပြီး စာသား ဆွဲချိန်တွင် ခေါ်သည်', () => {
    expect(WIDGET).toMatch(/import \{ linkifyTags \} from '\.\.\/lib\/chatTags\.js'/);
    expect(WIDGET).toMatch(/linkifyTags\(m\.text, allTags\)/);
  });

  it('tag အားလုံးကို (chip စာရင်း ၈ ခု မဟုတ်ဘဲ) linkify အတွက် ယူထားသည်', () => {
    // စာသားထဲ ပါလာတဲ့ tag သည် chip စာရင်း (၈ ခု) ထဲ မပါလျှင်လည်း ခလုတ် ဖြစ်ရမည်
    expect(WIDGET).toMatch(/setAllTags\(all\)/);
    expect(WIDGET).toMatch(/setTagChips\(all\.slice\(0, 8\)\)/);
    expect(WIDGET).toMatch(/linkifyTags\(m\.text, allTags\)/);
  });

  it('tag ခလုတ်ကို နှိပ်လျှင် ထို tag ဖြင့် ရှာမှု (send) ကို ခေါ်သည်', () => {
    expect(WIDGET).toMatch(/className="ai-tag-link"[\s\S]{0,200}?onClick=\{\(\) => send\(sg\.tag\)\}/);
  });

  it('bot မဟုတ်တဲ့ စာသား (ဖောက်သည် ရိုက်သည့် စာသား) တွင် tag ကို မခွဲရ', () => {
    expect(WIDGET).toMatch(/m\.role === 'bot' && allTags\.length/);
  });
});

// ============================================================
//  📢 ကြော်ငြာ/ကြေညာချက် ကတ် — နှိပ်လို့ရကြောင်း guard
// ------------------------------------------------------------
//  ဖောက်သည် တိုင်ချက် (၂၀၂၆-၁၀-၁၂) — ကြေညာချက် ကတ်သည် `<div style={{ cursor: 'default' }}>`
//  ဖြစ်သဖြင့် နှိပ်လို့ မရခဲ့ပါ (အိမ်ခြံမြေ ကတ်နှင့် ဆောင်းပါး ကတ်တွင်မူ နှိပ်လို့ရသည်)။
//  ယခု — ခလုတ် (.ai-ann-card) ဖြစ်ပြီး link အလိုက် ရောက်သည်။
// ============================================================
describe('📢 AIChatWidget — ကြော်ငြာ ကတ် နှိပ်လို့ရသည် (wiring + ပုံစံ)', () => {
  it('ကတ်သည် ခလုတ် ဖြစ်ပြီး openAnnouncement ကို ချိတ်ထားသည် (inline cursor:default မကျန်ရ)', () => {
    expect(WIDGET).toMatch(/className="ai-card ai-ann-card"/);
    expect(WIDGET).toMatch(/onClick=\{\(\) => openAnnouncement\(a\)\}/);
    expect(WIDGET, 'cursor: default inline ပြန်မဝင်ရ (နှိပ်လို့ရကြောင်း ဖောက်သည် မသိနိုင်)').not.toMatch(/cursor: 'default'/);
  });

  it('link အလိုက် ရောက်မည့် နေရာ — အတွင်း / အပြင် http(s) / placement မရှိလျှင် news', () => {
    const fn = WIDGET.slice(WIDGET.indexOf('const openAnnouncement'));
    expect(fn).toMatch(/target\.startsWith\('\/'\)/);                              // အတွင်း — SPA
    expect(fn).toMatch(/window\.open\(target, '_blank', 'noopener,noreferrer'\)/);  // အပြင် — tab အသစ်
    expect(fn).toMatch(/navigate\(`\/ad\/\$\{encodeURIComponent\(/);                 // link မရှိ — /ad/:placement
    expect(fn).toMatch(/\|\| 'news'/);                                              // placement ဗလာ — news
  });

  it('“ကြည့်ရန် →” လမ်းညွှန်နှင့် hover ပုံစံ ရှိရမည် (CustomerBell/AdCard နည်းတူ)', () => {
    expect(WIDGET).toMatch(/<div className="ai-card-more">\{t\('ကြည့်ရန်'\)\} →<\/div>/);
    const block = blockOf('.ai-card-more');
    expect(block, '.ai-card-more သည် styles/site.css တွင် ရှိရမည်').toBeTruthy();
    expect(hasDecl(block, /^color\s*:/), 'အရောင် မရှိလျှင် ကတ်ထဲ မထင်ရှား').toBe(true);
    expect(blockOf('.ai-ann-card:hover .ai-card-more'), 'hover လမ်းညွှန် rule ရှိရမည်').toBeTruthy();
    expect(blockOf('.dark-mode .ai-card-more'), 'dark mode rule ရှိရမည်').toBeTruthy();
  });
});
