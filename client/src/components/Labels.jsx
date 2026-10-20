import { formatMMKAmount } from '../api.js';
import { T } from '../lib/i18nRuntime.js';
// ⚠️ ဧရိယာ မကိုက်ညီမှု (dim_length×dim_width vs area_value) — စာရင်း/detail တွင် အမှတ်အသား ပြရန်
import { areaMismatch } from '../lib/areaMismatch.js';

// 🌐 ဘာသာပြန် label ဇယား — value (မြန်မာစာ) ကို ဖတ်ချိန်တွင် T() ဖြင့် ပြန်သည်
//
// ဒီ label ဇယားများကို `TYPE_LABELS[p.type]` ဟု ပရောဂျက် ၂၅ ဖိုင်ခန့်တွင် ရေးထားသည် —
// တစ်နေရာချင်း t() ပတ်ရန် မလိုဘဲ ဖတ်ချိန်တွင် ဘာသာပြန်ဖြစ်စေရန် Proxy ဖြင့် ခြုံထားသည်။
//   · key (house/sale/available/…) နှင့် `Object.keys` — လုံးဝ မထိ (ရွေးချယ်မှု တန်ဖိုးများ မပျက်)
//   · `Object.entries` / `Object.values` — ဖတ်ချိန် တန်ဖိုးများကိုပါ ဘာသာပြန် ရသည်
//   · မြန်မာ (default) တွင် T() က မူရင်းကိုပင် ပြန်သဖြင့် လုံးဝ မပြောင်း · test များလည်း မထိ
//   · ⚠️ ဤနေရာတွင် ခြုံသည်မှာ **label ဇယား** များသာ — ရွေးချယ်စရာ array များ
//     (FACINGS · LAND_TYPE_OPTIONS …) ကို မခြုံပါ: ၎င်းတို့က `<option value={v}>` အနေဖြင့်
//     တန်ဖိုး အဖြစ်လည်း သုံးသဖြင့် ဘာသာပြန်လျှင် DB ထဲ ဘာသာပြန်စာ ရောက်သွားမည်။
//     (ထို array များကို ပြသတဲ့ နေရာတွင် `{ value: v, label: T(v) }` ဟု ခွဲရေးသည်)
//
// 📤 `labelMap` ကို export လုပ်ထားသည် — စာမျက်နှာ တစ်ခုချင်းတွင် **ကိုယ်ပိုင် label ဇယား**
//    (တန်ဖိုး မတူသည့် — ဥပမာ Reports ၏ အတိုကောက် label · portal စာမျက်နှာများ) ရှိလျှင်
//    ထိုနေရာတွင်လည်း `labelMap({…})` ဖြင့် ခြုံနိုင်သည် (ဖတ်ချိန်တွင် T() ဖြင့် ဘာသာပြန်)။
export function labelMap(map) {
  return new Proxy(map, {
    get(target, key) {
      const v = target[key];
      return typeof key === 'string' && typeof v === 'string' ? T(v) : v;
    },
  });
}

