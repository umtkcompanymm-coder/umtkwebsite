import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet-draw';
// Map ပါသော စာမျက်နှာများမှသာ load — homepage တွင် map.css (28KB) မဆွဲစေရန်
import '../styles/map.css';
import turfArea from '@turf/area';
import pointOnFeature from '@turf/point-on-feature';
import { IconPin, IconLink, IconExpand, IconShrink } from './Icons.jsx';
import { useLang } from '../context/LangContext.jsx';
import { useToast } from './Toast.jsx';
import MapLayerToggle from './MapLayerToggle.jsx';
import LocateButton from './LocateButton.jsx';
import MapSearchBox from './MapSearchBox.jsx';
import MapBoundaryToggle from './MapBoundaryToggle.jsx';
// 🗺 QGIS မှ သွင်းထားသည့် အကွက် (plot) layer — `plots` prop ပေးမှသာ ဆွဲသည်။
// ဤမြေပုံသည် စာရင်းသွင်းရန် (နေရာရွေး/ခြံကွက်ဆွဲ) ဖြစ်သဖြင့် **ကြည့်ရှုရန် အလွှာ**
// (interactive=false) အဖြစ်သာ ပြသည် — click များက မြေပုံသို့ ရောက်၍ နေရာရွေးခြင်း/
// ဆွဲခြင်းကို မနှောင့်ယှက်ပါ။
import PlotsLayer from './PlotsLayer.jsx';
import { createGuardedMap, createBaseLayers, swapBaseLayer } from '../lib/mapLayers.js';
import { addLocateDot } from '../lib/mapMarkers.jsx';

const DEFAULT_CENTER = [16.8409, 96.1735]; // Yangon

// ---- ဆွဲနေစဉ် tooltip မှာ ဧရိယာကို ဧက/စတုရန်းပေ/စတုရန်းမီတာ live ပြရန် ----
// leaflet-draw ၏ _area သည် getLatLngs() (nested array) ကို geodesicArea သို့ ပို့၍ 0 ဖြစ်နေတတ်သည် —
// ဤ override တွင် ring ကို ရှင်းထုတ်ပြီး ကိုယ်တိုင် တွက်ပေးမည်
const fmtDraw = (v, d) => (v == null || !isFinite(v) ? '0' : Number(v).toLocaleString(undefined, { maximumFractionDigits: d }));
L.Draw.Polygon.prototype._getMeasurementString = function () {
  const poly = this._poly;
  let ring = null;
  let area = 0;
  if (poly) {
    const ll = poly.getLatLngs();
    ring = Array.isArray(ll[0]) ? ll[0] : ll;
    area = L.GeometryUtil.geodesicArea(ring);
  }
  const lines = [];
  if (this.options.showLength) {
    // မျဉ်းအပိုင်း အရှည်ကို m/km အစား ပေ (feet) ဖြင့် ပြရန်
    const prev = this._markers && this._markers.length ? this._markers[this._markers.length - 1].getLatLng() : null;
    const cur = this._currentLatLng;
    if (prev && cur) {
      const ft = prev.distanceTo(cur) * 3.280839895; // meter → feet
      lines.push(`${fmtDraw(ft, ft < 100 ? 1 : 0)} ပေ`);
    }
  }
  if (area && ring && ring.length >= 3) {
    const acres = area / 4046.8564224;
    const sqft = area * 10.763910417;
    lines.push(`${fmtDraw(acres, 2)} ဧက`);
    lines.push(`${fmtDraw(sqft, 0)} စတုရန်းပေ`);
    lines.push(`${fmtDraw(area, 0)} စတုရန်းမီတာ`);
  }
  return lines.length ? lines.join('<br>') : null;
};
// Tooltip ညွှန်ကြားချက် စာသားများကို မြန်မာလို ပြောင်း
const tl = L.drawLocal?.draw?.handlers?.polygon?.tooltip;
if (tl) {
  tl.start = 'ပုံဆွဲရန် မြေပုံပေါ် စတင်နှိပ်ပါ';
  tl.cont = 'ဆက်လက်ရေးဆွဲရန် နှိပ်ပါ — ပြီးရန် ပထမအမှတ်ကို နှိပ်ပါ';
  tl.end = 'ပြီးရန် ပထမအမှတ်ကို နှိပ်ပါ';
}
// ပုံဆွဲ/ပြင်နေစဉ် မျဉ်းများ တစ်ခုနှင့်တစ်ခု ဖြတ်မိပါက leaflet-draw က မူရင်း English
// "Error: shape edges cannot cross!" tooltip ပြသည် — မြန်မာလို ရှင်းလင်းသော သတိပေးချက် ပြရန်
// (draw mode ရော edit mode ပါ ဤ error string ကို သုံးသည်)
const perr = L.drawLocal?.draw?.handlers?.polyline;
if (perr) {
  perr.error = 'ပုံဆွဲ၍မရပါ — မျဉ်းများ တစ်ခုနှင့်တစ်ခု ဖြတ်နေသည်';
}
// Action bar (Finish / Delete last point / Cancel) စာသားများကို မြန်မာလို ပြောင်း
const dta = L.drawLocal?.draw?.toolbar;
if (dta) {
  if (dta.finish) { dta.finish.title = 'ပုံဆွဲပြီးရန်'; dta.finish.text = 'ပြီးရန်'; }
  if (dta.undo) { dta.undo.title = 'နောက်ဆုံး အမှတ်ကို ဖျက်ရန်'; dta.undo.text = 'ဖျက်မည်'; }
  if (dta.actions) { dta.actions.title = 'ဆွဲခြင်း ပယ်ဖျက်ရန်'; dta.actions.text = 'ပယ်မည်'; }
}

