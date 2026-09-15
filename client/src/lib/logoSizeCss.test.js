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

/** rule တစ်ခု၏ declaration block မှာ width/height တန်ဖိုးများ */
function sizeDecls(block) {
  return block
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .filter((d) => /^(width|height)\s*:/.test(d))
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
      expect(sizes.length, 'width + height နှစ်ခု ရှိရမည်').toBeGreaterThanOrEqual(2);
      for (const v of sizes) {
        expect(v, `logo အရွယ်သည် --logo-size ကို လိုက်နာရမည် (တွေ့သည်: "${v}")`).toMatch(/var\(--logo-size/);
      }
    }
  });

  test('သေးသော မျက်နှာပြင်တွင် ပုံသေ 42px မဟုတ်ဘဲ min() cap ဖြစ်သည် (setting သေးလျှင် လိုက်နာ · ကြီးလျှင် compact)', () => {
    const blocks = logoImgBlocks();
    const capped = blocks.filter((b) => /min\(/.test(b));
    expect(capped.length, '≤1080px နှင့် ≤760px နှစ်ခုလုံး cap ဖြစ်ရမည်').toBe(2);
    for (const block of capped) {
      for (const v of sizeDecls(block)) {
        expect(v).toBe('min(var(--logo-size, 48px), 42px)');
      }
    }
    // mobile တွင် logo ကို ညှစ်ပစ်ခြင်း မဖြစ်စေရန် flex-shrink: 0 ကျန်ရမည်
    expect(SITE_CSS).toMatch(/\.site-logo img\s*\{[^}]*flex-shrink:\s*0/);
  });
});
