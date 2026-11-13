import { describe, expect, it } from 'vitest';
import { coordsOf, distanceKm, formatKm, nearbyOf } from './nearby.js';

const item = (id, latitude, longitude, extra = {}) => ({ id, latitude, longitude, ...extra });

describe('📍 nearby — မှတ်တိုင် အနီးရှိ အိမ်ခြံမြေ', () => {
  it('distanceKm — သုည နှင့် လူသိများ အကွာအဝေး (ရန်ကုန် ↔ မန္တလေး ≈ ၅၇၀ km)', () => {
    expect(distanceKm(16.8, 96.15, 16.8, 96.15)).toBeCloseTo(0, 5);
    const km = distanceKm(16.8661, 96.1951, 21.9588, 96.0891);
    expect(km).toBeGreaterThan(540);
    expect(km).toBeLessThan(600);
  });

  it('distanceKm — မမှန်သော တန်ဖိုး → null', () => {
    expect(distanceKm('x', 96, 16, 96)).toBeNull();
    expect(distanceKm(null, undefined, 16, 96)).toBeNull();
  });

  it('coordsOf — ကိုဩဒိနိတ် မ ပြည့်/သုည → null', () => {
    expect(coordsOf({ latitude: 16.8, longitude: 96.1 })).toEqual({ lat: 16.8, lng: 96.1 });
    expect(coordsOf({ latitude: '16.8', longitude: '96.1' })).toEqual({ lat: 16.8, lng: 96.1 });
    expect(coordsOf({ latitude: null, longitude: 96 })).toBeNull();
    expect(coordsOf({ latitude: 0, longitude: 0 })).toBeNull();
    expect(coordsOf(null)).toBeNull();
  });

  it('nearbyOf — radius အတွင်း သာ · အနီးဆုံး အစဉ် · limit', () => {
    const pin = { lat: 16.8, lng: 96.15 };
    const items = [
      item(1, 16.86, 96.15), // ~6.7 km — radius ပြင်
      item(2, 16.805, 96.15), // ~0.56 km
      item(3, 16.795, 96.15), // ~0.56 km
      item(4, 16.7951, 96.1501), // ~0.55 km — အနီးဆုံး
      item(5, null, null), // ကိုဩဒိနိတ် မ ရှိ
    ];
    const r = nearbyOf(pin, items, { radiusKm: 3 });
    expect(r.total).toBe(3);
    expect(r.items.map((x) => x.p.id)).toEqual([4, 2, 3]);
    expect(r.items[0].km).toBeLessThan(r.items[1].km);
    // limit
    expect(nearbyOf(pin, items, { radiusKm: 3, limit: 2 }).items.length).toBe(2);
    // total သည် limit မတိုင်မီ စုစုပေါင်း
    expect(nearbyOf(pin, items, { radiusKm: 3, limit: 1 }).total).toBe(3);
  });

  it('nearbyOf — မှတ်တိုင် မမှန်/စာရင်း ဗလာ → ဗလာ (crash မ ဖြစ်)', () => {
    expect(nearbyOf(null, [item(1, 16.8, 96.15)])).toEqual({ items: [], total: 0, radiusKm: 3 });
    expect(nearbyOf({ lat: 16.8, lng: 96.15 }, null).total).toBe(0);
    expect(nearbyOf({ lat: 16.8, lng: 96.15 }, []).items).toEqual([]);
  });

  it('nearbyOf — radius ကို ချိန်နိုင် (5 km)', () => {
    const pin = { lat: 16.8, lng: 96.15 };
    const items = [item(1, 16.83, 96.15)]; // ~3.3 km
    expect(nearbyOf(pin, items, { radiusKm: 3 }).total).toBe(0);
    expect(nearbyOf(pin, items, { radiusKm: 5 }).total).toBe(1);
  });

  it('formatKm — မီတာ/km', () => {
    expect(formatKm(0.42)).toBe('420 m');
    expect(formatKm(0.004)).toBe('10 m'); // အနည်းဆုံး 10 m ဟု ပြ
    expect(formatKm(1.24)).toBe('1.2 km');
    expect(formatKm(12.6)).toBe('13 km');
    expect(formatKm(null)).toBe('');
  });
});
