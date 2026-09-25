// ============================================================
//  🖌 အဖြည့် ပုံစံ (fill pattern) — QGIS ၏ Symbol layer → Fill style စာရင်း
// ------------------------------------------------------------
//  QGIS တွင် အကွက်များကို အရောင် တစ်မျိုးတည်း (Solid) မဟုတ်ဘဲ hatch/dot ပုံစံ (Horizontal ·
//  Vertical · Cross · BDiagonal · FDiagonal · Diagonal X · Dense 1–7) ဖြင့် ခွဲပြသည်။
//  qgis2web export သည် ထို ပုံစံကို မထုတ်ပါ (ပုံ/pattern tile များသာ) — ထို့ကြောင့် Admin က
//  ဤ စာရင်းထဲမှ ရွေး၍ app ကိုယ်တိုင် ပုံစံကို ဆွဲသည် (အမည်များ QGIS အတိုင်း)။
//
//  ဆွဲပုံ — offscreen canvas ပေါ်တွင် tile ဆွဲပြီး `createPattern` ဖြင့် ပုံစံ အဖြစ် ပြောင်းသည်။
//  Leaflet ၏ canvas renderer သည် `ctx.fillStyle = options.fillColor` ဟု တိုက်ရိုက် သတ်မှတ်သဖြင့်
//  CanvasPattern ကို `fillColor` အဖြစ် ပေးလို့ ရသည်။ မရသည့် နေရာ (SVG renderer · jsdom ·
//  node) တွင် အရောင် တစ်မျိုးတည်း (solid) သို့ ပြန်ကျသည် — app မကျစေရ။
// ============================================================

/** QGIS ၏ Fill style စာရင်း — `key` ကို DB/API ထဲ သိမ်း · `label` ကို UI တွင် ပြ */
export const FILL_PATTERNS = [
  { key: 'solid', label: 'Solid' },
  { key: 'none', label: 'No Brush' },
  { key: 'h', label: 'Horizontal' },
  { key: 'v', label: 'Vertical' },
  { key: 'cross', label: 'Cross' },
  { key: 'bdiag', label: 'BDiagonal' },
  { key: 'fdiag', label: 'FDiagonal' },
  { key: 'diagx', label: 'Diagonal X' },
  { key: 'd1', label: 'Dense 1' },
  { key: 'd2', label: 'Dense 2' },
  { key: 'd3', label: 'Dense 3' },
  { key: 'd4', label: 'Dense 4' },
  { key: 'd5', label: 'Dense 5' },
  { key: 'd6', label: 'Dense 6' },
  { key: 'd7', label: 'Dense 7' },
];

/** ခွင့်ပြုသည့် key များ — ⚠️ server (`server/src/lib/plotPatterns.js`) နှင့် ညီရမည်
 *  (constantsSync.test.js က ကာသည်) */
export const FILL_PATTERN_KEYS = FILL_PATTERNS.map((p) => p.key);

/** Dense 1–7 ၏ အစက် အကွာအဝေး (px) — နံပါတ် ကြီးလာသည့် အတိုင်း ပိုကျပ် */
export const DENSE_GAP = { d1: 12, d2: 10, d3: 8, d4: 7, d5: 6, d6: 5, d7: 4 };

/** ထို key သည် ခွင့်ပြုထားသည့် အဖြည့် ပုံစံ ဟုတ်/မဟုတ် (`''` · null → false) */
export function isFillPattern(v) {
  return FILL_PATTERN_KEYS.indexOf(String(v ?? '')) !== -1;
}

/** key → QGIS အမည် (မရှိလျှင် 'Solid') */
export function patternLabel(key) {
  const hit = FILL_PATTERNS.find((p) => p.key === String(key ?? ''));
  return hit ? hit.label : 'Solid';
}

/** tile အရွယ် (px) — Dense အုပ်စု ပိုကျပ် · Cross/Diagonal X အနည်းငယ် ကျယ် */
export function patternTileSize(key) {
  if (DENSE_GAP[key]) return DENSE_GAP[key];
  if (key === 'cross' || key === 'diagx') return 10;
  return 8;
}

/**
 * tile တစ်ခု ပေါ်တွင် ပုံစံကို ဆွဲသည် (pure — ctx ကို ပေးလို့ရသဖြင့် test တွင် အတုအယောက်ဖြင့် စစ်နိုင်)။
 * နောက်ခံကို မဆွဲပါ (ဖောက်ထားသည်) — `fillOpacity` က အလုံးစုံကို ထိန်းရန်။
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} key FILL_PATTERN_KEYS ထဲက တစ်ခု
 * @param {string} color ပုံစံ ၏ အရောင် (QGIS fill အရောင်)
 * @param {number} [size] tile အရွယ် (px)
 */