// ---- ဖုန်း (touch) ပေါ်တွင် polygon ဆွဲနေစဉ် မြေပုံ ရွှေ့နိုင် + tap ဖြင့် vertex ထည့်နိုင်ရန် ----
// ယခင် override သည် Leaflet map ၏ 'touchend' event ကို မှီခိုခဲ့သည် — သို့သော် Leaflet ၏
// _initEvents သည် mouse/click events များသာ _handleDOMEvent သို့ ပို့သဖြင့် map ပေါ်တွင်
// 'touchend' event သည် ဘယ်တော့မှ မထွက်ပါ (touchstart သာ ထွက်သည်) — ထို့ကြောင့်
// once('touchend') callback မပြေးဘဲ _touchHandled က မြဲနေပြီး tap အကုန် မျိုသွားသည်။
// ဤပြင်ဆင်ချက်တွင် map container ပေါ်တွင် native DOM touch listeners ကို တိုက်ရိုက် ချည်သည်
// (ဖုန်းအစစ်ရော CDP emulation ပါ အမြဲ အလုပ်လုပ်သည်) — touchstart တွင် နေရာကိုသာ မှတ်ပြီး
// touchend တွင် ရွှေ့မှုကို စစ်၍ tap (< 9px) သာ vertex ထည့်မည်၊ drag = map pan။
(function patchDrawTouch() {
  const proto = L.Draw.Polyline && L.Draw.Polyline.prototype;
  if (!proto || proto._touchPatched) return;
  proto._touchPatched = true;
  // ဖုန်း tap ပြီးနောက် browser က ထုတ်ပေးသော synthetic mousemove က _currentLatLng ကို
  // ပြန်ရေး၍ tooltip မှာ "0 ပေ" မဖြစ်စေရန် — touch gesture လုပ်ဆောင်နေချိန်
  // (suppression window — _touchHandled ရှိနေစဉ်) mousemove ကို ခုန်ကျော်သည်
  const origOnMouseMove = proto._onMouseMove;
  proto._onMouseMove = function (e) {
    if (this._touchHandled) return;
    return origOnMouseMove.call(this, e);
  };
  // leaflet-draw ၏ addHooks တွင် map.on('touchstart', this._onTouch) ချည်ထားသည် —
  // native DOM listeners နှင့် မထပ်ရန် ဤ method ကို no-op လုပ်သည်
  proto._onTouch = function () {};
  const origAddHooks = proto.addHooks;
  const origRemoveHooks = proto.removeHooks;
  proto.addHooks = function () {
    origAddHooks.call(this);
    const map = this._map;
    const container = map && map._container;
    if (!container || this._touchCleanup) return;
    const self = this;
    const onTouchStart = (domEv) => {
      // ယခင် gesture က မပြီးဆုံးဘဲ ကျန်နေခဲ့လျှင် (touchcancel မရတာ) state ကို ပြန်ရှင်း
      if (self._syntheticTimer) { clearTimeout(self._syntheticTimer); self._syntheticTimer = null; }
      // ၂ ချောင်း pinch (မြေပုံ ရွှေ့/ချုံ့ချဲ့) — ဤ gesture တစ်ခုလုံး vertex မထည့်ရန် ခုန်ကျော်မည်
      if (domEv.touches && domEv.touches.length > 1) {
        self._multiTouch = true;
        self._touchHandled = false;
        self._disableMarkers = false; // pinch ပြီးနောက် နောက် tap တွေ ဆက်အလုပ်လုပ်ရန်
        self._touchStartPt = null;
        self._touchStartLatLng = null;
        self._lastTouchLatLng = null;
        return;
      }
      // အသစ် single-finger gesture — ယခင် pinch state ကို ရှင်း
      self._multiTouch = false;
      if (self._touchHandled) {
        self._touchHandled = null;
        self._disableMarkers = false;
      }
      if (self._clickHandled || self._disableMarkers) return;
      const t = domEv.touches && domEv.touches[0];
      if (!t) return;
      self._touchStartPt = L.point(t.clientX, t.clientY);
      self._lastTouchLatLng = null; // ဤ gesture အတွင်း နောက်ဆုံး ထိနေရာ — ယခင် gesture မှ ကျန်ရစ်သော တန်ဖိုး မသုံးရန်
      // TouchEvent တွင် clientX/clientY မရှိ (touches[0] တွင်သာ ရှိ) — mouseEventToLatLng(domEv)
      // ကို သုံးပါက (NaN, NaN) ဖြစ်၍ tap အကုန် မျိုသွားသည်။ touches[0] မှ ယူ၍ ပြောင်းရန်
      // (onTouchMove နှင့် တူညီသော ပုံစံ)
      const pt = L.DomEvent.getMousePosition({ clientX: t.clientX, clientY: t.clientY }, map._container);
      self._touchStartLatLng = map.containerPointToLatLng(pt);
      self._touchHandled = true;
      self._disableMarkers = true; // gesture အတွင်း နောက်ထပ် vertex မဝင်စေရန်
    };
    const onTouchEnd = (domEv) => {
      if (!self._touchHandled) return;
      const remaining = domEv.touches ? domEv.touches.length : 0;
      const latlng = self._lastTouchLatLng || self._touchStartLatLng;
      self._touchStartPt = null;
      self._touchStartLatLng = null;
      // pinch / multi-touch — လက်ချောင်းတစ်ခုခု ကျန်နေလျှင် (သို့) pinch ဖြစ်ခဲ့လျှင် vertex မထည့်ပါ
      if (remaining > 0 || self._multiTouch) {
        if (remaining === 0) self._multiTouch = false;
        self._lastTouchLatLng = null;
        return;
      }
      // tap ရော drag ရော — လွှတ်လိုက်သည့် နေရာ (Magnifier crosshair — _lastTouchLatLng) တွင် vertex ထည့်သည်။
      // draw mode တွင် map dragging ကို ပိတ်ထားလို့ ဆွဲနေစဉ် မြေပုံ pan မဖြစ် — လက်ချောင်းက
      // loupe ကိုသာ ရွှေ့၍ ရည်မှန်းသည့် အမှတ်တွင် လွှတ်လိုက်ရုံဖြင့် ထောင့် ကျသည်
      // (ပထမအမှတ်အနီး လွှတ်ပါက ပုံပြီးမည်)
      if (domEv.type !== 'touchcancel' && latlng) {
        const lastPtDistance = self._calculateFinishDistance(latlng);
        if (lastPtDistance < 10 && L.Browser.touch) {
          self._finishShape();
        } else {
          self.addVertex(latlng);
          // ဖုန်း (touch) — tap တိုင်း tooltip ကို နောက်ဆုံး vertex နေရာတွင် update လုပ်ပြီး
          // ချပြီးသား နောက်ဆုံး မျဉ်းအပိုင်း (ယခင် vertex ↔ အသစ်) အကွာအဝေးကို ပြရန်
          // (PC တွင် mousemove ဖြင့် အလိုအလျောက် ပေါ်သည် — touch တွင် mousemove မရှိသောကြောင့် ကိုယ်တိုင် update)
          // မှတ်ချက်: finish ပြီးနောက် မခေါ်ရ — _finishShape → removeHooks က _markers ကို
          // ဖျက်လိုက်လို့ _getTooltipText ထဲမှာ crash ဖြစ်မည်
          self._currentLatLng = (self._markers && self._markers.length >= 2)
            ? self._markers[self._markers.length - 2].getLatLng()
            : latlng;
          if (typeof self._updateTooltip === 'function') self._updateTooltip(latlng);
        }
      }
      // touch gesture ပြီးနောက် browser က ထုတ်ပေးသော synthetic mouse events (mousemove/mousedown/
      // mouseup/click — tap နေရာနှင့် တူညီ) က tooltip ကို "0 ပေ" မဖြစ်စေရန် + vertex အပို
      // မဝင်စေရန် — 400ms အတွင်း _touchHandled/_disableMarkers ကို ဆက်ထား၍ ခုန်ကျော်သည်
      // (လက်ချောင်းအသစ် နှိပ်လျှင် onTouchStart က timer ကို ရှင်းပြီး အသစ်စတင်သည်)
      self._touchHandled = true;
      self._disableMarkers = true;
      if (self._syntheticTimer) clearTimeout(self._syntheticTimer);
      self._syntheticTimer = setTimeout(() => {
        self._touchHandled = null;
        self._disableMarkers = false;
        self._syntheticTimer = null;
      }, 400);
    };
    // ဖုန်း (touch) — လက်ချောင်းရွှေ့နေစဉ် tooltip ကို live update လုပ်ရန် (PC ၏ mousemove နှင့် တူညီ)
    // နောက်ဆုံး vertex နှင့် လက်ရှိ လက်ချောင်းနေရာအကြား အကွာအဝေးကို ပြနိုင်သည်
    const onTouchMove = (domEv) => {
      if (!self._touchHandled) return;
      // pinch (touchstart မမိဘဲ touchmove မှ ၂ ချောင်း ပေါ်လာသော ဖြစ်ရပ်) — vertex မထည့်ရန်
      if (domEv.touches && domEv.touches.length > 1) { self._multiTouch = true; return; }
      const t = domEv.touches && domEv.touches[0];
      if (!t) return;
      const pt = L.DomEvent.getMousePosition({ clientX: t.clientX, clientY: t.clientY }, map._container);
      const ll = map.containerPointToLatLng(pt);
      self._currentLatLng = ll;
      self._lastTouchLatLng = ll; // loupe ဖြင့် စိုက်ကြည့်ပြီး လွှတ်ချိန် ထောင့်နေရာ — vertex ကို ဤနေရာတွင် ထားရန်
      if (typeof self._updateTooltip === 'function') self._updateTooltip(ll);
    };
    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: true });
    container.addEventListener('touchend', onTouchEnd, { passive: true });
    container.addEventListener('touchcancel', onTouchEnd, { passive: true });
    this._touchCleanup = () => {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchEnd);
    };
  };
  proto.removeHooks = function () {
    if (this._touchCleanup) {
      this._touchCleanup();
      this._touchCleanup = null;
    }
    origRemoveHooks.call(this);
  };
})();

// ---- ဖုန်း (touch) ပေါ်တွင် polygon ထောင့် (vertex) ဆွဲရွှေ့ (drag) ရန် ----
// leaflet-draw ၏ edit mode က vertex marker များကို L.Marker.Touch (draggable) ဖြင့်
// _initMarkers တွင် ဖန်တီးသည် — သို့သော် touch က vertex ပေါ်ကျသည့်အခါ မြေပုံ container ရှိ
// အခြား touch listeners (loupe tracking စသည်) က ပထမဆုံး ဖမ်းမိ၍ map pan နှင့် ရောထွေးပြီး
// vertex drag မအလုပ်လုပ်ပါ (သိထားပြီးသား Leaflet-draw touch limitation)။
// ဤ patch က vertex marker ပေါ်တွင် touchstart ကို stopPropagation လုပ်သည် —
// marker ၏ draggable (document-level capture listener) က ဆက်အလုပ်လုပ်နေစဉ် container ရှိ
// touch tracking/loupe များ မဝင်ရောက်နိုင်တော့ပါ (ဖုန်းပေါ်တွင် ထောင့်ဆွဲရွှေ့နိုင်မည်)။
(function patchEditVertexTouch() {
  const EditV = L.Edit && L.Edit.PolyVerticesEdit;
  if (!EditV || EditV.prototype._vertexTouchPatched) return;
  const origInitMarkers = EditV.prototype._initMarkers;
  EditV.prototype._initMarkers = function () {
    origInitMarkers.call(this);
    // _initMarkers က this._markers (vertex များ) + middle markers (ဘေးအစက်များ) ကို ဖန်တီးပြီးဖြစ်သည် —
    // edit session တိုင်း အသစ်ဖန်တီး၍ (removeHooks က marker group ဖျက်) handler ထပ်မပွားပါ
    if (!this._markerGroup || !this._map) return;
    this._markerGroup.eachLayer((marker) => {
      const icon = marker && marker._icon;
      if (!icon || marker._touchDragStop) return;
      const onStart = (ev) => {
        // ⚠️ R12 (2026-12-01) — ဤနေရာသည် **module scope** (component ပြင်ပ) ဖြစ်သဖြင့်
        // component ၏ `editingRef`/`loupeFingerRef` (line ~478) ကို မမြင်နိုင် — ယခင် ကုဒ်သည်
        // `ReferenceError` ပစ်သဖြင့် ဖုန်းပေါ်တွင် ထောင့်ဆွဲရွှေ့တိုင်း error ဖြစ်ပြီး
        // အောက်က `stopPropagation()` ပါ မ ရောက်ခဲ့ပါ (vertex drag ကျိုးနေခဲ့သည်)။
        // map container ၏ touchstart listener များ (loupe / draw touch tracking / map drag)
        // မဖမ်းနိုင်ရန် — marker ရဲ့ ကိုယ်ပိုင် draggable ကသာ drag ကို ထိန်းသည်။
        // preventDefault မလုပ်ရန် (drag အတွက် marker ၏ draggable က ကိုယ်တိုင် လုပ်ပြီးသား —
        // ဤနေရာတွင် လုပ်ပါက vertex ကို နှိပ်၍ ဖျက်ခြင်း (tap-to-delete) ပါ ပိတ်မိမည်)
        if (ev && ev.stopPropagation) ev.stopPropagation();
      };
      // Leaflet ၏ DomEvent.on က touchstart ကို passive:false ဖြင့် ချိတ်ပြီးသား (4th arg က context သာ)
      L.DomEvent.on(icon, 'touchstart', onStart);
      marker._touchDragStop = onStart;
      marker._touchDragCleanup = () => {
        if (marker._touchDragStop) {
          L.DomEvent.off(icon, 'touchstart', marker._touchDragStop);
          marker._touchDragStop = null;
        }
      };
    });
    // အနာဂတ် updateMarkers (marker ပြန်ဖန်တီးချိန်) မှာ ယခင် ဖျက်ထားသော marker ၏ handler များ ကျန်မနေရန်
    if (this._markerGroup._leafletVertexTouchPatch === undefined) {
      this._markerGroup._leafletVertexTouchPatch = true;
      this._markerGroup.on('layerremove', (e) => {
        if (e.layer && typeof e.layer._touchDragCleanup === 'function') e.layer._touchDragCleanup();
      });
    }
  };
  EditV.prototype._vertexTouchPatched = true;
})();

