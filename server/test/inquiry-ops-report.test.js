// ============================================================
//  📊 /api/admin/inquiries/report — မေးမြန်းချက် Ops အစီရင်ခံစာ
// ------------------------------------------------------------
//  စစ်သည့် အချက်များ —
//   · volume / status / ခွဲဝေမှု အခြေအနေ (assigned = accepted + pending_accept) ကို မှန်ကန်စွာ ရေတွက်ခြင်း
//   · လမ်းကြောင်း (Company / Agent) အလိုက် စုစည်းမှု + reply အချက်အလက် ပါဝင်ခြင်း
//   · ဝန်ထမ်း တစ်ဦးချင်း — ခွဲခံရ · လက်ခံ · ⏳ · လက်ခံနှုန်း · ပျမ်းမျှ လက်ခံချိန်
//   · from/to ကာလ စစ်ထုတ်မှု (မမှန်သော ရက်စွဲ → စစ်ထုတ်ခြင်း မလုပ်)
//   · ခွင့်ပြုချက် မရှိသူ (staff) → 403
//
//  ⚠️ reply များကို ဤ test တွင် မဖန်တီးပါ (SMTP/SMS config လိုသည်) — ထို့ကြောင့်
//     replied = 0 · avg_first_reply_min = null ဖြစ်ကြောင်းသာ စစ်သည် (ကွက်လပ် ဖြစ်နေခြင်းကို ဖမ်းရန်)။
//  ⚠️ agent-routed inquiry ဖန်တီးရန် paid agent + သူ့ပိုင်ဆိုင်သော စာရင်း လိုသဖြင့် ဤ test တွင်
//     company channel ကိုသာ စစ်သည် (SQL တစ်ခုတည်း — GROUP BY i.routed_to ဖြစ်သည်)။
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request, testDbUrl,
} from './helpers.js';

let port, admin, adminCsrf, staff, staffCsrf, adminId;

const iso = (d) => d.toISOString().slice(0, 10);
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return iso(d); };

