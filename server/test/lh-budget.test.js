// ============================================================
//  Lighthouse CI budget guard — server/src/lib/lhBudget.js
//
//  ဤ guard က lh-ci.mjs ၏ "ဆုံးဖြတ်ချက်" အပိုင်းကို DB/Chrome မလိုဘဲ စစ်သည် —
//  · admin စာမျက်နှာ တောင်းထားလျှင် plan ထဲ တကယ် ပါဝင်ကြောင်း (cookie မပါဘဲ ဆက်မစစ်ရ)
//  · admin အုပ်စုအတွက် threshold သည် public ထက် မမြင့်ကြောင်း (ယနေ့ တိုင်းတာချက် မီရမည်)
//  · env key တစ်လုံး ပြောင်းလိုက်တာနှင့် မှန်ကန်သည့် layer က အနိုင်ရကြောင်း
//  · slug သည် page+preset အလိုက် တစ်ခုတည်း ဖြစ်ကြောင်း (report ဖိုင်များ မထပ်စေရ)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_DEFAULTS,
  CATEGORIES,
  GROUP_DEFAULTS,
  buildAuditPlan,
  isAdminPage,
  resolveThreshold,
  slugFor,
  thresholdEnvKeys,
  thresholdsFor,
} from '../src/lib/lhBudget.js';

describe('lhBudget — admin page grouping', () => {
  it('/app နှင့် /app/** ကို admin အဖြစ် မှတ်သည်၊ public/portal ကို မှတ်သည်', () => {
    for (const p of ['/app', '/app/properties', '/app/translations?tab=x']) assert.equal(isAdminPage(p), true, p);
    for (const p of ['/', '/properties', '/properties/29', '/portal', '/portal/properties', '/apples']) {
      assert.equal(isAdminPage(p), false, p);
    }
  });
});

describe('lhBudget — audit plan', () => {
  it('default: public desktop စာမျက်နှာ ၄ ခု · admin မပါ', () => {
    const plan = buildAuditPlan({});
    assert.equal(plan.length, 1);
    assert.equal(plan[0].preset, 'desktop');
    assert.equal(plan[0].group, 'public');
    assert.deepEqual(plan[0].pages, ['/', '/properties', '/contact', '/login']);
    assert.equal(plan.some((s) => s.group === 'admin'), false);
  });

  it('LH_CI_ADMIN=1 → desktop+mobile နှစ်ခုလုံးတွင် admin group ပါသည်', () => {
    const plan = buildAuditPlan({ LH_CI_PRESETS: 'desktop,mobile', LH_CI_ADMIN: '1' });
    const admin = plan.filter((s) => s.group === 'admin');
    assert.deepEqual(admin.map((s) => s.preset), ['desktop', 'mobile']);
    assert.deepEqual(admin[0].pages, ['/app', '/app/properties']);
    assert.deepEqual(admin[1].pages, ['/app']);
    // admin စာမျက်နှာ အားလုံး တကယ် admin group ဖြစ်ရမည်
    for (const s of admin) for (const p of s.pages) assert.ok(isAdminPage(p), p);
  });

  it('env ဖြင့် စာမျက်နှာ စာရင်းများ override လုပ်နိုင်သည် · space ပါလျှင်လည်း ခံသည်', () => {
    const plan = buildAuditPlan({
      LH_CI_PRESETS: 'mobile',
      LH_CI_PAGES_MOBILE: '/ , /about',
      LH_CI_ADMIN: '1',
      LH_CI_ADMIN_PAGES_MOBILE: '/app/properties/new',
    });
    assert.deepEqual(plan[0], { preset: 'mobile', group: 'public', pages: ['/', '/about'] });
    assert.deepEqual(plan[1], { preset: 'mobile', group: 'admin', pages: ['/app/properties/new'] });
  });

  it('မသိသော preset → error (တိတ်တဆိတ် desktop ပြန်မဖြစ်စေရ)', () => {
    assert.throws(() => buildAuditPlan({ LH_CI_PRESETS: 'tablet' }), /preset/);
  });
});

