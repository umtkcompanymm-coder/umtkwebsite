// ============================================================
//  💳 Portal plan/quota display model — lib/planQuota.js
// ------------------------------------------------------------
//  Agent ကိုယ်တိုင် မြင်ရမည့် Plan/ဈေး/ကျန်ရှိ တွက်ချက်မှု (pure)။
//  ဤ guard က အောက်ပါအားလုံး အကျော်ချုပ်ပါသည် —
//   ① တွက်ချက်မှု မှန်ကန်မမှု (limit/Infinity/sentinel အားလုံး)
//   ② server နဲ့ တူညီညီစွာ `/api/agent/me` → `overrides` ပို့ပါသလား (wiring)
//   ③ PortalSettings.jsx က အဲဒီ flag ကို ✎ badge အဖြစ် ချိတ်ထားလား (wiring)
// ============================================================
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { planSummary, formatPrice, quotaText } from './planQuota.js';

const LIB = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(LIB, '..');
const ROOT = path.resolve(SRC, '../..');
const src = (p) => readFileSync(path.join(SRC, p), 'utf8');
const serverSrc = (p) => readFileSync(path.join(ROOT, 'server', p), 'utf8');

/** `/api/agent/me` response တစ်ခု — Free plan (listing အကန့်အသတ်မဲ့ · featured 0 · direct false) */
const freeAgent = (over = {}) => ({
  plan: { tier: 'free', label: 'Free', price_monthly: 0, direct_contact: false, listing_limit: null, featured_limit: 0 },
  quota: { used: 2, limit: null, featured_used: 0, featured_limit: 0 },
  overrides: { listing_limit: false, featured_limit: false, direct_contact: false, price_monthly: false, ...over },
  user: { plan_until: null },
});

describe('planSummary — quota (ကျန်ရှိ + progress)', () => {
  it('ပုံမှန် Free plan — listing အကန့်အသတ်မဲ့ (null) · used 2', () => {
    const { listing } = planSummary(freeAgent());
    expect(listing.limit).toBeNull();
    expect(listing.used).toBe(2);
    expect(listing.remaining).toBeNull();
    expect(listing.pct).toBe(0);
    expect(listing.atLimit).toBe(false);
    expect(listing.unlimited).toBe(true);
  });

  it('limit = null (JSON က Infinity က null ဖြစ်သည်) → အကန့်အသတ်မဲ့ · ကျန်ရှိ/ပုံမပြ', () => {
    const { listing } = planSummary({
      ...freeAgent(),
      plan: { tier: 'paid', label: '⭐ Paid', price_monthly: 30000, listing_limit: null },
      quota: { used: 40, limit: null, featured_used: 5, featured_limit: null },
    });
    expect(listing.unlimited).toBe(true);
    expect(listing.remaining).toBeNull();
    expect(listing.pct).toBe(0);
    expect(listing.atLimit).toBe(false);
  });

  it('limit = 0 → blocked ("မပါဝင်") — unlimited နှင့် မကွဲမိစေရ', () => {
    const { featured } = planSummary(freeAgent());
    expect(featured.limit).toBe(0);
    expect(featured.unlimited).toBe(false);
    expect(featured.blocked).toBe(true);
    expect(featured.remaining).toBe(0);
    expect(featured.atLimit).toBe(false);   // "မရ" ဖြစ်ပါသည် — "ကုန်သွားပြီ" မဟုတ်
  });

  it('ကုန်သွားပြီ → atLimit + 100%', () => {
    const { listing } = planSummary({ ...freeAgent(), quota: { used: 3, limit: 3, featured_used: 0, featured_limit: 0 } });
    expect(listing.atLimit).toBe(true);
    expect(listing.remaining).toBe(0);
    expect(listing.pct).toBe(100);
  });

  it('အလွန်ကျော်သွားသော used (Admin က limit လျှော့ပြီးနောက်) → remaining မနုတ် · pct ကျော်လို့ မပါ', () => {
    const { listing } = planSummary({ ...freeAgent(), quota: { used: 9, limit: 3, featured_used: 0, featured_limit: 0 } });
    expect(listing.remaining).toBe(0);
    expect(listing.atLimit).toBe(true);
    expect(listing.pct).toBe(100);
  });

  it('me/quota မရှိ (loading/error) → အနုတ်ရလောက် မပျက်', () => {
    const s = planSummary(null);
    expect(s.label).toBe('Free');
    expect(s.listing.used).toBe(0);
    expect(s.hasOverrides).toBe(false);
    expect(s.expired).toBe(false);
  });
});

describe('planSummary — override flags (✎ badge)', () => {
  it('server ပို့လာသည့် flags ကို တိုင်းတာ pass လုပ်သည်', () => {
    const s = planSummary(freeAgent({ featured_limit: true, direct_contact: true, price_monthly: true }));
    expect(s.featured.overridden).toBe(true);
    expect(s.direct.overridden).toBe(true);
    expect(s.direct.on).toBe(false);   // flag နဲ့ value နှစ်ခု သီးသန့် — plan ရဲ့ direct_contact ကို မဖုံး
    expect(s.priceOverridden).toBe(true);
    expect(s.hasOverrides).toBe(true);
  });

  it('flag မရှိ (server အဓိက်ရှိ) → false · badge မပေါ်', () => {
    const s = planSummary(freeAgent());
    expect(s.hasOverrides).toBe(false);
    expect(s.listing.overridden).toBe(false);
    expect(s.featured.overridden).toBe(false);
    expect(s.priceOverridden).toBe(false);
  });
});

