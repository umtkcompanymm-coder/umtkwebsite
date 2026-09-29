// ============================================================
//  📝 Signup OTP (register_otp_enabled) — hardening tests
//  · ဖုန်းသီးသန့် customer (email မပါ) + SMS လမ်း မရှိ + Email လမ်း ရှိ →
//    "Email ထည့်ပါ" ဆိုသော လုပ်ဆောင်နိုင်သည့် အချက်ကို ပြီး အကောင့် မဖန်တီး (fail-closed)
//  · code ပို့၍မရလျှင် (SMTP ပျက်) → အကောင့် လုံးဝ မကျန်ရ
//    (active=false အကြွင်းအကျန် ကျန်ခဲ့လျှင် ထို email/ဖုန်းဖြင့် ပြန်ကြိုးစားတိုင်း 409
//     "အကောင့် ရှိပြီးသားပါ" ဖြစ်၍ လုံးဝ ပြန်မလုပ်နိုင် — dead-end)
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, stopNewestTestServer,
  testDbUrl, request, login,
} from './helpers.js';

let port;
let adminCookie;
let adminCsrf;

// test DB မှ တိုက်ရိုက် ရေတွက် — အကောင့် ကျန်/မကျန် စစ်ရန်
async function countAccounts({ email = '', phone = '' }) {
  const c = new pg.Client({ connectionString: testDbUrl() });
  await c.connect();
  const r = await c.query(
    'SELECT id, active FROM users WHERE ($1 <> \'\' AND LOWER(email) = LOWER($1)) OR ($2 <> \'\' AND phone = $2)',
    [email, phone]
  );
  await c.end();
  return r.rows;
}

async function putSettings(p, cookie, csrf, body) {
  const r = await request(p, '/api/settings', {
    method: 'PUT', cookie, csrfCookie: csrf, csrfHeader: csrf, body,
  });
  assert.equal(r.status, 200, `settings PUT မအောင်မြင်: ${JSON.stringify(r.body)}`);
}

describe('Signup OTP hardening — actionable error + no leftover account', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const a = await login(port, 'admin', 'admin123');
    adminCookie = a.cookie;
    adminCsrf = a.csrf;
  });

  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  it('ဖုန်းသီးသန့် customer + SMS ပိတ် → Email ထည့်ရန် လမ်းပြပြီး အကောင့် မဖန်တီး (fail-closed)', async () => {
    await putSettings(port, adminCookie, adminCsrf, { register_otp_enabled: '1', otp_sms_enabled: '0' });

    // 🏪 agent အကောင့်တွင် email မဖြစ်မနေ လိုပြီးသား (api.test.js က စစ်သည်) —
    // ဤနေရာတွင် channel မရှိမှုကို customer (ဖုန်းသီးသန့် ခွင့်ပြုသူ) ဖြင့် စမ်းသည်
    const phone = '09770009999';
    const r = await request(port, '/api/auth/register', {
      method: 'POST',
      body: { full_name: 'Phone Only Customer', email: '', phone, password: 'phoneonly123', account_type: 'customer' },
    });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /Email ထည့်ပါ/, 'Email ထည့်ရန် လမ်းပြရမည် (generic admin-only message မဟုတ်)');
    assert.equal(r.body.field, 'email', 'client က Email field ကို ရှာနိုင်ရန် field ပါရမည်');

    const rows = await countAccounts({ phone });
    assert.equal(rows.length, 0, 'code မပို့နိုင်လျှင် အကောင့် လုံးဝ မဖန်တီးရ');
  });

  it('SMTP ပျက် (code ပို့၍မရ) → အကောင့် မကျန်ရ · ပြန်ကြိုးစားလျှင် 409 dead-end မဖြစ်ရ', async () => {
    // MAIL_DEV_CONSOLE မပါသော server သီးသန့် — settings ထဲက SMTP config အစစ်ကို သုံးစေရ
    const p2 = await startTestServer({ MAIL_DEV_CONSOLE: '' });
    try {
      const a = await login(p2, 'admin', 'admin123');
      // port 1 = အမြဲပိတ် (ECONNREFUSED) → sendMail throw ဖြစ်မည်
      await putSettings(p2, a.cookie, a.csrf, {
        register_otp_enabled: '1', otp_sms_enabled: '0',
        smtp_enabled: '1', smtp_host: '127.0.0.1', smtp_port: '1',
        smtp_user: 'dead@test.local', smtp_pass: 'not-a-real-secret', smtp_from: 'dead@test.local',
        mail_api: '', mail_api_key: '',
      });

      const email = 'broken.smtp@example.com';
      const phone = '09770008888';
      const payload = { full_name: 'Broken SMTP', email, phone, password: 'broken12345', account_type: 'agent' };

      const r1 = await request(p2, '/api/auth/register', { method: 'POST', body: payload });
      assert.equal(r1.status, 400, `code မပို့နိုင်လျှင် 400 ရမည် (ရလဒ်: ${JSON.stringify(r1.body)})`);
      // SMTP error text (host/port/stack) user ကို မပေါက်ကြားရ — F-05 နည်းတူ
      assert.ok(!/ECONNREFUSED|ETIMEDOUT|smtp|127\.0\.0\.1/i.test(JSON.stringify(r1.body)), 'internal mail error user ဆီ မပေါ်ရ');

      const rows = await countAccounts({ email });
      assert.deepEqual(rows, [], 'code ပို့၍မရလျှင် အကောင့် (active=false အပါ) လုံးဝ မကျန်ရ');

      // ဒုတိယ အကြိမ် — 409 ("အကောင့် ရှိပြီးသားပါ") ဖြစ်လျှင် user သည် ထို email/ဖုန်းဖြင့် လုံးဝ ဆက်လုပ်နိုင်တော့မည် မဟုတ်
      const r2 = await request(p2, '/api/auth/register', { method: 'POST', body: payload });
      assert.equal(r2.status, 400, 'ပြန်ကြိုးစားမှု မဖိတ်ရ — orphan အကောင့် ကြောင့် 409 မဖြစ်ရ');
    } finally {
      await stopNewestTestServer();
    }
  });
});
