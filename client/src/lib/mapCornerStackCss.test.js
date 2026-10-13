// ============================================================
//  🗺 မြေပုံ ညာဘက်အောက်ထောင့် — ခလုတ်/အရောင် အညွှန်း ထပ်မကျစေရန် guard
//
//  ⚠️ မူလ အခြေအနေ (bug · ၂၀၂၆-၁၀-၀၇ တွင် တွေ့ပြီး ပြင်):
//    · `.map-boundary-wrap` (bottom 26px) နှင့် `.map-plots-wrap` (bottom 74px) နှစ်ခုလုံး
//      `position: absolute` — ခလုတ်တစ်ခုချင်း ကိုယ်တိုင် ချိန်ထားသည်။
//    · "နယ်နိမိတ် အရောင်" အညွှန်း (`.map-boundary-legend`) ကလည်း absolute (`bottom: 100% + 8px`)
//      ဖြစ်သဖြင့် အပေါ်ဘက် ရှိပြီးသား အကွက် ခလုတ် + အကွက် အညွှန်း ပေါ်သို့ **ထပ်** ကျသည်
//      (DOM အစီအစဉ်အရ ထိုနှစ်ခုက z-index တူညီသဖြင့် နောက်ကျသည့် အကွက် ခလုတ်က ဖုံးသည်)။
//
//  ဖြေရှင်းချက် — ထောင့် တစ်ခုလုံးကို `.map-corner-stack` (flow · flex column-reverse) ထဲ
//  ထည့်၍ အညွှန်း ဖွင့်ချိန် အထက်ရှి ခလုတ်များကို တွန်း (ဘယ်တော့မှ မထပ်)။
//
//  jsdom က layout တွက်မပေးသဖြင့် computed style ဖြင့် စစ်လို့ မရပါ — ထို့ကြောင့်
//  map.css နှင့် မြေပုံ host ဖိုင်များကို text အဖြစ် စစ်သည် (notiPanelSectionsCss.test.js နည်းတူ)။
//
//  🧱 ၂၀၂၆-၁၀-၀၈ — အသုံးပြုသူ တိုင်ချက်: ‟အကွက် နဲ့ နယ်နိမိတ် Button ကြားမှာ ဟနေတယ်၊ အဲ့ကြားထဲ
//    နံပါတ်ပြနေတာရှိရင် ဖျောက်လိုက်ပါ”။ ဖြေရှင်းချက် — (၁) အရေအတွက်/zoom အကြိုပြ pill
//    (`.map-plots-hint`) ကို ဖယ်ပြီး ထို စာသားကို ခလုတ်၏ ထဲ (`.map-boundary-info` — `status`) သို့
//    ရွှေ့သည် (ခလုတ် ၂ ခု ကြားကွက် ထဲ နံပါတ် မကျန်ရ) · (၂) ထောင့် ခလုတ်စု အောက် ကျသည့်
//    အကွက်နံပါတ် label များကို PlotsLayer က ချန်သည် (`pointInRect` — အောက်တွင် guard)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// မှတ်ချက် (/* … */) များကို ဖယ်သည် — မဟုတ်လျှင် မှတ်ချက်ထဲက စာသားများ စစ်ဆေးမှုကို လွဲမှားစေသည်
const MAP_CSS = fs
  .readFileSync(path.join(__dirname, '..', 'styles', 'map.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

/** selector တစ်ခု၏ ပထမဆုံး declaration block */
function blockOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const m = MAP_CSS.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : null;
}

function decls(block) {
  return String(block || '').split(';').map((d) => d.trim()).filter(Boolean);
}
const hasDecl = (block, re) => decls(block).some((d) => re.test(d));

const readSrc = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

describe('🗺 မြေပုံ ညာဘက်အောက်ထောင့် — ထပ် မကျစေရန် CSS', () => {
  it('ထောင့် ခလုတ်များ — ကိုယ်တိုင် absolute မဟုတ်တော့ဘဲ stack ၏ flow ထဲ ရှိသည်', () => {
    for (const sel of ['.map-boundary-wrap', '.map-plots-wrap']) {
      const block = blockOf(sel);
      expect(block, `${sel} ရှိရမည်`).toBeTruthy();
      expect(hasDecl(block, /^position\s*:\s*absolute/), `${sel} absolute မဖြစ်ရ`).toBe(false);
      expect(hasDecl(block, /^bottom\s*:/), `${sel} တွင် bottom ကိုယ်တိုင် မထားရ`).toBe(false);
    }
  });

  it('.map-corner-stack — အောက်ခြေ ညာဘက် · column-reverse (နယ်နိမိတ် ခလုတ် အောက်ဆုံး) · အမြင့် ကန့်သတ်', () => {
    const block = blockOf('.map-corner-stack');
    expect(block).toBeTruthy();
    expect(hasDecl(block, /^position\s*:\s*absolute/)).toBe(true);
    expect(hasDecl(block, /^bottom\s*:\s*26px/)).toBe(true);
    expect(hasDecl(block, /^right\s*:\s*10px/)).toBe(true);
    expect(hasDecl(block, /^flex-direction\s*:\s*column-reverse/)).toBe(true);
    // ထိပ်ညာ ခလုတ်စု (≈၁၂၈px) အောက်တွင်သာ ရှိရမည် — မဟုတ်လျှင် fullscreen/locate ကို ထပ်သည်
    expect(hasDecl(block, /^max-height\s*:\s*calc\(100%\s*-\s*\d+px\)/)).toBe(true);
  });

  it('နယ်နိမိတ် အညွှန်း — absolute မဟုတ် · ပုံသေ ဖျောက် · ဖွင့်ချိန် flow ထဲ ပေါ်လာ · နေရာ ကျဉ်းလျှင် scroll', () => {
    const base = blockOf('.map-boundary-legend');
    expect(base).toBeTruthy();
    expect(hasDecl(base, /^position\s*:\s*absolute/), 'အညွှန်း absolute မဖြစ်ရ (ထပ်ကျမည်)').toBe(false);
    expect(hasDecl(base, /^display\s*:\s*none/), 'ပုံသေ ဖျောက်ထားရမည်').toBe(true);

    const shown = blockOf('.map-boundary-wrap.show-legend .map-boundary-legend');
    expect(shown).toBeTruthy();
    expect(hasDecl(shown, /^display\s*:\s*flex/)).toBe(true);
    expect(hasDecl(shown, /^overflow-y\s*:\s*auto/), 'နေရာ မလုံလောက်လျှင် ကိုယ်တိုင် scroll ရမည်').toBe(true);
    expect(hasDecl(shown, /^min-height\s*:\s*0/)).toBe(true);
  });

  it('ခလုတ်များ/အမှား — အရွယ် မလျော့ရ (flex: none) · အညွှန်း များ — ကိုယ်တိုင် လျော့/scroll', () => {
    const btn = blockOf('.map-boundary-wrap > .map-boundary-btn');
    expect(btn, '.map-boundary-wrap > .map-boundary-btn ရှိရမည်').toBeTruthy();
    expect(hasDecl(btn, /^flex\s*:\s*none/)).toBe(true);

    const err = blockOf('.map-plots-wrap > .map-plots-err');
    expect(err, '.map-plots-wrap > .map-plots-err ရှိရမည်').toBeTruthy();
    expect(hasDecl(err, /^flex\s*:\s*none/)).toBe(true);

    const shrinkable = blockOf('.map-plots-wrap > .map-plots-legend');
    expect(shrinkable, '.map-plots-wrap > .map-plots-legend ရှိရမည်').toBeTruthy();
    expect(hasDecl(shrinkable, /^flex\s*:\s*0\s+1\s+auto/)).toBe(true);
    expect(hasDecl(shrinkable, /^overflow-y\s*:\s*auto/)).toBe(true);
  });

  it('🧱 လမ်းကြောင်းပြ (.map-nav-btn) — အောက်ခြေမှ ခွာ · corner-stack နှင့် တန်း (26px)', () => {
    // ၂၀၂၆-၁၀-၀၈ အသုံးပြုသူ တိုင်ချက် — “လမ်းကြောင်းပြ Button က အောက်ခြေ အရမ်းကပ်နေတယ်”
    // (bottom: 12px — ညာဘက် corner-stack ၏ 26px ထက် ၁၄px နိမ့်၍ မြေပုံအောက်ခြေတွင် ကပ်နေ)
    const block = blockOf('.map-nav-btn');
    expect(block, '.map-nav-btn ရှိရမည်').toBeTruthy();
    expect(hasDecl(block, /^position\s*:\s*absolute/)).toBe(true);
    expect(hasDecl(block, /^bottom\s*:\s*26px/), 'corner-stack (26px) နှင့် တန်းရမည်').toBe(true);
    expect(hasDecl(block, /^left\s*:\s*10px/)).toBe(true);
  });

  it('🧭 popup ထဲ Get Direction pill (.mm-nav) — အောက်ခြေနှင့် မကပ် · စာသား အတို (“လမ်းကြောင်းပြ” သာ)', () => {
    // ၂၀၂၆-၁၀-၀၈ အသုံးပြုသူ တိုင်ချက် ၂ ချက်:
    //  ① “Button က အောက်ခြေ အရမ်းကပ်နေတယ်” — `.mm-nav` ၏ မူလ margin သည် `10px 13px 0` ဖြစ်၍
    //    `.mm-body` ၏ အောက်တွင် ရှိလျှင် popup အောက်ခြေ အနားသတ်နှင့် ကပ်နေခဲ့သည်
    //  ② “စာအရမ်းရှည်တယ် · လမ်းကြောင်းပြ လောက်ဆိုရပြီ” — pill သည် popup အနံ (230px) အတွင်း ကျဉ်းကျဉ်း ဝင်ရ
    const last = blockOf('.map-marker-popup .mm-nav:last-child');
    expect(last, '.mm-nav:last-child rule ရှိရမည် (popup အောက်ခြေနှင့် မကပ်ရ)').toBeTruthy();
    expect(hasDecl(last, /^margin-bottom\s*:\s*(1[0-9]|[2-9][0-9])px/), 'အောက်ခြေ margin ≥ 10px ရှိရမည်').toBe(true);
    // စာသား အတို — ရှည်သည့် label ကို ဤ pill များတွင် ပြန်မသုံးရ (MapSearchBox · PlotsLayer · SiteMap)
    for (const rel of ['components/MapSearchBox.jsx', 'components/PlotsLayer.jsx', 'components/SiteMap.jsx']) {
      const src = readSrc(rel);
      expect(src, `${rel} — mm-nav pill ရှိရမည်`).toContain('class="mm-nav"');
      expect(src, `${rel} — ရှည်သည့် label မပြန်ရ`).not.toContain("t('Google Maps လမ်းကြောင်းပြ')");
      expect(src, `${rel} — စာတိုဖြင့် ချိတ်ရမည်`).toContain("t('လမ်းကြောင်းပြ')");
    }
  });

  it('🧱 ခလုတ် ၂ ခု ကြားကွက် — အရေအတွက် pill မကျန်ရ · စာသားက ခလုတ် ထဲ · အောက်တွင် label မချိတ်ရ', () => {
    const src = readSrc('components/PlotsLayer.jsx');
    // (၁) ခလုတ်၏ အောက် သီးသန့် pill (ကြားကွက် ထဲ နံပါတ်) — လုံးဝ မရှိတော့
    // (မှတ်ချက် ထဲတွင်သာ ဟောင်း class နာမည် ဖတ်ရန် ကျန် — render လုပ်ခြင်း မရှိရ)
    expect(src).not.toContain('className="map-plots-hint"');
    // အရေအတွက်/zoom အကြိုပြ — ခလုတ် ထဲ (`status`)
    expect(src).toContain('<span className="map-boundary-info">{status}</span>');
    // 🔢 ၂၀၂၆-၁၀-၀၈ မူဝါဒ — ခလုတ်၏ status တွင် **ဂဏန်း လုံးဝ မပြ**
    // (အရေအတွက် အကြိုပြ/``zoom 17+`` များ အားလုံး ဖြုတ်ထားသည် — ၂၀၂၆-၁၀-၁၂ တွင် auto-jump ကိုပါ
    // ဖျက်ပြီး ဖြစ်သဖြင့် ချဲ့ရမည့် zoom ကို ဂဏန်းဖြင့် မပြရ — “ချဲ့ကြည့်ရန်” စကားလုံးသာ)
    expect(src).not.toContain('String(total)');
    expect(src).not.toContain('zoom ${zoomHint.value}+');
    // ဂဏန်း မပါသော အကြံပြ သာ ကျန် (zoom အလုံအလောက် မရှိလျှင်)
    expect(src).toContain('const status = on && !info && zoomHint != null ? `🔍 ${t(\'ချဲ့ကြည့်ရန်\')}` : \'\';');
    // (၂) ထောင့် ခလုတ်စု box ကို တိုင်း၍ label ချန်ခြင်း (PlotsLayer + pure helper)
    expect(src).toContain("querySelector('.map-corner-stack')");
    expect(src).toContain('pointInRect(labelAnchorPx(item, map), corner, CORNER_PAD_PX)');
    // CSS တွင်လည်း ဟောင်း pill ၏ rule မကျန်ရ
    expect(MAP_CSS).not.toContain('.map-plots-hint');
  });
});

describe('🗺 မြေပုံ host များ — stack ထဲ ခလုတ် နှစ်ခုလုံး ပါဝင်သည်', () => {
  const hosts = [
    'pages/admin/MapPage.jsx',
    'components/SiteMap.jsx',
    'components/MapDrawer.jsx',
  ];

  for (const rel of hosts) {
    it(`${rel} — map-corner-stack က နယ်နိမိတ် + အကွက် နှစ်ခုလုံးကို ဝိုင်းထားသည်`, () => {
      const src = readSrc(rel);
      const stackAt = src.indexOf('className="map-corner-stack"');
      expect(stackAt, 'map-corner-stack wrapper ရှိရမည်').toBeGreaterThan(-1);
      const boundaryAt = src.indexOf('<MapBoundaryToggle', stackAt);
      const plotsAt = src.indexOf('<PlotsLayer', stackAt);
      expect(boundaryAt, 'stack ထဲ MapBoundaryToggle ရှိရမည်').toBeGreaterThan(stackAt);
      expect(plotsAt, 'stack ထဲ PlotsLayer ရှိရမည်').toBeGreaterThan(stackAt);
      // wrapper ပိတ်သည့် </div> က နှစ်ခုလုံး၏ နောက်တွင် ရှိရမည် (အပြင် မရောက်ရ)
      const closeAt = src.indexOf('</div>', Math.max(boundaryAt, plotsAt));
      expect(closeAt).toBeGreaterThan(Math.max(boundaryAt, plotsAt));
      // တစ်ခုတည်းသာ — အပြင်တွင် ခလုတ် ထပ်မရှိရ (absolute ယခင် အတိုင်း ပြန်ဖြစ်လျှင် ထပ်ကျပြန်)
      expect(src.split('<MapBoundaryToggle').length - 1).toBe(1);
    });
  }
});
