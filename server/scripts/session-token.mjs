#!/usr/bin/env node
// ============================================================
//  🔑 တိုင်းတာရေး အတွက် session token (Bearer) ကို **ခေတ္တ** ထုတ်ပေးသည်
// ------------------------------------------------------------
//  ဘာကြောင့် — authenticated export route များကို script ဖြင့် တိုင်းရန် session လိုသည်။
//  password/OTP ကို chat/log ထဲ မ ထည့်ရအောင် token ကို **file ထဲ (0600)** ရေးပြီး
//  screen တွင် တန်ဖိုး မ ပြပါ။
//
//  သုံးပုံ (server ပေါ်):
//    node scripts/session-token.mjs --username admin --ttl 15 --yes
//    → /root/.export-token (0600) · `user_sessions` row အသစ် တစ်ခု
//    node scripts/session-token.mjs --revoke-file /root/.export-token
//    → ထို session ဖျက် (token ချက်ချင်း သေ)
//
//  ⚠️ token သည် ထို user ၏ **အပြည့်အဝ** ခွင့်ပြုချက် — ≤ 60 မိနစ် သာ၊ ပြီးလျှင် revoke လုပ်ပါ။
//     `user_sessions.user_agent` တွင် `export-latency (session-token.mjs)` ဟု ကျန်မည် (audit)။
// ============================================================
import crypto from 'node:crypto';
import fs from 'node:fs';
import jwt from 'jsonwebtoken';
import { pool, q1, query } from '../src/db.js';
import { getSecret } from '../src/middleware/auth.js';

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf(name);
  return i > -1 && argv[i + 1] ? argv[i + 1] : dflt;
};
const dirOf = (p) => {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return i > 0 ? p.slice(0, i) : '.';
};

const USERNAME = String(arg('--username', '')).trim();
const TTL_MIN = Math.max(1, Math.min(60, Number(arg('--ttl', 15)) || 15));
const OUT_FILE = arg('--out', '/root/.export-token');
const REVOKE_FILE = arg('--revoke-file', '');
const CONFIRM = argv.includes('--yes');

async function revoke() {
  const token = fs.readFileSync(REVOKE_FILE, 'utf8').trim();
  const payload = jwt.decode(token) || {};
  const res = await query('DELETE FROM user_sessions WHERE token_jti = $1', [payload.jti || '']);
  console.log(`🔒 revoked — jti ${String(payload.jti).slice(0, 8)}… · rows=${res.rowCount ?? 0}`);
  try { fs.unlinkSync(REVOKE_FILE); console.log(`🗑  ${REVOKE_FILE} ဖျက်ပြီ`); } catch {}
}

async function mint() {
  if (!USERNAME) {
    console.error('❌ --username လိုသည် (ဥပမာ --username admin)');
    process.exit(1);
  }
  if (!CONFIRM) {
    console.error('❌ ဤ command သည် session credential တစ်ခု ဖန်တီးမည် — အတည်ပြုရန် --yes ထည့်ပါ');
    process.exit(1);
  }
  // ⚠️ q1() သည် **row တစ်ခုတည်း** ကို ပြန်သည် ({rows} မ ဟုတ်) — auth.js နှင့် တူ
  const user = await q1(
    'SELECT id, username, role, full_name, active FROM users WHERE lower(username) = lower($1)',
    [USERNAME]
  );
  if (!user) { console.error(`❌ user "${USERNAME}" မ တွေ့ရ`); process.exit(1); }
  if (!user.active) { console.error('❌ ဤအကောင့်ကို ပိတ်ထားသည် — token မ ထုတ်ပါ'); process.exit(1); }

  // signToken() သည် 7 ရက် သက်တမ်းဖြစ်သဖြင့် ဤနေရာတွင် payload shape တူ · သက်တမ်းတို ဖြင့် ကိုယ်တိုင် လက်မှတ်ထိုးသည်
  const jti = crypto.randomBytes(16).toString('hex');
  const token = jwt.sign(
    { id: user.id, username: user.username, role: user.role, full_name: user.full_name, jti },
    getSecret(),
    { expiresIn: `${TTL_MIN}m` }
  );
  await q1(
    'INSERT INTO user_sessions (user_id, token_jti, user_agent, ip) VALUES ($1,$2,$3,$4)',
    [user.id, jti, 'export-latency (session-token.mjs)', '127.0.0.1']
  );
  fs.mkdirSync(dirOf(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, token, { mode: 0o600 });
  console.log('✅ session token ထုတ်ပြီ (တန်ဖိုးကို screen/log တွင် မ ပြပါ)');
  console.log(`   user   : ${user.username} (${user.role})`);
  console.log(`   jti    : ${jti.slice(0, 8)}…`);
  console.log(`   ttl    : ${TTL_MIN} မိနစ်`);
  console.log(`   file   : ${OUT_FILE} (0600 · ${token.length} bytes)`);
  console.log(`   revoke : node scripts/session-token.mjs --revoke-file ${OUT_FILE}`);
}

(async () => {
  try {
    if (REVOKE_FILE) await revoke();
    else await mint();
  } finally {
    await pool.end().catch(() => {});
  }
})().catch((e) => {
  console.error('❌ session-token ကျ:', e.message);
  process.exit(1);
});
