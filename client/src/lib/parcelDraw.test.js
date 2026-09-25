// ============================================================
//  ✍️ parcelDraw.js — manual parcel editor helpers (pure · vitest)
// ============================================================
import { describe, expect, it } from 'vitest';
import {
  fromLayerSet,
  nextAutoLot,
  nextParcelId,
  parcelPolygon,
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

  it('nextParcelId / ringCenter', () => {
    expect(nextParcelId([1, 3, 2])).toBe(4);
    expect(nextParcelId([])).toBe(1);
    const c = ringCenter([[96.15, 16.83], [96.17, 16.85]]);
    expect(c[0]).toBeCloseTo(16.84);
    expect(c[1]).toBeCloseTo(96.16);
  });
});
