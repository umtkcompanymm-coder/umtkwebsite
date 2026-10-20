// ============================================================
//  🗺 /api/public/properties?view=map — မြေပုံ (SiteMap) အတွက် ပေါ့ပါးသော view
// ------------------------------------------------------------
//  ဘာကာလဲ — မြေပုံ ပြသချိန် server load အလွန်ကြီးခဲ့သည်: Listing က
//  `limit=500` ဖြင့် **စာရင်း query ကိုပင်** ခေါ်သဖြင့် description · polygon ·
//  tags · area_* … အပါ ကော်လံ ၄၁ ခု × ၅၀၀ တန်း + တန်းတိုင်း correlated
//  subquery ၃ ခု (photos/cover_pos/cover_zoom) + COUNT + facet ၄ ခု ကို
//  မြေပုံ ကြည့်သူတိုင်း ပေးခဲ့ရသည် (SiteMap က title · ဈေး · နေရာ · ဓာတ်ပုံ ·
//  ကိုဩဒိနိတ် သာသုံးသည်)။ ယခု `view=map` — ကော်လံ ၁၇ ခု · query တစ်ခုတည်း ·
//  ၃၀ စက္ကန့် cache (anonymous · URL key)။
//
//  စစ်ဆေးသည့် အချက်များ —
//   ① စာရင်း query နှင့် **တူညီသော item id အစီအစဉ်** (view က data ကို မပြောင်း)
//   ② SiteMap ဖတ်သည့် အကွက် အားလုံး ပါ (title · purpose · price · rent_price ·
//      currency · latitude · longitude · township · region · ward_village · photos ·
//      cover_pos · cover_zoom)
//   ③ မလိုသော လေးသည့် အကွက် မပါ (description · polygon · address · area_*)
//   ④ facet (townships/regions/wards/…) မပါ — မြေပုံ မသုံးသဖြင့် query မလိုတော့
//   ⑤ `Cache-Control: public, max-age=30` — browser/CDN ကပါ တားနိုင်
//   ⑥ TTL အတွင်း တူညီသော URL က DB ကို ပြန်မထိ (အထောက်အထား — စာရင်းအသစ်
//      ထည့်ပြီးလျှင်ပင် ထို URL ရလဒ် မပြောင်း · URL အသစ်တွင်မူ ချက်ချင်း ပေါ်သည်)
//   ⑦ စာရင်း view (view=map မပါ) က **cache မခံ** — admin အသစ်ထည့်လျှင် ချက်ချင်း ပေါ်ရမည်
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request,
} from './helpers.js';

let port, admin, adminCsrf;
const api = (pathname, opts = {}) => request(port, pathname, {
  ...opts, cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
});

// SiteMap (SiteMap.jsx) popup/marker က ဖတ်သည့် အကွက်များ — SiteMap ကို ပြင်လျှင်
// ဤ list ကိုလည်း ပြင်ရန် သတိရစေသည့် cache-bust list
const MAP_FIELDS = ['id', 'code', 'title', 'purpose', 'type', 'price', 'rent_price', 'currency',
  'latitude', 'longitude', 'township', 'region', 'ward_village', 'photos', 'cover_pos', 'cover_zoom'];

