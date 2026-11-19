// ============================================================
//  🏷 QGIS အကွက် label (Leaflet permanent tooltip) — forced reflow ကာကွယ်ရေး
// ------------------------------------------------------------
//  ပြဿနာ (2026-10-16 — “Map က Zoom in, Zoom Out မှာ QGIS data တွေ load လုပ်တာ အရမ်းကြာနေတာပါ”)။
//
//  Leaflet ၏ `Tooltip._setPosition` သည် label တစ်ခု နေရာချတိုင်း `container.offsetWidth` /
//  `offsetHeight` ကို **ဖတ်**သည် (ဗဟိုချက်ချိန်ရန် width/height လိုသဖြင့်)။ browser တွင် ထို
//  ဖတ်ချက်သည် **forced synchronous reflow** — ထိုအချိန်တွင် ပြီးခဲ့သည့် style ပြောင်းလဲမှုများ
//  အားလုံးကို layout အပြည့် ပြန်တွက်ရသည်။ ထို့အပြင် `_setPosition` သည် အရောင် class များ
//  (`leaflet-tooltip-*`) ကိုပါ ထပ်ခါတလဲလဲ ရေး/ဖျက်သဖြင့် layout invalidate → ဖတ် → invalidate
//  လည်ပတ်မှု ဖြစ်သည်။
//
//  label များကို MAX_LABELS (၈၀၀) အထိ ချိတ်ထားသဖြင့် —
//    · zoom တစ်ချက် (Leaflet က `zoom`/`viewreset` တွင် label အားလုံးကို ပြန်နေရာချသည်) → reflow ~၈၀၀
//    · pan/zoom တွင် label များ ဖျောက်/ပြန်ချိတ် (unbind/bind) → ထပ်တူ အရေအတွက်
//  ဖြစ်၍ မြေပုံ ချဲ့/ချုံ့တိုင်း စက္ကန့် တစ်ဝက်ခန့် ရပ်သွားခဲ့သည် (client ၏ main thread ပိတ်)။
//
//  ✂️ ဖြေရှင်းချက် — ဗဟိုချက်ကို **CSS** က လုပ်သည်: `.plot-label { translate: -50% -50%; }`
//  (`client/src/styles/map.css`)။ CSS `translate` သည် မူလ `transform` (Leaflet က transform ဖြင့်
//  နေရာချသည်) နှင့် **သီးခြား** property ဖြစ်သဖြင့် နှစ်ခု ပေါင်းလုပ်သည် — ရလဒ်သည် မူလ
//  (direction: 'center' — width/2, height/2 နုတ်ခြင်း) နှင့် တူညီသည်။ ထို့ကြောင့် label တစ်ခုချင်း၏
//  `_setPosition` ကို **transform သာ ရေးသည့်** function ဖြင့် အစားထိုးနိုင်သည် — layout ဖတ်ချက် ၀ ကြိမ်။
//
//  ⚠️ CSS `translate` မထောက်ပံ့သည့် browser ဖြစ်လျှင် ဤ function များသည် အလုပ်မလုပ် (`false`) —
//  PlotsLayer က Leaflet ၏ မူလ အပြုအမူအတိုင်း ဆက်သွား၍ **မြင်ကွင်း မမှား**စေရ (နှေး ဆဲ)။
// ============================================================

/**
 * label ကို မိမိ အလယ်ဗဟိုတွင် ချိန်ရန် CSS တန်ဖိုး။
 * ⚠️ `client/src/styles/map.css` ၏ `.plot-label` ထဲ ရှိသည့် `translate` တန်ဖိုးနှင့် **တူရမည်**
 * (မတူလျှင် label များ ဗဟိုချက် လွဲမည် — `plotLabelCss.test.js` က စစ်သည်)။
 */
export const LABEL_CENTER_CSS = '-50% -50%';

/**
 * လက်ရှိ browser သည် CSS `translate` (property) ကို ထောက်ပံ့သလား — ထောက်ပံ့လျှင် ဗဟိုချက်ကို
 * CSS က ချိန်နိုင်သဖြင့် Leaflet ၏ width/height ဖတ်ချက် မလိုတော့ပါ။
 * `win` ကို ပေးနိုင်သည် (စမ်းသပ်ရန်) — မပေးလျှင် လက်ရှိ `window` ကို ယူသည်။
 * @param {Window|null} [win]
 * @returns {boolean}
 */
