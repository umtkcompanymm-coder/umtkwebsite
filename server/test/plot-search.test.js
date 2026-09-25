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
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_RESULT_RINGS,
  normalizeSearchText,
  packLayer,
  ringBBox,
  searchPlotLayers,
  searchableProps,
  unionBBox,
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
