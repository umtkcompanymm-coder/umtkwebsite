// 📧📞 Email / ဖုန်း input sanitizer — အင်္ဂလိပ်သာ · email တွင် @ မဖြစ်မနေ (server regex နှင့် တူညီမှု)
import { describe, expect, it } from 'vitest';
import {
  toLatinDigits, sanitizeEmailInput, sanitizePhoneInput,
  isEmailLike, hasAt, isMyanmarPhone, EMAIL_RE,
} from './contactInput.js';
// 🔒 wiring guard — form များ တကယ် ချိတ်ထားကြောင်း (ကွက်အသစ် ထည့်ပြီး sanitizer မေ့ရင် ဖမ်း)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = (p) => readFileSync(path.join(SRC, p), 'utf8');

describe('toLatinDigits — မြန်မာ ဂဏန်း → အင်္ဂလိပ်', () => {
  it('၀-၉ ကို 0-9 သို့ ပြောင်းသည်', () => {
    expect(toLatinDigits('၀၉၄၄၄၄၄၄၄၄၄')).toBe('09444444444');
    expect(toLatinDigits('၁၂၃')).toBe('123');
    expect(toLatinDigits('09-၄၄၄')).toBe('09-444'); // အင်္ဂလိပ်နှင့် ရောနှောလည်း ရ
  });
});

describe('sanitizeEmailInput — အင်္ဂလိပ် စာလုံးသာ', () => {
  it('မြန်မာစာ ရိုက်မိလျှင် ဖြုတ်သည် (email အလုပ်လုပ်နိုင်ရန်)', () => {
    expect(sanitizeEmailInput('မောင်မောင်@gmail.com')).toBe('@gmail.com');
    expect(sanitizeEmailInput('aungကyaw@test.com')).toBe('aungyaw@test.com');
  });

  it('space · emoji · အခြား ဘာသာစကား ဖြုတ်သည်', () => {
    expect(sanitizeEmailInput(' you@gmail.com ')).toBe('you@gmail.com');
    expect(sanitizeEmailInput('you@gmail.com😀')).toBe('you@gmail.com');
    expect(sanitizeEmailInput('山田@test.com')).toBe('@test.com');
    expect(sanitizeEmailInput('a\tb@c.com')).toBe('ab@c.com');
  });

  it('email တွင် တရားဝင် ခွင့်ပြုသော စာလုံးများ မပျောက်', () => {
    expect(sanitizeEmailInput("first.last+tag_1%test-2'x@sub.domain.co")).toBe("first.last+tag_1%test-2'x@sub.domain.co");
    expect(sanitizeEmailInput('A9@B.com')).toBe('A9@B.com');
  });

  it('မြန်မာ ဂဏန်းပါလျှင် အင်္ဂလိပ်ဂဏန်း ပြောင်း', () => {
    expect(sanitizeEmailInput('user၁၂@test.com')).toBe('user12@test.com');
  });
});

describe('sanitizePhoneInput — ဂဏန်း + အစ +', () => {
  it('မြန်မာ ဂဏန်းနှင့် စာလုံး ရောနှောလျှင် ဂဏန်းအဖြစ် ပြောင်း/ဖြုတ်', () => {
    expect(sanitizePhoneInput('၀၉၄၄၄၄၄၄၄၄၄')).toBe('09444444444');
    expect(sanitizePhoneInput('09 444 444 444')).toBe('09 444 444 444');
    expect(sanitizePhoneInput('+၉၅၉၄၄၄၄၄၄၄၄')).toBe('+95944444444');
    expect(sanitizePhoneInput('မောင်မောင်0944444')).toBe('0944444');
  });

  it('အလယ်တွင် + ပါလျှင် ဖြုတ်သည် · အစ + ကို ထားသည်', () => {
    expect(sanitizePhoneInput('+95+9+444')).toBe('+959444');
    expect(sanitizePhoneInput('09+444')).toBe('09444');
    expect(sanitizePhoneInput('-09')).toBe('-09'); // dash ခွင့်ပြု (server က [^0-9] ဖြုတ်သည်)
  });

  it('ရှည်လွန်းလျှင် ဖြတ်သည် (18)', () => {
    expect(sanitizePhoneInput('0'.repeat(30)).length).toBe(18);
  });
});

