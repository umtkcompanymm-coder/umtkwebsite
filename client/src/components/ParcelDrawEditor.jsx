import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet-draw';
import { api } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import {
  MAX_PARCELS,
  nearestWithin,
  nextAutoLotFrom,
  renumberParcels,
  toApiParcels,
} from '../lib/parcelDraw.js';
import { parseParcelCsv } from '../lib/parcelCsv.js';

// ============================================================
//  ✍️ ParcelDrawEditor — ကွက်တစ်ကွက်ချင်း ကိုယ့်ဘာသာ ဆွဲ/ရွှေ့/ညှိ၍ နံပါတ် ထည့်သည်
//
//  အလုပ်လုပ်ပုံ — leaflet-draw ၏ **L.Draw.Polygon handler ကို တိုက်ရိုက် သုံးသည်**
//  (MapDrawer ကဲ့သို့ toolbar icon မဟုတ်ဘဲ အောက်ဘက် panel ခလုတ်များဖြင့် ထိန်းသည် —
//   တစ်မြေပုံလုံး toolbar နှစ်ခု မရောစေရန်)။ ဆွဲပြီးတိုင်း parcel စာရင်းထဲ ထည့်၍
//  နံပါတ် (Plot_No) ကို input ဖြင့် တည်းဖြတ်သည် · ရွှေ့/ထောင့်ညှိလည်း ရသည်။
//  သိမ်းလျှင် POST /api/plots/manual — QGIS layer တူတူ (plot_layers ဇယား) ဖြစ်သွား၍
//  "အကွက်" ခလုတ် · ချိန်ညှိရန် ဇယားတွင် ချက်ချင်း ပေါ်လာသည်။
//
//  🚀 2026-11-11 — အမြန် ဆွဲခြင်း (အသုံးပြုသူ တောင်းဆိုချက်):
//   ① snapping — ရှိပြီးသား ကွက်၏ ထောင့်နှင့် 12px အတွင်း ဆိုလျှင် အလိုအလျောက် ကပ်
//      (mouse ရွှေ့စဉ် ကောင်းကင် အပြာစက်ဝိုင်းဖြင့် ပြ) — lib/parcelDraw.nearestWithin
//   ② နံပါတ် အလိုအလျောက် တိုး — ရှိပြီးသား ဂဏန်း၏ နောက်တစ်လုံး (773 → 774 · nextAutoLotFrom)
//   ③ CSV တင် (lib/parcelCsv) — WKT/GeoJSON polygon ပါလျှင် ကွက် အစုလိုက် ထည့် ·
//      lot/ward စာရင်းသက်သက် ဆိုလျှင် "နံပါတ် တန်းစီ" အဖြစ် ဆွဲသည့်အတိုင်း အစဉ်လိုက် ဖြည့်
//   ④ အစုလိုက် ပြင်ဆင်မှု — ရွေးထားသည့် အကွက်များကို နံပါတ် ပြန်စဉ် · Ward သတ်မှတ် · ဖျက်
//  ⚠️ snapping သည် leaflet-draw ၏ `_addVertex` ကို ခြုံ၍ (wrap) လုပ်သည် — ထို method
//     မရှိလျှင် တိတ်တဆိတ် ကျော်သည် (ကွက် ဆွဲခြင်း မပျက် · snapping သာ မ လုပ်)။
// ============================================================

const STYLE = { color: '#c2410c', weight: 1.5, fillColor: '#f97316', fillOpacity: 0.25, opacity: 1 };
const STYLE_ACTIVE = { ...STYLE, fillOpacity: 0.4, weight: 2.5 };
/** 📌 snapping အကွာအဝေး (pixel) */
const SNAP_PX = 12;

