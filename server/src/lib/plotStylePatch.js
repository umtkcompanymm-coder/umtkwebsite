// ============================================================
//  🎨 QGIS layer ၏ **အသွင်အပြင်** (appearance) field များ — တစ်နေရာတည်း စစ်သည်
// ------------------------------------------------------------
//  ဤ စစ်ဆေးမှုကို နေရာ ၂ ခုက သုံးသည် —
//    ① `PATCH /api/plots/:id/style`  — layer တစ်ခုချင်း
//    ② `PATCH /api/plots/style`       — အားလုံး (သို့) အကွက်/ရပ်ကွက် အုပ်စု တစ်ပြိုင်နက်
//  နှစ်ခု ခွဲရေးလျှင် validation ကွဲသွားနိုင်သဖြင့် (ဥပမာ တစ်ခုက 'd7' လက်ခံ၊ တစ်ခုက ငြင်း)
//  တစ်နေရာတည်းမှ စစ်သည်။
//
//  ⚠️ ဤ module သည် **အသွင်အပြင်** field များသာ — `minZoom`/`maxZoom` (layer တစ်ခုချင်း၏
//  သဘောသဘာဝ) နှင့် `labelFields`/`labelField`/`visible` မပါပါ။
// ============================================================
import { FILL_PATTERN_KEYS } from './plotPatterns.js';

/** ဤ module က ကိုင်တွယ်သည့် field များ (အခြား field များကို မထိ) */
export const APPEARANCE_FIELDS = [
  'fill', 'fillStyle', 'fillOpacity',
  'stroke', 'weight',
  'labelColor', 'labelPx',
  // 🖋 နံပါတ် **အထူ** (font-weight) — QGIS export ထဲ မပါသည့် app ချိန်ညှိချက် (2026-10-08)
  'labelWeight',
  'haloColor', 'haloWidth',
  // 🎨 ရှာဖွေရေး ရလဒ်တွင် အကွက်ကို ဘောင်ခတ်ပြသည့် **ရွေးချယ်မှု အရောင်** (MapSearchBox)
  'selectColor',
  // ✏️ **ရွေးချယ်မှု မျဉ်းပုံစံ** (Selection Type — Line Style) — ရှာရင် အကွက် ဘောင်ခတ်သည့်
  // မျဉ်း (solid · dash · dot · dashdot)။ QGIS export ထဲ မပါသည့် app ချိန်ညှိချက် (2026-10-13)
  'selectStyle',
];

/**
 * ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type — Line Style) — ⚠️ `client/src/lib/plots.js` ၏
 * SELECT_STYLES key များနှင့် **တိတိကျကျ ညီရမည်** (constantsSync.test.js က ကာထားသည်)။
 * အစဉ်လိုက် တူရမည် — client က ဤအစဉ်အတိုင်း dropdown တွင် ပြသည်။
 */
export const SELECT_STYLE_KEYS = ['solid', 'dash', 'dot', 'dashdot'];

/** 🖋 နံပါတ် အထူ — လက်ခံသည့် အဆင့်များ (400 = ပုံမှန် · client ၏ LABEL_WEIGHTS နှင့် တူရမည်) */
export const LABEL_WEIGHTS = [300, 400, 500, 600, 700, 800, 900];

/** ကိန်း — အပိုင်းအခြား (min..max) အတွင်း မဟုတ်လျှင် undefined (ချုံ့မယူ — အမှား ပြန်ပေးရန်) */
export const clampNum = (v, min, max) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) return undefined;
  return n;
};

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
// ⚠️ alpha ကို `1.0` ပုံစံဖြင့်လည်း လက်ခံရမည် — QGIS/qgis2web က `rgba(0,255,6,1.0)` ဟု
// ထုတ်သဖြင့် ထို တန်ဖိုးကို Admin UI/API က ပြန်ပို့နိုင်ရမည် (မဟုတ်လျှင် 400 — 2026-09-24 တွင် တွေ့)
const RGBA_RE = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?:,\s*(?:0(?:\.\d+)?|1(?:\.0+)?|\.\d+)\s*)?\)$/i;
/** `#hex` (သို့) `rgb()/rgba()` ပုံစံ ဟုတ်/မဟုတ် */
export const isColor = (v) => typeof v === 'string' && (HEX_RE.test(v.trim()) || RGBA_RE.test(v.trim()));

