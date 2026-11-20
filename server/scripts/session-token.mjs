#!/usr/bin/env node
// ============================================================
//  🔑 တိုင်းတာရေး အတွက် session token (Bearer) ကို **ခေတ္တ** ထုတ်ပေးသည်
// ------------------------------------------------------------
//  ⚠️⚠️ လုံခြုံရေး သတိပေးချက် — ဤ script သည် **OTP / 2FA ကို ကျော်ပြီး** session အသစ်
//      တစ်ခု ဖန်တီးသည် (password/OTP ကို မ လို)။ ထို့ကြောင့် —
//        ① production ဟု မှတ်မိသည့် စက်တွင် `--allow-prod` မ ပါဘဲ **ငြင်းသည်** (exit 2)
//           · NODE_ENV/APP_ENV/ENVIRONMENT = production · သို့မဟုတ် cwd က /opt/realestate · /var/www
//        ② ထုတ်လိုက်သည့် token တိုင်း (`session_token_mint`) နှင့် ငြင်းလိုက်သည့် ကြိုးစားမှု
//           တိုင်း (`session_token_denied`) ကို `activity_logs` သို့ မှတ်သည် (activity log UI တွင် မြင်)
//      အပြည့်အစုံ — docs/EXPORT-LATENCY-PROD.md §3 B
//
//  သုံးပုံ (server ပေါ်):
//    node scripts/session-token.mjs --username admin --ttl 15 --yes --allow-prod
//    → /root/.export-token (0600) · `user_sessions` row အသစ် တစ်ခု
//    node scripts/session-token.mjs --revoke-file /root/.export-token
//    → ထို session ဖျက် (token ချက်ချင်း သေ) — revoke ကို gate မ လို (လုံခြုံရေး ပိုကောင်းသည့် လမ်း)
//
//  ⚠️ token သည် ထို user ၏ **အပြည့်အဝ** ခွင့်ပြုချက် — ≤ 60 မိနစ် သာ၊ ပြီးလျှင် revoke လုပ်ပါ။
//     `user_sessions.user_agent` တွင် `export-latency (session-token.mjs)` ဟု ကျန်မည် (audit)။
// ============================================================
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { pool, q1, query } from '../src/db.js';
import { getSecret } from '../src/middleware/auth.js';
import { logActivity } from '../src/lib/audit.js';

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
/** production တွင် OTP/2FA bypass ကို သိသိကြီး ခွင့်ပြုရန် (audit မှတ်မည်) */
const ALLOW_PROD = argv.includes('--allow-prod');

/** production အဖြစ် မှတ်မိစေသည့် လက္ခဏာများ — တွေ့လျှင် gate က ပိတ်မည် */
const PROD_ENV_KEYS = ['NODE_ENV', 'APP_ENV', 'ENVIRONMENT'];
const PROD_MARKERS = ['/opt/realestate', '/var/www'];
function prodReasons() {
  const reasons = [];
  for (const k of PROD_ENV_KEYS) {
    if (String(process.env[k] || '').toLowerCase() === 'production') reasons.push(`${k}=production`);
  }
  const cwd = process.cwd();
  if (PROD_MARKERS.some((p) => cwd === p || cwd.startsWith(p + path.sep) || cwd.startsWith(p + '/'))) {
    reasons.push(`cwd=${cwd}`);
  }
  return reasons;
}

/**
 * production gate — `--allow-prod` မ ပါလျှင် ငြင်းပြီး audit မှတ်သည် (exit 2)
 * @returns {Promise<{prod: boolean, reasons: string[]}>}
 */
async function prodGate(username) {
  const reasons = prodReasons();
  const prod = reasons.length > 0;
  if (!prod || ALLOW_PROD) return { prod, reasons };

  console.error('❌ ဤစက်ကို production အဖြစ် မှတ်မိသည် — session token သည် OTP/2FA ကို ကျော်သည်။');
  console.error(`   အကြောင်းရင်း : ${reasons.join(' · ')}`);
  console.error('   ခွင့်ပြုချက် ရှိကြောင်း သေချာမှ `--allow-prod` ထည့်ပါ (audit log တွင် မှတ်မည်)။');
  // ငြင်းလိုက်သည့် ကြိုးစားမှုကိုပါ မှတ် — ဘယ်သူ/ဘယ်က မ ခွင့်ပြုဘဲ ထုတ်ရန် စမ်းသည်ကို မြင်ရ
  await logActivity({ id: null, username: username || 'unknown' }, 'session_token_denied', 'security', null, {
    reasons,
    host: os.hostname(),
    pid: process.pid,
    out_file: OUT_FILE,
  });
  process.exit(2);
}

async function revoke() {
  const token = fs.readFileSync(REVOKE_FILE, 'utf8').trim();
  const payload = jwt.decode(token) || {};
  const res = await query('DELETE FROM user_sessions WHERE token_jti = $1', [payload.jti || '']);
  console.log(`🔒 revoked — jti ${String(payload.jti).slice(0, 8)}… · rows=${res.rowCount ?? 0}`);
  await logActivity({ id: null, username: 'session-token.mjs' }, 'session_token_revoke', 'security', null, {
    jti: String(payload.jti || '').slice(0, 8),
    rows: res.rowCount ?? 0,
    host: os.hostname(),
  });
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
  // ⚠️ production gate — ဤနေရာမှ အောက်သို့ ဆက်လျှင် token တကယ် ထုတ်မည်
  const gate = await prodGate(USERNAME);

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
  // session row — user_agent တွင် prod bypass ဖြင့် ထုတ်ကြောင်း ပါစေ (browser session နှင့် ခွဲမြင်ရ)
  const userAgent = `export-latency (session-token.mjs${gate.prod ? ' · --allow-prod' : ''})`;
  await q1(
    'INSERT INTO user_sessions (user_id, token_jti, user_agent, ip) VALUES ($1,$2,$3,$4)',
    [user.id, jti, userAgent, '127.0.0.1']
  );
  // 📝 audit — OTP/2FA bypass ဖြင့် session ထုတ်လိုက်သည့် အချက်ကို activity_logs တွင် အမြဲ မှတ်
  await logActivity({ id: user.id, username: user.username }, 'session_token_mint', 'security', null, {
    prod: gate.prod,
    allow_prod: ALLOW_PROD,
    ttl_min: TTL_MIN,
    jti: jti.slice(0, 8),
    out_file: OUT_FILE,
    host: os.hostname(),
    pid: process.pid,
  });
  fs.mkdirSync(dirOf(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, token, { mode: 0o600 });
  console.log('✅ session token ထုတ်ပြီ (တန်ဖိုးကို screen/log တွင် မ ပြပါ)');
  console.log(`   user   : ${user.username} (${user.role})`);
  console.log(`   jti    : ${jti.slice(0, 8)}…`);
  console.log(`   ttl    : ${TTL_MIN} မိနစ်`);
  console.log(`   file   : ${OUT_FILE} (0600 · ${token.length} bytes)`);
  console.log(`   audit  : activity_logs → session_token_mint${gate.prod ? ' (prod · --allow-prod)' : ''}`);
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