describe('📊 /api/admin/inquiries/report — Ops အစီရင်ခံစာ', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const [a, s] = await Promise.all([
      login(port, 'admin', 'admin123'),
      login(port, 'staff', 'staff123'),
    ]);
    admin = a.cookie; adminCsrf = a.csrf;
    staff = s.cookie; staffCsrf = s.csrf;

    const list = await request(port, '/api/admin/inquiries/assignees', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    adminId = list.body.items.find((u) => u.username === 'admin').id;

    // မေးမြန်းချက် ၃ ခု — (က) ခွဲပြီး လက်ခံပြီး · (ခ) ခွဲပြီး ⏳ မလက်ခံရသေး · (ဂ) မခွဲရသေး
    const create = async (name) => {
      const r = await request(port, '/api/public/inquiries', {
        method: 'POST', body: { name, phone: '09123450001', email: 'ops@example.com', message: 'Ops report စမ်းသပ်' },
      });
      assert.equal(r.status, 201);
      return r.body.inquiry.id;
    };
    const accepted = await create('လက်ခံပြီး ဖောက်သည်');
    const pending = await create('မလက်ခံရသေး ဖောက်သည်');
    await create('မခွဲရသေး ဖောက်သည်');
    for (const id of [accepted, pending]) {
      const r = await request(port, `/api/admin/inquiries/${id}/assign`, {
        method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { assigned_to: adminId },
      });
      assert.equal(r.status, 200);
    }
    const acc = await request(port, `/api/admin/inquiries/${accepted}/accept`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(acc.status, 200);
  });
  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  it('staff — အစီရင်ခံစာ ကြည့်ခွင့် မရှိ → 403', async () => {
    const r = await request(port, '/api/admin/inquiries/report', { cookie: staff, csrfCookie: staffCsrf, csrfHeader: staffCsrf });
    assert.equal(r.status, 403);
  });

  it('volume · status · ခွဲဝေမှု အခြေအနေ — ကိုက်ညီစွာ ရေတွက်သည်', async () => {
    const r = await request(port, '/api/admin/inquiries/report', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.equal(r.status, 200);
    const s = r.body.summary;
    assert.ok(s.total >= 3, `total >= 3 ရမည် — ရသည် ${s.total}`);
    assert.equal(s.company + s.agent, s.total, 'လမ်းကြောင်း ၂ ခု ပေါင်းသည် total နှင့် တူရမည်');
    assert.equal(s.company, s.total, 'property_id မပါသော မေးမြန်းချက်များ → company လမ်းကြောင်း');
    assert.equal(s.assigned, s.accepted + s.pending_accept, 'ခွဲပြီး = လက်ခံပြီး + ⏳ မလက်ခံရသေး');
    assert.ok(s.accepted >= 1);
    assert.ok(s.pending_accept >= 1);
    assert.ok(s.unassigned >= 1);
    assert.ok(s.backlog >= 1, 'backlog = မခွဲရသေး + အသစ်');
    assert.ok(Number.isFinite(s.avg_accept_min) && s.avg_accept_min >= 0, 'လက်ခံချိန် (မိနစ်) ကိန်း ရမည်');
    // reply များ မရှိသေးသဖြင့် — 0 / null (ကွက်လပ် ဖြစ်နေလျှင် UI တွင် မထင်ရ)
    assert.equal(s.replied, 0);
    assert.equal(s.avg_first_reply_min, null);
  });

  it('လမ်းကြောင်း (Company / Agent) အလိုက် စုစည်းမှု — reply အချက်အလက် ပါသည်', async () => {
    const r = await request(port, '/api/admin/inquiries/report', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    const ch = r.body.channels;
    assert.ok(Array.isArray(ch) && ch.length >= 1);
    const company = ch.find((c) => c.routed_to === 'company');
    assert.ok(company, 'company channel ရှိရမည်');
    for (const k of ['total', 'new', 'contacted', 'closed', 'assigned', 'accepted', 'pending_accept', 'replied']) {
      assert.equal(typeof company[k], 'number', `channels[].${k} သည် ကိန်း ဖြစ်ရမည်`);
    }
    assert.equal(company.total, r.body.summary.total);
    assert.equal(company.assigned, company.accepted + company.pending_accept);
    assert.equal(company.avg_first_reply_min, null);
    assert.equal(company.avg_accept_min !== undefined, true);
  });

  it('ဝန်ထမ်း တစ်ဦးချင်း — ခွဲခံရ · လက်ခံ · ⏳ · လက်ခံနှုန်း · ပျမ်းမျှ လက်ခံချိန်', async () => {
    const r = await request(port, '/api/admin/inquiries/report', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    const me = r.body.staff.find((u) => u.user_id === adminId);
    assert.ok(me, 'admin သည် assignee စာရင်းတွင် ပါရမည်');
    assert.equal(me.name, 'Admin User');
    assert.ok(me.assigned >= 2);
    assert.equal(me.assigned, me.accepted + me.pending_accept);
    assert.ok(me.accepted >= 1 && me.pending_accept >= 1);
    assert.equal(me.accept_rate, Math.round((me.accepted / me.assigned) * 100), 'လက်ခံနှုန်း = accepted/assigned %');
    assert.ok(Number.isFinite(me.avg_accept_min));
    assert.equal(me.replies, 0);
    assert.equal(me.avg_first_reply_min, null);
    // ခွဲဝေမှု မရှိသော ဝန်ထမ်းများ စာရင်းထဲ မပါရ (ဗလာ တန်း မလိုသည်)
    assert.ok(!r.body.staff.some((u) => u.assigned === 0));
  });

  it('ရက် အလိုက် volume — ယနေ့ မေးမြန်းချက်များ ပါသည်', async () => {
    // timezone drift ကာကွယ် — test က လည်း timezone မတူသည့် ကွန်ပျူတာတွင် လည်းနိုင်ရန်
    // မေးမြန်းချက် created_at ကို server-local ယနေ့ 09:00 သို့ ပြန်ချိန် (server timezone = process.env.TZ)
    // (`iso(new Date())` သည် UTC ရက်စွဲ ဖြစ်နိုင်၍ server ၏ ::date နှင့် ကွဲပြားနိုင်သည်)
    const db = new pg.Client({ connectionString: testDbUrl() });
    await db.connect();
    await db.query("UPDATE inquiries SET created_at = (now() AT TIME ZONE 'utc')::date + time '09:00'");
    await db.end();
    const r = await request(port, '/api/admin/inquiries/report', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.ok(Array.isArray(r.body.daily) && r.body.daily.length >= 1);
    const today = iso(new Date());
    const row = r.body.daily.find((d) => d.d === today);
    assert.ok(row, `ယနေ့ (${today}) တန်း ပါရမည်`);
    assert.ok(row.total >= 3);
    assert.equal(row.company + row.agent, row.total);
    // ရက်စွဲ အစီအစဉ် တက်နေရမည် (chart အတွက်)
    const ds = r.body.daily.map((d) => d.d);
    assert.deepEqual(ds, [...ds].sort());
  });

  it('from/to ကာလ စစ်ထုတ်မှု — အနာဂတ် ရက်စွဲ ပေးလျှင် ဗလာ · မမှန်သော ရက်စွဲ → စစ်ထုတ်ခြင်း မလုပ်', async () => {
    const future = await request(port, `/api/admin/inquiries/report?from=${tomorrow()}`, { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.equal(future.body.summary.total, 0);
    assert.deepEqual(future.body.channels, []);
    assert.deepEqual(future.body.staff, []);
    assert.deepEqual(future.body.daily, []);
    assert.equal(future.body.range.from, tomorrow());

    const all = await request(port, '/api/admin/inquiries/report?from=2000-01-01&to=' + iso(new Date()), { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.ok(all.body.summary.total >= 3);
    assert.equal(all.body.range.to, iso(new Date()));

    // 'abc' ကဲ့သို့ မမှန်သော ရက်စွဲ — SQL error မဖြစ်ရ၊ filter လည်း မလုပ်ရ
    const bad = await request(port, '/api/admin/inquiries/report?from=abc&to=not-a-date', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.equal(bad.status, 200);
    assert.ok(bad.body.summary.total >= 3);
    assert.equal(bad.body.range.from, null);
    assert.equal(bad.body.range.to, null);
  });
});
