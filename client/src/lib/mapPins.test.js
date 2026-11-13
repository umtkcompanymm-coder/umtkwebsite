// 🧷 mapPins — အသုံးပြုသူ မှတ်တိုင် (pin) သိမ်းဆည်းမှု စမ်းသပ်ချက်
// Leaflet/React မ ပါသော pure လုပ်ငန်းစဉ်များသာ — localStorage ကို အတု ဖြင့် စမ်းသည်
import { describe, it, expect } from 'vitest';
import {
  MAX_LABEL, MAX_PINS, PINS_KEY, addPin, formatCoords, loadPins, nextPinLabel,
  removePin, sanitizePin, savePins, updatePinLabel,
} from './mapPins.js';

function fakeStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
  };
}

describe('mapPins — sanitizePin', () => {
  it('မှန်ကန်သော entry ကို လက်ခံသည်', () => {
    expect(sanitizePin({ id: 'a1', lat: 16.84, lng: 96.17, label: 'နေရာ', at: 5 }))
      .toEqual({ id: 'a1', lat: 16.84, lng: 96.17, label: 'နေရာ', at: 5 });
  });

  it('lat/lng မ ရှိ · အပိုင်းအခြား ကျော် · id မ ရှိ လျှင် null', () => {
    expect(sanitizePin(null)).toBe(null);
    expect(sanitizePin({ id: 'x', lng: 96 })).toBe(null);
    expect(sanitizePin({ id: 'x', lat: 91, lng: 96 })).toBe(null);
    expect(sanitizePin({ id: 'x', lat: 16, lng: 181 })).toBe(null);
    expect(sanitizePin({ lat: 16, lng: 96 })).toBe(null);
  });

  it('နာမည် ဗလာ ဖြစ်လျှင် မူလနာမည် · ရှည်လျှင် ဖြတ်သည်', () => {
    expect(sanitizePin({ id: 'x', lat: 1, lng: 2, label: '   ' }).label).toBe('မှတ်တိုင်');
    expect(sanitizePin({ id: 'x', lat: 1, lng: 2, label: 'က'.repeat(200) }).label.length).toBe(MAX_LABEL);
  });

  it('ကိန်းဂဏန်း စာသား ကို ကိန်းအဖြစ် ပြောင်းသည်', () => {
    expect(sanitizePin({ id: 'x', lat: '16.8', lng: '96.2' })).toMatchObject({ lat: 16.8, lng: 96.2 });
  });
});

describe('mapPins — သိမ်း/ဖတ်', () => {
  it('သိမ်းပြီး ပြန်ဖတ်နိုင်သည်', () => {
    const st = fakeStore();
    const pins = addPin([], 16.84, 96.17, 'အိမ်');
    expect(savePins(pins, st)).toBe(true);
    expect(loadPins(st)[0]).toMatchObject({ lat: 16.84, lng: 96.17, label: 'အိမ်' });
  });

  it('JSON မမှန် / array မဟုတ် လျှင် ဗလာ array (throw မ ရ)', () => {
    expect(loadPins(fakeStore({ [PINS_KEY]: 'oops' }))).toEqual([]);
    expect(loadPins(fakeStore({ [PINS_KEY]: '{"a":1}' }))).toEqual([]);
    expect(loadPins(null)).toEqual([]);
  });

  it('မမှန်သော entry များကို ကျော်သည်', () => {
    const st = fakeStore({ [PINS_KEY]: JSON.stringify([
      { id: 'ok', lat: 16, lng: 96, label: 'A' },
      { id: 'bad', lat: 'x', lng: 96 },
      { id: 'far', lat: 999, lng: 96 },
    ]) });
    expect(loadPins(st).map((p) => p.id)).toEqual(['ok']);
  });

  it('localStorage မရ (quota) လျှင် false ပြန် — throw မ ရ', () => {
    expect(savePins([], { getItem: () => null, setItem: () => { throw new Error('quota'); } })).toBe(false);
  });

  it('အရေအတွက် ကျော်လျှင် အဟောင်းဆုံးကို ဖြတ်သည်', () => {
    let pins = [];
    for (let i = 0; i < MAX_PINS + 3; i += 1) pins = addPin(pins, 16 + i / 1000, 96, 'p' + i, 1000 + i);
    expect(pins).toHaveLength(MAX_PINS);
    expect(pins[pins.length - 1].label).toBe('p' + (MAX_PINS + 2));
  });
});

describe('mapPins — ပြင်/ဖျက်/နာမည်', () => {
  const base = [
    { id: 'a', lat: 16, lng: 96, label: 'မှတ်တိုင် 1', at: 1 },
    { id: 'b', lat: 17, lng: 96, label: 'မှတ်တိုင် 2', at: 2 },
  ];

  it('နာမည် ပြင်သည် · ဗလာ ဖြစ်လျှင် မူလနာမည် ပြန်', () => {
    expect(updatePinLabel(base, 'a', 'ဈေးဆိုင်')[0].label).toBe('ဈေးဆိုင်');
    expect(updatePinLabel(base, 'a', '   ')[0].label).toBe('မှတ်တိုင်');
  });

  it('ဖျက်သည် · မ ရှိသော id ဖြစ်လျှင် ဘာမှ မ ပြောင်း', () => {
    expect(removePin(base, 'a').map((p) => p.id)).toEqual(['b']);
    expect(removePin(base, 'zzz')).toHaveLength(2);
  });

  it('မမှန်သော ကိုဩဒိနိတ် ဖြင့် addPin လျှင် မူလ array (reference တူ)', () => {
    expect(addPin(base, 'x', 96, 'no')).toBe(base);
    expect(addPin(base, 120, 96, 'no')).toBe(base);
  });

  it('နောက်နာမည် သည် မထပ်စေရ', () => {
    expect(nextPinLabel(base)).toBe('မှတ်တိုင် 3');
    expect(nextPinLabel([{ id: 'a', lat: 1, lng: 2, label: 'မှတ်တိုင် 2' }])).toBe('မှတ်တိုင် 3');
    expect(nextPinLabel([], 'Pin')).toBe('Pin 1');
  });

  it('ကိုဩဒိနိတ် ဖော်ပြချက် — ဒသမ ၅ လုံး', () => {
    expect(formatCoords(16.84091, 96.17352)).toBe('16.84091, 96.17352');
  });
});
