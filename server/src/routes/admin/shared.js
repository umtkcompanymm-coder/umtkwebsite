// ============================================================
//  🧩 admin router — မျှဝေ helper (R10 split · 2026-12-01)
// ------------------------------------------------------------
//  ကုဒ် လိုင်းများကို `routes/admin.js` မှ **အတိအကျ ရွှေ့သည်** —
//  handler logic · SQL · default များကို မ ပြင်ရ။ `index.js` က sub-router များကို
//  မူလ အတိုင်း တပ်သည်။
// ============================================================

import { query, q1 } from '../../db.js';
import { normalizePlanFeatures } from '../../lib/monetization.js';

// ---------------- helpers · constants (route အားလုံး သုံးသည်) ----------------


// ---------------- PLANS (Admin-defined — coding မလို) ----------------
// Plan = feature entitlements စာရင်း — { direct_contact, listing_limit, featured_limit }
// (listing_limit / featured_limit: null = အကန့်အသတ်မဲ့)
export function slugify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || null;
}

export function parsePlanFeatures(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  if (typeof raw.direct_contact === 'boolean') out.direct_contact = raw.direct_contact;
  for (const k of ['listing_limit', 'featured_limit']) {
    const v = raw[k];
    if (v === null || v === undefined || v === '') out[k] = null;
    else {
      const n = parseInt(v, 10);
      if (Number.isNaN(n) || n < 0) throw new Error(`Invalid ${k}`);
      out[k] = n;
    }
  }
  return out;
}

export async function ensureUniquePlanKey(key, exceptId) {
  if (!key) return null;
  const rows = await query(exceptId
    ? 'SELECT id FROM plans WHERE key = $1 AND id <> $2'
    : 'SELECT id FROM plans WHERE key = $1', [key, exceptId].filter((x) => x !== undefined));
  if (rows.rows.length) return false;
  return true;
}

export async function ensureDefaultPlan() {
  const rows = await query("SELECT id FROM plans WHERE is_default = true AND active = true LIMIT 1");
  if (rows.rows.length) return;
  await query(`UPDATE plans SET is_default = true WHERE id = (SELECT id FROM plans WHERE active = true ORDER BY sort_order, id LIMIT 1)`);
}

// 💳 Per-account overrides — အကောင့်တစ်ခုချင်းစီအတွက် စိတ်ကြိုက်သတ်မှတ်
//   featured_limit     — ⭐ ထိပ်တန်းစာရင်း အများဆုံး (999999 = Plan အတိုင်း)
//   direct_contact     — ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်ခွင့် (null/'' = Plan အတိုင်း)
//   plan_price_monthly — ထိုအကောင့်အတွက် သီးသန့် လစဉ်ကြေး (null/'' = Plan ဈေး)
// (listing_limit ကို အောက်တွင် သီးသန့်စစ်သည် — sentinel စနစ်တူညီ)
export function parsePerAccountFields(b) {
  const out = {};
  if (b.featured_limit !== undefined) {
    const fl = b.featured_limit === null || b.featured_limit === '' || b.featured_limit === 'auto'
      ? 999999
      : parseInt(b.featured_limit, 10);
    if (Number.isNaN(fl) || fl < 0) return { error: 'Invalid featured_limit' };
    out.featured_limit = fl;
  }
  if (b.direct_contact !== undefined) {
    if (b.direct_contact === null || b.direct_contact === '' || b.direct_contact === 'auto') out.direct_contact = null;
    else if (typeof b.direct_contact === 'boolean') out.direct_contact = b.direct_contact;
    else if (b.direct_contact === 'true') out.direct_contact = true;
    else if (b.direct_contact === 'false') out.direct_contact = false;
    else return { error: 'Invalid direct_contact' };
  }
  if (b.plan_price_monthly !== undefined) {
    if (b.plan_price_monthly === null || b.plan_price_monthly === '' || b.plan_price_monthly === 'auto') out.plan_price_monthly = null;
    else {
      const p = Number(b.plan_price_monthly);
      if (!Number.isFinite(p) || p < 0) return { error: 'Invalid plan_price_monthly' };
      out.plan_price_monthly = p;
    }
  }
  return out;
}