export function labelCenterSupported(win = typeof window === 'undefined' ? null : window) {
  const css = win && win.CSS;
  if (!css || typeof css.supports !== 'function') return false;
  try {
    return css.supports('translate', LABEL_CENTER_CSS) === true;
  } catch {
    return false; // `supports` မမှန်သည့် polyfill — မူလ အပြုအမူ ဆက်
  }
}

/**
 * 🖍 နံပါတ် အနားလိုက် (QGIS text buffer / halo) — `-webkit-text-stroke` တန်ဖိုး။
 *
 * ယခင် အကောင်အထည်ဖော်မှုသည် `text-shadow` (blur) ဖြစ်သဖြင့် QGIS ၏ buffer ကဲ့သို့ **ခဲတံဖြင့်
 * ဆွဲထားသည့် အနားသတ်** မ ဖြစ်ဘဲ မှုန်ဝါးသည့် အလင်း (glow) သာ ဖြစ်ခဲ့သည် (တောင်းဆိုချက် ၂၀၂၆-၁၁-၁၆ —
 * “နံပါတ် အနားလိုက်က stroke ထားချင်တာပါ”)။
 *
 * `-webkit-text-stroke` သည် မျဉ်းကို glyph အနား **အလယ်ချိန်** ဆွဲသဖြင့် အပြင် ဘက် `haloWidth` px ရရန်
 * **၂×** ပေးရသည် (တစ်ဝက်က အတွင်းဘက် ကျ; `.plot-label` ၏ `paint-order: stroke fill` က stroke ကို
 * စာ အောက်တွင်ထားသဖြင့် စာ မ ပါးစေရ — `map.css` / `plotLabelCss.test.js` က စစ်သည်)။
 *
 * `haloWidth` 0 / အရောင် ဗလာ → `''` (= အနားလိုက် မရှိ)။ ⚠️ ထို ဗလာ တန်ဖိုးကိုလည်း **အမြဲ ရေးရမည်** —
 * style ပြောင်းချိန် အနားလိုက် အဟောင်း ကျန်ခဲ့မည် မဟုတ်စေရ။
 *
 * @param {string} haloColor
 * @param {number|string} haloWidth — QGIS buffer အထူ (px)
 * @returns {string} `-webkit-text-stroke` တန်ဖိုး (ဗလာ = ပိတ်)
 */
export function haloStrokeOf(haloColor, haloWidth) {
  const w = Number(haloWidth);
  return haloColor && w > 0 ? `${2 * w}px ${haloColor}` : '';
}

/**
 * tooltip (label) ၏ `_setPosition` ကို **layout မဖတ်**သည့် function ဖြင့် အစားထိုးသည် —
 * `DomUtil.setPosition` (transform/left-top ရေးရုံ) သာ ခေါ်သည်။
 *
 * ⚠️ Leaflet ကို ပြင်သည့် နည်းလမ်း — `_setPosition` ကို instance ပေါ်တွင် အစားထိုးသည်
 * (`L.Tooltip.include` ဖြင့် global မလုပ်ရ — အခြား မြေပုံများ၏ marker tooltip များသည်
 * width/height ဖြင့် direction တွက်သဖြင့် ထိလျှင် အားလုံး လွဲမည်)။
 *
 * @param {object} L — leaflet default export (`L.DomUtil` လိုသည်)
 * @param {object} tooltip — `fl.getTooltip()` ၏ ရလဒ်
 * @returns {boolean} true = အစားထိုးပြီး (နောက် ခေါ်ချက်တွင် ထပ် မလုပ်ရ)
 */
export function applyFastLabelPosition(L, tooltip) {
  if (!tooltip || typeof tooltip !== 'object') return false;
  if (tooltip.__plotFastPos) return true; // ဤ tooltip တွင် ပြီးသား (bind/unbind အကြိမ်ကြိမ်)
  const domUtil = L && L.DomUtil;
  if (!domUtil || typeof domUtil.setPosition !== 'function') return false; // mock/ပုံစံမမှန် — Leaflet မူလ အတိုင်း
  tooltip._setPosition = function fastSetPosition(pos) {
    // ⛔ `this._container.offsetWidth/offsetHeight` ကို **မဖတ်ရ** — ထို ဖတ်ချက်တစ်ခုလျှင်
    // layout အပြည့် ပြန်တွက်ခြင်း (forced reflow) ဖြစ်သည်။ ဗဟိုချက်ကို CSS `translate` က လုပ်သည်။
    if (!this._container) return;
    domUtil.setPosition(this._container, pos);
  };
  tooltip.__plotFastPos = true;
  return true;
}
