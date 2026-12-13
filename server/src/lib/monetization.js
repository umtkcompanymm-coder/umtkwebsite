// Monetization — Agent စာရင်းသွင်းဝန်ဆောင်မှု (Subscription model)
// ---------------------------------------------------------------
// Plan = feature entitlements စာရင်း — Admin မှ plans table တွင် ဖန်တီး/ပြင်ဆင် လုပ်နိုင်သည်
// (coding မလို — Admin → Portal အကောင့်များ → 💳 Plan များ စီမံရန်)။
//
//   features = { direct_contact: bool, listing_limit: number|null, featured_limit: number|null }
//              (null = အကန့်အသတ်မဲ့)
//
// စနစ်အဆင့် monetization_mode က user plan ကို ကျော်လွှားနိုင်သည်
// (Admin → ဆက်တင် → စနစ်ဆက်တင်များ → Monetization):
//
//   monetization_mode         = 'free'   → အားလုံး အခမဲ့ — အားလုံး unlimited + direct contact
//                             = 'trial'  → monetization_free_until နေ့အထိ အားလုံး unlimited + direct
//                             = 'paid'   → user ၏ plan (plan_id → plans) + plan_until အတိုင်း
//   monetization_free_until   = trial ကာလ ဆုံးမည့်ရက် (YYYY-MM-DD)
//   plan_price_monthly        = စနစ်အဆင့် ပြသရန် ဈေး (plans.price_monthly က တစ်ခုချင်းစီအတွက်)
//
// သုံးရန် (အကုန် async — plans table မှ ဖတ်သည်):
//   getPlans()                                → plans စာရင်း (features normalize ပြီးသား)
//   getPlanFeatures(user, cfg)                → လက်တွေ့ကျသော feature set — { tier, label, price_monthly, ...features }
//   hasFeature(user, cfg, feature)            → boolean (ဥပမာ 'direct_contact')
//   getPlanFeatureValue(user, cfg, f)         → တန်ဖိုး (ဥပမာ listing_limit — Infinity = အကန့်အသတ်မဲ့)
//   isEffectivelyPaid(user, cfg)              → direct_contact အတွက် wrapper (နောက်ပြန် လိုက်ဖက်)
//   getEffectivePlan(user, cfg)               → user ၏ plan key

import { query } from '../db.js';

const MONETIZATION_KEYS = ['monetization_mode', 'monetization_free_until', 'plan_price_monthly', 'free_plan_unlimited_listings', 'free_plan_direct_contact', 'free_plan_featured', 'free_plan_skip_lead_unlock'];

// ============================================================
//  🎯 Fallback plans (PLAN_DEFS) — plans table မရှိသေးသော live DB အတွက်
//  (migration 011 မပြေးရသေးလျှင် — feature တန်ဖိုးများသည် seed နှင့် အတိအကျ တူညီရမည်)
// ============================================================
export const PLAN_DEFS = {
  free: {
    label: 'Free',
    features: {
      direct_contact: false,   // ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်နိုင်မှု (phone/email ပြ) — မရလျှင် Company မှတဆင့်
      listing_limit: Infinity, // လက်ရှိ Unlimited — Admin က Plan မှ ကန့်သတ်ချင်ချိန်တွင် ဂဏန်း သတ်မှတ်နိုင်သည်
      featured_limit: 0,       // featured စာရင်း မရ
    },
  },
  paid: {
    label: '⭐ Paid',
    features: {
      direct_contact: true,     // တိုက်ရိုက် ဆက်သွယ်နိုင်
      listing_limit: Infinity,  // အကန့်အသတ်မဲ့
      featured_limit: Infinity, // featured ရနိုင်
    },
  },
};

// features JSONB → JS (null = အကန့်အသတ်မဲ့ → Infinity)
export function normalizePlanFeatures(f) {
  const feat = f || {};
  const num = (v) => (v === null || v === undefined || v === '' ? Infinity : Math.max(0, Number(v) || 0));
  return {
    direct_contact: !!feat.direct_contact,
    listing_limit: num(feat.listing_limit),
    featured_limit: num(feat.featured_limit),
  };
}

export async function getMonetizationConfig() {
  const res = await query(`SELECT key, value FROM settings WHERE key = ANY($1)`, [MONETIZATION_KEYS]);
  const map = {};
  for (const r of res.rows) map[r.key] = r.value;
  const mode = ['free', 'trial', 'paid'].includes(map.monetization_mode) ? map.monetization_mode : 'free';
  return {
    mode,
    free_until: map.monetization_free_until || '',
    price_monthly: map.plan_price_monthly || '',
    free_plan_unlimited_listings: String(map.free_plan_unlimited_listings) === '1',
    free_plan_direct_contact: String(map.free_plan_direct_contact) === '1',
    free_plan_featured: String(map.free_plan_featured) === '1',
    free_plan_skip_lead_unlock: String(map.free_plan_skip_lead_unlock) === '1',
  };
}

