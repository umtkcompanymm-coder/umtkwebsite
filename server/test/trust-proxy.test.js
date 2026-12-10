// ============================================================
//  🌐 S-R4 — `trust proxy` စစ်ဆေးချက်
//
//  ပြင်သည့် bug — `TRUST_PROXY=true` ကို `app.set('trust proxy', true)` ဖြစ်
//  သုံးခဲ့သဖြင့် hop အားလုံး ယုံသည် ⇒ XFF ဘယ်ဘက်ဆုံး (client ပေးပို့သည့် အတု)
//  က `req.ip` ဖြစ်သည် ⇒ rate limit · IP ban · trusted-IP OTP ကို ကျော်နိုင်သည်။
//  ယခု `true` ကို **hop 1** အဖြစ် ဖတ်သဖြင့် nginx ပေါင်းထည့်သည့် ညာဘက်ဆုံး
//  (= တကယ့် client IP) ကိုသာ ယူသည်။
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { parseTrustProxy } from '../src/lib/trustProxy.js';

// `::ffff:127.0.0.1` (dual-stack) → `127.0.0.1` — test တွင် နှိုင်းယှဉ်ရန်
function norm(ip) {
  return String(ip || '').replace(/^::ffff:/i, '');
}

/**
 * trust proxy setting ဖြင့် mini app တစ်ခု တင်၍ `/ip` ကို တောင်းပြီး `req.ip` ကို ပြန်ယူသည်။
 * @param {import('express').Application['settings']['trust proxy']|undefined} setting
 * @param {string} xff — `X-Forwarded-For` header တန်ဖိုး
 */
async function requestIp(setting, xff = '') {
  const app = express();
  if (setting !== undefined) app.set('trust proxy', setting);
  app.get('/ip', (req, res) => res.json({ ip: req.ip }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const headers = xff ? { 'X-Forwarded-For': xff } : {};
    const r = await fetch(`http://127.0.0.1:${server.address().port}/ip`, { headers });
    return norm((await r.json()).ip);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

// ---------------- unit — env တန်ဖိုး → setting ----------------

test('parseTrustProxy — မထားရ/false/0 → ပိတ်', () => {
  assert.equal(parseTrustProxy(undefined), false);
  assert.equal(parseTrustProxy(''), false);
  assert.equal(parseTrustProxy('   '), false);
  assert.equal(parseTrustProxy('false'), false);
  assert.equal(parseTrustProxy('0'), false);
});

test("parseTrustProxy — 'true' ကို hop 1 သာ (hop အားလုံး မဟုတ်)", () => {
  assert.equal(parseTrustProxy('true'), 1);
  assert.equal(parseTrustProxy(' true '), 1);
});

test('parseTrustProxy — hop အရေအတွက်', () => {
  assert.equal(parseTrustProxy('1'), 1);
  assert.equal(parseTrustProxy('2'), 2);
  assert.equal(parseTrustProxy('3'), 3);
});

test('parseTrustProxy — subnet/IP စာရင်း', () => {
  assert.deepEqual(parseTrustProxy('10.0.0.0/8, 127.0.0.1'), ['10.0.0.0/8', '127.0.0.1']);
  assert.deepEqual(parseTrustProxy('::1'), ['::1']);
});

test('parseTrustProxy — မမှန်သော တန်ဖိုး → hop 1 (fail-safe)', () => {
  assert.equal(parseTrustProxy('abc'), 1);
  assert.deepEqual(parseTrustProxy('10.0.0.0/8, junk!'), ['10.0.0.0/8']);
});

// ---------------- integration — express req.ip ----------------

test('trust proxy ပိတ်လျှင် XFF အတုကို လုံးဝ မ ယူ (ယခင် အတိုင်း)', async () => {
  const ip = await requestIp(undefined, '9.9.9.9, 203.0.113.7');
  assert.equal(ip, '127.0.0.1');
});

test('အတု XFF + hop 1 → proxy ပေါင်းထည့်သည့် ညာဘက်ဆုံး IP ကို ယူ', async () => {
  // nginx `$proxy_add_x_forwarded_for` = "9.9.9.9, <တကယ့် client>" — ညာဘက်ဆုံးကို ယူရမည်
  const ip = await requestIp(parseTrustProxy('true'), '9.9.9.9, 203.0.113.7');
  assert.equal(ip, '203.0.113.7');
});

test('ပြင်ခဲ့သည့် bug ကို သက်သေပြ — `true` (hop အားလုံး) သည် အတုကို ယူခဲ့သည်', async () => {
  // ၎င်းသည် bug ဖြစ်ကြောင်း မှတ်တမ်း — ယခု production က ဤတန်ဖိုးကို မ သုံးတော့ပါ
  const ip = await requestIp(true, '9.9.9.9, 203.0.113.7');
  assert.equal(ip, '9.9.9.9');
});

test('proxy subnet စာရင်း — peer က စာရင်းထဲ မပါလျှင် XFF ကို မ ယုံ', async () => {
  const ip = await requestIp(parseTrustProxy('10.0.0.0/8'), '9.9.9.9');
  assert.equal(ip, '127.0.0.1');
});

test('proxy subnet စာရင်း — peer ပါလျှင် ညာဘက်ဆုံး မယုံသော IP ကို client အဖြစ် ယူ', async () => {
  const ip = await requestIp(parseTrustProxy('127.0.0.1'), '9.9.9.9, 203.0.113.7');
  assert.equal(ip, '203.0.113.7');
});
