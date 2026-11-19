// ============================================================
//  Login identifier · password padding helpers
//  auth.js မှ သုံးသည် · DB မလိုဘဲ unit-test လုပ်နိုင်ရန် သီးသန့် ခွဲထားသည်
//
//  (က) normalizeIdentifier — username · email · ဖုန်း တစ်ခုတည်းသော ကွက်မှ ခွဲထုတ်သည်
//      (phone: digit-only · +959/959 prefix → 0 prefix)
//  (ခ) identifierLookups — ရှာပုံ အစီအစဉ်: exact username → email → phone → case-insensitive username
//      ⚠️ ယခင် `WHERE username = $1 OR LOWER(email) = ... LIMIT 1` သည် ORDER BY မရှိသဖြင့်
//         identifier တူညီသည့် အကောင့် ၂ ခု ရှိလျှင် မည်သည့် row ပြန်မည် မ သေချာ — မှန်သော
//         စကားဝှက် ဖြင့်ပင် “မမှန်” ဖြစ်နိုင်သည် (ကြိမ်တိုင်း row အစီအစဉ် ပြောင်းနိုင်)။
//  (ဂ) passwordPaddingFix — copy/paste မှ space · ZWSP(​) · NBSP · tab ပါလာလျှင် bcrypt
//      (byte တိတိ နှိုင်း) က မှန်သည့် စကားဝှက်ကိုပင် “မမှန်” ဟု ပြတတ်သည်။
// ============================================================

// ကြည့်ရုံဖြင့် မ မြင်ရသော စာလုံးများ — space/tab/newline (\s) + ZWSP · ZWNJ · ZWJ · BOM
const EDGE = /^[\s​‌‍﻿]+|[\s​‌‍﻿]+$/g;

/** အစ/အဆုံး space (နှင့် မ မြင်ရသော စာလုံး) ဖယ်သည် — အတွင်းပိုင်း space ကို မ ထိ */
export function stripEdgePadding(value) {
  return String(value ?? '').replace(EDGE, '');
}

/**
 * စကားဝှက် အစ/အဆုံးတွင် padding ပါလျှင် **ဖယ်ထားသည့် ဗားရှင်း** ကို ပြန်၊ မပါလျှင် '' ပြန်။
 * ခေါ်သူက raw ဖြင့် မ ကိုက်မှ ဤ ဗားရှင်း ဖြင့် ထပ်စစ်သည် (padding ကြောင့် ဖြစ်ခြင်း/မခြင်း ခွဲရန်)။
 */
export function passwordPaddingFix(password) {
  const raw = String(password ?? '');
  const fixed = stripEdgePadding(raw);
  return fixed && fixed !== raw ? fixed : '';
}

/** username · email · phone ဘယ်တစ်ခုမဆို ဖြစ်နိုင်သည့် တန်ဖိုး → { id, phone } */
export function normalizeIdentifier(raw) {
  const id = String(raw || '').trim();
  const digits = id.replace(/\D/g, '');
  // +959 775541222 → 09 775541222 (Myanmar ဖုန်း 0-prefix ပြန်ထည့်) · 09… / 959… နှစ်မျိုးလုံး
  let phone = digits;
  if (digits.startsWith('959') && digits.length > 9) phone = `0${digits.slice(2)}`;
  return { id, phone: phone.length >= 9 ? phone : null };
}

/** အစီအစဉ်အလိုက် SQL — key တိုင်း `$1` တစ်ခုတည်း လက်ခံသည် */
export const IDENTIFIER_SQL = {
  username: 'SELECT * FROM users WHERE username = $1 LIMIT 1',
  email: 'SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
  phone: 'SELECT * FROM users WHERE phone = $1 LIMIT 1',
  username_ci: 'SELECT * FROM users WHERE lower(username) = lower($1) ORDER BY id LIMIT 1',
};

/** စမ်းရမည့် အစီအစဉ် — တိကျသည်မှ ကျယ်သည်သို့ (exact username ကို အမြဲ ဦးစား) */
export function identifierLookups(raw) {
  const { id, phone } = normalizeIdentifier(raw);
  const rounds = [];
  if (id) rounds.push({ by: 'username', value: id });
  if (id) rounds.push({ by: 'email', value: id });
  if (phone) rounds.push({ by: 'phone', value: phone });
  if (id) rounds.push({ by: 'username_ci', value: id });
  return rounds;
}

/**
 * identifier ဖြင့် အကောင့် ရှာသည် — အစီအစဉ်အတိုင်း တစ်ခုချင်း (deterministic)။
 * @param {(sql: string, params: any[]) => Promise<any>} q1
 * @returns {Promise<{ user: any|null, matched: string }>}
 */
export async function findUserByIdentifier(q1, raw) {
  for (const { by, value } of identifierLookups(raw)) {
    const user = await q1(IDENTIFIER_SQL[by], [value]);
    if (user) return { user, matched: by };
  }
  return { user: null, matched: '' };
}
