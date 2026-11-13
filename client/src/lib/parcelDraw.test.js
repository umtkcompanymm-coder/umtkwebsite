// ============================================================
//  ✍️ parcelDraw.js — manual parcel editor helpers (pure · vitest)
// ============================================================
import { describe, expect, it } from 'vitest';
import {
  fromLayerSet,
  nearestWithin,
  nextAutoLot,
  nextAutoLotFrom,
  nextParcelId,
  parcelPolygon,
  renumberParcels,
  ringCenter,
  toApiParcels,
} from './parcelDraw.js';

const BOX_RING = [[16.83, 96.15], [16.83, 96.156], [16.834, 96.156], [16.834, 96.15]]; // [lat,lng]

describe('parcelDraw — ပုံစံ ပြောင်းခြင်း', () => {
  it('parcelPolygon — [lat,lng] → GeoJSON [lng,lat]', () => {
    const gj = parcelPolygon(BOX_RING);
    expect(gj.coordinates[0][0]).toEqual([96.15, 16.83]);
    expect(gj.type).toBe('Polygon');
  });

  it('toApiParcels — lot ဗလာ ချန်၍ server body ပုံစံ', () => {
    const out = toApiParcels([
      { id: 1, lot: 'A-1', ring: BOX_RING, ward: '' },
      { id: 2, lot: '', ring: BOX_RING },
      { id: 3, lot: 'X', ring: [] }, // မဆွဲရသေး — ချန်
    ], 'ဗဟန်း');
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({ lot: 'A-1', ward: 'ဗဟန်း', polygon: { type: 'Polygon', coordinates: [[[96.15, 16.83], [96.156, 16.83], [96.156, 16.834], [96.15, 16.834]]] } });
    expect(out[1].lot).toBe('');
  });

  it('fromLayerSet — server geojson → parcels state (ပြင်ရန် ပြန်ဖွင့်)', () => {
    const set = {
      geojson: JSON.stringify({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: { Plot_No: 'M-7', Ward: '59' }, geometry: { type: 'Polygon', coordinates: [[[96.15, 16.83], [96.156, 16.83], [96.156, 16.834], [96.15, 16.834], [96.15, 16.83]]] } },
        ],
      }),
    };
    const out = fromLayerSet(set);
    expect(out).toHaveLength(1);
    expect(out[0].lot).toBe('M-7');
    expect(out[0].ward).toBe('59');
    expect(out[0].ring).toHaveLength(4); // ပိတ်ထားသည့် နောက်ဆုံးအမှတ် ဖယ်
    expect(out[0].ring[0]).toEqual([16.83, 96.15]);
    expect(fromLayerSet({ geojson: 'not json' })).toEqual([]);
  });

  it('nextAutoLot — ရှိပြီးသား ဂဏန်း ကျော်၍ လွတ်သည့် နံပါတ်', () => {
    expect(nextAutoLot([{ lot: '1' }, { lot: '2' }, { lot: 'M-9' }])).toBe('3');
    expect(nextAutoLot([])).toBe('1');
    expect(nextAutoLot([{ lot: 'A' }])).toBe('1');
  });

  it('nextAutoLotFrom — နောက်ဆုံး ဂဏန်း၏ နောက်တစ်လုံး (fallback ပါ)', () => {
    expect(nextAutoLotFrom([{ lot: '773' }, { lot: '774' }, { lot: 'A-9' }])).toBe('775');
    expect(nextAutoLotFrom([{ lot: '9' }, { lot: '3' }])).toBe('10');
    expect(nextAutoLotFrom([{ lot: 'A' }], '500')).toBe('500');
    expect(nextAutoLotFrom([], null)).toBe('1');
  });

  it('renumberParcels — ရွေးထားသများ (သို့) အားလုံးကို အစဉ်လိုက်', () => {
    const list = [{ id: 1, lot: 'a' }, { id: 2, lot: 'b' }, { id: 3, lot: 'c' }];
    expect(renumberParcels(list, 10).map((p) => p.lot)).toEqual(['10', '11', '12']);
    const sel = renumberParcels(list, 5, [3, 1]);
    expect(sel.map((p) => p.lot)).toEqual(['5', 'b', '6']);
    expect(renumberParcels(list, 'x').map((p) => p.lot)).toEqual(['1', '2', '3']);
  });

  it('nearestWithin — tolPx အတွင်း အနီးဆုံး အမှတ်သာ', () => {
    const cands = [
      { latLng: 'A', p: { x: 10, y: 10 } },
      { latLng: 'B', p: { x: 30, y: 10 } },
    ];
    expect(nearestWithin({ x: 12, y: 12 }, cands, 12)).toBe('A');
    expect(nearestWithin({ x: 22, y: 22 }, cands, 12)).toBeNull(); // အနီးဆုံး 14px+ — မကျ
    expect(nearestWithin({ x: 0, y: 0 }, [], 12)).toBeNull();
  });

  it('nextParcelId / ringCenter', () => {
    expect(nextParcelId([1, 3, 2])).toBe(4);
    expect(nextParcelId([])).toBe(1);
    const c = ringCenter([[96.15, 16.83], [96.17, 16.85]]);
    expect(c[0]).toBeCloseTo(16.84);
    expect(c[1]).toBeCloseTo(96.16);
  });
});
