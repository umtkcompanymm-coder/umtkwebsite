// ============================================================
//  📊 R13 — report/dashboard query builders (pure test · DB မ လို)
// ------------------------------------------------------------
//  ဘာကို ကာကွယ်သည် —
//   ① **parameter index မှား** (SQL တွင် `$4` ရှိပါလျက် param ၃ ခုသာ ပို့ခြင်း ·
//      သို့မဟုတ် `$2` ကျော်ပြီး `$3` သုံးခြင်း) ⇒ runtime တွင် `bind message supplies 3
//      parameters` error ဖြစ်သည် — ဤ test က `$1..$n` ဆက်တိုက် ရှိ/မရှိ စစ်သည်
//   ② region-trend ၏ branch ၃ မျိုး (transactions · market · all) × scope ၂ မျိုး
//      (ALL · ဒေသရွေး) × granularity ၂ မျိုး = **၁၂ ဖြစ်နိုင်** အားလုံး မှန်
//   ③ route မှ lib သို့ ရွှေ့စဉ် SQL မပျောက်ကြောင်း (sentinel fragment များ)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SUMMARY_SQL, BREAKDOWN_SQL,
  timelineQuery, timelineFormat, regionTrendQuery, inventoryReportQuery, reportRowsQuery,
} from '../src/lib/reportQueries.js';

