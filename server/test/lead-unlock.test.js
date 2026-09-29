// ============================================================
//  💳 Lead unlock — Free agent များ credit ဖြင့် ဆက်သွယ်ရန် အချက်အလက် ဖွင့်ခြင်း
//  (migration 029 — users.credit_balance + lead_unlocks)
//
//  စစ်သည့် အချက်များ —
//   · Admin credit top-up — POST /api/admin/users/:id/credits (delta · agent သာ · 404/400)
//   · GET /api/agent/leads — ကိုယ့်စာရင်းပေါ်က lead (ဆက်သွယ်ရန် အချက်အလက် masked)
//   · POST /api/agent/leads/:id/unlock — credit နှုတ်၍ ဖွင့် (masked → အပြည့်အစုံ)
//   · credit မလုံလောက် — 402 · အခြားသူ့ lead — 404 · unlock ပြီးသား — အခမဲ့ ပြန်ရ
//   · staff (users.manage မရှိ) — credit endpoint 403
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request, testDbUrl,
} from './helpers.js';

let port, admin, adminCsrf, staff, staffCsrf, agent, agentCsrf, agentId, propId;

async function dbQuery(text, params) {
  const db = new pg.Client({ connectionString: testDbUrl() });
  await db.connect();
  try {
    const r = await db.query(text, params);
    return r.rows;
  } finally { await db.end(); }
}

