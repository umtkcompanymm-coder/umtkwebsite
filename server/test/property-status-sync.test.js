// ============================================================
//  🏷 Transaction → property status sync (sold/rented မကျန်စေရ)
// ------------------------------------------------------------
//  Run:  cd server && node --test test/property-status-sync.test.js
//        (npm test ထဲလည်း ပါပြီးသား)
//
//  ပြဿနာ (2026-10-12 အသုံးပြုသူ တိုင်ချက်) — transaction ကို ပယ်ဖျက်/ပြင်/ဖျက်
//  လျှင် property ၏ status (sold/rented) ကို ပြန်မစစ်ခဲ့သဖြင့် Website တွင်
//  “ရောင်းပြီး” ကျန်ခဲ့သည် (create (POST) တွင်သာ ပြောင်းခဲ့သည်)။
//
//  ဤ test က ၂ အဆင့် စစ်သည် —
//   ① `targetPropertyStatus()` — DB မလိုတဲ့ pure စည်းမျဉ်း (edge case အားလုံး)
//   ② real API + test DB — create/cancel/update/delete လုပ်ပြီး status ပြန်စစ်ခြင်း
//      + property_history (ပြောင်းလဲမှတ်တမ်း) ထဲ ရောက်ခြင်း
//
//  ⚠️ သီးခြား realestate_test DB ကိုသာ သုံးသည် (production data မထိ)။
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, request, login, testDbUrl, serverLogs,
} from './helpers.js';
import { targetPropertyStatus } from '../src/lib/propertyStatus.js';

let port;
let cookie;
let csrf;

before(async () => {
  await setupTestDb();
  port = await startTestServer();
  const a = await login(port, 'admin', 'admin123');
  cookie = a.cookie;
  csrf = a.csrf;
  if (!cookie) throw new Error(`admin login failed: ${JSON.stringify(a.body)} — ${serverLogs().err.slice(-300)}`);
});

after(async () => {
  await stopTestServer();
  await dropTestDb().catch(() => {});
});

const call = (pathname, opts = {}) => request(port, pathname, {
  cookie, csrfCookie: csrf, csrfHeader: csrf, ...opts,
});

// ============================================================
// ① pure စည်းမျဉ်း — edge case အားလုံး
// ============================================================
describe('targetPropertyStatus — transaction မှ စည်းမျဉ်း', () => {
  const tx = (over = {}) => ({ id: 1, kind: 'sale', status: 'completed', deal_date: '2026-10-01', ...over });

  it('completed ရှိ → sold / kind=rent → rented', () => {
    assert.equal(targetPropertyStatus('available', [tx()]).status, 'sold');
    assert.equal(targetPropertyStatus('available', [tx({ kind: 'rent' })]).status, 'rented');
  });

  it('completed ၂ ခု → နောက်ဆုံး (deal_date ကြီး) က ဆုံးဖြတ်', () => {
    const r = targetPropertyStatus('available', [
      tx({ id: 1, kind: 'sale', deal_date: '2026-09-01' }),
      tx({ id: 2, kind: 'rent', deal_date: '2026-10-05' }),
    ]);
    assert.equal(r.status, 'rented');
    assert.equal(r.changed, true);
  });

  it('❌ edge case — cancelled/pending သာ ကျန် (sold ကျန်ခဲ့လျှင်) → available ပြန်', () => {
    const r = targetPropertyStatus('sold', [
      tx({ status: 'cancelled' }), tx({ id: 2, status: 'pending' }),
    ]);
    assert.equal(r.status, 'available');
    assert.equal(r.changed, true);
    assert.equal(r.reason, 'transaction_removed');
  });

  it('စာချုပ် အားလုံး ဖျက်ပြီး (tx 0 ခု) → sold/rented ကျန်မနေရ', () => {
    assert.equal(targetPropertyStatus('sold', []).status, 'available');
    assert.equal(targetPropertyStatus('rented', []).status, 'available');
  });

  it('create path (allowRevert:false) — completed မရှိလျှင် status မထိ (ရောင်းထားပြီး ဆိုင်းငံ့ စာချုပ် ထည့်လျှင်)', () => {
    const r = targetPropertyStatus('sold', [{ id: 5, kind: 'sale', status: 'pending' }], { allowRevert: false });
    assert.equal(r.changed, false);
    assert.equal(r.status, 'sold');
  });

  it('withdrawn (admin ကိုယ်တိုင် ရုပ်သိမ်း) — completed ရှိ/မရှိ လုံး မထိ', () => {
    assert.equal(targetPropertyStatus('withdrawn', []).status, 'withdrawn');
    assert.equal(targetPropertyStatus('withdrawn', [tx()]).status, 'withdrawn');
    assert.equal(targetPropertyStatus('withdrawn', [tx()]).changed, false);
  });

  it('available + completed မရှိ → ပြောင်းမလို (available မှ available)', () => {
    const r = targetPropertyStatus('available', [tx({ status: 'cancelled' })]);
    assert.equal(r.changed, false);
    assert.equal(r.status, 'available');
  });
});

