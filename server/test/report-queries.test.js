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
  // R13 ေနာက်ဆက်တွဲ
  geoReportQueries, propertyTimelineQueries, timelineExportQueries, EXPORT_TAB_SQL,
  // ⚡ performance အဆင့် ၃ — export row ကန့်သတ်ချက်
  EXPORT_MAX_ROWS, TIMELINE_ENTRY_PROPS_SQL,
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

// ============================================================
//  R13 ေနာက်ဆက်တွဲ (2026-12-02) — /geo · /property-timeline · export/PDF tab SQL
// ============================================================
describe('R13 ေနာက်ဆက်တွဲ — geoReportQueries (/geo drill-down)', () => {
  const keys = ['byTownship', 'byRegion', 'years', 'byTownshipYear', 'byRegionYear', 'regions', 'byTownshipMonth', 'byRegionMonth'];

  it('query ၈ ခုလုံး ရှိ · param index မှန် (from/to ရှိ/မရှိ)', () => {
    assert.deepEqual(Object.keys(geoReportQueries()), keys);
    for (const withRange of [false, true]) {
      const q = withRange ? geoReportQueries({ from: '2026-01-01', to: '2026-12-31' }) : geoReportQueries();
      for (const k of keys) assertParamShape(q[k], `geo.${k}${withRange ? ' (range)' : ''}`);
      // ရက်စွဲ filter ပါသော query များ — params ၂ ခု
      for (const k of ['byTownship', 'byRegion']) {
        assert.equal(q[k].params.length, 2, `geo.${k}: from/to param ၂ ခု`);
      }
      // နှစ်/လ/ဒေသစာရင်း — param မ လိုပါ
      for (const k of ['years', 'byTownshipYear', 'byRegionYear', 'regions', 'byTownshipMonth', 'byRegionMonth']) {
        assert.equal(q[k].params.length, 0, `geo.${k}: param မ လိုပါ`);
      }
    }
  });

  it('sentinel — မြို့နယ် LIMIT 15 · ဒေသ LIMIT 12 · sales_stats union · township မရှိသော manual စာရင်း ချန်', () => {
    const q = geoReportQueries();
    assert.match(q.byTownship.sql, /LIMIT 15/);
    assert.match(q.byRegion.sql, /LIMIT 12/);
    for (const k of ['byTownshipYear', 'byRegionYear', 'byTownshipMonth', 'byRegionMonth']) {
      assert.match(q[k].sql, /FROM sales_stats ss/, `${k}: manual စာရင်း (sales_stats) ပါရမည်`);
      assert.match(q[k].sql, /UNION ALL/);
    }
    assert.match(q.byTownshipYear.sql, /COALESCE\(ss\.township,''\), ''\) <> ''|COALESCE\(ss\.township,''\) <> ''/);
    assert.match(q.years.sql, /SELECT year AS y FROM sales_stats/);
  });
});

describe('R13 ေနာက်ဆက်တွဲ — propertyTimelineQueries (/property-timeline)', () => {
  it('property_id မရှိ — limit က $1 · ကျန် query param မ လို', () => {
    const q = propertyTimelineQueries();
    assertParamShape(q.properties, 'tl.properties');
    assertParamShape(q.history, 'tl.history');
    assertParamShape(q.transactions, 'tl.transactions');
    assertParamShape(q.ads, 'tl.ads');
    assert.deepEqual(q.history.params, [500]);
    assert.deepEqual(q.transactions.params, []);
    assert.deepEqual(q.ads.params, []);
    assert.match(q.history.sql, /1=1 ORDER BY ph\.changed_at DESC LIMIT \$1/);
  });

  it('property_id ရှိ — $1 = property_id · limit = $2 (history)', () => {
    const q = propertyTimelineQueries({ propertyId: '42', limit: 200 });
    assert.deepEqual(q.history.params, [42, 200]);
    assert.deepEqual(q.transactions.params, [42]);
    assert.deepEqual(q.ads.params, [42]);
    assert.match(q.history.sql, /ph\.property_id = \$1 ORDER BY ph\.changed_at DESC LIMIT \$2/);
    assert.match(q.transactions.sql, /t\.property_id = \$1/);
    assert.match(q.ads.sql, /a\.property_id = \$1/);
    for (const k of ['properties', 'history', 'transactions', 'ads']) assertParamShape(q[k], `tl.${k} (pid)`);
  });

  it('q filter — properties query တြင္ title/code/township တူညီသော index', () => {
    const q = propertyTimelineQueries({ q: 'အိမ္' });
    assert.deepEqual(q.properties.params, ['%အိမ္%']);
    assert.match(q.properties.sql, /\(p\.title ILIKE \$1 OR p\.code ILIKE \$1 OR p\.township ILIKE \$1\)/);
    assertParamShape(q.properties, 'tl.properties (q)');
  });
});

