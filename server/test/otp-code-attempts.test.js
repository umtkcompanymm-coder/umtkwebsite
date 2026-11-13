// ============================================================
//  🔐 OTP code တစ်ခုအတွက် ကြိုးစားခွင့် — ၃ ကြိမ် ကန့်သတ် + ကုဒ် ပျက်စေခြင်း
//  · ယခင် lock သည် IP+username အပေါ် သာ မူတည်သဖြင့် code တစ်ခုကို အကြိမ်အရေ မ ကန့်သတ်ခဲ့ပါ
//  · ဤ test က DB ထဲ code ကို တိုက်ရိုက် ထည့်၍ verify-otp လမ်းကို စမ်းသည် (otp_enabled မလို)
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

/** admin ကို ကူးယူ၍ စမ်းသပ်မည့် user အသစ် (tracker key = IP+username ဖြစ်သဖြင့် တစ်ခုချင်း ခွဲရန်) */
async function makeUser(username) {
  await sql(
    `INSERT INTO users (username, password_hash, role, active, full_name, email)
     SELECT $1, password_hash, role, true, full_name, '' FROM users WHERE username = 'admin'`,
    [username]
  );
}

// email OTP code တစ်ခု ထည့် (သက်တမ်း ၅ မိနစ်)
async function seedCode(username, code = '123456') {
  await sql(
    `UPDATE users SET otp_method = 'email', otp_code = $1, otp_code_expires = now() + interval '5 minutes',
       otp_attempts = 0, otp_last_channel = 'email' WHERE username = $2`,
    [code, username]
  );
}

async function readOtp(username) {
  const r = await sql('SELECT otp_code, otp_code_expires, otp_attempts FROM users WHERE username = $1', [username]);
  return r.rows[0];
}

