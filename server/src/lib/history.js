import { q1 } from '../db.js';

// Fields that we track for property change history
const TRACKED_FIELDS = [
  'code', 'title', 'type', 'status', 'purpose', 'price', 'rent_price', 'currency',
  'area_value', 'area_unit', 'description', 'address', 'township', 'region',
  'latitude', 'longitude', 'google_map_url', 'polygon', 'bedrooms', 'bathrooms',
  'floors', 'facing', 'owner_name', 'owner_phone', 'agent_name', 'agent_phone', 'agent_phone2', 'building_name', 'ward_village',
  'lot_no', 'parcel_no', 'land_type', 'doc_type', 'owner_status',
  'dim_length', 'dim_width', 'frontage_ft', 'price_per_sqft',
  'tags', 'features', 'is_active',
];

// Compare old vs new property rows and record every changed field
export async function recordPropertyChanges(propertyId, oldRow, newRow, user) {
  const changes = [];
  for (const field of TRACKED_FIELDS) {
    const o = oldRow[field];
    const n = newRow[field];
    const os = o === null || o === undefined ? '' : JSON.stringify(o);
    const ns = n === null || n === undefined ? '' : JSON.stringify(n);
    if (os !== ns) {
      changes.push({ field, old: o, new: n });
    }
  }
  if (changes.length === 0) return 0;
  // field တစ်ခုချင်းစီအတွက် query တစ်ခုစီ မပြေးစေရန် — single multi-row INSERT ဖြင့် အကုန် တစ်ခါတည်း ထည့်သည်
  // (round-trip အရေအတွက် လျှော့၍ Save မြန်သည်)
  const placeholders = changes.map((_, i) => `($${i * 6 + 1}, $${i * 6 + 2}, $${i * 6 + 3}, $${i * 6 + 4}, $${i * 6 + 5}, $${i * 6 + 6})`).join(', ');
  const params = [];
  for (const c of changes) {
    params.push(
      propertyId, c.field, JSON.stringify(c.old), JSON.stringify(c.new),
      user?.id ?? null, user?.username ?? ''
    );
  }
  await q1(
    `INSERT INTO property_history (property_id, field, old_value, new_value, changed_by, username)
     VALUES ${placeholders}`,
    params
  );
  return changes.length;
}

// Short Burmese-friendly label for a field
export const FIELD_LABELS = {
  code: 'Code',
  title: 'ခေါင်းစဉ်',
  type: 'အမျိုးအစား',
  status: 'အခြေအနေ',
  purpose: 'ရည်ရွယ်ချက်',
  price: 'ဈေးနှုန်း',
  rent_price: 'ငှားဈေး',
  currency: 'ငွေကြေး',
  area_value: 'ဧရိယာ',
  area_unit: 'ဧရိယာယူနစ်',
  description: 'ဖော်ပြချက်',
  address: 'လိပ်စာ',
  township: 'မြို့နယ်',
  region: 'တိုင်း/ပြည်နယ်',
  latitude: 'Latitude',
  longitude: 'Longitude',
  google_map_url: 'Google Map',
  polygon: 'မြေပုံခြံကွက်',
  bedrooms: 'အိပ်ခန်း',
  bathrooms: 'ရေချိုးခန်း',
  floors: 'အထပ်',
  facing: 'မျက်နှာမူ',
  owner_name: 'ပိုင်ရှင်အမည်',
  owner_phone: 'ပိုင်ရှင်ဖုန်း',
  agent_name: 'အကျိုးဆောင် အမည်',
  agent_phone: 'အကျိုးဆောင် ဖုန်း',
  agent_phone2: 'အကျိုးဆောင် ဖုန်း ၂',
  building_name: 'အဆောက်အဦး/အိမ်/ကွင်းအမည်',
  ward_village: 'ရပ်ကွက်/ကျေးရွာ',
  lot_no: 'အိမ်/ကွင်း/အကွက်အမှတ်',
  parcel_no: 'ဦးပိုင်/မြေကွက်အမှတ်',
  land_type: 'မြေအမျိုးအစား',
  doc_type: 'စာရွက်စာတမ်းအမျိုးအစား',
  owner_status: 'ပိုင်ရှင်အသက်ရှိ/သေဆုံး',
  dim_length: 'အလျား (ပေ)',
  dim_width: 'အနံ (ပေ)',
  frontage_ft: 'မျက်နှာစာ ပေအကျယ်',
  price_per_sqft: '1 စတုရန်းပေ ဈေးနှုန်း',
  tags: 'Tags',
  features: 'အင်္ဂါရပ်များ',
  is_active: 'Active',
};

export function formatChangeValue(field, value) {
  if (value === null || value === undefined || value === '') return '(empty)';
  if (field === 'polygon' && typeof value === 'object') return 'မြေပုံခြံကွက် ပြောင်းလဲခဲ့';
  if (field === 'features' && typeof value === 'object') {
    const arr = Array.isArray(value) ? value : Object.keys(value).filter((k) => value[k]);
    return arr.length ? arr.join(', ') : '(none)';
  }
  if (typeof value === 'object') return JSON.stringify(value);
  if (field === 'price' || field === 'rent_price') return Number(value).toLocaleString();
  return String(value);
}
