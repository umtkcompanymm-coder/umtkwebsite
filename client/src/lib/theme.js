import { themeVarMap, deriveShades, isHex, DEFAULT_SECONDARY } from '../../../shared/themeShades.js';

// အရောင် တွက်ချက်မှု အားလုံး `shared/themeShades.js` မှ — server first paint နှင့်
// ဤနေရာ မတူလျှင် `--brand` / `--brand-50…800` ကွဲပြီး အရောင် ၂ မျိုး ရော ပေါ်သည်
// (ထို module ကို client+server နှစ်ဖက်လုံး import လုပ်သည် — မိတ္တူ မဖန်တီးရ)။
export { deriveShades, isHex };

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

// App ၏ မူလအရောင် (Default) — CSS base --brand · shared/themeShades.js · server DEFAULTS တို့နှင့် တသမတ်တည်း
// "မူလအရောင် ပြန်ထားမည်" ခလုတ်အတွက် သုံးသည် — အရောင် တစ်ခုတည်း (အစိမ်းရင့်) ဖြစ်ရမည်
export const DEFAULT_THEME = { primary: '#007a2d', accent: '#ef4444', secondary: DEFAULT_SECONDARY };

// One-click theme presets
export const PRESET_THEMES = [
  { name: 'UMTK Premium (Logo)', primary: '#007a2d', secondary: '#0077b6', accent: '#e11d48' },   // First Primary အစိမ်း + Second Primary အပြာ (#00B0FF ရင့်သောအသံ) + logo အနီ premium
  { name: 'UMTK', primary: '#14532d', accent: '#ef4444' },   // deep green (default) + logo red
  { name: 'UMTK (Classic)', primary: '#107c2a', accent: '#ef4444' },   // vibrant green + logo red
  { name: 'အစိမ်း', primary: '#14532d', accent: '#0ea5e9' },
  { name: 'အပြာ', primary: '#1e3a8a', accent: '#0ea5e9' },
  { name: 'အနီ', primary: '#7f1d1d', accent: '#f97316' },
  { name: 'ရွှေ', primary: '#78350f', accent: '#eab308' },
  { name: 'ခရမ်း', primary: '#4c1d95', accent: '#d946ef' },
  { name: 'ပန်းရောင်', primary: '#831843', accent: '#ec4899' },
  { name: 'အနက်', primary: '#0f172a', accent: '#14b8a6' },
  { name: 'သံလွင်', primary: '#3f6212', accent: '#f59e0b' },
];

// Apply a full theme (primary + accent + derived shades) to the document root.
// တန်ဖိုးအားလုံး ရင်းမြစ် တစ်ခုတည်း (`shared/themeShades.js`) မှ — `--brand` နှင့်
// `--brand-50…800` တူညီသော အရောင် အုပ်စုတည်း ဖြစ်ရမည် (`--brand-readable` ပါ)
export function applyThemeVars(root, primary, accent, secondary) {
  for (const [k, v] of Object.entries(themeVarMap(primary, accent, secondary))) {
    root.style.setProperty(k, v);
  }
}
