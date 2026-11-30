// ============================================================
//  🔁 အဆင့် ၂ — DB အဆင့် idempotency (မျှဝေထားသော DB က အဆုံးအဖြတ်ခံ)
// ------------------------------------------------------------
//  စစ်သည့် အချက် —
//   ① `property_alert_sends` — claim မ ရ (ON CONFLICT ⇒ RETURNING ဗလာ) လျှင် ပို့ မ ခေါ်
//   ② `property_alert_sends` — ပို့ မ အောင်လျှင် claim row ကို ပြန် ဖျက် · watermark မ တင်
//   ③ `property_alert_sends` — ဇယား မ ရှိသေး (42P01) လျှင် job မ ရပ် (fail-open · watermark ဖြင့်)
//   ④ `plan_expiry_notifications` — claim မ ရ လျှင် မ ပို့
//   ⑤ `plan_expiry_notifications` — email အားလုံး ကျလျှင် claim ဖျက် (နောက် run retry)
//   ⑥ `followUpReminders` — `last_reminded_at` ကို ပို့ **အောင်မှ** တင်ကြောင်း (source guard)
//  ⚠️ DB မ လို — deps injection / fake pool ဖြင့် စစ်သည်။
// ============================================================
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAlertJob } from '../src/lib/propertyAlerts.js';
import { runPlanExpiryReminders } from '../src/lib/planExpiryReminders.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const T0 = Date.parse('2026-11-28T02:00:00Z');
const property = (id) => ({
  id, title: `စာရင်း ${id}`, code: `C-${id}`, township: 'ဗဟန်း', region: 'ရန်ကုန်',
  purpose: 'sale', type: 'condo', price: 150_000_000, currency: null,
  created_at: new Date(T0 + id * 3600_000),
});
const alertRow = (id) => ({
  id, email: `sub${id}@example.test`, telegram_chat_id: '', township: '', region: '',
  purpose: '', type: '', max_price: null, token: `tok${id}`, last_notified_at: null,
});

/**
 * alert job အတွက် fake pool — claim INSERT / DELETE / watermark UPDATE ကို မှတ်သည်။
 * @param {object} o
 * @param {'ok'|'conflict'|'missing-table'} o.claim — ပထမ claim ၏ ရလဒ်
 */
function alertPool({ claim = 'ok', sweep = 'ok' } = {}) {
  const log = { claims: [], releases: [], updates: [], sweeps: [] };
  const claimed = new Set();
  return {
    log,
    async query(sql) {
      if (/FROM properties\s+p/.test(sql)) return { rows: [property(1)] };
      if (/FROM property_alerts/.test(sql)) return { rows: [alertRow(7)] };
      throw new Error(`fake pool — မ မျှော်လင့်သော query: ${sql.slice(0, 50)}`);
    },
    async q1(sql, params) {
      // 🧹 run အစတွင် ဟောင်း claim ရှင်းခြင်း
      if (/DELETE FROM property_alert_sends WHERE created_at </.test(sql)) {
        log.sweeps.push(params[0]);
        if (sweep === 'missing-table') {
          const e = new Error('relation "property_alert_sends" does not exist');
          e.code = '42P01';
          throw e;
        }
        return undefined;
      }
      if (/INSERT INTO property_alert_sends/.test(sql)) {
        if (claim === 'missing-table') {
          const e = new Error('relation "property_alert_sends" does not exist');
          e.code = '42P01';
          throw e;
        }
        const key = `${params[0]}:${params[1]}`;
        log.claims.push(key);
        if (claim === 'conflict' || claimed.has(key)) return undefined; // ON CONFLICT DO NOTHING ⇒ row မ ရ
        claimed.add(key);
        return { alert_id: params[0] };
      }
      if (/DELETE FROM property_alert_sends/.test(sql)) {
        log.releases.push(`${params[0]}:${params[1]}`);
        claimed.delete(`${params[0]}:${params[1]}`);
        return undefined;
      }
      if (/UPDATE property_alerts SET last_notified_at/.test(sql)) {
        log.updates.push({ id: params[0], at: params[1] });
        return { id: params[0] };
      }
      throw new Error(`fake pool — မ မျှော်လင့်သော q1: ${sql.slice(0, 50)}`);
    },
  };
}

