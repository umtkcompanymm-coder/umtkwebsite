import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
// Map route မှသာ load — homepage တွင် map.css (28KB) မဆွဲစေရန်
import '../styles/map.css';
import MapLayerToggle from './MapLayerToggle.jsx';
import LocateButton from './LocateButton.jsx';
import MapSearchBox, { pointInGeoJSON, geoJSONBounds } from './MapSearchBox.jsx';
import MapBoundaryToggle from './MapBoundaryToggle.jsx';
import PlotsLayer from './PlotsLayer.jsx';
import MapPinTool from './MapPinTool.jsx';
import { createGuardedMap, createBaseLayers, swapBaseLayer } from '../lib/mapLayers.js';
import { priceText } from './Labels.jsx';
import { IconExpand, IconShrink } from './Icons.jsx';
import { thumbUrl } from '../api.js';
import { coverCss } from '../lib/cover.js';
import { getPurposeColors, purposeMarkerIcon, MapLegend, addLocateDot } from '../lib/mapMarkers.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useLocationLabels, nameLabel } from '../lib/locationNames.js';

// Website (Customer View) အတွက် အိမ်ခြံမြေစာရင်း မြေပုံ — အရောင်ခွဲ marker + Legend + popup ပါ
export default function SiteMap({ items, height = 420 }) {
  const { t } = useLang();
  const locNames = useLocationLabels(); // 🌐 တိုင်း/မြို့နယ် ဘာသာပြန် (popup စာသားအတွက်)
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileRef = useRef(null);
  const satRef = useRef(null);
  const markersRef = useRef(null);
  const searchBoxRef = useRef(null);
  const satelliteRef = useRef(false);
  const fittedRef = useRef(false);
  // နောက်ဆုံး ရွေးချယ်ထားသော နယ်မြေ — ရပ်ကွက်/မြို့နယ် အသစ် ရွေးတိုင်း နယ်နိမိတ်+marker အကုန်
  // မြင်ရအောင် ပြန်ချဲ့ရန် (filter ပြောင်းတိုင်း မြေပုံ မရွှေ့စေရန် ယခင် နယ်မြေနှင့် သာ နှိုင်းယှဉ်သည်)
  const lastWardRef = useRef(null);
  const [satellite, setSatellite] = useState(false);
  // 🖥 မျက်နှာပြင် အပြည့် (fullscreen) — မြေပုံကို viewport တစ်ခုလုံး ဖုံးပြ၍ ကြည့်ရန် (Admin မြေပုံနှင့် တူညီ)
  const [full, setFull] = useState(false);
  // 🔍 Lighthouse perf — မြေပုံသည် စာရင်းစာမျက်နှာ၏ အောက်ပိုင်း (below the fold) တွင် ရှိသဖြင့်
  // viewport နီးကပ်မှသာ Leaflet စတင်သည် — မလိုအပ်သော OSM tile requests (~45 ခု · 1.5MB+) ကို
  // LCP window ပြင်ပသို့ ရွှေ့ပြီး /properties performance score ကို မြှင့်သည်
  const [inView, setInView] = useState(false);
  // မြေပုံ ဖန်တီးပြီးကြောင်း သိစေရန် — ဖန်တီးပြီးနောက် တစ်ခါ re-render လုပ်ပြီး marker effect ([items] deps)
  // က ပြန် run ရန် (lazy inView init ကြောင့် items data ရောက်ပြီးသား ဖြစ်နေလျှင် marker effect က map=null ဖြင့်
  // ကျော်သွားပြီး — map စတင်ပြီးနောက် ပြန်မ run ဘဲ marker မရောက်နိုင် — race fix)
  const [mapReady, setMapReady] = useState(0);
  // ရပ်ကွက်/နယ်မြေ ရွေးထားလျှင် ၎င်း GeoJSON — ထိုနယ်မြေအတွင်းရှိ marker များကိုသာ ပြရန်
  // wardName — ရွေးထားသော နယ်မြေ၏ အဓိက နာမည် — နယ်နိမိတ်အတွင်း အတိအကျ မကျသော်လည်း
  // မြို့နယ်/ရပ်ကွက် နာမည် ကိုက်ညီသော marker များကိုပါ ပြရန်
  const [wardBoundary, setWardBoundary] = useState(null);
  const [wardName, setWardName] = useState(null);
  useEffect(() => { satelliteRef.current = satellite; }, [satellite]);
  const { settings } = useSettings() || {};
  const colors = getPurposeColors(settings);

  // container မြင်ရန် နီးကပ်လာမှ (rootMargin 800px — မြန်မြန် အသင့်ဖြစ်ရန်) Leaflet စတင်သည်
  // IO မပါသော browser (crawler) — SSR shell test စတိုင် — ချက်ချင်း စတင် (fallback)
  useEffect(() => {
    if (inView) return undefined;
    if (typeof IntersectionObserver === 'undefined') { setInView(true); return undefined; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setInView(true); io.disconnect(); }
    }, { rootMargin: '800px 0px' });
    io.observe(containerRef.current);
    return () => io.disconnect();
  }, [inView]);

  // မြေပုံကို တစ်ခါသာ ဖန်တီးသည် — ရပ်ကွက်/နယ်မြေ ရွေးလျှင် မြေပုံတစ်ခုလုံး ပြန်မစတင်ဘဲ
  // marker များနှင့် နယ်နိမိတ်မျဉ်း (MapSearchBox ဆွဲထားသော) သာ ပြောင်းမည်
  // (ယခင်က ရွေးတိုင်း မြေပုံပြန်ဆောက်ရာ MapSearchBox ၏ နယ်နိမိတ်မျဉ်း ပျောက်တတ်သည်)
  useEffect(() => {
    if (!inView || !containerRef.current || mapRef.current) return;
    const map = createGuardedMap(containerRef.current);
    mapRef.current = map;
    const base = createBaseLayers(map);
    tileRef.current = base.osm;
    satRef.current = base.sat;
    markersRef.current = L.layerGroup().addTo(map);
    if (satelliteRef.current) swapBaseLayer(map, base, true);
    map.setView([16.8409, 96.1735], 9);
    setMapReady((n) => n + 1); // မြေပုံ အသင့်ဖြစ်ပြီ — ကလေးများ re-render ဖြစ်အောင်
    return () => { map.remove(); mapRef.current = null; markersRef.current = null; fittedRef.current = false; lastWardRef.current = null; };
  }, [inView]);

  // 🖥 မျက်နှာပြင် အပြည့် ဖွင့်/ပိတ်ချိန် — စာမျက်နှာ (နောက်ခံ) scroll ပိတ် + မြေပုံ အရွယ် ပြန်တွက်
  // (fixed overlay ဖြစ်သွားသဖြင့် container အရွယ် ပြောင်းသည် — invalidateSize မခေါ်လျှင် tile များ မပြည့်)
  // + Esc ဖြင့် ပိတ်နိုင် (Admin မြေပုံနှင့် တူညီသော အပြုအမူ)
  useEffect(() => {
    document.body.style.overflow = full ? 'hidden' : '';
    const timer = setTimeout(() => mapRef.current && mapRef.current.invalidateSize(), 60);
    const onKey = (e) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', onKey);
    return () => { clearTimeout(timer); window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [full]);

  // item / filter / ရပ်ကွက်-နယ်မြေ ပြောင်းလျှင် marker များသာ ပြန်ဆွဲသည် (မြေပုံအနေအထား မပြောင်း)
  useEffect(() => {
    const map = mapRef.current;
    const group = markersRef.current;
    if (!map || !group) return;
    group.clearLayers();

    // ရပ်ကွက်/နယ်မြေ ရွေးထားလျှင် — ထိုနယ်မြေအတွင်းရှိ property များကိုသာ ပြသည်။
    // နယ်နိမိတ်အတွင်း အတိအကျ မကျသော်လည်း မြို့နယ်/ရပ်ကွက် နာမည် ကိုက်ညီသော marker များလည်း ပါသည်
    // (ဒေတာ၏ ကိုဩဒိနိတ်သည် ခန့်မှန်းထားသောကြောင့် နယ်နိမိတ်အပြင် ဘေးတွင် ကျတတ်သည် —
    //  ရပ်ကွက် ရွေးလျှင် နာမည် မကိုက်ညီသဖြင့် geometric သာ သက်ရောက်သည်)
    const withLoc = (items || []).filter((p) => {
      if (!p.latitude || !p.longitude) return false;
      if (!wardBoundary) return true;
      if (pointInGeoJSON(Number(p.latitude), Number(p.longitude), wardBoundary)) return true;
      return !!wardName && (p.township === wardName || p.ward_village === wardName);
    });
    const bounds = [];

    for (const p of withLoc) {
      const ll = [Number(p.latitude), Number(p.longitude)];
      bounds.push(ll);
      const purpose = p.purpose || 'sale';
      const pColor = colors[purpose] || colors.sale;
      const icon = purposeMarkerIcon(purpose, colors);
      // keyboard:false — Leaflet က marker ကို role="button"+tabindex ပေးသည် · marker များသည် နီးကပ်၍ ထပ်နေသောကြောင့်
      // unnamed-command + target-size (Lighthouse a11y) ဖြစ်သည် — မြေပုံသည် visual လမ်းညွှန်သာဖြစ်၍ တူညီသော ပစ္စည်းများကို
      // ဘေးရှိ စာရင်း (link များ) မှ keyboard ဖြင့် ဝင်ရောက်နိုင်သည် (popup က pointer ဖြင့် ဆက်ဖွင့်ရသည်)
      const marker = L.marker(ll, { icon, keyboard: false }).addTo(group);
      // SVG placeholder (sample data အတွက် ဖန်တီးထားသော ပုံ) ကို popup တွင် မပြ —
      // တကယ့် ဓာတ်ပုံ (jpg/png/webp) သာ ပြသည် · မရှိလျှင် neutral gradient placeholder
      const realPhoto = (p.photos || []).find((u) => !/\.svg$/i.test(u));
      // မူလပုံ ပြသပုံ (cover_pos + cover_zoom) ကို လိုက် — admin မှာ
      // "မူလပုံ ပြသပုံ ချိန်ညှိရန်" ဆွဲ/ချဲ့ထားသည့် အတိုင်း popup မှာပါ ပြရန်
      const photo = realPhoto
        ? `<img src="${thumbUrl(realPhoto)}" alt="" loading="lazy" style="${coverCss(p.cover_pos, p.cover_zoom)}"/>`
        : `<div class="mm-ph-ph">🏠</div>`;
      const badge = `<span class="mm-badge" style="background:${pColor}">${purpose === 'rent' ? t('ငှားရန်') : purpose === 'both' ? t('ရောင်း/ငှား') : t('ရောင်းရန်')}</span>`;
      // 🧭 လမ်းကြောင်းပြ — စာသား အတို (၂၀၂၆-၁၀-၀၈ တောင်းဆိုချက် — “စာအရမ်းရှည်တယ် · လမ်းကြောင်းပြ လောက်ဆိုရပြီ”)
      // ⚠️ ဤ မှတ်ချက်ကို **template literal အပြင်ဘက်** (JS comment အဖြစ်) ထားရမည် —
      //    အတွင်းထည့်မိလျှင် JSX comment စာသားသည် popup တွင် အကြောင်းအရာအဖြစ် ပေါ်လာသည် (2026-11-12 တိုင်ချက်)
      marker.bindPopup(
        `<div class="map-marker-popup">
          <div class="mm-photo">${photo}${badge}</div>
          <div class="mm-body">
            <div class="mm-title">${p.title || ''}</div>
            <div class="mm-sub">${[nameLabel(locNames, p.region), nameLabel(locNames, p.township)].filter(Boolean).join(t('၊ ')) || ''}</div>
            <div class="mm-price">${priceText(p)}</div>
          </div>
          ${p.latitude && p.longitude ? `<a class="mm-nav" href="https://www.google.com/maps/dir/?api=1&destination=${Number(p.latitude)},${Number(p.longitude)}" target="_blank" rel="noreferrer">🧭 ${t('လမ်းကြောင်းပြ')}</a>` : ''}
          <a href="/properties/${p.id}" class="mm-link">${t('အသေးစိတ်ကြည့်ရန် →')}</a>
        </div>`,
        { className: 'map-marker-popup-wrap' }
      );
      // ဖုန်းမှာ tap တစ်ချက်တည်းက click နှစ်ချက် ပစ်တတ်သည် (Leaflet tap-sim + browser compat click ~300ms)
      // — ဒုတိယ click က popup ကို ချက်ချင်း ပြန်ပိတ်တတ်သည်။ marker ပေါ်က click ကို
      // propagation ရပ်ပြီး popup ကို အမြဲ ဖွင့်ရုံသာ လုပ်သည် (re-click လျှင် မပိတ် —
      // × ခလုတ် သို့မဟုတ် မြေပုံအခြား နေရာ နှိပ်မှ ပိတ်သည်)။ popup ဖွင့်ချိန်ကို
      // map._popupOpenedAt တွင် မှတ်သည် — ghost click က popup ကို ချက်ချင်း
      // ပြန်မပိတ်စေရန် createGuardedMap ၏ click guard က ထိုအချိန်ကို သုံးသည်။
      marker.off('click');
      marker.on('click', (e) => {
        if (e.originalEvent) L.DomEvent.stopPropagation(e.originalEvent);
        map._popupOpenedAt = Date.now();
        if (!marker.isPopupOpen()) marker.openPopup();
      });
    }

    if (bounds.length && !fittedRef.current) {
      // ပထမအကြိမ် — marker များ အကုန် မြင်ရအောင် ချဲ့သည် (နယ်မြေ ရွေးထားလျှင် ၎င်း နယ်နိမိတ်ပါ ထည့်)
      const b = L.latLngBounds(bounds);
      const gb = geoJSONBounds(wardBoundary);
      if (gb) b.extend([[gb.minLat, gb.minLng], [gb.maxLat, gb.maxLng]]);
      map.fitBounds(b, { padding: [40, 40] });
      fittedRef.current = true;
    } else if (wardBoundary && lastWardRef.current !== wardBoundary) {
      // ရပ်ကွက်/မြို့နယ် အသစ် ရွေးချယ်ပြီး — နယ်နိမိတ်နှင့် အတွင်းရှိ marker များ အကုန် မြင်ရအောင် ချဲ့သည်
      // (နာမည် ကိုက်ညီ၍ နယ်နိမိတ်အပြင် ဘေးတွင် ကျသော marker များပါ မြင်ရမည်)
      const b = L.latLngBounds(bounds);
      const gb = geoJSONBounds(wardBoundary);
      if (gb) b.extend([[gb.minLat, gb.minLng], [gb.maxLat, gb.maxLng]]);
      if (b.isValid()) map.fitBounds(b, { padding: [40, 40] });
      lastWardRef.current = wardBoundary;
    } else if (!bounds.length && !fittedRef.current) {
      map.setView([16.8409, 96.1735], 9);
    }
  }, [items, settings, wardBoundary, wardName, mapReady]);

  const setLayer = (sat) => {
    const map = mapRef.current;
    if (!map) return;
    swapBaseLayer(map, { osm: tileRef.current, sat: satRef.current }, sat);
    setSatellite(sat);
  };

  return (      <div className={`map-box${satellite ? '' : ' map-street'}${full ? ' full' : ''}`} style={full ? undefined : { height, position: 'relative' }}>
      <div ref={containerRef} style={{ height: '100%', width: '100%' }} />
      {inView && (
        <>
          <MapSearchBox ref={searchBoxRef} mapRef={mapRef} onPickBoundary={(gj, name) => { setWardBoundary(gj); setWardName(gj ? name : null); }} />
          {/* ရပ်ကွက်/နယ်မြေ ရွေးထားသည် — ထိုနယ်မြေအတွင်း marker များကိုသာ ပြနေသည် (နှိပ်၍ ရှင်း) */}
          {wardBoundary && (
            <button type="button" className="map-ward-filter-chip" onClick={() => { setWardBoundary(null); searchBoxRef.current?.clear(); }}>
              {t('ရပ်ကွက်အတွင်း marker များသာ')} · ✕
            </button>
          )}
          <MapLayerToggle satellite={satellite} onChange={setLayer} />
          {/* ညာဘက်အောက်ထောင့် ထိန်းချုပ်ခလုတ်များ — တစ်တန်းတည်း (နယ်နိမိတ် အရောင် အညွှန်း ဖွင့်လျှင်
              အထက်ရှိ အကွက် ခလုတ်များကို တွန်း၍ မထပ်စေရ — ၂၀၂၆-၁၀-၀၇) */}
          <div className="map-corner-stack">
            <MapBoundaryToggle mapRef={mapRef} />
            {/* QGIS မှ သွင်းထားသော အကွက် (plot) များ — မရှိလျှင် ခလုတ် မပေါ်ပါ */}
            <PlotsLayer mapRef={mapRef} />
            {/* 🧷 အသုံးပြုသူ ကိုယ်တိုင် မှတ်တိုင် ထိုးခြင်း (localStorage) */}
            <MapPinTool mapRef={mapRef} mapReady={mapReady} items={items} />
          </div>
          {/* 🖥 မျက်နှာပြင် အပြည့် ကြည့်ရန် — မြေပုံကို viewport တစ်ခုလုံး ဖုံးပြသည် (Esc / ခလုတ်ဖြင့် ပိတ်) */}
          <button
            type="button"
            className={`map-full-btn${full ? ' on' : ''}`}
            onClick={() => setFull((f) => !f)}
            title={full ? t('မြေပုံအပြည့် ပိတ်ရန် (Esc)') : t('မျက်နှာပြင်အပြည့် ကြည့်ရန်')}
            aria-label={full ? t('မြေပုံအပြည့် ပိတ်ရန်') : t('မျက်နှာပြင်အပြည့် ကြည့်ရန်')}
            aria-pressed={full}
          >
            {full ? <IconShrink /> : <IconExpand />}
          </button>
          <MapLegend colors={colors} />
        </>
      )}
      <LocateButton
        onLocate={(lat, lng) => {
          const map = mapRef.current;
          if (!map) return;
          map.setView([lat, lng], Math.max(map.getZoom(), 16));
          addLocateDot(map, lat, lng); // နေရာရကြောင်း blue dot ခေတ္တခဏ ပြသည်
        }}
      />
    </div>
  );
}
