// ============================================================
//  🖌 plotPatterns — QGIS အဖြည့် ပုံစံ (hatch/dense) guard tests
// ------------------------------------------------------------
//  ကာသည့် အချက် —
//   · QGIS ၏ Fill style စာရင်း (Solid · No Brush · Horizontal · Cross · Dense 1–7 …) ရှိ/အစီအစဉ်
//   · Dense နံပါတ် ကြီးလာသည့် အတိုင်း ပိုကျပ် (tile သေး) — မှားလျှင် ပုံစံ ပြောင်းသွားမည်
//   · tile ဆွဲခြင်း (line · dot) အတိအကျ
//   · canvas မရသည့် နေရာ (jsdom · node · SVG) → အရောင် တစ်မျိုးတည်း ပြန်ကျ (app မကျ)
//   · `No Brush` → transparent (အဖြည့် လုံးဝ မပြ)
// ============================================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  DENSE_GAP,
  FILL_PATTERNS,
  FILL_PATTERN_KEYS,
  clearPatternCache,
  drawPatternTile,
  fillPatternValue,
  isFillPattern,
  patternLabel,
  patternSwatchCss,
  patternTileSize,
} from './plotPatterns.js';

/** ဆွဲမှု အရေအတွက် မှတ်သည့် အတုအယောက် context */
function stubCtx() {
  const calls = { clear: 0, line: 0, arc: 0, fill: 0, strokes: [], moves: 0 };
  let pending = null;
  return {
    calls,
    clearRect: () => { calls.clear += 1; },
    beginPath: () => { /* noop */ },
    moveTo: (x, y) => { pending = [x, y]; calls.moves += 1; },
    lineTo: (x, y) => { calls.strokes.push([pending, [x, y]]); },
    stroke: () => { calls.line += 1; },
    arc: () => { calls.arc += 1; },
    fill: () => { calls.fill += 1; },
    set strokeStyle(v) { calls.strokeStyle = v; },
    set fillStyle(v) { calls.fillStyle = v; },
    set lineWidth(v) { calls.lineWidth = v; },
  };
}

describe('🖌 plotPatterns — စာရင်း', () => {
  it('QGIS ၏ အမည်များ အတိုင်း ရှိသည် (အစီအစဉ် လိုက်)', () => {
    expect(FILL_PATTERNS.map((p) => p.label)).toEqual([
      'Solid', 'No Brush', 'Horizontal', 'Vertical', 'Cross',
      'BDiagonal', 'FDiagonal', 'Diagonal X',
      'Dense 1', 'Dense 2', 'Dense 3', 'Dense 4', 'Dense 5', 'Dense 6', 'Dense 7',
    ]);
    expect(new Set(FILL_PATTERN_KEYS).size).toBe(FILL_PATTERN_KEYS.length);
  });

  it('isFillPattern — မှန်/မှား ကွဲသည်', () => {
    expect(isFillPattern('h')).toBe(true);
    expect(isFillPattern('d7')).toBe(true);
    expect(isFillPattern('none')).toBe(true);
    expect(isFillPattern('solid')).toBe(true);
    expect(isFillPattern('')).toBe(false);
    expect(isFillPattern(null)).toBe(false);
    expect(isFillPattern(undefined)).toBe(false);
    expect(isFillPattern('hatch')).toBe(false);
  });

  it('patternLabel — မရှိလျှင် Solid', () => {
    expect(patternLabel('diagx')).toBe('Diagonal X');
    expect(patternLabel('zzz')).toBe('Solid');
    expect(patternLabel(null)).toBe('Solid');
  });

  it('patternTileSize — Dense နံပါတ် ကြီးလာလျှင် ပိုကျပ်', () => {
    expect(patternTileSize('d1')).toBeGreaterThan(patternTileSize('d7'));
    expect(patternTileSize('d7')).toBe(DENSE_GAP.d7);
    expect(patternTileSize('h')).toBe(8);
    expect(patternTileSize('cross')).toBe(10);
  });
});

