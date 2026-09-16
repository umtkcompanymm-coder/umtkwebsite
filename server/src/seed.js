// Seed sample data: run after setup (npm run seed)
import { query, q1 } from './db.js';
import { computePolygonAreas } from './lib/area.js';
import { getCodePrefix, formatPropertyCode } from './lib/codegen.js';
import { makeSamplePhoto, makeSampleDoc } from './lib/sampleMedia.js';
import { KNOWLEDGE_ARTICLES } from './lib/knowledgeSamples.js';

const poly = (center, halfSize) => {
  const [lat, lng] = center;
  const dLat = halfSize / 111320; // meters -> degrees (approx)
  const dLng = halfSize / (111320 * Math.cos((lat * Math.PI) / 180));
  return {
    type: 'Polygon',
    coordinates: [[
      [lng - dLng, lat - dLat],
      [lng + dLng, lat - dLat],
      [lng + dLng, lat + dLat],
      [lng - dLng, lat + dLat],
      [lng - dLng, lat - dLat],
    ]],
  };
};

const props = [
  {
    title: 'ဗိုလ်တထောင်မြို့နယ် နေအိမ် အရောင်း', type: 'house', purpose: 'sale', status: 'available',
    price: 850000000, township: 'ဗိုလ်တထောင်', region: 'ရန်ကုန်', address: 'ဗိုလ်တထောင်မြို့နယ်၊ ရန်ကုန်မြို့',
    ward_village: 'အမှတ်(၁)ရပ်ကွက်',
    area_value: 0.25, area_unit: 'acres', bedrooms: 3, bathrooms: 2, floors: 2, facing: 'တောင်', doc_type: 'စာချုပ်စာတမ်း',
    owner_name: 'ဦးမောင်မောင်', owner_phone: '09123456789', agent_name: 'ဦးကျော်ကျော်', agent_phone: '09211112222', tags: ['ထောင့်ကွက်', 'ကားပါကင်'],
    description: 'နေအိမ် အရောင်း။ ရေမီးစုံ၊ ကားပါကင် ပါဝင်သည်။',
    center: [16.7719, 96.1655], half: 40,
  },
  {
    title: 'ဗဟန်းမြို့နယ် မြေကွက် အရောင်း', type: 'land', purpose: 'sale', status: 'available',
    price: 350000000, township: 'ဗဟန်း', region: 'ရန်ကုန်', address: 'ဗဟန်းမြို့နယ်',
    ward_village: 'ကန်တော်ကြီး',
    area_value: 0.5, area_unit: 'acres', doc_type: 'ဂရမ်', owner_name: 'ဒေါ်ခင်သွယ်', owner_phone: '09776543210', agent_name: 'ဒေါ်စန်းစန်း', agent_phone: '09555556666',
    tags: ['မြေကွက်', 'လမ်းမတန်း'], description: 'မြေကွက် အရောင်း။ မြေသက်တမ်း ကျန် ၇၀ နှစ်။',
    center: [16.8367, 96.1432], half: 45,
  },
  {
    title: 'မရမ်းကုန်းမြို့နယ် ကွန်ဒို ငှားရန်', type: 'condo', purpose: 'rent', status: 'available',
    rent_price: 1500000, township: 'မရမ်းကုန်း', region: 'ရန်ကုန်', address: 'မရမ်းကုန်းမြို့နယ်',
    ward_village: 'ဘုရင့်နောင်',
    area_value: 850, area_unit: 'sqft', doc_type: 'စာချုပ်စာတမ်း', bedrooms: 2, bathrooms: 2, floors: 12, facing: 'အနောက်',
    owner_name: 'ဦးဇော်ဝင်း', owner_phone: '09222223333', tags: ['ဓာတ်လှေကား', 'လုံခြုံရေး'],
    description: 'ကွန်ဒို အခန်း ငှားရန်။ ရေချို၊ ဓာတ်မီး၊ ပါကင် ပါဝင်သည်။',
    center: [16.8387, 96.1085], half: 25,
  },
  {
    title: 'သင်္ဃန်းကျွန်းမြို့နယ် ခြံမြေ အရောင်း', type: 'farm', purpose: 'sale', status: 'available',
    price: 1200000000, township: 'သင်္ဃန်းကျွန်း', region: 'ရန်ကုန်', address: 'သင်္ဃန်းကျွန်းမြို့နယ်',
    ward_village: 'အမှတ်(၁၂)ရပ်ကွက်',
    area_value: 3, area_unit: 'acres', doc_type: 'ဂရမ်', owner_name: 'ဦးစိုးမင်း', owner_phone: '09444555666',
    tags: ['ခြံမြေ', 'သီးပင်စားပင်'], description: 'ခြံမြေ အရောင်း။ စိုက်ပျိုးရန် သင့်တော်သည်။',
    center: [16.8334, 96.1957], half: 110,
  },
  {
    title: 'လှိုင်မြို့နယ် နေအိမ် အရောင်း', type: 'house', purpose: 'sale', status: 'available',
    price: 650000000, township: 'လှိုင်', region: 'ရန်ကုန်', address: 'လှိုင်မြို့နယ်',
    ward_village: 'အမှတ်(၇)ရပ်ကွက်',
    area_value: 0.2, area_unit: 'acres', doc_type: 'ဂရမ်', bedrooms: 4, bathrooms: 3, floors: 3, facing: 'အရှေ့',
    owner_name: 'ဒေါ်နွယ်နွယ်', owner_phone: '09555666777', tags: ['နေအိမ်', 'လမ်းကျယ်'],
    description: 'နေအိမ် အရောင်း။ အဆင့်မြင့် နေရပ်ကွက်။',
    center: [16.8216, 96.1019], half: 35,
  },
  {
    title: 'ဒဂုံမြို့သစ်မြောက်ပိုင်း မြေကွက် ငှားရန်', type: 'land', purpose: 'rent', status: 'available',
    rent_price: 3000000, township: 'ဒဂုံမြို့သစ်မြောက်ပိုင်း', region: 'ရန်ကုန်', address: 'ဒဂုံမြို့သစ်မြောက်ပိုင်း',
    ward_village: 'အမှတ်(၂၄)ရပ်ကွက်',
    area_value: 1, area_unit: 'acres', doc_type: 'ဂရမ်', owner_name: 'ဦးထွန်းထွန်း', owner_phone: '09666777888',
    tags: ['လုပ်ငန်းမြေ', 'ဂိုဒေါင်'], description: 'မြေကွက် ငှားရန်။ လုပ်ငန်းသုံး သင့်လျော်သည်။',
    center: [16.9299, 96.1854], half: 64,
  },
  {
    title: 'အောင်မြေသာဇံမြို့နယ် နေအိမ် အရောင်း', type: 'house', purpose: 'sale', status: 'available',
    price: 950000000, township: 'အောင်မြေသာဇံ', region: 'မန္တလေး', address: 'အောင်မြေသာဇံမြို့နယ်၊ မန္တလေးမြို့',
    ward_village: 'မဟာမြတ်မုနိ',
    area_value: 0.3, area_unit: 'acres', doc_type: 'စာချုပ်စာတမ်း', bedrooms: 4, bathrooms: 3, floors: 2, facing: 'မြောက်',
    owner_name: 'ဦးမြင့်ဆွေ', owner_phone: '09777778888', tags: ['နေအိမ်', 'အေးမြ'],
    description: 'နေအိမ် အရောင်း။ မန္တလေးမြို့လယ် နေရာကောင်း။',
    center: [21.9753, 96.0833], half: 40,
  },
  {
    title: 'ချမ်းမြသာစည်မြို့နယ် မြေကွက် အရောင်း', type: 'land', purpose: 'sale', status: 'available',
    price: 480000000, township: 'ချမ်းမြသာစည်', region: 'မန္တလေး', address: 'ချမ်းမြသာစည်မြို့နယ်',
    ward_village: 'အမှတ်(၂)ရပ်ကွက်',
    area_value: 0.75, area_unit: 'acres', doc_type: 'ဂရမ်', owner_name: 'ဒေါ်စန်းစန်း', owner_phone: '09888999000',
    tags: ['မြေကွက်', 'လမ်းမတန်း'], description: 'မြေကွက် အရောင်း။ ဂရံအပြည့်။',
    center: [21.9441, 96.1261], half: 45,
  },
  {
    title: 'မဟာအောင်မြေမြို့နယ် ကွန်ဒို ငှားရန်', type: 'condo', purpose: 'rent', status: 'available',
    rent_price: 1800000, township: 'မဟာအောင်မြေ', region: 'မန္တလေး', address: 'မဟာအောင်မြေမြို့နယ်',
    ward_village: 'အမှတ်(၈)ရပ်ကွက်',
    area_value: 900, area_unit: 'sqft', doc_type: 'စာချုပ်စာတမ်း', bedrooms: 3, bathrooms: 2, floors: 8, facing: 'အရှေ့',
    owner_name: 'ဦးသန်းဌေး', owner_phone: '09666111222', tags: ['ဓာတ်လှေကား', 'လုံခြုံရေး'],
    description: 'ကွန်ဒို အခန်း ငှားရန်။ ရေမီးစုံ။',
    center: [21.9753, 96.101], half: 25,
  },
  {
    title: 'အမရပူရမြို့နယ် ခြံမြေ အရောင်း', type: 'farm', purpose: 'sale', status: 'available',
    price: 260000000, township: 'အမရပူရ', region: 'မန္တလေး', address: 'အမရပူရမြို့နယ်၊ မန္တလေးတိုင်း',
    ward_village: 'ကန်ကြီး',
    area_value: 5, area_unit: 'acres', doc_type: 'ပါမစ်', owner_name: 'ဦးလှမြင့်', owner_phone: '09900112233',
    tags: ['ခြံမြေ', 'စိုက်ပျိုးမြေ'], description: 'ခြံမြေ အရောင်း။ တောင်သူလယ်သမား စိုက်ပျိုးရန် သင့်တော်သည်။',
    center: [21.902, 96.047], half: 120,
  },
  {
    title: 'ပြင်ဦးလွင်မြို့နယ် နေအိမ် အရောင်း', type: 'house', purpose: 'sale', status: 'available',
    price: 520000000, township: 'ပြင်ဦးလွင်', region: 'မန္တလေး', address: 'ပြင်ဦးလွင်မြို့နယ်',
    ward_village: 'ကန်တော်ကြီး',
    area_value: 0.3, area_unit: 'acres', doc_type: 'အမွေစာချုပ်', bedrooms: 3, bathrooms: 2, floors: 2, facing: 'အနောက်',
    owner_name: 'ဒေါ်အေးအေး', owner_phone: '09922334455', tags: ['နေအိမ်', 'လေအေးရှိန်'],
    description: 'နေအိမ် အရောင်း။ ရာသီဥတု ကောင်းသော မြို့လေး။',
    center: [21.998, 96.467], half: 35,
  },
  {
    title: 'သန်လျင်မြို့နယ် မြေကွက် ငှားရန်', type: 'land', purpose: 'rent', status: 'available',
    rent_price: 2500000, township: 'သန်လျင်', region: 'ရန်ကုန်', address: 'သန်လျင်မြို့နယ်',
    ward_village: 'ဆိပ်ကြီး',
    area_value: 2, area_unit: 'acres', doc_type: 'ဂရမ်', owner_name: 'ဦးကျော်လင်း', owner_phone: '09933445566',
    tags: ['လုပ်ငန်းမြေ', 'ဂိုဒေါင်'], description: 'မြေကွက် ငှားရန်။ ဆိပ်ကမ်းအနီး လုပ်ငန်းသုံး သင့်လျော်သည်။',
    center: [16.766, 96.253], half: 50,
  },
  {
    title: 'ပုသိမ်မြို့နယ် မြေကွက် အရောင်း', type: 'land', purpose: 'sale', status: 'available',
    price: 180000000, township: 'ပုသိမ်', region: 'ဧရာဝတီ', address: 'ပုသိမ်မြို့နယ်',
    ward_village: 'ကျွန်းကြီး',
    area_value: 2.5, area_unit: 'acres', doc_type: 'ဂရမ်', owner_name: 'ဒေါ်မာလာ', owner_phone: '09944556677',
    tags: ['မြေကွက်', 'ရေဝန်းရံ'], description: 'မြေကွက် အရောင်း။ မြစ်ဝကျွန်းပေါ် မြေကောင်း။',
    center: [16.783, 94.733], half: 60,
  },
];

