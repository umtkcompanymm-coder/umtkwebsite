import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { useLang } from '../context/LangContext.jsx';
import {
  PLOTS_INDEX_URL,
  parsePlotsIndex,
  plotsFileUrl,
  normalizeLot,
  plotCount,
  areaLabel,
  visibleSets,
  zoomHintFor,
  unionBbox,
  boundsIntersect,
  fitLabelPx,
} from '../lib/plots.js';

// ============================================================
//  🗺 QGIS layer များကို မြေပုံပေါ် **QGIS အတိုင်း** ပြသည် — ခလုတ်နှိပ်၍ ဖွင့်/ပိတ်
//
//  · အရောင် (fill/stroke) · label (Plot_No · Ward) · label font/halo/offset
//    အားလုံး QGIS export ၏ style ဖိုင်မှ ယူထားသည် (index.json ထဲ ပါလာသည်)။
//  · zoom အပိုင်းအခြား (QGIS min/maxResolution → zoom) — ဥပမာ အကွက် grid က
//    zoom ≥ 17 တွင်သာ၊ ရပ်ကွက်နယ်နိမိတ်က zoom ≤ 16 တွင်သာ (QGIS web map ကဲ့သို့)။
//  · အကွက် ပေါ် click → popup (အကွက်အမှတ် + ရပ်ကွက်)
//
//  ဒေတာသည် client/public/plots/ မှ — `cd client && npm run plots:import` ဖြင့် ထုတ်သည်။
//  Server/DB မလိုပါ · မသွင်းရသေးလျှင် ဤခလုတ် လုံးဝ မပေါ်ပါ။
//  .map-box (position: relative) အတွင်းတွင် ထည့်သုံးပါ — mapRef လိုအပ်သည်။
// ============================================================
export default function PlotsLayer({ mapRef }) {
  const { t } = useLang();
  const [sets, setSets] = useState([]);
  const [on, setOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState(''); // လက်ရှိ ပြနေသည့် အကွက် အရေအတွက်
  const [zoomHint, setZoomHint] = useState(null); // လက်ရှိ zoom တွင် မမြင်ရလျှင် လိုအပ်သည့် zoom
  const [legend, setLegend] = useState([]); // လက်ရှိ ပြနေသည့် layer များ (အရောင် အတိုက်အခံ)

  const groupRef = useRef(null); // L.layerGroup
  const layersRef = useRef(new Map()); // id → L.geoJSON
  const setsRef = useRef([]);
  const filesRef = useRef(new Map()); // file url → GeoJSON (တစ်ကြိမ် ရယူပြီး ပြန်သုံး)
  const aliveRef = useRef(true);
  useEffect(() => { setsRef.current = sets; }, [sets]);
  useEffect(() => () => { aliveRef.current = false; }, []);

  // index.json — တစ်ကြိမ်သာ (မရှိ/format မှား → ခလုတ် မပေါ်)
  // cache: 'no-cache' — static server က ၎င်းဖိုင်ကို ၇ ရက် cache ပေးထားသဖြင့်
  // QGIS မှ ပြန်သွင်းပြီးလျှင် အဟောင်း ကိန်းဂဏန်း မပြနိုင်စေရ (revalidate သာ)
  useEffect(() => {
    fetch(PLOTS_INDEX_URL, { cache: 'no-cache', headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (aliveRef.current) setSets(parsePlotsIndex(j).sets); })
      .catch(() => { /* အကွက် မရှိသည့် deploy — တိတ်တဆိတ် ချန် */ });
  }, []);

  /** လက်ရှိ zoom အလိုက် layer များ ပြ/ဖျောက် + legend/info မွမ်းမံ */
  const syncZoom = useCallback((map) => {
    const group = groupRef.current;
    if (!map || !group) return;
    const z = map.getZoom();
    const show = visibleSets(setsRef.current, z);
    // zoom ပြောင်းလျှင် label အရွယ်ကို feature အလိုက် ပြန်ချိန် (QGIS ကိန်း ကျော် မကျော်စေရ)
    for (const set of show) {
      const layer = layersRef.current.get(set.id);
      if (!layer || typeof layer.eachLayer !== 'function') continue;
      layer.eachLayer((fl) => {
        const tip = fl.getTooltip && fl.getTooltip();
        const el = tip && tip.getElement && tip.getElement();
        if (el) styleLabelEl(set, el, fl, map);
      });
    }
    const showIds = new Set(show.map((s) => s.id));
    for (const [id, layer] of layersRef.current) {
      const want = showIds.has(id);
      const has = group.hasLayer(layer);
      if (want && !has) group.addLayer(layer);
      if (!want && has) group.removeLayer(layer);
    }
    const ward = areaLabel(setsRef.current);
    setLegend(show.map((s) => ({
      id: s.id,
      color: s.style.fill || (s.kind === 'plot' ? '#14b8a6' : '#1b9bff'),
      label: s.kind === 'plot' ? s.label : (ward || s.label),
      count: s.count,
    })));
    const plots = show.filter((s) => s.kind === 'plot').reduce((n, s) => n + s.count, 0);
    setInfo(plots ? String(plots) : '');
    setZoomHint(plots ? null : zoomHintFor(setsRef.current, z));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // zoom ပြောင်းတိုင်း အလိုက် (mapRef.current သည် မြေပုံ ဖန်တီးပြီးမှ ရှိလာသည် — render တိုင်း စစ်)
  const attachedRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || attachedRef.current) return;
    attachedRef.current = true;
    const onZoom = () => syncZoom(map);
    map.on('zoomend', onZoom);
    return () => {
      map.off('zoomend', onZoom);
      attachedRef.current = false;
    };
  });

  // unmount — layer များ ရှင်း
  useEffect(() => () => {
    const map = mapRef.current;
    if (map && groupRef.current) { try { map.removeLayer(groupRef.current); } catch { /* မြေပုံ ဖျက်ပြီးသား */ } }
    groupRef.current = null;
    layersRef.current = new Map();
  }, [mapRef]);

  async function loadSet(set) {
    const url = plotsFileUrl(set.file, set.hash);
    if (!url) throw new Error('bad file');
    if (!filesRef.current.has(url)) {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`plots ${res.status}`);
      filesRef.current.set(url, await res.json());
    }
    return filesRef.current.get(url);
  }

  /** QGIS label — font · အရောင် · halo (buffer) · offset အားလုံး style ဖိုင်အတိုင်း */
  const labelOf = (set, raw) => {
    if (raw == null || raw === '') return '';
    return /plot|lot|ကွက်/i.test(String(set.labelField || '')) ? normalizeLot(raw) : String(raw);
  };

  /**
   * Label အရွယ် — QGIS ကိန်း (ဥပမာ Plot_No 13px · Ward 130px) ကို ceiling အဖြစ် ထား၍
   * ထို feature (polygon) မြေပုံပေါ်တွင် မည်မျှ ကြီးသည်ကို ကြည့်ပြီး အံဝင်သည့် အရွယ် ချိန်သည်
   * (zoom ပြောင်းတိုင်း ပြန်ချိန် — နယ်နိမိတ် ကျော်လွန်ခြင်း မရှိစေရ)။
   */
  const styleLabelEl = (set, el, layer, map) => {
    if (!el) return;
    const s = set.style || {};
    if (s.labelFont) el.style.font = s.labelFont;
    if (s.labelColor) el.style.color = s.labelColor;
    if (layer && map && layer.getBounds) {
      try {
        const b = layer.getBounds();
        const sw = map.latLngToContainerPoint(b.getSouthWest());
        const ne = map.latLngToContainerPoint(b.getNorthEast());
        const px = fitLabelPx({
          qgisPx: s.labelPx,
          boxWidthPx: Math.abs(ne.x - sw.x),
          boxHeightPx: Math.abs(ne.y - sw.y),
        });
        el.style.fontSize = `${px}px`;
      } catch { /* မြေပုံ မရ — QGIS အရွယ်အတိုင်း ထား */ }
    }
    if (s.haloColor && s.haloWidth) {
      const shadow = `0 0 ${s.haloWidth}px ${s.haloColor}, 0 0 ${s.haloWidth}px ${s.haloColor}`;
      el.style.textShadow = shadow;
    }
    if (s.offsetX) el.style.marginLeft = `${s.offsetX}px`;
    if (s.offsetY) el.style.marginTop = `${s.offsetY}px`;
  };

  /** layer များ ဖန်တီး + group ကို မြေပုံပေါ် ထည့် (QGIS zoom အပိုင်းအခြားအတိုင်း) */
  const buildGroup = async (map) => {
    const group = L.layerGroup();
    const ward = areaLabel(sets);
    for (const set of sets) {
      const gj = await loadSet(set);
      const feats = Array.isArray(gj?.features) ? gj.features : [];
      if (!feats.length) continue;
      const isPlot = set.kind === 'plot';
      const layer = L.geoJSON(gj, {
        // QGIS style — အရောင် (alpha သည် rgba() ထဲ ပါပြီးသား) · အထူ (QGIS 0.99 သည် web တွင် ပါးလွန်း)
        style: {
          color: set.style.stroke || '#0f766e',
          weight: Math.max(1, set.style.weight || 1),
          fillColor: set.style.fill || 'transparent',
          fillOpacity: 1,
        },
        className: isPlot ? 'plot-parcel' : 'plot-area',
        onEachFeature: (feature, fl) => {
          const raw = set.labelField ? feature?.properties?.[set.labelField] : null;
          const text = labelOf(set, raw);
          if (text) {
            fl.bindTooltip(text, {
              permanent: true,
              direction: 'center',
              interactive: false,
              className: `plot-label${isPlot ? '' : ' plot-label-area'}`,
            });
            fl.on('tooltipopen', (e) => styleLabelEl(set, e.tooltip && e.tooltip.getElement && e.tooltip.getElement(), fl, map));
          }
          if (isPlot) {
            const parts = [`${t('အကွက်အမှတ်')} ${normalizeLot(raw)}`];
            if (ward) parts.push(ward);
            fl.bindPopup(parts.join(' · '));
          }
        },
      });
      layersRef.current.set(set.id, layer);
      group.addLayer(layer);
    }
    groupRef.current = group;
    group.addTo(map);
    syncZoom(map);
  };

  const removeLayers = () => {
    const map = mapRef.current;
    if (map && groupRef.current) { try { map.removeLayer(groupRef.current); } catch { /* မြေပုံ ဖျက်ပြီးသား */ } }
    groupRef.current = null;
    layersRef.current = new Map();
    setLegend([]);
    setInfo('');
    setZoomHint(null);
  };

  const toggle = async () => {
    const map = mapRef.current;
    if (!map || loading) return;

    if (on) {
      removeLayers();
      setOn(false);
      setErr('');
      return;
    }

    setOn(true);
    setErr('');
    setLoading(true);
    try {
      await buildGroup(map);
      if (!aliveRef.current) return;
      if (!layersRef.current.size) {
        removeLayers();
        setOn(false);
        setErr(t('အကွက်များ ရယူ၍ မရပါ'));
        return;
      }
      // လက်ရှိ မြင်ကွင်းထဲ အကွက်များ မပါလျှင် — အကွက်ရှိရာသို့ ရွှေ့ပြ (မဟုတ်လျှင် "ဖွင့်ပေမယ့် မပေါ်")
      const box = unionBbox(sets);
      if (box) {
        const b = map.getBounds();
        const view = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
        if (!boundsIntersect(view, box)) {
          map.fitBounds([[box[0], box[1]], [box[2], box[3]]], { padding: [24, 24] });
        }
      }
      // QGIS သည် zoom အပေါ်မူတည်၍ layer ပြ/မပြ — အကွက် grid အတွက် လိုအပ်သည့် zoom သို့ ချိန်သည်
      const need = zoomHintFor(sets, map.getZoom());
      if (need != null) map.setZoom(Math.min(need + 1, 19));
      syncZoom(map);
    } catch {
      if (aliveRef.current) {
        removeLayers();
        setOn(false);
        setErr(t('အကွက်များ ရယူ၍ မရပါ'));
      }
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  };

  if (!sets.length) return null;

  const total = plotCount(sets);

  return (
    <div className="map-plots-wrap">
      {on && legend.length > 0 && (
        <div className="map-plots-legend" role="tooltip">
          {legend.map((row) => (
            <div className="mpl-row" key={row.id}>
              <span className="mpl-dot" style={{ background: row.color }} />
              <span className="mpl-text">{row.label}</span>
              {row.count > 1 && <span className="mpl-count">{row.count}</span>}
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        className={`map-boundary-btn${on ? ' active' : ''}${loading ? ' loading' : ''}`}
        onClick={toggle}
        title={t('အကွက်များ ဖွင့်/ပိတ်ရန်')}
        aria-pressed={on}
        aria-label={t('အကွက်')}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 8l9-5 9 5-9 5-9-5z" />
          <path d="M3 8v8l9 5 9-5V8" />
        </svg>
        <span>{t('အကွက်')}</span>
        {info && <span className="map-boundary-info">{info}</span>}
      </button>
      {err && <span className="map-plots-err" role="alert">{err}</span>}
      {zoomHint != null && <span className="map-plots-hint">🔍 zoom {zoomHint}+</span>}
      {!on && !err && total > 0 && <span className="map-plots-hint">{total}</span>}
    </div>
  );
}
