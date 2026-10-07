// ============================================================
//  🔎 မြေပုံ ရှာစကွင်း — QGIS layer ဒေတာ ရှာဖွေရေး (pure)
//
//  စစ်သည့် အချက်များ —
//   · မြန်မာဂဏန်း ("၃၉၅") နှင့် အာရပ်ဂဏန်း ("395") တူညီစွာ ရှာသည်
//   · `fid` (QGIS feature id) ကို မရှာ · `lot` မိတ္တူ (Plot_No ရှိလျှင်) ကို နှစ်ခါ မပြ
//   · တူညီသည့် တန်ဖိုး (ဥပမာ ရပ်ကွက် တစ်ခုထဲက အကွက် ၃၀၀) ကို အုပ်စု တစ်ခုတည်း အဖြစ် စု၍
//     count · ပေါင်းစပ် bbox · ring များ ပြန်သည် (မြေပုံကို ထိုနေရာသို့ ချဲ့နိုင်ရန်)
//   · အဆင့် — အတိအကျ တူ > query ဖြင့် စ > ပါဝင်
//   · limit အတိုင်း ဖြတ် · geojson မမှန်/အလွတ် → crash မဖြစ်
//   · 🏘 တွဲရှာမှု — "16B 103" သာမက **"16,103" · "16 , 103" · "16၊103"** လည်း တူညီစွာ
//     (ကော်မာ/မြန်မာကော်မာ = အကွက်လပ်) · `16` သည် `16A`/`16B` ကို မ ဆွဲယူရ
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AREA_FIELD,
  MAX_RESULT_RINGS,
  attachAreas,
  leadingKeyOf,
  normalizeQuery,
  normalizeSearchText,
  packLayer,
  ringBBox,
  searchPlotLayers,
  searchableProps,
  stripNoiseTokens,
  unionBBox,
  valueMatchScore,
} from '../src/lib/plotSearch.js';

/** စတုဂံ အကွက် — [lng,lat] ring */
const box = (lng, lat, dLng = 0.0005, dLat = 0.0003) => [[
  [lng, lat], [lng + dLng, lat], [lng + dLng, lat + dLat], [lng, lat + dLat], [lng, lat],
]];

const plotLayer = (features) => packLayer({
  setId: 'dagon-seikkan',
  label: 'DagonSeikkan_0',
  kind: 'plot',
  minZoom: 17,
  maxZoom: 20,
  style: { fill: 'rgba(15,225,0,0.8)' },
  geojson: {
    type: 'FeatureCollection',
    features: features.map(([props, coord]) => ({
      type: 'Feature',
      properties: props,
      geometry: { type: 'Polygon', coordinates: box(coord[0], coord[1]) },
    })),
  },
});

describe('🔎 plotSearch — normalize', () => {
  it('မြန်မာဂဏန်း → အာရပ် · ကွက်လပ် · စာလုံးအသေး', () => {
    assert.equal(normalizeSearchText('၃၉၅'), '395');
    assert.equal(normalizeSearchText('  59   Ward  '), '59 ward');
    assert.equal(normalizeSearchText('499+498'), '499+498');
    assert.equal(normalizeSearchText(null), '');
    assert.equal(normalizeSearchText(773), '773');
  });

  it('ring bbox — [minLat, minLng, maxLat, maxLng] · ပေါင်းစည်း', () => {
    const b = ringBBox(box(96.25, 16.83, 0.001, 0.002)[0]);
    assert.equal(b[0], 16.83);
    assert.equal(b[1], 96.25);
    assert.ok(Math.abs(b[2] - 16.832) < 1e-9);
    assert.ok(Math.abs(b[3] - 96.251) < 1e-9);
    assert.deepEqual(unionBBox([1, 2, 3, 4], [0, 3, 5, 4]), [0, 2, 5, 4]);
    assert.deepEqual(unionBBox(null, [1, 2, 3, 4]), [1, 2, 3, 4]);
  });
});

