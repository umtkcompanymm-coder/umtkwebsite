// ============================================================
//  🏠 /api/transactions — အိမ်ခြံမြေ အလိုက် စုစည်းမှု + History (2026-10-13)
// ------------------------------------------------------------
//  ဖောက်သည် တောင်းဆိုချက် —
//   ① “UMTK-0204 ကို ရှာလိုက်ရင် နှစ်လိုင်း မပြပဲ တစ်လိုင်းပဲ ပြပြီး မှတ်တမ်း
//      အကြိမ်အရေအတွက်နှင့် နောက်ဆုံး လုပ်ဆောင်ချက် အချက်အလက် (ဘယ်သူ စာရင်းသွင်းတယ်
//      အပါ) ကို ပြစေချင်တယ်” → `GET /api/transactions?group=property`
//   ② “History ခလုတ် နှိပ်ရင် သူ့ အရောင်း၊ အဝယ်၊ အငှား မှတ်တမ်းကို အသေးစိတ် ပြစေချင်
//      တယ် · Document တွေကို ကြည့်လို့ရတာမျိုးပဲ လိုချင်တယ်” →
//      `GET /api/transactions/property/:id` (မှတ်တမ်း အားလုံး + မီဒီယာ)
//
//  ⚠️ ဤ test များသည် သီးခြား `realestate_test` DB တွင်သာ run သည် (production မထိ)။
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request,
} from './helpers.js';