/**
 * style JSON ကို body ထဲပါ appearance field များဖြင့် ပြင်သည် (ပါသည့် field များသာ — ကျန်တာ မထိ)။
 * @param {object} style လက်ရှိ style (DB မှ)
 * @param {object} body request body
 * @returns {{ok:true, style:object, touched:boolean} | {ok:false, error:string}}
 */
export function applyAppearancePatch(style, body) {
  const b = body || {};
  const next = { ...(style && typeof style === 'object' ? style : {}) };
  let touched = false;

  if (b.fill !== undefined) {
    if (b.fill === null || b.fill === '') delete next.fill;
    else if (isColor(b.fill)) next.fill = b.fill.trim();
    else return { ok: false, error: 'fill — အရောင် ပုံစံ မမှန်ပါ (#hex သို့ rgb/rgba)' };
    touched = true;
  }
  if (b.fillOpacity !== undefined) {
    const v = clampNum(b.fillOpacity, 0, 1);
    if (v === undefined) return { ok: false, error: 'fillOpacity — 0..1 ကြားရမည်' };
    next.fillOpacity = v;
    touched = true;
  }
  // 🖌 အဖြည့် ပုံစံ (QGIS Fill style — Horizontal · Cross · Dense 1–7 …)။
  // `solid` (သို့) ဗလာ → ဖျက် (အရောင် တစ်မျိုးတည်း ပြန်) · မဟုတ်လျှင် အမည် စစ်
  if (b.fillStyle !== undefined) {
    const v = String(b.fillStyle ?? '').trim();
    if (!v || v === 'solid') delete next.fillStyle;
    else if (FILL_PATTERN_KEYS.includes(v)) next.fillStyle = v;
    else return { ok: false, error: 'fillStyle — အဖြည့် ပုံစံ အမည် မမှန်ပါ' };
    touched = true;
  }
  if (b.stroke !== undefined) {
    if (b.stroke === null || b.stroke === '') delete next.stroke;
    else if (isColor(b.stroke)) next.stroke = b.stroke.trim();
    else return { ok: false, error: 'stroke — အရောင် ပုံစံ မမှန်ပါ' };
    touched = true;
  }
  if (b.weight !== undefined) {
    const v = clampNum(b.weight, 0.5, 8);
    if (v === undefined) return { ok: false, error: 'weight — 0.5..8 ကြားရမည်' };
    next.weight = v;
    touched = true;
  }
  if (b.labelColor !== undefined) {
    if (b.labelColor === null || b.labelColor === '') delete next.labelColor;
    else if (isColor(b.labelColor)) next.labelColor = b.labelColor.trim();
    else return { ok: false, error: 'labelColor — အရောင် ပုံစံ မမှန်ပါ' };
    touched = true;
  }
  if (b.labelPx !== undefined) {
    const v = clampNum(b.labelPx, 8, 64);
    if (v === undefined) return { ok: false, error: 'labelPx — 8..64 ကြားရမည်' };
    // labelFont ကိုပါ ဆွဲပြင် (parser က labelFont ကနေ px ဆွဲသဖြင့် နှစ်ခုလုံး တည်ညီရမည်)
    const font = String(next.labelFont || '');
    next.labelPx = v;
    next.labelFont = font.replace(/^[\d.]+px/, `${v}px`) || `${v}px 'Open Sans', sans-serif`;
    touched = true;
  }
  // 🖋 နံပါတ် အထူ (font-weight) — Admin က နံပါတ် ကို ထူ/မထူ ချိန်သည် (QGIS export ထဲ မပါ)။
  // `400` (ပုံမှန်) သည် မူလ တန်ဖိုး ဖြစ်သဖြင့် သိမ်း မထားဘဲ ဖျက် (index.json သန့်ရန် — client က
  // မရှိလျှင် 400 ဟု ယူသည်) · `null/''` လည်း ဖျက် (ပုံမှန် ပြန်ရောက်)
  if (b.labelWeight !== undefined) {
    if (b.labelWeight === null || b.labelWeight === '') {
      delete next.labelWeight;
    } else {
      const v = Number(b.labelWeight);
      if (!LABEL_WEIGHTS.includes(v)) {
        return { ok: false, error: 'labelWeight — 300/400/500/600/700/800/900 မှ ရွေးရမည်' };
      }
      if (v === 400) delete next.labelWeight; else next.labelWeight = v;
    }
    touched = true;
  }
  // နံပါတ် အနားလိုက် (halo/buffer) — QGIS ၏ text buffer။ အရောင် `null/''` → ဖျက် (halo မပြ) ·
  // အထူ 0 → halo မပြ (haloColor ကိုသာ ဖျက်လျှင် client က import အတိုင်း ပြန်ဆွဲမည် ဖြစ်သဖြင့် — နှစ်ခုလုံး စည်း)
  if (b.haloColor !== undefined) {
    if (b.haloColor === null || b.haloColor === '') delete next.haloColor;
    else if (isColor(b.haloColor)) next.haloColor = b.haloColor.trim();
    else return { ok: false, error: 'haloColor — အရောင် ပုံစံ မမှန်ပါ' };
    touched = true;
  }
  if (b.haloWidth !== undefined) {
    if (b.haloWidth === null || b.haloWidth === '') {
      delete next.haloWidth;
    } else {
      const v = clampNum(b.haloWidth, 0, 8);
      if (v === undefined) return { ok: false, error: 'haloWidth — 0..8 ကြားရမည်' };
      next.haloWidth = v;
      if (!v) delete next.haloColor; // အထူ 0 → halo လုံးဝ ပိတ်
    }
    touched = true;
  }
  // 🎨 ရွေးချယ်မှု အရောင် — ရှာဖွေရေးတွင် အကွက်ကို ဘောင်ခတ်သည့် အရောင် (QGIS import panel မှ ချိန်သည်)။
  // ဗလာ → ဖျက် (client က ပုံသေ အရောင် — SELECT_COLOR_DEFAULT — ပြန်သုံးမည်)
  if (b.selectColor !== undefined) {
    if (b.selectColor === null || b.selectColor === '') delete next.selectColor;
    else if (isColor(b.selectColor)) next.selectColor = b.selectColor.trim();
    else return { ok: false, error: 'selectColor — အရောင် ပုံစံ မမှန်ပါ' };
    touched = true;
  }
  // ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type — Line Style) — ဗလာ/`null` → ဖျက်
  // (client က မရှိလျှင် 'dash' — ယခင် `6 4` dashed အတိုင်း ပြန်ရောက်)
  if (b.selectStyle !== undefined) {
    const v = String(b.selectStyle ?? '').trim();
    if (!v) delete next.selectStyle;
    else if (SELECT_STYLE_KEYS.includes(v)) next.selectStyle = v;
    else return { ok: false, error: 'selectStyle — မျဉ်းပုံစံ အမည် မမှန်ပါ (solid/dash/dot/dashdot)' };
    touched = true;
  }
  return { ok: true, style: next, touched };
}

/** body ထဲတွင် appearance field တစ်ခုမှ မပါလျှင် true (bulk route က 400 ပြန်ရန်) */
export function hasNoAppearanceField(body) {
  const b = body || {};
  return !APPEARANCE_FIELDS.some((k) => b[k] !== undefined);
}
