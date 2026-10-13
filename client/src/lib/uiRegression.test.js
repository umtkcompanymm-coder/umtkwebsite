// ============================================================
//  🧪 UI REGRESSION — သုံးခုလုံး **တစ်နေရာတည်းမှ** စစ်သည်
// ------------------------------------------------------------
//   ① 🗺 မြေပုံ zoom      — အကွက်/နယ်နိမိတ် layer သည် zoom ချဲ့လာစဉ် ပြန်မပျောက်ရ ·
//                            ထောင့် ခလုတ်စု မထပ်ကျရ · zoom ဂဏန်း အကြိုပြ မပြန်လာရ
//   ② ⬛ icon အရွယ်       — `--ic-*` token ↔ JS parity · icon/logo/avatar ပုံများ
//                            မူရင်း အရွယ်ထက် ကြီးအောင် ဆွဲချဲ့ မခံရ
//   ③ 📐 စာသား အကွက်ကျော် — flex box ထဲက ရှည်သည့် စာသား (မြန်မာ အစု) သည်
//                            အကွက် မကျော်ရ (`min-width: 0` + `overflow-wrap: anywhere`)
//
//  ဤဖိုင်၏ ရည်ရွယ်ချက် — “ဒီသုံးချက်ကို ဘယ်မှာ စစ်လဲ” ဆိုသည့် အဖြေ **တစ်နေရာတည်း** ရှိစေရန်။
//  အသေးစိတ် guard များ (မြေပုံ corner stack · spec card · logo size · prop social icon …)
//  သည် ရှိရင်းစွဲအတိုင်း ဆက်ရှိသည် — ဤ suite က ၎င်းတို့ကို **အစားထိုး မဟုတ်**၊
//  (က) ထို guard ဖိုင်များ မပျောက်ကြောင်း စစ်သည် (ဆေးမပျောက်စေရ)
//  (ခ) သုံးခုလုံး၏ အဓိက တားမြစ်ချက်ကို ဒေတာ/ကုဒ်အစစ်ဖြင့် ပြန်စစ်သည်။
//
//  စစ်ရန် — `cd client && npm run test:ui`  (ဤဖိုင် + သုံးခုလုံး၏ အသေးစိတ် guard များ)
//  jsdom က layout/cascade/`@media` တွက်မပေးသဖြင့် CSS ကို `lib/cssAudit.js` (shared parser)
//  ဖြင့် text အဖြစ် စစ်သည် · ဒေတာ/သင်္ချာ ကို real module ဖြင့် စစ်သည်။
// ============================================================
import { describe, it, expect } from 'vitest';
import bundledPlots from '../../public/plots/index.json';
// ① မြေပုံ zoom — တကယ့် စည်းမျဉ်း + တကယ့် bundle ဒေတာ
import { auditZoomRanges, visibleRanges } from './zoomAudit.js';
import { layerVisibleAtZoom } from './plots.js';
// ② icon အရွယ် — token ဇယား + cap သင်္ချာ + shared CSS audit
import { ICON_SIZES, ICON_ROLE_SIZES, allSizeTokens, cappedSize, iconStyle } from './iconSizes.js';
import { blockOf, fileExists, hasDecl, prop, readSource, readStyle, selectorList, rules } from './cssAudit.js';
import { CAPPED_SELECTORS, iconImgCapOffenders, rawIconImgOffenders } from './iconCssAudit.js';

const BASE = readStyle('base.css');
const SITE = readStyle('site.css');
const ADMIN = readStyle('admin.css');
const MAP = readStyle('map.css');
const PLOTS_LAYER_SRC = readSource('client/src/components/PlotsLayer.jsx') || '';