describe('🔎 plotSearch — searchableProps', () => {
  it('fid မပါ · lot မိတ္တူ (Plot_No ရှိလျှင်) မပါ · object/boolean/ရှည်လွန်း မပါ', () => {
    const props = searchableProps({
      fid: 12,
      Plot_No: 395,
      lot: '395', // parser က ထည့်သည့် မိတ္တူ
      Ward: '59 Ward',
      ok: true,
      meta: { a: 1 },
      note: 'x'.repeat(200),
    });
    const keys = props.map((p) => p[0]);
    assert.deepEqual(keys, ['Plot_No', 'Ward']);
    assert.equal(props[0][2], '395');
    assert.equal(props[1][2], '59 ward');
  });

  it('Plot_No မရှိလျှင် lot ကို ထိန်းထားသည် (အကွက် ကော်လံ ခုတ်တည်း)', () => {
    const keys = searchableProps({ lot: '773' }).map((p) => p[0]);
    assert.deepEqual(keys, ['lot']);
  });
});

describe('🔎 plotSearch — searchPlotLayers', () => {
  const layer = plotLayer([
    [{ Plot_No: 395, lot: '395', Ward: '59 Ward' }, [96.2500, 16.8350]],
    [{ Plot_No: 771, lot: '771', Ward: '59 Ward' }, [96.2520, 16.8360]],
    [{ Plot_No: 772, lot: '772', Ward: '60 Ward' }, [96.2600, 16.8400]],
  ]);

  it('အကွက် နံပါတ် — အတိအကျ တူသည့် ရလဒ် ဦးစား · မိတ္တူ (lot) မထပ်', () => {
    const hits = searchPlotLayers([layer], '395');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].field, 'Plot_No');
    assert.equal(hits[0].value, '395');
    assert.equal(hits[0].count, 1);
    assert.equal(hits[0].setLabel, 'DagonSeikkan_0');
    assert.equal(hits[0].minZoom, 17);
    assert.equal(hits[0].fill, 'rgba(15,225,0,0.8)');
    assert.equal(hits[0].rings.length, 1);
    assert.ok(Math.abs(hits[0].center.lat - 16.83515) < 1e-6);
    assert.ok(Math.abs(hits[0].center.lng - 96.25025) < 1e-6);
  });

  it('မြန်မာဂဏန်းဖြင့် ရိုက်လျှင်လည်း တူညီသည့် ရလဒ်', () => {
    const hits = searchPlotLayers([layer], '၇၇၁');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].value, '771');
  });

  it('ရပ်ကွက် — တူညီသည့် တန်ဖိုး ရှိသည့် အကွက်များကို အုပ်စု တစ်ခုတည်း (count + ပေါင်းစပ် bbox)', () => {
    const hits = searchPlotLayers([layer], '59 ward');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].field, 'Ward');
    assert.equal(hits[0].count, 2);
    assert.equal(hits[0].rings.length, 2);
    // အကွက် ၂ ကွက် လုံး ပါသည့် bbox
    assert.ok(Math.abs(hits[0].bbox[1] - 96.25) < 1e-9);
    assert.ok(Math.abs(hits[0].bbox[3] - 96.2525) < 1e-9);
  });

  it('rank — "77" ရိုက်လျှင် အတိအကျ (မရှိ) → "77" ဖြင့် စသည့် 771/772 က ဦးစား (772 တို/တူ)', () => {
    const hits = searchPlotLayers([layer], '77');
    assert.ok(hits.length >= 2);
    assert.deepEqual(hits.map((h) => h.value).sort(), ['771', '772']);
  });

  it('မကိုက်လျှင် ဗလာ · query ဗလာလျှင် ဗလာ · limit အတိုင်း ဖြတ်', () => {
    assert.equal(searchPlotLayers([layer], 'zzz').length, 0);
    assert.equal(searchPlotLayers([layer], '   ').length, 0);
    assert.equal(searchPlotLayers([layer], '7', { limit: 1 }).length, 1);
  });

  it('geojson မမှန်/feature အလွတ် → crash မဖြစ် (empty index)', () => {
    const empty = packLayer({ setId: 'x', geojson: { type: 'FeatureCollection', features: [] } });
    assert.equal(empty.items.length, 0);
    assert.equal(searchPlotLayers([empty, null, undefined], '1').length, 0);
    assert.equal(packLayer({}), null); // setId မရှိ
    assert.equal(packLayer({ setId: 'y', geojson: null }).items.length, 0);
  });

  it('rings အရေအတွက် ကန့်သတ်ချက် (payload မကြီးစေရ)', () => {
    const many = plotLayer(
      Array.from({ length: MAX_RESULT_RINGS + 25 }, (_, i) => [
        { Plot_No: i + 1, Ward: '59 Ward' },
        [96.25 + i * 0.0001, 16.835],
      ]),
    );
    const hits = searchPlotLayers([many], '59 ward');
    assert.equal(hits[0].count, MAX_RESULT_RINGS + 25);
    assert.equal(hits[0].rings.length, MAX_RESULT_RINGS);
  });
});

