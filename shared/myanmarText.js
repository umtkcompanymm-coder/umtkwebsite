// ============================================================
//  မြန်မာစာ text helpers — Single source of truth (audit §J duplicate fix)
//  Client (client/src/lib/myanmarText.js) နှင့် Server (server/src/lib/myanmarText.js)
//  နှစ်ဖက်စလုံးက ဤဖိုင်ကို import လုပ်ရမည် — logic ကွဲ (drift) မဖြစ်ရ။
//  ဤဖိုင်သည် pure logic သာ — server (db) / browser (bundler) မှီခိုမှု မရှိ။
// ============================================================

// မြန်မာစာ စာလုံးများသာ ထည့်နိုင်ရန် — တိုင်း/မြို့နယ်/ရပ်ကွက် ကဲ့သို့ နေရာနာမည် အကွက်များအတွက်
// မြန်မာ စာလုံးများ (Unicode Myanmar block + Extended) · ဂဏန်း (၀-၉ + 0-9) · နေရာလွတ် ·
// ဘုံသင်္ကေတများ ကလွဲ၍ ကျန်အရာအားလုံး (အင်္ဂလိပ် အက္ခရာ အပါအဝင်) ကို ဖယ်ရှားသည်
const DISALLOWED = /[^\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF0-9\s()\-/.,၊။·+&#:'"]/g;

// မြန်မာစာသာ ကျန်စေရန် ဖယ်ရှားခြင်း (client input filter + server defense-in-depth)
export function myanmarOnly(v) {
  return String(v ?? '').replace(DISALLOWED, '');
}

// အင်္ဂလိပ် (Latin) အက္ခရာ ပါမပါ စစ်သည် (server-side validation)
export function hasForeignLetters(v) {
  return /[A-Za-z]/u.test(String(v ?? ''));
}
