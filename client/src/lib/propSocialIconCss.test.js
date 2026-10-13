// ============================================================
//  📱 PropertySocialLinks icon size guard — site.css ↔ admin.css
//
//  တွေ့ချက် (၂၀၂၆-၁၀-၁၂) — Public အိမ်ခြံမြေ အသေးစိတ် စာမျက်နှာ (“📱 ချက်ချင်း မေးမြန်းရန်”
//  ကတ်) တွင် Facebook/TikTok/YouTube icon များ **~96px အထိ ကြီး**၍ Instagram/LinkedIn/X (SVG)
//  များက 24px သာ ဖြစ်နေခဲ့သည် — “Link Icon တွေက တမင် အကြီးပြတာလား?”။
//
//  အကြောင်းရင်း — `.prop-social-btn img/svg` ကို ကန့်သတ်သည့် rule များသည်
//  **admin.css တွင်သာ** ရှိသည် (AdminLayout/PortalLayout မှသာ import)။
//  public page (main.jsx → site.css) တွင် မပါသဖြင့် PNG သည် ၎င်း၏ မူရင်း အရွယ် (96×96)
//  အတိုင်း ပေါ်ပြီး — SVG များကမူ component ၏ `size={24}` attribute အတိုင်း 24px ဖြစ်နေသည်
//  (ခလုတ်ကိုယ်တိုင် 38×38)။
//
//  ဤ test က — (၁) public တွင် rule ရှိရမည် (၂) PNG ↔ SVG အရွယ် တူရမည်
//  (၃) admin.css နှင့် တူရမည် (နှစ်နေရာ ကွဲမနေရ) ကို ကာသည်။
//  CSS ကို text အဖြစ် စစ်သည် — jsdom က layout/CSS cascade ကို တွက်မပေးသဖြင့်
//  computed style ဖြင့် စစ်လို့ မရပါ (logoSizeCss.test.js ကဲ့သို့ နည်းလမ်း)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readCss = (f) => fs
  .readFileSync(path.join(__dirname, '..', 'styles', f), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ''); // မှတ်ချက်များ ဖယ် — မဟုတ်လျှင် မှတ်ချက်ထဲက "96px" များ စစ်ချက်ကို လွဲမှားစေသည်

const SITE = readCss('site.css');
const ADMIN = readCss('admin.css');

/** selector နှင့် ကိုက်သည့် rule block များ၏ declaration block စာသား */
function blocks(css, selectorRe) {
  const out = [];
  const re = new RegExp(`([^{}]*)\\{([^}]*)\\}`, 'g');
  let m;
  while ((m = re.exec(css))) {
    const sel = m[1].split('}').pop().trim();
    if (selectorRe.test(sel)) out.push({ sel, body: m[2] });
  }
  return out;
}

/** block ထဲမှ width/height တန်ဖိုးများ */
const sizes = (body) => body
  .split(';')
  .map((d) => d.trim())
  .filter((d) => /^(width|height)\s*:/.test(d))
  .map((d) => d.slice(d.indexOf(':') + 1).trim());

/** block ထဲမှ max-width/max-height တန်ဖိုးများ (PNG cap) */
const capSizes = (body) => body
  .split(';')
  .map((d) => d.trim())
  .filter((d) => /^max-(width|height)\s*:/.test(d))
  .map((d) => d.slice(d.indexOf(':') + 1).trim());

// ⬛ icon-size system (၂၀၂၆-၁၀-၁၂ နောက်ဆက်) — အရွယ်များကို base.css `:root --ic-*` token ဖြင့်
// တစ်နေရာတည်း သတ်မှတ်သည်။ ဤ test က token ကို **အမှန်တကယ် တန်ဖိုး (px)** အဖြစ် ပြန်၍ နှိုင်းယှဉ်သည်
// (မဟုတ်လျှင် `var(--ic-social-btn)` နှစ်ခု တူနေရုံဖြင့် စစ်မှုနည်းသွားမည်)
const BASE = readCss('base.css');
function tokenPx(value) {
  const v = String(value);
  const name = /var\(\s*(--ic-[a-z0-9-]+)\s*\)/i.exec(v);
  if (!name) {
    const num = /^([0-9.]+)px$/.exec(v);
    return num ? parseFloat(num[1]) : NaN;
  }
  const decl = new RegExp(`${name[1]}\\s*:\\s*([0-9.]+)px`).exec(BASE);
  return decl ? parseFloat(decl[1]) : NaN;
}