// ============================================================
//  ① 🗺 မြေပုံ zoom
// ============================================================
describe('① 🗺 မြေပုံ zoom — ချဲ့လာစဉ် layer မပျောက်ရ · ထောင့် ခလုတ် မထပ်ရ', () => {
  it('အကွက် အစစ် (public/plots/index.json) — zoom 3→20 ချဲ့လာစဉ် layer တစ်ခုမှ ပြန်မပျောက်', () => {
    const report = auditZoomRanges(bundledPlots.sets);
    expect(report.violations, 'zoom ချဲ့လာစဉ် ပျောက်သည့် layer ရှိလျှင် အသုံးပြုသူ အကွက် ဆုံးရှုံးသည်').toEqual([]);
    // ပေါ်ပြီးသော အကွက်များ — zoom အဆုံး (20) အထိ ဆက်ပေါ်ရမည်
    for (const row of report.rows.filter((r) => r.kind === 'plot' && r.everVisible)) {
      expect(row.lastVisible, `${row.id} — zoom ${report.to} အထိ ပေါ်ရမည်`).toBe(report.to);
    }
  });

  it('စစ်ဆေးမှုသည် အလွတ် မဟုတ် — စည်းမျဉ်း အဟောင်း (z≥18 တွင် ဖျောက်) ကို ဖမ်းမိသည်', () => {
    // ဤ test က “ဘာမှ မစစ်ဘဲ အောင်” မဖြစ်စေရန် — ဟောင်း စည်းမျဉ်း ပြန်ထည့်လျှင် FAIL ဖြစ်ကြောင်း သက်သေ
    const legacy = (set, zoom) => (set.kind === 'plot' && zoom >= 18 ? false : layerVisibleAtZoom(set, zoom));
    const sample = bundledPlots.sets.filter((s) => s.kind === 'plot').slice(0, 3);
    expect(sample.length, 'bundle ထဲ အကွက် layer ရှိရမည် (မဟုတ်လျှင် ဤစစ်ချက် အလွတ်)').toBeGreaterThan(0);
    const report = auditZoomRanges(sample, { visibleAt: legacy });
    expect(report.violations.some((v) => v.reason === 'hidden_on_zoom_in')).toBe(true);
    // အပိုင်းအခြား သင်္ချာ (audit ၏ အခြေခံ) မှန်ကန်ကြောင်း
    expect(visibleRanges([16, 17, 18], [false, true, true])).toEqual([{ from: 17, to: 18 }]);
  });

  it('ထောင့် ခလုတ်စု — ကိုယ်တိုင် absolute မဟုတ်၊ `.map-corner-stack` ၏ flow ထဲ (ထပ်ကျ မဖြစ်ရ)', () => {
    for (const sel of ['.map-boundary-wrap', '.map-plots-wrap']) {
      const block = blockOf(MAP, sel);
      expect(block, `${sel} ရှိရမည်`).toBeTruthy();
      expect(hasDecl(block, /^position\s*:\s*absolute/), `${sel} ကိုယ်တိုင် absolute ဖြစ်လျှင် ထပ်ကျမည်`).toBe(false);
      expect(hasDecl(block, /^bottom\s*:/), `${sel} တွင် bottom ကိုယ်တိုင် မထားရ`).toBe(false);
    }
    const stack = blockOf(MAP, '.map-corner-stack');
    expect(stack, '.map-corner-stack ရှိရမည်').toBeTruthy();
    expect(hasDecl(stack, /^flex-direction\s*:\s*column-reverse/)).toBe(true);
    expect(hasDecl(stack, /^max-height\s*:\s*calc\(100%\s*-\s*\d+px\)/), 'ထိပ်ညာ ခလုတ်စု အောက်တွင်သာ ရှိရမည်').toBe(true);
  });

  it('zoom အကြိုပြ ဂဏန်း မပြန်လာရ — အကွက်နံပါတ် label ကို ထောင့် box အောက်တွင် ချန်သည်', () => {
    expect(PLOTS_LAYER_SRC).not.toContain('className="map-plots-hint"');
    expect(PLOTS_LAYER_SRC).not.toContain('String(total)');
    expect(PLOTS_LAYER_SRC).not.toContain('zoom ${zoomHint.value}+');
    expect(PLOTS_LAYER_SRC, 'label ကို ထောင့် box နှင့် တိုက်၍ ချန်ရမည်').toContain("querySelector('.map-corner-stack')");
    expect(PLOTS_LAYER_SRC).toContain('pointInRect(labelAnchorPx(item, map), corner, CORNER_PAD_PX)');
  });
});

