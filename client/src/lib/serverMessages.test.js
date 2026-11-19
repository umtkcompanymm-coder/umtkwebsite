// ============================================================
//  serverErrorText — server `code` ကို i18n key သို့ ပြောင်း (en/zh UI တွင် အင်္ဂလိပ်/中文 ပေါ်ရ)
// ============================================================
import { describe, expect, it } from 'vitest';
import { serverErrorText, SERVER_ERROR_KEYS } from './serverMessages.js';

const fakeT = (k) => `T:${k}`;

describe('serverErrorText', () => {
  it('code ရှိလျှင် i18n key ဖြင့် ဘာသာပြန် (err.data.code)', () => {
    const err = { message: 'အသုံးပြုသူအမည် နှင့် စကားဝှက် ထည့်ပါ', data: { code: 'login_fields_required' } };
    expect(serverErrorText(err, fakeT)).toBe('T:' + SERVER_ERROR_KEYS.login_fields_required);
  });

  it('code ကို err.code တွင်လည် လက်ခံ', () => {
    expect(serverErrorText({ code: 'login_fields_required' }, fakeT)).toBe('T:' + SERVER_ERROR_KEYS.login_fields_required);
  });

  it('code မပါလျှင် server စာသားအတိုင်း (မူလ အပြုအမူ)', () => {
    expect(serverErrorText({ message: 'အခြား အမှား' }, fakeT)).toBe('အခြား အမှား');
    expect(serverErrorText({ data: { error: 'data error' } }, fakeT)).toBe('data error');
  });

  it('err မရှိလျှင် ဗလာ', () => {
    expect(serverErrorText(null, fakeT)).toBe('');
    expect(serverErrorText(undefined, fakeT)).toBe('');
  });
});
