// Monetization — Agent စာရင်းသွင်းဝန်ဆောင်မှု (Subscription model)
// ---------------------------------------------------------------
// ကုမ္ပဏီက ငွေကောက်ခံမည့်အချိန်ကို မိမိသဘောကျချိန်တွင်မှ စနိုင်ရန် ပုံစံ ၃ မျိုး ရွေးနိုင်သည်
// (Admin → ဆက်တင် → စနစ်ဆက်တင်များ → Monetization):
//
//   monetization_mode         = 'free'   → အားလုံး အခမဲ့ — agent တိုင်း တိုက်ရိုက် ဆက်သွယ်ရနိုင်သည်
//                             = 'trial'  → free_until နေ့အထိ အားလုံး အခမဲ့ — နောက်ပိုင်း 'paid' အတိုင်း သက်ရောက်သည်
//                             = 'paid'   → လစဉ်ကြေး (plan_tier='paid' + plan_until) ပေးထားသော agent သာ
//                                          ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်သည် — မပေးရသေးသူ → Company မှတဆင့်
//   monetization_free_until   = trial ကာလ ဆုံးမည့်ရက် (YYYY-MM-DD)
//   plan_price_monthly        = လစဉ်ကြေး (ပြသရန် — ငွေကောက်ခံခြင်းကို နောက်ပိုင်း payment gateway ဖြင့် ချိတ်ဆက်မည်)
//
// isEffectivelyPaid(user, cfg) — agent ကို ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်ခွင့်ရှိမရှိ
// (mode='free' / trial ကာလအတွင်း ဆိုလျှင် user မလို — အားလုံး အခွင့်ရသည်)

import { query } from '../db.js';

const MONETIZATION_KEYS = ['monetization_mode', 'monetization_free_until', 'plan_price_monthly'];

export async function getMonetizationConfig() {
  const res = await query(`SELECT key, value FROM settings WHERE key = ANY($1)`, [MONETIZATION_KEYS]);
  const map = {};
  for (const r of res.rows) map[r.key] = r.value;
  const mode = ['free', 'trial', 'paid'].includes(map.monetization_mode) ? map.monetization_mode : 'free';
  return {
    mode,
    free_until: map.monetization_free_until || '',
    price_monthly: map.plan_price_monthly || '',
  };
}

// Agent တိုက်ရိုက် ဆက်သွယ်ခွင့်ရှိမရှိ (user = agent row သို့မဟုတ် null)
export function isEffectivelyPaid(user, cfg) {
  if (!cfg) cfg = { mode: 'free' };
  if (cfg.mode === 'free') return true;
  if (cfg.mode === 'trial') {
    // free_until မသတ်မှတ်ရသေးလျှင် — trial ကာလ မစသေးဟု မှတ် → အားလုံး အခမဲ့
    if (!cfg.free_until) return true;
    return new Date() < new Date(cfg.free_until);
  }
  // paid mode
  if (!user) return false;
  if (!['paid', 'totally_free'].includes(user.plan_tier)) return false;
  if (!user.plan_until) return true; // သက်တမ်း အကန့်အသတ်မဲ့
  return new Date(user.plan_until) > new Date();
}