describe('PropertySocialLinks icon CSS — PNG ↔ SVG အရွယ် တူညီရမည် (public + admin)', () => {
  it('site.css တွင် `.prop-social-btn` rule ရှိသည် (public page တွင် icon ခလုတ် flex ဖြစ်ရန်)', () => {
    const b = blocks(SITE, /(^|,)\s*\.prop-social-btn\s*$/);
    expect(b.length).toBeGreaterThan(0);
    expect(b.some((x) => /display\s*:\s*flex/.test(x.body))).toBe(true);
  });

  it('site.css တွင် `.prop-social-btn img` နှင့် `.prop-social-btn svg` နှစ်မျိုးလုံး အရွယ် ကန့်သတ်ထားသည်', () => {
    // selector တစ်ခုတည်း (img, svg) အတူတူ ဖြစ်နိုင်သဖြင့် group ကို ခွဲစစ်သည်
    const group = blocks(SITE, /\.prop-social-btn\s+(img|svg)/);
    expect(group.length).toBeGreaterThan(0);
    const text = group.map((g) => g.sel).join(', ');
    expect(text).toContain('img');
    expect(text).toContain('svg');
    for (const g of group) expect(sizes(g.body).length).toBeGreaterThanOrEqual(2);
  });

  it('site.css — PNG (img) နှင့် SVG အရွယ် တူညီသည် (96px မူရင်းအတိုင်း ကြီးခြင်း ပြန်မဖြစ်ရ)', () => {
    // PNG — `max-*` token cap (width/height: auto ဖြစ်သဖြင့် မူရင်း သေးလျှင် ဆွဲချဲ့ မခံရ)
    const imgCaps = blocks(SITE, /\.prop-social-btn\s+img/).flatMap((b) => capSizes(b.body));
    expect(imgCaps.length).toBeGreaterThanOrEqual(2);
    expect(new Set(imgCaps).size).toBe(1); // max-width == max-height
    // SVG — vector ဖြစ်၍ အရွယ်ပုံသေ (နှစ်မျိုးလုံး၏ မျက်မြင် အရွယ် တူရမည်)
    const svg = blocks(SITE, /\.prop-social-btn\s+svg/).flatMap((b) => sizes(b.body));
    expect(svg.length).toBeGreaterThanOrEqual(2);
    expect(new Set(svg).size).toBe(1);
    const px = tokenPx(imgCaps[0]);
    expect(px, `token ${imgCaps[0]} ကို px အဖြစ် ဖတ်နိုင်ရမည်`).not.toBeNaN();
    expect(tokenPx(svg[0]), 'PNG နှင့် SVG အရွယ် တူရမည်').toBe(px);
    expect(px).toBeLessThan(38); // ခလုတ် 38px အတွင်း
    expect(px).toBeGreaterThanOrEqual(16); // မျက်စိဖြင့် မြင်နိုင်/နှိပ်နိုင်သော အနိမ့်ဆုံး
  });

  it('admin.css နှင့် တူညီသည် (နေရာ ၂ ခု ကွဲပြီး အရွယ် မကွဲစေရ — ဤ bug ၏ အမြစ်)', () => {
    const adminImg = blocks(ADMIN, /\.prop-social-btn\s+img/).flatMap((b) => sizes(b.body));
    const adminSvg = blocks(ADMIN, /\.prop-social-btn\s+svg/).flatMap((b) => sizes(b.body));
    expect(adminImg.length).toBeGreaterThanOrEqual(2);
    expect(adminSvg.length).toBeGreaterThanOrEqual(2);
    const siteImg = blocks(SITE, /\.prop-social-btn\s+img/).flatMap((b) => sizes(b.body));
    const siteSvg = blocks(SITE, /\.prop-social-btn\s+svg/).flatMap((b) => sizes(b.body));
    expect(adminImg).toEqual(siteImg);
    expect(adminSvg).toEqual(siteSvg);
  });

  it('icon PNG မူရင်း အရွယ်သည် ခလုတ်ထက် ကြီးသည် — CSS ကန့်သတ်ချက် လိုအပ်ကြောင်း အထောက်အထား', () => {
    const png = path.join(__dirname, '..', '..', 'public', 'icons', 'facebook.png');
    const b = fs.readFileSync(png);
    const w = b.readUInt32BE(16);
    const h = b.readUInt32BE(20);
    expect(w).toBeGreaterThan(38); // 38px ခလုတ်ထက် ကြီး → CSS မရှိလျှင် overflow
    expect(h).toBeGreaterThan(38);
  });
});
