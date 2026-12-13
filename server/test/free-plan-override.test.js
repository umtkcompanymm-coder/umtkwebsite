// ============================================================
//  🆓 Free Plan Override — paid-mode limit guard
// ------------------------------------------------------------
//  Admin → စနစ် ဆက်တင်များ ရှိ toggle ၄ ခု (`free_plan_*`) သည် **free-plan**
//  အကောင့်များကို ကန့်သတ်ချက် ဖွင့်ပေးသည်။ ၎င်း သက်ရောက်မှုကို
//  `monetization_mode = 'paid'` တွင်သာ မြင်နိုင်သည် (free/trial mode က
//  အားလုံးကို unlimited ပေးပြီးသား)။
//
//  ဤ test က pin လုပ်သည့် အချက်များ —
//   ① toggles OFF → Free plan default (listing အကန့်အသတ်မဲ့ · featured 0 · contact false)
//   ② toggles ON  → Infinity · Infinity · true (free-plan အကောင့်တွင်)
//   ③ ပြန်ပိတ်လျှင် ချက်ချင်း default ပြန်ရ (restart မလို)
//   ④ plan ချိတ်ထားသူ (paid/custom) ကို override က မထိ
//   ⑤ mode = 'free' ဖြစ်နေလျှင် toggle မပါဘဲ unlimited (ယခင် အပြုအမူ မပျက်)
//
//  Run:  cd server && node --test test/free-plan-override.test.js
//  ⚠️ Dedicated test DB (realestate_test_<pid>) — production data untouched.
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request, testDbUrl,
} from './helpers.js';

const AGENT_USER = 'freeovr';
const AGENT_PASS = 'FreeOvr123';
const PAID_USER = 'freeovr_paid';
const PAID_PASS = 'FreeOvrpaid123';

let port;
let admin;
let agent;
let paidAgent;

const setMode = async (mode) => {
  const db = new pg.Client({ connectionString: testDbUrl() });
  await db.connect();
  await db.query(
    `INSERT INTO settings (key, value) VALUES ('monetization_mode', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [mode]
  );
  await db.end();
};

// Admin toggle save — UI က ပို့သည့် ပုံစံအတိုင်း (flat body, '1' / '0')
const saveToggles = (on) => request(port, '/api/settings', {
  method: 'PUT',
  cookie: admin.cookie,
  csrfCookie: admin.csrf,
  csrfHeader: admin.csrf,
  body: {
    free_plan_unlimited_listings: on ? '1' : '0',
    free_plan_direct_contact: on ? '1' : '0',
    free_plan_featured: on ? '1' : '0',
    free_plan_skip_lead_unlock: on ? '1' : '0',
  },
});

const planOf = async (session) => {
  const r = await request(port, '/api/agent/me', { cookie: session.cookie });
  assert.equal(r.status, 200, `agent/me failed: ${JSON.stringify(r.body)}`);
  return r.body.plan;
};

before(async () => {
  await setupTestDb();
  // plan limit များ သက်ရောက်ရန် paid mode (free/trial က unlimited ပေးပြီးသား)
  await setMode('paid');

  port = await startTestServer();
  admin = await login(port, 'admin', 'admin123');
  assert.ok(admin.cookie, 'admin login failed');

  const plans = await request(port, '/api/admin/plans', { cookie: admin.cookie });
  const items = plans.body.items || [];
  const freePlanId = items.find((p) => p.key === 'free')?.id ?? null;
  const paidPlanId = items.find((p) => p.key === 'paid')?.id ?? null;

  const created = await request(port, '/api/admin/users', {
    method: 'POST',
    cookie: admin.cookie, csrfCookie: admin.csrf, csrfHeader: admin.csrf,
    body: {
      username: AGENT_USER, password: AGENT_PASS, role: 'agent',
      email: 'freeovr@example.com', phone: '0991112224',
      plan_id: freePlanId, listing_limit: 999999, featured_limit: 999999,
    },
  });
  assert.equal(created.status, 201, `free agent create failed: ${JSON.stringify(created.body)}`);

  const createdPaid = await request(port, '/api/admin/users', {
    method: 'POST',
    cookie: admin.cookie, csrfCookie: admin.csrf, csrfHeader: admin.csrf,
    body: {
      username: PAID_USER, password: PAID_PASS, role: 'agent',
      email: 'freeovr.paid@example.com', phone: '0991112225',
      plan_id: paidPlanId, listing_limit: 999999, featured_limit: 999999,
    },
  });
  assert.equal(createdPaid.status, 201, `paid agent create failed: ${JSON.stringify(createdPaid.body)}`);

  agent = await login(port, AGENT_USER, AGENT_PASS);
  assert.ok(agent.cookie, `free agent login failed: ${JSON.stringify(agent.body)}`);
  paidAgent = await login(port, PAID_USER, PAID_PASS);
  assert.ok(paidAgent.cookie, `paid agent login failed: ${JSON.stringify(paidAgent.body)}`);
});

after(async () => {
  await stopTestServer();
  await dropTestDb().catch(() => {});
});

describe('🆓 Free Plan Override — paid mode (free-plan account)', () => {
  it('① toggles OFF → Free plan default (listing null · featured 0 · no direct contact)', async () => {
    const saved = await saveToggles(false);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));

    const p = await planOf(agent);
    assert.equal(p.listing_limit, null);
    assert.equal(p.featured_limit, 0);
    assert.equal(p.direct_contact, false);
  });

  it('② toggles ON → unlimited listings · featured · direct contact', async () => {
    const saved = await saveToggles(true);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));

    const settings = await request(port, '/api/settings', { cookie: admin.cookie });
    assert.equal(settings.status, 200);
    for (const key of ['free_plan_unlimited_listings', 'free_plan_direct_contact', 'free_plan_featured', 'free_plan_skip_lead_unlock']) {
      assert.equal(String(settings.body.settings?.[key] ?? settings.body[key]), '1', `${key} must be saved as '1'`);
    }

    const p = await planOf(agent);
    // unlimited → JSON တွင် Infinity သည် null ဖြစ်လာသည် (client က null = အကန့်အသတ်မဲ့ ဟု ဖတ်သည်)
    assert.equal(p.listing_limit, null);
    assert.equal(p.featured_limit, null);
    assert.equal(p.direct_contact, true);
  });

  it('③ ပြန်ပိတ်လျှင် ချက်ချင်း default ပြန်ရ (restart မလို)', async () => {
    const saved = await saveToggles(false);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));

    const p = await planOf(agent);
    assert.equal(p.listing_limit, null);
    assert.equal(p.featured_limit, 0);
    assert.equal(p.direct_contact, false);
  });

  it('④ plan ချိတ်ထားသူ (paid) ကို override က မထိ — toggle ပိတ်ထားလည်း plan အတိုင်း', async () => {
    await saveToggles(false);
    const off = await planOf(paidAgent);
    assert.equal(off.listing_limit, null); // unlimited
    assert.equal(off.direct_contact, true);

    await saveToggles(true);
    const on = await planOf(paidAgent);
    assert.deepEqual(on, off, 'paid plan features must not change when the free-plan override is enabled');

    await saveToggles(false); // ကျန် test များအတွက် default ပြန်ထား
  });

  it('⑤ mode = free ဖြစ်နေလျှင် toggle မပါဘဲ unlimited (ယခင် အပြုအမူ မပျက်)', async () => {
    await setMode('free');
    try {
      const p = await planOf(agent);
      assert.equal(p.listing_limit, null); // unlimited
      assert.equal(p.featured_limit, null); // unlimited
      assert.equal(p.direct_contact, true);
    } finally {
      await setMode('paid');
    }
  });
});