// ============================================================
//  🏘 ရပ်ကွက် ချိတ်ခြင်း — "16B Ward ထဲက 103" ကို ရှာနိုင်ရန် (၂၀၂၆-၁၀-၀၇)
//  area layer (ရပ်ကွက် polygon) မှ အကွက် တစ်ကွက်ချင်း ဘယ် ရပ်ကွက် ထဲ ကျလဲ တွက်၍
//  `ringWards` (rings နှင့် တွဲနေသည့် အမည် စာရင်း) + ရပ်ကွက် အမည်ဖြင့် ရှာနိုင်မှု
// ============================================================
describe('🏘 plotSearch — attachAreas (ရပ်ကွက် ချိတ်ခြင်း)', () => {
  /** area layer တစ်ခု (ရပ်ကွက် တစ်ခု) — စတုဂံ */
  const areaLayer = (ward, lng, lat, dLng, dLat) => packLayer({
    setId: 'wards-2-area',
    label: 'Wards_2',
    kind: 'area',
    minZoom: 2,
    maxZoom: 15,
    geojson: {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { Ward: ward },
        geometry: { type: 'Polygon', coordinates: box(lng, lat, dLng, dLat) },
      }],
    },
  });

  // အကွက် ၃ ကွက် — 103 တူညီသည် · ရပ်ကွက် မတူ (ယခင် ဖြစ်ရပ်: NorthDagon_1)
  const plots = packLayer({
    setId: 'northdagon-1',
    label: 'NorthDagon_1',
    kind: 'plot',
    style: { fill: '#1b9bff' },
    geojson: {
      type: 'FeatureCollection',
      features: [
        [{ Plot_No: 103 }, [96.215, 16.875]], // 16B Ward ထဲ
        [{ Plot_No: 103 }, [96.224, 16.874]], // ရပ်ကွက် အပြင်
        [{ Plot_No: 103 }, [96.220, 16.867]], // 16 Ward ထဲ
      ].map(([properties, coord]) => ({
        type: 'Feature',
        properties,
        geometry: { type: 'Polygon', coordinates: box(coord[0], coord[1]) },
      })),
    },
  });

  const w16b = areaLayer('16B Ward', 96.213, 16.873, 0.004, 0.005);
  const w16 = areaLayer('16 Ward', 96.218, 16.865, 0.004, 0.005);
  const wards = [w16b, w16, plots];

  it('area layer မရှိလျှင် ဘာ မှ မပြောင်း (ringWards အားလုံး null)', () => {
    const before = searchPlotLayers([plots], '103');
    assert.equal(before.length, 1);
    assert.deepEqual(before[0].ringWards, [null, null, null]);
  });

  it('area အတွင်း ကျသည့် အကွက် — area အမည် + ringWards (rings နှင့် တွဲနေ)', () => {
    attachAreas(wards);
    const hits = searchPlotLayers(wards, '103');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].count, 3);
    assert.equal(hits[0].rings.length, 3);
    assert.equal(hits[0].ringWards.length, 3);
    assert.deepEqual(hits[0].ringWards.filter(Boolean).sort(), ['16 Ward', '16B Ward']);
    assert.equal(hits[0].ringWards.filter((w) => !w).length, 1);
  });

  it('ရပ်ကွက် အမည်ဖြင့် ရှာလျှင် ထို ရပ်ကွက် ထဲက အကွက် အုပ်စု ရသည်', () => {
    const hits = searchPlotLayers(wards, '16b ward');
    assert.ok(hits.length >= 1);
    assert.equal(hits[0].field, AREA_FIELD);
    assert.equal(hits[0].value, '16B Ward');
    assert.equal(hits[0].count, 1);
    assert.deepEqual(hits[0].ringWards, ['16B Ward']);
  });

  it('🏘 စကားလုံး ၂ လုံး — "16b 103" က ထို ရပ်ကွက် ထဲက 103 ကိုသာ ရ (တစ်ကွက်)', () => {
    const hits = searchPlotLayers(wards, '16b 103');
    const plotHit = hits.find((h) => h.field === 'Plot_No');
    assert.ok(plotHit, 'Plot_No အုပ်စု ရရမည်');
    assert.equal(plotHit.count, 1);
    assert.deepEqual(plotHit.ringWards, ['16B Ward']);
    assert.equal(plotHit.rings.length, 1);
  });

  // ============================================================
  //  🔎 "16,102" ကဲ့သို့ **ကော်မာ ဖြင့် တွဲရှာမှု** (၂၀၂၆-၁၀-၀၇ အသုံးပြုသူ တောင်းဆိုချက်)
  //    · "16,102" · "16 , 102" · "16၊102" · "16 102" — လေးမျိုးလုံး တူညီရမည်
  //    · ရပ်ကွက် token သည် **key အလိုက် အတိအကျ** ကိုက်ရမည် — "16" သည် "16 Ward" ကိုသာ
  //      ("16A Ward"/"16B Ward" ကို မ ဆွဲယူရ)
  //    · တစ်လုံးတည်း "102" ရှာမှု (ယခင် အပြုအမူ) မ ပျောက်ရ — ရပ်ကွက် chip ၃ ခု ဆက်ပြရမည်
  // ============================================================
  describe('🔎 ကော်မာ/space ဖြင့် ရပ်ကွက် + အကွက် တွဲရှာခြင်း', () => {
    const areaOf = (name, lng, lat) => packLayer({
      setId: 'wards', label: 'Wards', kind: 'area',
      geojson: {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature', properties: { Ward: name },
          geometry: { type: 'Polygon', coordinates: [[[lng, lat], [lng + 0.004, lat], [lng + 0.004, lat + 0.005], [lng, lat + 0.005], [lng, lat]]] },
        }],
      },
    });
    const p102 = (lng, lat) => ({
      type: 'Feature', properties: { Plot_No: 102 },
      geometry: { type: 'Polygon', coordinates: box(lng, lat) },
    });
    const p1024 = (lng, lat) => ({
      type: 'Feature', properties: { Plot_No: 1024 },
      geometry: { type: 'Polygon', coordinates: box(lng, lat) },
    });
    // 102 သည် 16A · 16B · 16 Ward သုံးခုလုံးတွင် ရှိသည် (1024 က ရပ်ကွက် အတွင်း မ ဝင်)
    const plotsLayer = packLayer({
      setId: 'ND1', label: 'NorthDagon_1', kind: 'plot',
      geojson: {
        type: 'FeatureCollection',
        features: [p102(96.213, 16.873), p102(96.220, 16.867), p102(96.224, 16.862), p1024(96.226, 16.900)],
      },
    });
    const layers = [
      areaOf('16A Ward', 96.212, 16.872),
      areaOf('16B Ward', 96.219, 16.866),
      areaOf('16 Ward', 96.223, 16.861),
      plotsLayer,
    ];
    attachAreas(layers);
    const plotGroup = (q) => searchPlotLayers(layers, q).find((h) => h.field === 'Plot_No');

    it('normalizeQuery — ကော်မာ/မြန်မာကော်မာ/အပြည့်ကော်မာ → အကွက်လပ်', () => {
      assert.equal(normalizeQuery('16,102'), '16 102');
      assert.equal(normalizeQuery('16 , 102'), '16 102');
      assert.equal(normalizeQuery('16၊102'), '16 102');
      assert.equal(normalizeQuery('16，102'), '16 102');
      assert.equal(normalizeQuery('  16  ,  102 '), '16 102');
      // တန်ဖိုးများ၏ ကော်မာ မထိ (query အတွက်သာ)
      assert.equal(normalizeSearchText('1,234'), '1,234');
    });

    // 🆕 ရှာနည်း အသစ် (၂၀၂၆-၁၀-၀၇) — “မည်သည့်နည်းနဲ့ Space ပါပါ ပြစေချင်”
    //    ကော်မာ တစ်မျိုးတည်း မဟုတ်တော့ — `/` `-` `:` `;` `_` `|` `\` `~` အားလုံး အကွက်လပ် အဖြစ်
    it('normalizeQuery — ကော်မာ အပြင် အမှတ်အသား အသစ် အားလုံးလည် အကွက်လပ်', () => {
      for (const q of ['16/102', '16-102', '16–102', '16—102', '16:102', '16;102',
        '16_102', '16|102', '16\\102', '16~102', '16。102', '16；102', '16：102', '16／102', '16、102']) {
        assert.equal(normalizeQuery(q), '16 102', q);
      }
      // မြန်မာ ဂဏန်း + မြန်မာ အမှတ်အသား (၊ · ။) လည် ရ
      assert.equal(normalizeQuery('၁၆၊၁၀၂'), '16 102');
      assert.equal(normalizeQuery('၁၆။၁၀၂'), '16 102');
      // ⚠️ `+` သည် အမှတ်အသား မဟုတ် — မြန်မာ အကွက် အမှတ်တွင် “499+498” ကဲ့သို့ တွဲနံပါတ်
      //    (စိတ်ပိုင်းအကွက် ၂ ခု) တကယ် ရှိသဖြင့် အတိအကျ ရှာနိုင်ရမည်
      assert.equal(normalizeQuery('499+498'), '499+498');
      assert.equal(normalizeSearchText('499+498'), '499+498');
    });

    it('"102" (တစ်လုံးတည်း — ယခင် အပြုအမူ) — အကွက် ၃ ကွက် + ရပ်ကွက် chip ၃ ခု ဆက်ပြရမည်', () => {
      const g = plotGroup('102');
      assert.ok(g, 'Plot_No အုပ်စု ရရမည်');
      assert.equal(g.count, 3);
      assert.deepEqual([...new Set(g.ringWards)].sort(), ['16 Ward', '16A Ward', '16B Ward']);
    });

    for (const q of ['16,102', '16 , 102', '16 ,102', '16၊102', '16 102',
      '16/102', '16-102', '16၊ 102', '16;102', '16:102', '16|102', '16_102',
      '၁၆၊၁၀၂', '၁၆။၁၀၂', '16- 102']) {
      it(`"${q}" → 16 Ward ထဲက 102 ကိုသာ (16A/16B မ ဆွဲယူရ)`, () => {
        const g = plotGroup(q);
        assert.ok(g, `Plot_No အုပ်စု ရရမည် — ${q}`);
        assert.equal(g.count, 1);
        assert.deepEqual(g.ringWards, ['16 Ward']);
        assert.equal(g.rings.length, 1);
      });
    }

    it('"16a,102" → 16A Ward ထဲက 102 (key ဖြင့် တိကျစွာ တိုက်စစ်သည်)', () => {
      const g = plotGroup('16a,102');
      assert.ok(g);
      assert.equal(g.count, 1);
      assert.deepEqual(g.ringWards, ['16A Ward']);
    });

    // 🆕 ရှာနည်း အသစ် — **ကော်လံ အမည်ပါ** ရိုက်တတ်သူများအတွက် ("ရပ်ကွက် ၁၆ အကွက် ၁၀၂")
    //    · ဒုတိယ အလှည့် (ရလဒ် မ ရလျှင်သာ) တွင် အဓိပ္ပာယ် မပါသည့် စကားလုံး ဖယ်၍ ပြန်ရှာသည်
    //    · "59 ward" ကဲ့သို့ ရလဒ် ရပြီးသား query ကို လုံးဝ မ ထိ (ပထမ အလှည့်တွင် ရသည်)
    it('🗣 stripNoiseTokens — အဓိပ္ပာယ် မပါသည့် စကားလုံး ဖယ်ခြင်း (အားလုံး ဖြစ်လျှင် ဗလာ)', () => {
      assert.deepEqual(stripNoiseTokens(['ရပ်ကွက်', '16', 'အကွက်', '102']), ['16', '102']);
      assert.deepEqual(stripNoiseTokens(['ward', '16', 'plot', '102']), ['16', '102']);
      assert.deepEqual(stripNoiseTokens(['plot', 'no', '102']), ['102']);
      // အားလုံး ဖယ်သွားလျှင် [] — caller က ထိုအခါ fallback မ လုပ် (ဗလာ query ဖြစ်မသွားစေရ)
      assert.deepEqual(stripNoiseTokens(['ward', 'ရပ်ကွက်']), []);
      assert.deepEqual(stripNoiseTokens(['16A', '102']), ['16A', '102']);
    });

    it('🗣 ကော်လံ အမည်ပါ ရိုက်လျှင်လည် ရ — “ရပ်ကွက် ၁၆ အကွက် ၁၀၂” · “ward 16 plot 102”', () => {
      for (const q of ['ရပ်ကွက် ၁၆ အကွက် ၁၀၂', 'ward 16 plot 102', 'plot no 102 ward 16', 'ရပ်ကွက် 16၊ အကွက် 102']) {
        const g = plotGroup(q);
        assert.ok(g, `Plot_No အုပ်စု ရရမည် — ${q}`);
        assert.equal(g.count, 1, `${q} → 16 Ward ထဲက 102 တစ်ကွက်တည်း`);
        assert.deepEqual(g.ringWards, ['16 Ward'], q);
      }
      // ရပ်ကွက် အမည်သာ ရိုက်လျှင်လည် ထို ရပ်ကွက် ၏ အကွက် အားလုံး (fallback ဖြင့်) ရသည်
      const ward = searchPlotLayers(layers, 'ရပ်ကွက် 16 Ward').find((h) => h.field === 'Ward');
      assert.ok(ward);
      assert.equal(ward.value, '16 Ward');
      assert.equal(ward.count, 1);
      // စကားလုံး တစ်လုံးတည်း (noise တစ်ခုတည်း) ရိုက်လျှင် fallback မ လုပ် — တန်ဖိုးထဲ ပါသည့်
      // ရပ်ကွက် အုပ်စု များ ယခင် အတိုင်း ရ (area layer ၃ + အကွက် layer ၏ @area ၃)
      const only = searchPlotLayers(layers, 'ward');
      assert.ok(only.length >= 3);
      assert.ok(only.every((h) => h.value.toLowerCase().includes('ward')));
    });

    it('🗣 fallback လည် ရလဒ် မ ရှိလျှင် ဗလာ — အလကား ရလဒ် မ ဖန်တီးရ ("ward 999999")', () => {
      assert.equal(searchPlotLayers(layers, 'ward 999999').length, 0);
      // ပထမ အလှည့်တွင် ရလျှင် ဒုတိယ အလှည့် မ လုပ် — "59 ward" သည် ယခင် အပြုအမူ အတိုင်း
      // (noise ဖယ်လျှင် "59" ဖြစ်သွားသဖြင့် Plot_No 59 က ဦးစားရောက်နိုင်သည် — ထို အပြုအမူ မ ဖြစ်ရ)
      const l2 = packLayer({
        setId: 'L2', label: 'L2', kind: 'plot',
        geojson: {
          type: 'FeatureCollection',
          features: [395, 771].map((n, i) => ({
            type: 'Feature', properties: { Plot_No: n, Ward: '59 Ward' },
            geometry: { type: 'Polygon', coordinates: box(96.2500 + i * 0.002, 16.8350 + i * 0.001) },
          })),
        },
      });
      const exact = searchPlotLayers([l2], '59 ward');
      assert.equal(exact.length, 1);
      assert.equal(exact[0].field, 'Ward');
      assert.equal(exact[0].value, '59 Ward');
      assert.equal(exact[0].count, 2);
    });

    it('ကိန်း token သည် တန်ဖိုး အတွင်း ပါဝင်ရုံဖြင့် မ ကိုက်ရ — "16,102" သည် 1024 ကို မ ဆွဲယူရ', () => {
      assert.equal(valueMatchScore('102', '1024'), null);
      assert.equal(valueMatchScore('102', '102'), 0);
      assert.equal(valueMatchScore('16', '16 ward'), 0);
      assert.equal(valueMatchScore('16', '16a ward'), null);
      assert.equal(leadingKeyOf('16a ward'), '16a');
      assert.equal(plotGroup('16,1024'), undefined);
    });
  });

  it('တစ်ကွက်တည်း မကိုက်လျှင် — စကားလုံး ၂ လုံး ဖြင့် ဗလာ (AND ဖြစ်သည်)', () => {
    assert.equal(searchPlotLayers(wards, '16b 999999').filter((h) => h.field === 'Plot_No').length, 0);
    // တစ်လုံးတည်း ၉၉၉၉၉၉ လည်း မရှိ
    assert.equal(searchPlotLayers(wards, '999999').length, 0);
  });
});
