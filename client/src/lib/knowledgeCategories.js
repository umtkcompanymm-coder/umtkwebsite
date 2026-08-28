// Knowledge article categories — admin form dropdown + public filter pills တွင် သုံးသည်
// (key ကို DB ထဲ သိမ်းသည် · label ကို UI မှာ ပြသည် — t() ဖြင့် English သို့ ပြောင်းနိုင်သည်)
// Knowledge post types — Q&A (မေးခွန်း/အဖြေ) · interview (အင်တာဗျူး) · article (ဆောင်းပါး)
// iMyanmarHouse ကဲ့သို့ content မျိုးစုံ ပံ့ပိုးရန် (admin ဖောင်တွင် type ရွေးနိုင် · public တွင် ပုံစံခွဲပြ)
export const KNOWLEDGE_POST_TYPES = [
  { key: 'article',   label: 'ဆောင်းပါး',              icon: '📄' },
  { key: 'qa',        label: 'Q&A (မေးခွန်း/အဖြေ)',   icon: '❓' },
  { key: 'interview', label: 'အင်တာဗျူး',             icon: '🎙️' },
];

export const postTypeOf = (key) => KNOWLEDGE_POST_TYPES.find((t) => t.key === key) || KNOWLEDGE_POST_TYPES[0];

export const KNOWLEDGE_CATEGORIES = [
  { key: 'buy',   label: 'ဝယ်ယူ',          icon: '🛒', color: '#166534' },
  { key: 'sell',  label: 'ရောင်းချ',        icon: '🏷️', color: '#1d4ed8' },
  { key: 'rent',  label: 'ငှားရမ်း',        icon: '🔑', color: '#b45309' },
  { key: 'tax',   label: 'အခွန်',           icon: '🧾', color: '#be185d' },
  { key: 'legal', label: 'ဥပဒေ/စာချုပ်',   icon: '📜', color: '#4338ca' },
  { key: 'guide', label: 'လမ်းညွှန်/ဈေးကွက်', icon: '🗺️', color: '#0f766e' },
];

export const categoryOf = (key) => KNOWLEDGE_CATEGORIES.find((c) => c.key === key) || null;
export const categoryLabel = (key) => categoryOf(key)?.label || '';

// Cover tile — ဆောင်းပါးတစ်ခုစီ၏ မျက်နှာဖုံး (emoji + အရောင်) · admin မှ ရွေးထားလျှင် ၎င်းကို သုံးသည်၊
// မရွေးရသေးလျှင် ခေါင်းစဉ် (title) မှ hash ဖြင့် အလိုအလျောက် ရွေးသည် (public page နှင့် admin ဇယား တစ်ပြေးညီ)
const COVER_PRESETS = [
  { icon: '🏠', color: '#166534' },
  { icon: '📜', color: '#b45309' },
  { icon: '💰', color: '#1d4ed8' },
  { icon: '🏦', color: '#be185d' },
  { icon: '🧾', color: '#4338ca' },
  { icon: '🌆', color: '#c2410c' },
  { icon: '🗺️', color: '#0f766e' },
  { icon: '🏗️', color: '#475569' },
  { icon: '🛒', color: '#166534' },
  { icon: '🏷️', color: '#1d4ed8' },
  { icon: '🔑', color: '#b45309' },
  { icon: '🏢', color: '#1d4ed8' },
  { icon: '⚖️', color: '#4338ca' },
  { icon: '📚', color: '#7c3aed' },
  { icon: '💡', color: '#a16207' },
  { icon: '📈', color: '#047857' },
  { icon: '🏡', color: '#15803d' },
  { icon: '📋', color: '#475569' },
];

const hashOf = (str = '') => {
  let h = 0;
  for (const ch of String(str)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h;
};

// article တွင် cover_emoji ရှိလျှင် ၎င်းကို · မရှိလျှင် ခေါင်းစဉ်/ကဏ္ဍမှ auto — admin နှင့် public နှစ်နေရာလုံး တူညီသော ရလဒ်ရရန်
export const coverFor = (article = {}) => {
  const emoji = String(article.cover_emoji || '').trim();
  if (emoji) {
    return {
      icon: emoji.slice(0, 4),
      color: String(article.cover_color || '').trim() || COVER_PRESETS[hashOf(emoji) % COVER_PRESETS.length].color,
    };
  }
  return COVER_PRESETS[hashOf(article.title || article.category || '') % COVER_PRESETS.length];
};

export const KNOWLEDGE_COVERS = COVER_PRESETS;