// plan_id (သို့) plan_tier → plan_id နှင့် plan_tier (compat) နှစ်ခုစလုံး သတ်မှတ်ပေးသည်
export async function resolvePlanFields(b) {
  const out = {};
  let planId = b.plan_id !== undefined && b.plan_id !== null && b.plan_id !== '' ? parseInt(b.plan_id, 10) : undefined;
  let tier = b.plan_tier;
  if (planId !== undefined) {
    if (Number.isNaN(planId)) return { error: 'Invalid plan_id' };
    const p = await q1('SELECT * FROM plans WHERE id = $1', [planId]);
    if (!p) return { error: 'Plan not found' };
    out.plan_id = planId;
    // compat — plan_tier ကို ထပ်တူပြု (isPaid()/badge အတွက်): free/paid key သို့မဟုတ် direct_contact ပေါ်မူတည်
    const feats = normalizePlanFeatures(p.features);
    tier = (p.key === 'free' || p.key === 'paid') ? p.key : (feats.direct_contact ? 'paid' : 'free');
  }
  if (tier !== undefined) {
    if (!['free', 'paid'].includes(tier)) return { error: 'Invalid plan_tier' };
    out.plan_tier = tier;
  }
  return out;
}

// 📊 Wanted စာရင်း → Excel — စာမျက်နှာ တစ်မျက်နှာ (30) သာ မ ဟုတ်ဘဲ **filter နှင့် ကိုက်ညီသူ အားလုံး**
//    (ဖုန်းဖြင့် ဆက်သွယ်ရန်/အစည်းအဝေး အတွက် report ထုတ်သည့် အခါ အသုံးဝင်သည်)
// ⚠️ ဤ route ကို `/wanted/:id` **အပေါ်တွင်** ထားရမည် — မဟုတ်လျှင် "export" ကို id အဖြစ် ဖတ်ပြီး 400 ပြန်မည်
// filter (status · q) → SQL where/params — export (Excel) နှင့် PDF နှစ်ခုလုံး တူညီသော ရလဒ် ရရန် တစ်နေရာတည်း
export function wantedFilter({ status, q } = {}) {
  const where = ['1=1'];
  const params = [];
  if (status) { where.push(`w.status = $${params.length + 1}`); params.push(status); }
  if (q) {
    const p = params.length + 1;
    where.push(`(w.name ILIKE $${p} OR w.phone ILIKE $${p} OR w.email ILIKE $${p})`);
    params.push(`%${q}%`);
  }
  return { where, params };
}

export async function fetchWantedRows(filter) {
  const { where, params } = wantedFilter(filter);
  return query(
    `SELECT w.*, mp.code AS matched_code, mp.title AS matched_title,
            COALESCE((SELECT string_agg(q.code, ', ') FROM wanted_property_matches wm JOIN properties q ON q.id = wm.property_id WHERE wm.wanted_id = w.id), mp.code) AS matched_codes,
            c.name AS client_name
     FROM wanted_listings w
     LEFT JOIN properties mp ON mp.id = w.matched_property_id
     LEFT JOIN clients c ON c.id = w.client_id
     WHERE ${where.join(' AND ')} ORDER BY w.created_at DESC LIMIT 20000`,
    params
  );
}

export const WANTED_STATUS_L = { new: 'အသစ်', contacted: 'ဆက်သွယ်ပြီး', closed: 'ပိတ်ပြီး' };
export const WANTED_PURPOSE_L = { sale: 'ဝယ်ရန်', rent: 'ငှားရန်', both: 'နှစ်မျိုးလုံး' };
export const fmtWantedBudget = (r) => {
  if (r.budget_min == null && r.budget_max == null) return '—';
  const f = (v) => Number(v).toLocaleString();
  if (r.budget_min != null && r.budget_max != null) return `${f(r.budget_min)} – ${f(r.budget_max)}`;
  return r.budget_min != null ? `≥ ${f(r.budget_min)}` : `≤ ${f(r.budget_max)}`;
};
