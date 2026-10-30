// F-01 Phase 2 — JWT_SECRET rotate + verify
//   ⚠️ Run ON THE SERVER: copy this file to /opt/realestate/server/ and run it from there as root
//      (it imports ./src/db.js and writes /opt/realestate/server/.env).
//   1) temp agent user (agent role = OTP exempt) → baseline login must work
//   2) rotate JWT_SECRET in .env · restart re-app
//   3) old cookie must be 401 · fresh login must work
//   4) clear user_sessions (forces every session to sign in again) · verify the fresh cookie dies too
//   5) delete the temp user + temp files
// No secret is ever printed.

import fs from 'fs';
import crypto from 'crypto';
import { execSync } from 'child_process';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const API = 'http://127.0.0.1:3001';
const ENV_PATH = '/opt/realestate/server/.env';
const USER = 'jwtrotate-check';
const PASS_FILE = '/root/.jwt-rotate-pass';
const out = (k, v) => console.log(`   ${k}: ${v}`);

const { q1, pool } = await import('./src/db.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function healthy() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(API + '/api/health');
      if (r.ok) return true;
    } catch { /* still booting */ }
    await sleep(1000);
  }
  return false;
}

async function login(password) {
  const r = await fetch(API + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password }),
  });
  const cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  return { status: r.status, cookie, body: await r.text() };
}

// /api/auth/me always answers 200 — a dead token yields { user: null }, so check the body.
async function me(cookie) {
  const r = await fetch(API + '/api/auth/me', { headers: { cookie } });
  const body = await r.json().catch(() => ({}));
  return `${r.status} · user=${body?.user ? body.user.username : 'null'}`;
}
const isAuthed = (s) => /user=(?!null)/.test(s);

const pass = crypto.randomBytes(12).toString('base64url');
let userId = null;
let phase = 'create';

try {
  // ---------- 1) temp user ----------
  const hash = await bcrypt.hash(pass, 10);
  const row = await q1(
    `INSERT INTO users (username, password_hash, full_name, role, active)
     VALUES ($1,$2,'JWT rotate check','agent',true)
     ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'agent', active = true
     RETURNING id`,
    [USER, hash]
  );
  userId = row.id;
  fs.writeFileSync(PASS_FILE, pass, { mode: 0o600 });
  out('temp user', `id=${userId} role=agent`);

  // ---------- 2) baseline login (before rotation) ----------
  phase = 'baseline';
  const before = await login(pass);
  out('login before rotation', before.status);
  if (before.status !== 200) throw new Error('baseline login failed: ' + before.body.slice(0, 200));
  const meBefore = await me(before.cookie);
  out('me before rotation', meBefore);
  if (!isAuthed(meBefore)) throw new Error('baseline session not authenticated');

  // legacy token signed with the OLD secret (proves old tokens die after rotation)
  const envBefore = fs.readFileSync(ENV_PATH, 'utf8');
  const oldSecret = /^JWT_SECRET=(.*)$/m.exec(envBefore)?.[1];
  if (!oldSecret) throw new Error('JWT_SECRET not found in .env');
  const legacy = jwt.sign({ id: userId, username: USER, role: 'agent', jti: 'rotatecheck' }, oldSecret, { expiresIn: '7d' });

  // ---------- 3) rotate ----------
  phase = 'rotate';
  const newSecret = crypto.randomBytes(48).toString('hex');
  const bak = ENV_PATH + '.bak-jwt-' + new Date().toISOString().replace(/[:.]/g, '').slice(0, 15);
  fs.copyFileSync(ENV_PATH, bak);
  fs.chmodSync(bak, 0o600);
  fs.writeFileSync(ENV_PATH, envBefore.replace(/^JWT_SECRET=.*$/m, 'JWT_SECRET=' + newSecret), { mode: 0o600 });
  out('secret', `rotated (${oldSecret.length} → ${newSecret.length} chars) · .env backup ${bak}`);

  execSync('systemctl restart re-app', { stdio: 'inherit' });
  const up = await healthy();
  out('app after restart', up ? 'health 200' : 'HEALTH FAILED');
  if (!up) throw new Error('app did not come back healthy');

  // ---------- 4) verify old credentials are dead ----------
  phase = 'verify-old';
  const oldCookie = await me(before.cookie);
  const legacyCookie = await me('re_session=' + legacy);
  const legacyBearerRes = await fetch(API + '/api/auth/me', { headers: { authorization: 'Bearer ' + legacy } });
  const legacyBearer = await legacyBearerRes.json().catch(() => ({}));
  out('old session cookie → /api/auth/me', oldCookie);
  out('token signed with OLD secret', `cookie: ${legacyCookie} · bearer: user=${legacyBearer?.user ? legacyBearer.user.username : 'null'}`);
  if (isAuthed(oldCookie) || isAuthed(legacyCookie) || legacyBearer?.user) {
    throw new Error('OLD credential still accepted after rotation');
  }

  // ---------- 5) fresh login must work ----------
  phase = 'verify-new';
  const after = await login(pass);
  out('login after rotation', after.status);
  if (after.status !== 200) throw new Error('login after rotation failed: ' + after.body.slice(0, 200));
  const meAfter = await me(after.cookie);
  out('me after rotation', meAfter);
  if (!isAuthed(meAfter)) throw new Error('new session not authenticated');

  // ---------- 6) force every session to sign in again ----------
  phase = 'sessions';
  const cleared = await q1('DELETE FROM user_sessions RETURNING 1');
  out('user_sessions cleared', `${cleared.count ?? 0} row(s) (all devices must sign in again)`);
  out('fresh cookie after session clear', await me(after.cookie));

  console.log('\n✅ JWT_SECRET rotation complete');
} catch (e) {
  console.error(`\n❌ failed in phase "${phase}": ${e.message}`);
  process.exitCode = 1;
} finally {
  // ---------- 7) cleanup ----------
  try {
    if (userId) {
      await q1('DELETE FROM user_sessions WHERE user_id = $1', [userId]);
      await q1('DELETE FROM users WHERE id = $1 AND username = $2', [userId, USER]);
      console.log('   temp user deleted');
    }
  } catch (e) {
    console.error('   ⚠️ cleanup failed:', e.message);
  }
  try { fs.unlinkSync(PASS_FILE); } catch { /* ignore */ }
  await pool.end();
}