// ============================================================
//  ② ⬛ icon အရွယ်
// ============================================================
describe('② ⬛ icon အရွယ် — token တစ်နေရာတည်း · PNG မူရင်းအတိုင်း ကြီး မဖြစ်ရ', () => {
  it('CSS (`:root --ic-*`) ↔ JS (`lib/iconSizes.js`) တန်ဖိုး တူညီသည်', () => {
    const cssTokens = {};
    for (const m of BASE.matchAll(/(--ic-[a-z0-9-]+)\s*:\s*([0-9.]+)px/gi)) cssTokens[m[1]] = parseFloat(m[2]);
    const jsTokens = allSizeTokens();
    for (const [name, px] of Object.entries(jsTokens)) {
      expect(cssTokens[name], `${name} — base.css :root (JS: ${px}px)`).toBe(px);
    }
  });

  it('icon-ish `<img>` rule တွင် fixed px အရွယ် မရှိရ (max cap ဖြင့်သာ)', () => {
    expect(iconImgCapOffenders()).toEqual([]);
    // “ဘာမှ မစစ်ဘဲ အောင်” မဖြစ်စေရ — ဖမ်းစက် ကိုယ်တိုင် အလုပ်လုပ်ကြောင်း သက်သေ
    const fake = iconImgCapOffenders([{ file: 'synthetic.css', css: '.prop-social-btn img { width: 22px; height: 22px; }' }]);
    expect(fake.map((o) => o.selector)).toEqual(['.prop-social-btn img']);
    const capped = iconImgCapOffenders([{ file: 'synthetic.css', css: '.prop-social-btn img { width: auto; max-width: 22px; }' }]);
    expect(capped, 'cap ရှိလျှင် ချွင်းချက် မဟုတ်').toEqual([]);
  });

  it('တိုင်ချက်ဖြင့် ပြင်ခဲ့သည့် selector များ — token cap မပျောက်ရ', () => {
    const styleOf = { 'base.css': BASE, 'site.css': SITE, 'admin.css': ADMIN };
    const missing = [];
    for (const [file, selector, need] of CAPPED_SELECTORS) {
      const block = blockOf(styleOf[file], selector);
      if (!block) { missing.push(`${file} → ${selector} (rule မရှိ)`); continue; }
      if (!/max-width\s*:/.test(block) || !/max-height\s*:/.test(block)) missing.push(`${file} → ${selector} (cap မရှိ)`);
      if (need.startsWith('--') && !block.includes(need)) missing.push(`${file} → ${selector} (${need} မပါ)`);
    }
    expect(missing).toEqual([]);
  });

  it('PNG icon များကို raw `<img>` မဟုတ်ဘဲ IconImg (token) ဖြင့် ဆွဲသည်', () => {
    expect(rawIconImgOffenders()).toEqual([]);
  });

  it('ဆွဲချဲ့ မဖြစ်နိုင်ကြောင်း သင်္ချာ — `min(box, natural)` · သေးသော PNG သည် မူရင်းအတိုင်း', () => {
    expect(cappedSize(ICON_ROLE_SIZES['social-btn'], 16), '16×16 PNG ကို 22px အထိ မဆွဲရ').toBe(16);
    expect(cappedSize(ICON_SIZES.lg, 96), '96×96 PNG က token အထိ ကျုံ့').toBe(ICON_SIZES.lg);
    const style = iconStyle('lg');
    expect(style.width).toBe('auto'); // fixed px မရေး — ဆွဲချဲ့ မဖြစ်
    expect(style.maxWidth).toBe(`${ICON_SIZES.lg}px`);
  });

  it('ဤသုံးခုအတွက် အသေးစိတ် guard ဖိုင်များ ရှိနေဆဲ (guard ကို ဖျက်လိုက်ခြင်း မဖြစ်ရ)', () => {
    // ⚠️ ဤ suite သည် အသေးစိတ် guard များကို အစားထိုး မဟုတ်သဖြင့် ၎င်းတို့ ပျောက်လျှင် ဤနေရာတွင် ဖမ်းသည်
    for (const rel of ['client/src/lib/iconSizeCss.test.js', 'client/src/lib/iconSizes.test.js', 'client/src/components/IconImg.test.jsx']) {
      expect(fileExists(rel), `${rel} မရှိတော့ပါ`).toBe(true);
    }
  });
});

