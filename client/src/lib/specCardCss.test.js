// ============================================================
//  📐 Spec card (အိမ်ခြံမြေ အသေးစိတ် အကွက်များ) — စာသား အကွက်ကျော်ခြင်း ကာရန် guard
//
//  တွေ့ချက် (၂၀၂၆-၁၀-၁၂) — `.spec-card` သည် `display: flex` (icon 36px `flex:none` + စာသား div)
//  ဖြစ်ပြီး စာသား div တွင် `min-width: 0` မရှိသဖြင့် ရှည်သည့် စာအစု (ဥပမာ
//  “စာရွက်စာတမ်း အမျိုးအစား (ဝမ်းသပ်)”) သည် အကွက်ကို **ကျော်** ထွက်ခဲ့သည် (မြင်ရသည့် အတိုင်း —
//  စာသား အနံသည် ကတ်၏ အနံကို ကျော်၍ ဘေးသို့ ထွက်နေသည်)။ jsdom က layout မတွက်ပေးသဖြင့်
//  computed style ဖြင့် စစ်လို့ မရပါ — CSS ကို text အဖြစ် စစ်သည် (logoSizeCss.test.js ကဲ့သို့)။
//
//  ⚠️ ဤ test သည် “rule ရှိ/မရှိ” ကိုသာ ကာသည် · “တကယ် မကျော်တော့ခြင်း” ကို browser တွင်
//  getBoundingClientRect ဖြင့် တိုင်း၍ စစ်ခဲ့သည် (2026-10-12: အကွက်ကျော်သည့် ကတ်တွင်
//  စာသား +23px ကျော်ခဲ့သည် → ယခု 0)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE = fs
  .readFileSync(path.join(__dirname, '..', 'styles', 'site.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

/** selector နှင့် ကိုက်သည့် rule များ၏ declaration block */
function blocks(css, selectorRe) {
  const out = [];
  const re = /([^{}]*)\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const sel = m[1].split('}').pop().trim();
    if (selectorRe.test(sel)) out.push({ sel, body: m[2] });
  }
  return out;
}

describe('spec-card — ရှည်သည့် စာသား အကွက် မကျော်ရ (flex ကလေး min-width:0)', () => {
  it('`.spec-card > div` (စာသား ထည့်သည့် flex ကလေး) တွင် `min-width: 0` ရှိသည်', () => {
    // min-width:0 မရှိလျှင် flex ကလေးသည် ၎င်း၏ min-content အကျယ်အောက် မဆင်းနိုင် →
    // ရှည်သည့် စာအစုက အကွက်ကို ကျော်ထွက်သည် (မူလ bug)
    const b = blocks(SITE, /\.spec-card\s*>\s*div/);
    expect(b.length).toBeGreaterThan(0);
    expect(b.map((x) => x.body).join(';')).toMatch(/min-width\s*:\s*0/);
  });

  it('label/value နှစ်ခုလုံးတွင် `overflow-wrap: anywhere` ရှိသည် (မြန်မာ စာအစု ရှည်လျှင် ကွေ့ရန်)', () => {
    for (const sel of [/\.spec-card-label/, /\.spec-card-value/]) {
      const b = blocks(SITE, sel);
      expect(b.length).toBeGreaterThan(0);
      expect(b.map((x) => x.body).join(';')).toMatch(/overflow-wrap\s*:\s*anywhere/);
    }
  });

  it('`.spec-card` သည် flex row ဖြစ်သည် — ထို အခြေအနေတွင်သာ min-width:0 လိုသည် (အခြေအနေ ပြန်စစ်)', () => {
    const b = blocks(SITE, /(^|,)\s*\.spec-card\s*$/);
    expect(b.length).toBeGreaterThan(0);
    const body = b.map((x) => x.body).join(';');
    expect(body).toMatch(/display\s*:\s*flex/);
    expect(body).toMatch(/padding\s*:\s*12px 14px/); // စာသား အနည်းဆုံး 14px အကွာအဝေး ရှိရန်
    // icon သည် flex:none (36px) — ကျုံ့မသွားရ (မသို့မှ ချုံ့ခြင်း မဖြစ်ဘဲ အရွယ် ပြောင်း)
    const icon = blocks(SITE, /\.spec-card-icon/).map((x) => x.body).join(';');
    expect(icon).toMatch(/flex\s*:\s*none/);
  });
});