export const TYPE_LABELS = labelMap({
  house: 'အိမ်', land: 'မြေကွက်', condo: 'ကွန်ဒို', farm: 'ခြံ/လယ်မြေ',
  shop: 'ဆိုင်', office: 'ရုံး', other: 'အခြား',
});
export const STATUS_LABELS = labelMap({
  available: 'ရောင်းရန်/ငှားရန်', sold: 'ရောင်းပြီး', rented: 'ငှားပြီး', withdrawn: 'ရုပ်သိမ်း',
});
// Filter dropdown အတွက် — available ကို ရောင်းရန်/ငှားရန် ခွဲပြထားသည်
export const STATUS_FILTER_OPTIONS = [
  { value: 'available_sale', label: 'ရောင်းရန်' },
  { value: 'available_rent', label: 'ငှားရန်' },
  { value: 'sold', label: 'ရောင်းပြီး' },
  { value: 'rented', label: 'ငှားပြီး' },
  { value: 'withdrawn', label: 'ရုပ်သိမ်း' },
];
export const PURPOSE_LABELS = labelMap({ sale: 'ရောင်းရန်', rent: 'ငှားရန်', both: 'နှစ်မျိုးလုံး' });
export const UNIT_LABELS = labelMap({ acres: 'ဧက', sqft: 'စတုရန်းပေ', sqm: 'စတုရန်းမီတာ', perches: 'ပေစတုရန်း' });
export const CLIENT_TYPE_LABELS = labelMap({ buyer: 'ဝယ်သူ', seller: 'ရောင်းသူ', renter: 'ငှားသူ', landlord: 'အိမ်ရှင်', both: 'နှစ်မျိုးလုံး' });
// Client CRM pipeline အဆင့်များ (Kanban / ဇယားများတွင် သုံးရန်)
export const CLIENT_STATUS_LABELS = labelMap({
  new: '🆕 အသစ်', interested: '💡 စိတ်ဝင်စား', negotiating: '🤝 ညှိနှိုင်းနေ', won: '🏆 အောင်မြင်', lost: '❌ ပျက်ကွက်',
});
export const CLIENT_STATUS_ORDER = ['new', 'interested', 'negotiating', 'won', 'lost'];
// Client လာရင်းအမြစ် (lead source) ရွေးစရာများ
export const LEAD_SOURCE_OPTIONS = [
  ['website', '🌐 Website'], ['facebook', '📘 Facebook'], ['referral', '🤝 မိတ်ဆက်'],
  ['walk-in', '🚶 ရုံးလာရောက်'], ['phone', '📞 ဖုန်းခေါ်'], ['other', '📌 အခြား'],
];
// 🆕 superadmin — ဆူပါ အက်ဒမင် (admin ၏ ခွင့်ပြုချက်အားလုံး + Security/IP Ban) · shared/roles.js
// ⚠️ အစီအစဉ်သည် role select (AdminPanel → User အသစ်) ၏ အစီအစဉ်လည်း ဖြစ်သည်
// (agent/customer မပါ — ၎င်းတို့သည် Portal အကောင့်များ · PortalAccounts.jsx)
export const ROLE_LABELS = labelMap({ superadmin: 'ဆူပါ အက်ဒမင်', admin: 'အက်ဒမင်', manager: 'မန်နေဂျာ', staff: 'ဝန်ထမ်း', viewer: 'ကြည့်ရှုသူ' });
export const AREA_UNITS = ['acres', 'sqft', 'sqm', 'perches'];
export const PROPERTY_TYPES = ['house', 'land', 'condo', 'farm', 'shop', 'office', 'other'];
export const CURRENCIES = ['MMK', 'USD', 'THB', 'SGD', 'EUR', 'JPY'];
export const FACINGS = ['တောင်', 'မြောက်', 'အရှေ့', 'အနောက်', 'အရှေ့တောင်', 'အနောက်တောင်', 'အရှေ့မြောက်', 'အနောက်မြောက်'];

export const FEATURE_OPTIONS = [
  'ကားပါကင်', 'ရေချို', 'ဓာတ်မီး', 'ဓာတ်လှေကား', 'လုံခြုံရေး', 'လမ်းကျယ်', 'ထောင့်ကွက်',
  'လမ်းမတန်း', 'ဈေးကြီးတန်း', 'စက်ရုံဇုန်', 'ကျောင်းအနီး', 'ဆေးရုံအနီး', 'ဈေးအနီး',
  'ဥယျာဉ်', 'ရေကူးကန်', 'Gym', 'ဧည့်ခန်း', 'မီးဖိုချောင်', 'လုံးတန်း', 'တိုက်ခန်း',
];

