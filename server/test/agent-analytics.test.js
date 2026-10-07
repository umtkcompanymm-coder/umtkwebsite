// ============================================================
//  📊 GET /api/agent/stats/analytics — ကိုယ့်စာရင်း ဇယားများ (Portal Dashboard)
// ------------------------------------------------------------
//  စစ်သည့် အချက်များ —
//   · views (property_view_log) · inquiries · listings · deals ကို လအလိုက်အလိုက် ပေးမည် ·
//   · 🔐 tenant isolation — **အခြေား agent ၏ စာရင်း/မေးမြန်းချက် မရောက်စေရ** ·
//   · by_status / by_township breakdown ကလည်း ကိုယ်တိုင်းသာ ·
//   · staff/admin (role≠agent) → 403
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request, testDbUrl,
} from './helpers.js';

let port, admin, adminCsrf, agA, agACsrf, agB, agBCsrf, propA, propB;

async function dbQuery(text, params) {
  const db = new pg.Client({ connectionString: testDbUrl() });
  await db.connect();
  try {
    const r = await db.query(text, params);
    return r.rows;
  } finally { await db.end(); }
}

const PERIOD = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

describe('📊 /api/agent/stats/analytics — ကိုယ့်စာရင်း ဇယားများ', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const adm = await login(port, 'admin', 'admin123');
    admin = adm.cookie; adminCsrf = adm.csrf;

    const mkAgent = async (username) => {
      const created = await request(port, '/api/admin/users', {
        method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
        body: { username, password: 'agent12345', full_name: username, role: 'agent', email: `${username}@test.example` },
      });
      assert.equal(created.status, 201, `agent create failed: ${JSON.stringify(created.body)}`);
      const l = await login(port, username, 'agent12345');
      return l;
    };
    const a = await mkAgent('agentalpha');
    const b = await mkAgent('agentbeta');
    agA = a.cookie; agACsrf = a.csrf;
    agB = b.cookie; agBCsrf = b.csrf;

    const mkProp = async (cookie, csrf, title, township) => {
      const p = await request(port, '/api/agent/properties', {
        method: 'POST', cookie, csrfCookie: csrf, csrfHeader: csrf,
        body: { title, type: 'house', purpose: 'sale', price: 5000, region: 'ရန်ကုန်', township },
      });
      assert.equal(p.status, 201, `property create failed: ${JSON.stringify(p.body)}`);
      return p.body.property.id;
    };
    propA = await mkProp(agA, agACsrf, 'Agent A စာရင်း', 'တောင်ဒဂုံ');
    propB = await mkProp(agB, agBCsrf, 'Agent B စာရင်း', 'မြို့လယ်');

    // A ၏ စာရင်းကို view ၂ ကြိမ် · inquiry ၁ ကြိမ် · B ၏ စာရင်းကို view ၉ ကြိမ် · inquiry ၅ ကြိမ်
    for (const [hash, n] of [['a1', 1], ['a2', 1], ['b1', 1], ['b2', 1], ['b3', 1], ['b4', 1], ['b5', 1], ['b6', 1], ['b7', 1], ['b8', 1], ['b9', 1]]) {
      await dbQuery('INSERT INTO property_view_log (property_id, ip_hash) VALUES ($1, $2)', [hash.startsWith('a') ? propA : propB, hash]);
      void n;
    }
    for (let i = 1; i <= 5; i++) {
      await dbQuery('INSERT INTO inquiries (property_id, name, phone, message) VALUES ($1, $2, $3, $4)',
        [propB, `Lead ${i}`, '09770000000', 'msg']);
    }
    const inq = await dbQuery(
      'INSERT INTO inquiries (property_id, name, phone, message) VALUES ($1, $2, $3, $4) RETURNING id',
      [propA, 'Lead A', '09771111111', 'msg'],
    );
    assert.ok(inq[0].id);

    // A ၏ စာရင်းတွင် completed transaction ၁ ခု (လကွက်လက — deals)
    await dbQuery(
      `INSERT INTO transactions (property_id, kind, price, deal_date, status) VALUES ($1, 'sale', 1000000, current_date, 'completed')`,
      [propA],
    );
    // cancelled transaction များ မရောက်သင့်
    await dbQuery(
      `INSERT INTO transactions (property_id, kind, price, deal_date, status) VALUES ($1, 'sale', 1000000, current_date, 'cancelled')`,
      [propA],
    );
    void PERIOD;
  });

  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  it('လအလိုက် rows ပေးမည် (views · inquiries · listings · deals)', async () => {
    const r = await request(port, '/api/agent/stats/analytics', { cookie: agA, csrfCookie: agACsrf, csrfHeader: agACsrf });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body.items), 'items array မဟုတ်');
    assert.equal(r.body.months, 12);

    const nowRow = r.body.items.find((i) => i.period === PERIOD());
    assert.ok(nowRow, `လကွက်လက (${PERIOD()}) row မတွေ့`);
    assert.equal(nowRow.views, 2);
    assert.equal(nowRow.inquiries, 1);
    assert.equal(nowRow.listings, 1);
    assert.equal(nowRow.deals, 1);            // completed တစ်ခုတည်း (cancelled မပါ)
    assert.equal(r.body.totals.views, 2);
  });

  it('🔐 tenant isolation — အခြေား agent ၏ ဒေတာ မရောက်စေရ', async () => {
    const a = await request(port, '/api/agent/stats/analytics', { cookie: agA, csrfCookie: agACsrf, csrfHeader: agACsrf });
    const b = await request(port, '/api/agent/stats/analytics', { cookie: agB, csrfCookie: agBCsrf, csrfHeader: agBCsrf });
    assert.equal(b.body.totals.views, 9);
    assert.equal(b.body.totals.inquiries, 5);
    // A ၏ response တွင် B ၏ စာရင်း township/ဒေတာ မဝင်သင့်
    assert.ok(!JSON.stringify(a.body).includes('မြို့လယ်'), 'A သည် B ၏ township မြင်မနေရ');
    assert.ok(JSON.stringify(b.body).includes('မြို့လယ်'));
  });

  it('by_status / by_township breakdown ကိုယ်တိုင်းသာ', async () => {
    const a = await request(port, '/api/agent/stats/analytics', { cookie: agA, csrfCookie: agACsrf, csrfHeader: agACsrf });
    assert.equal(a.body.by_status.length, 1);
    assert.equal(a.body.by_status[0].status, 'available');
    assert.equal(a.body.by_status[0].n, 1);
    assert.deepEqual(a.body.by_township, [{ label: 'တောင်ဒဂုံ', n: 1 }]);
  });

  it('months ကို ကန့်သတ်နိုင် (clamp ၁–၂၄)', async () => {
    const r = await request(port, '/api/agent/stats/analytics?months=999', { cookie: agA, csrfCookie: agACsrf, csrfHeader: agACsrf });
    assert.equal(r.body.months, 24);
    const small = await request(port, '/api/agent/stats/analytics?months=1', { cookie: agA, csrfCookie: agACsrf, csrfHeader: agACsrf });
    assert.equal(small.body.months, 1);
    assert.equal(small.body.items.length, 1);
  });

  it('staff/admin (role≠agent) → 403', async () => {
    const r = await request(port, '/api/agent/stats/analytics', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    assert.equal(r.status, 403);
  });
});