// plans table မှ ဖတ်သည် — table မရှိသေးလျှင် (migration မပြေးရသေး) PLAN_DEFS fallback
export async function getPlans() {
  try {
    const res = await query('SELECT * FROM plans ORDER BY sort_order ASC, id ASC');
    if (res.rows.length) {
      return res.rows.map((r) => ({
        id: r.id,
        key: r.key,
        label: r.label,
        description: r.description || '',
        price_monthly: Number(r.price_monthly) || 0,
        active: !!r.active,
        is_default: !!r.is_default,
        sort_order: r.sort_order || 0,
        features: normalizePlanFeatures(r.features),
      }));
    }
  } catch (e) { /* plans table မရှိသေး — fallback */ }
  return Object.entries(PLAN_DEFS).map(([key, d]) => ({
    id: null, key, label: d.label, description: '', price_monthly: 0,
    active: true, is_default: key === 'free', sort_order: key === 'free' ? 0 : 1,
    features: { ...d.features },
  }));
}

const planByKey = (plans, key) => plans.find((p) => p.key === key);

// user ၏ သတ်မှတ်ထားသော plan key — plan_id → plans · မရှိလျှင် plan_tier မှ ခန့်မှန်း (compat)
export async function getUserPlanKey(user, plans) {
  if (!plans || !plans.length) return 'free';
  if (user) {
    if (user.plan_id != null) {
      const p = plans.find((x) => x.id === Number(user.plan_id));
      if (p) return p.key;
    }
    if (user.plan_tier === 'paid') return 'paid';
    if (user.plan_tier && planByKey(plans, user.plan_tier)) return user.plan_tier;
  }
  const def = plans.find((p) => p.is_default && p.active) || planByKey(plans, 'free') || plans[0];
  return def ? def.key : 'free';
}

// Agent အတွက် လက်တွေ့ကျသော plan key
// (mode='free' / trial ကာလအတွင်း → feature များကို getPlanFeatures မှာ override လုပ်သည်)
export async function getEffectivePlan(user, cfg) {
  if (!cfg) cfg = await getMonetizationConfig();
  const plans = await getPlans();
  let key = await getUserPlanKey(user, plans);
  const defaultKey = (plans.find((p) => p.is_default && p.active) || planByKey(plans, 'free') || plans[0])?.key || 'free';
  // plan_until ကျော်လွန်ပါက default plan သို့ ပြန်ကျ (free)
  if (key !== defaultKey && user && user.plan_until && new Date(user.plan_until) <= new Date()) key = defaultKey;
  return key;
}

// အကောင့်အတွက် Plan ကို ရှင်းရှင်းလင်းလင်း ချိတ်ထားသည့် အကောင့်လား?
// (လက်တွေ့ကျသော effective plan — plan_until ကျော်ပြီး free သို့ ပြန်ကျထားသူက explicit မဟုတ်တော့)
// → ဤကဲ့သို့ အကောင့်များကို system mode (free/trial) ရှိလျှင်ပင် ချက်ချင်း သက်ရောက်စေသည်
function isExplicitlyPaid(plan) {
  if (!plan) return false;
  if (plan.key !== 'free') return true;                      // custom plan (starter/pro…) သို့မဟုတ် paid
  return !!(plan.features && plan.features.direct_contact === true); // free-plan တွင် direct ဖွင့်ထားလျှင်လည်း explicit
}

// လက်တွေ့ကျသော feature set — { tier, label, price_monthly, ...features }
export async function getPlanFeatures(user, cfg) {
  if (!cfg) cfg = await getMonetizationConfig();
  const plans = await getPlans();
  const key = await getEffectivePlan(user, cfg);
  const plan = planByKey(plans, key) || plans[0] || { key, label: key, description: '', price_monthly: 0, features: normalizePlanFeatures(null) };
  const feats = { tier: key, label: plan.label, description: plan.description || '', price_monthly: plan.price_monthly || 0, ...plan.features };
  // စနစ်ပုံစံ ကျော်လွှားမှု — free / trial ကာလအတွင်း …
  // ⚠️ သို့သော် — Plan ချိတ်ထားပြီးသား အကောင့်များ (paid/custom) ကိုမူ mode မည်သို့ပင်ရှိ
  //    ချက်ချင်း သက်ရောက်စေသည် (Admin ၏ အကောင့်တစ်ခုချင်းစီ သတ်မှတ်ချက် — per-account)
  //    Plan မချိတ်ရသေးသော (free) အကောင့်များသာ mode အတိုင်း အခမဲ့ (unlimited)
  if (!isExplicitlyPaid(plan) && (cfg.mode === 'free' || (cfg.mode === 'trial' && (!cfg.free_until || new Date() < new Date(cfg.free_until))))) {
    feats.direct_contact = true;
    feats.listing_limit = Infinity;
    feats.featured_limit = Infinity;
  }
  // 🆓 Free Plan Override (Admin toggle) — Global override for free-plan users
  if (!isExplicitlyPaid(plan)) {
    if (cfg.free_plan_direct_contact) feats.direct_contact = true;
    if (cfg.free_plan_unlimited_listings) feats.listing_limit = Infinity;
    if (cfg.free_plan_featured) feats.featured_limit = Infinity;
  }
  // 💳 Per-account override — အကောင့်တစ်ခုချင်းစီအတွက် listing_limit · featured_limit ·
  //    direct_contact · plan_price_monthly ကို Admin က ကိုယ်တိုင် သတ်မှတ်နိုင်သည်
  // (999999 / NULL = Plan အတိုင်း auto · ဂဏန်း = ထိုအကောင့်အတွက် hard cap — mode မရွေး သက်ရောက်သည်)
  return applyAccountOverrides(feats, user);
}

