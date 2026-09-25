// ============================================================
//  ✍️ manualPlots.js — ဆွဲထားသော အကွက်များ → QGIS layer တူတူ (pure · node:test)
//
//  ကာသည့် အချက်များ —
//   · Feature/FeatureCollection/Polygon/MultiPolygon အမျိုးမျိုး လက်ခံမှု
//   · ပိတ်မထားသော ring — အလိုအလျောက် ပိတ် · ဧရိယာ 0 → အမှား
//   · နံပါတ် ထပ်နေလျှင် အမှား · မထည့်ထားလျှင် အလိုအလျောက် စဉ်
//   · အကွက် အရေအတွက် ကန့်သတ် · bbox · set ပုံစံ (saveRows သုံးနိုင်သည့်)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildManualLayer, cleanRing, toRings, MAX_MANUAL_PARCELS } from '../src/lib/manualPlots.js';

/** စတုဂံ ring (မပိတ်ထားလည်း ရသည်) */
const box = (lng, lat, dLng = 0.001, dLat = 0.0005, close = false) => {
  const r = [[lng, lat], [lng + dLng, lat], [lng + dLng, lat + dLat], [lng, lat + dLat]];
  return close ? [...r, [lng, lat]] : r;
};
const poly = (lng, lat, dLng, dLat) => ({ type: 'Polygon', coordinates: [box(lng, lat, dLng, dLat)] });

describe('manualPlots — toRings', () => {
  it('Feature / FeatureCollection / Polygon / MultiPolygon အကုန် ဖြေရှင်းနိုင်သည်', () => {
    assert.equal(toRings(poly(96, 16)).length, 1);
    assert.equal(toRings({ type: 'Feature', geometry: poly(96, 16) }).length, 1);
    assert.equal(toRings({ type: 'FeatureCollection', features: [poly(96, 16), poly(96.1, 16)] }).length, 2);
    assert.equal(toRings({ type: 'MultiPolygon', coordinates: [[box(96, 16, 0.001, 0.0005, true)], [box(96.2, 16, 0.001, 0.0005, true)]] }).length, 2);
    // hole ပါလျှင် outer သာ
    assert.equal(toRings({ type: 'Polygon', coordinates: [box(96, 16, 0.01, 0.005, true), box(96.001, 16.0005, 0.001, 0.0005, true)] }).length, 1);
    assert.deepEqual(toRings({ type: 'Point', coordinates: [96, 16] }), []);
  });
});

describe('manualPlots — cleanRing', () => {
  it('မပိတ်ထားသော ring — အလိုအလျောက် ပိတ်သည်', () => {
    const r = cleanRing(box(96, 16));
    assert.equal(r.length, 5);
    assert.deepEqual(r[0], r[r.length - 1]);
  });
  it('ဂဏန်း အနှစ်ချုပ် (7 လုံး) + အမှတ် ၃ ခုသာ → null', () => {
    assert.equal(cleanRing([[96.123456789, 16.987654321], [96.2, 16.9], [96.3, 16.8], [96.123456789, 16.987654321]])[0][0], 96.1234568);
    assert.equal(cleanRing([[96, 16], [96.001, 16.001], [96.002, 16.002]]), null); // မျဉ်းဖြောင့် — ဧရိယာ 0
    assert.equal(cleanRing([[96, 16], [96.001, 16]]), null); // အမှတ် နည်း
  });
});

describe('manualPlots — buildManualLayer', () => {
  it('အကွက်များ → QGIS set ပုံစံ (saveRows တွင် တန်းသုံးနိုင်)', () => {
    const r = buildManualLayer({
      name: 'manual-live-test',
      label: 'ကွက်များ',
      parcels: [
        { lot: 'A-1', polygon: poly(96.15, 16.83), ward: 'ရပ်ကွက် ၁' },
        { lot: 'A-2', polygon: poly(96.151, 16.83) },
      ],
    }, { by: 'tester' });
    assert.ok(!r.error, r.error);
    const s = r.set;
    assert.equal(s.id, 'manual-live-test');
    assert.equal(s.kind, 'plot');
    assert.equal(s.count, 2);
    assert.equal(s.labelField, 'Plot_No');
    assert.equal(s.sampleLabel, 'A-1');
    assert.ok(s.hash && s.geojson && s.bbox);
    const gj = JSON.parse(s.geojson);
    assert.equal(gj.features.length, 2);
    assert.deepEqual(gj.features[0].properties, { Plot_No: 'A-1', Ward: 'ရပ်ကွက် ၁' });
    assert.equal(gj.features[1].properties.Ward, undefined); // ward သီးသန့် မထည့် — default မရှိ
    assert.equal(s.source.export, 'manual:manual-live-test');
    assert.equal(s.source.by, 'tester');
    // bbox — [s, w, n, e]
    assert.ok(s.bbox[0] < s.bbox[2] && s.bbox[1] < s.bbox[3]);
  });

  it('နံပါတ် မထည့် — အလိုအလျောက် 1, 2 … + သတိပေးချက်', () => {
    const r = buildManualLayer({ parcels: [{ polygon: poly(96, 16) }, { polygon: poly(96.1, 16) }] });
    const lots = JSON.parse(r.set.geojson).features.map((f) => f.properties.Plot_No);
    assert.deepEqual(lots, ['1', '2']);
    assert.ok(r.warnings.some((w) => /အလိုအလျောက်/.test(w)));
  });

  it('နံပါတ် ထပ်နေ → အမှား (400)', () => {
    const r = buildManualLayer({ parcels: [{ lot: 'X', polygon: poly(96, 16) }, { lot: 'x', polygon: poly(96.1, 16) }] });
    assert.match(r.error, /ထပ်နေ/);
  });

  it('ပုံစံ မမှန်သော အကွက် — အကွက် နံပါတ်အားဖြင့် အမှား ပြသည်', () => {
    const r = buildManualLayer({ parcels: [{ lot: 'A', polygon: poly(96, 16) }, { lot: 'B', polygon: { type: 'Point', coordinates: [96, 16] } }] });
    assert.match(r.error, /အကွက် 2/);
  });

  it('parcels ဗလာ / ကန့်သတ် ကျော် → အမှား', () => {
    assert.match(buildManualLayer({}).error, /တစ်ကွက်/);
    const many = Array.from({ length: MAX_MANUAL_PARCELS + 1 }, () => ({ polygon: poly(96, 16) }));
    assert.match(buildManualLayer({ parcels: many }).error, /အများဆုံး/);
  });

  it('default ward — အကွက်တိုင်း အကုန် ပါသည်', () => {
    const r = buildManualLayer({ ward: 'ဗဟန်း', parcels: [{ polygon: poly(96, 16) }, { polygon: poly(96.1, 16) }] });
    for (const f of JSON.parse(r.set.geojson).features) assert.equal(f.properties.Ward, 'ဗဟန်း');
  });
});
