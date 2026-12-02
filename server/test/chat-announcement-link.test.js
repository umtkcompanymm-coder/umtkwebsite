// ============================================================
//  📢 AI Chat Bot — ကြော်ငြာ/ကြေညာချက် ကတ် နှိပ်လို့ရရန် payload (link + placement)
// ------------------------------------------------------------
//  ဖောက်သည် တိုင်ချက် (၂၀၂၆-၁၀-၁၂) —
//    AI Chat Bot တွင် “📢 ကြေညာချက် (1)” ကတ်ကို နှိပ်လျှင် ဘာမှ မဖြစ်ခဲ့ပါ။
//    အကြောင်းရင်း ၂ ခု — ① client က ကတ်ကို `<div cursor:default>` (onClick မပါ) ဆွဲခဲ့သည်
//    ② server payload တွင် `link`/`placement` လုံးဝ မပါသဖြင့် client က ဘယ်ကို ပို့ရမည် မသိ။
//
//  ဤ test က ② ကို စစ်သည် — real API မှ ပြန်လာသော announcements တွင် link/placement ပါကြောင်း
//  (client က AdCard/CustomerBell နည်းတူ အတွင်း link → SPA · အပြင် → tab အသစ် · link မရှိ → /ad/:placement
//   ဆုံးဖြတ်နိုင်ရန်)။
//
//  Run:  cd server && node --test test/chat-announcement-link.test.js
//  ⚠️ သီးခြား realestate_test DB ကိုသာ သုံးသည် (production data မထိ)။
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { setupTestDb, dropTestDb, startTestServer, stopTestServer, request, testDbUrl } from './helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.join(here, '..');
import { readRouteSource } from './routeSource.js';
const read = (rel) => fs.readFileSync(path.join(SERVER_ROOT, rel), 'utf8');
// 🧩 R10 — `routes/public.js` ကို `routes/public/` သို့ ခွဲပြီး ⇒ shim + ခွဲထားသည့် ဖိုင် ပေါင်းဖတ်

let port;

before(async () => {
  await setupTestDb();
  port = await startTestServer();
});

after(async () => {
  await stopTestServer();
  await dropTestDb().catch(() => {});
});

describe('public AI search — ကြော်ငြာ ကတ်အတွက် link/placement ပါလာသည်', () => {
  it('ကြော်ငြာ တစ်ခု သွင်းပြီး မေးလျှင် link + placement ပါသော ကတ် ပြန်သည်', async () => {
    const db = new pg.Client({ connectionString: testDbUrl() });
    await db.connect();
    try {
      await db.query(
        `INSERT INTO announcements (title, message, link, placement, sort_order, active)
         VALUES ($1, $2, $3, $4, 1, true)`,
        ['စက်မှုဇုန် သတင်း — Link Test', 'စက်မှုဇုန် အနီး မြေကွက် အကြောင်း အသေးစိတ်', '/listing', 'news'],
      );
    } finally {
      await db.end();
    }

    // ⚠️ property intent မဖြစ်စေရန် — အမျိုးအစား/ဈေး/မြို့နယ် filter မပါသော မေးခွန်းဖြင့် မေးသည်
    //    (property intent ရှိလျှင် server က ကြော်ငြာ မရှာဘဲ အိမ်ခြံမြေ ရလဒ်သာ ပြန်သည်)
    const r = await request(port, '/api/public/ai/search', { method: 'POST', body: { query: 'စက်မှုဇုန် သတင်း' } });
    assert.equal(r.status, 200, `AI search မအောင်မြင်ပါ: ${JSON.stringify(r.body)}`);

    const list = r.body?.content?.announcements || [];
    assert.equal(list.length, 1, `ကြော်ငြာ ၁ ခု ပြန်ရမည် — ရသည်: ${JSON.stringify(list)}`);
    const a = list[0];
    assert.equal(a.title, 'စက်မှုဇုန် သတင်း — Link Test');
    assert.equal(a.link, '/listing', 'link မပါလျှင် client က နှိပ်လို့ရသော ကတ် ဆွဲနိုင်မည် မဟုတ်');
    assert.equal(a.placement, 'news', 'placement မပါလျှင် “link မရှိ” အခါ /ad/:placement သို့ မပို့နိုင်');
    // ကြော်ငြာ သာ တွေ့သဖြင့် အိမ်ခြံမြေ ရလဒ် မရောရ (bot အဖြေ ရှုပ်မနေစေရ)
    assert.equal(r.body.count, 0);
  });
});

// ⚙️ wiring guard — SELECT နှင့် mapping နှစ်ခုလုံးတွင် link/placement ပါရမည်
describe('public.js — ကြော်ငြာ mapping wiring', () => {
  const src = readRouteSource('public');

  it('ကြော်ငြာ SELECT တွင် link · placement ပါသည်', () => {
    assert.match(src, /SELECT id, title, message, link, placement FROM announcements WHERE active = true/);
  });

  it('announcements mapping တွင် link · placement ပါသည်', () => {
    const fn = src.slice(src.indexOf('out.announcements = matched.slice'), src.indexOf('out.announcements = matched.slice') + 300);
    assert.match(fn, /link: m\.a\.link \|\| ''/);
    assert.match(fn, /placement: m\.a\.placement \|\| ''/);
    // excerpt ဖြတ်မှု မူလအတိုင်း ရှိဆဲ (စာရး ပြောင်းလဲမှု မဖြစ်စေရ)
    assert.match(fn, /excerptText\(m\.a\.message, 120\)/);
  });
});
