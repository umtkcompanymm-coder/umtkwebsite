// ============================================================
//  Login identifier · password padding — unit test (DB မလို)
//    · lookup အစီအစဉ် တိကျခြင်း (exact username → email → phone → username_ci)
//    · copy/paste padding (space · ZWSP · NBSP · tab) ဖယ်ခြင်း
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readRouteSource } from './routeSource.js';
import {
  normalizeIdentifier, identifierLookups, IDENTIFIER_SQL,
  stripEdgePadding, passwordPaddingFix, findUserByIdentifier,
} from '../src/lib/loginIdentity.js';

describe('normalizeIdentifier', () => {
  it('trim + phone 0959/959 → 0 prefix', () => {
    assert.deepEqual(normalizeIdentifier('  09775541222 '), { id: '09775541222', phone: '09775541222' });
    assert.equal(normalizeIdentifier('+959775541222').phone, '09775541222');
    assert.equal(normalizeIdentifier('09-775 541 222').phone, '09775541222');
  });
  it('username (စာလုံး) ဖြစ်လျှင် phone null', () => {
    assert.deepEqual(normalizeIdentifier('admin'), { id: 'admin', phone: null });
  });
});

describe('identifierLookups', () => {
  it('အစီအစဉ် — exact username ကို အမြဲ ဦးစား', () => {
    const rounds = identifierLookups('admin');
    assert.deepEqual(rounds.map((r) => r.by), ['username', 'email', 'username_ci']);
  });
  it('ဖုန်းဖြစ်လျှင် phone round ပါ', () => {
    const rounds = identifierLookups('09775541222');
    assert.deepEqual(rounds.map((r) => r.by), ['username', 'email', 'phone', 'username_ci']);
  });
  it('key တိုင်းအတွက် SQL ရှိရမည်', () => {
    for (const r of identifierLookups('admin')) assert.ok(IDENTIFIER_SQL[r.by]);
  });
});

describe('findUserByIdentifier', () => {
  it('ပထမဆုံး ရှာတွေ့သည့် round တွင် ရပ် (email ကို username ထက် မ ဦးစား)', async () => {
    const seen = [];
    const user = await findUserByIdentifier(async (sql, params) => {
      seen.push(params[0]);
      return null;
    }, 'a@b.com');
    assert.equal(user.user, null);
    assert.equal(seen.length, 3); // username · email · username_ci
  });
  it('username တွင် တွေ့လျှင် တစ်ကြိမ်တည်း ရပ်', async () => {
    let calls = 0;
    const res = await findUserByIdentifier(async () => { calls += 1; return { id: 7 }; }, 'admin');
    assert.equal(res.matched, 'username');
    assert.equal(res.user.id, 7);
    assert.equal(calls, 1);
  });
});

describe('auth.js — padding ကိုက်လျှင် ဝင်ခွင့် (400 ဖြင့် မ တားရ)', () => {
  // 2026-12-02 — auth.js ကို routes/auth/ ဖိုဒါ အဖြစ် ခွဲထုတ်သဖြင့် shim + module များ ပေါင်းဖတ်သည်
  const src = readRouteSource('auth');

  it('padding ဖယ်သည့် ဗားရှင်း ကိုက်လျှင် login အောင် + `password_padded` flag ပြန်', () => {
    assert.match(src, /paddedLogin\s*=\s*true/);
    assert.match(src, /password_padded:\s*true/);
  });

  it('ယခင် 400 password_padded တားဆီးမှု မ ကျန်ရ', () => {
    assert.doesNotMatch(src, /code:\s*'password_padded'/);
  });

  it('SEE: passwordPaddingFix ကို import လုပ်ထားရမည် (padding ဖယ်သည့် ဗားရှင်း စစ်ရန်)', () => {
    assert.match(src, /passwordPaddingFix/);
  });
});

describe('stripEdgePadding / passwordPaddingFix', () => {
  it('space · tab · newline · ZWSP · NBSP ဖယ်သည်', () => {
    assert.equal(stripEdgePadding(' Pass@123 '), 'Pass@123');
    assert.equal(stripEdgePadding('\tPass@123\n'), 'Pass@123');
    assert.equal(stripEdgePadding('\u200bPass@123'), 'Pass@123');
    assert.equal(stripEdgePadding('Pass@123\u00a0'), 'Pass@123');
  });
  it('အတွင်းပိုင်း space ကို မ ထိ', () => {
    assert.equal(stripEdgePadding('Pass 123'), 'Pass 123');
  });
  it('padding မပါလျှင် passwordPaddingFix သည် ဗလာ စာသား ပြန် (ထပ်စစ်စရာ မလို)', () => {
    assert.equal(passwordPaddingFix('Pass@123'), '');
    assert.equal(passwordPaddingFix(''), '');
  });
  it('padding ပါလျှင် ဖယ်ထားသည့် ဗားရှင်း ပြန်', () => {
    assert.equal(passwordPaddingFix('Pass@123 '), 'Pass@123');
    assert.equal(passwordPaddingFix('\u200bPass@123'), 'Pass@123');
  });
});
