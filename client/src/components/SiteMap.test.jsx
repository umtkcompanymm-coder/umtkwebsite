// SiteMap (Website မြေပုံ) — 🖥 မျက်နှာပြင် အပြည့် ကြည့်ရန် ခလုတ် ကာသည့် test
// (leaflet/mapLayers/ကလေး component များကို mock လုပ်၍ jsdom တွင် တကယ် မြေပုံ မဆွဲရ)
// ကာသည့် အချက် —
//   · ခလုတ် ပေါ်သည် + နှိပ်လျှင် `.map-box.full` (viewport ဖုံး) ဖြစ်၍ နောက်ခံ scroll ပိတ်သည်
//   · ထပ်နှိပ်/Esc ဖြင့် ပြန်ချုံ့သည် (body scroll ပြန်ရ)
//   · full ဖြစ်ချိန် inline height ဖြုတ် (CSS က 100dvh ကို အနိုင်ယူရန်) + map.invalidateSize()
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { forwardRef } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LangProvider } from '../context/LangContext.jsx';

const fakeMap = {
  setView: vi.fn(),
  fitBounds: vi.fn(),
  on: vi.fn(),
  off: vi.fn(),
  remove: vi.fn(),
  getZoom: () => 9,
  getCenter: () => ({ lat: 16.84, lng: 96.17 }),
  invalidateSize: vi.fn(),
};

// မြေပုံ ဖန်တီးခြင်းကို mock — leaflet တကယ် မလို
vi.mock('../lib/mapLayers.js', () => ({
  createGuardedMap: () => fakeMap,
  createBaseLayers: () => ({ osm: { __osm: true }, sat: { __sat: true } }),
  swapBaseLayer: vi.fn(),
}));
// မြေပုံ ထိန်းချုပ်မှု ကလေးများ (ဤ test ၏ အာရုံ မဟုတ် — တစ်ခုချင်း သီးသန့် စမ်းထားသည်)
// MapSearchBox သည် ref လက်ခံသဖြင့် forwardRef — မဟုတ်လျှင် React က warning လွှတ်သည်
vi.mock('./MapSearchBox.jsx', () => ({ default: forwardRef(() => null), pointInGeoJSON: () => false, geoJSONBounds: () => null }));
vi.mock('./MapBoundaryToggle.jsx', () => ({ default: () => null }));
vi.mock('./MapLayerToggle.jsx', () => ({ default: () => null }));
vi.mock('./PlotsLayer.jsx', () => ({ default: () => null }));
vi.mock('./MapPinTool.jsx', () => ({ default: () => null }));
vi.mock('./LocateButton.jsx', () => ({ default: () => null }));
vi.mock('../lib/mapMarkers.jsx', () => ({
  getPurposeColors: () => ({ sale: '#22c55e', rent: '#3b82f6', both: '#a855f7' }),
  purposeMarkerIcon: () => ({}),
  MapLegend: () => null,
  addLocateDot: vi.fn(),
}));
vi.mock('leaflet', () => ({
  default: {
    layerGroup: () => ({ addTo: () => ({ clearLayers: () => {} }), clearLayers: () => {} }),
    latLngBounds: () => ({ extend: () => {}, isValid: () => true }),
    DomEvent: { stopPropagation: () => {} },
  },
}));

const { default: SiteMap } = await import('./SiteMap.jsx');

const renderMap = () =>
  render(
    <LangProvider>
      <SiteMap items={[]} height={420} />
    </LangProvider>,
  );

beforeEach(() => { fakeMap.invalidateSize.mockClear(); });
afterEach(() => { cleanup(); document.body.style.overflow = ''; vi.clearAllMocks(); });

