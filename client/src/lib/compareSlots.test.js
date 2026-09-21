// ⚖️ compareSlots — ကွက် ၄ ကွက် မော်ဒယ်၏ pure logic (docs/ADMIN-COMPARE-SWAP-UX.md)
import { describe, expect, it } from 'vitest';
import { MAX_COMPARE } from './compareLimit.js';
import { addSlot, canCompare, hasSlot, isFull, orderSlots, removeSlot, swapSlot } from './compareSlots.js';

describe('compareSlots — addSlot (R3 · R5)', () => {
  it('adds to the first free slot, keeping order', () => {
    expect(addSlot([1, 2], 3)).toEqual({ list: [1, 2, 3], changed: true, error: '' });
  });

  it('refuses a duplicate without changing the list', () => {
    const list = [1, 2];
    expect(addSlot(list, 1)).toEqual({ list, changed: false, error: 'duplicate' });
  });

  it('reports "full" instead of silently dropping the id (no-op တားမြစ်)', () => {
    const list = [1, 2, 3, 4];
    expect(list).toHaveLength(MAX_COMPARE);
    expect(addSlot(list, 5)).toEqual({ list, changed: false, error: 'full' });
  });

  it('matches ids across number/string (URL query vs DB)', () => {
    expect(addSlot(['1'], 1)).toEqual({ list: ['1'], changed: false, error: 'duplicate' });
  });
});

describe('compareSlots — removeSlot', () => {
  it('removes one slot and keeps the order of the rest', () => {
    expect(removeSlot([1, 2, 3], 2)).toEqual({ list: [1, 3], changed: true, error: '' });
  });

  it('is a no-op with error when the id is not in a slot', () => {
    const list = [1, 2];
    expect(removeSlot(list, 9)).toEqual({ list, changed: false, error: 'missing' });
  });
});

describe('compareSlots — swapSlot (လမ်း ခ)', () => {
  it('replaces in place — same slot order, same length', () => {
    const before = [1, 2, 3, 4];
    const res = swapSlot(before, 9, 2);
    expect(res).toEqual({ list: [1, 9, 3, 4], changed: true, error: '' });
    expect(res.list).toHaveLength(before.length);
    expect(res.list[1]).toBe(9); // ကွက် ၂ ၏ နေရာ မပြောင်း
  });

  it('mutates nothing on the original array', () => {
    const before = [1, 2, 3, 4];
    swapSlot(before, 9, 4);
    expect(before).toEqual([1, 2, 3, 4]);
  });

  it('refuses an incoming id that already has a slot', () => {
    const list = [1, 2, 3, 4];
    expect(swapSlot(list, 3, 1)).toEqual({ list, changed: false, error: 'duplicate' });
  });

  it('refuses when the target slot id is gone', () => {
    const list = [1, 2, 3, 4];
    expect(swapSlot(list, 9, 7)).toEqual({ list, changed: false, error: 'missing' });
  });

  it('works with mixed number/string ids', () => {
    expect(swapSlot(['1', '2'], 9, '2').list).toEqual(['1', 9]);
  });
});

describe('compareSlots — orderSlots (R6)', () => {
  const items = [{ id: 4, code: 'D' }, { id: 1, code: 'A' }, { id: 3, code: 'C' }];

  it('follows the slot order, not the server response order', () => {
    expect(orderSlots(items, [1, 3, 4]).map((p) => p.code)).toEqual(['A', 'C', 'D']);
  });

  it('keeps a column for an id the server did not return', () => {
    const out = orderSlots(items, [1, 9], (id) => ({ id, _missing: true }));
    expect(out).toHaveLength(2);
    expect(out[1]).toEqual({ id: 9, _missing: true });
  });

  it('matches number slots against string ids from the URL', () => {
    expect(orderSlots(items, ['3']).map((p) => p.code)).toEqual(['C']);
  });
});

describe('compareSlots — gates (R1 · R2)', () => {
  it('canCompare needs 2', () => {
    expect(canCompare([])).toBe(false);
    expect(canCompare([1])).toBe(false);
    expect(canCompare([1, 2])).toBe(true);
    expect(canCompare([1, 2, 3, 4])).toBe(true);
  });

  it('isFull only at MAX_COMPARE', () => {
    expect(isFull([1, 2, 3])).toBe(false);
    expect(isFull([1, 2, 3, 4])).toBe(true);
    expect(isFull([1, 2, 3, 4, 5])).toBe(true);
  });

  it('hasSlot compares loosely by string', () => {
    expect(hasSlot([1, 2], '2')).toBe(true);
    expect(hasSlot([1, 2], 3)).toBe(false);
  });
});
