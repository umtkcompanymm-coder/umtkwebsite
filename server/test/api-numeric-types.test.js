// ============================================================
//  🔢 NUMERIC → number — /api/reports/timeline · /api/reports/summary
// ------------------------------------------------------------
//  ဘာကာလဲ — PostgreSQL NUMERIC ကို node-pg က default အားဖြင့် **string** အဖြစ်
//  ပြန်ပေးသည် (precision မဆုံးရှုံ့ရန်)။ SUM(price) ကဲ့သို့ ဈေးနှုန်း sum များ string
//  ဖြစ်နေလျှင် recharts (client) Y-axis `auto` domain တွက်ချက်မှု (lodash max —
//  string ကို lexicographic နှိုင်းယှဉ်) က "4000000000" > "18550000000" ဖြစ်ပြီး ဈေးကြီးသော
//  လ (185,500 သိန်း) ကို axis domain မှ ချန်ထားခဲ့ — "ငွေကြေးစီးဆင်းမှု graph မှာ ရောင်းရငွေ
//  line ထောင်တက်သွားရင် မမြင်ရ" bug (Reports page)။
//  ဖြေရှင်းမှု — server/src/db.js တွင် pg type parser (OID 1700 numeric · 20 bigint → Number)။
//  ဤ test က API response ထဲက ဈေးနှုန်း/sum တန်ဖိုးများ **number** အဖြစ်သာ ရောက်ကြောင်း
//  (string မဟုတ်) ပြန်မကျရအောင် guard ထားသည် —
//   ① /api/reports/timeline — sale_amount/rent_amount = number + အမှန်တန်ဖိုး
//   ② ဈေးကြီးဆုံးလကို numeric max ဖြင့် ရွေးနိုင် (lexicographic max မှားမမှား)
//   ③ /api/reports/summary — revenue.sale_revenue = number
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

// screenshot bug data — 2026-09: 40,000 သိန်း · 2026-10: 185,500 သိန်း (string ဖြစ်လျှင် max မှား)
const SEP_SALE = 4000000000;      // 40,000 သိန်း
const OCT_SALE = 18550000000;     // 185,500 သိန်း
const OCT_RENT = 25000000;        // 250 သိန်း

describe('🔢 NUMERIC → number (db.js pg type parser) — chart data guard', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const a = await login(port, 'admin', 'admin123');
    admin = a.cookie; adminCsrf = a.csrf;

    const created = await api('/api/properties', {
      method: 'POST',
      body: {
        title: 'Numeric type test', type: 'land', status: 'available', purpose: 'sale',
        region: 'ရန်ကုန်', township: 'လှိုင်သာယာ', price: OCT_SALE, currency: 'MMK',
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const propId = created.body.property.id;

    // ရောင်း ၂ လ + ငှား ၁ ကြိမ် (timeline ထဲ ဝင်ရန် deal_date ပေးရ)
    for (const [kind, price, deal_date] of [
      ['sale', SEP_SALE, '2026-09-15'],
      ['sale', OCT_SALE, '2026-10-10'],
      ['rent', OCT_RENT, '2026-10-11'],
    ]) {
      const tx = await api('/api/transactions', {
        method: 'POST', body: { property_id: propId, kind, price, deal_date },
      });
      assert.equal(tx.status, 201, `${kind} ${price} ထည့်၍ မရ: ${JSON.stringify(tx.body)}`);
    }
  });

  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  it('① /api/reports/timeline — sale_amount/rent_amount = number (string မဟုတ်) + အမှန်တန်ဖိုး', async () => {
    const r = await api('/api/reports/timeline');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const items = r.body.items || [];
    assert.equal(items.length, 2, '2026-09 + 2026-10 လ ၂ ခု ရှိရမည်');

    const sep = items.find((i) => i.period === '2026-09');
    const oct = items.find((i) => i.period === '2026-10');
    assert.ok(sep && oct, `period မှန်ကန်ရမည်: ${JSON.stringify(items.map((i) => i.period))}`);

    for (const [label, v, expected] of [
      ['2026-09 sale_amount', sep.sale_amount, SEP_SALE],
      ['2026-10 sale_amount', oct.sale_amount, OCT_SALE],
      ['2026-10 rent_amount', oct.rent_amount, OCT_RENT],
    ]) {
      assert.equal(typeof v, 'number', `${label} = number ဖြစ်ရမည် (လက်ရှိ: ${typeof v} "${v}")`);
      assert.equal(v, expected, `${label} အမှန်တန်ဖိုး`);
    }
    // count များလည်း number (::int cast — ပြင်ထားသည်မဟုတ်သော်လည်း contract အဖြစ် သတိမူ)
    assert.equal(typeof oct.sale_count, 'number');
    assert.equal(typeof oct.rent_count, 'number');
  });

  it('② ဈေးကြီးဆုံးလကို numeric max ဖြင့် ရွေးနိုင် — recharts lodash-max bug အတွက်', async () => {
    const r = await api('/api/reports/timeline');
    const amounts = r.body.items.map((i) => i.sale_amount);
    // string ဖြစ်လျှင် Math.max မဟုတ်ဘဲ lexicographic ("4000000000" > "18550000000") ရွေးခံရ —
    // ဤ assertion က API ထွက် value များ number ဖြစ်၍ အမှန် max = 2026-10 ကို သေချာစေသည်
    assert.equal(Math.max(...amounts), OCT_SALE, 'အကြီးဆုံး = 2026-10 (185,500 သိန်း)');
  });

  it('③ /api/reports/summary — revenue.sale_revenue = number', async () => {
    const r = await api('/api/reports/summary');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const rev = r.body.revenue || {};
    assert.equal(typeof rev.sale_revenue, 'number', `sale_revenue = number (လက်ရှိ: ${typeof rev.sale_revenue})`);
    assert.equal(rev.sale_revenue, SEP_SALE + OCT_SALE);
    assert.equal(typeof rev.rent_revenue, 'number');
    assert.equal(rev.rent_revenue, OCT_RENT);
  });
});