describe('SiteMap — မျက်နှာပြင် အပြည့် (fullscreen)', () => {
  it('🖥 ခလုတ် ပေါ်သည် — နှိပ်လျှင် .map-box.full ဖြစ်၍ နောက်ခံ scroll ပိတ်သည်', async () => {
    const user = userEvent.setup();
    const { container } = renderMap();
    const btn = await screen.findByRole('button', { name: 'မျက်နှာပြင်အပြည့် ကြည့်ရန်' });
    const box = container.querySelector('.map-box');
    expect(box.className).not.toContain('full');
    expect(box.getAttribute('style')).toContain('height'); // ချုံ့ထားစဉ် — ပုံသေ အမြင့်

    await user.click(btn);

    expect(box.className).toContain('full');
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    // နောက်ခံ စာမျက်နှာ scroll ပိတ် (မြေပုံက viewport တစ်ခုလုံး ဖုံး)
    expect(document.body.style.overflow).toBe('hidden');
    // ⚠️ inline height ဖြုတ်ရမည် — မဖြုတ်လျှင် CSS ၏ 100dvh ကို inline က လွှမ်းမိုးမည်
    const style = box.getAttribute('style') || '';
    expect(style).not.toContain('height');
    // အရွယ် ပြောင်းသွားသဖြင့် မြေပုံကို ပြန်တွက်
    await waitFor(() => expect(fakeMap.invalidateSize).toHaveBeenCalled());
  });

  it('🖥 Esc ဖြင့် ပိတ်နိုင်သည် (Admin မြေပုံနှင့် တူညီ) — scroll ပြန်ရသည်', async () => {
    const user = userEvent.setup();
    const { container } = renderMap();
    const btn = await screen.findByRole('button', { name: 'မျက်နှာပြင်အပြည့် ကြည့်ရန်' });
    await user.click(btn);
    expect(container.querySelector('.map-box').className).toContain('full');

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(container.querySelector('.map-box').className).not.toContain('full');
    expect(document.body.style.overflow).toBe('');
    // ပြန်ချုံ့ထားစဉ် ပုံသေ အမြင့် ပြန်ရ
    expect(container.querySelector('.map-box').getAttribute('style')).toContain('height');
  });

  it('🖥 full ဖြစ်ချိန် ခလုတ်က ပိတ်ရန် label ပြသည် · unmount တွင် scroll ပြန်ရ', async () => {
    const user = userEvent.setup();
    const { unmount } = renderMap();
    await user.click(await screen.findByRole('button', { name: 'မျက်နှာပြင်အပြည့် ကြည့်ရန်' }));
    // ပိတ်ရန် label အသစ် (full ဖြစ်နေသဖြင့်) + မူလ label မရှိတော့
    expect(screen.getByRole('button', { name: 'မြေပုံအပြည့် ပိတ်ရန်' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'မျက်နှာပြင်အပြည့် ကြည့်ရန်' })).toBe(null);

    unmount();
    expect(document.body.style.overflow).toBe(''); // unmount လျှင် scroll ပိတ်ထားမှု မကျန်ရ
  });
});

// ⚠️ popup စာသား သန့်ရှင်းရေး — marker popup HTML ကို template literal ဖြင့် ဆောက်သဖြင့်
// ထဲထည့်ထားသော JSX comment `{/* … */}` သည် HTML စာသား အဖြစ် popup တွင် ပေါ်လာသည်
// (2026-11-12 တိုင်ချက် — `{/* 🧭 လမ်းကြောင်း… */}` ပေါ်နေသည်)
describe('🧭 popup စာသား သန့်ရှင်းရေး (template literal ထဲ JSX comment မ ပါရ)', () => {
  it('SiteMap.jsx ၏ template literal များထဲတွင် `{/*` မ ရှိရ', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/components/SiteMap.jsx'), 'utf8');
    const BS = String.fromCharCode(92);
    let inTemplate = false;
    const leaks = [];
    for (let i = 0; i < src.length; i += 1) {
      if (src[i] === BS) { i += 1; continue; }
      if (src[i] === '`') inTemplate = !inTemplate;
      else if (inTemplate && src.startsWith('{/*', i)) leaks.push(src.slice(i, i + 40));
    }
    expect(leaks).toEqual([]);
  });
});
