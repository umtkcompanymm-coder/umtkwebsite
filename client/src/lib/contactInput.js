// 📧📞 Email / ဖုန်းနံပါတ် input — **အင်္ဂလိပ် (Latin) စာလုံး/ဂဏန်းသာ** လက်ခံသည်။
//
// ဘာကြောင့်လဲ — အကောင့်ဖွင့်ချိန် (ကုမ္ပဏီ/အကျိုးဆောင် · ဝယ်သူ/ငှားသူ) email/ဖုန်း ကွက်များတွင်
// မြန်မာစာ (သို့) အခြား ဘာသာစကား ရိုက်မိလျှင် —
//   · email သည် server ၏ /^[^\s@]+@[^\s@]+\.[^\s@]+$/ စစ်ဆေးမှုတွင် ကျရှုံး၍ ခလုတ် ပိတ်နေမည် (ဘာကြောင့်မှန်း မသိ)
//   · ဖုန်းနံပါတ်တွင် မြန်မာ ဂဏန်း (၀၉…) ရိုက်မိလျှင် နံပါတ် အဖြစ် အသိအမှတ် မပြုနိုင်
// ထို့ကြောင့် **ရိုက်ချင်းနှင့်** ခွင့်မပြုသော စာလုံးများကို ဖြုတ်သည် (paste လုပ်လျှင်လည်း ဖြုတ်)။
//
// ⚠️ server စည်းမျဉ်းနှင့် တူညီရမည် (server/src/routes/auth.js — register):
//    · email  — /^[^\s@]+@[^\s@]+\.[^\s@]+$/  (@ မဖြစ်မနေ + ဒိုမိန်း အစက်)
//    · ဖုန်း  — /^(09\d{7,9}|959\d{7,9})$/  (မြန်မာ ၀၉ / +၉၅၉)
//    → client/src/lib/contactInput.test.js က ကာထားသည်

const MYANMAR_DIGITS = '၀၁၂၃၄၅၆၇၈၉';

// မြန်မာ ဂဏန်း (၀-၉) → အင်္ဂလိပ် (0-9)
export function toLatinDigits(v) {
  return String(v ?? '').replace(/[၀-၉]/g, (d) => String(MYANMAR_DIGITS.indexOf(d)));
}

// Email — အင်္ဂလိပ် စာလုံး/ဂဏန်း + `@ . _ % + - '` သာ လက်ခံ
// (space · မြန်မာစာ · emoji · အခြား ဘာသာစကား အားလုံး ဖြုတ်)
export function sanitizeEmailInput(v) {
  return toLatinDigits(v).replace(/[^A-Za-z0-9@._%+'-]/g, '');
}

// ဖုန်းနံပါတ် — အင်္ဂလိပ် ဂဏန်း + အစ `+` + space/`-` သာ (မြန်မာဂဏန်း ဖြစ်လျှင် အင်္ဂလိပ်ဂဏန်း ပြောင်း)
export function sanitizePhoneInput(v) {
  const s = toLatinDigits(v).replace(/[^+0-9\s-]/g, '');
  const plus = s.startsWith('+'); // အစတွင် + ရှိမှ ထားမည် (အလယ် + များ ဖြုတ်)
  const body = s.replace(/\+/g, '');
  return (plus ? '+' : '') + body.slice(0, 18);
}

// Email ပုံစံ — @ နှင့် ဒိုမိန်း အစက် ပါရမည် (server regex နှင့် တူ)
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmailLike = (v) => EMAIL_RE.test(String(v ?? '').trim());
// @ ပါ/မပါ — error message ခွဲပြရန် (@ မပါလျှင် သီးသန့် သတိပေးချက်)
export const hasAt = (v) => String(v ?? '').includes('@');

// မြန်မာ ဖုန်းနံပါတ် — 09xxxxxxxxx / +959xxxxxxxxx (space/dash/paren လွတ်)
// (ယခင် — Login.jsx အတွင်းတွင်သာ ရှိခဲ့သည် · portal settings/ဆက်တင်များတွင်ပါ တူတူ သုံးနိုင်ရန် ဤနေရာသို့ ရွှေ့)
export const isMyanmarPhone = (v) => /^(09\d{7,9}|959\d{7,9})$/.test(String(v || '').replace(/[^0-9]/g, ''));