// ============================================================
//  ③ 📐 စာသား — အကွက် ကျော်ခြင်း
// ============================================================
describe('③ 📐 စာသား အကွက်ကျော်ခြင်း — flex ထဲက ရှည်စာ မထွက်ရ', () => {
  // အသုံးပြုသူ တိုင်ချက်ဖြင့် ပြင်ခဲ့ပြီး — ရှည်သည့် စာသား ထည့်သည့် သေတ္တာများ (`min-width: 0` မရှိလျှင်
  // flex/grid ကလေးသည် ၎င်း၏ min-content အောက် မဆင်းနိုင်ဘဲ အကွက်ကို ကျော်ထွက်သည်)
  const SHRINKABLE = [
    ['.spec-card > div', 'site.css', 'အိမ်ခြံမြေ အသေးစိတ် အကွက် (၂၀၂၆-၁၀-၁၂ “အကွက်လေးကို ကျော်နေတယ်”)'],
    ['.site-page .agent-profile-head > div:last-child', 'site.css', 'agent ကတ် — အမည်/အပ်ဖွဲ့ စာသား'],
    ['.kn-file-info', 'site.css', 'အသိပညာ ဖိုင် ကတ် — ဖိုင်အမည် ရှည်'],
    ['.mw-tl-left', 'admin.css', 'Brand ဘား — ကုမ္ပဏီအမည် ရှည်'],
    ['.site-filters .sf-price', 'site.css', 'ဇကာ — ဈေး အပိုင်းအခြား'],
    ['.noti-alert-prefs-title', 'admin.css', 'အသိပေးချက် ဆက်တင် ခေါင်းစဉ်'],
    ['.ai-est-wrap', 'admin.css', 'AI ခန့်မှန်း ရလဒ် အကွက်'],
    ['.map-search-item .msi-text', 'map.css', 'မြေပုံ ရှာဖွေရေး ရလဒ် စာသား'],
    ['.polygon-popup .pp-row', 'map.css', 'မြေကွက် popup row'],
    ['.area-readout .ar', 'map.css', 'ဧရိယာ ဖတ်ချက်'],
    ['.placement-body', 'admin.css', 'ကြော်ငြာ placement အကွက်'],
    ['.cover-side', 'admin.css', 'cover ဓာတ်ပုံ ဘေး စာသား'],
  ];
  const styleOf = { 'base.css': BASE, 'site.css': SITE, 'admin.css': ADMIN, 'map.css': MAP };

  it.each(SHRINKABLE)('%s — `min-width: 0` ရှိသည် (%s · %s)', (selector, file) => {
    const block = blockOf(styleOf[file], selector);
    expect(block, `${selector} သည် ${file} တွင် ရှိရမည်`).toBeTruthy();
    expect(prop(block, 'min-width'), `${selector} — min-width: 0 မရှိလျှင် ရှည်စာ အကွက်ကျော်မည်`).toBe('0');
  });

  it('spec card — label/value နှစ်ခုလုံး စာသား ကွေ့ရ (`overflow-wrap: anywhere`) · icon မကျုံ့ရ', () => {
    for (const sel of ['.spec-card-label', '.spec-card-value']) {
      const block = blockOf(SITE, sel);
      expect(block, `${sel} ရှိရမည်`).toBeTruthy();
      expect(block, `${sel} — overflow-wrap: anywhere မရှိလျှင် မြန်မာ စာအစု အကွက်ကျော်မည်`)
        .toMatch(/overflow-wrap\s*:\s*anywhere/);
    }
    const icon = blockOf(SITE, '.spec-card-icon');
    expect(prop(icon, 'flex'), 'icon က ကျုံ့သွားလျှင် စာသား နေရာ မရ — `flex: none` ဖြစ်ရမည်').toBe('none');
  });

  // ဤစစ်ချက်က “အကွက်ကျော်နိုင်သည့် နေရာ အသစ်” များကို ရှာပေးသည်။
  // ဖြေရှင်းရန် — ကျုံ့သင့်သည့် ကလေးတွင် `min-width: 0` ထည့်ပါ။
  // မလိုအပ်လျှင် (ချုံ့စရာ မရှိသည့် နေရာ) DOCUMENTED ထဲ **အကြောင်းပြချက်နှင့်** ထည့်ပါ။
  const DOCUMENTED = [
    ['.pl-step', 'centered step chip (flex: 1) — စာသား ကိုယ်တိုင် ကွေ့သည် · ကပ်လျက် ချုံ့စရာ မရှိ'],
    ['.heatmap .hm-label', 'heatmap ဘေး label — ညာညှိ · ချုံ့စရာ တူညီသည့် flex row မဟုတ်'],
    ['.mw-tl-right', 'toolbar ညာညာ အုပ်စု — by design nowrap · ကိုယ်တိုင် ကျုံ့စရာ မလို'],
    ['.leaflet-draw-actions a', 'leaflet-draw library ခလုတ် — ကိုယ်တိုင် nowrap (library ဒီဇိုင်း)'],
  ];

  /** nowrap/ellipsis flex row များထဲမှ `min-width: 0` မရှိသည့် (သို့) ≠ မှတ်တမ်းတင်ထားသည့် selector များ */
  function flexOverflowRisks(allow) {
    const all = [
      ...rules(BASE).map((r) => ({ ...r, file: 'base.css' })),
      ...rules(SITE).map((r) => ({ ...r, file: 'site.css' })),
      ...rules(ADMIN).map((r) => ({ ...r, file: 'admin.css' })),
      ...rules(MAP).map((r) => ({ ...r, file: 'map.css' })),
    ];
    const shrinkable = new Set(
      all.filter((r) => /min-width\s*:\s*0/.test(r.body)).flatMap((r) => selectorList(r.selector)),
    );
    const risky = [];
    for (const r of all) {
      if (!/display\s*:\s*flex/.test(r.body)) continue;
      if (!/text-overflow\s*:\s*ellipsis/.test(r.body) && !/white-space\s*:\s*nowrap/.test(r.body)) continue;
      for (const sel of selectorList(r.selector)) {
        if (shrinkable.has(sel) || allow.has(sel)) continue;
        risky.push(`${r.file} → ${sel}`);
      }
    }
    return risky;
  }

  const documented = new Set(DOCUMENTED.map(([s]) => s));

  it('ဖမ်းစက် ကိုယ်တိုင် အလုပ်လုပ်ကြောင်း — ချွင်းချက် မထည့်ဘဲ စစ်လျှင် documented ၄ ခုလုံး တွေ့ရသည်', () => {
    // ဤ assertion မရှိလျှင် scan သည် တစ်ခါမှ မဖမ်းမိဘဲ “အောင်” နေနိုင်သည်
    expect(flexOverflowRisks(new Set()).length, 'scan သည် အနည်းဆုံး documented ၄ ခုကို ဖမ်းရမည်')
      .toBe(DOCUMENTED.length);
  });

  it('🛡 flex ထဲ nowrap/ellipsis သုံးသည့် selector များ — `min-width: 0` ရှိရမည် (သို့) မှတ်တမ်းတင်ထားရမည်', () => {
    expect(
      flexOverflowRisks(documented),
      'ဤ selector များတွင် ရှည်စာ အကွက်ကျော်နိုင်သည် — `min-width: 0` ထည့်ပါ (မလိုအပ်လျှင် အကြောင်းပြချက်နှင့် DOCUMENTED ထဲ ထည့်ပါ)',
    ).toEqual([]);
  });
});

