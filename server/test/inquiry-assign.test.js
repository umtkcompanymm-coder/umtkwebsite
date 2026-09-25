// ============================================================
//  👤 Website inquiry assign — ဝန်ထမ်း/Admin ထံ ခွဲဝေခြင်း (migration 027)
//
//  စစ်သည့် အချက်များ —
//   · GET /api/admin/inquiries/assignees — active user စာရင်း (id · username · full_name)
//   · PATCH /api/admin/inquiries/:id/assign — တာဝန်ခံ သတ်မှတ်/ပြောင်း/ရုပ်သိမ်း
//   · assigned_to မမှန် (user မရှိ/inactive) → 400
//   · စာရင်း — assigned_name ပါ · assigned_to=unassigned filter အလုပ်လုပ်
//   · staff (inquiries.manage မရှိ) → 403
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request,
} from './helpers.js';

let port, admin, adminCsrf, staff, staffCsrf;

describe('👤 /api/admin/inquiries — assign', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const [a, s] = await Promise.all([
      login(port, 'admin', 'admin123'),
      login(port, 'staff', 'staff123'),
    ]);
    admin = a.cookie;
    adminCsrf = a.csrf;
    staff = s.cookie;
    staffCsrf = s.csrf;
  });
  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  // စာမေးမြန်းချက် ဖန်တီး — public POST /api/inquiries (website path)
  const createInquiry = async (name = 'ကိုစိမ်း') => {
    const r = await request(port, '/api/public/inquiries', {
      method: 'POST', body: { name, phone: '09123456789', email: 'test@example.com', message: 'စမ်းသပ် မေးမြန်းချက်' },
    });
    assert.equal(r.status, 201);
    return r.body.inquiry.id;
  };

  it('assignees — active user စာရင်း · staff → 403', async () => {
    const forbidden = await request(port, '/api/admin/inquiries/assignees', { cookie: staff, csrfCookie: staffCsrf, csrfHeader: staffCsrf });
    assert.equal(forbidden.status, 403);

    const r = await request(port, '/api/admin/inquiries/assignees', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body.items) && r.body.items.length >= 2);
    for (const u of r.body.items) {
      assert.ok(u.id && u.username);
      assert.equal(u.active, undefined); // select columns သာ (password မပါ)
    }
  });

  it('assign — တာဝန်ခံ သတ်မှတ် → စာရင်းတွင် assigned_name ပေါ်', async () => {
    const id = await createInquiry('မခင်');
    const list = await request(port, '/api/admin/inquiries/assignees', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    const adminUser = list.body.items.find((u) => u.username === 'admin');
    assert.ok(adminUser);

    const r = await request(port, `/api/admin/inquiries/${id}/assign`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { assigned_to: adminUser.id },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.inquiry.assigned_to, adminUser.id);

    const list2 = await request(port, '/api/admin/inquiries', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    const row = list2.body.items.find((i) => i.id === id);
    assert.ok(row);
    assert.equal(row.assigned_to, adminUser.id);
    assert.ok(row.assigned_name); // JOIN မှ နာမည်
  });

  it('assigned_to=unassigned filter + ရုပ်သိမ်း (null)', async () => {
    const id = await createInquiry('မကို');
    // မခွဲရသေး စာရင်းတွင် ပါ
    const un1 = await request(port, '/api/admin/inquiries?assigned_to=unassigned', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.equal(un1.status, 200);
    assert.ok(un1.body.items.some((i) => i.id === id));

    // ခွဲပြီးလျှင် unassigned စာရင်းမှ ပျောက်
    const list = await request(port, '/api/admin/inquiries/assignees', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    const adminUser = list.body.items.find((u) => u.username === 'admin');
    await request(port, `/api/admin/inquiries/${id}/assign`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assigned_to: adminUser.id },
    });
    const un2 = await request(port, '/api/admin/inquiries?assigned_to=unassigned', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.ok(!un2.body.items.some((i) => i.id === id));

    // ရုပ်သိမ်း (null) → ပြန်ပါလာ
    await request(port, `/api/admin/inquiries/${id}/assign`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assigned_to: null },
    });
    const un3 = await request(port, '/api/admin/inquiries?assigned_to=unassigned', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.ok(un3.body.items.some((i) => i.id === id));
  });

  it('assigned_to မမှန် — user မရှိ → 400', async () => {
    const id = await createInquiry('မအေး');
    const r = await request(port, `/api/admin/inquiries/${id}/assign`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assigned_to: 999999 },
    });
    assert.equal(r.status, 400);
  });

  it('assigned-to-me — ကိုယ့်ထံ ခွဲထားသည့် (status=new) သာ · assigned_at ပါ · အခြားသူ့ဟာ မပါ', async () => {
    const list = await request(port, '/api/admin/inquiries/assignees', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    const adminUser = list.body.items.find((u) => u.username === 'admin');
    const a = await createInquiry('မလှ'), b = await createInquiry('မရီ');
    // a → admin · b → Ma Zin (တခြားသူ) — စစ်ရန် လွယ်စေရန် admin user id နှင့် မတူသည့် user တစ်ဦး
    await request(port, `/api/admin/inquiries/${a}/assign`, { method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assigned_to: adminUser.id } });
    const other = list.body.items.find((u) => u.username !== 'admin');
    await request(port, `/api/admin/inquiries/${b}/assign`, { method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assigned_to: other.id } });

    const mine = await request(port, '/api/admin/inquiries/assigned-to-me', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.equal(mine.status, 200);
    const ids = mine.body.items.map((i) => i.id);
    assert.ok(ids.includes(a));
    assert.ok(!ids.includes(b)); // တခြားသူ့ထံ ခွဲထားသည် — မပါရ
    const mineA = mine.body.items.find((i) => i.id === a);
    assert.ok(mineA.assigned_at); // 🔔 အသိပေးချက် အစီအစဉ်ကွက်
    assert.equal(mineA.status, 'new');

    // status ပြောင်းလျှင် (contacted) — စာရင်းမှ ပျောက် (အသိပေးစရာ မကျန်)
    await request(port, `/api/admin/inquiries/${a}`, { method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { status: 'contacted' } });
    const mine2 = await request(port, '/api/admin/inquiries/assigned-to-me', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.ok(!mine2.body.items.some((i) => i.id === a));
  });

  // ============================================================
  //  028 — 🧑‍💼 ခွဲပေးသူ (assigned_by) + ✅ လက်ခံပြီး (accepted_at)
  // ============================================================
  const adminUserOf = async () => {
    const l = await request(port, '/api/admin/inquiries/assignees', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    return { me: l.body.items.find((u) => u.username === 'admin'), other: l.body.items.find((u) => u.username !== 'admin') };
  };

  it('assigned_by — ခွဲပေးလိုက်သူ ကို မှတ်သည် · ရုပ်သိမ်းလျှင် ရှင်းသည်', async () => {
    const { me } = await adminUserOf();
    const id = await createInquiry('မသီတာ');
    const r = await request(port, `/api/admin/inquiries/${id}/assign`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assigned_to: me.id },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.inquiry.assigned_by, me.id, 'ခွဲပေးလိုက်သူ = လုပ်ဆောင်သူ (admin)');
    assert.ok(r.body.inquiry.assigned_at);
    assert.equal(r.body.inquiry.accepted_at, null, 'ခွဲချင်း လက်ခံပြီး မဖြစ်ရသေး');

    // စာရင်း/detail တွင် assigned_by_name ပါလာသည် (UI တွင် “ခွဲပေးသူ” ဖြင့် ပြရန်)
    const list = await request(port, '/api/admin/inquiries', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    const row = list.body.items.find((i) => i.id === id);
    assert.ok(row.assigned_by_name);
    const detail = await request(port, `/api/admin/inquiries/${id}`, { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.ok(detail.body.inquiry.assigned_by_name);

    // ရုပ်သိမ်း → assigned_by/accepted_at ရှင်း
    const off = await request(port, `/api/admin/inquiries/${id}/assign`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assigned_to: null },
    });
    assert.equal(off.body.inquiry.assigned_by, null);
    assert.equal(off.body.inquiry.accepted_at, null);
  });

  it('accept — တာဝန်ခံ ကိုယ်တိုင် လက်ခံနိုင်သည် (idempotent) · မခွဲရသေး → 400 · အခြားသူ → 403', async () => {
    const { me, other } = await adminUserOf();
    const id = await createInquiry('မောင်မောင်');

    // မခွဲရသေး → လက်ခံလို့ မရ
    const none = await request(port, `/api/admin/inquiries/${id}/accept`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(none.status, 400);

    // တာဝန်ခံ (admin) ကိုယ်တိုင် လက်ခံ
    await request(port, `/api/admin/inquiries/${id}/assign`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assigned_to: me.id },
    });
    const ok = await request(port, `/api/admin/inquiries/${id}/accept`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.inquiry.accepted_at);
    const first = ok.body.inquiry.accepted_at;

    // ထပ်ခေါ်လျှင် ပထမဆုံး လက်ခံချိန် အတိုင်း (နှစ်ချက် နှိပ်ရင် အချိန် မလွင့်ရ)
    const again = await request(port, `/api/admin/inquiries/${id}/accept`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(again.status, 200);
    assert.equal(again.body.inquiry.accepted_at, first);

    // ပြန်ခွဲ (အခြားသူ) → accepted_at ရှင်း — တာဝန်ခံ အသစ်က ကိုယ်တိုင် အတည်ပြုရမည်
    const other2 = await createInquiry('မနွယ်');
    await request(port, `/api/admin/inquiries/${other2}/assign`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assigned_to: other.id },
    });
    const foreign = await request(port, `/api/admin/inquiries/${other2}/accept`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(foreign.status, 403, 'အခြားသူ့ထံ ခွဲထားသည့် တာဝန်ကို လက်ခံကြောင်း အတည်ပြုလို့ မရ');
    assert.equal(foreign.body.inquiry, undefined);

    // အခြားအချက်တစ်ခုအနေဖြင့် — accept သည် status ကို မပြောင်းရ
    const d = await request(port, `/api/admin/inquiries/${id}`, { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.equal(d.body.inquiry.status, 'new');
  });

  it('assigned-to-me — ခွဲပေးသူ အမည် နှင့် လက်ခံချိန် ပါ · မလက်ခံရသေး အရင်လာ (⏳ ဦးစား)', async () => {
    const { me } = await adminUserOf();
    const a = await createInquiry('မလှ');
    const b = await createInquiry('ဒေါ်ရီ');
    for (const id of [a, b]) {
      await request(port, `/api/admin/inquiries/${id}/assign`, {
        method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assigned_to: me.id },
      });
    }
    // နောက်ဆုံး ခွဲခဲ့သည့် (b) ကို လက်ခံ
    await request(port, `/api/admin/inquiries/${b}/accept`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });

    const mine = await request(port, '/api/admin/inquiries/assigned-to-me', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.equal(mine.status, 200);
    const ia = mine.body.items.findIndex((i) => i.id === a);
    const ib = mine.body.items.findIndex((i) => i.id === b);
    assert.ok(ia >= 0 && ib >= 0);
    assert.ok(ia < ib, 'မလက်ခံရသေး (⏳) သည် လက်ခံပြီး (✅) အထက် ဦးစားရမည်');
    const rowB = mine.body.items[ib];
    assert.ok(rowB.accepted_at);
    assert.ok(rowB.assigned_by_name, 'bell တွင် “ခွဲပေးသူ” ပြရန် အမည် ပါရမည်');
    assert.equal(mine.body.items[ia].accepted_at, null);
  });

  it('staff — assign ခွင့် မရှိ → 403', async () => {
    const id = await createInquiry('မစု');
    const r = await request(port, `/api/admin/inquiries/${id}/assign`, {
      method: 'PATCH', cookie: staff, csrfCookie: staffCsrf, csrfHeader: staffCsrf, body: { assigned_to: null },
    });
    assert.equal(r.status, 403);
  });
});
