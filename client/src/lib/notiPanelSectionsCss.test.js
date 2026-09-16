// ============================================================
//  🔔 အသိပေးချက် panel — section ၂ ခု (Follow-up / Website မေးမြန်းချက်) ရောမနေစေရန် guard
//
//  ⚠️ မူလ အခြေအနေ (bug): section နှစ်ခုလုံး၏ ခေါင်းစီးသည် ပုံစံတူ (icon + bold 12.5px) ဖြစ်ပြီး
//  ခြားထားသည်က `border-bottom: 1px dashed` လိုင်း တစ်ခုတည်းသာဖြစ်သည်။ ထို့ကြောင့် —
//   1. စာရင်း ရှည်၍ body ကို scroll လုပ်ချိန် ဘယ် section ထဲ ရောက်နေသည်ကို ခွဲခြားလို့ မရတော့ဘဲ
//      Follow-up နှင့် Website မေးမြန်းချက် အပေါ်အောက် ရောယှက်နေသလို ထင်ရသည်။
//   2. item ၏ ခေါင်းစဉ်နှင့် ရက်စွဲ သည် `row-between` (base.css တွင် `flex-wrap: wrap`) ဖြစ်သဖြင့်
//      ကျဉ်းသော panel (360px) တွင် badge က ကိုယ်ပိုင်တန်း ခွဲကျပြီး **ဘယ်ဘက်** တွင် လွင့်နေသည် —
//      item တစ်ခုနှင့်တစ်ခု အမြင့် မတူဘဲ "ရော" နေသလို ထင်ရသည်။
//   3. `.followup-item:hover` သည် `--accent` (#ef4444 — အနီ) ကို သုံးသဖြင့် hover လုပ်လျှင်
//      အနီ = သတိပေးချက်/နောက်ကျ (badge-overdue) နှင့် ရောသွားသည်။
//
//  ဤ test က ထို စည်းမျဉ်းများ ပြန်မပျက်စေရန် admin.css ကို text အဖြစ် စစ်သည် (jsdom က
//  sticky / flex-wrap / media query များကို တွက်မပေးသဖြင့် computed style ဖြင့် စစ်လို့ မရပါ) —
//  galleryTouchCss.test.js · logoSizeCss.test.js နည်းတူ။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// မှတ်ချက် (/* … */) များကို ဖယ်သည် — မဟုတ်လျှင် မှတ်ချက်ထဲက စာသားများ ("dashed", "--accent")
// စစ်ဆေးမှုကို လွဲမှားစေသည်
const ADMIN_CSS = fs
  .readFileSync(path.join(__dirname, '..', 'styles', 'admin.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

/** selector တစ်ခု၏ ပထမဆုံး declaration block */
function blockOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const m = ADMIN_CSS.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : null;
}

function decls(block) {
  return String(block || '').split(';').map((d) => d.trim()).filter(Boolean);
}
const hasDecl = (block, re) => decls(block).some((d) => re.test(d));
/** declaration တစ်ခုမှ ပထမဆုံး px တန်ဖိုး (ဥပမာ padding: 12px → 12) */
function pxOf(block, prop) {
  const d = decls(block).find((x) => new RegExp('^' + prop + '\\s*:').test(x));
  const m = d && d.match(/(-?[\d.]+)px/);
  return m ? Number(m[1]) : null;
}

describe('အသိပေးချက် panel — section များ ရောမနေစေရန်', () => {
  test('section ၂ ခုကို dashed လိုင်း တစ်ခုတည်းဖြင့် မဟုတ်ဘဲ အစိုင်အခဲ divider + ကွက်လပ်ဖြင့် ခွဲထားသည်', () => {
    const div = blockOf('.noti-sec + .noti-sec');
    expect(div, '.noti-sec + .noti-sec rule ရှိရမည်').toBeTruthy();
    expect(hasDecl(div, /^border-top\s*:\s*1px\s+solid\s+var\(--border\)/), 'အစိုင်အခဲ divider').toBe(true);
    expect(hasDecl(div, /^border-top\s*:[^;]*dashed/), 'dashed သည် အားနည်းလွန်းသည်').toBe(false);
    expect(pxOf(div, 'padding-top'), 'section အကြား ကွက်လပ် ရှိရမည်').toBeGreaterThan(0);
  });

  test('section ခေါင်းစီးသည် scroll လုပ်စဉ် ကပ်နေသည် (sticky) ＋ နောက်က item များ မထွင်းမြင်ရ', () => {
    const head = blockOf('.noti-sec-head');
    expect(head, '.noti-sec-head rule ရှိရမည်').toBeTruthy();
    expect(hasDecl(head, /^position\s*:\s*sticky$/), 'ခေါင်းစီး ကပ်နေရမည် (ဘယ် section ထဲ ရောက်နေသည်ကို အမြဲမြင်ရန်)').toBe(true);
    expect(hasDecl(head, /^top\s*:\s*-?\d/), 'top သတ်မှတ်ရမည်').toBe(true);
    // sticky ခေါင်းစီး နောက်မှ item များ ဖြတ်မြင်နေလျှင် ရောနေသလိုပင် — အရောင်တင် (opaque) band ဖြစ်ရမည်
    expect(hasDecl(head, /^background\s*:\s*var\(--surface-2\)/), 'အရောင်တင် band').toBe(true);
    expect(hasDecl(head, /^background\s*:\s*(none|transparent)\b/)).toBe(false);
  });

  test('sticky ခေါင်းစီး၏ top သည် body padding နှင့် ကိုက်သည် (အနားကပ် ကပ်ရန်)', () => {
    const body = blockOf('.noti-panel .followup-panel-body');
    const head = blockOf('.noti-sec-head');
    const pad = pxOf(body, 'padding');
    const top = pxOf(head, 'top');
    expect(pad, 'body padding ဖတ်လို့ရရမည်').toBeGreaterThan(0);
    expect(top, 'top သည် padding ၏ အနုတ် ဖြစ်ရမည် (မဟုတ်လျှင် ခေါင်းစီးသည် အနည်းငယ် ကွာကျနေမည်)').toBe(-pad);
  });

  test('item ၏ ရက်စွဲ/အချိန် သည် တန်းခွဲကျလျှင်ပါ ညာဘက်တွင် ရှိသည် (ဘယ်ဘက် လွင့်မနေရ)', () => {
    const last = blockOf('.noti-panel .followup-item .row-between > :last-child');
    expect(last, 'rule ရှိရမည်').toBeTruthy();
    expect(hasDecl(last, /^margin-left\s*:\s*auto$/), 'space-between တစ်ခုတည်းဖြင့် တန်းခွဲကျလျှင် ဘယ်ဘက် ရောက်သွားသည်').toBe(true);
    expect(hasDecl(last, /^flex-shrink\s*:\s*0$/), 'ကျဉ်းလျှင် ရက်စွဲ မညှစ်ခံရစေရန်').toBe(true);
  });

  test('hover အရောင်သည် သတိပေးချက် အနီ (--accent) မဟုတ် — အနီ = နောက်ကျ/သတိပေးချက် နှင့် မရောစေရ', () => {
    const hover = blockOf('.followup-item:hover');
    expect(hover, '.followup-item:hover rule ရှိရမည်').toBeTruthy();
    const borderColor = decls(hover).find((d) => /^border-color\s*:/.test(d));
    expect(borderColor, 'border-color သတ်မှတ်ရမည်').toBeTruthy();
    expect(borderColor, `hover သည် --accent (အနီ) ကို မသုံးရ — တွေ့သည်: "${borderColor}"`).not.toMatch(/var\(--accent\)/);
  });
});
