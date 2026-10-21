// ============================================================
//  🚩 Website Listing Reports — admin API (regression guard)
// ------------------------------------------------------------
//  ဘာကြောင့်လဲ — 2026-10-21: admin → “စာရင်း သတင်းပို့မှုများ”
//  (/app/property-reports) စာမျက်နှာတွင် production ၌ “ဆာဗာ အမှား” (500)
//  ထပ်၍ ပြနေသည်။ ဤ endpoint များအတွက် test လုံးဝ မရှိခဲ့သဖြင့် ကျိုးသွားလျှင်
//  (ဇယား/ကော်လံ မရောက်ခြင်း · query ပြောင်းခြင်း) မည်သူမျှ မသိခဲ့ပါ။
//  ယခု — public 🚩 report → admin list → resolve → takedown အထိ အစအဆုံး စစ်သည်။
//
//  စစ်ဆေးသည့် အချက်များ —
//   ① public report တင်လျှင် admin list တွင် ချက်ချင်း ပေါ်သည် (+ open_count)
//   ② ?status=resolved → ဖြေရှင်းပြီး တွင်သာ ပြသည် 
//   ③ PATCH → resolved (resolved_by/resolved_at ဖြည့်)
//   ④ ခွင့်ပြုချက် မရှိသူ → 403 (admin မဟုတ်)
//   ⑤ DELETE → စာရင်း (property) ပျက်ပြီး report ပိတ်သည်
//   ⑥ 🩺 /api/admin/db-health — 🚩 list query ကို အတိအကျ dry-run စစ်ပြီး ok:true
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request,
} from './helpers.js';

let port;
let admin; let adminCsrf;
let noperm; let nopermCsrf;
let propId;

const asAdmin = (path, opts = {}) => request(port, path, {
  ...opts, cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
});
const asNoperm = (path, opts = {}) => request(port, path, {
  ...opts, cookie: noperm, csrfCookie: nopermCsrf, csrfHeader: nopermCsrf,
});

describe('🚩 Website listing reports — admin list / resolve / takedown', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const a = await login(port, 'admin', 'admin123');
    admin = a.cookie; adminCsrf = a.csrf;
    const n = await login(port, 'noperm', 'noperm123');
    noperm = n.cookie; nopermCsrf = n.csrf;

    const created = await asAdmin('/api/properties', {
      method: 'POST',
      body: {
        title: 'Report target listing', type: 'land', status: 'available', purpose: 'sale',
        region: 'ရန်ကုန်', township: 'လှိုင်သာယာ', price: 50000000, currency: 'MMK',
      },
    });
    assert.equal(created.status, 201, `အိမ်ခြံမြေ ဖန်တီး၍ မရ: ${JSON.stringify(created.body)}`);
    propId = created.body.property.id;

    // 🌐 Website မှ 🚩 Report ခလုတ် (public · login မလို) — cookie မပါဘဲ တင်သည်
    const rep = await request(port, `/api/public/properties/${propId}/report`, {
      method: 'POST',
      body: { reason: 'Scam / လိမ်လည်မှု', details: 'ပိုက်ဆံ တောင်းပြီး မပြပါ', name: 'Daw Test', phone: '09123456789' },
    });
    assert.equal(rep.status, 201, `public report တင်၍ မရ: ${JSON.stringify(rep.body)}`);
  });

  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  it('① admin list တွင် report ပေါ်သည် + open_count = 1', async () => {
    const r = await asAdmin('/api/properties/reports?status=open');
    assert.equal(r.status, 200, `list မရ: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.open_count, 1);
    assert.equal(r.body.items.length, 1);
    const item = r.body.items[0];
    assert.equal(item.property_id, propId);
    assert.equal(item.property_code?.length > 0, true, 'property_code ပါရမည် (JOIN)');
    assert.equal(item.property_title, 'Report target listing');
    assert.equal(item.reporter_name, 'Daw Test');
    assert.equal(item.status, 'open');
    assert.equal(item.resolved_by, null);
  });

  it('② ?status=resolved — ဖြေရှင်းပြီး မရှိသေးသဖြင့် အလွတ်', async () => {
    const r = await asAdmin('/api/properties/reports?status=resolved');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.items, []);
    // မမှန်သော status → default 'open' (SQL injection မဖြစ်ရ · 500 မဖြစ်ရ)
    const bad = await asAdmin('/api/properties/reports?status=__nope__');
    assert.equal(bad.status, 200);
    assert.equal(bad.body.items.length, 1);
  });

  it('③ resolve — resolved_by/resolved_at ဖြည့်ပြီး open list မှ ထွက်သွားသည်', async () => {
    const list = await asAdmin('/api/properties/reports?status=open');
    const id = list.body.items[0].id;
    const p = await asAdmin(`/api/properties/reports/${id}`, { method: 'PATCH', body: { status: 'resolved' } });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.report.status, 'resolved');
    assert.ok(p.body.report.resolved_at, 'resolved_at ရှိရမည်');
    assert.ok(p.body.report.resolved_by, 'resolved_by ရှိရမည်');

    const open = await asAdmin('/api/properties/reports?status=open');
    assert.equal(open.body.items.length, 0);
    assert.equal(open.body.open_count, 0);
    const done = await asAdmin('/api/properties/reports?status=resolved');
    assert.equal(done.body.items.length, 1);
  });

  it('③b မမှန်သော status → 400 (open/resolved သာ)', async () => {
    const list = await asAdmin('/api/properties/reports?status=resolved');
    const id = list.body.items[0].id;
    const bad = await asAdmin(`/api/properties/reports/${id}`, { method: 'PATCH', body: { status: 'deleted' } });
    assert.equal(bad.status, 400);
  });

  it('④ ခွင့်ပြုချက် မရှိသူ → 403 (list · db-health)', async () => {
    const r = await asNoperm('/api/properties/reports?status=open');
    assert.equal(r.status, 403);
    const h = await asNoperm('/api/admin/db-health');
    assert.equal(h.status, 403);
  });

  it('⑤ takedown — စာရင်း ဖျက်ပြီး report ပိတ်သည်', async () => {
    const list = await asAdmin('/api/properties/reports?status=resolved');
    const id = list.body.items[0].id;
    const del = await asAdmin(`/api/properties/reports/${id}`, { method: 'DELETE' });
    assert.equal(del.status, 200, JSON.stringify(del.body));
    assert.equal(del.body.property_deleted, true);

    const gone = await asAdmin(`/api/properties/${propId}`);
    assert.equal(gone.status, 404, 'စာရင်း ဖျက်ပြီးဖြစ်ရမည်');
  });

  it('⑥ 🩺 db-health — 🚩 list query အပါအဝင် စစ်ဆေးမှု အားလုံး ok', async () => {
    const r = await asAdmin('/api/admin/db-health');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const names = r.body.checks.map((c) => c.name);
    assert.ok(names.includes('table property_reports'), 'ဇယား စစ်ဆေးမှု ပါရမည်');
    assert.ok(names.includes('property reports list query'), 'list query dry-run ပါရမည်');
    const listCheck = r.body.checks.find((c) => c.name === 'property reports list query');
    assert.equal(listCheck.ok, true, `list query ကျ: ${listCheck.detail}`);
    assert.equal(r.body.ok, true, JSON.stringify(r.body.checks.filter((c) => !c.ok)));
  });
});