// Leaflet ရဲ့ SVG attribute များမှာ CSS var() အလုပ်မလုပ်လို့ — theme အရောင်ကို ရလား၍ hex အဖြစ် ထည့်သုံးရန်
// (မဟုတ်လျှင် ဆွဲထားသော ခြံကွက် မမြင်ရပါ)
function brandColor() {
  // --brand (ကုမ္ပဏီ မူလအစိမ်း) ကို hex အဖြစ် ဖတ်သည် —
  // fallback မှာလဲ မူလအရောင် (#007a2d — CSS base --brand နှင့် တူ)
  const v = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();
  return v || '#107c2a';
}

// နေရာမှတ် (Point) marker — inline SVG divIcon ဖြင့် ဆောက်သည်
// (Leaflet ၏ မူရင်း default icon သည် ပြင်ပ URL လိုအပ်သဖြင့် CDN/အင်တာနက် နှေးလျှင်
//  point ချထားသော်လည်း မမြင်ရတတ်သည် — ဤ icon မှာ ပြင်ပ မလိုသဖြင့် အမြဲ မြင်ရမည်)
function pointIcon() {
  const color = brandColor();
  const svg = `<svg viewBox="0 0 30 44" width="30" height="44" xmlns="http://www.w3.org/2000/svg">
    <path d="M15 1C7.8 1 2 6.8 2 14c0 9.4 13 28.5 13 28.5S28 23.4 28 14C28 6.8 22.2 1 15 1z" fill="${color}" stroke="#ffffff" stroke-width="1.8" />
    <circle cx="15" cy="13.8" r="5" fill="#ffffff" opacity="0.95" />
    <circle cx="15" cy="13.8" r="2.6" fill="${color}" />
  </svg>`;
  return L.divIcon({
    className: 'map-point-marker',
    html: svg,
    iconSize: [30, 44],
    iconAnchor: [15, 43],
    popupAnchor: [0, -34],
  });
}

function toArea(geoJson) {
  if (!geoJson) return null;
  try {
    const a = turfArea(geoJson);
    // ခြံကွက် အနားသတ် (boundary) အရှည် — ပေ (feet) ဖြင့် ပြရန်
    const ring = geoJson.coordinates?.[0] || [];
    let perimM = 0;
    for (let i = 0; i < ring.length; i++) {
      const c1 = ring[i];
      const c2 = ring[(i + 1) % ring.length];
      perimM += L.latLng(c1[1], c1[0]).distanceTo(L.latLng(c2[1], c2[0]));
    }
    return {
      feet: perimM * 3.280839895,
      acres: a / 4046.8564224,
      sqft: a * 10.763910417,
      sqm: a,
      perches: a / 25.29285264,
    };
  } catch {
    return null;
  }
}

function geoJsonToLatLngs(gj) {
  if (!gj) return [];
  if (gj.type === 'Feature') return geoJsonToLatLngs(gj.geometry);
  if (gj.type === 'Polygon' && gj.coordinates?.[0]) {
    return gj.coordinates[0].map(([lng, lat]) => [lat, lng]);
  }
  return [];
}

// ခြံကွက်၏ အလယ်ဗဟို — turf pointOnFeature ဖြင့် အကွက်အတွင်း အမြဲရှိရန်
// (concave / ကွေးနေသော အကွက်တွင် vertices ပျမ်းမျှ centroid က အပြင်ရောက်နိုင်သည် —
//  pointOnFeature က centroid ကို စစ်ပြီး အပြင်ကျပါက မျက်နှာပြင်ပေါ် အနီးဆုံး အမှတ်ကို ပြန်ပေးသည်)
function centroidOf(latlngs) {
  if (!latlngs || latlngs.length < 3) return null;
  try {
    const ring = latlngs.map((ll) => [ll.lng, ll.lat]);
    const pt = pointOnFeature({ type: 'Polygon', coordinates: [ring] });
    const [lng, lat] = pt.geometry.coordinates;
    return [lat, lng];
  } catch {
    // fallback — ပုံမှန် centroid
    let lat = 0;
    let lng = 0;
    for (const ll of latlngs) { lat += ll.lat; lng += ll.lng; }
    return [lat / latlngs.length, lng / latlngs.length];
  }
}