/** SQL ထဲက `$n` အားလုံး → n အမြင့်ဆုံး */
function maxParam(sql) {
  const nums = [...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
}

/** `$1..$n` ဆက်တိုက် ရှိ/မရှိ + params.length နှင့် ကိုက်/မကိုက် */
function assertParamShape({ sql, params }, label) {
  assert.equal(maxParam(sql), params.length, `${label}: SQL ၏ $n အမြင့်ဆုံး (${maxParam(sql)}) ≠ params (${params.length})`);
  for (let i = 1; i <= params.length; i++) {
    assert.ok(sql.includes(`$${i}`), `${label}: $${i} ကို SQL တွင် မ သုံးထား (param ပို့ထားသည်)`);
  }
  assert.ok(!sql.includes('undefined'), `${label}: SQL ထဲ 'undefined' ဝင်နေသည်`);
}

describe('R13 — timelineQuery', () => {
  it('granularity → TO_CHAR format (day · year · default month)', () => {
    assert.equal(timelineFormat('day'), 'YYYY-MM-DD');
    assert.equal(timelineFormat('year'), 'YYYY');
    assert.equal(timelineFormat('month'), 'YYYY-MM');
    assert.equal(timelineFormat(undefined), 'YYYY-MM');
  });

  it('params အစီအစဉ် [format, from, to] · မပေးလျှင် null', () => {
    const q = timelineQuery({ granularity: 'year' });
    assert.deepEqual(q.params, ['YYYY', null, null]);
    assert.equal(q.granularity, 'YYYY');
    assertParamShape(q, 'timeline');
    assert.match(q.sql, /FROM transactions/);
    assert.match(q.sql, /status='completed'/);
    // format ကို GROUP BY တွင်လည်း ပြန်သုံးရမည် (မဟုတ်လျှင် aggregate error)
    assert.match(q.sql, /GROUP BY TO_CHAR\(deal_date, \$1\)/);
  });

  it('from/to ပေးလျှင် အတိုင်း ထည့်သည်', () => {
    const q = timelineQuery({ from: '2026-01-01', to: '2026-12-31' });
    assert.deepEqual(q.params, ['YYYY-MM', '2026-01-01', '2026-12-31']);
  });
});

describe('R13 — reportRowsQuery (Excel/PDF dataset)', () => {
  it('filter မရှိ → param ၀ · status completed သာ', () => {
    const q = reportRowsQuery();
    assert.deepEqual(q.params, []);
    assert.match(q.sql, /t\.status = 'completed'/);
    assert.match(q.sql, /ORDER BY t\.deal_date/);
  });

  it('from · to · kind အစီအစဉ် အတိုင်း param', () => {
    const q = reportRowsQuery({ from: '2026-01-01', to: '2026-02-01', kind: 'sale' });
    assert.deepEqual(q.params, ['2026-01-01', '2026-02-01', 'sale']);
    assertParamShape(q, 'reportRows');
  });
});

describe('R13 — inventoryReportQuery (property inventory)', () => {
  it('filter မရှိ → is_active သာ', () => {
    const q = inventoryReportQuery();
    assert.deepEqual(q.params, []);
    assert.match(q.sql, /WHERE p\.is_active = true ORDER BY p\.updated_at DESC/);
  });

  it('filter တစ်ခုချင်း → WHERE + param အစီအစဉ် (q · type · status · purpose · region · township · agent)', () => {
    const q = inventoryReportQuery({
      q: 'အိမ်', type: 'house', status: 'available', purpose: 'sale',
      region: 'ရန်ကုန်', township: 'လှိုင်', agent: 'Aung',
    });
    assert.deepEqual(q.params, ['%အိမ်%', 'house', 'available', 'sale', '%ရန်ကုန်%', '%လှိုင်%', '%Aung%']);
    assertParamShape(q, 'inventory');
    // အမည်ရှာ (q) သည် column ၃ ခုလုံးတွင် တူညီသော index ကို ပြန်သုံးရမည်
    assert.match(q.sql, /\(p\.title ILIKE \$1 OR p\.code ILIKE \$1 OR p\.township ILIKE \$1\)/);
    assert.match(q.sql, /p\.agent_name ILIKE \$7/);
  });
});

describe('R13 — regionTrendQuery (branch × scope × granularity)', () => {
  const cases = [];
  for (const source of ['transactions', 'market', 'all']) {
    for (const region of [undefined, 'ALL', 'ရန်ကုန်']) {
      for (const granularity of ['month', 'year']) cases.push({ source, region, granularity });
    }
  }

  it(`ဖြစ်နိုင် ${cases.length} မျိုးလုံး param index မှန်`, () => {
    for (const c of cases) {
      const q = regionTrendQuery({ ...c, from: '2026-01-01', to: '2026-06-30' });
      assertParamShape(q, `regionTrend ${c.source}/${c.region ?? 'ALL'}/${c.granularity}`);
      assert.equal(q.scope, c.region && c.region !== 'ALL' ? c.region : 'all');
      assert.equal(q.granularity, c.granularity);
      assert.equal(q.source, c.source);
    }
  });

  it('ALL mode → region လိုက် · ဒေသရွေး → township လိုက်', () => {
    const all = regionTrendQuery({ source: 'transactions', granularity: 'month' });
    assert.match(all.sql, /COALESCE\(NULLIF\(p\.region,''\),'\(မသိရသေး\)'\) AS region/);
    const one = regionTrendQuery({ region: 'မန္တလေး', source: 'transactions', granularity: 'month' });
    assert.match(one.sql, /COALESCE\(NULLIF\(p\.township,''\),'\(မသိရသေး\)'\) AS township/);
    assert.ok(one.params.includes('မန္တလေး'), 'ဒေသ param ပါရမည်');
  });

  it('source ကွဲလျှင် ဇယား ကွဲ (market → sales_stats သာ · all → UNION ALL)', () => {
    const market = regionTrendQuery({ source: 'market' });
    assert.match(market.sql, /FROM sales_stats ss/);
    assert.ok(!/FROM transactions/.test(market.sql), 'market mode တွင် transactions မ ပါရ');

    const tx = regionTrendQuery({ source: 'transactions' });
    assert.match(tx.sql, /FROM transactions t LEFT JOIN properties p/);
    assert.ok(!/sales_stats/.test(tx.sql), 'transactions mode တွင် sales_stats မ ပါရ');

    const both = regionTrendQuery({ source: 'all' });
    assert.match(both.sql, /UNION ALL/);
    assert.match(both.sql, /FROM transactions t/);
    assert.match(both.sql, /FROM sales_stats ss/);
  });

  it('granularity = year → YYYY · month → YYYY-MM (params ထဲ)', () => {
    assert.ok(regionTrendQuery({ granularity: 'year' }).params.includes('YYYY'));
    assert.ok(regionTrendQuery({ granularity: 'month' }).params.includes('YYYY-MM'));
  });

  it('param အရေအတွက် — transactions ၃/၄ · market ၃/၄ · all ၅/၇ (ဒေသ ၂ ခါ)', () => {
    // ALL scope (ဒေသ မရွေး)
    assert.equal(regionTrendQuery({ source: 'transactions' }).params.length, 3);
    assert.equal(regionTrendQuery({ source: 'market' }).params.length, 3);
    assert.equal(regionTrendQuery({ source: 'all' }).params.length, 5);
    // ဒေသ ရွေးချယ် — transactions က $4 · market (all mode တွင်) က $7
    // ⇒ ဒေသ တန်ဖိုးကို param နှစ်ကြိမ် ပို့သည် (မူလ ကုဒ်အတိုင်း · index မှန်)
    assert.equal(regionTrendQuery({ source: 'transactions', region: 'x' }).params.length, 4);
    assert.equal(regionTrendQuery({ source: 'market', region: 'x' }).params.length, 4);
    const allRegion = regionTrendQuery({ source: 'all', region: 'x' });
    assert.equal(allRegion.params.length, 7);
    assert.match(allRegion.sql, /p\.region = \$4/);
    assert.match(allRegion.sql, /ss\.region = \$7/);
  });
});

describe('R13 — SUMMARY_SQL · BREAKDOWN_SQL (params မလို)', () => {
  it('key အားလုံး SQL စာသား ရှိ · $n မ ပါ (param မ ပို့သဖြင့် ပါလျှင် မှား)', () => {
    const expectSummary = ['properties', 'typeDistribution', 'statusDistribution', 'purposeDistribution',
      'clients', 'followUps', 'revenue', 'recentTransactions'];
    assert.deepEqual(Object.keys(SUMMARY_SQL), expectSummary);
    for (const [k, sql] of Object.entries(SUMMARY_SQL)) {
      assert.ok(sql.length > 30, `SUMMARY_SQL.${k} ဗလာ`);
      assert.equal(maxParam(sql), 0, `SUMMARY_SQL.${k} တွင် $n ပါနေသည် (param မ ပို့)`);
    }
    const expectBreakdown = ['byTownship', 'byOwner', 'topProperties', 'mediaStats'];
    assert.deepEqual(Object.keys(BREAKDOWN_SQL), expectBreakdown);
    for (const [k, sql] of Object.entries(BREAKDOWN_SQL)) {
      assert.ok(sql.length > 30, `BREAKDOWN_SQL.${k} ဗလာ`);
      assert.equal(maxParam(sql), 0, `BREAKDOWN_SQL.${k} တွင် $n ပါနေသည်`);
    }
  });

  it('sentinel — dashboard summary တွင် inventory_value · deals_completed · client_photo ပါ', () => {
    assert.match(SUMMARY_SQL.properties, /inventory_value/);
    assert.match(SUMMARY_SQL.revenue, /deals_completed/);
    assert.match(SUMMARY_SQL.recentTransactions, /client_photo/);
    assert.match(SUMMARY_SQL.followUps, /due_date < CURRENT_DATE/);
  });
});