export const LAND_TYPE_OPTIONS = ['လယ်မြေ', 'ယာမြေ', 'ဥယျာဉ်မြေ', 'ရပ်ရွာမြေ', 'မြို့မြေ', 'စက်မှုမြေ', 'စီးပွားရေးမြေ', 'အခြား'];
export const DOC_TYPE_OPTIONS = ['ဂရမ်', 'ပါမစ်', 'စာချုပ်စာတမ်း', 'အမြဲတမ်းမြေစာချုပ်', 'ဌာနခွဲခွင့်ပြုချက်', 'အမွေစာချုပ်', 'ပြောင်းရွှေ့စာချုပ်', 'အခြား'];
export const OWNER_STATUS_OPTIONS = [['alive', 'အသက်ရှင်'], ['deceased', 'သေဆုံး']];

// ရွေးချယ်စရာ array (မြန်မာ တန်ဖိုးများ) → SearchableSelect အတွက် { value, label } အဖြစ် ပြောင်း
// value က မြန်မာမူရင်း (DB ထဲ ရောက်သည့် တန်ဖိုး) · label က လက်ရှိ ဘာသာဖြင့် ပြသသည့် စာသား
// ⚠️ array များကို တိုက်ရိုက် ဘာသာမပြန်ရပါ — value အဖြစ် သုံးနေသဖြင့် သိမ်းသည့် တန်ဖိုး ပြောင်းသွားမည်
export function labelOptions(list) {
  return (list || []).map((v) => ({ value: v, label: T(v) }));
}

export const STATUS_OPTIONS = ['available', 'sold', 'rented', 'withdrawn'];
export const PURPOSE_OPTIONS = ['sale', 'rent', 'both'];

// စနစ်ထဲက dropdown စာရင်းများ၏ မူရင်း (default) များ — Admin မှ ပြင်ဆင်နိုင်သည်
export const OPTION_DEFAULTS = {
  property_types: PROPERTY_TYPES,
  statuses: STATUS_OPTIONS,
  purposes: PURPOSE_OPTIONS,
  area_units: AREA_UNITS,
  currencies: CURRENCIES,
  facings: FACINGS,
  land_types: LAND_TYPE_OPTIONS,
  doc_types: DOC_TYPE_OPTIONS,
  owner_statuses: ['alive', 'deceased'],
  features: FEATURE_OPTIONS,
  // ကြော်ငြာ/သတင်း နေရာများ (Placement) — key:label ပုံစံ — Admin မှ စိတ်ကြိုက်ထပ်ထည့်နိုင်သည်
  placements: ['banner:ပင်မစာမျက်နှာ Banner (slider)', 'news:သတင်းကဏ္ဍ (ကတ်ပုံစံ)'],
};

// ရွေးချယ်နိုင်သော နေရာစာရင်း (Placement Presets) — Admin မှ ကလစ်တစ်ချက်နှင့် ဖွင့်/ပိတ်နိုင်သည်
// (custom placement များကို Website ပင်မစာမျက်နှာတွင် ခေါင်းစဉ်တပ်ထားသော အပိုင်းနှင့် သီးသန့်စာမျက်နှာ /ad/<key> အဖြစ် ပြသည်)
export const PLACEMENT_PRESETS = [
  { key: 'banner', icon: '🖼️', label: 'ပင်မစာမျက်နှာ Banner (slider)', desc: 'Website အပေါ်ဆုံးတွင် လှည့်ပတ်ပြသမည့် slider — အဓိက နေရာ', locked: true },
  { key: 'news', icon: '📰', label: 'သတင်းကဏ္ဍ (ကတ်ပုံစံ)', desc: 'ပင်မစာမျက်နှာ၏ သတင်းနှင့် ကြေညာချက်များ ကဏ္ဍ', locked: true },
  { key: 'sidebar', icon: '📌', label: 'ဘေးဘက်ကြော်ငြာ', desc: 'ပင်မစာမျက်နှာ ဘေးဘက်ကြော်ငြာအပိုင်း + သီးသန့်စာမျက်နှာ (/ad/sidebar)' },
  { key: 'sidebar-right', icon: '➡️', label: 'ညာဘက်ကြော်ငြာ', desc: 'ညာဘက်ဘေးကြော်ငြာအပိုင်း + သီးသန့်စာမျက်နှာ (/ad/sidebar-right)' },
  { key: 'promo', icon: '🎁', label: 'ပရိုမိုးရှင်း / အထူးကမ်းလှမ်းချက်', desc: 'ပရိုမိုးရှင်း ကမ်းလှမ်းချက်ကဏ္ဍ + သီးသန့်စာမျက်နှာ (/ad/promo)' },
  { key: 'highlight', icon: '⭐', label: 'အထူးပြ အိမ်ခြံမြေများ', desc: 'အရောင်းမြှင့်တင်လိုသော စာရင်းများအတွက် + သီးသန့်စာမျက်နှာ (/ad/highlight)' },
  { key: 'topbar', icon: '⬇️', label: 'အပေါ်ဘားအောက် ကြော်ငြာ', desc: 'Site အပေါ်ဘား အောက်တွင်ပြမည့် ကြော်ငြာအပိုင်း + (/ad/topbar)' },
  { key: 'footer', icon: '🧾', label: 'အောက်ခြေကြော်ငြာ', desc: 'စာမျက်နှာအောက်ဆုံး (footer အပေါ်) ကြော်ငြာအပိုင်း + (/ad/footer)' },
];

