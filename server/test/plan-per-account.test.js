// ============================================================
//  💳 Per-account plan override — အကောင့်တစ်ခုချင်းစီအတွက် စိတ်ကြိုက်စီမံချက်
// ------------------------------------------------------------
//  Admin (WebOwner) မှ အကောင့်တစ်ခုချင်းစီအတွက် သီးသန့်စီမံနိုင်သည်များ —
//    ⭐ featured_limit · direct_contact (ဖောက်သည်က တိုက်ရိုက်) · plan_price_monthly (လစဉ်ကြေး)
//    (listing_limit က 003 တွင် ပြီးသား)
//  စည်းမျဉ်း — sentinel 999999 / NULL = **Plan အတိုင်း** · ဂဏန်း/boolean = ထိုအကောင့်အတွက်သာ
//  အလုပ်လုပ်ပုံ —
//   ① e2e (realestate_test DB + အမှန် server) — admin PUT → agent /me → public API
//   ② unit — applyAccountOverrides (DB မလို)
//   ③ wiring guard — schema.sql · migration 033 · admin.js · public.js · client UI
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request, testDbUrl,
} from './helpers.js';
import pg from 'pg';
import { applyAccountOverrides, normalizePlanFeatures, accountOverrideFlags } from '../src/lib/monetization.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.join(here, '..');
import { readRouteSource } from './routeSource.js';
const read = (rel) => fs.readFileSync(path.join(SERVER_ROOT, rel), 'utf8');
// 🧩 R10 — routes/admin.js · routes/public.js ကို <name>/ သို့ ခွဲပြီး ⇒ ပေါင်းဖတ်သည်

const AGENT_EMAIL = 'peracct@example.com';
const AGENT_USER = 'peracct';
const AGENT_PASS = 'PerAcc123';

let port;
let admin;
let agent;
let agentId;
let propertyId;
let freePlanId;

before(async () => {
  await setupTestDb();
  // 💳 monetization mode = 'paid' — mode free/trial သည် limit အားလုံးကို အကန့်အသတ်မဲ့ ပေးသဖြင့်
  // plan တန်ဖိုးများကို စမ်းသပ်ရန် plan enforcement ဖြစ်စေပြီးသွားသည်
  const db = new pg.Client({ connectionString: testDbUrl() });
  await db.connect();
  await db.query(`INSERT INTO settings (key, value) VALUES ('monetization_mode', 'paid')
                 ON CONFLICT (key) DO UPDATE SET value = 'paid'`);
  await db.end();

  port = await startTestServer();
  admin = await login(port, 'admin', 'admin123');
  assert.ok(admin.cookie, 'admin login failed');

  const plans = await request(port, '/api/admin/plans', { cookie: admin.cookie });
  freePlanId = (plans.body.items || []).find((p) => p.key === 'free')?.id ?? null;

  const created = await request(port, '/api/admin/users', {
    method: 'POST', cookie: admin.cookie, csrfCookie: admin.csrf, csrfHeader: admin.csrf,
    body: {
      username: AGENT_USER, password: AGENT_PASS, role: 'agent', email: AGENT_EMAIL,
      phone: '0991112223',
      plan_id: freePlanId, listing_limit: 999999, featured_limit: 999999,
    },
  });
  assert.equal(created.status, 201, `agent create failed: ${JSON.stringify(created.body)}`);
  agentId = created.body.user.id;

  agent = await login(port, AGENT_USER, AGENT_PASS);
  assert.ok(agent.cookie, `agent login failed: ${JSON.stringify(agent.body)}`);

  // 📋 စာရင်းတစ်ခု — website agent list တွင် ပေါ်လာရန် (EXISTS active listing မလို)
  const prop = await request(port, '/api/agent/properties', {
    method: 'POST', cookie: agent.cookie, csrfCookie: agent.csrf, csrfHeader: agent.csrf,
    body: { title: 'Per-account override test listing', type: 'land', purpose: 'sale', status: 'available', price: 1500, region: 'ရန်ကုန်', township: 'စမ်းချောင်း', is_active: true },
  });
  assert.equal(prop.status, 201, `agent property create failed: ${JSON.stringify(prop.body)}`);
  propertyId = prop.body.property.id;
});