describe('propertyAlerts — property_alert_sends claim', () => {
  test('claim မ ရ (အခြား instance ပို့ပြီး) ⇒ notify မ ခေါ် · sent 0', async () => {
    const pool = alertPool({ claim: 'conflict' });
    let notified = 0;
    const r = await runAlertJob({
      query: pool.query, q1: pool.q1,
      notify: async () => { notified++; return true; },
    });

    assert.equal(notified, 0, 'claim မ ရဘဲ ပို့ခဲ့သည် ⇒ duplicate');
    assert.deepEqual(r, { checked: 1, sent: 0 });
    assert.deepEqual(pool.log.releases, [], 'claim မ ရလျှင် ဖျက်စရာ မ ရှိ');
  });

  test('ပို့ မ အောင် ⇒ claim ဖျက် · watermark မ တင် (နောက် run retry)', async () => {
    const pool = alertPool();
    const r = await runAlertJob({ query: pool.query, q1: pool.q1, notify: async () => false });

    assert.deepEqual(pool.log.claims, ['7:1'], 'ပို့မီ claim တင်ရမည်');
    assert.deepEqual(pool.log.releases, ['7:1'], 'မ အောင်လျှင် claim ပြန် ဖျက်ရမည်');
    assert.deepEqual(pool.log.updates, [], 'watermark မ တင်ရ');
    assert.deepEqual(r, { checked: 1, sent: 0 });
  });

  test('ပို့ အောင် ⇒ claim ကျန် · watermark တင် · sent 1', async () => {
    const pool = alertPool();
    const r = await runAlertJob({ query: pool.query, q1: pool.q1, notify: async () => true });

    assert.deepEqual(pool.log.claims, ['7:1']);
    assert.deepEqual(pool.log.releases, [], 'အောင်မြင်သူ၏ claim မ ဖျက်ရ');
    assert.equal(pool.log.updates.length, 1);
    assert.deepEqual(r, { checked: 1, sent: 1 });
  });

  test('ဇယား မ ရှိသေး (42P01) ⇒ job မ ရပ် · ယခင် အတိုင်း ပို့ (fail-open)', async () => {
    const pool = alertPool({ claim: 'missing-table', sweep: 'missing-table' });
    const r = await runAlertJob({ query: pool.query, q1: pool.q1, notify: async () => true });

    assert.deepEqual(r, { checked: 1, sent: 1 });
    assert.equal(pool.log.updates.length, 1, 'watermark ဖြင့် ဆက် အလုပ်လုပ်ရမည်');
  });

  test('run တိုင်း ဟောင်း claim ကို ရှင်းသည် (default ၆ နာရီ · crash orphan ပြန်ရ)', async () => {
    const pool = alertPool();
    const prev = process.env.ALERT_CLAIM_STALE_HOURS;
    delete process.env.ALERT_CLAIM_STALE_HOURS;
    try {
      await runAlertJob({ query: pool.query, q1: pool.q1, notify: async () => true });
    } finally {
      if (prev === undefined) delete process.env.ALERT_CLAIM_STALE_HOURS;
      else process.env.ALERT_CLAIM_STALE_HOURS = prev;
    }

    assert.deepEqual(pool.log.sweeps, [6], 'sweep ကို default ၆ နာရီဖြင့် ခေါ်ရမည်');
  });

  test('ALERT_CLAIM_STALE_HOURS ဖြင့် ကြာချိန် ပြောင်းနိုင်သည်', async () => {
    const pool = alertPool();
    const prev = process.env.ALERT_CLAIM_STALE_HOURS;
    process.env.ALERT_CLAIM_STALE_HOURS = '2';
    try {
      await runAlertJob({ query: pool.query, q1: pool.q1, notify: async () => true });
    } finally {
      if (prev === undefined) delete process.env.ALERT_CLAIM_STALE_HOURS;
      else process.env.ALERT_CLAIM_STALE_HOURS = prev;
    }

    assert.deepEqual(pool.log.sweeps, [2]);
  });
});