describe('planSummary — plan အမည်/ဈေး/သက်တမ်း', () => {
  it('Plan label + override လုပ်ထားသော လစဉ်ကြေးကို ပြသည်', () => {
    const s = planSummary({
      ...freeAgent({ price_monthly: true }),
      plan: { tier: 'starter', label: 'Starter', price_monthly: 35000, direct_contact: true, listing_limit: 10, featured_limit: 2 },
      quota: { used: 4, limit: 10, featured_used: 1, featured_limit: 2 },
    });
    expect(s.label).toBe('Starter');
    expect(s.tier).toBe('starter');
    expect(s.priceMonthly).toBe(35000);
    expect(s.priceOverridden).toBe(true);
    expect(s.direct.on).toBe(true);
    expect(s.listing.remaining).toBe(6);
    expect(s.featured.remaining).toBe(1);
  });

  it('plan_until ကျော်လွန်ပြီးမက် → expired flag', () => {
    const past = new Date(Date.now() - 86400000).toISOString();
    const future = new Date(Date.now() + 86400000).toISOString();
    expect(planSummary({ ...freeAgent(), user: { plan_until: past } }).expired).toBe(true);
    expect(planSummary({ ...freeAgent(), user: { plan_until: future } }).expired).toBe(false);
    expect(planSummary(freeAgent()).planUntil).toBeNull();
  });
});

describe('formatPrice / quotaText', () => {
  it('formatPrice — 0/မမှန် → "0" · 35000 → ကျပ်ပြချပ်', () => {
    expect(formatPrice(0)).toBe('0');
    expect(formatPrice(null)).toBe('0');
    expect(formatPrice('35000')).toBe('35,000');
    expect(formatPrice(-5)).toBe('0');
  });

  it('quotaText — "used / limit" · အကန့်အသတ်မဲ့ဆိုရင် used သာ', () => {
    expect(quotaText(planSummary(freeAgent()).listing)).toBe('2');
    expect(quotaText(planSummary(freeAgent()).featured)).toBe('0');
    const paid = planSummary({ ...freeAgent(), quota: { used: 7, limit: null, featured_used: 0, featured_limit: null } });
    expect(quotaText(paid.listing)).toBe('7');
  });
});

describe('🔌 planQuota wiring — server `/me` နှင့် PortalSettings UI', () => {
  it('agent.js /me — `overrides: accountOverrideFlags(me)` ပို့ပါသည်', () => {
    const s = serverSrc('src/routes/agent.js');
    assertIncludes(s, 'accountOverrideFlags');
    assertIncludes(s, 'overrides: accountOverrideFlags(me)');
  });

  it('monetization.js — accountOverrideFlags() တည်ရှိပြီး sentinel ကို လိုက်နာသည်', () => {
    const s = serverSrc('src/lib/monetization.js');
    assertIncludes(s, 'export function accountOverrideFlags');
    // sentinel 999999 ⇒ false (Plan အတိုင်း)
    expect(s.slice(s.indexOf('export function accountOverrideFlags'))).toContain('n !== LIMIT_SENTINEL');
  });

  it('PortalSettings.jsx — lib/planQuota ကို ချိတ်ထားပြီး ✎ badge ပြသည်', () => {
    const f = src('pages/portal/PortalSettings.jsx');
    expect(f).toContain("from '../../lib/planQuota.js'");
    expect(f).toContain('const p = planSummary(me);');
    // ✎ badge — override ဖြစ်သည့် field တိုင်းးတာ
    for (const flag of ['p.listing.overridden', 'p.featured.overridden', 'p.direct.overridden', 'p.priceOverridden']) {
      expect(f).toContain(`${flag} && <Override />`);
    }
    // ကျန်ရှိ + progress bar ပြ
    expect(f).toContain('p.listing.remaining');
    expect(f).toContain('p.featured.remaining');
    expect(f).toContain('portal-quota-bar');
    // Plan နှင့် ဈေး ပြသည်
    expect(f).toContain("t('လက်ရှိ Plan')");
    expect(f).toContain('formatPrice(p.priceMonthly)');
  });

  it('Portal Dashboard — capped plan label ကို me.plan.label မှ ပြသည် (Free ဟု hardcode မရှိ)', () => {
    const f = src('pages/portal/PortalDashboard.jsx');
    expect(f).toContain('me.plan.label');
    expect(f).not.toContain("t('Free plan')");
    expect(f).toContain("t('အများဆုံး')");
    expect(f).toContain("t('အကန့်အသတ်မဲ့')");
  });

  it('override မရှိသည့် အကောင့်တွင် note box မပြဝင်စေရ', () => {
    const f = src('pages/portal/PortalSettings.jsx');
    expect(f).toContain('p.hasOverrides &&');
  });
});

function assertIncludes(haystack, needle) {
  expect(haystack, `"${needle}" မတွေ့ပါ`).toContain(needle);
}
