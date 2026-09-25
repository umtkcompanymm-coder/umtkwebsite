// ============================================================
//  mapLayers — map interaction behavior (real Leaflet, jsdom)
//
//  🖱 Wheel zoom သည် embedded map စံနည်းလမ်းအတိုင်း အလုပ်လုပ်ရမည် —
//    · မြေပုံ မနှိပ်ရသေးလျှင် wheel zoom ပိတ် (စာမျက်နှာ scroll အနှောင့်အယှက် မဖြစ်ရ)
//    · Ctrl/⌘ + wheel → အမြဲ zoom (modifier မပါသော scroll က စာမျက်နှာ scroll သာ)
//    · မြေပုံကို နှိပ် (pointerdown) လိုက်လျှင် wheel zoom ဖွင့် · pointer ထွက်သွားလျှင် ပြန်ပိတ်
//  (2026-09-25 ညည်းညူမှု — “Website မြေပုံ အကြီးချဲ့လို့မရ” သည် သာမန် wheel ဖြင့် မချဲ့နိုင်ခြင်းကြောင့်)
// ============================================================
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGuardedMap } from './mapLayers.js';

let container;
let map;

beforeEach(() => {
  container = document.createElement('div');
  container.style.width = '600px';
  container.style.height = '400px';
  document.body.appendChild(container);
  map = createGuardedMap(container);
  map.setView([16.84, 96.17], 12);
});

afterEach(() => {
  try { map.remove(); } catch { /* ဖျက်ပြီးသား */ }
  container.remove();
});

describe('createGuardedMap — wheel zoom အပြုအမူ', () => {
  it('မြေပုံ မနှိပ်ရသေးလျှင် wheel zoom ပိတ်ထားသည် (စာမျက်နှာ scroll ကို မကိုင်ယူရ)', () => {
    expect(map.scrollWheelZoom.enabled()).toBe(false);
  });

  it('မြေပုံကို နှိပ် (pointerdown) လိုက်လျှင် wheel zoom ဖွင့် · pointer ထွက်လျှင် ပြန်ပိတ်', () => {
    container.dispatchEvent(new Event('pointerdown'));
    expect(map.scrollWheelZoom.enabled()).toBe(true);
    container.dispatchEvent(new Event('pointerleave'));
    expect(map.scrollWheelZoom.enabled()).toBe(false);
  });

  it('Ctrl + wheel သည် မြေပုံ မနှိပ်ရသေးလျှင်လည်း zoom တင်သည် (cursor ဗဟိုပြု)', () => {
    const z0 = map.getZoom();
    const wheel = new Event('wheel', { bubbles: true, cancelable: true });
    wheel.ctrlKey = true;
    wheel.deltaY = -120;
    container.dispatchEvent(wheel);
    expect(map.getZoom()).toBe(z0 + 1);
  });

  it('modifier မပါသော သာမန် wheel သည် zoom မတင် (စာမျက်နှာ scroll သာ)', () => {
    const z0 = map.getZoom();
    const wheel = new Event('wheel', { bubbles: true, cancelable: true });
    wheel.deltaY = -120;
    container.dispatchEvent(wheel);
    expect(map.getZoom()).toBe(z0);
  });

  it('မြေပုံ ဖျက်ပြီးနောက် pointer listener များ မကျန် (error မတက်)', () => {
    container.dispatchEvent(new Event('pointerdown'));
    map.remove();
    expect(() => container.dispatchEvent(new Event('pointerleave'))).not.toThrow();
    expect(() => container.dispatchEvent(new Event('pointerdown'))).not.toThrow();
  });
});