describe('email စစ်ဆေးမှု — @ မဖြစ်မနေ', () => {
  it('@ မပါလျှင် အလုပ်မလုပ်', () => {
    expect(hasAt('yougmail.com')).toBe(false);
    expect(isEmailLike('yougmail.com')).toBe(false);
    expect(isEmailLike('aung@gmail')).toBe(false); // ဒိုမိန်း အစက် မပါ
    expect(isEmailLike('a@b.c')).toBe(true);
    expect(isEmailLike('you@gmail.com')).toBe(true);
  });

  it('server regex နှင့် တူညီသည် (auth register)', () => {
    expect(EMAIL_RE.source).toBe('^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$');
  });
});

describe('မြန်မာ ဖုန်းနံပါတ် စစ်ဆေးမှု', () => {
  it('09xxxxxxxxx / +959xxxxxxxxx သာ တရားဝင်', () => {
    expect(isMyanmarPhone('09444444444')).toBe(true);
    expect(isMyanmarPhone('+959444444444')).toBe(true);
    expect(isMyanmarPhone('09 444 444 444')).toBe(true);
    expect(isMyanmarPhone('12345')).toBe(false);
    expect(isMyanmarPhone('')).toBe(false);
  });
});

describe('contactInput wiring — အကောင့်ဖွင့်/ဆက်တင် ဖောင်များ', () => {
  it('Login.jsx — email/ဖုန်း ကွက် ၅ ခုလုံး sanitizer ဖြတ်သည်', () => {
    const f = src('pages/Login.jsx');
    expect(f).toContain("from '../lib/contactInput.js'");
    expect(f).toContain('setForgotEmail(sanitizeEmailInput(');
    expect(f.match(/setContact\(setReg\)\('email'\)/g) || []).toHaveLength(2); // customer + agent
    expect(f.match(/setContact\(setReg\)\('phone'\)/g) || []).toHaveLength(2);
    expect(f).not.toContain("set(setReg)('email')");
    expect(f).not.toContain("set(setReg)('phone')");
    // email regex ကို ဤဖိုင်တွင် ထပ်မရေးရ — contactInput.js တစ်နေရာတည်းမှ
    expect(f).not.toContain('/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/');
  });

  it('Login.jsx — @ မပါလျှင် သီးသန့် သတိပေးချက် + English-only မှတ်စု (ဖောင် ၂ ခု)', () => {
    const f = src('pages/Login.jsx');
    expect(f).toContain('!hasAt(reg.email)');
    expect(f.match(/Email တွင် @ ပါရမည် — ဥပမာ you@gmail.com/g) || []).toHaveLength(2);
    expect(f.match(/English စာလုံးသာ — မြန်မာစာ ရိုက်၍ မရပါ/g) || []).toHaveLength(2);
  });

  it('Login.jsx — @ မပါလျှင် ဆက်လုပ်ခွင့် မပြု (submit button gate)', () => {
    const f = src('pages/Login.jsx');
    expect(f).toContain('const emailOk = isEmailLike(reg.email)'); // agent step 1
    expect(f).toContain('? isEmailLike(reg.email)');              // customer email mode
    expect(f).toContain('disabled={!custValid || busy}');
    expect(f).toContain('disabled={!step1Valid}');
  });

  it('PortalSettings.jsx — ဖုန်း/Email ကွက် sanitizer ဖြတ်သည်', () => {
    const f = src('pages/portal/PortalSettings.jsx');
    expect(f).toContain("from '../../lib/contactInput.js'");
    expect(f).toContain("setContact('phone')");
    expect(f).toContain("setContact('email')");
    expect(f).not.toContain("onChange={set('email')}");
    expect(f).not.toContain("onChange={set('phone')}");
  });
});
