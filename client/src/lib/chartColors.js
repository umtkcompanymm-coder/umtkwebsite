// ============================================================
//  Unified chart color system — single source of truth
//  Dashboard · Reports · MarketWatch · Website အားလုံး ဒီနေရာကပဲ ဆွဲသုံးမယ်
// ============================================================

// ─── Semantic colors: property TYPE ───────────────────────
// အမျိုးအစား တစ်ခုချင်းစီ အဓိပ္ပာယ်ရှိတဲ့ အရောင် (user တွေက "အပြာဆို အိမ်" လို မှတ်မိအောင်)
export const SEMANTIC_TYPES = {
  house:  '#3b82f6', // blue   — အိမ်
  land:   '#22c55e', // green  — မြေကွက်
  condo:  '#8b5cf6', // violet — ကွန်ဒို
  farm:   '#f59e0b', // amber  — ခြံ/လယ်မြေ
  garden: '#f59e0b', // amber  — ခြံ (alias)
  shop:   '#ec4899', // pink   — ဆိုင်
  office: '#0891b2', // teal   — ရုံး
  other:  '#94a3b8', // slate  — အခြား
};

// ─── Semantic colors: property STATUS ─────────────────────
// အခြေအနေ တစ်ခုချင်းစီ အဓိပ္ပာယ်ရှိတဲ့ အရောင်
export const SEMANTIC_STATUS = {
  available: '#22c55e', // green  — ရောင်း/ငှားရန်
  sold:      '#ef4444', // red    — ရောင်းပြီး
  rented:    '#3b82f6', // blue   — ငှားပြီး
  pending:   '#f59e0b', // amber  — စောင့်ဆိုင်း
  withdrawn: '#94a3b8', // slate  — ရုပ်သိမ်း
};

// ─── Purpose colors (sale / rent / both) ──────────────────
// Settings ထဲက marker_color_sale/rent/both ကို ဦးစားပေးသုံးမယ်
// Settings မရှိရင် default ကို သုံးမယ်
const DEFAULT_PURPOSE = {
  sale: '#22c55e', // green  — ရောင်းရန်
  rent: '#3b82f6', // blue   — ငှားရန်
  both: '#8b5cf6', // violet — နှစ်မျိုးလုံး
};

export function getPurposeColors(settings = {}) {
  const isHex = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);
  return {
    sale: isHex(settings.marker_color_sale) ? settings.marker_color_sale : DEFAULT_PURPOSE.sale,
    rent: isHex(settings.marker_color_rent) ? settings.marker_color_rent : DEFAULT_PURPOSE.rent,
    both: isHex(settings.marker_color_both) ? settings.marker_color_both : DEFAULT_PURPOSE.both,
  };
}

// ─── Modern palette (12 colors) ───────────────────────────
// မြို့နယ် / township / အခြား အသုံးပြုချက်များအတွက်
// Dark/Light mode နှစ်မျိုးလုံး ကြည့်ကောင်းအောင် ရွေးထား
export const PALETTE = [
  '#0891b2', // cyan
  '#3b82f6', // blue
  '#8b5cf6', // violet
  '#f59e0b', // amber
  '#e11d48', // rose
  '#06b6d4', // sky
  '#84cc16', // lime
  '#ec4899', // pink
  '#f97316', // orange
  '#6366f1', // indigo
  '#10b981', // emerald
  '#ef4444', // red
];

// ─── Deterministic color assignment ───────────────────────
// မြို့နယ် တစ်ခုချင်းစီအတွက် တည်ငြိမ်တဲ့ အရောင် — hash-based
// ပြန်ဖွင့်တိုင်း အတူတူပဲ (random မဟုတ်)
export function hashColor(name) {
  if (!name) return PALETTE[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = ((hash << 5) - hash + name.charCodeAt(i)) | 0;
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

// ─── Helpers ──────────────────────────────────────────────
// TYPE/STATUS label → semantic color lookup
export function typeColor(type) {
  return SEMANTIC_TYPES[type] || SEMANTIC_TYPES.other;
}

export function statusColor(status) {
  return SEMANTIC_STATUS[status] || SEMANTIC_STATUS.pending;
}

// Dashboard donut colors — data array အတွက် colors list ပြန်ပေး
// DonutChart မှာ data တစ်ခုချင်းစီကို ဘယ် color သုံးမလဲ
export function donutColors(data, colorFn) {
  return data.map((d) => {
    const key = d.type || d.status || d.label || '';
    // key ကို type/status key အဖြစ် ရှာကြည့်
    if (SEMANTIC_TYPES[key]) return SEMANTIC_TYPES[key];
    if (SEMANTIC_STATUS[key]) return SEMANTIC_STATUS[key];
    // fallback — label ကို key အဖြစ် ရှာကြည့်
    if (SEMANTIC_TYPES[d.label]) return SEMANTIC_TYPES[d.label];
    if (SEMANTIC_STATUS[d.label]) return SEMANTIC_STATUS[d.label];
    return PALETTE[0];
  });
}

// ─── LINE_COLORS for TownshipLines (Charts.jsx) ──────────
// ဒီ module ကနေ export လုပ်ပြီး Charts.jsx မှာ ဒီဟာကိုပဲ သုံးမယ်
export const LINE_COLORS = PALETTE;
