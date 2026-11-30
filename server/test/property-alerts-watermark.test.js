// ============================================================
//  propertyAlerts.runAlertJob — `last_notified_at` (watermark) အပြုအမူ
// ------------------------------------------------------------
//  ရောဂါ (ပြင်ပြီး) — ပို့မှု မ အောင်သည့် subscription ကိုပါ run အဆုံးတွင်
//  `last_notified_at = now()` တင်ခဲ့သည် ⇒ ထို စာရင်းက “ပို့ပြီး” ဖြစ်သွားပြီး
//  နောက် run များတွင် `created_at <= last_notified_at` ဖြင့် ကျော်ခံရ ⇒ ဘယ်တော့မှ မ ပို့တော့။
//  ယခု — **ပို့အောင်မြင်သည့်** subscription သာ watermark တင်သည် (တကယ် ပို့ခဲ့သည့် စာရင်း၏ created_at)။
//  ⚠️ DB မ လို — `runAlertJob({ query, q1, notify })` ဖြင့် fake pool ကို inject လုပ်သည်။
// ============================================================
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runAlertJob } from '../src/lib/propertyAlerts.js';

const T0 = Date.parse('2026-11-28T02:00:00Z');
const at = (hours) => new Date(T0 + hours * 3600_000);

/** စာရင်း အတု — filter အားလုံး ကိုက်ညီသည် (subscription တွင် filter မ ထည့်) */
function property(id, hours) {
  return {
    id,
    title: `စာရင်း ${id}`,
    code: `C-${id}`,
    township: 'ဗဟန်း',
    region: 'ရန်ကုန်',
    purpose: 'sale',
    type: 'condo',
    price: 150_000_000,
    currency: null,
    created_at: at(hours),
  };
}

/** Subscription အတု — email ရှိ · watermark မ ရှိ */
function alert(id, lastNotifiedAt = null) {
  return {
    id,
    email: `sub${id}@example.test`,
    telegram_chat_id: '',
    township: '',
    region: '',
    purpose: '',
    type: '',
    max_price: null,
    token: `tok${id}`,
    last_notified_at: lastNotifiedAt,
  };
}

/**
 * DB အတု (fake pool) — query ၂ မျိုး (စာရင်း · subscription) ကို SQL စာသားဖြင့် ခွဲပေးသည်။
 * `q1` က watermark UPDATE များကို `updates` ထဲ မှတ်သည် (တကယ် DB သို့ မ ရေး)။
 */
function fakePool({ properties, alerts }) {
  const updates = [];
  const sends = [];   // property_alert_sends claim (migration 043)
  const pool = {
    updates,
    sends,
    async query(sql) {
      if (/FROM properties\s+p/.test(sql)) return { rows: properties };
      if (/FROM property_alerts/.test(sql)) return { rows: alerts };
      throw new Error(`fake pool — မ မျှော်လင့်သော query: ${sql.slice(0, 60)}`);
    },
    async q1(sql, params) {
      // 🔁 migration 043 — ပို့မီ claim (INSERT … ON CONFLICT DO NOTHING RETURNING) နှင့်
      // ပို့ မ အောင်လျှင် ပြန် ဖျက်ခြင်း
      if (/INSERT INTO property_alert_sends/.test(sql)) {
        sends.push(`${params[0]}:${params[1]}`);
        return { alert_id: params[0] };
      }
      if (/DELETE FROM property_alert_sends/.test(sql)) return undefined;
      if (/UPDATE property_alerts SET last_notified_at/.test(sql)) {
        updates.push({ id: params[0], at: params[1] });
        return { id: params[0], last_notified_at: params[1] };
      }
      throw new Error(`fake pool — မ မျှော်လင့်သော q1: ${sql.slice(0, 60)}`);
    },
  };
  return pool;
}

describe('runAlertJob — last_notified_at watermark', () => {
  test('ပို့ မ အောင် (notify ⇒ false) လျှင် watermark မ တင်ရ · sent 0', async () => {
    const pool = fakePool({ properties: [property(10, 0)], alerts: [alert(1)] });
    const result = await runAlertJob({
      query: pool.query,
      q1: pool.q1,
      notify: async () => false, // SMTP မ ရှိ / Telegram ကျ ကဲ့သို့
    });

    assert.deepEqual(result, { checked: 1, sent: 0 });
    assert.deepEqual(pool.updates, [], 'ပို့ မ အောင်ဘဲ last_notified_at တင်ခဲ့သည် ⇒ စာရင်း ပျောက်မည်');
  });

  test('ပို့ အောင် (notify ⇒ true) မှ watermark တင် — ပို့ခဲ့သည့် အနောက်ဆုံး စာရင်း၏ created_at', async () => {
    const pool = fakePool({
      properties: [property(10, 0), property(11, 3)],
      alerts: [alert(1)],
    });
    const seen = [];
    const result = await runAlertJob({
      query: pool.query,
      q1: pool.q1,
      notify: async (_a, p) => { seen.push(p.id); return true; },
    });

    assert.deepEqual(seen, [10, 11], 'စာရင်း ၂ ခုလုံး ပို့ရမည်');
    assert.equal(result.sent, 2);
    assert.equal(pool.updates.length, 1, 'subscription ၁ ခုအတွက် UPDATE ၁ ကြိမ်သာ');
    assert.equal(pool.updates[0].id, 1);
    assert.equal(
      new Date(pool.updates[0].at).toISOString(),
      at(3).toISOString(),
      'watermark သည် အနောက်ဆုံး ပို့ခဲ့သည့် စာရင်း၏ created_at ဖြစ်ရမည် (now() မ ဟုတ်)'
    );
  });
});