// ---- နေရာရှာရန် — ကိုဩဒိနိတ် (DMS / ဒဿမ) + Plus Code ကို တိုက်ရိုက် ဖြေရှင်းနိုင်ရန် ----
// ဒီဂရီ/မိနစ်/စက္ကန့် (DMS) — ဥပမာ 16°51'20.4"N 96°09'27.0"E
function parseDmsCoords(text) {
  const re = /(\d+(?:[.,]\d+)?)\s*[°d]\s*(?:(\d+(?:[.,]\d+)?)\s*['′]\s*)?(?:(\d+(?:[.,]\d+)?)\s*["″]\s*)?([NSEWnsew])?/g;
  const vals = [];
  let m;
  while ((m = re.exec(text)) !== null && vals.length < 2) {
    const deg = parseFloat(m[1].replace(',', '.'));
    const min = m[2] ? parseFloat(m[2].replace(',', '.')) : 0;
    const sec = m[3] ? parseFloat(m[3].replace(',', '.')) : 0;
    if (!isFinite(deg)) continue;
    let v = deg + min / 60 + sec / 3600;
    if (m[4] && /[SW]/i.test(m[4])) v = -v;
    vals.push(v);
  }
  if (vals.length !== 2) return null;
  const [lat, lng] = vals;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return [lat, lng];
}

// ဒဿမ ကိုဩဒိနိတ် — ဥပမာ 16.8557, 96.1575 (သို့) 16.8557 96.1575
function parseDecimalCoords(text) {
  let m = text.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (m) {
    const lat = parseFloat(m[1]), lng = parseFloat(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return [lat, lng];
  }
  m = text.match(/^(-?\d+\.\d+)\s+(-?\d+\.\d+)$/);
  if (m) {
    const lat = parseFloat(m[1]), lng = parseFloat(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return [lat, lng];
  }
  return null;
}

const PLUS_ALPHABET = '23456789CFGHJMPQRVWX';
const PLUS_PAIR_SPANS = [20, 1, 0.05, 0.0025, 0.000125];

// Plus Code (Open Location Code) — အပြည့်အစုံ (sep ရှေ့ 8 လုံး+) သာ ကိုယ်တိုင် ဖြေရှင်းနိုင်
// (အတိုကုဒ် — ဥပမာ "V545+726 Yangon" — က နေရာအကိုးအကား လိုသောကြောင့် Nominatim သို့ ပို့မည်)
function decodePlusCode(input) {
  const raw = input.toUpperCase();
  const sep = raw.indexOf('+');
  const head = sep === -1 ? raw : raw.slice(0, sep);
  if (head.length < 8 || head.length > 15) return null;
  const code = raw.replace(/[^A-Z0-9]/g, '');
  if (code.length < 8 || code.length > 15) return null;
  let latLo = -90, latHi = 90, lngLo = -180, lngHi = 180;
  for (let i = 0; i < code.length; i++) {
    const d = PLUS_ALPHABET.indexOf(code.charAt(i));
    if (d === -1) return null;
    if (i < 10) {
      // အတွဲ (pair) — resolution 20° → 1° → 0.05° → 0.0025° → 0.000125° စီ ကျဉ်း
      const span = PLUS_PAIR_SPANS[Math.floor(i / 2)];
      if (i % 2 === 0) { latLo += d * span; latHi = latLo + span; }
      else { lngLo += d * span; lngHi = lngLo + span; }
    } else {
      // grid refinement — တစ်လုံးစီက lat (row) + lng (col) နှစ်မျိုးလုံး ကိုယ်စားပြုသည် (4×5 grid)
      const row = Math.floor(d / 4), col = d % 4;
      const latSpan = (latHi - latLo) / 5, lngSpan = (lngHi - lngLo) / 4;
      latLo += row * latSpan; latHi = latLo + latSpan;
      lngLo += col * lngSpan; lngHi = lngLo + lngSpan;
    }
  }
  const lat = (latLo + latHi) / 2, lng = (lngLo + lngHi) / 2;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null; // ပထမစာလုံး မမှန်သော ကုဒ်
  return [lat, lng];
}

// Plus Code နှင့်တူသော စာသား — ဥပမာ "V545+726 Yangon" / "849VCWC8+R9"
function looksLikePlusCode(text) {
  return /^[23456789CFGHJMPQRVWX]{2,}\+[23456789CFGHJMPQRVWX]{2,}/i.test(text.trim());
}

// ရှာဖွေရေး စာသား → ကိုဩဒိနိတ် (မရလျှင် null — ထိုအခါ နာမည်ဖြင့် ရှာမည်)
function resolveCoordsInput(text) {
  return parseDmsCoords(text) || parseDecimalCoords(text);
}

export default function MapDrawer({
  polygon,
  latlng = null,
  onChange = () => {},
  onArea = () => {},
  readOnly = false,
  height = 420,
  showToolbar = true,
  searchable = true,
  initialZoom = 14,
  initialView = null,
  onViewChange = () => {},
  locateMarker = true,
  gmapLinkInit = '',
  priceText = '',
  // မိဘ component က မြေပုံ instance ကို ရယူရန် (ဥပမာ — Grid အကွက်များ အကြိုပြရန်)။
  // မြေပုံ ဖန်တီးပြီးချိန် map · ဖျက်ချိန် null ဖြင့် ခေါ်သည်။
  onMap = null,
  // 🗺 QGIS မှ တင်ထားသည့် အကွက် (plot) layer များကို ဤမြေပုံပေါ်တွင်ပါ ကြည့်ရန်
  // (စာရင်းသွင်းစဉ် ကိုး/ကွက် နံပါတ်များ မြင်ရရန်) — ကိုယ်ပိုင် ဖိုင်များ မရှိလျှင်
  // ခလုတ် လုံးဝ မပေါ်ပါ (backward compatible · default false)
  plots = false,
}) {
  const { t, lang } = useLang();
  const mapRef = useRef(null);
  const containerRef = useRef(null);
  const drawLayerRef = useRef(null);
  const markerRef = useRef(null);
  const areaLabelRef = useRef(null);
  const drawControlRef = useRef(null);
  const fillColorRef = useRef((polygon && polygon.properties && polygon.properties.fill) || brandColor());
  const pickRef = useRef(false);
  const [fillColor, setFillColor] = useState(fillColorRef.current);
  useEffect(() => { fillColorRef.current = fillColor; }, [fillColor]);
  const polygonRef = useRef(polygon);
  const latlngRef = useRef(latlng);
  const tileRef = useRef(null);
  const satRef = useRef(null);
  const satelliteRef = useRef(false);
  const [areas, setAreas] = useState(() => toArea(polygon));
  const [satellite, setSatellite] = useState(false);
  useEffect(() => { satelliteRef.current = satellite; }, [satellite]);
  const [marker, setMarker] = useState(latlng);
  const [picking, setPicking] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const drawingRef = useRef(false);
  const editingRef = useRef(false); // edit mode (ထောင့်ဆွဲရွှေ့) ဖြစ်နေစဉ် loupe က မနှောင့်ယှက်ရန်
  // ဖုန်းပေါ်တွင် ထောင့်တိကျစွာ ထိရန် magnifier loupe (လက်ချောင်းက နေရာကို ကွယ်နေလို့)
  const loupeRef = useRef(null);
  const loupeMapRef = useRef(null);
  const loupeVisibleRef = useRef(false);
  const loupeFingerRef = useRef(false); // လက်ချောင်း အောက်ချထားစဉ် — syncLoupe က loupe view ကို မဖျက်ရန်
  const loupeLastPosRef = useRef(null); // နောက်ဆုံး ဆွဲပြီးသား လက်ချောင်းအနေအထား (container နှင့် ဆက်စပ် px)
  const [gmapLink, setGmapLink] = useState(gmapLinkInit);
  const [full, setFull] = useState(false);
  // ဧရိယာပြ ယူနစ် — dropdown မှ ရွေးသည် · ရွေးလိုက်သည်နှင့် ကျန်တန်ဖိုးများ အလိုအလျောက် ပြန်တွက်သည်
  const [areaUnit, setAreaUnit] = useState('acres');
  const { toast } = useToast();
  // onMap callback ကို ref ဖြင့် ထား — မိဘ ပြန်-render တိုင်း map effect ပြန်မလည်စေရ
  const onMapRef = useRef(onMap);
  useEffect(() => { onMapRef.current = onMap; }, [onMap]);

  useEffect(() => {
    polygonRef.current = polygon;
    setAreas(toArea(polygon));
    const saved = polygon && polygon.properties && polygon.properties.fill;
    if (saved) { setFillColor(saved); fillColorRef.current = saved; }
  }, [polygon]);
  useEffect(() => { latlngRef.current = latlng; }, [latlng]);

  // Fullscreen (မျက်နှာပြင်အပြည့်) — body scroll ပိတ် + map ကို ပြန်ချိန်ပြီး Esc ဖြင့် ပိတ်နိုင်
  useEffect(() => {
    document.body.style.overflow = full ? 'hidden' : '';
    const t = setTimeout(() => mapRef.current && mapRef.current.invalidateSize(), 60);
    const onKey = (e) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', onKey);
    return () => { clearTimeout(t); window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [full]);

  // -------- init map --------
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = createGuardedMap(containerRef.current, { zoomControl: true });
    // ယခင် view (URL zoom/lat/lng) ရှိလျှင် ထိုအတိုင်း စတင်သည် — စာရင်းကြည့်ရန် ↔ ဧရိယာတွက်ရန် ပြောင်းတိုင်း
    // မြေပုံအနေအထား မပျောက်စေရန် (ဥပမာ ရန်ကုန်ဆီ ရွှေ့ထားပြီး calc ပြောင်းလျှင် ရန်ကုန်မှာ ဆက်ရှိ)
    if (initialView && initialView.zoom >= 0 && isFinite(initialView.zoom) && isFinite(initialView.lat) && isFinite(initialView.lng)) {
      map.setView([initialView.lat, initialView.lng], initialView.zoom);
    } else {
      map.setView(DEFAULT_CENTER, initialZoom);
    }
    // မြေပုံ ရွှေ့/ချုံ့ချဲ့ပြီးတိုင်း နောက်ဆုံးအနေအထား ပြန်ပေးသည် (ပိုင်ရှင်က URL သို့ သိမ်းနိုင်ရန်)
    map.on('moveend', () => {
      const c = map.getCenter();
      onViewChange(map.getZoom(), c.lat, c.lng);
    });
    const base = createBaseLayers(map);
    tileRef.current = base.osm;
    satRef.current = base.sat;
    mapRef.current = map;
    if (typeof onMapRef.current === 'function') onMapRef.current(map);
    // map ပြန်စတင်လျှင် (readOnly/showToolbar ပြောင်းရင်) လက်ရှိ ရွေးထားသော ပုံစံကို ဆက်ထိန်း
    if (satelliteRef.current) swapBaseLayer(map, base, true);

    // ---- ဖုန်း Magnifier Loupe — edit mode တွင် vertex ဆွဲရွှေ့ချိန်သာ ပြသည် ----
    // (လက်နဲ့ ကွယ်နေသော နေရာကို အတိအကျ မြင်ပြီးမှ ထောင့်ထိရန် · ဖုန်း touch မှသာ ပေါ်သည်)
    const loupeWrap = document.createElement('div');
    loupeWrap.className = 'draw-loupe';
    // crosshair ကို pseudo-element (::before/::after — zero-size div) မသုံးဘဲ တကယ့် SVG ဖြင့် ဆွဲသည် —
    // mobile WebView/browser တချို့တွင် pseudo-element ပေါ် 50%/50% positioning က render မဖြစ်ဘဲ
    // ပျောက်တတ်သည်။ SVG က explicit size + မြင့်သော z-index ရှိ၍ အမြဲ မြင်ရမည်။
    loupeWrap.innerHTML = `
      <div class="draw-loupe-circle"></div>
      <svg class="draw-loupe-cross" width="132" height="132" viewBox="0 0 132 132" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <g stroke="#ffffff" stroke-width="2" stroke-linecap="round">
          <line x1="66" y1="46" x2="66" y2="86" />
          <line x1="46" y1="66" x2="86" y2="66" />
        </g>
        <g stroke="rgba(15,23,42,0.55)" stroke-width="0.75" stroke-linecap="round">
          <line x1="66" y1="46" x2="66" y2="86" />
          <line x1="46" y1="66" x2="86" y2="66" />
        </g>
      </svg>`;
    loupeWrap.style.display = 'none';
    map.getContainer().appendChild(loupeWrap);
    const loupeMap = L.map(loupeWrap.querySelector('.draw-loupe-circle'), {
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      touchZoom: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      inertia: false,
      tap: false,
    });
    const lb = createBaseLayers(loupeMap);
    loupeMap._osm = lb.osm;
    loupeMap._sat = lb.sat;
    if (satelliteRef.current) swapBaseLayer(loupeMap, lb, true);
    loupeMapRef.current = loupeMap;
    loupeRef.current = loupeWrap;

    // ပင်မမြေပုံ ရွှေ့/ချုံ့ချဲ့တိုင်း loupe ကို လိုက်ချိန်သည် (main zoom + 2 = ချဲ့မြှောက်)
    // — သို့သော် လက်ချောင်း အောက်ချထားစဉ် မလုပ်ရ (flicker ရှောင်): ထိုအချိန်တွင် onTouchMove က
    //   လက်ချောင်းနေရာပေါ် မှီ၍ view ကို ထိန်းပြီးဖြစ်ရာ syncLoupe က ဝင်ဖျက်လျှင် loupe အကြောင်းအရာ
    //   နေရာနှစ်ခုကြား ခုန်လှုပ်ပြီး မှိတ်တုတ်မှိတ်တုတ် ဖြစ်သည် (မြေပုံ ရွှေ့/ချုံ့ချဲ့ပြုလုပ်နေစဉ် အထူးသိသာ)
    const syncLoupe = () => {
      if (!loupeVisibleRef.current || !loupeMapRef.current) return;
      if (loupeFingerRef.current) return;
      loupeMapRef.current.setView(map.getCenter(), map.getZoom() + 2, { animate: false });
    };
    map.on('move zoom', syncLoupe);

    const hideLoupe = () => {
      loupeVisibleRef.current = false;
      loupeFingerRef.current = false;
      loupeLastPosRef.current = null;
      if (loupeRef.current) loupeRef.current.style.display = 'none';
    };
    // ဖုန်း touch — edit mode တွင် vertex ဆွဲရွှေ့နေစဉ်သာ လက်ချောင်းအပေါ်ဘက်တွင် loupe ပြ
    // touchmove တိုင်း တိုက်ရိုက် ဆွဲသည် (rAF မသုံး — rAF က background/WebView တွင်
    // throttle ဖြစ်တတ်၍ loupe က အထစ်အင့်နဲ့ ရပ်သွားတတ်သည်) · လက်ချောင်း အနည်းငယ်
    // (2px အောက်) လှုပ်ရုံဖြင့် ပြန်မဆွဲပါ — ထောင့်စိုက်ကြည့်နေစဉ်
    // loupe အကြောင်းအရာ တည်ငြိမ်နေမည် (ပြတ်ပြတ်သားသား မြင်၍ ရည်မှန်းရာ နေရာကို မှန်မှန် ထိမည်)
    const applyLoupe = (clientX, clientY) => {
      const rect = map.getContainer().getBoundingClientRect();
      const size = 132;
      let x = clientX - rect.left - size / 2;
      let y = clientY - rect.top - size - 26; // လက်ချောင်း အပေါ်ဘက်
      x = Math.max(4, Math.min(rect.width - size - 4, x));
      y = Math.max(4, Math.min(rect.height - size - 4, y));
      loupeWrap.style.left = `${x}px`;
      loupeWrap.style.top = `${y}px`;
      const wasHidden = !loupeVisibleRef.current;
      loupeWrap.style.display = 'block';
      loupeVisibleRef.current = true;
      // ပထမဆုံး ပေါ်ခါစတွင် — container အရွယ်ကို ပြန်တိုင်းပြီး (display:none ကြောင့် 0 ဖြစ်နေခဲ့) tile များ မှန်မှန် ဆွဲရန်
      if (wasHidden) loupeMap.invalidateSize();
      const p = map.mouseEventToLatLng({ clientX, clientY });
      loupeMap.setView(p, map.getZoom() + 2, { animate: false });
    };      const onTouchMove = (e) => {
      const t = e.touches && e.touches[0];
      if (!t) { hideLoupe(); return; }
      // pinch (၂ ချောင်း) — မြေပုံ ရွှေ့နေသည် — loupe မပြပါ
      if (e.touches && e.touches.length > 1) { hideLoupe(); return; }
      // loupe သည် edit mode ၏ vertex drag အတွင်းသာ — အသစ်ဆွဲနေချိန်/ပုံမှန်အခြေအနေတွင် မပြ
      // Only show the loupe while an existing polygon vertex is actively being dragged.
      // Drawing a new polygon must remain a simple tap-to-add interaction.
      if (!editingRef.current || !loupeFingerRef.current) return;
      loupeFingerRef.current = true;
      const rect = map.getContainer().getBoundingClientRect();
      const cx = t.clientX - rect.left;
      const cy = t.clientY - rect.top;
      const last = loupeLastPosRef.current;
      // လက်ချောင်း မရွေ့သေးပါက (2px အောက်) ပြန်မဆွဲ — လက်တုန်တုန်ယင်ယင်ကိုသာ စစ်ထုတ်၍
      // (7px က ကျယ်လွန်း၍ နှေးနှေး ရွေ့သည့်အခါ loupe က အထစ်အင့်နဲ့ ခုန်ကျော်ခဲ့သည်)
      if (last && loupeVisibleRef.current && Math.hypot(cx - last.x, cy - last.y) < 2) return;
      loupeLastPosRef.current = { x: cx, y: cy };
      applyLoupe(t.clientX, t.clientY);
    };
    const container = map.getContainer();
    container.addEventListener('touchstart', onTouchMove, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: true });
    container.addEventListener('touchend', hideLoupe, { passive: true });
    container.addEventListener('touchcancel', hideLoupe, { passive: true });

    const layer = L.featureGroup().addTo(map);
    drawLayerRef.current = layer;

    // draw existing polygon + marker
    const drawInitial = () => {
      const p = polygonRef.current;
      if (p) {
        const ll = geoJsonToLatLngs(p);
        if (ll.length >= 3) {
          const c = fillColorRef.current;
          const poly = L.polygon(ll, { color: c, fillColor: c, weight: 3, fillOpacity: 0.35, opacity: 1 }).addTo(layer);
          map.fitBounds(L.latLngBounds(ll), { padding: [30, 30] });
          // ခြံကွက်ကို နှိပ်လိုက်ရင် zoom ဖြစ်ပြီး ဧရိယာအသေးစိတ် popup ပေါ်ရန် (Customer View ကဲ့သို့ readOnly များတွင်သာ —
          // admin ဖောင်တွင် polygon ပြင်နေစဉ် မနှောင့်ယှက်ရန်)
          if (readOnly) {
            const areas = toArea(p);
            if (areas) {
              const html = `<div class="polygon-popup">
                <div class="pp-title">${t('မြေပုံဧရိယာ')}</div>
                <div class="pp-row"><span>${t('ပေ (Feet)')}</span><b>${fmt(areas.feet, 3)}</b></div>
                <div class="pp-row"><span>${t('ဧက (Acres)')}</span><b>${fmt(areas.acres, 3)}</b></div>
                <div class="pp-row"><span>${t('စတုရန်းပေ (Sq.Ft)')}</span><b>${fmt(areas.sqft, 0)}</b></div>
                <div class="pp-row"><span>${t('စတုရန်းမီတာ (Sq.M)')}</span><b>${fmt(areas.sqm, 0)}</b></div>
              </div>`;
              poly.bindPopup(html, { maxWidth: 260, className: 'polygon-popup-wrap' });
              poly.on('click', (e) => {
                L.DomEvent.stopPropagation(e.originalEvent);
                const b = poly.getBounds();
                // အနည်းဆုံး zoom 2 ဆင့် တိုးပြီး ခြံကွက်ကို မြင်ရအောင် ချဲ့ပြရန်
                const target = Math.max((map.getZoom() || 14) + 2, 15);
                map.flyToBounds(b, { padding: [40, 40], maxZoom: Math.min(target, 20) });
                // animation ပြီးမှ popup ဖွင့်ရန် (မသေချာသော setTimeout အစား)
                map.once('moveend', () => poly.openPopup());
              });
            }
          }
        }
      }
      const m = latlngRef.current;
      // polygon ရှိပြီး ကြည့်ရှုရန် (readOnly) မြေပုံများတွင် — point marker (pin) ကို မပြပါ —
      // polygon က နေရာအတိအကျကို ဖော်ပြပြီးသား ဖြစ်၍ pin နှင့် ထပ်နေကာ ရှုပ်ထွေးစေသည်
      // (Admin ဖောင် — ပြင်ဆင်ရန် — တွင်မူ marker ကို ဆက်ပြသည် — lat/lng နေရာမှတ်ရန်)
      if (m && !(readOnly && polygonRef.current)) {
        const marker = L.marker(m, { icon: pointIcon(), draggable: !readOnly }).addTo(layer);
        marker.on('dragend', () => {
          const ll = marker.getLatLng();
          const pos = [ll.lat, ll.lng];
          setMarker(pos);
          setGmapLink(makeGmapLink(pos));
          onChange({ ...currentData(), latlng: pos });
        });
        markerRef.current = marker;
        // Point (နေရာမှတ်) တစ်ခုတည်းသာ ရှိပြီး ခြံကွက် မဆွဲထားလျှင် — မြေပုံကို အမှတ်ဆီ ရွှေ့ပေးရန်။
        // (မဟုတ်လျှင် မြေပုံသည် မူလ ရန်ကုန်ဗဟို zoom 14 တွင် ရှိနေ၍ ဝေးသော point သည်
        //  မြေပုံအပြင်ဘက် ကျန်နေပြီး website/Admin မြေပုံများတွင် မမြင်ရပါ)
        if (!polygonRef.current) {
          map.setView(m, Math.max(initialZoom, 15));
        }
      }
    };
    drawInitial();
    updateAreaLabel();

    const syncFromLayer = () => {
      const data = currentData();
      onChange(data);
      setAreas(data.areas);
      if (data.areas) onArea(data.areas);
      updateAreaLabel();
    };
    const currentData = () => {
      const drawn = [];
      layer.eachLayer((l) => {
        if (l instanceof L.Polygon) drawn.push(l.getLatLngs()[0].map((ll) => [ll.lng, ll.lat]));
      });
      let gj = null;
      if (drawn.length) gj = { type: 'Polygon', coordinates: [drawn[0]], properties: { fill: fillColorRef.current } };
      const m = markerRef.current?.getLatLng();
      return { polygon: gj, areas: toArea(gj), latlng: m ? [m.lat, m.lng] : null };
    };

    if (!readOnly && showToolbar) {
      const drawControl = new L.Control.Draw({
        position: 'topleft',
        draw: {
          polygon: { allowIntersection: false, showArea: true, showLength: true, shapeOptions: { color: fillColorRef.current, fillColor: fillColorRef.current, weight: 3, fillOpacity: 0.35, opacity: 1 } },
          rectangle: false,
          circle: false,
          polyline: false,
          marker: false,
          circlemarker: false,
        },
        edit: { featureGroup: layer, remove: true },
      }).addTo(map);
      drawControlRef.current = drawControl;

      // နောက်ဆုံး vertex ကို ဖျက်ရန် (right-click / Undo ခလုတ် နှစ်ခုလုံး အတွက်)
      const deleteLastVertex = () => {
        const handler = getActiveDrawHandler();
        if (!handler || typeof handler.deleteLastVertex !== 'function') return false;
        handler.deleteLastVertex();
        return true;
      };
      // Right-click → နောက်ဆုံး vertex ကို ဖျက် (polygon ဆွဲနေစဉ်)
      map.on('contextmenu', (e) => {
        if (!deleteLastVertex()) return;
        L.DomEvent.preventDefault(e.originalEvent);
      });

      // ဆွဲနေစဉ်/ရပ်ပြီး — Undo ခလုတ် enable/disable အတွက်
      // မြေပုံပေါ် ဆွဲ/ပြင်လျှင် အသိပေးချက် panel ပွင့်နေပါက ပိတ်ရန် (panel က မြေပုံထိပ်ကို ဖုံးနေလို့ ဆွဲရန် အနှောင့်အယှက် ဖြစ်နေသည်)
      const closeNotiPanel = () => window.dispatchEvent(new Event('close-notifications'));
      map.on(L.Draw.Event.DRAWSTART, () => {
        drawingRef.current = true; editingRef.current = false; setDrawing(true); closeNotiPanel();
        // ဆွဲနေစဉ် (touch) — မြေပုံ pan ကို ပိတ်၍ လက်ချောင်း ဆွဲသည့်အခါ Magnifier (loupe) ကိုသာ
        // ရွှေ့ပြီး ရည်မှန်းရန် — မဟုတ်လျှင် မြေပုံပါ ရွေ့၍ loupe ကို လိုက်ချိန်ရခက်သည် (ဖုန်းပေါ်တွင်)
        if (map.dragging) map.dragging.disable();
      });
      map.on(L.Draw.Event.DRAWSTOP, () => {
        drawingRef.current = false; setDrawing(false);
        if (map.dragging) map.dragging.enable();
      });
      // edit mode (ထောင့်ဆွဲရွှေ့) — loupe/draw touch tracking များ မလုပ်ရန် မှတ်ထား
      map.on(L.Draw.Event.EDITSTART, () => { editingRef.current = true; drawingRef.current = false; setDrawing(false); closeNotiPanel(); });
      map.on(L.Draw.Event.EDITSTOP, () => { editingRef.current = false; hideLoupe(); });
      map.on(L.Draw.Event.DELETESTART, closeNotiPanel);
      // vertex တစ်ခုချင်းစီ နှိပ်/ဖျက်တိုင်း — ဆွဲနေသည့် အခြေအနေ သိရှိရန် (Undo ခလုတ် အတွက်)
      map.on(L.Draw.Event.DRAWVERTEX, () => {
        if (!drawingRef.current) { drawingRef.current = true; setDrawing(true); }
      });

      map.on(L.Draw.Event.CREATED, (e) => {
        layer.clearLayers();
        if (markerRef.current) markerRef.current.addTo(layer);
        const pos = e.layer.getLatLngs()[0].map((ll) => [ll.lng, ll.lat]);
        const c = fillColorRef.current;
        const gj = { type: 'Polygon', coordinates: [pos], properties: { fill: c } };
        e.layer.options.color = c;
        e.layer.options.fillColor = c;
        layer.addLayer(e.layer);
        polygonRef.current = gj;
        setAreas(toArea(gj));
        onChange({ polygon: gj, areas: toArea(gj), latlng: markerRef.current ? [markerRef.current.getLatLng().lat, markerRef.current.getLatLng().lng] : null });
        updateAreaLabel();
      });
      map.on(L.Draw.Event.EDITED, syncFromLayer);
      // ထောင့် (vertex) ကို ဆွဲရွှေ့ပြီးတာနဲ့ ဧရိယာ + label ကို ချက်ချင်း ပြန်တွက်ပြရန် (Save မနှိပ်ဘဲ)
      map.on(L.Draw.Event.EDITVERTEX, syncFromLayer);
      map.on(L.Draw.Event.DELETED, () => {
        polygonRef.current = null;
        const m = markerRef.current?.getLatLng();
        onChange({ polygon: null, areas: null, latlng: m ? [m.lat, m.lng] : null });
        setAreas(null);
        removeAreaLabel();
      });
    }

    // click to set location marker (when picking)
    map.on('click', (e) => {
      if (!pickRef.current) return;
      const pos = [e.latlng.lat, e.latlng.lng];
      setLocation(pos);
    });

    map.on('zoom', () => setZoomInfo(map.getZoom()));
    setZoomInfo(map.getZoom());

    return () => {
      // touch listeners ကို ဖယ်ရန် — React StrictMode (dev) သည် effect ကို ၂ ကြိမ် run လုပ်သောအခါ
      // cleanup မလုပ်ထားသော zombie listener များက ဖျက်ပြီးသား map ပေါ် loupe ဆွဲ၍
      // mouseEventToLatLng crash → loupe လုံးဝ မပေါ်ခြင်း ဖြစ်စေသည်
      container.removeEventListener('touchstart', onTouchMove);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', hideLoupe);
      container.removeEventListener('touchcancel', hideLoupe);
      loupeVisibleRef.current = false;
      loupeFingerRef.current = false;
      loupeLastPosRef.current = null;
      map.remove();
      if (loupeMapRef.current) { try { loupeMapRef.current.remove(); } catch { /* already removed */ } loupeMapRef.current = null; }
      if (loupeRef.current) { try { loupeRef.current.remove(); } catch { /* already removed */ } loupeRef.current = null; }
      if (typeof onMapRef.current === 'function') onMapRef.current(null);
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, showToolbar]);

  function setZoomInfo(z) { /* zoom shown via leaflet control only */ }

  // မြေပုံ/ဂြိုဟ်တု ပြောင်းရန် — marker နှင့် ဆွဲထားသော ပုံများ မပျက်စေဘဲ base layer သာ ပြောင်း
  function setLayer(sat) {
    const map = mapRef.current;
    if (!map) return;
    swapBaseLayer(map, { osm: tileRef.current, sat: satRef.current }, sat);
    // loupe မြေပုံ၏ layer ကိုလဲ လိုက်ပြောင်း
    if (loupeMapRef.current) swapBaseLayer(loupeMapRef.current, { osm: loupeMapRef.current._osm, sat: loupeMapRef.current._sat }, sat);
    setSatellite(sat);
  }

  function setLocation(pos) {
    if (!mapRef.current || !drawLayerRef.current) return;
    const m = markerRef.current;
    if (m) drawLayerRef.current.removeLayer(m);
    const marker = L.marker(pos, { icon: pointIcon(), draggable: !readOnly }).addTo(drawLayerRef.current);
    marker.on('dragend', () => {
      const ll = marker.getLatLng();
      const p = [ll.lat, ll.lng];
      setMarker(p);
      setGmapLink(makeGmapLink(p));
      onChange({ ...currentFromLayer(), latlng: p });
    });
    markerRef.current = marker;
    setMarker(pos);
    setGmapLink(makeGmapLink(pos));
    pickRef.current = false;
    setPicking(false);
    onChange({ ...currentFromLayer(), latlng: pos });
  }

  function currentFromLayer() {
    const layer = drawLayerRef.current;
    const drawn = [];
    layer.eachLayer((l) => { if (l instanceof L.Polygon) drawn.push(l.getLatLngs()[0].map((ll) => [ll.lng, ll.lat])); });
    const gj = drawn.length ? { type: 'Polygon', coordinates: [drawn[0]], properties: { fill: fillColorRef.current } } : null;
    return { polygon: gj, areas: toArea(gj) };
  }

  // ခြံကွက် fill အရောင် ပြောင်းရန် — ဆွဲထားပြီးသား ပုံများကိုပါ ချက်ချင်း ပြောင်းပေး
  function changeFillColor(color) {
    setFillColor(color);
    fillColorRef.current = color;
    const layer = drawLayerRef.current;
    if (layer) {
      layer.eachLayer((l) => {
        if (l instanceof L.Polygon) l.setStyle({ color, fillColor: color });
      });
    }
    // နောက်တစ်ကြိမ် ဆွဲမည့် polygon + guide မျဉ်းများ ပါ ရွေးထားသော အရောင်နှင့် လိုက်ရန်
    if (drawControlRef.current && typeof drawControlRef.current.setDrawingOptions === 'function') {
      drawControlRef.current.setDrawingOptions({ polygon: { allowIntersection: false, showArea: true, showLength: true, shapeOptions: { color, fillColor: color, weight: 3, fillOpacity: 0.35, opacity: 1 } } });
    }
    const data = currentFromLayer();
    setAreas(data.areas);
    if (data.areas) onArea(data.areas);
    const m = markerRef.current && markerRef.current.getLatLng();
    onChange({ ...data, latlng: m ? [m.lat, m.lng] : null });
  }

  // MapSearchBox (Google-Maps ပုံစံ dropdown) အတွက် resolve — ကိုဩဒိနိတ် (DMS/ဒဿမ) + Plus Code
  // (အပြည့်အစုံ) ကို Nominatim မလိုဘဲ တိုက်ရိုက် ဖြေရှင်းသည် — နာမည် ရှာလျှင် MapSearchBox က Nominatim သုံးမည်
  function resolveSearchInput(text) {
    const coords = resolveCoordsInput(text);
    if (coords) return coords;
    if (looksLikePlusCode(text)) return decodePlusCode(text);
    return null;
  }

  // Google Maps URL မှ ကိုဩဒိနိတ် (lat, lng) ထုတ်ခြင်း — @lat,lng · ?q=lat,lng · /maps/search/lat,+lng ပုံစံများ
  function extractCoords(url) {
    const m1 = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (m1) return [parseFloat(m1[1]), parseFloat(m1[2])];
    const m2 = url.match(/[?&](?:q|query|ll)=(-?\d+\.\d+),([+-]?\d+\.\d+)/);
    if (m2) return [parseFloat(m2[1]), parseFloat(m2[2])];
    const m3 = url.match(/\/maps\/search\/(-?\d+\.\d+),([+-]?\d+\.\d+)/);
    if (m3) return [parseFloat(m3[1]), parseFloat(m3[2])];
    return null;
  }

  async function applyGmapLink() {
    const link = gmapLink.trim();
    if (!link) return;
    let coords = extractCoords(link);
    // အတိုလင့် (maps.app.goo.gl …) — URL ထဲ ကိုဩဒိနိတ် မပါ · server မှ redirect ဖြေရှင်း၍ နောက်ဆုံး URL ရယူမည်
    if (!coords && /^https?:\/\//i.test(link)) {
      try {
        const res = await fetch(`/api/maps/resolve?url=${encodeURIComponent(link)}`, { credentials: 'include' });
        const j = await res.json();
        if (j.error) { toast(j.error, 'warning'); return; }
        if (j.url) coords = extractCoords(j.url);
      } catch { /* fall through — toast ပြမည် */ }
    }
    if (!coords) {
      toast('Google Maps လင့်ထဲမှာ ကိုဩဒိနိတ် ရှာမတွေ့ပါ။ ဥပမာ: https://maps.google.com/?q=16.84,96.17', 'warning');
      return;
    }
    mapRef.current.setView(coords, 17);
    setLocation(coords);
  }

  // လက်ရှိ ဆွဲနေသော draw handler ကို ရယူရန် (Undo ခလုတ် + right-click နှစ်ခုလုံး အတွက်)
  function getActiveDrawHandler() {
    const toolbar = drawControlRef.current && drawControlRef.current._toolbars && drawControlRef.current._toolbars.draw;
    const mode = toolbar && toolbar._activeMode;
    return mode && mode.handler;
  }

  function undoLastVertex() {
    const handler = getActiveDrawHandler();
    if (!handler || typeof handler.deleteLastVertex !== 'function') return;
    handler.deleteLastVertex();
  }

  function clearAll() {
    const layer = drawLayerRef.current;
    layer.clearLayers();
    markerRef.current = null;
    polygonRef.current = null;
    setAreas(null);
    setMarker(null);
    setGmapLink('');
    removeAreaLabel();
    onArea(null);
    onChange({ polygon: null, areas: null, latlng: null });
  }

  // နေရာမှတ် (point marker) သာ ဖျက် — polygon ကို မထိပါ (ရပ်ကွက်/မြို့နယ် polygon ကို ဆက်ထိန်း)
  function removeMarker() {
    const layer = drawLayerRef.current;
    if (!layer) return;
    if (markerRef.current) {
      layer.removeLayer(markerRef.current);
      markerRef.current = null;
    }
    setMarker(null);
    setGmapLink('');
    onChange({ ...currentFromLayer(), latlng: null });
  }

  // ခြံကွက်၏ အလယ်တွင် ဧက/စတုရန်းပေ label marker ဆောက်ရန် (ring နှင့် အတူ)
  // Polygon ဆွဲပြီးသွားမှသာ ပြသည် (ဆွဲနေစဉ် မပြ)
  // readOnly (ကြည့်ရှုရန်) မြေပုံများတွင် label ကို နှိပ်လို့ရသည် — နှိပ်လျှင်
  // အသေးစိတ် popup (ဧက · စတုရန်းပေ · ပတ်လည် · ထောင့် · ဈေးနှုန်း) ဖွင့်ပေးသည်
  function renderAreaLabel(ring) {
    const map = mapRef.current;
    if (!map || !ring || ring.length < 3) return null;
    const c = centroidOf(ring);
    if (!c) return null;
    const areas = toArea({ type: 'Polygon', coordinates: [ring.map((ll) => [ll.lng, ll.lat])] });
    if (!areas) return null;
    const clickable = readOnly;
    const cls = clickable ? 'polygon-area-label clickable' : 'polygon-area-label';
    const icon = L.divIcon({
      className: 'polygon-area-label-icon',
      html: `<div class="${cls}"><b>${fmt(areas.acres, 2)} ဧက</b><span>${fmt(areas.sqft, 0)} စတုရန်းပေ</span></div>`,
      iconSize: null,
    });
    const labelMarker = L.marker(c, { icon, interactive: clickable, keyboard: clickable }).addTo(map);
    if (clickable) {
      // ထောင့် (vertices) အရေအတွက် — Leaflet ring တွင် ပထမနှင့် နောက်ဆုံး အမှတ် တူနေလျှင် ထပ်တစ်ခု မရေတွက်ရန်
      const closed = ring.length > 1 && ring[0].lat === ring[ring.length - 1].lat && ring[0].lng === ring[ring.length - 1].lng;
      const vc = closed ? ring.length - 1 : ring.length;
      const html = `<div class="polygon-popup">
        <div class="pp-title">📍 ${t('မြေကွက် အချက်အလက်')}</div>
        <div class="pp-row"><span>${t('ဧက (Acres)')}</span><b>${fmt(areas.acres, 3)}</b></div>
        <div class="pp-row"><span>${t('စတုရန်းပေ (Sq.Ft)')}</span><b>${fmt(areas.sqft, 0)}</b></div>
        <div class="pp-row"><span>${t('ပတ်လည် (Perimeter)')}</span><b>${fmt(areas.feet, 0)} ${t('ပေ')}</b></div>
        <div class="pp-row"><span>${t('ထောင့် (Corners)')}</span><b>${vc}</b></div>
        ${priceText ? `<div class="pp-row pp-price"><span>${t('ဈေးနှုန်း (Price)')}</span><b>${priceText}</b></div>` : ''}
      </div>`;
      labelMarker.bindPopup(html, { maxWidth: 300, className: 'polygon-area-label-popup-wrap' });
      labelMarker.on('click', () => labelMarker.openPopup());
    }
    return labelMarker;
  }

  // ခြံကွက်၏ အလယ်တွင် ဧက/စတုရန်းပေ label ပြရန် (မြေပုံပေါ်မှာ ကိုက)
  function updateAreaLabel() {
    const layer = drawLayerRef.current;
    if (!layer) return;
    removeAreaLabel();
    let poly = null;
    layer.eachLayer((l) => { if (!poly && l instanceof L.Polygon) poly = l; });
    if (!poly) return;
    const ring = poly.getLatLngs()[0];
    areaLabelRef.current = renderAreaLabel(ring);
  }

  function removeAreaLabel() {
    if (areaLabelRef.current) {
      mapRef.current && mapRef.current.removeLayer(areaLabelRef.current);
      areaLabelRef.current = null;
    }
  }

  const fmt = (v, d = 3) => (v == null ? '0' : Number(v).toLocaleString(undefined, { maximumFractionDigits: d }));

  // လမ်းကြောင်းပြ (Navigate) — ခလုတ်နှိပ်လျှင် Google Maps directions ဖွင့်ရန် နေရာကိုဩဒိနိတ်
  // (marker (lat/lng) ရှိလျှင် ထိုနေရာ · မရှိလျှင် ခြံကွက် polygon ၏ အလယ်ဗဟို)
  const navUrl = useMemo(() => {
    if (marker && marker.length === 2) {
      return `https://www.google.com/maps/dir/?api=1&destination=${marker[0]},${marker[1]}`;
    }
    const ll = geoJsonToLatLngs(polygon);
    const c = centroidOf(ll);
    if (c) return `https://www.google.com/maps/dir/?api=1&destination=${c[0]},${c[1]}`;
    return null;
  }, [marker, polygon]);

  return (
    <div>
      {showToolbar && (
        <div className="map-toolbar">
          {!readOnly && (
            <button
              type="button"
              className={`btn btn-sm ${picking ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => { pickRef.current = !pickRef.current; setPicking(!picking); }}
            >
              <IconPin /> {picking ? t('နေရာရွေးနေသည်… မြေပုံပေါ်နှိပ်ပါ') : t('မြေပုံပေါ်နေရာရွေးရန်')}
            </button>
          )}
          <button
            type="button"
            className={`btn btn-sm ${drawing ? 'btn-outline' : 'btn-ghost'}`}
            disabled={!drawing}
            title={drawing ? t('နောက်ဆုံး အမှတ်ကို ဖျက်မည်') : t('ခြံကွက်ဆွဲနေစဉ် သုံးနိုင်သည်')}
            onClick={undoLastVertex}
          >
            <IconUndo /> နောက်ဆုံးအမှတ် ဖျက်
          </button>
          <button type="button" className="btn btn-sm btn-outline" onClick={clearAll}>
            <IconTrash16 /> ရှင်းမည်
          </button>
          {!readOnly && (
            <label className="fill-picker">
              <span>{t('ခြံကွက်အရောင်')}</span>
              <input type="color" value={fillColor} onChange={(e) => changeFillColor(e.target.value)} />
            </label>
          )}
          {!readOnly && (
            <a className="btn btn-sm btn-outline" target="_blank" rel="noreferrer"
               href={marker ? `https://www.google.com/maps?q=${marker[0]},${marker[1]}` : 'https://www.google.com/maps'}>
              <IconLink /> Google Maps တွင်ဖွင့်ရန်
            </a>
          )}
          <div className="spacer" />
        </div>
      )}

      {/* map-street class ကို Leaflet container ပေါ်တွင် မတင်ရ — React re-render တိုင်း className ကို
          ပြန်ရေး၍ leaflet-container class ဖျက်ပစ်ပြီး tile များ အနံ 0 (မျဉ်းဖြူ) ဖြစ်သွားသည်။
          wrapper (.map-box) ပေါ်တွင်သာ တင်ရမည် */}
      <div className={`map-box${full ? ' full' : ''}${satellite ? '' : ' map-street'}`} style={{ height: full ? undefined : height }}>
        <div ref={containerRef} style={{ height: '100%', width: '100%' }} />
        {/* Google-Maps ပုံစံ မြေပုံပေါ် dropdown search — toolbar ထဲက ရိုးရိုး input အစား
            (searchable=false — readOnly/ကြည့်ရှုရန် မြေပုံများတွင် မပြ · ရလဒ်ရွေးလျှင် setLocation ဖြင့် point marker ချ) */}
        {searchable && (
          <MapSearchBox
            mapRef={mapRef}
            resolve={resolveSearchInput}
            onPick={({ lat, lng }) => setLocation([lat, lng])}
          />
        )}
        <MapLayerToggle satellite={satellite} onChange={setLayer} />
        {/* ညာဘက်အောက်ထောင့် ထိန်းချုပ်ခလုတ်များ — တစ်တန်းတည်း (နယ်နိမိတ် အရောင် အညွှန်း ဖွင့်လျှင်
            အထက်ရှိ အကွက် ခလုတ်များကို တွန်း၍ မထပ်စေရ — ၂၀၂၆-၁၀-၀၇) */}
        <div className="map-corner-stack">
          <MapBoundaryToggle mapRef={mapRef} />
          {/* QGIS မှ သွင်းထားသည့် အကွက် (plot) — ကြည့်ရှုရန် အလွှာ (popup/click မပါ) */}
          {plots && <PlotsLayer mapRef={mapRef} interactive={false} />}
        </div>
        <LocateButton
          onLocate={(lat, lng) => {
            const map = mapRef.current;
            if (!map) return;
            map.setView([lat, lng], 16);
            addLocateDot(map, lat, lng); // နေရာရကြောင်း blue dot ခေတ္တခဏ ပြသည်
            // ဖောင်တွင် နေရာရွေးနိုင်သည့် အခြေအနေဖြစ်လျှင် လက်ရှိနေရာကို marker အဖြစ် ချပေးသည်
            // (locateMarker=false — မြေပုံ calc mode ကဲ့သို့ — မြေပုံရွှေ့ + blue dot သာ၊ permanent marker မချ)
            if (!readOnly && locateMarker) setLocation([lat, lng]);
          }}
        />
        <button
          type="button"
          className={`map-full-btn${full ? ' on' : ''}`}
          onClick={() => setFull((f) => !f)}
          title={full ? t('မြေပုံအပြည့် ပိတ်ရန် (Esc)') : t('မျက်နှာပြင်အပြည့် ကြည့်ရန်')}
          aria-label={full ? t('မြေပုံအပြည့် ပိတ်ရန်') : t('မျက်နှာပြင်အပြည့် ကြည့်ရန်')}
        >
          {full ? <IconShrink /> : <IconExpand />}
        </button>
        {/* Google Maps လမ်းကြောင်းပြ (Navigate) — ကြည့်ရှုရန် (readOnly) မြေပုံပေါ်တွင်သာ ·
            နှိပ်လျှင် Google Maps (app/web) မှ ထိုနေရာသို့ turn-by-turn navigation ဖွင့်ပေးသည်
            — marker (lat/lng) မရှိလျှင် polygon အလယ်ဗဟိုမှ ခေါ်သည် (navUrl — အပေါ်က useMemo) */}
        {readOnly && navUrl && (
          <a
            className="map-nav-btn"
            href={navUrl}
            target="_blank"
            rel="noreferrer"
            // 🌐 ၃ ဘာသာလုံး dictionary မှ — 'en ? A : B' ခွဲထားလျှင် 中文 တွင် မြန်မာစာ ကျန်သည်
            title={t('လမ်းကြောင်းပြ (Navigate)')}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 11l19-9-9 19-2-8-8-2z" />
            </svg>
            <span>{t('လမ်းကြောင်းပြ')}</span>
          </a>
        )}
      </div>

      <div className="row" style={{ gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
        {areas && (
          <div className="area-readout">
            <div className="ar-head">
              <span className="ar-title">🗺️ {t('မြေပုံဧရိယာ')}</span>
              <div className="ar-head-right">
                <label className="ar-unit">
                  <span className="ar-unit-label">{t('ယူနစ်')}</span>
                  <select value={areaUnit} onChange={(e) => setAreaUnit(e.target.value)} aria-label={t('ယူနစ်')}>
                    <option value="acres">🌱 {t('ဧက (Acres)')}</option>
                    <option value="sqft">📐 {t('စတုရန်းပေ (Sq.Ft)')}</option>
                    <option value="sqm">📊 {t('စတုရန်းမီတာ (Sq.M)')}</option>
                    <option value="perches">⛰️ {t('ပါချာ (Perches)')}</option>
                  </select>
                </label>
                {navUrl && (
                  <a className="ar-nav" href={navUrl} target="_blank" rel="noreferrer" title={t('လမ်းကြောင်းပြ (Navigate)')}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 11l19-9-9 19-2-8-8-2z" />
                    </svg>
                    {t('လမ်းကြောင်းပြ (Navigate)')}
                  </a>
                )}
              </div>
            </div>
            <div className="ar-grid">
              {/* ရွေးထားသော ယူနစ် — primary (brand highlight) · ကျန် ယူနစ်များ အလိုအလျောက် ပြောင်းပြ */}
              <div className="ar ar-primary">
                <span className="k">{areaUnit === 'acres' ? '🌱' : areaUnit === 'sqft' ? '📐' : areaUnit === 'sqm' ? '📊' : '⛰️'} {t(areaUnit === 'acres' ? 'ဧက (Acres)' : areaUnit === 'sqft' ? 'စတုရန်းပေ (Sq.Ft)' : areaUnit === 'sqm' ? 'စတုရန်းမီတာ (Sq.M)' : 'ပါချာ (Perches)')}</span>
                <span className="v">{fmt(areas[areaUnit], areaUnit === 'sqft' || areaUnit === 'sqm' ? 0 : 3)}</span>
              </div>
              {areaUnit !== 'sqft' && <div className="ar"><span className="k">📐 {t('စတုရန်းပေ (Sq.Ft)')}</span><span className="v">{fmt(areas.sqft, 0)}</span></div>}
              {areaUnit !== 'sqm' && <div className="ar"><span className="k">📊 {t('စတုရန်းမီတာ (Sq.M)')}</span><span className="v">{fmt(areas.sqm, 0)}</span></div>}
              {areaUnit !== 'acres' && <div className="ar"><span className="k">🌱 {t('ဧက (Acres)')}</span><span className="v">{fmt(areas.acres)}</span></div>}
              {areaUnit !== 'perches' && <div className="ar"><span className="k">⛰️ {t('ပါချာ (Perches)')}</span><span className="v">{fmt(areas.perches)}</span></div>}
              <div className="ar"><span className="k">📏 {t('ပေ (Feet)')}</span><span className="v">{fmt(areas.feet)}</span></div>
            </div>
          </div>
        )}
        {marker && !readOnly && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <span className="mono text-sm" style={{ alignSelf: 'center' }}>{marker[0].toFixed(6)}, {marker[1].toFixed(6)}</span>
            <a className="btn btn-sm btn-outline" target="_blank" rel="noreferrer"
               href={`https://www.google.com/maps?q=${marker[0]},${marker[1]}`}>
              <IconPin /> Google Maps
            </a>
            <button type="button" className="btn btn-sm btn-danger" onClick={removeMarker} title={t('နေရာမှတ် (marker) ဖျက်ရန်')}>
              <IconTrash16 /> {t('marker ဖျက်ရန်')}
            </button>
          </div>
        )}
      </div>

      {!readOnly && (
        <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
          <span className="text-sm muted">{t('Google Maps လင့်မှ နေရာထည့်ရန်:')}</span>
          <input
            className="input input-sm flex-1" style={{ minWidth: 220 }}
            placeholder="https://www.google.com/maps/place/.../@16.84,96.17,17z"
            value={gmapLink}
            onChange={(e) => setGmapLink(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && applyGmapLink()}
          />
          <button type="button" className="btn btn-sm btn-outline" onClick={applyGmapLink}>{t('ချိတ်ဆက်မည်')}</button>
        </div>
      )}
    </div>
  );
}

function IconUndo() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 010 11H11" />
    </svg>
  );
}

function IconTrash16() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6" />
    </svg>
  );
}

export function makeGmapLink(pos) {
  return pos ? `https://www.google.com/maps?q=${pos[0]},${pos[1]}` : '';
}