describe('R13 ေနာက်ဆက်တွဲ — timelineExportQueries (Excel/PDF timeline)', () => {
  it('param index မှန် · ASC အစီအစဉ် (ဇယားတြင္ အဟောင်း → အသစ္)', () => {
    for (const pid of [undefined, '7']) {
      const q = timelineExportQueries({ propertyId: pid });
      for (const k of ['history', 'transactions', 'ads']) assertParamShape(q[k], `export.${k}${pid ? ' (pid)' : ''}`);
      assert.match(q.history.sql, /ORDER BY ph\.changed_at ASC/);
      assert.match(q.transactions.sql, /ORDER BY t\.deal_date ASC/);
      assert.match(q.ads.sql, /ORDER BY a\.ad_date ASC/);
    }
    assert.deepEqual(timelineExportQueries({ propertyId: '7' }).history.params, [7]);
  });
});

describe('R13 ေနာက်ဆက်တွဲ — EXPORT_TAB_SQL (PDF/Excel tab queries)', () => {
  it('tab ၃ ခု · $n မ ပါ (param မ ပို့) · sentinel ကော်လံများ', () => {
    assert.deepEqual(Object.keys(EXPORT_TAB_SQL), ['agents', 'clients', 'ads']);
    for (const [k, sql] of Object.entries(EXPORT_TAB_SQL)) {
      assert.equal(maxParam(sql), 0, `EXPORT_TAB_SQL.${k} တြင္ $n ပါေနသည္`);
      assert.ok(sql.length > 100, `EXPORT_TAB_SQL.${k} ဗလာ`);
    }
    // ⚡ C-3 — scalar subquery အစား aggregate join (GROUP BY တွင် join အဟုတ်များ ပါ)
    assert.match(EXPORT_TAB_SQL.agents, /GROUP BY a\.id, la\.n, adx\.n ORDER BY deals DESC, revenue DESC/);
    assert.match(EXPORT_TAB_SQL.clients, /WHERE c\.is_active = true GROUP BY c\.id, fu\.pend, fu\.over/);
    assert.match(EXPORT_TAB_SQL.ads, /FROM ads GROUP BY 1 ORDER BY ads DESC/);
  });
});

// ⚡ performance အဆင့် ၃ — export (Excel/PDF) SQL တိုင်းတွင် row ကန့်သတ်ချက် ရှိရမည်
// (မရှိလျှင် row အားလုံး array အဖြစ် RAM ထဲ ⇒ row ၁၀၀k တွင် memory ကျယ်)
describe('⚡ export query — row ကန့်သတ်ချက် (`LIMIT`)', () => {
  it('EXPORT_MAX_ROWS ရှိ · export SQL အားလုံးတွင် LIMIT ပါ', () => {
    assert.ok(Number.isInteger(EXPORT_MAX_ROWS) && EXPORT_MAX_ROWS > 0, 'EXPORT_MAX_ROWS မ ရှိ');
    const lim = new RegExp(`LIMIT ${EXPORT_MAX_ROWS}$`);
    assert.match(reportRowsQuery({}).sql, lim, 'reportRowsQuery LIMIT မ ပါ');
    assert.match(TIMELINE_ENTRY_PROPS_SQL, lim, 'TIMELINE_ENTRY_PROPS_SQL LIMIT မ ပါ');
    assert.match(EXPORT_TAB_SQL.agents, lim, 'agents LIMIT မ ပါ');
    assert.match(EXPORT_TAB_SQL.ads, lim, 'ads LIMIT မ ပါ');
    const ex = timelineExportQueries({});
    for (const k of ['history', 'transactions', 'ads']) {
      assert.match(ex[k].sql, lim, `timelineExportQueries.${k} LIMIT မ ပါ`);
    }
  });
});