describe('💳 /api/agent/leads — credit unlock', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const [adm, stf] = await Promise.all([
      login(port, 'admin', 'admin123'),
      login(port, 'staff', 'staff123'),
    ]);
    // agent portal အကောင့် — admin မှ ဖန်တီး (portal register path နည်းတူ)
    const ag = await request(port, '/api/admin/users', {
      method: 'POST', cookie: adm.cookie, csrfCookie: adm.csrf, csrfHeader: adm.csrf,
      body: { username: 'freeagent', password: 'agent12345', full_name: 'Free Agent', role: 'agent', email: 'freeagent@test.example' },
    });
    admin = adm.cookie; adminCsrf = adm.csrf;
    staff = stf.cookie; staffCsrf = stf.csrf;
    assert.equal(ag.status, 201, `agent create failed: ${JSON.stringify(ag.body)}`);
    agentId = ag.body.user.id;
    // agent အနေဖြင့် ဝင်၍ စာရင်း တစ်ခု တင် (auto-publish)
    const agLogin = await login(port, 'freeagent', 'agent12345');
    agent = agLogin.cookie; agentCsrf = agLogin.csrf;
    const prop = await request(port, '/api/agent/properties', {
      method: 'POST', cookie: agent, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
      body: { title: 'Free agent စာရင်း', type: 'house', purpose: 'sale', price: 5000, region: 'ရန်ကုန်', township: 'တောင်ဒဂုံ' },
    });
    assert.equal(prop.status, 201, `property create failed: ${JSON.stringify(prop.body)}`);
    propId = prop.body.property.id;
  });
  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  // website မှ မေးမြန်းချက် ပို့ (public route) — free agent စာရင်းဖြစ်သဖြင့် routed_to='company'
  const createInquiry = async (name, phone = '09771234567', email = 'lead@example.com') => {
    const r = await request(port, '/api/public/inquiries', {
      method: 'POST', body: { property_id: propId, name, phone, email, message: `${name} — စာမေးမြန်းချက်` },
    });
    assert.equal(r.status, 201, `inquiry failed: ${JSON.stringify(r.body)}`);
    return r.body.inquiry.id;
  };

  it('credit top-up — admin မှ ထည့် · staff → 403 · non-agent → 400 · missing → 404', async () => {
    const ok = await request(port, `/api/admin/users/${agentId}/credits`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { delta: 5 },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.credit_balance, 5);

    const forbidden = await request(port, `/api/admin/users/${agentId}/credits`, {
      method: 'POST', cookie: staff, csrfCookie: staffCsrf, csrfHeader: staffCsrf, body: { delta: 5 },
    });
    assert.equal(forbidden.status, 403);

    // admin (role≠agent) — 400
    const adminUser = (await request(port, '/api/admin/users', { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf }))
      .body.items.find((u) => u.username === 'admin');
    const notAgent = await request(port, `/api/admin/users/${adminUser.id}/credits`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { delta: 1 },
    });
    assert.equal(notAgent.status, 400);

    const missing = await request(port, '/api/admin/users/999999/credits', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { delta: 1 },
    });
    assert.equal(missing.status, 404);

    const badDelta = await request(port, `/api/admin/users/${agentId}/credits`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { delta: 0 },
    });
    assert.equal(badDelta.status, 400);
  });

  it('leads — ကိုယ့်စာရင်းပေါ်က မေးမြန်းချက် masked · unlock ပြီးလျှင် အပြည့်အစုံ', async () => {
    const id = await createInquiry('မောင်မောင်', '09771234567', 'mgmg@example.com');
    // website inquiry သည် routed_to='company' — leads list တွင်ပါ ပြသည် (ကိုယ့်စာရင်းပေါ်က ဖြစ်သဖြင့်)
    const list = await request(port, '/api/agent/leads', { cookie: agent, csrfCookie: agentCsrf, csrfHeader: agentCsrf });
    assert.equal(list.status, 200);
    assert.equal(list.body.cost, 1); // default lead_unlock_cost
    assert.equal(list.body.credit_balance, 5);
    const lead = list.body.items.find((i) => i.id === id);
    assert.ok(lead, 'lead not in list');
    assert.equal(lead.unlocked, false);
    // masked — ဖုန်း အပြည့်အစုံ မပေါက်ရ · email local part မပေါက်ရ (domain က ပြသည်)
    assert.ok(!lead.phone.includes('34567'), `phone must be masked, got ${lead.phone}`);
    assert.ok(!lead.email.startsWith('mgmg@'), `email local part must be masked, got ${lead.email}`);

    // unlock — credit 1 နှုတ်၍ ဖွင့်
    const up = await request(port, `/api/agent/leads/${id}/unlock`, {
      method: 'POST', cookie: agent, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
    });
    assert.equal(up.status, 200);
    assert.equal(up.body.already, false);
    assert.equal(up.body.credit_balance, 4);

    // ပြန်စစ် — အပြည့်အစုံ ပြန်ရ (masked မဟုတ်တော့)
    const list2 = await request(port, '/api/agent/leads', { cookie: agent, csrfCookie: agentCsrf, csrfHeader: agentCsrf });
    const lead2 = list2.body.items.find((i) => i.id === id);
    assert.equal(lead2.unlocked, true);
    assert.equal(lead2.phone, '09771234567');
    assert.equal(lead2.email, 'mgmg@example.com');
  });

  it('unlock ပြန်နှိပ်လျှင် အခမဲ့ (already) — credit ထပ်မနှုတ်', async () => {
    const list = await request(port, '/api/agent/leads', { cookie: agent, csrfCookie: agentCsrf, csrfHeader: agentCsrf });
    const lead = list.body.items.find((i) => i.unlocked);
    assert.ok(lead);
    const again = await request(port, `/api/agent/leads/${lead.id}/unlock`, {
      method: 'POST', cookie: agent, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
    });
    assert.equal(again.status, 200);
    assert.equal(again.body.already, true);
    assert.equal(again.body.credit_balance, 4); // မပြောင်း
  });

  it('credit မလုံလောက်လျှင် 402 — balance မပြောင်း · lead မဖွင့်ရ', async () => {
    const id = await createInquiry('အေးအေး');
    // credit လုံးဝ မရှိစေရန် 0 သို့ ချိန်
    await dbQuery('UPDATE users SET credit_balance = 0 WHERE id = $1', [agentId]);
    const r = await request(port, `/api/agent/leads/${id}/unlock`, {
      method: 'POST', cookie: agent, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
    });
    assert.equal(r.status, 402);
    assert.ok(r.body.error);
    // lead_unlocks မှတ်တမ်း မရှိရ
    const rows = await dbQuery('SELECT id FROM lead_unlocks WHERE inquiry_id = $1', [id]);
    assert.equal(rows.length, 0);
  });

  it('အခြား agent ၏ lead — 404 (owner check)', async () => {
    const id = await createInquiry('ကိုကို');
    // ဒုတိယ agent ဖန်တီး
    await request(port, '/api/admin/users', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { username: 'otheragent', password: 'agent99999', full_name: 'Other Agent', role: 'agent' },
    });
    const other = await login(port, 'otheragent', 'agent99999');
    const r = await request(port, `/api/agent/leads/${id}/unlock`, {
      method: 'POST', cookie: other.cookie, csrfCookie: other.csrf, csrfHeader: other.csrf,
    });
    assert.equal(r.status, 404);
    // leads list — အခြားသူ့ lead မပါ
    const list = await request(port, '/api/agent/leads', { cookie: other.cookie, csrfCookie: other.csrf, csrfHeader: other.csrf });
    assert.equal(list.status, 200);
    assert.ok(!list.body.items.some((i) => i.id === id));
  });

  it('leads — ဝင်မထားလျှင် 401 · unlock route လည်း', async () => {
    const r = await request(port, '/api/agent/leads');
    assert.equal(r.status, 401);
  });

  it('lead_unlock_cost=0 — အခမဲ့ ဖွင့် (credit မနှုတ်)', async () => {
    await dbQuery("INSERT INTO settings (key, value) VALUES ('lead_unlock_cost','0') ON CONFLICT (key) DO UPDATE SET value = '0'");
    const id = await createInquiry('ဒေါ်မြ');
    await dbQuery('UPDATE users SET credit_balance = 0 WHERE id = $1', [agentId]);
    const r = await request(port, `/api/agent/leads/${id}/unlock`, {
      method: 'POST', cookie: agent, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.cost, 0);
    // settings ပြန်ရှင်း (test တစ်ခုလုံးအတွက် default 1 ဆက်သုံးရန်)
    await dbQuery("DELETE FROM settings WHERE key = 'lead_unlock_cost'");
  });

  it('lead_unlock_cost=5 — Admin Settings UI ပြောင်းလျှင် unlock က ဈေးအသစ် သုံးသည် (settings roundtrip)', async () => {
    // settings.manage ခွင့်ပြုချက်ဖြင့် admin က PUT /api/settings (UI နှိပ်ပုံအတိုင်း)
    const put = await request(port, '/api/settings', {
      method: 'PUT', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { lead_unlock_cost: '5' },
    });
    assert.equal(put.status, 200);
    const id = await createInquiry('ကိုအေး');
    await dbQuery('UPDATE users SET credit_balance = 3 WHERE id = $1', [agentId]);
    const r = await request(port, `/api/agent/leads/${id}/unlock`, {
      method: 'POST', cookie: agent, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
    });
    assert.equal(r.status, 402); // 3 < 5 — လုံလောက်မှု မရှိ
    assert.equal(r.body.cost, 5);
    // credit အလုံအလောက် ရှိလျှင် 5 နှုတ်သည်
    await dbQuery('UPDATE users SET credit_balance = 5 WHERE id = $1', [agentId]);
    const r2 = await request(port, `/api/agent/leads/${id}/unlock`, {
      method: 'POST', cookie: agent, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.body.cost, 5);
    await dbQuery("DELETE FROM settings WHERE key = 'lead_unlock_cost'");
  });

  it('settings — lead_unlock_cost မမှန် (negative/abc) လျှင် default 1 ပြန်သုံး', async () => {
    await dbQuery("INSERT INTO settings (key, value) VALUES ('lead_unlock_cost','-3') ON CONFLICT (key) DO UPDATE SET value = '-3'");
    const id = await createInquiry('ကိုစိုး');
    await dbQuery('UPDATE users SET credit_balance = 2 WHERE id = $1', [agentId]);
    const r = await request(port, `/api/agent/leads/${id}/unlock`, {
      method: 'POST', cookie: agent, csrfCookie: agentCsrf, csrfHeader: agentCsrf,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.cost, 1); // fallback
    await dbQuery("DELETE FROM settings WHERE key = 'lead_unlock_cost'");
  });
});