// placement key → မြန်မာလို label — list ထဲက 'key:label' entry ကို ရှာသည် (မတွေ့ပါက key ကိုပင် ပြသည်)
export function placementLabel(key, list) {
  const k = String(key || '');
  const entry = (list || []).find((x) => String(x).split(':')[0] === k);
  if (!entry) return k || '—';
  return T(String(entry).includes(':') ? String(entry).split(':').slice(1).join(':') : entry);
}

// Admin သတ်မှတ်ထားသော စာရင်း (JSON string) ကို default နဲ့ ပေါင်း၍ ပြန် — ဗလာဖြစ်သော အမျိုးအစားတွင် default ကို သုံးသည်
export function mergeDropdowns(raw) {
  let custom = {};
  if (typeof raw === 'string' && raw) {
    try { custom = JSON.parse(raw); } catch { custom = {}; }
  } else if (raw && typeof raw === 'object') {
    custom = raw;
  }
  const out = {};
  for (const [k, def] of Object.entries(OPTION_DEFAULTS)) {
    const v = custom[k];
    out[k] = Array.isArray(v) && v.length ? v : def;
  }
  return out;
}

// ဧရိယာ ကိန်းဂဏန်း — ဒဿမ ၂ နေရာ အထိသာ (နောက်ဆက်သုည မပြ) · 2400.0000 → 2,400 · 2400.5678 → 2,400.57
export function fmtAreaNum(v) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  if (!isFinite(n)) return '—';
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

// ဧရိယာ/အလျားအနံ တန်ဖိုး — 0 နှင့် ဗလာကို မရှိသောအဖြစ် သတ်မှတ်သည်
// (DB numeric က "0.0000" စာလုံးအတိုင်း ပြန်လာသဖြင့် JS မှာ truthy — "0 ဧက" ကဲ့သို့ ပေါ်နေခြင်း မရှိစေရ)
function pos(v) {
  const n = Number(v);
  return v === null || v === undefined || v === '' || !isFinite(n) || n <= 0 ? null : n;
}