// ============================================================
//  🧰 shared CSS audit parser (uiRegression + အခြား guard များ၏ အရင်းအမြစ်)
// ============================================================
describe('🧰 cssAudit helper — CSS ဖတ်ခြင်း မှန်ကန်ကြောင်း (test အလွတ် မဖြစ်စေရ)', () => {
  it('`@media` အတွင်း rule များကို ဖတ်နိုင်သည် (context ပါ မှတ်သည်)', () => {
    const inside = rules(SITE).filter((r) => r.selector === '.site-logo img');
    expect(inside.length, '.site-logo img rule များ (base + media query) ရှိရမည်').toBeGreaterThanOrEqual(3);
    expect(inside.some((r) => r.media && /max-width/.test(r.media)), 'media query အတွင်း rule ကို context ဖြင့် မှတ်ရမည်').toBe(true);
  });

  it('grouped selector (`a, b`) ကို ခွဲ၍ ရှာသည် · မှတ်ချက် ထဲက စာသား မရောရ', () => {
    const sel = '.login-logo img';
    expect(selectorList('.a, .b > img').includes('.a')).toBe(true);
    expect(blockOf(BASE, sel), 'grouped selector ထဲ ပါလျှင် ရှာတွေ့ရမည်').toBeTruthy();
    // မှတ်ချက် ဖယ်ထားသဖြင့် CSS အတွင်း မှတ်ချက် စာသား မကျန်ရ
    expect(BASE.includes('/*')).toBe(false);
  });
});
