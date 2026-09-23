import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import { api, thumbUrl } from '../../api.js';
import MapDrawer from '../../components/MapDrawer.jsx';
import MapLayerToggle from '../../components/MapLayerToggle.jsx';
import LocateButton from '../../components/LocateButton.jsx';
import MapSearchBox, { pointInGeoJSON, geoJSONBounds } from '../../components/MapSearchBox.jsx';
import MapBoundaryToggle from '../../components/MapBoundaryToggle.jsx';
import HouseNumberLayer from '../../components/HouseNumberLayer.jsx';
import PlotsLayer from '../../components/PlotsLayer.jsx';
import Skeleton from '../../components/Skeleton.jsx';
import { IconExpand, IconShrink } from '../../components/Icons.jsx';
import { createGuardedMap, createBaseLayers, swapBaseLayer } from '../../lib/mapLayers.js';
import { TYPE_LABELS, priceText, PURPOSE_LABELS, LAND_TYPE_OPTIONS, DOC_TYPE_OPTIONS } from '../../components/Labels.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { getPurposeColors, purposeMarkerIcon, MapLegend, addLocateDot } from '../../lib/mapMarkers.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';

export default function MapPage() {
  const { t } = useLang();
  const [mode, setMode] = useState('view');
  // မျက်နှာပြင်အပြည့် (fullscreen) — စာရင်းကြည့်ရန် မြေပုံအတွက်
  const [full, setFull] = useState(false);
  const [properties, setProperties] = useState([]);
  // ဧရိယာတွက်စက်တွင် ဆွဲထားသော ခြံကွက် — mode ပြောင်းတိုင်း မပျောက်အောင် ဤနေရာတွင် သိမ်းသည်
  // ({ polygon: GeoJSON, areas, latlng } — MapDrawer ၏ onChange မှ ရသည်)
  const [drawn, setDrawn] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // filter များကို URL params ထဲ သိမ်းသည် — link share/back လုပ်လို့ရရန် (Listing page နှင့် တသမတ်တည်း)
  const [params, setParams] = useSearchParams();
  const fPurpose = params.get('purpose') || '';
  const fType = params.get('type') || '';
  const fLand = params.get('land_type') || '';
  const fDoc = params.get('doc_type') || '';
  const fRegion = params.get('region') || '';
  const fTownship = params.get('township') || '';
  const fWard = params.get('ward') || '';
  const setParam = (k, v) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v); else p.delete(k);
    setParams(p, { replace: true });
  };

  // တိုင်း/မြို့နယ်/ရပ်ကွက် cascade အတွက် စာရင်းများ — မြေပုံပေါ်ရှိ အိမ်ခြံမြေဒေတာမှ ထုတ်သည် (client-side)
  const locs = useMemo(() => {
    const regions = new Set();
    const townships = new Set();
    const wards = new Set();
    const townshipsByRegion = new Map();
    const wardsByTownship = new Map();
    const addT = (region, township) => { if (region && township) { townshipsByRegion.has(region) || townshipsByRegion.set(region, new Set()); townshipsByRegion.get(region).add(township); } };
    const addW = (township, ward) => { if (township && ward) { wardsByTownship.has(township) || wardsByTownship.set(township, new Set()); wardsByTownship.get(township).add(ward); } };
    for (const p of properties) {
      if (p.region) { regions.add(p.region); addT(p.region, p.township); }
      if (p.township) { townships.add(p.township); addW(p.township, p.ward_village); }
      if (p.ward_village) wards.add(p.ward_village);
    }
    const sortMy = (a, b) => a.localeCompare(b, 'my');
    const mapObj = (m) => Object.fromEntries([...m.entries()].map(([k, v]) => [k, [...v].sort(sortMy)]));
    return {
      regions: [...regions].sort(sortMy),
      townships: [...townships].sort(sortMy),
      wards: [...wards].sort(sortMy),
      townshipsByRegion: mapObj(townshipsByRegion),
      wardsByTownship: mapObj(wardsByTownship),
    };
  }, [properties]);
  // မြို့နယ်ရွေးထားလျှင် ထိုမြို့နယ်၏ ရပ်ကွက်များသာ · မရွေးရသေးလျှင် အားလုံး
  const wardOptions = (fTownship && locs.wardsByTownship[fTownship]?.length ? locs.wardsByTownship[fTownship] : locs.wards) || [];
  // တိုင်း/ပြည်နယ် ရွေးထားလျှင် ထိုဒေသ၏ မြို့နယ်များသာ · မရွေးရသေးလျှင် အားလုံး
  const townshipOptions = (fRegion && locs.townshipsByRegion[fRegion]?.length ? locs.townshipsByRegion[fRegion] : locs.townships) || [];

  // မြေပုံ zoom/center — URL params (zoom/lat/lng) ဖြင့် share လုပ်လို့ရရန်
  const zNum = parseFloat(params.get('zoom'));
  const latNum = parseFloat(params.get('lat'));
  const lngNum = parseFloat(params.get('lng'));
  const initialView = (zNum >= 0 && isFinite(zNum) && isFinite(latNum) && isFinite(lngNum))
    ? { zoom: zNum, lat: latNum, lng: lngNum }
    : null;
  // မြေပုံ ရွှေ့/ချုံ့ချဲ့ပြီးတိုင်း URL ကို နောက်ဆုံးအနေအထား ပြန်ရေးသည် (history မပွားအောင် replace)
  const onViewChange = useCallback((zoom, lat, lng) => {
    setParams((prev) => {
      const p = new URLSearchParams(prev);
      p.set('zoom', String(Math.round(zoom)));
      p.set('lat', lat.toFixed(6));
      p.set('lng', lng.toFixed(6));
      return p;
    }, { replace: true });
  }, [setParams]);

  const loadProperties = useCallback(() => {
    setLoading(true);
    setError(false);
    api.get('/api/properties?per_page=500').then((r) => setProperties(r.items)).catch(() => setError(true)).finally(() => setLoading(false));
  }, []);
  useEffect(loadProperties, [loadProperties]);

  // မြေပုံပေါ် filter — client-side ချက်ချင်း (server ပြန်ခေါ်စရာမလို)
  const filtered = useMemo(() => {
    return properties.filter((p) => {
      const purpose = p.purpose || 'sale';
      if (fPurpose && purpose !== fPurpose) return false;
      if (fType && p.type !== fType) return false;
      if (fLand && (p.land_type || '') !== fLand) return false;
      if (fDoc && (p.doc_type || '') !== fDoc) return false;
      if (fRegion && (p.region || '') !== fRegion) return false;
      if (fTownship && (p.township || '') !== fTownship) return false;
      if (fWard && (p.ward_village || '') !== fWard) return false;
      return true;
    });
  }, [properties, fPurpose, fType, fLand, fDoc, fRegion, fTownship, fWard]);

  const hasFilter = !!(fPurpose || fType || fLand || fDoc || fRegion || fTownship || fWard);
  // filter များသာ ရှင်းသည် — zoom/lat/lng (မြေပုံ အနေအထား) ကို URL ထဲ ထိန်းထားသည်
  const clearFilters = () => {
    const p = new URLSearchParams(params);
    ['purpose', 'type', 'land_type', 'doc_type', 'region', 'township', 'ward'].forEach((k) => p.delete(k));
    setParams(p, { replace: true });
  };
  const activeCount = hasFilter ? filtered.length : properties.length;

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('မြေပုံ')}</h1>
          <div className="muted text-sm">{t('အိမ်ခြံမြေအားလုံးကို မြေပုံပေါ်တွင်ကြည့်ရန် သို့မဟုတ် ခြံကွက်ဆွဲ၍ ဧရိယာတွက်ရန်')}</div>
        </div>
        <div className="row">
          <button className={`btn ${mode === 'view' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setMode('view')}>{t('စာရင်းကြည့်ရန်')}</button>
          <button className={`btn ${mode === 'calc' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setMode('calc')}>{t('ဧရိယာတွက်ရန်')}</button>
        </div>
      </div>

      {mode === 'view' && (
        <div className="card">
          <div className="map-filter-bar row" style={{ flexWrap: 'wrap', gap: 8, padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
            <div className="map-filter-pills row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {[['', t('အားလုံး')], ['sale', t('ရောင်းရန်')], ['rent', t('ငှားရန်')]].map(([v, label]) => (
                <button key={v} className={`btn btn-sm ${fPurpose === v ? 'btn-primary' : 'btn-outline'}`} onClick={() => setParam('purpose', v)}>{label}</button>
              ))}
            </div>
            <SearchableSelect style={{ minWidth: 120, flex: '1 1 120px' }} options={Object.entries(TYPE_LABELS).map(([k, v]) => ({ value: k, label: v }))} value={fType} onChange={(v) => setParam('type', v)} emptyLabel={t("အမျိုးအစားအားလုံး")} placeholder={t("အမျိုးအစား")} />
            <SearchableSelect style={{ minWidth: 130, flex: '1 1 130px' }} options={LAND_TYPE_OPTIONS} value={fLand} onChange={(v) => setParam('land_type', v)} emptyLabel={t("မြေအမျိုးအစားအားလုံး")} placeholder={t("မြေအမျိုးအစား")} />
            <SearchableSelect style={{ minWidth: 130, flex: '1 1 130px' }} options={DOC_TYPE_OPTIONS} value={fDoc} onChange={(v) => setParam('doc_type', v)} emptyLabel={t("စာရွက်စာတမ်းအားလုံး")} placeholder={t("စာရွက်စာတမ်း")} />
            <SearchableSelect style={{ minWidth: 140, flex: '1 1 140px' }} options={locs.regions.map((x) => ({ value: x, label: x }))} value={fRegion} onChange={(r) => {
              const p = new URLSearchParams(params);
              if (r) p.set('region', r); else p.delete('region');
              // တိုင်းပြောင်းလျှင် ထိုဒေသစာရင်းထဲ မပါတော့သော မြို့နယ်/ရပ်ကွက်ဟောင်းကို ရှင်းသည် (cascade)
              const ts = (r && locs.townshipsByRegion[r]) || [];
              if (fTownship && !ts.includes(fTownship)) { p.delete('township'); p.delete('ward'); }
              setParams(p, { replace: true });
            }} emptyLabel={t('တိုင်း/ပြည်နယ်အားလုံး')} placeholder={t('တိုင်း/ပြည်နယ်')} />
            <SearchableSelect style={{ minWidth: 140, flex: '1 1 140px' }} options={townshipOptions.map((x) => ({ value: x, label: x }))} value={fTownship} onChange={(tv) => {
              const p = new URLSearchParams(params);
              if (tv) p.set('township', tv); else p.delete('township');
              // မြို့နယ်ပြောင်းလျှင် ထိုမြို့နယ်၏ ရပ်ကွက်စာရင်းထဲ မပါတော့သော ရပ်ကွက်ဟောင်းကို ရှင်းသည်
              const newWards = (tv && locs.wardsByTownship[tv]) || [];
              if (fWard && !newWards.includes(fWard)) p.delete('ward');
              setParams(p, { replace: true });
            }} emptyLabel={t('မြို့နယ်အားလုံး')} placeholder={t('မြို့နယ်')} />
            <SearchableSelect style={{ minWidth: 140, flex: '1 1 140px' }} options={wardOptions.map((x) => ({ value: x, label: x }))} value={fWard} onChange={(v) => setParam('ward', v)} emptyLabel={t('ရပ်ကွက်အားလုံး')} placeholder={t('ရပ်ကွက်/ကျေးရွာ')} />
            <div className="muted text-sm" style={{ whiteSpace: 'nowrap', alignSelf: 'center' }}>
              {activeCount} / {properties.length} {t('ခု')}
              {hasFilter && <button className="btn btn-ghost btn-sm" onClick={clearFilters} style={{ marginLeft: 8 }}>{t('✕ ရှင်းရန်')}</button>}
            </div>
          </div>
          <div className={`map-box${full ? ' full' : ''}`} style={full ? undefined : { height: '70vh' }}>
            {loading ? <Skeleton h="100%" r={12} /> : error ? (
              <div className="row-center" style={{ height: '100%', flexDirection: 'column', gap: 10, padding: 20, textAlign: 'center' }}>
                <div className="muted">{t('အိမ်ခြံမြေ စာရင်း ရယူ၍ မရပါ — အင်တာနက်/ဆာဗာကို စစ်ပါ')}</div>
                <button className="btn btn-primary" onClick={loadProperties}>{t('ပြန်စမ်းရန်')}</button>
              </div>
            ) : <AllPropertiesMap properties={filtered} initialView={initialView} onViewChange={onViewChange} full={full} onExitFull={() => setFull(false)} />}
            <button
              type="button"
              className={`map-full-btn${full ? ' on' : ''}`}
              onClick={() => setFull((f) => !f)}
              title={full ? t('မြေပုံအပြည့် ပိတ်ရန် (Esc)') : t('မျက်နှာပြင်အပြည့် ကြည့်ရန်')}
              aria-label={full ? t('မြေပုံအပြည့် ပိတ်ရန်') : t('မျက်နှာပြင်အပြည့် ကြည့်ရန်')}
            >
              {full ? <IconShrink /> : <IconExpand />}
            </button>
          </div>
        </div>
      )}

      {mode === 'calc' && (
        <div>
          <div className="card card-pad mb-4">
            <div className="card-title">{t('ခြံကွက် ဧရိယာတွက်စက်')}</div>
            <p className="text-sm muted mb-3">
              Tool ကိုနှိပ်၍ မြေပုံပေါ်တွင် ခြံကွက်ဆွဲပါ — ပေ၊ ဧက၊ စတုရန်းပေ၊ စတုရန်းမီတာ စသည် အလိုအလျောက် တွက်ပေးမည်။
              မြေကွက်ဝယ်ယူသူများအား ဧရိယာပြရန် အသုံးပြုနိုင်သည်။
            </p>
            {/* locateMarker=false — Current Location နှိပ်လျှင် မြေပုံရွှေ့ + blue dot သာ ပြသည်၊ permanent point marker မချ (ဖောင်မဟုတ်ဘဲ ဧရိယာတွက်ရန် သုံးလို့) */}
            {/* initialView/onViewChange — စာရင်းကြည့်ရန် ↔ ဧရိယာတွက်ရန် ပြောင်းတိုင်း မြေပုံအနေအထား မပျောက်စေရန် (URL zoom/lat/lng နှင့် ချိတ်)
                polygon/onChange — ဆွဲထားသော ခြံကွက်ကို MapPage state တွင် သိမ်း၍ ပြန်ပြောင်းတိုင်း ဆက်ရှိစေရန် */}
            <MapDrawer
              height={520}
              locateMarker={false}
              initialView={initialView}
              onViewChange={onViewChange}
              polygon={drawn ? drawn.polygon : null}
              onChange={(d) => setDrawn(d)}
              onArea={(a) => setDrawn((prev) => ({ ...(prev || {}), areas: a }))}
            />
          </div>
          <div className="card card-pad">
            <div className="card-title">{t('မြေပုံပါ အိမ်ခြံမြေစာရင်း')}</div>
            <div className="grid grid-auto">
              {properties.filter((p) => p.latitude && p.longitude).slice(0, 12).map((p) => (
                <Link key={p.id} to={`/app/properties/${p.id}`} className="card card-pad" style={{ color: 'var(--text)', textDecoration: 'none', display: 'block' }}>
                  <div className="bold text-sm">{p.title}</div>
                  <div className="text-xs muted">{p.township} · {TYPE_LABELS[p.type]}</div>
                  <div className="bold" style={{ color: 'var(--brand-600)' }}>{priceText(p)}</div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ရည်ရွယ်ချက် အရောင်/icon/legend — lib/mapMarkers.js (website SiteMap နှင့် မကွဲအောင် shared)
function AllPropertiesMap({ properties, initialView, onViewChange, full, onExitFull }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileRef = useRef(null);
  const satRef = useRef(null);
  const markersRef = useRef(null);
  const searchBoxRef = useRef(null);
  const fittedRef = useRef(false);
  // နောက်ဆုံး ရွေးချယ်ထားသော နယ်မြေ — ရပ်ကွက်/မြို့နယ် အသစ် ရွေးတိုင်း နယ်နိမိတ်+marker အကုန်
  // မြင်ရအောင် ပြန်ချဲ့ရန် (filter ပြောင်းတိုင်း မြေပုံ မရွှေ့စေရန် ယခင် နယ်မြေနှင့် သာ နှိုင်းယှဉ်သည်)
  const lastWardRef = useRef(null);
  const satelliteRef = useRef(false);
  const [satellite, setSatellite] = useState(false);
  // ရပ်ကွက်/နယ်မြေ ရွေးထားလျှင် ၎င်း GeoJSON — ထိုနယ်မြေအတွင်းရှိ marker များကိုသာ ပြရန်
  // wardName — ရွေးထားသော နယ်မြေ၏ အဓိက နာမည် (ဥပမာ "ဗဟန်း") — နယ်နိမိတ်အတွင်း
  // အတိအကျ မကျသော်လည်း မြို့နယ်/ရပ်ကွက် နာမည် ကိုက်ညီသော marker များကိုပါ ပြရန်
  const [wardBoundary, setWardBoundary] = useState(null);
  const [wardName, setWardName] = useState(null);
  useEffect(() => { satelliteRef.current = satellite; }, [satellite]);
  // Fullscreen (မျက်နှာပြင်အပြည့်) — body scroll ပိတ် + map ပြန်ချိန် + Esc ဖြင့် ပိတ်နိုင်
  useEffect(() => {
    document.body.style.overflow = full ? 'hidden' : '';
    const t = setTimeout(() => mapRef.current && mapRef.current.invalidateSize(), 60);
    const onKey = (e) => { if (e.key === 'Escape') onExitFull(); };
    window.addEventListener('keydown', onKey);
    return () => { clearTimeout(t); window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [full, onExitFull]);
  const { settings } = useSettings() || {};
  const { t } = useLang(); // marker popup စာသားများ (အသေးစိတ်ကြည့်ရန် → စသည်) — AllPropertiesMap တွင် t မရှိဘဲ ဖြစ်နေခဲ့
  // memoize — render တိုင်း object အသစ် ဖြစ်နေရင် မြေပုံရွေ့/zoom တိုင်း (URL sync → re-render)
  // marker effect ပြန်လည်လည်ပတ်ပြီး ဖွင့်ထားသော popup ပျောက်တတ်သည်
  const colors = useMemo(() => getPurposeColors(settings), [settings]);

  // မြေပုံကို တစ်ခါသာ ဖန်တီးသည် — filter ပြောင်းလျှင် မြေပုံတစ်ခုလုံး ပြန်စတင်မည်မဟုတ်ဘဲ marker များသာ ပြောင်းမည်
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = createGuardedMap(containerRef.current);
    mapRef.current = map;
    const base = createBaseLayers(map);
    tileRef.current = base.osm;
    satRef.current = base.sat;
    markersRef.current = L.layerGroup().addTo(map);
    if (satelliteRef.current) swapBaseLayer(map, base, true);
    // URL တွင် zoom/lat/lng ပါလျှင် ထို အနေအထားမှ စတင်သည် — မပါလျှင် marker များ ပေါ်မှသာ fitBounds လုပ်သည်
    if (initialView && initialView.zoom >= 0) {
      map.setView([initialView.lat, initialView.lng], initialView.zoom);
      fittedRef.current = true; // marker effect တွင် fitBounds ထပ်မလုပ်ရန်
    } else {
      map.setView([16.8409, 96.1735], 10);
    }
    // မြေပုံ ရွှေ့/ချုံ့ချဲ့ပြီးတိုင်း နောက်ဆုံးအနေအထား URL သို့ ပြန်ရေးသည်
    // (zoom ပြီးလျှင် Leaflet က moveend ကိုပါ fire လုပ်သည် — moveend တစ်ခုတည်း နှစ်မျိုးလုံးအတွက် လုံလောက်သည်)
    const syncView = () => {
      const c = map.getCenter();
      onViewChange(map.getZoom(), c.lat, c.lng);
    };
    map.on('moveend', syncView);
    return () => { map.remove(); mapRef.current = null; markersRef.current = null; fittedRef.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // filter ပြောင်းလျှင် marker များသာ ပြန်ဆွဲသည် (မြေပုံအနေအထား မပြောင်း) — ပထမအကြိမ်သာ bounds ချိန်သည်
  useEffect(() => {
    const map = mapRef.current;
    const group = markersRef.current;
    if (!map || !group) return;
    group.clearLayers();

    // ရပ်ကွက်/နယ်မြေ ရွေးထားလျှင် — ထိုနယ်မြေအတွင်းရှိ property များကိုသာ ပြသည်။
    // နယ်နိမိတ်အတွင်း အတိအကျ မကျသော်လည်း မြို့နယ်/ရပ်ကွက် နာမည် ကိုက်ညီသော marker များလည်း ပါသည်
    // (ဒေတာ၏ ကိုဩဒိနိတ်သည် ခန့်မှန်းထားသောကြောင့် နယ်နိမိတ်အပြင် ဘေးတွင် ကျတတ်သည် —
    //  ရပ်ကွက် ရွေးလျှင် နာမည် မကိုက်ညီသဖြင့် geometric သာ သက်ရောက်သည်)
    const withLoc = properties.filter((p) => {
      if (!p.latitude || !p.longitude) return false;
      if (!wardBoundary) return true;
      if (pointInGeoJSON(Number(p.latitude), Number(p.longitude), wardBoundary)) return true;
      return !!wardName && (p.township === wardName || p.ward_village === wardName);
    });
    const bounds = [];
    const markerHtml = (p) => {
      const purpose = p.purpose || 'sale';
      const pColor = colors[purpose] || colors.sale;
      // SVG placeholder (sample data အတွက် ဖန်တီးထားသော ပုံ) ကို popup တွင် မပြ —
      // တကယ့် ဓာတ်ပုံ (jpg/png/webp) သာ ပြသည် · မရှိလျှင် neutral gradient placeholder
      const realPhoto = (p.photos || []).find((u) => !/\.svg$/i.test(u));
      // မူလပုံ ပြသပုံ (cover_pos) ကို လိုက် — admin မှာ "မူလပုံ ပြသပုံ ချိန်ညှိရန်" ချိန်ထားသည့် အတိုင်း popup မှာပါ ပြရန်
      const photo = realPhoto
        ? `<img src="${thumbUrl(realPhoto)}" alt="" loading="lazy" style="object-position:${p.cover_pos || '50% 50%'}"/>`
        : `<div class="mm-ph-ph">🏠</div>`;
      const badge = `<span class="mm-badge" style="background:${pColor}">${PURPOSE_LABELS[purpose] || t('ရောင်းရန်')}</span>`;
      return `<div class="map-marker-popup">
        <div class="mm-photo">${photo}${badge}</div>
        <div class="mm-body">
          <div class="mm-title">${p.title || ''}</div>
          <div class="mm-sub">${p.township || ''}</div>
          <div class="mm-price">${priceText(p)}</div>
        </div>
        <a href="/app/properties/${p.id}" class="mm-link">${t('အသေးစိတ်ကြည့်ရန် →')}</a>
      </div>`;
    };

    for (const p of withLoc) {
      const ll = [Number(p.latitude), Number(p.longitude)];
      bounds.push(ll);
      const purpose = p.purpose || 'sale';
      const icon = purposeMarkerIcon(purpose, colors);
      const marker = L.marker(ll, { icon }).addTo(group);
      marker.bindPopup(markerHtml(p), { className: 'map-marker-popup-wrap' });
      // ဖုန်း tap တစ်ချက်တည်းက click နှစ်ချက် ပစ်တတ်သည် — ဒုတိယ click က popup ကို ပြန်ပိတ်တတ်သည်။
      // marker ပေါ်က click ကို ရပ်ပြီး popup ကို အမြဲ ဖွင့်ရုံသာ လုပ်သည် (re-click လျှင် မပိတ်)။
      // popup ဖွင့်ချိန်ကို map._popupOpenedAt တွင် မှတ်သည် — ghost click က popup ကို
      // ချက်ချင်း ပြန်မပိတ်စေရန် createGuardedMap ၏ click guard က ထိုအချိန်ကို သုံးသည်။
      marker.off('click');
      marker.on('click', (e) => {
        if (e.originalEvent) L.DomEvent.stopPropagation(e.originalEvent);
        map._popupOpenedAt = Date.now();
        if (!marker.isPopupOpen()) marker.openPopup();
      });
    }

    if (bounds.length && !fittedRef.current) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [40, 40] });
      fittedRef.current = true;
    } else if (wardBoundary && lastWardRef.current !== wardBoundary) {
      // ရပ်ကွက်/မြို့နယ် အသစ် ရွေးချယ်ပြီး — နယ်နိမိတ်နှင့် အတွင်းရှိ marker များ အကုန် မြင်ရအောင် ချဲ့သည်
      // (နာမည် ကိုက်ညီ၍ နယ်နိမိတ်အပြင် ဘေးတွင် ကျသော marker များပါ မြင်ရမည်)
      const b = L.latLngBounds(bounds);
      const gb = geoJSONBounds(wardBoundary);
      if (gb) b.extend([[gb.minLat, gb.minLng], [gb.maxLat, gb.maxLng]]);
      if (b.isValid()) map.fitBounds(b, { padding: [50, 50], maxZoom: 16 });
      lastWardRef.current = wardBoundary;
    }
  }, [properties, colors, wardBoundary, wardName]);

  // မြေပုံ/ဂြိုဟ်တု ပြောင်းရန် — marker များ မပျက်စေဘဲ base layer သာ ပြောင်း
  const setLayer = (sat) => {
    const map = mapRef.current;
    if (!map) return;
    swapBaseLayer(map, { osm: tileRef.current, sat: satRef.current }, sat);
    setSatellite(sat);
  };

  return (
    // map-street class ကို Leaflet container ပေါ်တွင် မတင်ရ — React က re-render (satellite ပြောင်း) တိုင်း
    // className ကို ပြန်ရေး၍ Leaflet ၏ leaflet-container class ကို ဖျက်ပစ်တတ်သည်။ ဖျက်လျှင်
    // `.leaflet-container img.leaflet-tile { max-width: none !important }` override မသက်ရောက်တော့ဘဲ
    // global `img { max-width: 100% }` ကြောင့် tile များ အနံ 0 (မျဉ်းဖြူ) ဖြစ်သွားသည်။
    // wrapper div ပေါ်တွင် တင်ပြီး container ကို className မထိ ထားရမည် (SiteMap ကဲ့သို့)။
    <div className={satellite ? '' : 'map-street'} style={{ position: 'relative', height: '100%', width: '100%' }}>
      <div ref={containerRef} style={{ height: '100%', width: '100%' }} />
      <MapSearchBox ref={searchBoxRef} mapRef={mapRef} onPickBoundary={(gj, name) => { setWardBoundary(gj); setWardName(gj ? name : null); }} />
      {/* ရပ်ကွက်/နယ်မြေ ရွေးထားသည် — ထိုနယ်မြေအတွင်း marker များကိုသာ ပြနေသည် (နှိပ်၍ ရှင်း) */}
      {wardBoundary && (
        <button type="button" className="map-ward-filter-chip" onClick={() => { setWardBoundary(null); searchBoxRef.current?.clear(); }}>
          {t('ရပ်ကွက်အတွင်း marker များသာ')} · ✕
        </button>
      )}
      <MapLayerToggle satellite={satellite} onChange={setLayer} />
      <MapBoundaryToggle mapRef={mapRef} />
      <HouseNumberLayer mapRef={mapRef} />
      {/* QGIS မှ သွင်းထားသော အကွက် (plot) များ — client/public/plots/ (npm run plots:import) */}
      <PlotsLayer mapRef={mapRef} />
      <LocateButton
        onLocate={(lat, lng) => {
          const map = mapRef.current;
          if (!map) return;
          map.setView([lat, lng], Math.max(map.getZoom(), 16));
          addLocateDot(map, lat, lng); // နေရာရကြောင်း blue dot ခေတ္တခဏ ပြသည်
        }}
      />
      <MapLegend colors={colors} />
    </div>
  );
}
