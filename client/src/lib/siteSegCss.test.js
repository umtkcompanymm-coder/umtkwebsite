// ============================================================
//  📐 Homepage ဇယား toolbar — “အရေအတွက် / ရောင်း / ငှား” ခလုတ်များ အကျယ်+အမြင့် တူညီကြောင်း guard
// ------------------------------------------------------------
//  ⚠️ မူလ အခြေအနေ (၂၀၂၆-၁၀-၁၂ အသုံးပြုသူ တိုင်ချက် — ခလုတ် size မညီ):
//    ခလုတ် သုံးခုသည် `.btn .btn-sm` ကို သာ သုံးသဖြင့် စာသား အရှည်အတိုင်း ကိုယ်တိုင် နေရာယူသည် —
//    “အရေအတွက်” (ရှည်) နှင့် “ရောင်း”/“ငှား” (တို) အကျယ် မတူဘဲ မညီဘဲ မြင်ရသည်
//    (padding တူပေမယ့် စာသား အလျား ကွာသဖြင့် မျက်စိဖြင့် မညီ)။
//
//  ဖြေရှင်းချက် — ခလုတ် ၃ ခုကို `.site-seg` (grid · `grid-auto-columns: 1fr`) ထဲ စုသည်:
//    column အားလုံး အကျယ်ဆုံး စာသား (အရေအတွက်) ၏ အကျယ်အတိုင်း ညီသွားသည် · grid item များက
//    default `stretch` ဖြစ်သဖြင့် အမြင့်လည်း ညီသည်။ px magic number မလိုသဖြင့်
//    `--font-scale` / ဘာသာစကား (EN/中文 — စာသား အရှည် ကွာ) ပြောင်းလျှင်လည်း အလိုအလျောက် လိုက်သည်။
//
//  jsdom က layout တွက်မပေးသဖြင့် computed width ကို စစ်လို့ မရပါ — CSS နှင့် host ဖိုင်
//  နှစ်ခု (client + SSR shell) ကို text အဖြစ် စစ်သည် (mapCornerStackCss.test.js နည်းတူ)။
//  ⚠️ wrapper ကို တစ်ဖက်တည်း ဖျက်/ထည့်လျှင် hydration mismatch ဖြစ်သဖြင့် နှစ်ဖိုင်လုံး စစ်သည်
//  (byte-exact ကို homeShellParity.test.js က ထပ် ကာသည်)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (...rel) => fs.readFileSync(path.join(__dirname, '..', ...rel), 'utf8');
// မှတ်ချက် (/* … */) ကို ဖယ်သည် — မဟုတ်လျှင် မှတ်ချက်ထဲက စာသားများ စစ်ဆေးမှုကို လွဲမှားစေသည်
const SITE_CSS = read('styles', 'site.css').replace(/\/\*[\s\S]*?\*\//g, '');
const HOME = read('pages', 'public', 'Home.jsx');
// SSR shell သည် JS string မို့ quote များ escape ဖြစ်နေသည် (`class=\"site-seg\"`) — နှိုင်းယှဉ်ရန် \ ဖယ်
const SHELL = fs
  .readFileSync(path.join(__dirname, '..', '..', '..', 'server', 'src', 'home-shell-parts.js'), 'utf8')
  .replace(/\\/g, '');

/** selector တစ်ခု၏ ပထမဆုံး declaration block */
function blockOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const m = SITE_CSS.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : null;
}
const decls = (block) => String(block || '').split(';').map((d) => d.trim()).filter(Boolean);
const hasDecl = (block, re) => decls(block).some((d) => re.test(d));

describe('📐 ဇယား toolbar ခလုတ်များ — size ညီကြောင်း guard', () => {
  it('.site-seg — grid 1fr (column အားလုံး အကျယ် တူ) + ကွာဟမှု ထိန်း', () => {
    const block = blockOf('.site-seg');
    expect(block, '.site-seg သည် styles/site.css တွင် ရှိရမည်').toBeTruthy();
    expect(hasDecl(block, /^display\s*:\s*grid/), 'grid ဖြစ်ရမည်').toBe(true);
    expect(hasDecl(block, /^grid-auto-flow\s*:\s*column/), 'column flow ဖြစ်ရမည်').toBe(true);
    // ✅ အကျယ် ညီစေသည့် အဓိက declaration — ဖျက်လျှင် ခလုတ်များ ပြန် မညီ
    expect(
      hasDecl(block, /^grid-auto-columns\s*:\s*1fr/),
      'grid-auto-columns: 1fr မရှိလျှင် ခလုတ် အကျယ် ပြန် မညီဖြစ်မည်',
    ).toBe(true);
    expect(hasDecl(block, /^gap\s*:/), 'gap ရှိရမည်').toBe(true);
  });

  it('ခလုတ်များသည် စာသား ဖြတ်မကျစေရ (nowrap) ', () => {
    expect(
      hasDecl(blockOf('.site-seg > .btn'), /^white-space\s*:\s*nowrap/),
      '.site-seg > .btn — nowrap မရှိလျှင် ကျဉ်းသော ခလုတ်တွင် စာသား နှစ်လိုင်း ကွဲနိုင်သည်',
    ).toBe(true);
  });

  it('Home.jsx — အရေအတွက် + ရောင်း/ငှား ခလုတ်များ `.site-seg` ထဲ ရှိရမည်', () => {
    expect(
      /className="site-seg"[\s\S]*?t\('အရေအတွက်'\)[\s\S]*?\['sale', 'rent'\][\s\S]*?<\/div>/.test(HOME),
      'Home.jsx တွင် ခလုတ် ၃ ခုကို div.site-seg ဖြင့် ခြုံထားရမည် (ဖျက်လျှင် size ပြန် မညီ)',
    ).toBe(true);
  });

  it('SSR shell — တူညီသော wrapper ရှိရမည် (hydrate မကွဲရ)', () => {
    expect(
      /<div class="site-seg">[\s\S]*?အရေအတွက်[\s\S]*?ရောင်း[\s\S]*?ငှား[\s\S]*?<\/div>/.test(SHELL),
      'server/src/home-shell-parts.js ထဲ shell markup တွင်လည်း div.site-seg ရှိရမည်',
    ).toBe(true);
  });
});
