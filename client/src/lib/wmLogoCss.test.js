// ============================================================
//  Photo watermark logo (.wm-logo) — site.css
//
//  Photo ပေါ် ထောင့်မှာ ပြသည့် ကုမ္ပဏီ logo overlay သည် **အမြဲ**
//  စတုရန်း (1:1) box ဖြစ်ပြီး `object-fit: contain` ဖြင့် logo တစ်ခုလုံး
//  မြင်ရရမည် — ဖြတ်ခံရခြင်း မဖြစ်ရ။
//
//  ရှေးက `aspect-ratio: 1 / 1` နှင့် `object-fit: contain` ကို !important
//  မထားသဖြင့် `.site-detail-hero img { aspect-ratio: 16 / 7; object-fit: cover }`
//  (specificity 0,1,1 > .wm-logo ၏ 0,1,0) က အနိုင်ရသွားပြီး hero ပေါ်က logo သည်
//  ကျဉ်းမြင့် 16:7 box ထဲ cover ဖြစ်၍ အပေါ်/အောက် ဖြတ်ခံရသည်
//  ("logo ပြတ်နေသည်" bug)။
//
//  jsdom သည် CSS cascade/specificity ကို တွက်မပေးသဖြင့် CSS ကို text အဖြစ်
//  စစ်သည် (logoSizeCss.test.js / galleryTouchCss.test.js တို့နှင့် ပုံစံတူ)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// မှတ်ချက် (/* … */) များကို ဖယ်သည် — မဟုတ်လျှင် မှတ်ချက်ထဲက စာသား
// ("16 / 7", "object-fit: cover" …) များက စစ်ဆေးမှုကို လွဲမှားစေသည်
const SITE_CSS = fs
  .readFileSync(path.join(__dirname, '..', 'styles', 'site.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

/** selector တစ်ခုအတွက် rule block များ (media query ထဲပါ ပါဝင်သည်) */
function blocks(selector) {
  const out = [];
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(esc + '\\s*\\{([^}]*)\\}', 'g');
  let m;
  while ((m = re.exec(SITE_CSS))) out.push(m[1]);
  return out;
}

/** block ထဲမှ declaration တစ်ခုကို `property: value` အဖြစ် ပြန်သည် (မရှိလျှင် null) */
function declOf(block, prop) {
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:([^;]+)`, 'i');
  const m = block.match(re);
  return m ? m[1].trim() : null;
}

describe('photo watermark logo (.wm-logo) never gets cropped', () => {
  const base = blocks('.wm-logo');

  test('.wm-logo rule ရှိသည် (အနည်းဆုံး တစ်ခု)', () => {
    expect(base.length).toBeGreaterThanOrEqual(1);
  });

  test('aspect-ratio သည် 1 / 1 !important — မဟုတ်လျှင် .site-detail-hero img ၏ 16:7 က အနိုင်ရသည်', () => {
    expect(declOf(base[0], 'aspect-ratio')).toBe('1 / 1 !important');
  });

  test('object-fit သည် contain !important — cover ဖြစ်လျှင် စတုရန်းမဟုတ်သော logo ဖြတ်ခံရသည်', () => {
    expect(declOf(base[0], 'object-fit')).toBe('contain !important');
  });

  test('အကျယ်/အမြင့်/min များသည် !important ဖြင့် ဆွဲဆန့် rule များကို အနိုင်ရသည်', () => {
    for (const prop of ['width', 'height', 'min-width', 'min-height']) {
      const v = declOf(base[0], prop);
      expect(v, `${prop} ရှိရမည်`).toBeTruthy();
      expect(v, `${prop} သည် !important ဖြစ်ရမည်`).toMatch(/!important$/);
    }
  });

  test('ထောင့်နေရာ (.tl / .tr) သည် box offset ဖြင့် ချိတ်ထားသည်', () => {
    const tl = blocks('.wm-logo.tl');
    const tr = blocks('.wm-logo.tr');
    expect(tl.length, '.wm-logo.tl ရှိရမည် (detail hero)').toBe(1);
    expect(tr.length, '.wm-logo.tr ရှိရမည် (card / gallery / lightbox)').toBe(1);
    expect(declOf(tl[0], 'left')).toBeTruthy();
    expect(declOf(tl[0], 'top')).toBeTruthy();
    expect(declOf(tr[0], 'right')).toBeTruthy();
    expect(declOf(tr[0], 'top')).toBeTruthy();
  });
});

describe('hero 🔍 ချဲ့ကြည့်ရန် pill — hero အောက်ခြေမှ ခွာထားရမည်', () => {
  // 🧱 ၂၀၂၆-၁၀-၀၈ အသုံးပြုသူ တိုင်ချက် — hero အောက်ခြေဘက်ရှိ ခလုတ် အရမ်းကပ်နေသည်
  // (ယခင် bottom: 16px — pill အမြင့် 41px နှင့် နှိုင်းယှဉ်၍ အောက်ခြေတွင် ကပ်နေသည်)
  const zoom = blocks('.site-detail-hero .hero-zoom');

  test('.site-detail-hero .hero-zoom rule ရှိသည်', () => {
    expect(zoom.length).toBeGreaterThanOrEqual(1);
  });

  test('bottom = 24px — 16px ပြန်ဆင်းလျှင် တိုင်ချက်အတိုင်း အောက်ခြေ ကပ်ပြန်သည်', () => {
    expect(declOf(zoom[0], 'bottom')).toBe('24px');
    expect(declOf(zoom[0], 'position')).toBe('absolute');
    expect(declOf(zoom[0], 'right')).toBeTruthy();
  });
});