after(async () => {
  await stopTestServer();
  await dropTestDb().catch(() => {});
});

const setOverrides = (fields) => request(port, `/api/admin/users/${agentId}`, {
  method: 'PUT', cookie: admin.cookie, csrfCookie: admin.csrf, csrfHeader: admin.csrf, body: fields,
});
const me = () => request(port, '/api/agent/me', { cookie: agent.cookie, csrfCookie: agent.csrf });

// ------------------------------------------------------------
describe('💳 per-account override — e2e (admin → agent /me → public API)', () => {
  it('① sentinel (999999/NULL) အခြေအနေတွင် Plan အတိုင်း သာ သက်ရောက်မည်', async () => {
    const r = await me();
    assert.equal(r.status, 200);
    // Free plan defaults — listing null (အကန့်အသတ်မဲ့) · featured 0 · direct_contact false
    assert.equal(r.body.plan.listing_limit, null);
    assert.equal(r.body.plan.featured_limit, 0);
    assert.equal(r.body.plan.direct_contact, false);
    assert.equal(r.body.quota.featured_limit, 0);
    // 🏷️ Portal ✎ badge — sentinel အခြေအနေတွင် ဘယ် field မှ override မဟုတ်
    assert.deepEqual(r.body.overrides, {
      listing_limit: false, featured_limit: false, direct_contact: false, price_monthly: false,
    });
  });

  it('② Admin က အကောင့်အတွက်သီးသန့် featured/direct/price သတ်မှတ်လိုင်ပါသည်', async () => {
    const r = await setOverrides({ featured_limit: 2, direct_contact: true, plan_price_monthly: 25000 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const list = await request(port, '/api/admin/users', { cookie: admin.cookie });
    const u = (list.body.items || []).find((x) => x.id === agentId);
    assert.equal(u.featured_limit, 2);
    assert.equal(u.direct_contact, true);
    assert.equal(Number(u.plan_price_monthly), 25000);
  });

  it('③ သတ်မှတ်ပြီးသော တန်ဖိုးများ agent /me တွင် အလုပ်လုပ်မည် (Plan ကိုယ်တိုင်က အခမဲ့သာ ဖြစ်ခဲ့လည်း)', async () => {
    const r = await me();
    assert.equal(r.status, 200);
    assert.equal(r.body.plan.featured_limit, 2);
    assert.equal(r.body.plan.direct_contact, true);
    assert.equal(r.body.plan.price_monthly, 25000);
    assert.equal(r.body.quota.featured_limit, 2);
    assert.equal(r.body.paid, true);
    // 🏷️ ✎ badge — agent ကိုယ်တိုင် "ငါ့အတွက်သီးသန့်" ဟု မြင်ရန်
    assert.deepEqual(r.body.overrides, {
      listing_limit: false, featured_limit: true, direct_contact: true, price_monthly: true,
    });
  });

  it('⁴ listing_limit override ကလည်း တူတညီ အလုပ်လုပ်မည် (Free null → ဤအကောင့် 7)', async () => {
    const r = await setOverrides({ listing_limit: 7 });
    assert.equal(r.status, 200);
    const m = await me();
    assert.equal(m.body.plan.listing_limit, 7);
    assert.equal(m.body.quota.limit, 7);
  });

  it('⑤ website (public agents) တွင် ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်ခွင့် override သက်ရောက်မည်', async () => {
    const r = await request(port, '/api/public/agents?per_page=200');
    assert.equal(r.status, 200);
    const meRow = (r.body.items || []).find((x) => x.id === agentId);
    assert.ok(meRow, 'agent must appear in public list');
    assert.equal(meRow.direct_contact, true);
    assert.ok(meRow.phone, 'phone must be exposed when direct_contact = true');
    // internal fields မပြန်ရ
    assert.equal(meRow.plan_price_monthly, undefined);
  });

  it('⑥ "" / null / "auto" ဖြင့် ပြန်လည် Plan အတိုင်း သို့ ပြန်ရောက်မည် (sentinel)', async () => {
    const r = await setOverrides({ featured_limit: '', direct_contact: null, plan_price_monthly: '', listing_limit: '' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const m = await me();
    assert.equal(m.body.plan.featured_limit, 0);
    assert.equal(m.body.plan.direct_contact, false);
    assert.equal(m.body.plan.listing_limit, null);
    assert.equal(Number(m.body.plan.price_monthly), 0);
    // 🏷️ badge လည်း ပြန်ပျောက်သွားရမည် (badge ကျန်နေလျှင် UI မှာ မှားပြသမည်)
    assert.equal(m.body.overrides.featured_limit, false);
    assert.equal(m.body.overrides.direct_contact, false);
    assert.equal(m.body.overrides.price_monthly, false);
    assert.equal(m.body.overrides.listing_limit, false);
  });

  it('⑦ မမှန်ကန်သော တန်ဖိုး ငြပ်နက်မှုကို server ငြင်းပယ်မည် (400)', async () => {
    for (const bad of [{ featured_limit: -5 }, { plan_price_monthly: 'abc' }, { direct_contact: 'maybe' }]) {
      const r = await setOverrides(bad);
      assert.equal(r.status, 400, `expected 400 for ${JSON.stringify(bad)}`);
    }
  });

  // ⭐ အမှန်စစ်နေရာ — Free plan (featured_limit 0) ကို per-account override ပေးလိုက်တာနဲ့
  // ထိပ်တန်းစာရင်း သတ်မှတ်ခြင်းက အလုပ်လုပ်သလိုကြောင်း သက်သေ (server enforce)
  it('⑧ ⭐ Free plan အတွက် override ပေးပြီးနောက် ထိပ်တန်းစာရင်း သတ်မှတ်နိုင်မည် (Plan မဟုတ်ဘဲ)', async () => {
    const feat = () => request(port, `/api/agent/properties/${propertyId}/feature`, {
      method: 'POST', cookie: agent.cookie, csrfCookie: agent.csrf, csrfHeader: agent.csrf,
      body: { featured_until: new Date(Date.now() + 7 * 86400000).toISOString() },
    });
    // sentinel အခြေအနေ — Free plan အတိုင်း 0 ⇒ 403
    const blocked = await feat();
    assert.equal(blocked.status, 403, `Free plan must block featured: ${JSON.stringify(blocked.body)}`);
    // per-account override → ရသည်
    const up = await setOverrides({ featured_limit: 1 });
    assert.equal(up.status, 200);
    const ok = await feat();
    assert.equal(ok.status, 200, `override must allow featured: ${JSON.stringify(ok.body)}`);
    // ပြန်လည် Plan အတိုင်းပြန်ရောက်ပြီး — quota ပြည့် (1/1) ⇒ နောက်တစ်ခု မသတ်မှတ်နိုင်
    await setOverrides({ featured_limit: '', direct_contact: '' });
    const m = await me();
    assert.equal(m.body.quota.featured_limit, 0);
    const blocked2 = await feat();
    assert.equal(blocked2.status, 403);
  });
});

// ------------------------------------------------------------
//  Unit — applyAccountOverrides (DB မလို)
describe('💳 applyAccountOverrides — unit', () => {
  const base = { tier: 'free', label: 'Free', price_monthly: 0, ...normalizePlanFeatures({ direct_contact: false, listing_limit: 3, featured_limit: 0 }) };

  it('sentinel 999999 / NULL / undefined → Plan အတိုင်း (ဘာမှ မပြောင်း)', () => {
    const out = applyAccountOverrides(base, { listing_limit: 999999, featured_limit: 999999, direct_contact: null, plan_price_monthly: null });
    assert.deepEqual(out, base);
  });

  it('ဂဏန်းများ → ထိုအကောင့်အတွက် hard cap (mode အကန့်အသတ်မဲ့ကိုလည်း ဖုံး)', () => {
    const unlimited = { ...base, direct_contact: true, listing_limit: Infinity, featured_limit: Infinity };
    const out = applyAccountOverrides(unlimited, { listing_limit: 5, featured_limit: 2 });
    assert.equal(out.listing_limit, 5);
    assert.equal(out.featured_limit, 2);
    assert.equal(out.direct_contact, true);
  });

  it('direct_contact · plan_price_monthly override — Plan default ကို ဖုံးသည်', () => {
    const out = applyAccountOverrides(base, { direct_contact: true, plan_price_monthly: 30000 });
    assert.equal(out.direct_contact, true);
    assert.equal(out.price_monthly, 30000);
    const off = applyAccountOverrides({ ...base, direct_contact: true }, { direct_contact: false });
    assert.equal(off.direct_contact, false);
  });

  it('input ကို mutate မလုပ်သော (pure function)', () => {
    const src = { ...base };
    applyAccountOverrides(src, { listing_limit: 1 });
    assert.equal(src.listing_limit, 3);
  });
});

// ------------------------------------------------------------
//  🏷️ Unit — accountOverrideFlags (badge အမှန်တကယ်ကို မြင်စေခြင်း)
describe('🏷️ accountOverrideFlags — unit', () => {
  const base = { tier: 'free', label: 'Free', price_monthly: 0, ...normalizePlanFeatures({ direct_contact: false, listing_limit: 3, featured_limit: 0 }) };

  it('user မရှိ/null → flag အားလုံး false', () => {
    const all = { listing_limit: false, featured_limit: false, direct_contact: false, price_monthly: false };
    assert.deepEqual(accountOverrideFlags(null), all);
    assert.deepEqual(accountOverrideFlags(undefined), all);
    assert.deepEqual(accountOverrideFlags({}), all);
  });

  it('sentinel 999999 / NULL / "" → false (Plan အတိုင်း)', () => {
    assert.deepEqual(accountOverrideFlags({
      listing_limit: 999999, featured_limit: 999999, direct_contact: null, plan_price_monthly: null,
    }), { listing_limit: false, featured_limit: false, direct_contact: false, price_monthly: false });
    assert.deepEqual(accountOverrideFlags({ listing_limit: '', plan_price_monthly: '' }), {
      listing_limit: false, featured_limit: false, direct_contact: false, price_monthly: false,
    });
  });

  it('ဂဏန်း/boolean/ဈေး → true · applyAccountOverrides နှင့် တူညီ', () => {
    const user = { listing_limit: 5, featured_limit: 2, direct_contact: false, plan_price_monthly: '35000.00' };
    const flags = accountOverrideFlags(user);
    assert.deepEqual(flags, { listing_limit: true, featured_limit: true, direct_contact: true, price_monthly: true });
    // 🛡️ guard — flag=true ဖြစ်တဲ့ field တိုင်းးတာ အသုံးပြုထားသော တန်ဖိုးသို့ ပြောင်းမှန်ရမည် (badge မှား/မမြင်ခြင်း မဖြစ်စေရ)
    const feats = { ...base, listing_limit: 999999, featured_limit: 999999, direct_contact: true, price_monthly: 99999 };
    const out = applyAccountOverrides(feats, user);
    assert.equal(out.listing_limit, 5);
    assert.equal(out.featured_limit, 2);
    assert.equal(out.direct_contact, false);
    assert.equal(out.price_monthly, 35000);
    // flag=false ဖြစ်တဲ့ field များက Plan default အတိုင်း မထိမနေရ
    const none = accountOverrideFlags({ listing_limit: 999999, featured_limit: 999999, direct_contact: null, plan_price_monthly: null });
    const untouched = applyAccountOverrides(feats, { listing_limit: 999999, featured_limit: 999999, direct_contact: null, plan_price_monthly: null });
    assert.deepEqual(none, { listing_limit: false, featured_limit: false, direct_contact: false, price_monthly: false });
    assert.equal(untouched.listing_limit, 999999);
    assert.equal(untouched.featured_limit, 999999);
    assert.equal(untouched.direct_contact, true);
    assert.equal(untouched.price_monthly, 99999);
  });

  it('မမှန်သော ဈေး (NaN) → false (Admin route က 400 ပေးသော်လည်း ဤနေရာတည်းတည်း မှန်ကန်ချက်စစ်မည်)', () => {
    assert.equal(accountOverrideFlags({ plan_price_monthly: 'abc' }).price_monthly, false);
    assert.equal(accountOverrideFlags({ listing_limit: 'abc' }).listing_limit, false);
  });
});

// ------------------------------------------------------------
//  Wiring guard — schema / migration / routes / client
describe('🔌 per-account override wiring', () => {
  it('schema.sql + migration 033 — column ၃ ခု ရှိရမည် (fresh DB နှင့် ရှိရှိ DB နှစ်ခုလုံး)', () => {
    const schema = read('src/schema.sql');
    assert.match(schema, /ADD COLUMN IF NOT EXISTS featured_limit INTEGER NOT NULL DEFAULT 999999/);
    assert.match(schema, /ADD COLUMN IF NOT EXISTS direct_contact BOOLEAN/);
    assert.match(schema, /ADD COLUMN IF NOT EXISTS plan_price_monthly NUMERIC\(12,2\)/);
    const mig = read('src/migrations/033_plan_per_account/up.sql');
    assert.match(mig, /featured_limit INTEGER NOT NULL DEFAULT 999999/);
    assert.match(mig, /direct_contact BOOLEAN/);
    assert.match(mig, /plan_price_monthly NUMERIC\(12,2\)/);
  });

  it('monetization.js — getPlanFeatures() က applyAccountOverrides ကို အဆုံး ခေါ်ရမည် (mode override အပြီးတွင်း)', () => {
    const src = read('src/lib/monetization.js');
    const fn = src.slice(src.indexOf('export async function getPlanFeatures'));
    assert.match(fn, /applyAccountOverrides\(feats, user\)/);
    // mode block ထံမီ မဟုတ်ဘဲ (per-account က နောက်ဆုံး — ထပ်ဖုံးရမည်)
    assert.ok(fn.indexOf('feats.featured_limit = Infinity') < fn.indexOf('applyAccountOverrides'), 'override must come after the mode block');
  });

  it('admin.js — GET /users တွင် column များ + POST/PUT တွင် field ၃ ခု လက်ခံမည်', () => {
    const src = readRouteSource('admin');
    assert.match(src, /u\.featured_limit, u\.direct_contact, u\.plan_price_monthly/);
    assert.match(src, /function parsePerAccountFields\(b\)/);
    for (const f of ['featured_limit', 'direct_contact', 'plan_price_monthly']) {
      assert.ok(src.includes(`b.${f} !== undefined`), `${f} must be read from the request body`);
    }
    // INSERT တွင်လည်း ပါရမည် (POST /users)
    assert.match(src, /INSERT INTO users \([^)]*featured_limit, direct_contact, plan_price_monthly/s);
  });

  it('public.js — agent/owner queries တွင် override column များ ပါရမည် (website တွင် အလုပ်လုပ်ရန်)', () => {
    const src = readRouteSource('public');
    const hits = (src.match(/u\.plan_id, u\.direct_contact, u\.featured_limit, u\.plan_price_monthly/g) || []).length;
    assert.ok(hits >= 4, `expected ≥4 queries with the override columns, got ${hits}`);
    // internal တန်ဖိုးများ မပြန်ရ
    assert.ok(src.includes('delete a.plan_price_monthly'));
    assert.ok(src.includes('delete ow.plan_price_monthly'));
    assert.ok(src.includes('delete agent.plan_price_monthly'));
  });

  it('client PortalAccounts.jsx — အကောင့်တစ်ခုချင်းစီ စီမံချက် UI ၃ ခု ပါရမည်', () => {
    const js = read('../client/src/pages/admin/PortalAccounts.jsx');
    assert.match(js, /form\.featured_limit === '' \? 999999/);
    assert.match(js, /direct_contact: form\.direct_contact === 'auto' \? null/);
    assert.match(js, /plan_price_monthly: form\.plan_price_monthly === '' \? null/);
    // list တွင် override badge ပါရမည် (ချက်ချင်း မြင်ရန်)
    assert.match(js, /Number\(u\.featured_limit\) !== 999999/);
  });

  it('agent.js /me — `overrides` ပို့ပါသည် (Portal တွင် ✎ badge)', () => {
    const src = read('src/routes/agent.js');
    assert.match(src, /accountOverrideFlags/);
    assert.match(src, /overrides: accountOverrideFlags\(me\)/);
  });
});