describe('🗺 /api/public/properties?view=map — မြေပုံ အတွက် ပေါ့ပါးသော view', () => {
  let unique;          // ဤ test ၏ property များကိုသာ ဖမ်းရန် search token
  let FULL;            // စာရင်း view (ယခင်အတိုင်း)
  let MAP;             // မြေပုံ view

  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const a = await login(port, 'admin', 'admin123');
    admin = a.cookie; adminCsrf = a.csrf;

    unique = `MAPVIEW${Date.now()}`;
    for (let i = 0; i < 2; i++) {
      const created = await api('/api/properties', {
        method: 'POST',
        body: {
          title: `${unique} အိမ် ${i}`, type: 'house', status: 'available', purpose: 'sale',
          region: 'ရန်ကုန်', township: 'လှိုင်သာယာ', ward_village: 'ရပ်ကွက် ၁',
          price: 150000000 + i, currency: 'MMK',
          latitude: 16.8 + i * 0.01, longitude: 96.1 + i * 0.01,
          description: `${unique} description အသေးစိတ် — မြေပုံ မလိုသော စာသား`,
          address: `${unique} လိပ်စာ`,
        },
      });
      assert.equal(created.status, 201, `အိမ်ခြံမြေ ဖန်တီး၍ မရ: ${JSON.stringify(created.body)}`);
    }

    FULL = `/api/public/properties?q=${encodeURIComponent(unique)}&limit=500`;
    MAP = `${FULL}&view=map`;
  });

  after(async () => {
    await stopTestServer();
    await dropTestDb().catch(() => {});
  });

  it('① id အစီအစဉ် စာရင်း view နှင့် တူညီသည် (view က data ကို မပြောင်း)', async () => {
    const full = await request(port, FULL);
    const map = await request(port, MAP);
    assert.equal(map.status, 200);
    assert.ok(full.body.items.length >= 2, 'စာရင်း view တွင် item ရှိရမည်');
    assert.deepEqual(map.body.items.map((x) => x.id), full.body.items.map((x) => x.id),
      'map view ၏ id အစီအစဉ် စာရင်း view နှင့် တူရမည်');
    assert.equal(map.body.total, map.body.items.length, 'map view ၏ total = ပြန်သော တန်းအရေအတွက်');
  });

  it('② SiteMap ဖတ်သည့် အကွက် အားလုံး ပါရမည် (marker/popup မကျိုး)', async () => {
    const map = await request(port, MAP);
    assert.ok(map.body.items.length > 0);
    for (const it of map.body.items) {
      for (const k of MAP_FIELDS) assert.ok(k in it, `map item ${it.id} တွင် ${k} ပါရမည်`);
      assert.ok(Array.isArray(it.photos), `photos သည် array ရမည် (${it.id})`);
      assert.equal(typeof it.latitude, 'number', 'latitude သည် ဂဏန်း ရမည် (marker ကိုဩဒိနိတ်)');
      assert.equal(typeof it.longitude, 'number');
    }
  });

  it('③ မလိုသော လေးသည့် အကွက်များ မပါရ (description/polygon/address/area_*)', async () => {
    const map = await request(port, MAP);
    assert.ok(map.body.items.length > 0);
    for (const it of map.body.items) {
      for (const k of ['description', 'polygon', 'address', 'area_value', 'area_unit', 'tags', 'views']) {
        assert.equal(it[k], undefined, `map item ${it.id} တွင် ${k} မပါရ — payload ပေါ့စေရန်`);
      }
    }
    // payload ကို ကိုယ်တိုင်တိုင်း — စာရင်း view ထက် သေးရမည်
    const full = await request(port, FULL);
    const mapSize = JSON.stringify(map.body).length;
    const fullSize = JSON.stringify(full.body).length;
    assert.ok(mapSize < fullSize, `map payload (${mapSize}B) သည် စာရင်း payload (${fullSize}B) ထက် သေးရမည်`);
  });

  it('④ facet မပါ (townships/regions/wards/wardByTownship/townshipByRegion) — query ၄ ခု မလိုတော့', async () => {
    const map = await request(port, MAP);
    for (const k of ['townships', 'regions', 'wards', 'wardByTownship', 'townshipByRegion']) {
      assert.equal(map.body[k], undefined, `map view တွင် ${k} မပါရ (မြေပုံ မသုံးသဖြင့် facet မလို)`);
    }
    const full = await request(port, FULL);
    assert.ok(Array.isArray(full.body.townships), 'စာရင်း view မှာ facet ဆက်ရမည် (filter dropdown)');
  });

  it('⑤ Cache-Control: public, max-age=30 — browser/CDN ကပါ တားနိုင်', async () => {
    const res = await fetch(`http://127.0.0.1:${port}${MAP}`);
    const cc = res.headers.get('cache-control') || '';
    assert.match(cc, /max-age=30/, `map view တွင် ၃၀ စက္ကန့် cache header ရမည် (ရရှိသည်: ${cc || '(none)'})`);
    assert.match(cc, /public/);
  });

  it('⑥ TTL အတွင်း တူညီသော URL — DB ထဲ အသစ်ထည့်လျှင်ပင် ရလဒ် မပြောင်း · URL အသစ်တွင် ပေါ်သည်', async () => {
    // ၁) map URL တစ်ခုကို ပထမ ဆွဲ (cache miss → ရလဒ် မှတ်ထား)
    const cachedUrl = `${FULL}&view=map&dir=asc&sort=price`;
    const first = await request(port, cachedUrl);
    assert.equal(first.status, 200);
    const before = first.body.items.length;

    // ၂) admin က စာရင်းအသစ် ထည့် (TTL အတွင်း)
    const created = await api('/api/properties', {
      method: 'POST',
      body: {
        title: `${unique} အသစ် (TTL အတွင်း ထည့်)`, type: 'house', status: 'available', purpose: 'sale',
        region: 'ရန်ကုန်', township: 'လှိုင်သာယာ', price: 200000000, currency: 'MMK',
        latitude: 16.9, longitude: 96.2,
      },
    });
    assert.equal(created.status, 201, `စာရင်းအသစ် ဖန်တီး၍ မရ: ${JSON.stringify(created.body)}`);

    // ၃) တူညီသော map URL — cache မှ ရသည် (DB ထဲ အသစ် ရှိပြီးဖြစ်လျှင်လည်း ပြန်မဆွဲ)
    const again = await request(port, cachedUrl);
    assert.equal(again.body.items.length, before,
      'map view ၏ ၃၀ စက္ကန့် cache မလုပ်ပါ — DB ထဲ အသစ်ထည့်လျှင် ရလဒ် ပြောင်းသွားသည်');

    // ၄) URL အသစ် (cache key ကွဲ) — ချက်ချင်း ပေါ်သည် (အသစ်ထည့်သည့် တန်း ပါလာရမည်)
    const freshUrl = `${FULL}&view=map&dir=asc&sort=price&limit=499`;
    const fresh = await request(port, freshUrl);
    assert.equal(fresh.body.items.length, before + 1,
      'URL အသစ် (cache miss) တွင် စာရင်းအသစ် ပါရမည်');
  });

  it('⑦ စာရင်း view (view=map မပါ) ကို cache မခံ — admin အသစ်ထည့်လျှင် ချက်ချင်း ပေါ်သည်', async () => {
    const listUrl = `${FULL}&dir=asc&sort=price&max_price=999999999999`;
    const before = (await request(port, listUrl)).body.items.length; // ① ပထမ ဆွဲ (cache မှ ရမည် ဆိုပါက ဤအဆင့်မှာ သိမ်းပြီး)

    const created = await api('/api/properties', {
      method: 'POST',
      body: {
        title: `${unique} စာရင်း view အသစ်`, type: 'house', status: 'available', purpose: 'sale',
        region: 'ရန်ကုန်', township: 'လှိုင်သာယာ', price: 250000000, currency: 'MMK',
        latitude: 16.95, longitude: 96.25,
      },
    });
    assert.equal(created.status, 201);

    const list = await request(port, listUrl);
    assert.equal(list.body.items.length, before + 1,
      'စာရင်း view ကို cache မခံရ — admin အသစ်ထည့်လျှင် ချက်ချင်း ပေါ်ရမည်');
    assert.ok(list.body.items.some((x) => x.title.includes('စာရင်း view အသစ်')),
      'စာရင်း view တွင် အသစ်ထည့်သည့် တန်း ပါရမည်');
    assert.ok(list.body.items[0].description !== undefined,
      'စာရင်း view payload တွင် description ဆက်ရမည် (map view နှင့် ကွာခြားမှု)');
  });
});