export default function ParcelDrawEditor({ map }) {
  const { t } = useLang();
  const [parcels, setParcels] = useState([]); // { id, lot, ward, ring: [[lat,lng]…] }
  const [drawing, setDrawing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null); // { kind, text }
  const [name, setName] = useState('');
  const [ward, setWard] = useState('');
  const [snapOn, setSnapOn] = useState(true);
  const [snapped, setSnapped] = useState(false);
  const [queue, setQueue] = useState([]); // CSV မှ ကွက်နံပါတ် တန်းစီ ({ lot, ward })
  const [csvInfo, setCsvInfo] = useState(null);
  const [sel, setSel] = useState([]); // ရွေးထားသော parcel id
  const [bulkStart, setBulkStart] = useState('1');

  const groupRef = useRef(null); // L.FeatureGroup — parcel polygons
  const handlerRef = useRef(null); // L.Draw.Polygon
  const idRef = useRef(1);
  const parcelsRef = useRef(parcels);
  const drawingRef = useRef(false);
  const snapOnRef = useRef(snapOn);
  const snappedRef = useRef(false);
  const queueRef = useRef([]);

  useEffect(() => { parcelsRef.current = parcels; }, [parcels]);
  useEffect(() => { drawingRef.current = drawing; }, [drawing]);
  useEffect(() => { snapOnRef.current = snapOn; }, [snapOn]);

  const setSnappedSafe = useCallback((v) => {
    if (snappedRef.current !== v) { snappedRef.current = v; setSnapped(v); }
  }, []);

  /** 🚀 နောက်ကွက်၏ နံပါတ် — CSV တန်းစီ ရှိလျှင် ထိုမှ · မရှိလျှင် အလိုအလျောက် တိုး */
  const takeNextNumber = useCallback(() => {
    const q = queueRef.current;
    if (q.length) {
      const [first, ...rest] = q;
      queueRef.current = rest;
      setQueue(rest);
      return { lot: String(first.lot || '').trim(), ward: String(first.ward || '').trim() };
    }
    return { lot: nextAutoLotFrom(parcelsRef.current), ward: '' };
  }, []);

  /** parcel state → Leaflet polygon (popup နှင့် တွဲ) — CSV မှ ထည့်သည့်အခါ သုံးသည် */
  const attachParcel = useCallback((parcel) => {
    const group = groupRef.current;
    if (!group) return null;
    let layer = null;
    try { layer = L.polygon(parcel.ring.map(([lat, lng]) => [lat, lng]), STYLE); } catch { return null; }
    layer.__parcelId = parcel.id;
    layer.bindPopup(numberPopupHtml(parcel.lot), { className: 'parcel-number-popup', closeButton: false, maxWidth: 220 });
    layer.on('popupopen', () => bindNumberInputs(layer, parcel, ({ lot }) => {
      setParcels((prev) => prev.map((p) => (p.id === parcel.id ? { ...p, lot } : p)));
    }));
    group.addLayer(layer);
    return layer;
  }, []);

  // ---- မြေပုံ setup — feature group + draw handler + snapping (map instance တစ်ခုအတွက် တစ်ကြိမ်) ----
  useEffect(() => {
    if (!map) return undefined;
    const group = new L.FeatureGroup().addTo(map);
    groupRef.current = group;
    const handler = new L.Draw.Polygon(map, {
      allowIntersection: true, // ကွက်များ ထိခိုက်နိုင်သည် (လမ်းကြား ကွက် ဆက်ဆွဲနိုင်ရန်)
      showArea: true,
      showLength: true,
      shapeOptions: STYLE,
      repeatMode: true, // 🚀 ဆွဲပြီးတိုင်း ရပ်မသွား — ဆက်ဆွဲနိုင် (အမြန် ဆွဲရန်)
    });
    handlerRef.current = handler;

    // 📌 snapping အမှတ်ပြ စက်ဝိုင်း
    const snapLayer = L.layerGroup().addTo(map);
    const snapDot = L.circleMarker([0, 0], {
      radius: 6, color: '#0369a1', weight: 2, fillColor: '#38bdf8', fillOpacity: 0.9, interactive: false,
    });
    let snapShown = false;
    const hideSnap = () => {
      if (snapShown) { try { snapLayer.removeLayer(snapDot); } catch { /* already */ } snapShown = false; }
      setSnappedSafe(false);
    };
    const snapPoints = () => {
      const pts = [];
      group.eachLayer((l) => {
        const lls = l.getLatLngs?.();
        if (!Array.isArray(lls) || !lls.length) return;
        const ring = Array.isArray(lls[0]) ? lls[0] : lls;
        for (const ll of ring) if (ll && typeof ll.lat === 'number') pts.push(ll);
      });
      for (const m of handler._markers || []) {
        const ll = m?.getLatLng?.();
        if (ll) pts.push(ll);
      }
      return pts;
    };
    const findSnap = (latlng) => {
      if (!snapOnRef.current || !latlng) return null;
      const pt = map.latLngToContainerPoint(latlng);
      const cands = snapPoints().map((ll) => ({ latLng: ll, p: map.latLngToContainerPoint(ll) }));
      return nearestWithin({ x: pt.x, y: pt.y }, cands, SNAP_PX);
    };
    const onSnapMove = (e) => {
      if (!drawingRef.current) { hideSnap(); return; }
      const target = findSnap(e.latlng);
      if (!target) { hideSnap(); return; }
      snapDot.setLatLng(target);
      if (!snapShown) { snapDot.addTo(snapLayer); snapShown = true; }
      setSnappedSafe(true);
    };
    map.on('mousemove', onSnapMove);
    map.on('mouseout', hideSnap);

    // click အမှတ် ထည့်သည့်အခါ အလိုအလျောက် ကပ်ရန် — leaflet-draw ၏ vertex hook ကို ခြုံသည်
    if (typeof handler._addVertex === 'function') {
      const orig = handler._addVertex;
      handler._addVertex = function (latlng, ...rest) {
        const target = findSnap(latlng);
        return orig.call(this, target || latlng, ...rest);
      };
    }

    const onCreated = (e) => {
      hideSnap();
      const ring = (e.layer.getLatLngs()[0] || []).map((ll) => [ll.lat, ll.lng]);
      const next = takeNextNumber();
      const parcel = { id: idRef.current++, lot: next.lot, ward: next.ward, ring };
      // ဖျက်/နံပါတ်ပြင်/ရွှေ့ညှိ လုပ်တိုင်း layer ကို ဤ id ဖြင့် ပြန်ချိတ်သည်
      e.layer.__parcelId = parcel.id;
      e.layer.setStyle(STYLE_ACTIVE);
      e.layer.bindPopup(numberPopupHtml(parcel.lot), { className: 'parcel-number-popup', closeButton: false, maxWidth: 220 });
      e.layer.on('popupopen', () => bindNumberInputs(e.layer, parcel, ({ lot }) => {
        setParcels((prev) => prev.map((p) => (p.id === parcel.id ? { ...p, lot } : p)));
      }));
      group.addLayer(e.layer);
      setParcels((prev) => (prev.some((p) => p.id === parcel.id) ? prev : [...prev, parcel]));
    };
    map.on(L.Draw.Event.CREATED, onCreated);

    // ရွှေ့/ထောင့်ညှိပြီးတိုင်း — ring ပြန်ဖတ် ( parcel အမှတ်အသား `__parcelId` ဖြင့် ချိတ်)
    const syncFromLayers = () => {
      const group2 = groupRef.current;
      if (!group2) return;
      setParcels((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        const seen = new Set();
        const next = [];
        group2.eachLayer((l) => {
          const pid = l.__parcelId;
          if (!pid || seen.has(pid)) return;
          seen.add(pid);
          const ring = (l.getLatLngs()[0] || []).map((ll) => [ll.lat, ll.lng]);
          const old = byId.get(pid);
          next.push(old ? { ...old, ring } : { id: pid, lot: '', ward: '', ring });
        });
        return next;
      });
    };
    map.on(L.Draw.Event.EDITED, syncFromLayers);
    map.on(L.Draw.Event.EDITVERTEX, syncFromLayers);
    map.on(L.Draw.Event.DELETED, () => {
      // leaflet-draw delete သုံး၍ ဖျက်လျှင် — parcel စာရင်းမှလည်း ဖျက်
      const group2 = groupRef.current;
      if (!group2) return;
      const alive = new Set(group2.getLayers().map((l) => l.__parcelId).filter(Boolean));
      setParcels((prev) => prev.filter((p) => alive.has(p.id)));
    });

    return () => {
      map.off('mousemove', onSnapMove);
      map.off('mouseout', hideSnap);
      map.off(L.Draw.Event.CREATED, onCreated);
      map.off(L.Draw.Event.EDITED, syncFromLayers);
      map.off(L.Draw.Event.EDITVERTEX, syncFromLayers);
      map.off(L.Draw.Event.DELETED);
      if (drawingRef.current) { try { handler.disable(); } catch { /* already off */ } }
      try { map.removeLayer(snapLayer); } catch { /* already removed */ }
      try { map.removeLayer(group); } catch { /* already removed */ }
      groupRef.current = null;
      handlerRef.current = null;
    };
  }, [map, setSnappedSafe, takeNextNumber]);

  /** ဆွဲခြင်း စ/ရပ် — panel ခလုတ်မှ */
  const toggleDraw = () => {
    const handler = handlerRef.current;
    if (!handler) return;
    if (drawing) { handler.disable(); setDrawing(false); }
    else { handler.enable(); setDrawing(true); }
  };
  useEffect(() => () => { if (drawingRef.current) { try { handlerRef.current?.disable(); } catch { /* map removed */ } } }, []);

  /** ကွက်တစ်ကွက် ဖျက် (စာရင်းမှ ×) */
  const removeParcel = (id) => {
    const group = groupRef.current;
    const layer = group?.getLayers().find((l) => l.__parcelId === id);
    if (layer && map) { try { group.removeLayer(layer); } catch { /* already */ } }
    setParcels((prev) => prev.filter((p) => p.id !== id));
    setSel((prev) => prev.filter((x) => x !== id));
  };

  /** နံပါတ် ပြင် (စာရင်း input) — layer popup ထဲ တန်း ပြန်ဖြည့် */
  const rename = (id, lot) => {
    setParcels((prev) => prev.map((p) => (p.id === id ? { ...p, lot } : p)));
    const layer = groupRef.current?.getLayers().find((l) => l.__parcelId === id);
    const input = layer?.getPopup()?.getElement()?.querySelector('input');
    if (input && input.value !== lot) input.value = lot;
  };

  /** edit mode — အကွက်အားလုံး ထောင့်ဆွဲရွှေ့နိုင်ရန် ဖွင့်/ပိတ် */
  const tempIdRef = useRef(1000);
  const nextTempId = () => tempIdRef.current++;
  const toggleEdit = () => {
    const group = groupRef.current;
    if (!map || !group) return;
    if (group.editing) { try { group.editing.disable(); } catch { /* already */ } group.editing = null; setEditing(false); return; }
    for (const l of group.getLayers()) {
      if (l.__parcelId == null) l.__parcelId = nextTempId();
    }
    group.editing = new L.EditToolbar.Edit(map, { featureGroup: group, selectedPathOptions: { maintainColor: true } });
    group.editing.enable();
    setEditing(true);
  };

  // ---- 🚀 အစုလိုက် ပြင်ဆင်မှု ----
  const toggleSel = (id) => setSel((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const toggleAll = () => setSel((prev) => (prev.length === parcels.length ? [] : parcels.map((p) => p.id)));

  /** layer popup input များကို အသစ် နံပါတ်နှင့် ညှိ */
  const syncLotInputs = (byId) => {
    groupRef.current?.eachLayer((l) => {
      const v = byId.get(l.__parcelId);
      if (v == null) return;
      const input = l.getPopup()?.getElement()?.querySelector('input');
      if (input) input.value = v;
    });
  };

  const applyRenumber = () => {
    const next = renumberParcels(parcelsRef.current, bulkStart, sel);
    parcelsRef.current = next;
    setParcels(next);
    syncLotInputs(new Map(next.map((p) => [p.id, p.lot])));
    setMsg({ kind: 'ok', text: `${t('နံပါတ် ပြန်စဉ်ပြီး')} — ${sel.length || next.length}` });
  };

  const applyWard = () => {
    const v = String(ward || '').trim();
    if (!v) return;
    const ids = new Set(sel.map(Number));
    const next = parcelsRef.current.map((p) => (!ids.size || ids.has(Number(p.id)) ? { ...p, ward: v } : p));
    parcelsRef.current = next;
    setParcels(next);
    setMsg({ kind: 'ok', text: `${t('Ward သတ်မှတ်ပြီး')} — ${v}` });
  };

  const deleteSelected = () => {
    if (!sel.length) return;
    const ids = new Set(sel.map(Number));
    const group = groupRef.current;
    if (group) {
      for (const l of [...group.getLayers()]) if (ids.has(Number(l.__parcelId))) group.removeLayer(l);
    }
    const next = parcelsRef.current.filter((p) => !ids.has(Number(p.id)));
    parcelsRef.current = next;
    setParcels(next);
    setSel([]);
  };

  /** 📥 CSV တင် — polygon ပါလျှင် အစုလိုက် ထည့် · နံပါတ် စာရင်းသက်သက် ဆိုလျှင် တန်းစီ */
  const importCsv = async (file) => {
    if (!file) return;
    setMsg(null);
    setCsvInfo(null);
    try {
      const text = await file.text();
      const res = parseParcelCsv(text, { maxParcels: MAX_PARCELS });
      const notes = [];
      if (res.parcels.length) {
        const room = Math.max(0, MAX_PARCELS - parcelsRef.current.length);
        const added = [];
        for (const p of res.parcels.slice(0, room)) {
          const parcel = { id: idRef.current++, lot: p.lot || '', ward: p.ward || '', ring: p.ring };
          if (attachParcel(parcel)) added.push(parcel);
        }
        if (added.length) {
          const next = [...parcelsRef.current, ...added];
          parcelsRef.current = next;
          setParcels(next);
          notes.push(`${t('ကွက်')} ${added.length} ${t('ထည့်ပြီး')}`);
        }
        if (res.parcels.length > added.length) notes.push(t('အကွက် အများဆုံး ပြည့်နေသည်'));
      }
      if (res.queue.length) {
        queueRef.current = [...queueRef.current, ...res.queue];
        setQueue(queueRef.current);
        notes.push(`${t('နံပါတ် တန်းစီ')} ${queueRef.current.length}`);
      }
      setCsvInfo({ rows: res.rows, errors: res.errors.slice(0, 3) });
      if (!notes.length) setMsg({ kind: 'err', text: res.errors[0] || t('CSV ထဲ ကွက် မ တွေ့ပါ') });
      else setMsg({ kind: 'ok', text: notes.join(' · ') });
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    }
  };

  const clearQueue = () => { queueRef.current = []; setQueue([]); };

  /** နံပါတ် ထပ်နေမှု (server က ငြင်းမည် — မတိုင်မီ သတိပေး) */
  const dupLots = useMemo(() => {
    const seen = new Set();
    const dup = new Set();
    for (const p of parcels) {
      const k = String(p.lot || '').trim().toLowerCase();
      if (!k) continue;
      if (seen.has(k)) dup.add(String(p.lot).trim());
      else seen.add(k);
    }
    return [...dup];
  }, [parcels]);

  /** သိမ်း — POST /api/plots/manual (dry မလို — မြေပုံပေါ် မြင်နေပြီးဖြစ်သဖြင့်) */
  const save = async () => {
    const list = parcelsRef.current;
    if (!list.length) return;
    setSaving(true);
    setMsg(null);
    try {
      const body = {
        parcels: toApiParcels(list, ward),
        name: name.trim() || undefined,
        ward: ward.trim() || undefined,
      };
      const res = await api.post('/api/plots/manual', body);
      setMsg({ kind: 'ok', text: `${t('သိမ်းပြီး')} — ${res.set?.label || ''} (${res.set?.count ?? 0})` });
      // မြေပုံပေါ် "အကွက်" layer ကို ချက်ချင်း ပြန်ဆွဲရန် (၆၀ စက္ကန့် poll မစောင့်ရ)
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('plots:refresh'));
      clearLocal();
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    } finally {
      setSaving(false);
    }
  };

  const clearLocal = () => {
    const group = groupRef.current;
    if (group?.editing) { try { group.editing.disable(); } catch { /* already */ } group.editing = null; }
    setEditing(false);
    if (group) { try { group.clearLayers(); } catch { /* already */ } }
    if (drawing) { try { handlerRef.current?.disable(); } catch { /* already */ } setDrawing(false); }
    setParcels([]);
    setSel([]);
    setMsg(null);
  };

  if (!map) {
    return (
      <div className="card card-pad" style={{ marginTop: 16 }}>
        <div className="card-title">{t('ကွက်တစ်ကွက်ချင်း ဆွဲရန်')}</div>
        <p className="text-sm muted mb-0">{t('အထက်ရှိ မြေပုံတွင် ဘောင်တစ်ခု ဆွဲပါ — ပြီးလျှင် ဤနေရာတွင် အကွက်များ ခွဲနိုင်သည်')}</p>
      </div>
    );
  }

  return (
    <div className="card card-pad" style={{ marginTop: 16 }}>
      <div className="card-title">{t('ကွက်တစ်ကွက်ချင်း ဆွဲရန်')}</div>
      <p className="text-sm muted">
        {t('မြေပုံပေါ်တွင် အကွက်တစ်ကွက်ချင်းစီ ကိုယ့်ဘာသာ ဆွဲ၍ နံပါတ် ထည့်သည် — ရွှေ့/ထောင့်ညှိလည်း ရသည်။ သိမ်းလျှင် QGIS layer တူတူ အဖြစ် သိမ်းသည်။')}
      </p>

      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <button type="button" className={`btn btn-sm ${drawing ? 'btn-primary' : 'btn-outline'}`} onClick={toggleDraw}>
          {drawing ? t('ဆွဲနေသည်… ရပ်ရန် နှိပ်ပါ') : t('အကွက် ဆွဲရန် စတင်')}
        </button>
        <button type="button" className={`btn btn-sm ${editing ? 'btn-primary' : 'btn-outline'}`} onClick={toggleEdit} disabled={!parcels.length}>
          {editing ? t('ညှိနေသည်… ပိတ်ရန် နှိပ်ပါ') : t('ရွှေ့/ထောင့်ညှိရန်')}
        </button>
        <label className="text-sm" title={t('ရှိပြီးသား ကွက်၏ ထောင့်နှင့် ၁၂px အတွင်း ဆိုလျှင် အလိုအလျောက် ကပ်သည်')}>
          <input type="checkbox" checked={snapOn} onChange={(e) => setSnapOn(e.target.checked)} style={{ marginRight: 4 }} />
          📌 {t('ကပ်မှု (snap)')}
          {snapOn && snapped && <span className="text-xs" style={{ color: '#0284c7', marginLeft: 4 }}>●</span>}
        </label>
        <button type="button" className="btn btn-sm btn-outline" onClick={clearLocal} disabled={!parcels.length && !msg}>
          {t('ရှင်းမည်')}
        </button>
        <label className="text-sm">{t('Layer နာမည်')}
          <input className="input" type="text" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="manual-plots" style={{ width: 150, marginLeft: 6 }} />
        </label>
        <label className="text-sm">{t('ရပ်ကွက်/ကျေးရွာ (Ward)')}
          <input className="input" type="text" maxLength={40} value={ward} onChange={(e) => setWard(e.target.value)} style={{ width: 150, marginLeft: 6 }} />
        </label>
        <div className="spacer" />
        <button type="button" className="btn btn-primary" onClick={save} disabled={!parcels.length || saving || dupLots.length > 0}>
          {saving ? t('သိမ်းနေသည်…') : `${t('သိမ်းမည်')} (${parcels.length})`}
        </button>
      </div>

      {/* 📥 CSV + နံပါတ် တန်းစီ */}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <label className="btn btn-sm btn-outline" style={{ cursor: 'pointer', margin: 0 }}>
          📥 {t('CSV တင်')}
          <input
            type="file"
            accept=".csv,text/csv"
            style={{ display: 'none' }}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; importCsv(f); }}
          />
        </label>
        <span className="text-xs muted">{t('ကော်လံ')}: lot · ward · wkt (သို့) geojson</span>
        {queue.length > 0 && (
          <>
            <span className="text-xs">🔢 {t('နံပါတ် တန်းစီ')}: <b>{queue.length}</b> · {t('နောက်')} «{queue[0].lot}»</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearQueue}>{t('တန်းစီ ရှင်း')}</button>
          </>
        )}
        {csvInfo && <span className="text-xs muted">{t('လိုင်း')} {csvInfo.rows}</span>}
      </div>

      {/* 🚀 အစုလိုက် ပြင်ဆင်မှု */}
      {parcels.length > 0 && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={toggleAll}>
            {sel.length === parcels.length ? t('ရွေးမှု ရှင်း') : t('အားလုံး ရွေး')}
          </button>
          <span className="text-xs muted">{t('ရွေးထားသည်')}: {sel.length}</span>
          <label className="text-sm">{t('စမည့် နံပါတ်')}
            <input className="input" type="text" value={bulkStart} onChange={(e) => setBulkStart(e.target.value)} style={{ width: 70, marginLeft: 6 }} />
          </label>
          <button type="button" className="btn btn-sm btn-outline" onClick={applyRenumber}>
            🔢 {sel.length ? t('ရွေးထားသများ') : t('အားလုံး')} {t('ပြန်စဉ်')}
          </button>
          <button type="button" className="btn btn-sm btn-outline" onClick={applyWard} disabled={!ward.trim()}>
            🏷 {sel.length ? t('ရွေးထားသများ') : t('အားလုံး')} Ward
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline"
            onClick={deleteSelected}
            disabled={!sel.length}
            style={{ color: 'var(--danger, #dc2626)' }}
          >
            ✕ {t('ရွေးထားသများ ဖျက်')}
          </button>
        </div>
      )}

      {/* ကွက် စာရင်း — နံပါတ် တည်းဖြတ်ရန် */}
      {parcels.length > 0 && (
        <div className="parcel-list" style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', marginBottom: 10 }}>
          {parcels.map((p, i) => (
            <div key={p.id} className="row-between" style={{ gap: 8, padding: '4px 0', borderBottom: i < parcels.length - 1 ? '1px solid var(--border)' : 'none' }}>
              <input type="checkbox" checked={sel.includes(p.id)} onChange={() => toggleSel(p.id)} aria-label={t('ရွေးမည်')} />
              <span className="text-xs muted" style={{ width: 26 }}>#{i + 1}</span>
              <input
                className="input"
                style={{ width: 120 }}
                value={p.lot}
                maxLength={40}
                placeholder={t('အကွက်အမှတ်')}
                onChange={(e) => rename(p.id, e.target.value)}
              />
              {p.ward ? <span className="text-xs muted">{p.ward}</span> : null}
              <span className="text-xs muted" style={{ flex: 1, textAlign: 'right' }}>
                {p.ring.length} {t('အမှတ် အရေအတွက်')}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeParcel(p.id)} title={t('ဖျက်မည်')}>✕</button>
            </div>
          ))}
        </div>
      )}

      {dupLots.length > 0 && (
        <div className="text-sm" role="alert" style={{ color: 'var(--danger, #dc2626)', marginBottom: 6 }}>
          ⚠️ {t('နံပါတ် ထပ်နေသည်')}: {dupLots.slice(0, 8).join(', ')} — {t('ပြင်ပြီးမှ သိမ်းပါ')}
        </div>
      )}
      {csvInfo?.errors?.length > 0 && (
        <div className="text-xs" role="status" style={{ color: 'var(--danger, #dc2626)', marginBottom: 6 }}>
          {csvInfo.errors.map((e, i) => <div key={i}>⚠️ {e}</div>)}
        </div>
      )}

      {msg && (
        <div
          className="text-sm"
          role={msg.kind === 'ok' ? 'status' : 'alert'}
          style={{ marginTop: 4, color: msg.kind === 'ok' ? 'var(--brand-600)' : 'var(--danger, #dc2626)' }}
        >
          {msg.kind === 'ok' ? '✅ ' : '⚠️ '}{msg.text}
        </div>
      )}
      {parcels.length >= MAX_PARCELS && (
        <div className="text-sm" style={{ color: 'var(--danger, #dc2626)' }}>⚠️ {t('အကွက် အများဆုံး ၅၀၀၀ သာ ဆွဲနိုင်သည်')}</div>
      )}
    </div>
  );
}

