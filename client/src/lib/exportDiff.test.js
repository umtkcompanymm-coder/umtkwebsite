import { describe, expect, it } from 'vitest';
import { compareExports, compareLayerStyles, normValue } from './exportDiff.js';

const set = (id, style, label = id) => ({ id, label, style });
const styleOf = (s) => s.style; // test အတွက် ရိုး style ကို တိုက်ရိုက် ယူ

describe('🎨 exportDiff — export နှစ်ခု အရောင် နှိုင်းယှဉ်ချက်', () => {
  it('normValue — အရောင် စာလုံး အသေး · ဂဏန်း ၂ ဆက်', () => {
    expect(normValue('#AABBCC', 'color')).toBe('#aabbcc');
    expect(normValue(0.12345, 'number')).toBe(0.12);
    expect(normValue('x', 'number')).toBeNull();
    expect(normValue(undefined, 'text')).toBe('');
  });

  it('compareLayerStyles — တူလျှင် ဗလာ · မတူလျှင် field အလိုက်', () => {
    const a = { fill: '#00FF06', stroke: '#159615', weight: 1, fillOpacity: 1, fillStyle: 'solid', labelColor: '#323232' };
    expect(compareLayerStyles(a, { ...a, fill: '#00ff06' })).toEqual([]);
    const ch = compareLayerStyles(a, { ...a, fill: '#ff0000', weight: 2 });
    expect(ch.map((c) => c.key)).toEqual(['fill', 'weight']);
    expect(ch[0]).toMatchObject({ from: '#00ff06', to: '#ff0000', kind: 'color' });
    expect(ch[0].label).toBe('အဖြည့် အရောင်');
    // undefined → null/'' ဖြစ်လျှင်လည်း crash မ ဖြစ်
    expect(compareLayerStyles(null, null)).toEqual([]);
  });

  it('compareExports — same / changed / added / removed + counts', () => {
    const prev = [
      set('a', { fill: '#00ff06', stroke: '#159615', weight: 1, fillOpacity: 1, fillStyle: 'solid', labelColor: '#323232' }),
      set('b', { fill: '#0000ff', stroke: '#159615', weight: 1, fillOpacity: 1, fillStyle: 'solid', labelColor: '#323232' }),
      set('c', { fill: '#ffff00', stroke: '#159615', weight: 1, fillOpacity: 1, fillStyle: 'solid', labelColor: '#323232' }),
    ];
    const next = [
      set('a', { fill: '#00ff06', stroke: '#159615', weight: 1, fillOpacity: 1, fillStyle: 'solid', labelColor: '#323232' }),
      set('b', { fill: '#ff0000', stroke: '#159615', weight: 2, fillOpacity: 1, fillStyle: 'solid', labelColor: '#323232' }),
      set('d', { fill: '#123456', stroke: '#159615', weight: 1, fillOpacity: 1, fillStyle: 'solid', labelColor: '#323232' }),
    ];
    const { rows, counts } = compareExports(prev, next, styleOf);
    expect(counts).toEqual({ same: 1, changed: 1, added: 1, removed: 1, changedFields: 2 });
    expect(rows.map((r) => [r.id, r.status])).toEqual([
      ['a', 'same'], ['b', 'changed'], ['d', 'added'], ['c', 'removed'],
    ]);
    const b = rows.find((r) => r.id === 'b');
    expect(b.changes.map((c) => c.key)).toEqual(['fill', 'weight']);
  });

  it('compareExports — ဗလာ/မရှိ ဘက်များ crash မ ဖြစ်', () => {
    expect(compareExports(null, null).counts).toEqual({ same: 0, changed: 0, added: 0, removed: 0, changedFields: 0 });
    const onlyNew = compareExports([], [set('x', { fill: '#fff' })]);
    expect(onlyNew.counts.added).toBe(1);
    const onlyOld = compareExports([set('x', { fill: '#fff' })], []);
    expect(onlyOld.counts.removed).toBe(1);
  });
});
