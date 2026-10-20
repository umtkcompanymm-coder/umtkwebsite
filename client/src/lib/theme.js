// Extract dominant theme colors from a logo image (client-side, no deps).
// Returns { primary, accent } hex colors, or null if extraction fails.
export function extractColorsFromImage(img) {
  return new Promise((resolve) => {
    try {
      const size = 80;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, size, size);
      const { data } = ctx.getImageData(0, 0, size, size);

      // Quantize colors into 16x16x16 bins, weighted by alpha
      const buckets = new Map();
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a < 128) continue; // skip transparent pixels
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        // Skip near-gray / near-white / near-black — they make poor brand colors
        if (max - min < 30) continue;
        if (lum > 232 || lum < 28) continue;
        const key = `${r >> 4},${g >> 4},${b >> 4}`;
        buckets.set(key, (buckets.get(key) || 0) + a);
      }

      const ranked = [...buckets.entries()].sort((x, y) => y[1] - x[1]);
      if (!ranked.length) return resolve(null);

      const toHex = (bin) => {
        const [r, g, b] = bin.split(',').map((n) => Math.min(255, parseInt(n, 10) * 16 + 8));
        return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      };

      const primary = toHex(ranked[0][0]);
      // Accent: pick the most different color among the top bins (hue distance), else second-most-common
      const [pr, pg, pb] = ranked[0][0].split(',').map(Number);
      let accent = null, bestDist = -1;
      for (let i = 1; i < Math.min(ranked.length, 6); i++) {
        const [r, g, b] = ranked[i][0].split(',').map(Number);
        const dist = Math.abs(r - pr) + Math.abs(g - pg) + Math.abs(b - pb);
        if (dist > bestDist) { bestDist = dist; accent = toHex(ranked[i][0]); }
      }
      if (!accent || bestDist < 60) accent = lightenDarken(primary, 40);

      resolve({ primary, accent });
    } catch {
      resolve(null);
    }
  });
}

function lightenDarken(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, (n >> 16) + amt));
  const g = Math.min(255, Math.max(0, ((n >> 8) & 0xff) + amt));
  const b = Math.min(255, Math.max(0, (n & 0xff) + amt));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

// Load a logo URL into an Image (same-origin via the dev proxy, so canvas is not tainted)
export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = url;
  });
}

// App ၏ မူလအရောင် (Default) — CSS base --brand နှင့် server DEFAULTS တို့နှင့် တသမတ်တည်း
// "မူလအရောင် ပြန်ထားမည်" ခလုတ်အတွက် သုံးသည် (company logo နှင့် တိုက်ရိုက်လိုက်ဖက်ရန် — sky cyan + red swoosh)
export const DEFAULT_THEME = { primary: '#107c2a', accent: '#ef4444' };

// One-click theme presets
export const PRESET_THEMES = [
  { name: 'UMTK', primary: '#107c2a', accent: '#ef4444' },   // vibrant green (hero) + logo red
  { name: 'UMTK (Classic)', primary: '#007a2d', accent: '#ef4444' },   // modern green (real-estate trust) + logo red
  { name: 'အစိမ်း', primary: '#14532d', accent: '#0ea5e9' },
  { name: 'အပြာ', primary: '#1e3a8a', accent: '#0ea5e9' },
  { name: 'အနီ', primary: '#7f1d1d', accent: '#f97316' },
  { name: 'ရွှေ', primary: '#78350f', accent: '#eab308' },
  { name: 'ခရမ်း', primary: '#4c1d95', accent: '#d946ef' },
  { name: 'ပန်းရောင်', primary: '#831843', accent: '#ec4899' },
  { name: 'အနက်', primary: '#0f172a', accent: '#14b8a6' },
  { name: 'သံလွင်', primary: '#3f6212', accent: '#f59e0b' },
];

export function isHex(c) {
  return /^#[0-9a-fA-F]{6}$/.test(c || '');
}

// Derive a shade ladder from a base hex color so every --brand-* / --accent-*
// variable adapts when the user changes the theme color (previously only
// --brand / --accent changed, leaving green shades like --brand-600 stuck).
export function deriveShades(hex) {
  const n = isHex(hex) ? parseInt(hex.slice(1), 16) : 0x14532d;
  const r = (n >> 16) & 0xff, g = (n >> 8) & 0xff, b = n & 0xff;
  const mix = (tr, tg, tb, amount) => {
    const out = [
      Math.round(r + (tr - r) * amount),
      Math.round(g + (tg - g) * amount),
      Math.round(b + (tb - b) * amount),
    ];
    return `#${out.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
  };
  return {
    '50': mix(255, 255, 255, 0.92), // lightest tint (badge backgrounds)
    '100': mix(255, 255, 255, 0.8),
    '200': mix(255, 255, 255, 0.62), // borders of selected chips (was hardcoded green)
    '300': mix(255, 255, 255, 0.44), // hover borders (was hardcoded green)
    '400': mix(255, 255, 255, 0.24), // checked-chip borders (was hardcoded green)
    '500': mix(0, 0, 0, 0), // base — progress bar (was hardcoded green)
    '600': mix(0, 0, 0, 0.15), // hover / emphasis
    '700': mix(0, 0, 0, 0.3),
    '800': mix(0, 0, 0, 0.47), // deepest (gradients, sidebar)
  };
}

// ပေါ့လွန်း (near-white) ကာလာကို hue မပျက်ဘဲ မြင်ရသည့်အထိ ရင့်အောင် လျှော့သည်။
// Graph line / text လို အရေးကြီးနေရာများ (--accent-readable) မှာ သုံးရန်။
function darkenForReadability(hex) {
  if (!isHex(hex)) return hex;
  let n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 0xff, g = (n >> 8) & 0xff, b = n & 0xff;
  let steps = 0;
  const lum = () => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  while (lum() > 0.62 && steps < 14) {
    r = Math.round(r * 0.8); g = Math.round(g * 0.8); b = Math.round(b * 0.8);
    steps += 1;
  }
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

// Apply a full theme (primary + accent + derived shades) to the document root.
export function applyThemeVars(root, primary, accent) {
  const p = deriveShades(primary);
  const a = deriveShades(accent);
  const accentSafe = darkenForReadability(isHex(accent) ? accent : '#ef4444');
  root.style.setProperty('--brand', isHex(primary) ? primary : '#107c2a');
  root.style.setProperty('--brand-50', p['50']);
  root.style.setProperty('--brand-100', p['100']);
  root.style.setProperty('--brand-200', p['200']);
  root.style.setProperty('--brand-300', p['300']);
  root.style.setProperty('--brand-400', p['400']);
  root.style.setProperty('--brand-500', p['500']);
  root.style.setProperty('--brand-600', p['600']);
  root.style.setProperty('--brand-700', p['700']);
  root.style.setProperty('--brand-800', p['800']);
  root.style.setProperty('--accent', isHex(accent) ? accent : '#ef4444');
  root.style.setProperty('--accent-readable', accentSafe);
  root.style.setProperty('--accent-50', a['50']);
  root.style.setProperty('--accent-100', a['100']);
  root.style.setProperty('--accent-200', a['200']);
  root.style.setProperty('--accent-300', a['300']);
  root.style.setProperty('--accent-400', a['400']);
  root.style.setProperty('--accent-500', a['500']);
  root.style.setProperty('--accent-600', a['600']);
  root.style.setProperty('--accent-700', a['700']);
  root.style.setProperty('--accent-800', a['800']);
}
