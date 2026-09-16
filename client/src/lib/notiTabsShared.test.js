// ============================================================
//  🔀 အသိပေးချက် filter tab — **တစ်နေရာတည်း** ထားမှု guard
//
//  Admin ခေါင်းလောင်း (NotificationsBell) နှင့် website ခေါင်းလောင်း (CustomerBell) သည်
//  တူညီသော filter tab များ ရှိသည်။ မူလက နှစ်နေရာ ခွဲရေးထားသဖြင့် (`admin.css` `.noti-tab`
//  ＋ `site.css` `.cust-bell-tab`) — တစ်ခုကို ပြင်မိလျှင် ကျန်တစ်ခု ကျန်ခဲ့ပြီး ပုံစံ ကွဲထွက်သည်
//  (ဥပမာ dark mode တွင် active အစိမ်း မမြင်ရခြင်းကဲ့သို့)။
//
//  ယခု — ပုံစံသည် `base.css` (`.noti-tabs` / `.noti-tab` / `.noti-tab-n`) တစ်နေရာတည်း၊ အပြုအမူသည်
//  `NotiTabs.jsx` component တစ်ခုတည်း။ bundle နှစ်ခုလုံး (admin + public) base.css ကို load
//  လုပ်သဖြင့် ဤနေရာ သင့်တော်သည်။ ဤ test က ပြန်ခွဲရေးခြင်း (duplicate) ကို ဖမ်းသည်။
//
//  jsdom က computed style ကို တွက်မပေးသဖြင့် CSS/JSX ကို text အဖြစ် စစ်သည် —
//  logoSizeCss.test.js · galleryTouchCss.test.js နည်းတူ။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, '..');
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const readCss = (f) => strip(fs.readFileSync(path.join(SRC, 'styles', f), 'utf8'));
const readSrc = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

describe('ခေါင်းလောင်း filter tab — တစ်နေရာတည်း (shared)', () => {
  test('tab ပုံစံသည် base.css တွင်သာ ရှိသည် (active = brand အစိမ်း + စာလုံးဖြူ)', () => {
    const base = readCss('base.css');
    const rule = base.match(/(?:^|\n)\.noti-tab\s*\{([^}]*)\}/);
    expect(rule, 'base.css တွင် .noti-tab rule ရှိရမည်').toBeTruthy();
    const active = base.match(/(?:^|\n)\.noti-tab\.active\s*\{([^}]*)\}/);
    expect(active, '.noti-tab.active rule ရှိရမည်').toBeTruthy();
    expect(active[1]).toMatch(/background\s*:\s*var\(--brand\)/);
    expect(active[1]).toMatch(/color\s*:\s*#fff/);
    // အရေအတွက် pill လည်း ဤနေရာတွင်
    expect(base).toMatch(/\.noti-tab\s+\.noti-tab-n\s*\{/);
  });

  test('admin.css / site.css တွင် tab ပုံစံ ထပ်မရှိရ (ပြန်ခွဲရေးလျှင် ကွဲထွက်မည်)', () => {
    for (const f of ['admin.css', 'site.css']) {
      const css = readCss(f);
      expect(css, `${f}: .noti-tab ပုံစံ ထပ်မရှိရ (base.css တွင် တစ်နေရာတည်း)`).not.toMatch(/(?:^|\n)\.noti-tab\s*\{/);
      expect(css, `${f}: .noti-tab.active ထပ်မရှိရ`).not.toMatch(/\.noti-tab\.active\s*\{/);
      // ခေါင်းလောင်း website အတွက် သီးသန့် tab class များ ပြန်မပေါ်ရ
      expect(css, `${f}: သီးသန့် tab class (cust-bell-tab) ပြန်မပေါ်ရ`).not.toMatch(/\.cust-bell-tab/);
    }
    // admin panel အတွက် နေရာချထားမှု (padding/border) ကိုသာ admin.css တွင် ထားရမည်
    expect(readCss('admin.css')).toMatch(/\.noti-panel\s+\.noti-tabs\s*\{/);
  });

  test('ခေါင်းလောင်း နှစ်ခုလုံး NotiTabs component ကို ပြန်သုံးသည် (JSX ထပ်မရေးရ)', () => {
    for (const f of ['components/NotificationsBell.jsx', 'components/CustomerBell.jsx']) {
      const src = readSrc(f);
      expect(src, `${f}: NotiTabs ကို import လုပ်ရမည်`).toMatch(/import\s+NotiTabs\s+from\s+'\.\/NotiTabs\.jsx'/);
      expect(src, `${f}: <NotiTabs ...> ကို ပြန်သုံးရမည်`).toMatch(/<NotiTabs[\s\S]{0,200}?\/>/);
      // tab button ကို ကိုယ်တိုင် ပြန်ရေးခြင်း (duplicate) မရှိရ
      expect(src, `${f}: tab button ကို ကိုယ်တိုင် ပြန်မရေးရ`).not.toMatch(/className=\{`noti-tab /);
    }
  });
});