/** plan expiry အတွက် fake pool — claim INSERT / DELETE ကို မှတ်သည် */
function planPool({ claim = 'ok' } = {}) {
  const log = { claims: [], deletes: [] };
  return {
    log,
    async query(sql) {
      if (/FROM users WHERE role IN \('admin','superadmin'\)/.test(sql)) {
        return { rows: [{ full_name: 'Admin', email: 'admin@example.test' }] };
      }
      throw new Error(`fake pool — မ မျှော်လင့်သော query: ${sql.slice(0, 50)}`);
    },
    async q1(sql, params) {
      if (/INSERT INTO plan_expiry_notifications/.test(sql)) {
        log.claims.push(`${params[0]}:${params[1]}`);
        return claim === 'conflict' ? undefined : { id: 99 };
      }
      if (/DELETE FROM plan_expiry_notifications/.test(sql)) {
        log.deletes.push(params[0]);
        return undefined;
      }
      throw new Error(`fake pool — မ မျှော်လင့်သော q1: ${sql.slice(0, 50)}`);
    },
  };
}

const dueUser = () => ({
  id: 5, username: 'agent5', full_name: 'အေးအေး', email: 'agent5@example.test',
  plan_until: new Date('2026-12-05T00:00:00Z'), plan_label: 'Standard', days_left: 7,
});

describe('planExpiryReminders — ON CONFLICT claim (check-then-insert race ဖြေ)', () => {
  test('claim မ ရ ⇒ မ ပို့ · sent 0 (race တွင် တစ်ခုတည်း ပို့)', async () => {
    const pool = planPool({ claim: 'conflict' });
    let sentMails = 0;
    const r = await runPlanExpiryReminders({
      query: pool.query, q1: pool.q1,
      due: async () => [dueUser()],
      notifyAgent: async () => { sentMails++; },
      notifyAdmin: async () => { sentMails++; },
    });

    assert.equal(sentMails, 0, 'claim မ ရဘဲ ပို့ခဲ့သည် ⇒ duplicate');
    assert.equal(r.sent, 0);
    assert.deepEqual(pool.log.deletes, [], 'claim မ ရလျှင် ဖျက်စရာ မ ရှိ');
  });

  test('email အားလုံး ကျ ⇒ claim ဖျက် · sent 0 (နောက် run retry)', async () => {
    const pool = planPool();
    const r = await runPlanExpiryReminders({
      query: pool.query, q1: pool.q1,
      due: async () => [dueUser()],
      notifyAgent: async () => { throw new Error('SMTP မ ရှိ'); },
      notifyAdmin: async () => { throw new Error('SMTP မ ရှိ'); },
    });

    assert.deepEqual(pool.log.claims, ['5:7'], 'ပို့မီ (user, days) claim တင်ရမည်');
    assert.deepEqual(pool.log.deletes, [99], 'မ အောင်လျှင် claim ပြန် ဖျက်ရမည်');
    assert.equal(r.sent, 0);
  });

  test('တစ်ဦး အောင် ⇒ claim ကျန် · sent 1', async () => {
    const pool = planPool();
    const r = await runPlanExpiryReminders({
      query: pool.query, q1: pool.q1,
      due: async () => [dueUser()],
      notifyAgent: async () => {},
      notifyAdmin: async () => { throw new Error('admin mail ကျ'); },
    });

    assert.deepEqual(pool.log.deletes, [], 'အောင်မြင်သူ၏ claim မ ဖျက်ရ');
    assert.equal(r.sent, 1);
    assert.equal(r.notified.length, 1);
  });
});

describe('followUpReminders — ပို့ အောင်မှ `last_reminded_at` တင်သည် (source guard)', () => {
  test('UPDATE သည် `if (ok)` အတွင်း သာ ရှိရမည်', () => {
    const src = fs.readFileSync(path.join(here, '../src/lib/followUpReminders.js'), 'utf8');
    assert.match(src, /if \(ok\) \{\s*\n\s*await q1\(`UPDATE follow_ups SET last_reminded_at/, 'UPDATE က if (ok) အတွင်း မ ဟုတ်တော့ပါ');
    // မူရင်း bug ပြန်မပေါ်စေရ — `if (ok)` မ ပါဘဲ အစဉ်လိုက် UPDATE လုပ်သည့် ပုံစံ မ ရှိရ
    assert.ok(!/\}\s*\n\s*await q1\(`UPDATE follow_ups SET last_reminded_at/.test(src), 'ok မ ခွဲဘဲ UPDATE လုပ်နေသည်');
  });
});
