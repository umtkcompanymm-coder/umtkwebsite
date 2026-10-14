// ============================================================
//  🕘 /api/reports/property-timeline — ဖြစ်ရပ် အမျိုးအစား (kind) စစ်ထုတ်မှု
// ------------------------------------------------------------
//  ဘာကာလဲ — Reports → 🕘 Timeline tab ရှိ ဇယား badge (“ပြင်ဆင်မှု ၄ ခု” ·
//  “ရောင်း/ငှား ၂ ကြိမ်” · “ကြော်ငြာ ၁ ခု”) ကို နှိပ်လျှင် ထို အမျိုးအစား၏
//  အသေးစိတ် ဖြစ်ရပ်များ သာ ပေါ်ရမည် (2026-10-13 — အသုံးပြုသူ တိုင်ချက်
//  “ဆိုတွေ့ပေမဲ့ အဲ့မှာ ကလစ်လို့မရနေဘူးလေ”)။
//
//  စစ်ဆေးသည့် အချက်များ —
//   ① `counts` က **စစ်ထုတ်မီ** အားလုံးအပေါ် တွက်သည် (ကတ် များ သုည မဖြစ်စေရ)
//   ② `kind=change|deal|ad|entry` → ထို အမျိုးအစား ဖြစ်ရပ် များသာ ပြန်လာသည်
//   ③ `kind` + `property_id` ပေါင်းလျှင် ထို အိမ်ခြံမြေ၏ ဖြစ်ရပ် များသာ
//   ④ မမှန်သော `kind` → စစ်ထုတ်ခြင်း မလုပ် (အားလုံး ပြန်လာသည် — ၅၀၀ လွတ်မထွက်စေရ)
//   ⑤ `properties[].changes/deals/ad_count` သည် badge ပြသည့် အရေအတွက်နှင့် ကိုက်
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

const iso = (d = new Date()) => d.toISOString().slice(0, 10);

