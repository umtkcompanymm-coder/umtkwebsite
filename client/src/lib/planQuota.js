// ============================================================
//  💳 Plan / quota display model — Agent Portal ဆက်တင်မျက်နှာ
// ------------------------------------------------------------
//  ရည်ရွယ်ချက် — Admin က အကောင့်တစ်ခုချင်းစီအတွက် Plan/ဈေး/limit များကို
//  သီးသန့် သတ်မှတ်နိုင်သည် (server `applyAccountOverrides`)။ Agent ကိုယ်တိုင်များ
//  ဘာကို ရနေသလဲ၊ ဘယ်ဟာသည် Plan default မဟုတ်ဘဲ သူ့အတွက်သီးသန့်ဖြစ်သလဲ မြင်ရစေရန်
//  (server `/api/agent/me` → `plan` · `quota` · `overrides` မှ)။
//
//  pure function — JSX မှာ ရှုပုံ/လက်တွေ့ မှုများ မရှိဘဲ တွက်ချက်ခြင်း၊ စမ်းသပ်လွယ်။
//
//  ⚠️ server နဲ့ တူညီအောင် — limit = Infinity/null က "အကန့်အသတ်မဲ့"၊
//    0 က "မရ/မပါဝင်" — နှစ်ခုကွာခြားကွဲ။ လျက်နောက် JSON က null ဖြစ်သဖြင့်
//    `Number.isFinite` နဲ့ စစ်ပါသည်။
// ============================================================

/** တန်ဖိုးတစ်ခု — မရှိ/မမှန်/အကန့်အသတ်မဲ့ ဖြစ်ပါက null (အကန့်အသတ်မဲ့ဟု ဆိုလို) */
function toLimit(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;      // Infinity · NaN · 'abc'
  return Math.max(0, Math.floor(n));
}

/** အသုံးပြုမှု ရေတွက်ချက် */
function toUsed(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

/**
 * တစ်ခုချင်း quota တစ်ခုကို ပြသရန်သော model
 * @param {object} q — { used, limit }
 * @param {boolean} overridden — ဤအကောင့်အတွက် သီးသန့် သတ်မှတ်ထားလား (✎)
 */
function quotaOf(q, overridden) {
  const used = toUsed(q?.used);
  const limit = toLimit(q?.limit);
  const unlimited = limit === null;
  // limit 0 ⇒ "မပါဝင်" — အသုံးပြုမှု 0 ဖြစ်ပေမယ့် ရအောင်ခွင့်မရှိ
  const blocked = !unlimited && limit === 0;
  const remaining = unlimited ? null : Math.max(0, limit - used);
  const pct = unlimited || limit <= 0 ? 0 : Math.min(100, Math.round((used / limit) * 100));
  return {
    used,
    limit,                    // number | null (အကန့်အသတ်မဲ့)
    unlimited,
    blocked,                  // limit === 0 → plan တွင် မပါဝင်
    remaining,                // number | null
    pct,                      // progress bar % (0–100)
    atLimit: !unlimited && !blocked && used >= limit,
    overridden: !!overridden,
  };
}

/**
 * Portal ပရိုဖိုင်တွင် ပြသရန် Plan အပြည့်အစုံ display model
 * @param {object} me — server `/api/agent/me` response
 * @returns {{
 *   label: string, tier: string, priceMonthly: number, priceOverridden: boolean,
 *   planUntil: string|null, expired: boolean,
 *   listing: object, featured: object,
 *   direct: { on: boolean, overridden: boolean },
 *   hasOverrides: boolean,
 * }}
 */
export function planSummary(me) {
  const plan = me?.plan || {};
  const ov = me?.overrides || {};
  const listing = quotaOf({ used: me?.quota?.used, limit: me?.quota?.limit }, ov.listing_limit);
  const featured = quotaOf({ used: me?.quota?.featured_used, limit: me?.quota?.featured_limit }, ov.featured_limit);
  const priceMonthly = Math.max(0, Number(plan.price_monthly) || 0);
  const planUntil = me?.user?.plan_until || null;
  return {
    label: plan.label || plan.tier || 'Free',
    tier: plan.tier || 'free',
    priceMonthly,
    priceOverridden: !!ov.price_monthly,
    planUntil,
    expired: !!planUntil && new Date(planUntil) <= new Date(),
    listing,
    featured,
    direct: { on: !!plan.direct_contact, overridden: !!ov.direct_contact },
    hasOverrides: !!(ov.listing_limit || ov.featured_limit || ov.direct_contact || ov.price_monthly),
  };
}

/** ဈေးပြသရန် — 0 ဆိုရင် အခမဲ့ */
export function formatPrice(kyat) {
  const n = Math.max(0, Number(kyat) || 0);
  return n > 0 ? n.toLocaleString('en-US') : '0';
}

/** quota row တစ်ခုကို "used / limit" စာသားအဖြစ် — အကန့်အသတ်မဲ့ဆိုရင် "used" သာ */
export function quotaText(q) {
  if (q.unlimited) return String(q.used);
  if (q.blocked) return '0';
  return `${q.used} / ${q.limit}`;
}