export function drawPatternTile(ctx, key, color, size) {
  const s = Number(size) || patternTileSize(key);
  if (ctx.clearRect) ctx.clearRect(0, 0, s, s);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1;
  const line = (x1, y1, x2, y2) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  const mid = s / 2;
  switch (key) {
    case 'h': line(0, mid, s, mid); break;
    case 'v': line(mid, 0, mid, s); break;
    case 'cross': line(0, mid, s, mid); line(mid, 0, mid, s); break;
    case 'bdiag': line(0, 0, s, s); break; // ↘
    case 'fdiag': line(0, s, s, 0); break; // ↗
    case 'diagx': line(0, 0, s, s); line(0, s, s, 0); break;
    default: {
      // Dense 1–7 — အစက်များ (tile ကျပ်လာသည့် အတိုင်း ပိုထူလာ)
      const r = Math.max(0.7, Math.min(1.6, s / 8));
      const step = s / 2;
      for (let x = step / 2; x < s; x += step) {
        for (let y = step / 2; y < s; y += step) {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
}

// ---------------- CanvasPattern (memoized) ----------------
let scratchCtx; // undefined = မစစ်ရသေး · null = မရ (canvas မရှိ)
const tileCache = new Map(); // `${key}|${color}` → tile canvas
const valueCache = new Map(); // `${key}|${color}` → CanvasPattern | အရောင်

/** pattern ဖန်တီးရန် 2D context (မရလျှင် null — ထိုအခါ အရောင် တစ်မျိုးတည်း ဆွဲသည်) */
function scratch() {
  if (scratchCtx !== undefined) return scratchCtx;
  scratchCtx = null;
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = 1;
      c.height = 1;
      const ctx = c.getContext && c.getContext('2d');
      if (ctx && typeof ctx.createPattern === 'function') scratchCtx = ctx;
    }
  } catch { scratchCtx = null; } // canvas မရှိ (jsdom/node) — အရောင် သာ
  return scratchCtx;
}

/** cache ရှင်းရန် (test · theme ပြောင်းချိန်) */
export function clearPatternCache() {
  tileCache.clear();
  valueCache.clear();
  scratchCtx = undefined;
}

/**
 * style → Leaflet ၏ `fillColor` တန်ဖိုး —
 *   · အဖြည့် မလို (`none`) → `'transparent'`
 *   · Solid / ပုံစံ မမှန် → အရောင် (ယခင် အတိုင်း)
 *   · hatch/dense → CanvasPattern (မရလျှင် အရောင်)
 * @param {{fill?:string, fillStyle?:string}} style
 * @returns {string|CanvasPattern}
 */
export function fillPatternValue(style) {
  const st = style || {};
  const color = st.fill || 'transparent';
  const key = String(st.fillStyle || 'solid');
  if (key === 'none') return 'transparent'; // QGIS 'No Brush' — အဖြည့် လုံးဝ မပြ
  if (key === 'solid' || !isFillPattern(key)) return color;
  if (!color || color === 'transparent' || color === 'none') return color;
  const id = `${key}|${color}`;
  if (valueCache.has(id)) return valueCache.get(id);
  let value = color;
  const ctx = scratch();
  if (ctx) {
    try {
      let tile = tileCache.get(id);
      if (!tile) {
        const size = patternTileSize(key);
        tile = document.createElement('canvas');
        tile.width = size;
        tile.height = size;
        const tctx = tile.getContext && tile.getContext('2d');
        if (tctx) drawPatternTile(tctx, key, color, size);
        tileCache.set(id, tile);
      }
      const pat = ctx.createPattern(tile, 'repeat');
      if (pat) value = pat;
    } catch { value = color; }
  }
  valueCache.set(id, value);
  return value;
}

/**
 * UI (Admin ဇယား · legend) ရှိ လေးထောင့် swatch အတွက် CSS —
 * canvas မလိုဘဲ ပုံစံကို အကြမ်းဖျင်း ပြသည် (အရောင် တူညီမှု သိရန်)
 * @param {{fill?:string, fillStyle?:string}} style
 * @returns {{background?:string, backgroundImage?:string, backgroundSize?:string}}
 */
export function patternSwatchCss(style) {
  const st = style || {};
  const color = st.fill || '#94a3b8';
  const key = String(st.fillStyle || 'solid');
  if (key === 'none') return { background: 'transparent' };
  if (key === 'solid' || !isFillPattern(key)) return { background: color };
  const line = (deg) => `repeating-linear-gradient(${deg}deg, ${color} 0 1px, transparent 1px 6px)`;
  if (DENSE_GAP[key]) {
    return {
      backgroundImage: `radial-gradient(${color} 1.1px, transparent 1.2px)`,
      backgroundSize: `${DENSE_GAP[key]}px ${DENSE_GAP[key]}px`,
    };
  }
  const layers = {
    h: [line(0)],
    v: [line(90)],
    cross: [line(0), line(90)],
    bdiag: [line(45)],
    fdiag: [line(-45)],
    diagx: [line(45), line(-45)],
  }[key];
  return { backgroundImage: layers.join(',') };
}
