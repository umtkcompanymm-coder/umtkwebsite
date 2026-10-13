// ============================================================
//  ⬛ icon-size system — CSS guard (base.css / site.css / admin.css)
// ------------------------------------------------------------
//  စည်းမျဉ်း ၂ ချက် —
//   ① token တစ်ခုတည်းသာ ရှိရမည် — base.css `:root --ic-*` ↔ lib/iconSizes.js
//      (တစ်ဖက်တည်း ပြင်လျှင် ဤ test က ဖမ်းသည် · `var(--ic-typo)` လည်း ဖမ်းသည်)
//   ② icon/logo/avatar/social selector များအောက်ရှိ `<img>` သည်
//      **fixed `width: Npx` မရေးရ** — `max-*` cap ဖြင့်သာ ကန့်သတ်ရမည်။
//      မဟုတ်လျှင် မူရင်း သေးသော PNG သည် ဆွဲချဲ့ခံရသည် (မှုန်ဝါး) — ဤစနစ်၏ အဓိက ကတိ ချိုးဖောက်ခြင်း။
//
//  jsdom က layout/cascade တွက်မပေးသဖြင့် CSS ကို text အဖြစ် စစ်သည်
//  (wmLogoCss.test.js / siteSegCss.test.js တို့နှင့် ပုံစံတူ)။
// ============================================================
import { describe, it, expect } from 'vitest';
import { allSizeTokens } from './iconSizes.js';
// 🧰 shared CSS audit helper (parser ကို ဤ test အတွက် မိတ္တူ မထားတော့ — `uiRegression.test.js`
// နှင့်ပါ တူညီသော အရင်းအမြစ် တစ်ခုတည်း သုံးသည်)
import { blockOf, cssVars, readStyle } from './cssAudit.js';
import { CAPPED_SELECTORS, iconImgCapOffenders, rawIconImgOffenders } from './iconCssAudit.js';

const BASE = readStyle('base.css');
const SITE = readStyle('site.css');
const ADMIN = readStyle('admin.css');
const FILES = { 'base.css': BASE, 'site.css': SITE, 'admin.css': ADMIN };

/** `:root { … }` ထဲက `--ic-*` custom property များ → px ကိန်း */
function rootTokens(css) {
  const out = {};
  for (const [name, value] of Object.entries(cssVars(css))) {
    if (!name.startsWith('--ic-')) continue;
    const px = parseFloat(value);
    if (Number.isFinite(px)) out[name] = px;
  }
  return out;
}

describe('⬛ token parity — base.css `:root` ↔ lib/iconSizes.js', () => {
  const cssTokens = rootTokens(BASE);
  const jsTokens = allSizeTokens();

  it('base.css တွင် icon token များ ရှိသည် (စနစ်၏ အရင်းအမြစ်)', () => {
    expect(Object.keys(cssTokens).length).toBeGreaterThanOrEqual(20);
  });

  it('token တန်ဖိုးများ နှစ်ဖက်လုံးတွင် တူညီသည် (တစ်ဖက်တည်း ပြင်လို့ မရ)', () => {
    for (const [name, px] of Object.entries(jsTokens)) {
      expect(cssTokens[name], `${name} — base.css :root တွင် ရှိရမည် (JS: ${px}px)`).toBe(px);
    }
  });

  it('CSS တွင်သာ ရှိသော `--ic-*` token မရှိရ (JS side လည်း လိုက်ရမည်)', () => {
    for (const name of Object.keys(cssTokens)) {
      expect(jsTokens[name], `${name} — iconSizes.js တွင် မရှိပါ`).toBe(cssTokens[name]);
    }
  });

  it('CSS var များ (`var(--ic-…)`) အားလုံး declared ဖြစ်ရမည် (typo ဖမ်း)', () => {
    const undeclared = [];
    for (const [file, css] of Object.entries(FILES)) {
      for (const m of css.matchAll(/var\((--ic[a-z0-9-]*)/gi)) {
        const name = m[1];
        if (name === '--ic') continue; // `.ic` utility က ကိုယ်တိုင် သတ်မှတ်သည့် local var
        if (cssTokens[name] == null) undeclared.push(`${file}: ${name}`);
      }
    }
    expect(undeclared).toEqual([]);
  });
});describe('⬛ icon အပုံများ — fixed px အရွယ် မရေးရ (ဆွဲချဲ့ မခံရစေရ)', () => {
  it('icon-ish `<img>` rule တွင် fixed `width/height: Npx` မရှိရ', () => {
    const offenders = iconImgCapOffenders(Object.entries(FILES).map(([file, css]) => ({ file, css })));
    expect(
      offenders.map((o) => `${o.file} → ${o.selector}`),
      'icon ပုံများကို `max-width/max-height` (token cap) ဖြင့်သာ ကန့်သတ်ရမည် — fixed px ဖြင့် ဆွဲချဲ့လျှင် မှုန်ဝါးသည်',
    ).toEqual([]);
  });

  it.each(CAPPED_SELECTORS)('%s → %s သည် token cap သုံးသည်', (file, selector, need) => {
    const block = blockOf(FILES[file], selector);
    expect(block, `${selector} သည် ${file} တွင် ရှိရမည်`).toBeTruthy();
    const decls = block.replace(/\s+/g, ' ');
    expect(decls, `${selector} — max-width မပါလျှင် box ကျော်နိုင်သည်`).toMatch(/max-width\s*:/);
    expect(decls, `${selector} — max-height မပါလျှင် မြင့်ပုံများ ကျော်နိုင်သည်`).toMatch(/max-height\s*:/);
    if (need.startsWith('--')) expect(decls, `${selector} — ${need} token`).toContain(need);
  });

  it('PNG icon များကို raw `<img>` ဖြင့် တိုက်ရိုက် မဆွဲရ — IconImg (token) ကို သုံးရမည်', () => {
    // ဤဖိုင်များသည် /icons/*.png (96×96) များကို ပြသည့် နေရာများ —
    // IconImg မဟုတ်ဘဲ raw <img> ဖြစ်လျှင် CSS rule မရှိပါက 96px အတိုင်း ကြီးနိုင်သည်
    expect(rawIconImgOffenders()).toEqual([]);
  });
});