describe('lhBudget — threshold resolution', () => {
  it('admin အုပ်စု default သည် public ထက် မမြင့်ရ · တိုင်းတာချက် (perf 0.87 mobile · seo 0.66) ကို မီရမည်', () => {
    for (const cat of CATEGORIES) {
      const pub = resolveThreshold({ category: cat, group: 'public', preset: 'desktop', env: {} });
      const adm = resolveThreshold({ category: cat, group: 'admin', preset: 'desktop', env: {} });
      assert.equal(pub, BASE_DEFAULTS[cat]);
      assert.equal(adm, GROUP_DEFAULTS.admin[cat] ?? BASE_DEFAULTS[cat], cat);
      assert.ok(adm <= pub, `${cat}: admin(${adm}) ≤ public(${pub}) ဖြစ်ရမည်`);
    }
    // 2026-09-23 တိုင်းတာချက် — floor သည် ထို ရမှတ်များ အောက် ရှိရမည် (မဟုတ်လျှင် CI အတု အနီ)
    assert.ok(resolveThreshold({ category: 'performance', group: 'admin', env: {} }) <= 0.8, 'admin mobile perf 0.87 အောက် ရှိရမည်');
    assert.ok(resolveThreshold({ category: 'seo', group: 'admin', env: {} }) <= 0.66, 'seo 0.66 ကို မီရမည်');
  });

  it('env layer အစဉ်: group+preset → group → preset → base', () => {
    const keys = thresholdEnvKeys('performance', { group: 'admin', preset: 'mobile' });
    assert.deepEqual(keys, ['LH_PERF_MIN_ADMIN_MOBILE', 'LH_PERF_MIN_ADMIN', 'LH_PERF_MIN_MOBILE', 'LH_PERF_MIN']);
    assert.deepEqual(thresholdEnvKeys('performance', { group: 'public', preset: 'desktop' }), ['LH_PERF_MIN_DESKTOP', 'LH_PERF_MIN']);

    const env = {
      LH_PERF_MIN: '0.90',
      LH_PERF_MIN_MOBILE: '0.70',
      LH_PERF_MIN_ADMIN: '0.55',
      LH_PERF_MIN_ADMIN_MOBILE: '0.40',
    };
    assert.equal(resolveThreshold({ category: 'performance', group: 'admin', preset: 'mobile', env }), 0.4);
    assert.equal(resolveThreshold({ category: 'performance', group: 'admin', preset: 'desktop', env }), 0.55);
    assert.equal(resolveThreshold({ category: 'performance', group: 'public', preset: 'mobile', env }), 0.7);
    assert.equal(resolveThreshold({ category: 'performance', group: 'public', preset: 'desktop', env }), 0.9);
  });

  it('public အတွက် group key (LH_PERF_MIN_PUBLIC) ကို အသုံးမပြု (ရှုပ်ထွေးမှု မဖြစ်စေရ)', () => {
    const env = { LH_PERF_MIN_PUBLIC: '0.10', LH_PERF_MIN: '0.90' };
    assert.equal(resolveThreshold({ category: 'performance', group: 'public', preset: 'desktop', env }), 0.9);
  });

  it('⚠️ public base/preset env (LH_PERF_MIN · LH_PERF_MIN_MOBILE) သည် admin အုပ်စုကို မတင်ရ', () => {
    // CI သည် `LH_PERF_MIN=0.90` သာ သတ်မှတ်သည် — ထိုအခါ admin floor သည် 0.60 တွင် ရှိရမည်
    const env = { LH_PERF_MIN: '0.90', LH_PERF_MIN_MOBILE: '0.70' };
    assert.equal(resolveThreshold({ category: 'performance', group: 'public', preset: 'desktop', env }), 0.9);
    assert.equal(resolveThreshold({ category: 'performance', group: 'public', preset: 'mobile', env }), 0.7);
    assert.equal(resolveThreshold({ category: 'performance', group: 'admin', preset: 'desktop', env }), GROUP_DEFAULTS.admin.performance);
    assert.equal(resolveThreshold({ category: 'performance', group: 'admin', preset: 'mobile', env }), GROUP_DEFAULTS.admin.performance);
    // group default မရှိသည့် category (a11y) ကျတော့ preset/base env ကို လိုက်နာသည်
    assert.equal(resolveThreshold({ category: 'accessibility', group: 'admin', preset: 'mobile', env: { ...env, LH_A11Y_MIN: '0.9' } }), 0.9);
    // group-scoped env ကို သီးသန့် သတ်မှတ်လျှင် အနိုင်ရသည်
    assert.equal(resolveThreshold({ category: 'performance', group: 'admin', preset: 'desktop', env: { ...env, LH_PERF_MIN_ADMIN: '0.55' } }), 0.55);
  });

  it('ဖျက်ဆီးထားသော env တန်ဖိုး (number မဟုတ်) → default သို့ ပြန်ကျသည်', () => {
    assert.equal(resolveThreshold({ category: 'performance', group: 'public', env: { LH_PERF_MIN: 'abc' } }), BASE_DEFAULTS.performance);
    assert.equal(resolveThreshold({ category: 'performance', group: 'public', env: { LH_PERF_MIN: '  ' } }), BASE_DEFAULTS.performance);
  });

  it('thresholdsFor — category အားလုံး ပါသည်', () => {
    const t = thresholdsFor({ group: 'admin', preset: 'desktop', env: {} });
    assert.deepEqual(Object.keys(t).sort(), [...CATEGORIES].sort());
  });
});

describe('lhBudget — report slug', () => {
  it('page+preset အလိုက် တစ်ခုတည်း (မထပ်စေရ)', () => {
    assert.equal(slugFor('/', 'desktop'), 'home.desktop');
    assert.equal(slugFor('/', 'mobile'), 'home.mobile');
    assert.equal(slugFor('/app', 'desktop'), 'app.desktop');
    assert.equal(slugFor('/app/properties', 'mobile'), 'app-properties.mobile');
    assert.equal(slugFor('/properties/29', 'desktop'), 'properties-29.desktop');
    const all = [['/', 'desktop'], ['/', 'mobile'], ['/app', 'desktop'], ['/app/properties', 'desktop'], ['/properties/29', 'desktop']]
      .map(([p, pr]) => slugFor(p, pr));
    assert.equal(new Set(all).size, all.length);
  });
});
