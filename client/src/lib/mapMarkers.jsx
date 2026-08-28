// မြေပုံ marker များအတွက် ရည်ရွယ်ချက် (ရောင်း/ငှား/နှစ်မျိုးလုံး) အရောင်နှင့် icon — MapPage (admin) နှင့် SiteMap (website) နှစ်ခုလုံးတွင် သုံးရန်
// အရောင်များကို Administration → ဆက်တင် → မြေပုံ marker အရောင်များမှ ပြင်ဆင်နိုင်သည် (settings.marker_color_*)
import L from 'leaflet';
import { useLang } from '../context/LangContext.jsx';
import { PURPOSE_LABELS } from '../components/Labels.jsx';

// Locate (လက်ရှိနေရာ) ရပြီးနောက် — blue dot ကို ခေတ္တခဏ (pulse) ပြ၍ အလိုအလျောက် ဖျောက်ပေးသည်
// (Google Maps ၏ လက်ရှိနေရာ blue dot ပုံစံ — နှိပ်လိုက်လျှင် မြေပုံပေါ်တွင် နေရာရှိကြောင်း ထင်ရှားရန်)
// ဆက်တိုက် နှိပ်လျှင် dot များ စုမလာအောင် ယခင် dot ကို အရင်ဖယ်သည်
let currentLocateDot = null;
export function addLocateDot(map, lat, lng, ttl = 6000) {
  if (!map) return;
  if (currentLocateDot) {
    try { currentLocateDot.map.removeLayer(currentLocateDot.marker); } catch { /* ပြီးသားဖယ်ပြီးလျှင် */ }
    currentLocateDot = null;
  }
  const icon = L.divIcon({
    className: 'locate-dot-icon',
    html: '<div class="locate-dot"><span class="ld-pulse"></span><span class="ld-core"></span></div>',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
  const m = L.marker([lat, lng], { icon, interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(map);
  currentLocateDot = { map, marker: m };
  // ခဏပြပြီး fade out ဖြင့် ဖယ်ရှားသည်
  setTimeout(() => {
    if (currentLocateDot && currentLocateDot.marker === m) currentLocateDot = null;
    const el = m.getElement();
    if (el) {
      el.style.transition = 'opacity 0.5s ease';
      el.style.opacity = '0';
    }
    setTimeout(() => { try { map.removeLayer(m); } catch { /* မြေပုံ ဖျက်ပြီးသားဆိုလျှင် ပျက်မည် */ } }, 600);
  }, ttl);
}

export const DEFAULT_PURPOSE_COLORS = {
  sale: '#16a34a', // အစိမ်း — ရောင်းရန်
  rent: '#2563eb', // အပြာ — ငှားရန်
  both: '#9333ea', // ခရမ်း — နှစ်မျိုးလုံး
};

// settings မှ အရောင်များ ယူရန် — မရှိပါက မူလအရောင်များကို သုံးမည်
export function getPurposeColors(settings) {
  const s = settings || {};
  return {
    sale: s.marker_color_sale || DEFAULT_PURPOSE_COLORS.sale,
    rent: s.marker_color_rent || DEFAULT_PURPOSE_COLORS.rent,
    both: s.marker_color_both || DEFAULT_PURPOSE_COLORS.both,
  };
}

export function purposeMarkerIcon(purpose, colors) {
  const c = colors || DEFAULT_PURPOSE_COLORS;
  const color = c[purpose] || c.sale || DEFAULT_PURPOSE_COLORS.sale;
  const svg = `<svg viewBox="0 0 24 34" width="24" height="34" xmlns="http://www.w3.org/2000/svg">
    <path d="M12 0.8C7.6 0.8 4 4.3 4 8.7 4 15.4 12 33.6 12 33.6S20 15.4 20 8.7C20 4.3 16.4 0.8 12 0.8z" fill="${color}" stroke="#ffffff" stroke-width="1.8" />
    <circle cx="12" cy="8.6" r="3.1" fill="#ffffff" opacity="0.95" />
    <circle cx="12" cy="8.6" r="1.7" fill="${color}" />
  </svg>`;
  return L.divIcon({
    className: 'map-purpose-marker',
    html: svg,
    // hit area ≥ 24×24 (Lighthouse target-size) — svg ကို CSS (.map-purpose-marker svg) ဖြင့် အပြည့် ဆွဲသည်
    iconSize: [30, 42],
    iconAnchor: [15, 41],
    popupAnchor: [0, -37],
  });
}

// အရောင်ဖော်ပြချက် (Legend) — .map-box အတွင်း ထည့်သုံးပါ
export function MapLegend({ colors }) {
  const { t } = useLang();
  const c = colors || DEFAULT_PURPOSE_COLORS;
  return (
    <div className="map-legend" role="complementary" aria-label={t('အရောင်ဖော်ပြချက်')}>
      <div className="ml-title">{t('အရောင်ဖော်ပြချက်')}</div>
      {['sale', 'rent', 'both'].map((k) => (
        <div key={k} className="ml-item">
          <span className="ml-dot" style={{ background: c[k] || DEFAULT_PURPOSE_COLORS[k] }} />
          <span className="ml-label">{t(PURPOSE_LABELS[k])}</span>
        </div>
      ))}
    </div>
  );
}
