// ============================================================
//  🏷 အကွက် label — forced reflow ကာကွယ်ရေး guard
// ------------------------------------------------------------
//  စစ်သည့် အချက် (၂၀၂၆-၁၀-၁၆ — “Map က Zoom in, Zoom Out မှာ QGIS Data တွေ Load လုပ်တာ အရမ်းကြာ”)။
//  Leaflet ၏ `Tooltip._setPosition` သည် label နေရာချတိုင်း `offsetWidth`/`offsetHeight` ကို
//  ဖတ်သည် — ဖတ်ချက်တိုင်း browser က layout အပြည့် ပြန်တွက်ရသည် (forced synchronous reflow)။
//  label ၈၀၀ အထိ ရှိသဖြင့် zoom တစ်ချက်လျှင် reflow ရာနှင့်ချီ → မြေပုံ ရပ်သွားသည်။
//
//  ထို့ကြောင့် — (က) ဗဟိုချက်ကို CSS (`translate: -50% -50%` · map.css `.plot-label`) က လုပ်သည်၊
//  (ခ) `applyFastLabelPosition` က `_setPosition` ကို transform သာ ရေးသည့် function ဖြင့်
//  အစားထိုးသည်။ ဤ test သည် **layout ဖတ်ချက် ၀ ကြိမ်** ဖြစ်ကြောင်း စက်ဖြင့် စစ်သည် —
//  container ၏ offsetWidth/offsetHeight ကို getter ဖြင့် ဖတ်လျှင် **throw** ဖြစ်စေသည်။
// ============================================================
import { describe, it, expect, vi } from 'vitest';
import { LABEL_CENTER_CSS, applyFastLabelPosition, labelCenterSupported } from './plotLabelDom.js';

describe('🏷 plotLabelDom — label နေရာချခြင်း (forced reflow ကာကွယ်ရေး)', () => {
  describe('labelCenterSupported — browser က CSS `translate` ထောက်ပံ့မှု', () => {
    it('ထောက်ပံ့လျှင် true (ဗဟိုချက်ကို CSS က ချိန်နိုင်)', () => {
      const win = { CSS: { supports: (p, v) => p === 'translate' && v === LABEL_CENTER_CSS } };
      expect(labelCenterSupported(win)).toBe(true);
    });

    it('မထောက်ပံ့လျှင် false — Leaflet မူလ အပြုအမူ အတိုင်း ဆက် (မြင်ကွင်း မမှား)', () => {
      expect(labelCenterSupported({ CSS: { supports: () => false } })).toBe(false);
    });

    it('CSS/window မရှိလျှင် false (throw မဖြစ်ရ)', () => {
      expect(labelCenterSupported(null)).toBe(false);
      expect(labelCenterSupported({})).toBe(false);
      expect(labelCenterSupported({ CSS: {} })).toBe(false);
    });

    it('CSS.supports က throw လုပ်လျှင် false (polyfill မမှန် ဖြစ်နိုင်)', () => {
      expect(labelCenterSupported({ CSS: { supports: () => { throw new Error('nope'); } } })).toBe(false);
    });

    it('jsdom/browser အစစ်တွင် လက်ရှိ environment ကို ကိုယ်တိုင် ရှာ၍ စစ်သည်', () => {
      // parameter မပေးလျှင် global `window` ကို ယူသည် — jsdom တွင် CSS.supports ရှိသည်
      expect(typeof labelCenterSupported()).toBe('boolean');
    });
  });

  describe('applyFastLabelPosition — _setPosition အစားထိုးခြင်း', () => {
    /**
     * offsetWidth/offsetHeight ဖတ်ချက် တိုင်းကို **မှတ်**သည့် container။
     * Leaflet ၏ မူလ `_setPosition` ပြန်ဖြစ်နေလျှင် ဤစာရင်း ဗလာ မဖြစ်တော့ဘဲ test ကျမည်။
     */
    const layoutGuardedContainer = () => {
      const reads = [];
      const el = {
        get offsetWidth() { reads.push('offsetWidth'); return 0; },
        get offsetHeight() { reads.push('offsetHeight'); return 0; },
      };
      return { el, reads };
    };

    it('🔁 နေရာချချိန် layout ကို လုံးဝ မဖတ် — transform သာ ရေးသည်', () => {
      const setPosition = vi.fn();
      const { el: container, reads } = layoutGuardedContainer();
      const tooltip = { _container: container, options: { direction: 'center' } };
      expect(applyFastLabelPosition({ DomUtil: { setPosition } }, tooltip)).toBe(true);
      const pos = { x: 120, y: 45 };
      expect(() => tooltip._setPosition(pos)).not.toThrow();
      // ⛔ offsetWidth/Height ဖတ်ချက် ၀ ကြိမ် = forced reflow ၀ ကြိမ်
      expect(reads).toEqual([]);
      expect(setPosition).toHaveBeenCalledTimes(1);
      // Leaflet ၏ မူလ `_setPosition` သည် ဗဟိုချက်ချိန်ရန် width/height ဖတ်သဖြင့်
      // အစားထိုးခြင်း မလုပ်လျှင် ဖတ်ချက် ရှိမည် (ဤ test က တကယ် စစ်ကြောင်း သေချာစေရန်)
      const raw = { _container: container };
      void raw._container.offsetWidth;
      expect(reads).toEqual(['offsetWidth']);
      // ရလဒ်နေရာ မှန် — transform ရေးသည့် setPosition ကို container + pos ဖြင့် ခေါ်သည်
      expect(setPosition.mock.calls[0][0]).toBe(container);
      expect(setPosition.mock.calls[0][1]).toEqual({ x: 120, y: 45 });
    });

    it('container မရှိသေးလျှင် ဘာမှ မလုပ် (throw မဖြစ်ရ — tooltip မဖွင့်ရသေး)', () => {
      const setPosition = vi.fn();
      const tooltip = { _container: null };
      expect(applyFastLabelPosition({ DomUtil: { setPosition } }, tooltip)).toBe(true);
      expect(() => tooltip._setPosition({ x: 1, y: 2 })).not.toThrow();
      expect(setPosition).not.toHaveBeenCalled();
    });

    it('L.DomUtil မရှိလျှင် false + မပြင်ရ (mock/ပုံစံမမှန် — Leaflet မူလ အတိုင်း)', () => {
      const tooltip = { _container: layoutGuardedContainer().el, _setPosition: 'မူလ' };
      expect(applyFastLabelPosition({}, tooltip)).toBe(false);
      expect(applyFastLabelPosition(null, tooltip)).toBe(false);
      expect(tooltip._setPosition).toBe('မူလ');
    });

    it('tooltip မမှန် (null · string) လျှင် false', () => {
      const L = { DomUtil: { setPosition: vi.fn() } };
      expect(applyFastLabelPosition(L, null)).toBe(false);
      expect(applyFastLabelPosition(L, 'x')).toBe(false);
    });

    it('ထပ်ခေါ်လျှင် ထပ်မလုပ် — true ပြန် (bind/unbind အကြိမ်ကြိမ် တူညီသည်)', () => {
      const setPosition = vi.fn();
      const L = { DomUtil: { setPosition } };
      const tooltip = { _container: layoutGuardedContainer().el };
      expect(applyFastLabelPosition(L, tooltip)).toBe(true);
      const first = tooltip._setPosition;
      expect(applyFastLabelPosition(L, tooltip)).toBe(true);
      expect(tooltip._setPosition).toBe(first);
      expect(tooltip.__plotFastPos).toBe(true);
    });
  });
});
