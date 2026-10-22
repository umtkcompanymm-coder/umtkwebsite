// ============================================================
//  🕘 History grouping — property save sessions + user activity summaries
// ------------------------------------------------------------
//  အသုံးပြုသူ တောင်းဆိုချက် —
//   ① အိမ်ခြံမြေ တစ်ခုကို အကြိမ်များစွာ ပြင်ထားလျှင် **field တစ်ခုချင်း row** များ မ ပြရ —
//      တစ်ကြိမ် သိမ်းလိုက်မှု = row တစ်ခု၊ click လုပ်မှ old → new အသေးစိတ် ပြရ။
//   ② User တစ်ဦး၏ လုပ်ဆောင်ချက်များလည်း **action တစ်ခုချင်း row** မ ဟုတ်ဘဲ
//      user တစ်ဦး = row တစ်ခု၊ click လုပ်မှ အသေးစိတ် ပြရ။
//   ③ ရက်/လ/နှစ် အလိုက် အကျဉ်းချုပ် Print out ရရန် summary endpoints။
//
//  ဤ test က **တကယ့် API + test DB** ဖြင့် စစ်သည် (SQL grouping ကို အလွတ် မ ယုံရ)။
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request, testDbUrl,
} from './helpers.js';

let port, admin, adminCsrf, propId;

const api = (path, opts = {}) => request(port, path, {
  ...opts, cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
});

async function dbQuery(text, params) {
  const db = new pg.Client({ connectionString: testDbUrl() });
  await db.connect();
  try {
    const r = await db.query(text, params);
    return r.rows;
  } finally { await db.end(); }
}

