// ============================================================
//  Header logo size guard — site.css
//
//  Public site header ၏ logo အရွယ်သည် Admin ဆက်တင် (`--logo-size` — SettingsContext မှ
//  documentElement ပေါ် set လုပ်သည်) ကို **အကျယ်အားလုံးတွင်** လိုက်နာရမည်။
//
//  ရှေးက ≤1080px / ≤760px media query များတွင် `width: 42px` ဟု **ပုံသေ** ရေးထားသဖြင့်
//  Admin က logo ကို 24px ထားလည်း ဖုန်း/tablet တွင် 42px ပြနေသည် (ဆက်တင် မလိုက်နာ)။
//  ယခု — `min(var(--logo-size, 48px), 42px)` ဖြင့် cap သာ ချသည် (setting သေးလျှင် သေးသည့်အတိုင်း လိုက်နာ ·
//  ကြီးလျှင် 42px တွင် ရပ်၍ header က compact ကျန်သည်)။
//
//  ဤ test က ထို စည်းမျဉ်း ပြန်မပျက်စေရန် CSS ကို text အဖြစ် စစ်သည် (media query များကို jsdom
//  က တွက်မပေးသဖြင့် computed style ဖြင့် စစ်လို့မရပါ)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// မှတ်ချက် (/* … */) များကို ဖယ်သည် — မဟုတ်လျှင် မှတ်ချက်ထဲက စာသား ("min()", "42px") များက
// စစ်ဆေးမှုကို လွဲမှားစေသည်
const SITE_CSS = fs
  .readFileSync(path.join(__dirname, '..', 'styles', 'site.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * rule တစ်ခု၏ declaration block မှ အရွယ် declaration များ — width/height နှင့် max-width/max-height။
 * ⬛ icon-size system (၂၀၂၆-၁၀-၁၂) — logo သည် `width/height: auto` + `max-*` token cap ဖြစ်သည်အတွက်
 * `max-*` ကိုပါ ထည့်စစ်ရသည် (မဟုတ်လျှင် `auto` ၏ အမှန် အရွယ် ကို လွတ်သွားမည်)။
 */
function sizeDecls(block) {
  return block
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .filter((d) => /^(max-)?(width|height)\s*:/.test(d))
    .map((d) => d.slice(d.indexOf(':') + 1).trim());
}

/** `.site-logo img { … }` rule အားလုံး (base + media query နှစ်ခု = ၃ ခု) */
function logoImgBlocks() {
  const out = [];
  const re = /\.site-logo img\s*\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(SITE_CSS))) out.push(m[1]);
  return out;
}

describe('header logo size follows the configured --logo-size', () => {
  test('.site-logo img rule ရှိသည် (base + media query နှစ်ခု = ၃ ခု)', () => {
    expect(logoImgBlocks().length).toBe(3);
  });

  test('logo အရွယ် declaration တိုင်းသည် --logo-size ကို ရည်ညွှန်းသည် (42px ပုံသေ မရှိ)', () => {
    for (const block of logoImgBlocks()) {
      const sizes = sizeDecls(block);
      expect(sizes.length, 'width/height + max-* cap ရှိရမည်').toBeGreaterThanOrEqual(2);
      for (const v of sizes) {
        // `auto` ကို ခွင့်ပြုသည် — width/height: auto + `max-*` cap (မူရင်း သေးသော PNG ဆွဲချဲ့ မခံရ)
        if (v === 'auto') continue;
        expect(v, `logo အရွယ်သည် --logo-size ကို လိုက်နာရမည် (တွေ့သည်: "${v}")`).toMatch(/var\(--logo-size/);
      }
    }
  });

  test('⬛ base block — `width/height: auto` + token cap (မူရင်း သေးသော logo ဆွဲချဲ့ မခံရ)', () => {
    // ၂၀၂၆-၁၀-၁၂ အသုံးပြုသူ တောင်းဆိုချက် — icon/logo/avatar ပုံများ မူရင်းအရွယ်အတိုင်း ကြီးခြင်း မဖြစ်ရ
    const base = logoImgBlocks()[0];
    const sizes = sizeDecls(base);
    expect(sizes.filter((v) => v === 'auto').length, 'width + height နှစ်ခု auto ဖြစ်ရမည်').toBe(2);
    expect(base, 'max-width သည် --logo-size (fallback --ic-logo) မှ ရယူရမည်').toMatch(/max-width:\s*var\(--logo-size/);
    expect(base, 'max-height သည် --logo-size (fallback --ic-logo) မှ ရယူရမည်').toMatch(/max-height:\s*var\(--logo-size/);
    expect(base).toMatch(/max-width:\s*var\(--logo-size,\s*var\(--ic-logo/);
    // fixed px အရွယ် လုံးဝ မရှိရ — ရှိလျှင် သေးသော logo PNG သည် ဆွဲချဲ့ခံရမည်
    expect(base, 'fixed px width/height မရှိရ').not.toMatch(/(?:^|;)\s*(width|height)\s*:\s*[0-9.]+px/);
  });

  test('သေးသော မျက်နှာပြင်တွင် ပုံသေ 42px မဟုတ်ဘဲ min() cap ဖြစ်သည် (setting သေးလျှင် လိုက်နာ · ကြီးလျှင် compact)', () => {
    const blocks = logoImgBlocks();
    const capped = blocks.filter((b) => /min\(/.test(b));
    expect(capped.length, '≤1080px နှင့် ≤760px နှစ်ခုလုံး cap ဖြစ်ရမည်').toBe(2);
    for (const block of capped) {
      for (const v of sizeDecls(block)) {
        // `min(var(--logo-size, var(--ic-logo, 48px)), 42px)` — setting ကို လိုက်နာပြီး 42px တွင် ရပ်
        expect(v).toMatch(/^min\(var\(--logo-size,\s*var\(--ic-logo,\s*48px\)\),\s*42px\)$/);
      }
    }
    // mobile တွင် logo ကို ညှစ်ပစ်ခြင်း မဖြစ်စေရန် flex-shrink: 0 ကျန်ရမည်
    expect(SITE_CSS).toMatch(/\.site-logo img\s*\{[^}]*flex-shrink:\s*0/);
  });
});
