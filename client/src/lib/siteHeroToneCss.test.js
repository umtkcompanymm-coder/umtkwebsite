// ============================================================
//  🟩 အစိမ်းရောင် banner (hero · knowledge · banner-grad) — “ဖျော့” မဖြစ်စေရ guard
// ------------------------------------------------------------
//  ⚠️ မူလ အခြေအနေ (၂၀၂၆-၁၀-၂၁ အသုံးပြုသူ တိုင်ချက်):
//    `.site-hero` နှင့် `.kn-hero` တွင် `--accent` (ပုံသေ အနီ #ef4444) ကို 32–40% ဖြင့်
//    ညာထိပ် glow အဖြစ် ထပ်ထားသည် — အနီနှင့် အစိမ်း ရောသဖြင့် banner သည်
//    စိမ်းမှိုင်း/ဖျော့ (#508065 ခန့်) ဖြစ်သွားပြီး အစိမ်းရင့် မဟုတ်တော့ပါ။
//    `.banner-grad` ၏ နောက်ဆုံး stop ကလည်း `--brand-400` (အဖြူ 24% ရော) ဖြစ်သဖြင့်
//    ညာဘက်ခြမ်း ဖျော့ဖတ်နေသည်။
//
//  ဖြေရှင်းချက် — accent glow ကို ဖယ်၍ brand အစိမ်းသာ (brand → brand-600 → brand-800)
//    ထားသည်။ အတိမ်အနက် (depth) ကို အဖြူ 6% အောက် glow ဖြင့်သာ ထိန်းသည်။
//
//  jsdom က gradient ကို paint မလုပ်သဖြင့် CSS ကို text အဖြစ် စစ်သည်
//  (siteSegCss.test.js / mapCornerStackCss.test.js နည်းတူ)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (...rel) => fs.readFileSync(path.join(__dirname, '..', ...rel), 'utf8');
// မှတ်ချက် (/* … */) ကို ဖယ်သည် — မဟုတ်လျှင် မှတ်ချက်ထဲက စာသား (ရှင်းလင်းချက်) က စစ်ဆေးမှုကို လွဲမှားစေသည်
const SITE_CSS = read('styles', 'site.css').replace(/\/\*[\s\S]*?\*\//g, '');

/** selector တစ်ခု၏ ပထမဆုံး declaration block */
function blockOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const m = SITE_CSS.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : null;
}

const BANNERS = ['.site-hero', '.kn-hero'];

describe('🟩 အစိမ်းရောင် banner — အစိမ်းရင့် (deep green) ဖြစ်ကြောင်း guard', () => {
  for (const sel of BANNERS) {
    it(`${sel} — accent (အနီ) glow မပါရ`, () => {
      const block = blockOf(sel);
      expect(block, `${sel} သည် styles/site.css တွင် ရှိရမည်`).toBeTruthy();
      // ✅ အဓိက — accent ကို ထပ်ပြန်ထည့်လျှင် အစိမ်းရောင် ပြန် ဖျော့မည်
      expect(
        /var\(--accent/.test(block),
        `${sel} ထဲ var(--accent) ပါလျှင် အနီနှင့် အစိမ်း ရောသဖြင့် banner ပြန် ဖျော့သွားမည်`,
      ).toBe(false);
    });

    it(`${sel} — brand gradient အစိမ်းရင့်ဆုံး stop (--brand-800) ပါရ`, () => {
      const block = blockOf(sel);
      expect(/linear-gradient\(/.test(block), 'linear-gradient ရှိရမည်').toBe(true);
      // var(--brand-800) သို့ var(--brand-800, #0b3d20) — fallback ပါနိုင်သဖြင့် `\b` ဖြင့် စစ်
      expect(/var\(--brand\b/.test(block), 'အစ stop သည် var(--brand) ဖြစ်ရမည်').toBe(true);
      expect(/var\(--brand-800\b/.test(block), 'အဆုံး stop သည် var(--brand-800) ဖြစ်ရမည်').toBe(true);
    });

    it(`${sel} — အဖြူ glow သည် 10% ထက် မပိုရ (ဖျော့မည်)`, () => {
      const block = blockOf(sel);
      const m = block.match(/rgba\(255,\s*255,\s*255,\s*([0-9.]+)\)/g) || [];
      for (const item of m) {
        const a = Number(item.match(/([0-9.]+)\)$/)[1]);
        expect(a, `${sel} — rgba အဖြူ ${a} သည် 0.1 ထက် မပိုရ`).toBeLessThanOrEqual(0.1);
      }
    });
  }

  it('.banner-grad — နောက်ဆုံး stop သည် အစိမ်းရင့် (--brand-800) · brand-400 မဟုတ်', () => {
    const block = blockOf('.banner-grad');
    expect(block, '.banner-grad သည် styles/site.css တွင် ရှိရမည်').toBeTruthy();
    expect(/var\(--brand-800\b/.test(block), 'နောက်ဆုံး stop သည် var(--brand-800) ဖြစ်ရမည်').toBe(true);
    expect(
      /var\(--brand-400\b/.test(block),
      'var(--brand-400) (အဖြူ 24% ရော) ပြန်ထည့်လျှင် banner ညာဘက် ပြန် ဖျော့ဖတ်မည်',
    ).toBe(false);
  });
});