describe('🕘 History grouping — save session · user activity · summary', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const a = await login(port, 'admin', 'admin123');
    admin = a.cookie; adminCsrf = a.csrf;

    const created = await api('/api/properties', {
      method: 'POST',
      body: {
        title: 'History grouping test', type: 'land', status: 'available', purpose: 'sale',
        region: 'ရန်ကုန်', township: 'ဗဟန်း', price: 1000, currency: 'MMK',
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    propId = created.body.property.id;

    // ၃ ကြိမ် သိမ်းထားသည် — ပထမ ၅ ကွက် · ဒုတိယ ၁ ကွက် (တစ်နေ့တည်း) · တတိယ ၂ ကွက် (နောက်တစ်နေ့)
    // recordPropertyChanges က multi-row INSERT တစ်ချက်ဖြင့် ထည့်သဖြင့် changed_at တူညီသည်
    const insert = `INSERT INTO property_history
      (property_id, field, old_value, new_value, changed_by, username, changed_at)
      VALUES ($1, $2, $3::jsonb, $4::jsonb, NULL, $5, $6)`;
    const rows = [
      ['title', '"Old"', '"New"', 'admin', '2026-10-01 10:00:00+06:30'],
      ['price', '"1000"', '"2000"', 'admin', '2026-10-01 10:00:00+06:30'],
      ['description', '""', '"desc"', 'admin', '2026-10-01 10:00:00+06:30'],
      ['floors', 'null', '2', 'admin', '2026-10-01 10:00:00+06:30'],
      ['bedrooms', 'null', '3', 'admin', '2026-10-01 10:00:00+06:30'],
      ['rent_price', 'null', '500', 'admin', '2026-10-01 11:30:00+06:30'],
      ['status', '"available"', '"sold"', 'admin', '2026-10-02 09:00:00+06:30'],
      ['purpose', '"sale"', '"both"', 'admin', '2026-10-02 09:00:00+06:30'],
    ];
    for (const [field, o, n, user, at] of rows) {
      await dbQuery(insert, [propId, field, o, n, user, at]);
    }

    // လုပ်ဆောင်ချက်များ — user ၂ ဦး × ရက် ကွဲပြားစွာ
    const al = `INSERT INTO activity_logs (user_id, username, action, entity_type, created_at)
                VALUES (NULL, $1, $2, $3, $4)`;
    const acts = [
      ['histuser', 'login', 'user', '2026-10-01 08:00:00+06:30'],
      ['histuser', 'login', 'user', '2026-10-01 09:00:00+06:30'],
      ['histuser', 'update_property', 'property', '2026-10-02 10:00:00+06:30'],
      ['otheruser', 'login', 'user', '2026-10-02 11:00:00+06:30'],
    ];
    for (const [u, action, entity, at] of acts) {
      await dbQuery(al, [u, action, entity, at]);
    }
  });

  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  it('① အိမ်ခြံမြေ — field တစ်ခုချင်း မ ဟုတ်ဘဲ တစ်ကြိမ် သိမ်း = row တစ်ခု (group=session)', async () => {
    const r = await api(`/api/admin/property-history?group=session&property_id=${propId}&per_page=50`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.total, 3, 'သိမ်းခဲ့သည့် အကွက် ၈ ခုကို session ၃ ခုအဖြစ် စုရမည်');
    assert.equal(r.body.items.length, 3);
    // အသစ်ဆုံး အရင် — ၂ ကွက်
    assert.equal(r.body.items[0].field_count, 2);
    assert.deepEqual(r.body.items[0].changes.map((c) => c.field).sort(), ['purpose', 'status']);
    // ဒုတိယ session — ၅ ကွက်၊ old → new ပါ
    const five = r.body.items.find((x) => x.field_count === 5);
    assert.ok(five, '၅ ကွက် session ရှိရမည်');
    const price = five.changes.find((c) => c.field === 'price');
    assert.equal(price.old_value, '1000');
    assert.equal(price.new_value, '2000');
    assert.equal(five.username, 'admin');
  });

  it('② ရက်/လ/နှစ် အလိုက် အိမ်ခြံမြေ အကျဉ်းချုပ် (summary)', async () => {
    const day = await api(`/api/admin/property-history/summary?property_id=${propId}&granularity=day`);
    assert.equal(day.status, 200, JSON.stringify(day.body));
    const d1 = day.body.rows.find((x) => x.period === '2026-10-01');
    assert.equal(d1.sessions, 2, '2026-10-01 တွင် session ၂ ခု');
    assert.equal(d1.fields, 6, '2026-10-01 တွင် ကွက် ၆ ခု');
    const d2 = day.body.rows.find((x) => x.period === '2026-10-02');
    assert.equal(d2.sessions, 1);
    assert.equal(d2.fields, 2);

    const month = await api(`/api/admin/property-history/summary?property_id=${propId}&granularity=month`);
    assert.equal(month.body.rows[0].period, '2026-10');
    assert.equal(month.body.rows[0].sessions, 3);
    assert.equal(month.body.rows[0].fields, 8);
  });

  it('③ User လုပ်ဆောင်ချက် — user တစ်ဦး = row တစ်ခု (group=user)', async () => {
    const r = await api('/api/admin/activity?group=user&per_page=100');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const u = r.body.items.find((x) => x.username === 'histuser');
    const o = r.body.items.find((x) => x.username === 'otheruser');
    assert.ok(u && o, 'user ၂ ဦး ပါရမည်');
    assert.equal(u.total, 3);
    assert.equal(o.total, 1);
    assert.equal(u.breakdown.login, 2);
    assert.equal(u.breakdown.update_property, 1);
    // action တစ်ခုချင်း row မ ဟုတ်
    assert.equal(r.body.items.filter((x) => x.username === 'histuser').length, 1);
  });

  it('④ User Details — ထို user ၏ လုပ်ဆောင်ချက်များ (username filter)', async () => {
    const r = await api('/api/admin/activity?username=histuser&per_page=50');
    assert.equal(r.status, 200);
    assert.equal(r.body.total, 3);
    assert.ok(r.body.items.every((x) => x.username === 'histuser'));
  });

  it('⑤ ရက်/လ/နှစ် အလိုက် User အကျဉ်းချုပ် (summary)', async () => {
    const day = await api('/api/admin/activity/summary?username=histuser&granularity=day');
    assert.equal(day.status, 200, JSON.stringify(day.body));
    assert.equal(day.body.username, 'histuser');
    const d1 = day.body.rows.find((x) => x.period === '2026-10-01');
    assert.equal(d1.total, 2);
    assert.equal(d1.actions.login, 2);

    const month = await api('/api/admin/activity/summary?username=histuser&granularity=month');
    assert.equal(month.body.rows.length, 1);
    assert.equal(month.body.rows[0].period, '2026-10');
    assert.equal(month.body.rows[0].total, 3);

    const year = await api('/api/admin/activity/summary?username=histuser&granularity=year');
    assert.equal(year.body.rows[0].period, '2026');
    assert.equal(year.body.rows[0].total, 3);
  });

  // 🗓️ အသုံးပြုသူ ပြန်လည် ရှင်းလင်းချက် — "ရက်/လ/နှစ်" မဟုတ်ဘဲ **ဘယ်ရက်ကနေ ဘယ်ရက်အထိ**
  // (from → to) ကို summary · list နှစ်ခုလုံး တူညီစွာ စစ်သည် — မြန်မာစံတော်ချိန် ဖြင့်
  it('⑥ ရက်စွဲ အပိုင်းအခြား (from → to) အတွင်းသာ စုသည်', async () => {
    const sum = await api(`/api/admin/property-history/summary?property_id=${propId}&granularity=day&from=2026-10-02&to=2026-10-02`);
    assert.equal(sum.status, 200, JSON.stringify(sum.body));
    assert.deepEqual(sum.body.rows.map((r) => r.period), ['2026-10-02']);
    assert.equal(sum.body.rows[0].sessions, 1);

    const list = await api(`/api/admin/property-history?group=session&property_id=${propId}&from=2026-10-01&to=2026-10-01`);
    assert.equal(list.body.total, 2, '၂၀၂၆-၁၀-၀၁ တွင် session ၂ ခု သာ ပါရမည်');
    assert.equal(list.body.items.length, 2);

    const act = await api('/api/admin/activity?username=histuser&from=2026-10-02&to=2026-10-02');
    assert.equal(act.status, 200);
    assert.equal(act.body.total, 1);

    const actSum = await api('/api/admin/activity/summary?username=histuser&granularity=day&from=2026-10-01&to=2026-10-01');
    assert.deepEqual(actSum.body.rows.map((r) => r.period), ['2026-10-01']);
    assert.equal(actSum.body.rows[0].total, 2);
  });
});