export function areaText(p) {
  if (!p) return '—';
  // အလျား × အနံ (dim_length × dim_width) — form ထည့်သွင်းစဉ် (အလျား → ဘယ် · အနံ → ညာ) နှင့်
  // အခြား ပြသမှုများ (PropertyDetail · SitePropertyDetail · title generation) အရ တူညီစွာ ပြရန်
  // (ယခင် — အနံ × အလျား ဟု ပြနေသဖြင့် 40×60 ထည့်ရာ 60×40 ပြခြင်း ဖြစ်ခဲ့သည် — 2026-10-01)
  const l = pos(p.dim_length), w = pos(p.dim_width);
  if (l && w) return `${l}×${w} ${T('ပေ')}`;
  if (l) return `${l} ${T('ပေ')}`;
  if (w) return `${w} ${T('ပေ')}`;
  // dim မရှိရင် ဧရိယာ ပြန်ပြ — တန်ဖိုး + စာရင်းသွင်းတုန်း ယူနစ် အတိုင်း (မပြောင်း)
  const fmt = (n) => n.toLocaleString(undefined, { maximumFractionDigits: 3 });
  const av = pos(p.area_value);
  if (av) return `${fmt(av)} ${UNIT_LABELS[p.area_unit] || p.area_unit}`;
  const ac = pos(p.area_computed);
  if (ac) return `${fmt(ac)} ${T('ဧက')} ${T('(မြေပုံတွက်ချက်)')}`;
  const pg = pos(p.polygon_area_acres);
  if (pg) return `${fmt(pg)} ${T('ဧက')}`;
  return '—';
}

// ⚠️ ဧရိယာ မကိုက်ညီ အမှတ်အသား — dim_length×dim_width (ပေ²) နှင့် area_value (ယူနစ်အလိုက် ပေ²)
// မကိုက်ညီသော စာရင်းများတွင် ဧရိယာ စာသား ဘေးမှာ ပြသည်။ ကိုက်ညီ/မစစ်နိုင်လျှင် null (DOM မထုတ်)။
// စည်းမျဉ်း — client/src/lib/areaMismatch.js (server SQL filter နှင့် တူညီရမည်)
export function AreaMismatchBadge({ p }) {
  const m = areaMismatch(p);
  if (!m) return null;
  const title = `${T('⚠️ ဧရိယာ မကိုက်ညီ — အလျားအနံနှင့် ဧရိယာ တန်ဖိုး မကိုက်ပါ')} · `
    + `${fmtAreaNum(p.dim_length)}×${fmtAreaNum(p.dim_width)} ${T('ပေ')} = ${fmtAreaNum(m.dimsSqft)} ${T('စတုရန်းပေ')} · `
    + `${T('ဧရိယာ')} ${fmtAreaNum(p.area_value)} ${UNIT_LABELS[p.area_unit] || p.area_unit} = ${fmtAreaNum(m.areaSqft)} ${T('စတုရန်းပေ')} `
    + `(${m.pct.toFixed(1)}% ${T('ကွာ')})`;
  return <span className="badge badge-pending" style={{ marginLeft: 6, cursor: 'help' }} title={title}>⚠️ {T('ဧရိယာ မကိုက်')}</span>;
}

export function priceText(p) {
  if (!p) return '—';
  const c = p.currency || 'MMK';
  if (p.purpose === 'rent' || (p.purpose === 'both' && !p.price && p.rent_price)) {
    if (p.rent_price) return `${fmtNum(p.rent_price, c)} ${T('/လ')}`;
  }
  if (p.price) return fmtNum(p.price, c);
  if (p.rent_price) return `${fmtNum(p.rent_price, c)} ${T('/လ')}`;
  return '—';
}

// နေရာလိပ်စာ တစ်ကြောင်းတည်း — တိုင်း/မြို့နယ်/ရပ်ကွက်/လမ်း (စနစ်စာရင်း) + လိပ်စာစာသား (address) ကို ပေါင်းပြသည်။
// address ထဲမှာ မြို့နယ်ပါ ပါပြီးသားဆိုရင် address က ပြည့်စုံသော လိပ်စာဖြစ်သည် — စာရင်းနဲ့ ထပ်မပေါင်းတော့ဘဲ address တစ်ခုတည်း ပြသည်
// (မဟုတ်ပါက “ဒဂုံမြို့သစ်မြောက်ပိုင်း … ဒဂုံမြို့သစ်မြောက်ပိုင်းမြို့နယ်” ကဲ့သို့ နှစ်ထပ် ဖြစ်သွားသည်)
export function locLine(p) {
  if (!p) return '';
  const structured = [p.region, p.township, p.ward_village, p.street].filter(Boolean).join('၊ ');
  const addr = (p.address || '').trim();
  if (!addr) return structured;
  if (p.township && addr.includes(p.township)) return addr;
  if (structured && structured.includes(addr)) return structured;
  return [structured, addr].filter(Boolean).join('၊ ');
}