// ============================================================
// ② real API — create/cancel/update/delete နောက် status ပြန်ညှိ
// ============================================================
describe('transactions → property status sync (API)', () => {
  const mkProp = async (title, over = {}) => {
    const r = await call('/api/properties', {
      method: 'POST',
      body: { title, type: 'house', price: 120000000, ...over },
    });
    assert.equal(r.status, 201, `property create failed: ${JSON.stringify(r.body)}`);
    return r.body.property;
  };
  const propStatus = async (id) => {
    const r = await call(`/api/properties/${id}`);
    assert.equal(r.status, 200);
    return r.body.property.status;
  };
  const mkTx = async (property_id, over = {}) => {
    const r = await call('/api/transactions', {
      method: 'POST',
      body: { property_id, kind: 'sale', status: 'completed', deal_date: '2026-10-12', ...over },
    });
    assert.equal(r.status, 201, `tx create failed: ${JSON.stringify(r.body)}`);
    return r.body.transaction;
  };

  it('ပြီးစီးသော ရောင်းချမှု → property က sold ဖြစ်', async () => {
    const p = await mkProp('Sync — sold case');
    assert.equal(await propStatus(p.id), 'available');
    await mkTx(p.id);
    assert.equal(await propStatus(p.id), 'sold');
  });

  it('❌ ပယ်ဖျက် (cancelled) → sold မကျန်ခဲ့ဘဲ available ပြန်', async () => {
    const p = await mkProp('Sync — cancel case');
    const tx = await mkTx(p.id);
    assert.equal(await propStatus(p.id), 'sold');

    const r = await call(`/api/transactions/${tx.id}`, { method: 'PUT', body: { status: 'cancelled' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await propStatus(p.id), 'available', 'cancelled ပြီး sold ကျန်နေခဲ့လျှင် edge case မဖြေရှင်းရသေး');
  });

  it('completed → pending (ဆိုင်းငံ့) ပြင်လျှင်လည်း available ပြန်', async () => {
    const p = await mkProp('Sync — pending case');
    const tx = await mkTx(p.id);
    await call(`/api/transactions/${tx.id}`, { method: 'PUT', body: { status: 'pending' } });
    assert.equal(await propStatus(p.id), 'available');
  });

  it('စာချုပ် ဖျက်လျှင် (delete) rented မကျန်ခဲ့ဘဲ available ပြန်', async () => {
    const p = await mkProp('Sync — delete case');
    const tx = await mkTx(p.id, { kind: 'rent' });
    assert.equal(await propStatus(p.id), 'rented');

    const r = await call(`/api/transactions/${tx.id}`, { method: 'DELETE' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await propStatus(p.id), 'available');
  });

  it('kind ပြောင်းလျှင် (sale → rent) status လည်း လိုက်ပြောင်း', async () => {
    const p = await mkProp('Sync — kind change');
    const tx = await mkTx(p.id);
    assert.equal(await propStatus(p.id), 'sold');
    await call(`/api/transactions/${tx.id}`, { method: 'PUT', body: { kind: 'rent' } });
    assert.equal(await propStatus(p.id), 'rented');
  });

  it('property_id ပြောင်းလျှင် အဟောင်း/အသစ် နှစ်ခုလုံး ပြန်ညှိ', async () => {
    const oldProp = await mkProp('Sync — old prop');
    const newProp = await mkProp('Sync — new prop');
    const tx = await mkTx(oldProp.id);
    assert.equal(await propStatus(oldProp.id), 'sold');
    assert.equal(await propStatus(newProp.id), 'available');

    await call(`/api/transactions/${tx.id}`, { method: 'PUT', body: { property_id: newProp.id } });
    assert.equal(await propStatus(oldProp.id), 'available', 'စာချုပ် ပြောင်းပြီး အဟောင်းတွင် sold ကျန်ရမည် မဟုတ်');
    assert.equal(await propStatus(newProp.id), 'sold');
  });

  it('ဆိုင်းငံ့ (pending) စာချုပ် အသစ် ထည့်လျှင် ရောင်းထားပြီး status မပျက် (create = allowRevert:false)', async () => {
    const p = await mkProp('Sync — manual sold keep', { status: 'sold' });
    assert.equal(await propStatus(p.id), 'sold');
    await mkTx(p.id, { status: 'pending' });
    assert.equal(await propStatus(p.id), 'sold', 'pending စာချုပ် အသစ်က ရောင်းထားပြီး status ကို မဖျက်ရ');
  });

  it('withdrawn (admin ရုပ်သိမ်း) — စာချုပ် ပယ်ဖျက်/ဖျက်လျှင်လည်း withdrawn ဆက်ရှိ', async () => {
    const p = await mkProp('Sync — withdrawn keep', { status: 'withdrawn' });
    const tx = await mkTx(p.id);
    assert.equal(await propStatus(p.id), 'withdrawn', 'completed စာချုပ်က withdrawn (manual) ကို မဖုံးရ');
    await call(`/api/transactions/${tx.id}`, { method: 'DELETE' });
    assert.equal(await propStatus(p.id), 'withdrawn');
  });

  it('ပြန်ညှိမှုကို property_history (ပြောင်းလဲမှတ်တမ်း) တွင် မှတ်ထားသည်', async () => {
    const p = await mkProp('Sync — history case');
    const tx = await mkTx(p.id);
    await call(`/api/transactions/${tx.id}`, { method: 'PUT', body: { status: 'cancelled' } });

    const db = new pg.Client({ connectionString: testDbUrl() });
    await db.connect();
    try {
      const { rows } = await db.query(
        `SELECT field, old_value, new_value, username FROM property_history
         WHERE property_id = $1 AND field = 'status' ORDER BY id`,
        [p.id],
      );
      // old_value/new_value က JSONB — string ကို `"sold"` အဖြစ် သိမ်းထားသော်လည်း
      // pg driver က jsonb → JS string (`sold`) အဖြစ် ပြန်ပေးသည်
      const revert = rows.find((r) => r.old_value === 'sold' && r.new_value === 'available');
      assert.ok(revert, `property_history တွင် sold → available မှတ်တမ်း မရှိ: ${JSON.stringify(rows)}`);
      assert.equal(revert.username, 'admin');
    } finally {
      await db.end();
    }
  });
});