// ---- popup (ဆွဲပြီးသား အကွက်ပေါ် နံပါတ် ရိုက်ရန်) ----
function numberPopupHtml(lot) {
  return `
    <div style="font:13px/1.4 sans-serif; min-width:170px">
      <label style="display:block; margin-bottom:4px">အကွက်အမှတ်
        <input type="text" value="${String(lot || '').replace(/"/g, '&quot;')}"
          style="width:100%; margin-top:2px; padding:4px 6px; border:1px solid #cbd5e1; border-radius:6px" />
      </label>
      <button type="button" data-ok style="width:100%; padding:4px 0; border:none; border-radius:6px; background:#107c2a; color:#fff; cursor:pointer">OK</button>
    </div>`;
}

/** popup input/button → state (ဆွဲသည့်ကွက် · CSV ကွက် နှစ်မျိုးလုံးတွင် ချိတ်သည်) */
function bindNumberInputs(layer, parcel, onChange) {
  const el = layer.getPopup()?.getElement();
  if (!el) return;
  const input = el.querySelector('input');
  const ok = el.querySelector('[data-ok]');
  if (input) {
    const apply = () => onChange({ lot: input.value });
    input.addEventListener('input', apply);
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); layer.closePopup(); } });
  }
  if (ok) ok.addEventListener('click', () => layer.closePopup());
}