// စာရွက်စာတမ်း အမျိုးအစား (ext) အလိုက် icon + အရောင် — Lightbox နှင့် gallery နှစ်နေရာလုံးတွင် သုံးရန်
const DOC_ICONS = {
  pdf: ['📕', '#dc2626'], xls: ['📗', '#16a34a'], xlsx: ['📗', '#16a34a'], csv: ['📗', '#16a34a'],
  doc: ['📘', '#2563eb'], docx: ['📘', '#2563eb'], txt: ['📄', '#64748b'],
  svg: ['🖼️', '#7c3aed'], jpg: ['🖼️', '#7c3aed'], jpeg: ['🖼️', '#7c3aed'], png: ['🖼️', '#7c3aed'],
  gif: ['🖼️', '#7c3aed'], webp: ['🖼️', '#7c3aed'],
};
export function docMeta(name) {
  const ext = (name || '').split('.').pop().toLowerCase();
  const [icon, color] = DOC_ICONS[ext] || ['📎', '#64748b'];
  return { ext: ext || 'file', icon, color };
}
// Lightbox ထဲတွင် browser ကိုယ်တိုင် preview ပြနိုင်သော ဖိုင်အမျိုးအစားများ
export const PREVIEWABLE_DOCS = new Set(['pdf', 'svg', 'txt', 'jpg', 'jpeg', 'png', 'gif', 'webp']);

// ---- 1 စတုရန်းပေ ဈေးနှုန်း — မြန်မာ့အလေ့အကျင့်အတိုင်း "သိန်း" ဖြင့်သာ ----
// (1sqft ဈေးက သေးငယ်လို့ သိန်းက ဖတ်ရ အလွယ်ဆုံး)
// 1 သိန်း = 100,000 ကျပ် · ဥပမာ 1,291,667 ကျပ် → 12.92 သိန်း
export const KYAT_PER_LAKH = 100000;
// ကျပ် → သိန်း (ဒဿမ ၂ နေရာအထိ) — input အတွက် ကြိုး string (12.916667 → '12.92')
export function kyatToLakh(n, maxFrac = 2) {
  if (n === null || n === undefined || n === '') return '';
  const num = Number(n);
  if (!isFinite(num)) return '';
  return String(Number((num / KYAT_PER_LAKH).toFixed(maxFrac)));
}
// သိန်း → ကျပ် (ကိန်းပြည့်) — '12.92' → 1,292,000 (DB တွင် ကျပ်အဖြစ်သာ သိမ်းသည်)
export function lakhToKyat(v) {
  const num = Number(v);
  if (v === '' || v === null || v === undefined || !isFinite(num)) return '';
  return String(Math.round(num * KYAT_PER_LAKH));
}

