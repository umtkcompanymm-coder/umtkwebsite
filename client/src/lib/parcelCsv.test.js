// ============================================================
//  📥 parcelCsv.js — CSV → ကွက်နံပါတ် တန်းစီ / polygon (pure · vitest)
// ============================================================
import { describe, expect, it } from 'vitest';
import { parseGeojsonRing, parseParcelCsv, parseWktRing, splitCsvLine } from './parcelCsv.js';

const WKT = 'POLYGON ((96.15 16.83, 96.156 16.83, 96.156 16.834, 96.15 16.834, 96.15 16.83))';

describe('parcelCsv — CSV ဖတ်ခြင်း', () => {
  it('splitCsvLine — quote နှင့် "" escape', () => {
    expect(splitCsvLine('a, "b, c", d')).toEqual(['a', 'b, c', 'd']);
    expect(splitCsvLine('x,,y')).toEqual(['x', '', 'y']);
  });

  it('parseWktRing — "lng lat" → [lat,lng] (Leaflet အစီအစဉ်)', () => {
    const ring = parseWktRing(WKT);
    expect(ring).toHaveLength(5);
    expect(ring[0]).toEqual([16.83, 96.15]);
    expect(parseWktRing('SRID=4326;' + WKT)).not.toBeNull();
    expect(parseWktRing('POINT (1 2)')).toBeNull();
    expect(parseWktRing('POLYGON ((1 2, 3 4))')).toBeNull(); // အမှတ် မလုံလောက်
  });

  it('parseGeojsonRing — Feature / Polygon / MultiPolygon', () => {
    const poly = { type: 'Polygon', coordinates: [[[96.1, 16.8], [96.2, 16.8], [96.2, 16.9]]] };
    expect(parseGeojsonRing(JSON.stringify(poly))[0]).toEqual([16.8, 96.1]);
    const feature = { type: 'Feature', properties: {}, geometry: poly };
    expect(parseGeojsonRing(feature)).toHaveLength(3);
    const multi = { type: 'MultiPolygon', coordinates: [[[[96.1, 16.8], [96.2, 16.8], [96.2, 16.9]]]] };
    expect(parseGeojsonRing(multi)).toHaveLength(3);
    expect(parseGeojsonRing('not json')).toBeNull();
  });

  it('ကွက်နံပါတ် စာရင်း (polygon မပါ) → queue', () => {
    const csv = ['lot,ward', '773,59', '774,59', '775,60'].join('\n');
    const res = parseParcelCsv(csv);
    expect(res.rows).toBe(3);
    expect(res.queue).toEqual([
      { lot: '773', ward: '59' },
      { lot: '774', ward: '59' },
      { lot: '775', ward: '60' },
    ]);
    expect(res.parcels).toEqual([]);
    expect(res.errors).toEqual([]);
  });

  it('WKT ကော်လံ ပါလျှင် polygon ကွက် ဖြစ်သည် (BOM + CRLF + quote ပါ)', () => {
    const csv = `\uFEFFPlot_No,Ward,WKT\r\n"1",59,"${WKT}"\r\n"2",60,"${WKT}"\r\n`;
    const res = parseParcelCsv(csv);
    expect(res.parcels).toHaveLength(2);
    expect(res.parcels[0].lot).toBe('1');
    expect(res.parcels[0].ward).toBe('59');
    expect(res.parcels[0].ring[0]).toEqual([16.83, 96.15]);
    expect(res.queue).toEqual([]);
  });

  it('ကော်လံ နာမည် အမျိုးမျိုး (မြန်မာ · ကွက်လပ် · case) + geojson ကော်လံ', () => {
    const gj = JSON.stringify({ type: 'Polygon', coordinates: [[[96.1, 16.8], [96.2, 16.8], [96.2, 16.9]]] }).replace(/"/g, '""');
    const csv = `"ကွက်အမှတ်",ရပ်ကွက်,geojson\n"A-1",ဗဟန်း,"${gj}"`;
    const res = parseParcelCsv(csv);
    expect(res.parcels).toHaveLength(1);
    expect(res.parcels[0].lot).toBe('A-1');
    expect(res.parcels[0].ward).toBe('ဗဟန်း');
  });

  it('မမှန်သော လိုင်းများ → errors (ကျန် လိုင်းများ ဆက်ဖတ်)', () => {
    const csv = ['lot,wkt', '1,POINT (1 2)', ',POLYGON ((1 2, 3 4, 5 6))', '2,'].join('\n');
    const res = parseParcelCsv(csv);
    expect(res.errors).toHaveLength(2);
    expect(res.errors[0]).toContain('လိုင်း 2');
    expect(res.queue).toEqual([{ lot: '2', ward: '' }]);
  });

  it('ခေါင်းစီး မရှိ / ဖိုင် ဗလာ → error', () => {
    expect(parseParcelCsv('').errors[0]).toContain('ဗလာ');
    expect(parseParcelCsv('a,b\n1,2').errors[0]).toContain('ကော်လံ ခေါင်းစီး');
  });

  it('maxParcels — ကန့်သတ်ချက် ကျော်လျှင် ရပ်၍ သတိပေး', () => {
    const csv = ['lot,wkt', `1,"${WKT}"`, `2,"${WKT}"`].join('\n');
    const res = parseParcelCsv(csv, { maxParcels: 1 });
    expect(res.parcels).toHaveLength(1);
    expect(res.errors[0]).toContain('အများဆုံး 1');
  });
});