describe('🏠 /api/transactions — အိမ်ခြံမြေ အလိုက် စုစည်းမှု + History', () => {
  let port;
  let admin;
  let staff;
  let noperm;
  let targetId;   // မှတ်တမ်း ၃ ကြိမ် ရှိသည့် အိမ်ခြံမြေ
  let otherId;    // မှတ်တမ်း ၁ ကြိမ်သာ

  const txBody = (propertyId, kind, deal_date) => ({ property_id: propertyId, kind, deal_date, price: 1000000, currency: 'MMK' });

  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    admin = (await login(port, 'admin', 'admin123')).cookie;
    staff = (await login(port, 'staff', 'staff123')).cookie;
    noperm = (await login(port, 'noperm', 'noperm123')).cookie;

    const a = await request(port, '/api/properties', {
      method: 'POST', cookie: admin, body: { title: 'Group tx prop', type: 'land' },
    });
    const b = await request(port, '/api/properties', {
      method: 'POST', cookie: admin, body: { title: 'Single tx prop', type: 'land' },
    });
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
    targetId = a.body.property.id;
    otherId = b.body.property.id;

    // မှတ်တမ်း ၃ ကြိမ် (sale · sale · rent) — နောက်ဆုံး = rent (2026-10-30)
    for (const [kind, date] of [['sale', '2026-10-01'], ['sale', '2026-10-15'], ['rent', '2026-10-30']]) {
      const r = await request(port, '/api/transactions', { method: 'POST', cookie: admin, body: txBody(targetId, kind, date) });
      assert.equal(r.status, 201);
    }
    const one = await request(port, '/api/transactions', { method: 'POST', cookie: admin, body: txBody(otherId, 'sale', '2026-10-05') });
    assert.equal(one.status, 201);
  });

  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  it('group=property — အိမ်ခြံမြေ တစ်ခုကို လိုင်း တစ်ခု · အကြိမ်အရေအတွက် + နောက်ဆုံး မှတ်တမ်း ပါ', async () => {
    const r = await request(port, '/api/transactions?group=property&per_page=100', { cookie: admin });
    assert.equal(r.status, 200);
    assert.equal(r.body.grouped, true);
    assert.equal(r.body.total, 2, 'အိမ်ခြံမြေ ၂ ခု — မှတ်တမ်း ၄ ခု မဟုတ်');

    const target = r.body.items.find((x) => x.property_id === targetId);
    assert.ok(target, 'target property must be present');
    assert.equal(target.txn_count, 3, 'မှတ်တမ်း ၃ ကြိမ်');
    // နောက်ဆုံး လုပ်ဆောင်ချက် — ရက် အနောက်ဆုံး (2026-10-30 · rent) ဖြစ်ရမည်
    assert.equal(target.kind, 'rent');
    // ⚠️ deal_date သည် timestamp — UTC သို့ ပြောင်းလျှင် ရက်စွဲ ရွေ့နိုင် (MMT +6:30)၊
    // ထို့ကြောင့် ရက် တိုက်ရိုက် မစစ်ဘဲ “ကျန် မှတ်တမ်းများထက် နောက်မကျ” ကို စစ်သည်
    const all = await request(port, `/api/transactions?group=property&per_page=100&property_id=${targetId}`, { cookie: admin });
    assert.equal(all.body.items[0].txn_count, 3);
    assert.equal(all.body.items[0].kind, 'rent');
    // ဘယ်သူ စာရင်းသွင်းတယ် — creator name ပါရမည် (ဇယားတွင် ပြရန်)
    assert.equal(target.creator_name, 'Admin User');
    assert.ok(target.created_at, 'created_at must be present');
    assert.equal(target.property_title, 'Group tx prop');
    assert.ok(target.property_code, 'property code must be present');

    const other = r.body.items.find((x) => x.property_id === otherId);
    assert.equal(other.txn_count, 1);
  });

  it('group မပါလျှင် ယခင် အတိုင်း — မှတ်တမ်း တစ်ခုစီ လိုင်း တစ်ခုစီ (နောက်ကြောင်း မပျက်)', async () => {
    const r = await request(port, '/api/transactions?per_page=100', { cookie: admin });
    assert.equal(r.status, 200);
    assert.equal(r.body.total, 4);
    assert.equal(r.body.items.length, 4);
    assert.equal(r.body.grouped, undefined);
  });

  it('ရှာဖွေမှု (q) + group — ကိုက်သည့် မှတ်တမ်းများကိုသာ ရေတွက်', async () => {
    const list = await request(port, '/api/transactions?group=property&per_page=100', { cookie: admin });
    const code = list.body.items.find((x) => x.property_id === targetId).property_code;
    const r = await request(port, `/api/transactions?group=property&per_page=100&q=${encodeURIComponent(code)}`, { cookie: admin });
    assert.equal(r.body.total, 1, 'ကိုက်သည့် အိမ်ခြံမြေ တစ်ခုသာ');
    assert.equal(r.body.items[0].txn_count, 3);
    assert.equal(r.body.items[0].property_id, targetId);
  });

  it('filter (kind=rent) + group — ကိုက်သည့် အိမ်ခြံမြေကိုသာ · အကြိမ်အရေအတွက်လည်း filter အတိုင်း', async () => {
    const r = await request(port, '/api/transactions?group=property&per_page=100&kind=rent', { cookie: admin });
    assert.equal(r.body.total, 1);
    assert.equal(r.body.items[0].txn_count, 1);
    assert.equal(r.body.items[0].property_id, targetId);
  });

  it('📜 GET /api/transactions/property/:id — မှတ်တမ်း အားလုံး + မီဒီယာ (အသစ်ဆုံး အရင်)', async () => {
    const r = await request(port, `/api/transactions/property/${targetId}`, { cookie: admin });
    assert.equal(r.status, 200);
    assert.equal(r.body.property.id, targetId);
    assert.equal(r.body.items.length, 3);
    // အသစ်ဆုံး အရင် (deal_date 2026-10-30 → 10-15 → 10-01) — အစီအစဉ်ကို စစ်သည်
    const dates = r.body.items.map((it) => new Date(it.transaction.deal_date).getTime());
    assert.ok(dates[0] > dates[1] && dates[1] > dates[2], 'latest record must come first');
    assert.equal(r.body.items[0].transaction.kind, 'rent');
    // တစ်ခုချင်းစီတွင် media array ပါရမည် (UI က ဖတ်ရုံသာ ပြသည်)
    for (const it of r.body.items) {
      assert.ok(Array.isArray(it.media), 'media array expected');
      assert.ok(it.transaction.creator_name === 'Admin User');
    }
  });

  it('📜 History — မရှိသော အိမ်ခြံမြေ → 404', async () => {
    const r = await request(port, '/api/transactions/property/999999', { cookie: admin });
    assert.equal(r.status, 404);
  });

  it('🔐 ခွင့်ပြုချက် — ခွင့်မရှိသူ နှစ်ဖက်လုံး 401/403 (view မရှိလျှင် မဖတ်ရ)', async () => {
    const hist = await request(port, `/api/transactions/property/${targetId}`, { cookie: noperm });
    assert.ok([401, 403].includes(hist.status), `history must be blocked, got ${hist.status}`);
    const ahead = await request(port, `/api/transactions/property/${targetId}`);
    assert.ok([401, 403].includes(ahead.status), 'anonymous must be blocked');
    // staff တွင် transactions.view မပါ → ဘဏ္ဍာ မဖတ်ရ
    const st = await request(port, '/api/transactions?group=property', { cookie: staff });
    assert.ok([401, 403].includes(st.status));
  });
});
