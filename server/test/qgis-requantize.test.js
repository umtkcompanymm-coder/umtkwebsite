// ============================================================
//  🪶 Plot layer coordinate backfill — scripts/qgis-plots-requantize.mjs (pure helpers)
//
//  စစ်သည့် အချက်များ —
//   · 7 ဒသမ coordinate → 5 ဒသမ (~1.1 m) သို့ ချုံ့ပြီး သိမ်းမည့် collection ပြန်သည်
//   · properties ကို **လုံးဝ မထိ** (မြေကွက် နံပါတ်/ရပ်ကွက် မပျက်)
//   · idempotent — ချုံ့ပြီးသား layer ကို ပြန်ပြေးလျှင် changed = 0 (ထပ်မရေးရ)
//   · MultiPolygon · geometry မပါသော feature (အတိုင်း ထား)
//   · bbox ကို ချုံ့ပြီး coordinate မှ ပြန်တွက် · hash သည် sha1 ၁၀ လုံး
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { requantizeCollection, layerHash } from '../scripts/qgis-plots-requantize.mjs';
import { COORD_DIGITS } from '../src/lib/qgisExport.js';

const PRECISE = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { Plot_No: 773, lot: '773', Ward: '59 Ward' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [96.253913123, 16.839554987],
          [96.254096111, 16.839554222],
          [96.254096333, 16.839805444],
          [96.253913123, 16.839554987],
        ]],
      },
    },
  ],
};

const decimals = (n) => (String(n).split('.')[1] || '').length;

describe('requantizeCollection — coordinate ချုံ့', () => {
  it('5 ဒသမသို့ ချုံ့ပြီး အားလုံး ≤ COORD_DIGITS ဖြစ်သည်', () => {
    const r = requantizeCollection(PRECISE);
    assert.equal(r.features, 1);
    assert.equal(r.changed, 1);
    const ring = r.collection.features[0].geometry.coordinates[0];
    assert.deepEqual(ring[0], [96.25391, 16.83955]);
    for (const [lng, lat] of ring) {
      assert.ok(decimals(lng) <= COORD_DIGITS, `lng ${lng} ပိုတိတိကျကျ`);
      assert.ok(decimals(lat) <= COORD_DIGITS, `lat ${lat} ပိုတိတိကျကျ`);
    }
    assert.ok(r.afterBytes < r.beforeBytes, 'ချုံ့ပြီး payload သေးရမည်');
  });

  it('properties ကို လုံးဝ မထိ', () => {
    const r = requantizeCollection(PRECISE);
    assert.deepEqual(r.collection.features[0].properties, PRECISE.features[0].properties);
    assert.equal(r.collection.type, 'FeatureCollection');
  });

  it('idempotent — ချုံ့ပြီးသားကို ပြန်ပြေးလျှင် changed 0', () => {
    const once = requantizeCollection(PRECISE).collection;
    const twice = requantizeCollection(once);
    assert.equal(twice.changed, 0);
    assert.deepEqual(twice.collection.features[0].geometry, once.features[0].geometry);
  });

  it('MultiPolygon ကိုလည်း ချုံ့သည်', () => {
    const mp = {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { n: 1 },
        geometry: { type: 'MultiPolygon', coordinates: [[[[96.111111111, 16.222222222], [96.333333333, 16.222222222], [96.333333333, 16.444444444], [96.111111111, 16.222222222]]]] },
      }],
    };
    const r = requantizeCollection(mp);
    assert.equal(r.changed, 1);
    assert.deepEqual(r.collection.features[0].geometry.coordinates[0][0][0], [96.11111, 16.22222]);
  });

  it('geometry မပါ/polygon မဟုတ်သော feature ကို အတိုင်း ထား (ဒေတာ မကျေး)', () => {
    const gj = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { a: 1 }, geometry: null },
        { type: 'Feature', properties: { a: 2 }, geometry: { type: 'Point', coordinates: [96.123456789, 16.123456789] } },
      ],
    };
    const r = requantizeCollection(gj);
    assert.equal(r.changed, 0);
    assert.equal(r.features, 2);
    assert.equal(r.collection.features[1].geometry.coordinates[0], 96.123456789);
  });

  it('bbox သည် ချုံ့ပြီး coordinate မှ တွက်သည် (bboxOf နှင့် တွဲ)', async () => {
    const { bboxOf } = await import('../src/lib/qgisExport.js');
    const r = requantizeCollection(PRECISE);
    assert.deepEqual(bboxOf(r.collection.features), [16.83955, 96.25391, 16.83981, 96.2541]);
  });

  it('hash — sha1 ၏ ပထမ ၁၀ လုံး · ဒေတာ ပြောင်းလျှင် hash ပြောင်း', () => {
    const a = requantizeCollection(PRECISE).collection;
    assert.equal(layerHash(a).length, 10);
    assert.equal(layerHash(a), layerHash(requantizeCollection(PRECISE).collection), 'တူညီသော ဒေတာ → တူညီ hash');
    assert.notEqual(layerHash(a), layerHash(PRECISE), 'မူရင်း (7dp) နှင့် hash မတူရ');
  });
});