describe('🕘 Reports → Timeline — ဖြစ်ရပ် kind စစ်ထုတ်မှု (badge drill-down)', () => {
  let propId;
  let all; // စစ်ထုတ်မှု မရှိသည့် baseline

  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const a = await login(port, 'admin', 'admin123');
    admin = a.cookie; adminCsrf = a.csrf;

    // ၁) entry — စာရင်းအသစ်
    const created = await api('/api/properties', {
      method: 'POST',
      body: {
        title: 'Timeline drill test', type: 'land', status: 'available', purpose: 'sale',
        region: 'ရန်ကုန်', township: 'လှိုင်သာယာ', price: 100000000, currency: 'MMK',
      },
    });
    assert.equal(created.status, 201, `အိမ်ခြံမြေ ဖန်တီး၍ မရ: ${JSON.stringify(created.body)}`);
    propId = created.body.property.id;

    // ၂) change — ဈေး + ခေါင်းစဉ် ပြင်သည် → property_history
    const updated = await api(`/api/properties/${propId}`, {
      method: 'PUT', body: { price: 123000000, title: 'Timeline drill test (edited)' },
    });
    assert.equal(updated.status, 200, `ပြင်၍ မရ: ${JSON.stringify(updated.body)}`);

    // ၃) deal — ရောင်းချမှု
    const tx = await api('/api/transactions', {
      method: 'POST', body: { property_id: propId, kind: 'sale', price: 123000000 },
    });
    assert.equal(tx.status, 201, `မှတ်တမ်း ဖန်တီး၍ မရ: ${JSON.stringify(tx.body)}`);

    // ၄) ad — ကြော်ငြာ
    const ad = await api('/api/ads', {
      method: 'POST',
      body: {
        property_id: propId, ad_id: 'TL-KIND-1', ad_website: 'imyanmarhouse.com',
        agent_name: 'TL Agent', price: 95000000, currency: 'MMK', ad_date: iso(),
      },
    });
    assert.equal(ad.status, 201, `ကြော်ငြာ ထည့်၍ မရ: ${JSON.stringify(ad.body)}`);

    const r = await api('/api/reports/property-timeline');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    all = r.body;
  });

  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  it('စစ်ထုတ်မှု မရှိလျှင် ဖြစ်ရပ် အားလုံး + counts = အစစ် စုစုပေါင်း', () => {
    assert.ok(Array.isArray(all.events) && Array.isArray(all.properties));
    assert.ok(all.counts, 'counts ပါရမည် (ကတ်များ စစ်ထုတ်မှုကြောင့် သုည မဖြစ်စေရ)');
    for (const k of ['entry', 'change', 'deal', 'ad']) {
      assert.ok(all.counts[k] >= 1, `${k} ≥ 1 ဖြစ်ရမည် (လက်ရှိ ${all.counts[k]})`);
    }
    assert.equal(
      all.counts.total,
      all.counts.entry + all.counts.change + all.counts.deal + all.counts.ad,
      'total = အမျိုးအစား အားလုံး ပေါင်း',
    );
    assert.equal(all.events.length, all.counts.total, 'စစ်ထုတ်မှု မရှိလျှင် events = အားလုံး');
  });

  it('kind=change — ပြင်ဆင်မှု ဖြစ်ရပ်များသာ · counts မပြောင်း', async () => {
    const r = await api('/api/reports/property-timeline?kind=change');
    assert.equal(r.status, 200);
    assert.ok(r.body.events.length >= 1, 'ပြင်ဆင်မှု ဖြစ်ရပ် ရှိရမည်');
    assert.deepEqual([...new Set(r.body.events.map((e) => e.kind))], ['change']);
    // ⚠️ ကတ်များ သုည မဖြစ်ရ — counts သည် စစ်ထုတ်မှု မလိုက်
    assert.deepEqual(r.body.counts, all.counts);
    // စစ်ထုတ်ထားသည့် အရေအတွက်နှင့် counts.change ကိုက်
    assert.equal(r.body.events.length, all.counts.change);
    // ဖြစ်ရပ် တစ်ခုချင်း၏ အသေးစိတ် (detail/ရက်စွဲ/ပြုလုပ်သူ) ပါရမည် — နှိပ်၍ ကြည့်ရသည့် အကြောင်းရင်း
    for (const e of r.body.events) {
      assert.ok(e.detail && e.date, `အသေးစိတ်/ရက်စွဲ လိုသည်: ${JSON.stringify(e)}`);
    }
  });

  it('kind=deal / kind=ad / kind=entry — သက်ဆိုင်သည့် အမျိုးအစားသာ', async () => {
    for (const [kind, expected] of [['deal', 'deal'], ['ad', 'ad'], ['entry', 'entry']]) {
      const r = await api(`/api/reports/property-timeline?kind=${kind}`);
      assert.equal(r.status, 200);
      assert.ok(r.body.events.length >= 1, `${kind} ဖြစ်ရပ် ရှိရမည်`);
      assert.deepEqual([...new Set(r.body.events.map((e) => e.kind))], [expected]);
    }
  });

  it('kind + property_id — ထို အိမ်ခြံမြေ၏ ထို အမျိုးအစားသာ (badge နှိပ်သည့် လမ်းကြောင်း)', async () => {
    const r = await api(`/api/reports/property-timeline?property_id=${propId}&kind=deal`);
    assert.equal(r.status, 200);
    assert.ok(r.body.events.length >= 1);
    for (const e of r.body.events) {
      assert.equal(e.kind, 'deal');
      assert.equal(e.property_id, propId);
    }
    // properties[] တွင် ထို အိမ်ခြံမြေ တစ်ခုတည်း
    assert.equal(r.body.properties.length, 1);
    const p = r.body.properties[0];
    // ⑤ badge ပြသည့် အရေအတွက် — properties[].changes/deals/ad_count
    assert.ok(p.changes >= 2, `ဈေး+ခေါင်းစဉ် (+ status) → changes ≥ 2 (${p.changes})`);
    assert.equal(p.deals, 1);
    assert.equal(p.ad_count, 1);
    // badge အရေအတွက်နှင့် စစ်ထုတ်ရလဒ် ကိုက်ကြောင်း (အိမ်တစ်ခုတည်း ဖြစ်သဖြင့် တိုက်ရိုက် နှိုင်းယှဉ်နိုင်)
    const changes = await api(`/api/reports/property-timeline?property_id=${propId}&kind=change`);
    assert.equal(changes.body.events.length, p.changes, 'badge “ပြင်ဆင်မှု n ခု” = စစ်ထုတ်ရလဒ်');
    const ads = await api(`/api/reports/property-timeline?property_id=${propId}&kind=ad`);
    assert.equal(ads.body.events.length, p.ad_count, 'badge “ကြော်ငြာ n ခု” = စစ်ထုတ်ရလဒ်');
  });

  it('မမှန်သော kind — စစ်ထုတ်ခြင်း မလုပ် (ဖြစ်ရပ် အားလုံး ပြန်လာသည်)', async () => {
    for (const bad of ['bogus', '', 'CHANGE']) {
      const r = await api(`/api/reports/property-timeline?kind=${bad}`);
      assert.equal(r.status, 200);
      assert.equal(r.body.events.length, all.events.length, `kind=${bad} → အားလုံး ပြန်ရမည်`);
    }
  });
});