async function main() {
  const count = await q1('SELECT COUNT(*)::int AS n FROM properties');
  if (count.n > 0) {
    console.log('ℹ️  Sample data already present, skipping. (Delete rows first to reseed)');
    process.exit(0);
  }

  const admin = await q1("SELECT id FROM users WHERE username = 'admin'");
  const adminId = admin?.id ?? 1;

  // အကျိုးဆောင်များ (agents) — အိမ်ခြံမြေစာရင်းထည့်ရာတွင် ရွေးရန်
  const agentCount = await q1('SELECT COUNT(*)::int AS n FROM agents');
  if (agentCount.n === 0) {
    for (const a of [
      { name: 'ဦးကျော်ကျော်', phone: '09222223333', note: 'ရန်ကုန်တာဝန်ခံ' },
      { name: 'ဒေါ်စန်းစန်း', phone: '09555556666', note: 'မန္တလေးတာဝန်ခံ' },
      { name: 'ဦးမင်းသူ', phone: '09777778888', note: 'ဧရာဝတီတာဝန်ခံ' },
    ]) {
      await query(`INSERT INTO agents (name, phone, note, created_by) VALUES ($1,$2,$3,$4)`, [a.name, a.phone, a.note, adminId]);
    }
    console.log('✅ Sample agents created');
  }

  const propertyIds = [];
  for (const p of props) {
    const polygon = poly(p.center, p.half);
    const areas = computePolygonAreas(polygon);
    const row = await q1(
      `INSERT INTO properties (code, title, type, purpose, status, price, rent_price, currency,
        area_value, area_unit, township, region, address, ward_village, bedrooms, bathrooms, floors, facing,
        owner_name, owner_phone, agent_name, agent_phone, tags, description, latitude, longitude, polygon,
        polygon_area_acres, polygon_area_sqft, polygon_area_sqm, area_computed, doc_type, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33)
       RETURNING id`,
      [null, p.title, p.type, p.purpose, p.status, p.price ?? null, p.rent_price ?? null, 'MMK',
       p.area_value, p.area_unit, p.township, p.region, p.address, p.ward_village || '',
       p.bedrooms ?? null, p.bathrooms ?? null,
       p.floors ?? null, p.facing ?? '', p.owner_name, p.owner_phone, p.agent_name ?? '', p.agent_phone ?? '',
       p.tags, p.description || '',
       p.center[0], p.center[1], JSON.stringify(polygon),
       areas.acres, areas.sqft, areas.sqm, areas.acres, p.doc_type ?? '', adminId]
    );
    const code = formatPropertyCode(await getCodePrefix(), row.id);
    await q1('UPDATE properties SET code=$1 WHERE id=$2', [code, row.id]);
    propertyIds.push(row.id);
  }
  console.log(`✅ ${propertyIds.length} sample properties created`);

  // sample media — photos (first = cover) + a document on every 3rd property
  let mediaCount = 0;
  for (let i = 0; i < propertyIds.length; i++) {
    const prop = props[i];
    const meta = { id: propertyIds[i], title: prop.title, region: prop.region, code: `PROP-${propertyIds[i]}` };
    for (let idx = 0; idx < 2; idx++) {
      const f = makeSamplePhoto(meta, idx);
      await q1(
        `INSERT INTO property_media (property_id, kind, filename, original_name, mime, size, caption, is_cover)
         VALUES ($1, 'photo', $2, $3, $4, $5, $6, $7)`,
        [propertyIds[i], f.filename, f.original_name, f.mime, f.size, `${prop.title} — ဓာတ်ပုံ ${idx + 1}`, idx === 0]
      );
      mediaCount++;
    }
    if ((i + 1) % 3 === 0) {
      const d = makeSampleDoc(meta);
      await q1(
        `INSERT INTO property_media (property_id, kind, filename, original_name, mime, size, caption)
         VALUES ($1, 'document', $2, $3, $4, $5, $6)`,
        [propertyIds[i], d.filename, d.original_name, d.mime, d.size, 'နမူနာ စာရွက်စာတမ်း']
      );
      mediaCount++;
    }
  }
  console.log(`✅ ${mediaCount} sample media items created (photos + documents)`);

  // clients
  const clientRows = await query(
    `INSERT INTO clients (name, phone, email, type, notes, created_by) VALUES
     ('ဦးအောင်ကို', '09111111111', 'aungko@gmail.com', 'buyer', 'အိမ်ဝယ်လို', $1),
     ('ဒေါ်မြမြ', '09222222222', 'myamyar@hotmail.com', 'seller', 'မြေကွက် ရောင်းမည်', $1),
     ('ဦးကျော်စိုး', '09333333333', 'kyawsoe@gmail.com', 'renter', 'ကွန်ဒို ငှားလို', $1),
     ('မအေးအေး', '09444444444', 'ayeaye@gmail.com', 'both', 'ဝယ်ရောင်း နှစ်မျိုးစလုံး', $1)
     RETURNING id`, [adminId]);
  const c = clientRows.rows.map((r) => r.id);
  console.log(`✅ ${c.length} sample clients created`);

  // transactions (a history of deals incl. repeated deals on same property)
  const deals = [
    { prop: 0, client: 0, kind: 'sale', price: 600000000, commission: 3000000, date: '2025-11-15', note: 'ပထမအကြိမ် ရောင်းချမှု' },
    { prop: 0, client: 2, kind: 'rent', price: 1200000, commission: 60000, date: '2026-01-10', note: 'ငှားရမ်းမှု' },
    { prop: 3, client: 3, kind: 'sale', price: 450000000, commission: 2250000, date: '2026-02-20', note: 'ခြံမြေ ရောင်းချမှု' },
    { prop: 2, client: 2, kind: 'rent', price: 2000000, commission: 100000, date: '2026-03-05', note: 'ကွန်ဒို ငှားရမ်းမှု' },
    { prop: 4, client: 0, kind: 'sale', price: 700000000, commission: 3500000, date: '2026-04-18', note: 'နေအိမ် ရောင်းချမှု' },
    { prop: 1, client: 3, kind: 'sale', price: 380000000, commission: 1900000, date: '2026-05-25', note: 'မြေကွက် ရောင်းချမှု' },
    { prop: 0, client: 3, kind: 'sale', price: 620000000, commission: 3100000, date: '2026-07-02', note: 'ဒုတိယအကြိမ် ပြန်လည်ရောင်းချမှု (ကြိမ်ဖန်များစွာ ရောင်းဝယ်မှုမှတ်တမ်း)' },
  ];
  let txCount = 0;
  for (const d of deals) {
    await query(
      `INSERT INTO transactions (property_id, client_id, kind, price, currency, commission, deal_date, status, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [propertyIds[d.prop], c[d.client], d.kind, d.price, 'MMK', d.commission, d.date, 'completed', d.note, adminId]
    );
    txCount++;
  }
  console.log(`✅ ${txCount} sample transactions created (incl. repeat deals on one property)`);

  // follow-ups
  const followUps = [
    { client: 0, property: null, title: 'ဦးအောင်ကို အိမ်ကြည့်ရန် ချိန်းဆိုမှု', days: 3, note: 'မနက် ၁၀ နာရီ' },
    { client: 1, property: 3, title: 'မြေကွက် စာရွက်စာတမ်း စစ်ဆေးရန်', days: -1, note: 'ဂရမ်မူရင်း စစ်ဆေးရန်' },
    { client: 2, property: 2, title: 'ကွန်ဒို ပြန်လည်ကြည့်ရှုရန်', days: 7, note: '' },
  ];
  for (const f of followUps) {
    await query(
      `INSERT INTO follow_ups (client_id, property_id, title, due_date, status, notes, created_by)
       VALUES ($1,$2,$3,CURRENT_DATE + $4::int,$5,$6,$7)`,
      [c[f.client], f.property !== null ? propertyIds[f.property] : null, f.title, f.days, 'pending', f.note, adminId]
    );
  }
  console.log('✅ Sample follow-ups created');

  // ကြော်ငြာ/သတင်း (announcements) — Banner slider + သတင်းကဏ္ဍ အတွက် sample စာသားကြော်ငြာများ
  const annCount = await q1('SELECT COUNT(*)::int AS n FROM announcements');
  if (annCount.n === 0) {
    const ads = [
      { title: 'UMTK Real Estate — ယုံကြည်စိတ်ချရသော အိမ်ခြံမြေ အကျိုးဆောင်', placement: 'banner', sort_order: 1, link: '/listing',
        message: 'အိမ်၊ ခြံ၊ မြေ ရောင်း/ငှားရန် ရှာဖွေနေပါသလား? UMTK Real Estate ထံ ဆက်သွယ်ပါ — သင့်အတွက် သင့်တော်သော အိမ်ခြံမြေကို ရှာဖွေပေးပါမည်။' },
      { title: 'သင့်အိမ်ခြံမြေ ရောင်းရန်/ငှားရန် ရှိပါသလား?', placement: 'banner', sort_order: 2, link: '/contact',
        message: 'သင့်အိမ်ခြံမြေကို UMTK Real Estate ၏ ကွန်ရက်ဖြင့် ကြော်ငြာပေးပါမည် — ဈေးကွက်ဝယ်လိုအား မြင့်မားသော နေရာတွင် စတင်ရောင်းချလိုက်ပါ။' },
      { title: 'မြေပုံပေါ်တွင် ကြည့်ရှုနိုင်သည်', placement: 'banner', sort_order: 3, link: '/listing',
        message: 'UMTK Real Estate ၏ အိမ်ခြံမြေတိုင်း နေရာအတိအကျကို မြေပုံပေါ်တွင် ကြည့်ရှုနိုင်သည် — ဧရိယာ တိကျစွာ တွက်ချက်ထားသည်။' },
      { title: 'နေအိမ် အရောင်း အသစ် — UMTK Real Estate', placement: 'news', sort_order: 1,
        message: 'လှိုင်မြို့နယ်တွင် နေအိမ် အရောင်း — အိပ်ခန်း ၄ ခန်း၊ ရေမီးစုံ၊ ကားပါကင် ပါဝင်သည်။ UMTK Real Estate မှ ဆက်သွယ်မေးမြန်းနိုင်ပါသည်။' },
      { title: 'မြေကွက် ရောင်းရန် — UMTK Real Estate', placement: 'news', sort_order: 2,
        message: 'သန်လျင်မြို့နယ်တွင် မြေကွက် ရောင်းရန် — စက်မှုဇုန်အနီး၊ လမ်းမတန်း၊ ကုန်ပစ္စည်းသိုလှောင်ရန် သင့်တော်သည်။ UMTK Real Estate မှ စီစဉ်ပေးပါသည်။' },
      { title: 'ကွန်ဒို အခန်း ငှားရန် — UMTK Real Estate', placement: 'news', sort_order: 3,
        message: 'မဟာအောင်မြေမြို့နယ်တွင် ကွန်ဒို အခန်း ငှားရန် — ဓာတ်လှေကား၊ လုံခြုံရေး၊ ရေချိုစနစ် ပြည့်စုံသည်။ လစဉ်ငှားရမ်းခ သက်သာသည် — UMTK Real Estate။' },
      { title: 'ခြံ/လယ်မြေ အရောင်း — UMTK Real Estate', placement: 'news', sort_order: 4,
        message: 'အမရပူရမြို့နယ်တွင် ခြံမြေ အရောင်း — သီးပင်စားပင် စိုက်ပျိုးရန် သင့်တော်၊ ရေမြောင်း ကောင်းမွန်သည်။ UMTK Real Estate ထံ ဆက်သွယ်နိုင်ပါသည်။' },
    ];
    for (const a of ads) {
      await query(
        `INSERT INTO announcements (title, message, link, placement, sort_order, active, created_by)
         VALUES ($1,$2,$3,$4,$5,true,$6)`,
        [a.title, a.message, a.link || '', a.placement, a.sort_order, adminId]
      );
    }
    console.log(`✅ ${ads.length} sample announcements created (banner + news)`);
  }

  // အသိပညာ ဆောင်းပါးများ (knowledge) — Website Knowledge page အတွက် sample စာသားများ
  const knCount = await q1('SELECT COUNT(*)::int AS n FROM knowledge');
  if (knCount.n === 0) {
    for (const a of KNOWLEDGE_ARTICLES) {
      await query(
        `INSERT INTO knowledge (title, body, sort_order, active, category, pinned, cover_emoji, cover_color, created_by, updated_by)
         VALUES ($1,$2,$3,true,$4,$5,$6,$7,$8,$8)`,
        [a.title, a.body, a.sort_order, a.category || '', !!a.pinned, a.cover_emoji || '', a.cover_color || '', adminId]
      );
    }
    console.log(`✅ ${KNOWLEDGE_ARTICLES.length} sample knowledge articles created`);
  }

  // ကုမ္ပဏီမိတ်ဆက် (about) — Website မှာ ပြရန် sample စာသား
  const aboutRow = await q1("SELECT value FROM settings WHERE key = 'about'");
  if (!aboutRow || !(aboutRow.value || '').trim()) {
    const about = `UMTK Real Estate သည် အိမ်၊ ခြံ၊ မြေ ရောင်းဝယ်ငှားရမ်းမှုကို တစ်နေရာတည်းတွင် ယုံကြည်စိတ်ချစွာ ရှာဖွေနိုင်ရန် စီစဉ်ထားသော အိမ်ခြံမြေ အကျိုးဆောင် ဝန်ဆောင်မှု ဖြစ်ပါသည်။\n\nကျွန်ုပ်တို့သည် ရန်ကုန်၊ မန္တလေး၊ ဧရာဝတီ အပါအဝင် တစ်နိုင်ငံလုံးရှိ အိမ်၊ ကွန်ဒို၊ မြေကွက်၊ ခြံ/လယ်မြေများကို စနစ်တကျ စာရင်းပြုစုပြီး ဖောက်သည်တိုင်းအတွက် မှန်ကန်ရှင်းလင်းသော သတင်းအချက်အလက်၊ ပွင့်လင်းမြင်သာသော ဈေးနှုန်းများဖြင့် ဝန်ဆောင်မှုပေးလျက်ရှိပါသည်။\n\nရောင်းလို၊ ငှားလိုသူများအတွက်ရော ဝယ်ယူလို၊ ငှားယူလိုသူများအတွက်ပါ အဆင်ပြေချောမွေ့စေရန် ရည်ရွယ်၍ — နေရာဒေသအလိုက် ရှာဖွေနိုင်ခြင်း၊ မြေပုံပေါ်တွင် တည်နေရာအတိအကျ ကြည့်ရှုနိုင်ခြင်း၊ ဧရိယာတိကျစွာ တွက်ချက်နိုင်ခြင်း စသည့် အသုံးဝင်သော လုပ်ဆောင်ချက်များဖြင့် သင့်ဆုံးဖြတ်ချက်ကို ပိုမိုလွယ်ကူစေပါသည်။\n\nယုံကြည်စိတ်ချရမှုကို အဓိကထား၍ UMTK Real Estate နှင့်အတူ သင့်အိမ်ခြံမြေ ခရီးစဉ်ကို စတင်လိုက်ပါ။`;
    await query(
      `INSERT INTO settings (key, value) VALUES ('about', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [about]
    );
    console.log('✅ Sample company intro (about) set');
  }

  // some media placeholders? none (uploads are real files). Skip.
  // sequence မှားယွင်းနေလျှင် (restore/အဟောင်းနည်း ဒေတာများ) duplicate key crash မဖြစ်ရန် အကုန်ပြန်ညှိပေးသည်
  // (properties တစ်ခုတည်းသာ ညှိခဲ့ဖူးသည် — ကျန် property_media/transactions/clients စသည်
  //  မညှိရလျှင် အသစ်ထည့်တိုင်း duplicate key error ဖြစ်တတ်သည်)
  const seqTables = ['users', 'properties', 'property_media', 'property_history', 'transactions', 'transaction_media',
    'clients', 'client_media', 'client_notes', 'follow_ups', 'inquiries', 'ads', 'announcements',
    'sales_stats', 'agents', 'locations', 'activity_logs', 'knowledge', 'knowledge_files'];
  for (const t of seqTables) {
    try {
      await query(`SELECT setval(pg_get_serial_sequence('${t}','id'), COALESCE((SELECT MAX(id) FROM ${t}), 0) + 1, false)`);
    } catch { /* tables not seeded yet — skip */ }
  }
  console.log('\n🎉 Sample data seeded. Login with admin / admin123');
  process.exit(0);
}

main().catch((e) => {
  console.error('❌ Seed failed:', e.message);
  process.exit(1);
});
