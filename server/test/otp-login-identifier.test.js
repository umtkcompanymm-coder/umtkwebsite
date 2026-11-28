// ============================================================
//  🔑 OTP screen — login identifier (username · email · ဖုန်း)
//  · login သည် identifier သုံးမျိုးလုံးဖြင့် ဝင်ခွင့်ပြုသည်၊ သို့သော် verify-otp/resend-otp က
//    ယခင် `username` column အတိအကျသာ ရှာခဲ့သဖြင့် **email ဖြင့် ဝင်သူ** သည် —
//    ① မှန်ကန်သော code ထည့်လျှင်ပင် “Code မမှန်” (attempts မတိုး · ကုဒ် မ ပျက်)
//    ② “ကုဒ် ပြန်ပို့” နှိပ်လျှင် တိတ်တိတ် ဘာမှ မ လုပ်ဘဲ ok သာ ပြန် (code မ ရောက်)
//    ခဲ့သည်။ ဤ test က ထို နှစ်လမ်းလုံးကို email identifier ဖြင့် စစ်သည်။
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { setupTestDb, dropTestDb, startTestServer, stopTestServer, testDbUrl, request } from './helpers.js';

let port;

async function sql(query, params = []) {
  const c = new pg.Client({ connectionString: testDbUrl() });
  await c.connect();
  try { return await c.query(query, params); } finally { await c.end(); }
}

const EMAIL = 'otp-identifier@example.com';
const USERNAME = 'otpid1';
const CODE = '482913';

describe('OTP verify/resend — email identifier (login နှင့် တူညီ)', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    // admin ကို ကူးယူ၍ email ပါသော user အသစ် (password/role မ ပြောင်း)
    await sql(
      `INSERT INTO users (username, password_hash, role, active, full_name, email, otp_method)
       SELECT $1, password_hash, role, true, full_name, $2, 'email' FROM users WHERE username = 'admin'`,
      [USERNAME, EMAIL]
    );
  });

  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  it('email ဖြင့် ပို့သော code ကို email identifier ဖြင့် အတည်ပြုနိုင်ရမည်', async () => {
    await sql(
      `UPDATE users SET otp_code = $1, otp_code_expires = now() + interval '5 minutes', otp_attempts = 0
        WHERE username = $2`,
      [CODE, USERNAME]
    );
    const r = await request(port, '/api/auth/verify-otp', {
      method: 'POST',
      body: { username: EMAIL, code: CODE },
    });
    assert.equal(r.status, 200, `email identifier ဖြင့် OTP အတည်ပြုနိုင်ရမည် — ရ: ${r.status} ${JSON.stringify(r.body)}`);
    assert.ok(r.cookie, 'session cookie ရရမည်');
    const row = await sql('SELECT otp_code FROM users WHERE username = $1', [USERNAME]);
    assert.equal(row.rows[0].otp_code, null, 'အောင်ပြီးလျှင် ကုဒ် ဖျက်ရမည်');
  });

  it('email identifier ဖြင့် “ကုဒ် ပြန်ပို့” လျှင် အကောင့် ရှာတွေ့ပြီး ကုဒ်အသစ် ထုတ်ရမည်', async () => {
    // rate limit — ဤ test process ထဲ ပထမဆုံး resend (IP တစ်ခုလျှင် ၃၀ စက္ကန့် ၁ ကြိမ်)
    const r = await request(port, '/api/auth/resend-otp', {
      method: 'POST',
      body: { username: EMAIL, method: 'email' },
    });
    assert.equal(r.status, 200, `resend မအောင်မြင်: ${r.status} ${JSON.stringify(r.body)}`);
    // user မ တွေ့လျှင် generic `{ ok, method }` သာ ပြန်သည် — budget field မပါ
    // ⇒ `otp_attempts_left` ပါလာခြင်းက အကောင့် ရှာတွေ့၍ ကုဒ်အသစ် ထုတ်ခဲ့ကြောင်း အတည်ပြုသည်
    assert.equal(r.body.otp_attempts_left, 3, 'email identifier ဖြင့် resend က အကောင့် ရှာတွေ့ရမည် (generic ok မ ဖြစ်ရ)');
    const row = await sql('SELECT otp_code FROM users WHERE username = $1', [USERNAME]);
    assert.ok(row.rows[0].otp_code, 'ကုဒ်အသစ် ထုတ်ထားရမည်');
  });
});