// ============================================================
//  💳 Per-account override (Admin — အကောင့်တစ်ခုချင်းစီအတွက် စိတ်ကြိုက်သတ်မှတ်)
// ------------------------------------------------------------
//  users table တွင် ထိုအကောင့်အလိုက် သတ်မှတ်ထားသော override များကို Plan features ထံ သုံးသပ်သည်။
//  စည်းမျဉ်း —
//   · sentinel 999999 = **Plan အတိုင်း** (auto)   · NULL = Plan အတိုင်း
//   · စာရင်း limit / ⭐ featured limit သည် hard cap ဖြစ်ပြီး mode (free/trial) က
//     အကန့်အသတ်မဲ့ ပေးသည့်လည်း ဤ override က ထပ်ဖုံးသည် (Admin စိတ်ကြိုက်သတ်မှတ် အသားတရား)
//   · direct_contact / plan_price_monthly သည် တိုက်ရိုက် override (Plan default နှင့် mode နှစ်ခုလုံးထံ သားလှူ)
// ============================================================
const LIMIT_SENTINEL = 999999;

export function applyAccountOverrides(feats, user) {
  if (!user) return feats;
  const out = { ...feats };
  for (const f of ['listing_limit', 'featured_limit']) {
    const raw = user[f];
    if (raw === undefined || raw === null || raw === '') continue;
    const n = parseInt(raw, 10);
    if (Number.isFinite(n) && n !== LIMIT_SENTINEL) out[f] = Math.max(0, n);
  }
  if (user.direct_contact === true || user.direct_contact === false) out.direct_contact = user.direct_contact;
  const price = Number(user.plan_price_monthly);
  if (user.plan_price_monthly !== undefined && user.plan_price_monthly !== null && user.plan_price_monthly !== '' && Number.isFinite(price)) {
    out.price_monthly = Math.max(0, price);
  }
  return out;
}

// ============================================================
//  🏷️ ဘယ် field တွေက အကောင့်တစ်ခုချင်းစီ override ဖြစ်လဲ? (✎ badge)
// ------------------------------------------------------------
//  applyAccountOverrides နှင့် **တူညီသော စည်းမျဉ်း** သုံးသည် —
//  တစ်ခုပြောင်းလျှင် နေရာနှစ်ခုလုံး ပြောင်းမည်။
//  သုံးသည့်နေရာ — Portal UI (agent ကိုယ်တိုင် "ငါ့အတွက်သီးသန့်" ပြရန်)။
//  ⚠️ Admin UI နှင့် မတူ — အဲဒါက users row ကိုယ်တိုင်ကို ဖတ်ပြီး badge တပ်သည်။
// ============================================================
export function accountOverrideFlags(user) {
  const flags = { listing_limit: false, featured_limit: false, direct_contact: false, price_monthly: false };
  if (!user) return flags;
  for (const f of ['listing_limit', 'featured_limit']) {
    const raw = user[f];
    if (raw === undefined || raw === null || raw === '') continue;
    const n = parseInt(raw, 10);
    if (Number.isFinite(n) && n !== LIMIT_SENTINEL) flags[f] = true;
  }
  if (user.direct_contact === true || user.direct_contact === false) flags.direct_contact = true;
  const price = Number(user.plan_price_monthly);
  if (user.plan_price_monthly !== undefined && user.plan_price_monthly !== null && user.plan_price_monthly !== '' && Number.isFinite(price)) {
    flags.price_monthly = true;
  }
  return flags;
}

// Boolean feature (ဥပမာ direct_contact) — enforce လုပ်ရန် တစ်ခုတည်းသော နေရာ
export async function hasFeature(user, cfg, feature) {
  return !!(await getPlanFeatures(user, cfg))[feature];
}

// တန်ဖိုးရှိသော feature (ဥပမာ listing_limit) — Infinity = အကန့်အသတ်မဲ့
export async function getPlanFeatureValue(user, cfg, feature) {
  return (await getPlanFeatures(user, cfg))[feature];
}

// Agent ကို ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်ခွင့်ရှိမရှိ (နောက်ပြန် လိုက်ဖက် wrapper)
export async function isEffectivelyPaid(user, cfg) {
  return hasFeature(user, cfg, 'direct_contact');
}