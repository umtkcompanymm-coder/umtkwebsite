const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/**
 * မူလပုံ (Cover) ၏ Reframe စနစ် — Admin မှ ဆွဲ + Zoom ဖြင့် ချိန်ထားသည့်
 * အတိုင်း Website တွင် တိတိကျကျ (WYSIWYG) ပြရန် တွက်ချက်မှုများ။
 *
 *  · cover_pos  — "x% y%" focal point (object-position)
 *  · cover_zoom — 1 = မူလ · 1–3 (transform: scale)
 *
 * ဤနှစ်ခု တွဲသုံးသည့် အခါ —
 *   img { object-fit: cover; object-position: x% y%;
 *         transform: scale(z); transform-origin: x% y%; }
 * object-position ၏ အမှတ်သည် box ထဲတွင် တိတိကျကျ (x%, y%) နေရာသို့
 * ရောက်သဖြင့် transform-origin ကို ထိုအမှတ်တွင်ထားလျှင် Zoom လုပ်သည့်အခါ
 * ရွေးထားသည့် နေရာ (ဥပမာ အိမ်) သည် မြင်ကွင်းထဲ မှ မလွင့်ပါ။
 *
 * ⚠️ Zoom ကို CSS variable (`--cz` · `--cz-origin`) ဖြင့် ပို့သည် — hover
 * ချဲ့မှု (scale × 1.07) နှင့် တွဲဖက် အလုပ်လုပ်နိုင်ရန် (inline transform က
 * CSS hover transform ကို လွှမ်းမိုးသွားမည် ဖြစ်သဖြင့်)။
 */
export const COVER_HERO_RATIO = '16 / 7';   // Website hero (လက်ရှိ landscape ဘောင်)
export const COVER_CARD_RATIO = '16 / 10';  // စာရင်းကတ် (grid)
export const COVER_ZOOM_MIN = 1;
export const COVER_ZOOM_MAX = 3;

/** "x% y%" → {x, y} — တန်ဖိုး မရှိ/မမှန် လျှင် အလယ် (50/50) */
export function parseCoverPos(pos) {
  const m = String(pos || '').match(/(-?\d+(?:\.\d+)?)%\s+(-?\d+(?:\.\d+)?)%/);
  if (!m) return { x: 50, y: 50 };
  return { x: clamp(Number(m[1]), 0, 100), y: clamp(Number(m[2]), 0, 100) };
}

/** cover_zoom → 1–3 (မရှိ/မမှန် လျှင် 1) */
export function parseCoverZoom(z) {
  const n = Number(z);
  if (!Number.isFinite(n)) return 1;
  return Math.min(COVER_ZOOM_MAX, Math.max(COVER_ZOOM_MIN, Math.round(n * 100) / 100));
}

/** {x, y} → "x% y%" (သိမ်းရန် format) */
export function formatCoverPos({ x, y }) {
  return `${Math.round(x)}% ${Math.round(y)}%`;
}

/** ပုံတစ်ခု၏ cover_pos/zoom သည် default (မချိန်ရသေး) ဖြစ်/မဖြစ် */
export const isDefaultCover = (pos, zoom) => {
  const p = parseCoverPos(pos);
  return p.x === 50 && p.y === 50 && parseCoverZoom(zoom) === 1;
};

/**
 * <img> အတွက် style object — object-position + zoom CSS variables။
 * အသုံးပြုသည့် CSS တွင် `transform: scale(var(--cz, 1))` နှင့်
 * `transform-origin: var(--cz-origin, 50% 50%)` ရှိရမည်။
 */
export function coverStyle(cover_pos, cover_zoom) {
  const { x, y } = parseCoverPos(cover_pos);
  const zoom = parseCoverZoom(cover_zoom);
  const pos = `${x}% ${y}%`;
  return { objectPosition: pos, '--cz': zoom, '--cz-origin': pos };
}

/**
 * မြေပုံ popup ကဲ့သို့ HTML string အတွင်း ထည့်ရန် inline CSS —
 * `coverStyle` နှင့် တူညီသည့် တန်ဖိုးများ (CSS က scale/origin ကို ဖတ်သည်)။
 */
export function coverCss(cover_pos, cover_zoom) {
  const { x, y } = parseCoverPos(cover_pos);
  const zoom = parseCoverZoom(cover_zoom);
  const pos = `${x}% ${y}%`;
  return `object-position:${pos};--cz:${zoom};--cz-origin:${pos}`;
}