// ---- ငွေပမာဏ ထည့်ရာတွင် ယူနစ် ရွေးနိုင်ရန် (MMK) ----
// ဈေးနှုန်း/ကြော်ငြာဈေး ကဲ့သို့ ထည့်သည့်နေရာများတွင် ဂဏန်း ရှည်ရှည် (1,500,000,000) ရိုက်ရန် မလိုဘဲ
// ယူနစ် + ဂဏန်း ခွဲထည့်နိုင်သည် — "15000" + "သိန်း" ဟု ဆိုလိုသည့်အတိုင်း (1 သိန်း = 100,000 ကျပ်)။
// ⚠️ DB/API သို့ **ကျပ် (base) အဖြစ်သာ** ပို့သည် — ဈေးနှိုင်းယှဉ်မှု · trend % · price-alert တွက်ချက်မှုများ မပျက်စေရန်။
// ရွေးနိုင်သည့် ယူနစ် — **ကျပ် နှင့် သိန်း** သာ (သန်း/ကုဋေ ဖြုတ်ထားသည်)
export const KYAT_UNITS = [
  { value: 'kyat', label: 'ကျပ်', factor: 1 },
  { value: 'lakh', label: 'သိန်း', factor: KYAT_PER_LAKH },
];
// ⚠️ ယူနစ်ဟောင်း (million/crore) — ဆက်တင်/ဖောင်ဒေတာတွင် ကျန်နေလျှင် တန်ဖိုး မှားမသွားစေရ။
// (ရွေးစရာစာရင်းထဲ မပါတော့သော်လည်း အဟောင်းတန်ဖိုး ရောက်လာလျှင် မှန်ကန်စွာ ပြောင်းရမည် —
//  1 ကျပ် အဖြစ် မှားယူလျှင် ဈေးလမ်းကြောင်း/တန်ဖိုး အလွန်မှား သွားမည်)
const LEGACY_UNIT_FACTORS = { million: 1e6, crore: 1e7 };
// ယူနစ်တစ်ခု၏ ကျပ်အချိုး (မသိသော/မပေးထားသော ယူနစ် → 1 = ကျပ်)
export function kyatUnitFactor(unit) {
  const u = KYAT_UNITS.find((x) => x.value === unit);
  if (u) return u.factor;
  return LEGACY_UNIT_FACTORS[unit] ?? 1;
}
// ကျပ် → ရွေးထားသော ယူနစ်၏ ဂဏန်း string (1500000000 + 'lakh' → '15000')
// ဂဏန်းမပြတ်လျှင် ဒဿမ maxFrac အထိသာ — edit ဖွင့်ချိန် ဖတ်ရလွယ်စေရန်
// (value မရှိ/မမှန်လျှင် '' — input ကို ဗလာထားနိုင်ရန်)
export function kyatToUnit(n, unit, maxFrac = 2) {
  if (n === null || n === undefined || n === '') return '';
  const num = Number(n);
  if (!isFinite(num)) return '';
  return String(Number((num / kyatUnitFactor(unit)).toFixed(maxFrac)));
}
// ရွေးထားသော ယူနစ်၏ ဂဏန်း → ကျပ် (ကိန်းပြည့် string) — '15000' + 'lakh' → '1500000000'
export function unitToKyat(v, unit) {
  if (v === '' || v === null || v === undefined) return '';
  const num = Number(String(v).replace(/,/g, ''));
  if (!isFinite(num)) return '';
  return String(Math.round(num * kyatUnitFactor(unit)));
}
// ပြသရန် စာသား — MMK → "12.92 သိန်း" · အခြားငွေကြေး → မူရင်းအတိုင်း
export function perSqftText(n, currency = 'MMK') {
  if (n === null || n === undefined || n === '') return '—';
  const num = Number(n);
  if (isNaN(num)) return '—';
  if (currency === 'MMK') {
    const lakh = (num / KYAT_PER_LAKH).toLocaleString('en-US', { maximumFractionDigits: 2 });
    return `${lakh} ${T('သိန်း')}`;
  }
  return fmtNum(num, currency);
}

// ငွေပမာဏ ယူနစ် (ကျပ်/သိန်း) ကို Administration → ဆက်တင်မှ ရွေးထားသည့်အတိုင်း — api.js နှင့် တစ်ပြေးညီ
// (formatMMKAmount သည် module-level moneyUnit ကို ဖတ်သည် — နေရာတိုင်း ချက်ချင်း သက်ရောက်)
export function fmtNum(n, currency = 'MMK') {
  if (n === null || n === undefined || n === '') return '—';
  const num = Number(n);
  if (isNaN(num)) return '—';
  if (currency === 'MMK') return formatMMKAmount(num);
  const sym = currency === 'USD' ? '$' : currency === 'THB' ? '฿' : currency === 'SGD' ? 'S$' : currency === 'EUR' ? '€' : currency === 'JPY' ? '¥' : '';
  return `${sym}${num.toLocaleString()}`;
}