describe('OTP per-code attempts — ၃ ကြိမ် ပြည့်လျှင် ကုဒ် ပျက်', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
  });

  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  it('မှား ၁ ကြိမ် → ကျန် ၂ ကြိမ် (ကုဒ် မ ပျက်)', async () => {
    const u = 'otpcode1';
    await makeUser(u);
    await seedCode(u, '123456');
    const r = await request(port, '/api/auth/verify-otp', { method: 'POST', body: { username: u, code: '000000' } });
    assert.equal(r.status, 401);
    assert.equal(r.body.otp_attempts_left, 2);
    assert.notEqual(r.body.code_reset, true);
    const row = await readOtp(u);
    assert.equal(row.otp_code, '123456');
    assert.equal(row.otp_attempts, 1);
  });

  it('မှား ၃ ကြိမ် ပြည့် → code_reset · ကုဒ် DB မှ ဖျက် · ကုဒ်ဟောင်း လုံးဝ သုံးမရ', async () => {
    const u = 'otpcode2';
    await makeUser(u);
    await seedCode(u, '123456');
    const wrong = () => request(port, '/api/auth/verify-otp', { method: 'POST', body: { username: u, code: '000000' } });
    const r1 = await wrong();
    const r2 = await wrong();
    assert.equal(r1.body.otp_attempts_left, 2);
    assert.equal(r2.body.otp_attempts_left, 1);

    const r3 = await wrong();
    assert.equal(r3.status, 401);
    assert.equal(r3.body.code_reset, true);
    assert.equal(r3.body.otp_attempts_left, 0);
    assert.match(r3.body.error, /ကုဒ် ပျက်သွားပါပြီ/);

    const row = await readOtp(u);
    assert.equal(row.otp_code, null);
    assert.equal(row.otp_code_expires, null);
    assert.equal(row.otp_attempts, 0); // ကုဒ်အသစ် အတွက် ပြန်စ

    // မှန်ကန်သော ကုဒ်ဟောင်း ဖြင့် ပြန်ကြိုးစား — မဝင်ရ
    const again = await request(port, '/api/auth/verify-otp', { method: 'POST', body: { username: u, code: '123456' } });
    assert.equal(again.status, 401);
    assert.equal(again.cookie, null);
    // ကုဒ် မရှိတော့သဖြင့် ခန့်မှန်းစရာ မ ရှိ — ကြိုးစားမှု မ ရေတွက်ရ (attempts 0 အတိုင်း) · “ပြန်ပို့” သာ လိုသည်
    assert.equal(again.body.code_reset, true);
    assert.match(again.body.error, /သက်တမ်းကုန်/);
    const after2 = await readOtp(u);
    assert.equal(after2.otp_attempts, 0);
  });

  it('ကုဒ်အသစ် ထုတ်လျှင် attempts ပြန်သုည — ၃ ကြိမ် ပြန်ခွင့်ရ', async () => {
    const u = 'otpcode3';
    await makeUser(u);
    await seedCode(u, '654321');
    const wrong = () => request(port, '/api/auth/verify-otp', { method: 'POST', body: { username: u, code: '000000' } });
    await wrong(); await wrong();
    assert.equal((await readOtp(u)).otp_attempts, 2);
    // resend မှ ကုဒ် အသစ် ထည့်သလို တုပ (server code paths အားလုံး otp_attempts = 0 ရေးသည်)
    await sql("UPDATE users SET otp_code = '999999', otp_code_expires = now() + interval '5 minutes', otp_attempts = 0 WHERE username = $1", [u]);
    const ok = await request(port, '/api/auth/verify-otp', { method: 'POST', body: { username: u, code: '999999' } });
    assert.equal(ok.status, 200);
    assert.ok(ok.cookie, 'session cookie ရရမည်');
    const row = await readOtp(u);
    assert.equal(row.otp_code, null);
    assert.equal(row.otp_attempts, 0);
  });

  it('🔑 code ထုတ်တိုင်း budget ပြန် — resend-otp တွင် otp_attempts_left/otp_max_attempts = 3 (UI က ကြိုတင် ပြနိုင်ရန်)', async () => {
    const u = 'otpbudget1';
    await makeUser(u);
    await sql(`UPDATE users SET otp_method = 'email', email = $2 WHERE username = $1`, [u, 'otpbudget1@example.com']);
    const r = await request(port, '/api/auth/resend-otp', { method: 'POST', body: { username: u, method: 'email' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.otp_attempts_left, 3);
    assert.equal(r.body.otp_max_attempts, 3);
    // ကုဒ် ထည့်ပြီးသား + attempts 0 ပြန်စ (client ၏ 3/3 နှင့် ကိုက်)
    const otp = await readOtp(u);
    assert.equal(otp.otp_attempts, 0);
    assert.ok(otp.otp_code, 'code issued');
  });

  it('⚡ တစ်ပြိုင်နက် မှား ၃ ကြိမ် (parallel) → အရေအတွက် မ လွတ်ရ · ကုဒ် ပျက်ရမည်', async () => {
    const u = 'otpcode5';
    await makeUser(u);
    await seedCode(u, '445566');
    // SELECT → JS +1 ပုံစံ ဖြစ်လျှင် ဤ ၃ ခုက တူညီသော တန်ဖိုး (1) ကို ရေးပြီး ကုဒ် မ ပျက်ဘဲ limit ကျော်နိုင်သည်
    const results = await Promise.all([1, 2, 3].map(() => (
      request(port, '/api/auth/verify-otp', { method: 'POST', body: { username: u, code: '000000' } })
    )));
    assert.deepEqual(results.map((r) => r.status), [401, 401, 401]);
    const row = await readOtp(u);
    assert.equal(row.otp_code, null, '၃ ကြိမ် ပြည့်သဖြင့် ကုဒ် DB မှ ဖျက်ရမည်');
    assert.equal(row.otp_attempts, 0);
    assert.equal(results.filter((r) => r.body.code_reset === true).length, 1, 'reset သည် တစ်ကြိမ်သာ');
    assert.deepEqual(results.map((r) => r.body.otp_attempts_left).sort(), [0, 1, 2]);
  });

  it('📝 ၃ ကြိမ် မှား → security event (otp_code_reset) + activity log (login_otp_code_reset) နှစ်ခုလုံး မှတ်ရမည်', async () => {
    const u = 'otpcode4';
    await makeUser(u);
    await seedCode(u, '112233');
    const wrong = () => request(port, '/api/auth/verify-otp', { method: 'POST', body: { username: u, code: '000000' } });
    await wrong(); await wrong();
    const third = await wrong();
    assert.equal(third.status, 401);
    assert.equal(third.body.code_reset, true);

    // logSecurityEvent သည် fire-and-forget (microtask) — ရောက်မရောက် ခဏ စောင့်စစ်
    const waitFor = async (fn) => {
      for (let i = 0; i < 20; i += 1) {
        const v = await fn();
        if (v) return v;
        await new Promise((r) => setTimeout(r, 100));
      }
      return null;
    };
    const sec = await waitFor(async () => {
      const r = await sql(
        `SELECT action, username, entity_type, details FROM activity_logs
          WHERE entity_type = 'security' AND action = 'otp_code_reset' AND username = $1`, [u]);
      return r.rows[0] || null;
    });
    assert.ok(sec, 'security event (entity_type=security) မ မှတ်ရသေးပါ — admin က Security တွင် မ တွေ့နိုင်');
    const det = sec.details || {};
    assert.equal(det.reason, 'per_code_attempt_limit');
    assert.equal(det.username, u);
    assert.equal(det.attempts, 3);
    assert.equal(det.method, 'email');
    assert.ok(det.ip !== undefined, 'ip ပါရမည်');

    const act = await waitFor(async () => {
      const r = await sql(
        `SELECT a.action, a.details, a.user_id, u2.username FROM activity_logs a
           JOIN users u2 ON u2.id = a.user_id
          WHERE a.action = 'login_otp_code_reset' AND u2.username = $1`, [u]);
      return r.rows[0] || null;
    });
    assert.ok(act, 'activity log (login_otp_code_reset) မ မှတ်ရသေးပါ — History မှ စစ်နိုင်ရန် လိုသည်');
    assert.equal(act.username, u);
    assert.equal(act.details.reason, 'per_code_attempt_limit');
    assert.equal(act.details.attempts, 3);
    assert.equal(act.details.method, 'email');
  });
});