describe('🖌 plotPatterns — tile ဆွဲခြင်း', () => {
  it('Horizontal — မျဉ်း ၁ ကြောင်း · အရောင် လိုက်သည်', () => {
    const ctx = stubCtx();
    drawPatternTile(ctx, 'h', '#ff0000', 8);
    expect(ctx.calls.clear).toBe(1);
    expect(ctx.calls.line).toBe(1);
    expect(ctx.calls.arc).toBe(0);
    expect(ctx.calls.strokeStyle).toBe('#ff0000');
  });

  it('Cross / Diagonal X — မျဉ်း ၂ ကြောင်း စီ', () => {
    for (const key of ['cross', 'diagx']) {
      const ctx = stubCtx();
      drawPatternTile(ctx, key, '#00ff00', 10);
      expect(ctx.calls.line, key).toBe(2);
    }
  });

  it('Dense — အစက် (arc+fill) ၄ ခု (tile အလယ်ပိုင်း)', () => {
    const ctx = stubCtx();
    drawPatternTile(ctx, 'd4', '#123456', 7);
    expect(ctx.calls.arc).toBe(4);
    expect(ctx.calls.fill).toBe(4);
  });
});

describe('🖌 plotPatterns — fillColor တန်ဖိုး', () => {
  beforeEach(() => {
    clearPatternCache();
    // jsdom တွင် canvas မရှိ — "Not implemented" မထုတ်စေရန် null ကို တိုက်ရိုက် ပြန်ပေးသည်
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  it('Solid / ပုံစံ မမှန် → အရောင် အကြမ်းအတိုင်း', () => {
    expect(fillPatternValue({ fill: '#22c55e' })).toBe('#22c55e');
    expect(fillPatternValue({ fill: '#22c55e', fillStyle: 'solid' })).toBe('#22c55e');
    expect(fillPatternValue({ fill: '#22c55e', fillStyle: 'unknown' })).toBe('#22c55e');
  });

  it('No Brush → transparent (အဖြည့် လုံးဝ မပြ)', () => {
    expect(fillPatternValue({ fill: '#22c55e', fillStyle: 'none' })).toBe('transparent');
  });

  it('အရောင် မရှိလျှင် transparent', () => {
    expect(fillPatternValue({})).toBe('transparent');
    expect(fillPatternValue({ fillStyle: 'd3' })).toBe('transparent');
  });

  it('canvas မရသည့် နေရာ (jsdom) တွင် pattern အစား အရောင် ပြန်ကျ — app မကျ', () => {
    expect(fillPatternValue({ fill: 'rgba(15,225,0,0.8)', fillStyle: 'cross' })).toBe('rgba(15,225,0,0.8)');
    expect(fillPatternValue({ fill: '#abc', fillStyle: 'd7' })).toBe('#abc');
  });
});

describe('🖌 plotPatterns — swatch CSS (Admin ဇယား · legend)', () => {
  it('Solid → အရောင် တစ်မျိုးတည်း · No Brush → transparent', () => {
    expect(patternSwatchCss({ fill: '#ff0000' })).toEqual({ background: '#ff0000' });
    expect(patternSwatchCss({ fill: '#ff0000', fillStyle: 'solid' })).toEqual({ background: '#ff0000' });
    expect(patternSwatchCss({ fill: '#ff0000', fillStyle: 'none' }).background).toBe('transparent');
  });

  it('မျဉ်း ပုံစံများ → repeating-linear-gradient', () => {
    expect(patternSwatchCss({ fill: '#f00', fillStyle: 'h' }).backgroundImage).toContain('repeating-linear-gradient(0deg');
    expect(patternSwatchCss({ fill: '#f00', fillStyle: 'v' }).backgroundImage).toContain('90deg');
    expect(patternSwatchCss({ fill: '#f00', fillStyle: 'cross' }).backgroundImage.split('repeating').length - 1).toBe(2);
    expect(patternSwatchCss({ fill: '#f00', fillStyle: 'bdiag' }).backgroundImage).toContain('45deg');
    expect(patternSwatchCss({ fill: '#f00', fillStyle: 'fdiag' }).backgroundImage).toContain('-45deg');
  });

  it('Dense → radial-gradient + အကွာအဝေး (တူညီသည့် gap)', () => {
    const css = patternSwatchCss({ fill: '#f00', fillStyle: 'd5' });
    expect(css.backgroundImage).toContain('radial-gradient(#f00');
    expect(css.backgroundSize).toBe(`${DENSE_GAP.d5}px ${DENSE_GAP.d5}px`);
  });
});
