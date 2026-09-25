import L from 'leaflet';

// မြန်မာနိုင်ငံ နယ်နိမိတ် (south-west, north-east) — မြေပုံကို မြန်မာတစ်နိုင်ငံတည်း အာရုံထားရန်။
// maxBounds က မြန်မာပြည်ပြင်သို့ pan မရအောင် ချုပ်ပြီး · minZoom (6) က ဒေသတစ်ခုလုံး
// (ထိုင်း/တရုတ်/ဗီယက်နမ် စသည်) မြင်ရသည့် continental view သို့ အဝေးကြီး ချုံ့မရအောင် ကာကွယ်သည် —
// zoom 6 တွင် မြန်မာတစ်နိုင်ငံလုံး + အိမ်နီးချင်းနိုင်ငံ နယ်စပ်ဝန်းကျင်ကို အနည်းငယ် မြင်ရသည် (base tile က ၎င်းတို့ကို အမြဲ ပါထားသော်လည်း)။
export const MYANMAR_BOUNDS = [[9.5, 92.0], [28.5, 101.5]];
export const MYANMAR_MIN_ZOOM = 6;

// Street မြေပုံ providers — တစ်ခုခု (ဥပမာ OpenStreetMap tile server) မကျလျှင်
// အလိုအလျောက် နောက် provider သို့ ပြောင်းသည်။
// Standard OSM (အဖြူမြေ · pale green သစ်တော · အနီ/လိမ္မော် လမ်းမကြီးများ · မြန်မာစာ နေရာအမည်) ကို
// ဦးစားပေး သုံးသည်။
//
// ⚠️ Zoom limit နှင့် ပတ်သက်၍ အရေးကြီးသည့် အချက် — မြန်မာနိုင်ငံအတွက် **true z20 tiles ရှိသော
// key-မလို provider မရှိပါ** (2026-09 စမ်းသပ်ချက်): OSM standard က z19 အထိသာ (z20 → 404) ·
// CARTO basemap (`*.basemaps.cartocdn.com`) သည် API key မဖြစ်မနေ လိုအပ်လာပြီ — key မပါလျှင် HTTP 200 ဖြင့်
// "API KEY REQUIRED" watermark ရိုက်ထားသော tile ပြန်သည် (2026-09-25 တွင် တကယ် စမ်းတွေ့ — ထို့ကြောင့်
// CARTO ကို လုံးဝ မသုံးတော့ပါ · keyless OSM mirror များသာ) ·
// Esri World_Street/Topo/Imagery တို့က z20 မှာ HTTP 200 ပြန်သော်လည်း content က
// "Map data not yet available" placeholder (မြန်မာနိုင်ငံအတွက် z19 တွင် ပင် placeholder)။
// ထို့ကြောင့် မြေပုံကို zoom **20** အထိ ခွင့်ပြုထားသော်လည်း tile layer များကို
// `maxNativeZoom: 19` ထားသည် — z20 ရောက်လျှင် Leaflet က z19 tile ကို ဆွဲပြီး ချဲ့ပြသည်
// (native zoom ထက် ကျော်သည့်အခါ စံနည်းလမ်း — blank/placeholder မပြဘဲ ပိုကြီးသော မြင်ကွင်း)။
const STREET_PROVIDERS = [
  {
    name: 'osm',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    // maxZoom 20 = map က z20 အထိ zoom လုပ်နိုင် · maxNativeZoom 19 = z19 tile ကိုသာ ဆွဲပြီး z20 တွင် ချဲ့ပြ
    options: { maxZoom: 20, maxNativeZoom: 19, attribution: '&copy; OpenStreetMap contributors' },
  },
  {
    // keyless OSM mirror (ဂျာမနီ) — watermark/CAPTCHA မရှိ · z17+ အထိ tile အစစ် ရသည် (စမ်းပြီး)
    name: 'osm-de',
    url: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
    options: { maxZoom: 20, maxNativeZoom: 19, attribution: '&copy; OpenStreetMap contributors' },
  },
  {
    // keyless OSM mirror (ဂျပန်) — တတိယ အဆင့် fallback (စမ်းပြီး — z17 tile 200)
    name: 'osm-jp',
    url: 'https://tile.openstreetmap.jp/{z}/{x}/{y}.png',
    options: { maxZoom: 20, maxNativeZoom: 19, attribution: '&copy; OpenStreetMap contributors' },
  },
];

// ⛔ (ဖျက်ပြီး) createNoLabelsTile / NOLABELS_TILE — အကွက် layer ဖွင့်ထားချိန် base ကို CARTO
// Voyager **no-labels** ဖြင့် အစားထိုးသည့် fix သည် ယခု အလုပ်မလုပ်တော့ပါ: CARTO သည် basemap
// များအတွက် API key မဖြစ်မနေ လိုအပ်လာပြီး key မပါလျှင် HTTP 200 + "API KEY REQUIRED"
// watermark tile ပြန်သဖြင့် မြေပုံတစ်ခုလုံး watermark ဖြစ်သွားသည် (2026-09-25)။
// ✅ ယခု မူဝါဒ (သုံးစွဲသူ ဆုံးဖြတ်ချက်) — base ကို **လုံးဝ မလဲလှယ်တော့ပါ**; OSM အတိုင်း ဆက်သုံးသည်။
// OSM tile ထဲ ပါသော အိမ်/အကွက် နံပါတ်များကို QGIS အကွက် fill (အနည်းငယ် ဖောက်ထွင်းမြင်နိုင်သော
// အရောင်) က လွှမ်းထားသဖြင့် လက်တွေ့တွင် အတော်အသင့် ဖျော့နေသည် — provider အပိုမလိုတော့ပါ။

const SAT_PROVIDERS = [
  {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    // Esri World_Imagery သည် မြန်မာနိုင်ငံအတွက် z19 အထိသာ true tile ရှိသည် (z20 → placeholder) —
    // map က z20 အထိ zoom လုပ်နိုင်ရန် maxZoom 20 + native tile ကို z19 တွင် ချဲ့ပြရန် maxNativeZoom 19
    options: { maxZoom: 20, maxNativeZoom: 19, attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics' },
  },
];

// ဖုန်း (touch) မှာ မြေပုံကို နဲနဲရွေ့ပြီး လက်လွှတ်လိုက်တာနဲ့ browser က click event ထုတ်ပြီး
// popup တွေ ချက်ချင်း ပျောက်တတ်သည် — Leaflet ၏ closePopupOnClick (မူလ default) က ထို
// click ကို စစ်မကြည့်ဘဲ popup ပိတ်သည်။ ဒါကြောင့် closePopupOnClick ကို ပိတ်ပြီး —
// (၁) drag ပြီးစဉ် (600ms) အတွင်းလာသော click နှင့်
// (၂) marker tap ဖြင့် popup ဖွင့်ပြီး (500ms) အတွင်းလာသော click (ဖုန်းပေါ်တွင်
//     tap ပြီးနောက် browser က ထပ်ပို့သော ghost/synthetic click သည် မြေပုံပေါ်ကျပြီး
//     popup ကို ချက်ချင်း ပြန်ပိတ်တတ်သည်) ကို ကျော်လွှားကာ
// စစ်မှန်သော tap/click (ဘာမှ မရွေ့ဘဲ နှိပ်မှု) တွင်သာ popup ပိတ်စေသည်။
// marker က popup ဖွင့်တိုင်း map._popupOpenedAt ကို update လုပ်ပေးရန် (SiteMap/MapPage တွင်)
export function createGuardedMap(container, options = {}) {
  // မြန်မာတစ်နိုင်ငံတည်း အာရုံထားရန် — မြေပုံအားလုံး (SiteMap/MapPage/MapDrawer) တွင်
  // maxBounds + minZoom ကို default ထား (လိုအပ်လျှင် options ဖြင့် override နိုင်သည်)
  const map = L.map(container, {
    ...options,
    // 🖱 Wheel zoom — default တွင် ပိတ်ထားသည် (သာမန် scroll က စာမျက်နှာ scroll ဖြစ်ရန်)၊ ဒါပေမယ့်
    // မြေပုံကို **နှိပ်/တည်**လိုက်ချိန်မှ ဖွင့်ပေးသည် (အောက်တွင် setWheelZoom ကို ကြည့်ပါ)။
    // အကြောင်းရင်း — ဒက်စတော့/တပ်ပ်တွင် လူအများစုက wheel (သို့) trackpad ဖြင့် ချဲ့တတ်သဖြင့်
    // လုံးဝပိတ်ထားလျှင် "မြေပုံ ချဲ့လို့မရ" ဟု ထင်ကြသည် (2026-09-25 ညည်းညူမှု)။
    scrollWheelZoom: false,
    closePopupOnClick: false,
    maxBounds: options.maxBounds !== undefined ? options.maxBounds : MYANMAR_BOUNDS,
    maxBoundsViscosity: options.maxBoundsViscosity !== undefined ? options.maxBoundsViscosity : 1.0,
    minZoom: options.minZoom !== undefined ? options.minZoom : MYANMAR_MIN_ZOOM,
    // map ကိုယ်တိုင် zoom 20 အထိ ခွင့်ပြု (layer များက maxNativeZoom 19 ဖြင့် tile ဆွဲပြီး
    // z20 တွင် ချဲ့ပြသည်) — option ဖြင့် override လိုလျှင် ရသည်
    maxZoom: options.maxZoom !== undefined ? options.maxZoom : 20,
  });
  // 🖱 မြေပုံကို နှိပ်/တည်လိုက်လျှင် wheel zoom ကို ဖွင့် — pointer မြေပုံမှ ထွက်သွားလျှင် ပြန်ပိတ်။
  // (embedded map စံနည်းလမ်း) ဤနည်းဖြင့် — မြေပုံပေါ် ဖြတ်ဆွဲသွားရုံဖြင့် စာမျက်နှာ scroll ကို
  // မြေပုံက မကိုင်ယူတော့ပါ၊ ဒါပေမယ့် မြေပုံကို နှိပ်ပြီးနောက် wheel ဖြင့် ချဲ့/ချုံ့ လို့ရသည်
  // (လူအများစု "နှိပ်ပြီး scroll" လုပ်တတ်သဖြင့် ဖုံးကွယ်ထားသလို မဖြစ်)။
  let wheelZoomOn = false;
  const setWheelZoom = (on) => {
    if (on === wheelZoomOn) return;
    wheelZoomOn = on;
    try {
      if (on) map.scrollWheelZoom.enable();
      else map.scrollWheelZoom.disable();
    } catch { /* map ဖျက်ပြီးသား — မလုပ်တော့ */ }
  };
  const wheelContainer = map.getContainer();
  const onPointerDown = () => setWheelZoom(true);
  const onPointerLeave = () => setWheelZoom(false);
  wheelContainer.addEventListener('pointerdown', onPointerDown);
  wheelContainer.addEventListener('pointerleave', onPointerLeave);
  map.on('remove', () => {
    wheelContainer.removeEventListener('pointerdown', onPointerDown);
    wheelContainer.removeEventListener('pointerleave', onPointerLeave);
  });

  // Ctrl/⌘ + Scroll — modifier key ကိုင်ပြီး scroll လုပ်လျှင်လည်း zoom (cursor နေရာကို ဗဟိုပြု)။
  // မြေပုံ မနှိပ်ရသေးလျှင်လည်း အလုပ်လုပ်သည် (တစ်ခုတည်းသော "ချက်ချင်း ချဲ့နည်း" — သာမန် scroll
  // က စာမျက်နှာ scroll သာ ဖြစ်သည်)။
  const ctrlWheelZoom = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    // မြေပုံကို နှိပ်ထားပြီး (Leaflet ၏ ကိုယ်ပိုင် wheel handler ဖွင့်ထားပြီး) ဖြစ်လျှင် ထို handler က
    // ctrl+wheel ကို ကိုင်ပြီးသား — ဤနေရာတွင် ထပ်လုပ်လျှင် ချဲ့တာ နှစ်ဆ ဖြစ်မည် (ထို့ကြောင့် ချန်)
    if (wheelZoomOn) { e.preventDefault(); return; }
    e.preventDefault(); // browser ၏ page zoom (Ctrl+wheel) မဖြစ်စေရန်
    // map အနေအထား မပြည့်စုံချိန် (pane position မရှိသေး — container ဝှက်/အရွယ်မရှိ သို့မဟုတ်
    // map အသစ်ဖန်တီးနေ/ဖျက်နေချိန်) မှာ zoom မလုပ်ဘဲ ရပ်ထားသည် — error မတက်စေရန်
    if (!map._mapPane || !map._mapPane._leaflet_pos || typeof map.getZoom !== 'function') return;
    const zoomFrom = map.getZoom();
    const zoomTo = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), zoomFrom + (e.deltaY < 0 ? 1 : -1)));
    if (zoomTo === zoomFrom) return; // min/max ရောက်နေလျှင် နောက်ထပ် ပြန်ညှိစရာ မလို
    try {
      const pt = L.DomEvent.getMousePosition(e, map.getContainer());
      // ⚠️ cursor အောက်ရှိ နေရာကို map ၏ ဗဟိုဆီ ရွှေ့လိုက်ရုံ (setView(geoUnderCursor)) နဲ့ မရ —
      // ထိုသို့ဆိုလျှင် zoom ၏ ဗဟို (pivot) သည် map center တွင် ရှိနေပြီး cursor ထားသော နေရာ
      // သည် ဗဟိုသို့ ပြေးရောက်ကာ zoom ပြီးတိုင်း မြေပုံ ရွေ့နေသကဲ့သို့ ထင်ရသည် (zoom လိုချင်သော
      // နေရာကို ညွှန်ပြီး ချဲ့တိုင်း တခြားနေရာ ရောက်သွားရခြင်း)။
      // မှန်ကန်သော နည်း — cursor အောက်ရှိ နေရာ (geo) ကို cursor နေရာ (pt) တွင် မြဲစေရန် —
      // zoom အသစ်တွင် geo ကို pt ၌ ပြန်ကျစေမည့် map center ကို တိုက်ရိုက် တွက်သည်:
      //   containerPointToLatLng(pt) = unproject(project(center, zoom) + pt − size/2, zoom)
      //   ⇒ center = unproject(project(geo, zoomTo) − (pt − size/2), zoomTo)
      const geo = map.containerPointToLatLng(pt); // zoom မလုပ်မီ cursor အောက်ရှိ နေရာ
      const half = map.getSize().divideBy(2);
      const center = map.unproject(map.project(geo, zoomTo).subtract(pt.subtract(half)), zoomTo);
      // Leaflet က zoom ကို minZoom/maxZoom အတွင်း ကိုယ်တိုင် clamp လုပ်သည်
      // animate:true — wheel နှိပ်တိုင်း မြေပုံ ချက်ချင်း ခုန် (အဟောင်း tile များ ရုတ်တရက် ပျောက် →
      // မှိတ်သလို ထင်ရ) မည့်အစား ယခင်အဆင့် tile ပေါ်မှ ချောမွေ့စွာ ချဲ့သည် (wheel မြန်စွာ
      // လှည့်လျှင်လည်း Leaflet က ယခင် animation ကို ဖျက်၍ နောက်ဆုံးအနေအထားမှ ဆက်သည် —
      // queue မပွား) — zoom လိုချင်သော နေရာ ရောက်ရန် ပိုလွယ်သည်
      map.setView(center, zoomTo, { animate: true });
    } catch (err) {
      // cursor ဗဟိုပြု မရလျှင် — မြေပုံဗဟိုတွင်ပဲ zoom စမ်းသည် (နောက်ဆုံး safeguard)
      try {
        map.setZoom(zoomTo, { animate: false });
      } catch (err2) {
        /* map မအဆင်သင့် — ဤ event ကို ကျော်လိုက်သည် */
      }
    }
  };
  wheelContainer.addEventListener('wheel', ctrlWheelZoom, { passive: false });
  map.on('remove', () => wheelContainer.removeEventListener('wheel', ctrlWheelZoom));
  let dragJustEnded = false;
  let moveJustEnded = false;
  let popupJustOpened = false;
  map._popupOpenedAt = 0;
  map._lastMove = 0;
  // popup ဘယ်နည်းနဲ့ ဖွင့်ဖွင့် (marker handler ကနေပဲ ဖြစ်စေ · polygon/programmatic ကနေ ဖြစ်စေ)
  // — ဖွင့်ပြီး 2000ms အတွင်း လာသော click က popup ကို မပိတ်စေရန် (safety net — SiteMap/MapPage
  // ရဲ့ marker handler တွေကလည်း map._popupOpenedAt ကို update လုပ်သည်)
  map.on('popupopen', () => {
    map._popupOpenedAt = Date.now();
    popupJustOpened = true;
    setTimeout(() => { popupJustOpened = false; }, 2000);
  });
  map.on('dragstart', () => { dragJustEnded = true; });
  map.on('dragend', () => { setTimeout(() => { dragJustEnded = false; }, 2000); });
  map.on('movestart', () => { map._lastMove = Date.now(); });
  // ဖုန်း/ထိတွေ့မျက်နှာပြင် (touch laptop အပါအဝင်) တွင် မြေပုံ ရွေ့ပြီး (ပထမဆုံး tap တွင် popup ၏
  // autoPan ရွေ့ပြီးနောက် · pan/drag ပြီးနောက် inertia ဆက်ရွေ့ပြီးနောက် · zoom ပြီးနောက်)
  // browser က နောက်ကျပြီး ghost click ပို့တတ်သည်။ ထို ghost click သည် ရွေ့ပြီး ရပ်ချိန်
  // (moveend) နောက် ချက်ချင်း ရောက်လာသောကြောင့် — moveend မှ စပြီး 2000ms အတွင်း လာသော
  // click ကို လျစ်လျူရှုသည် (inertia ဘယ်လောက်ကြာကြာ အကျုံးဝင်သည်)။
  map.on('moveend', () => {
    moveJustEnded = true;
    setTimeout(() => { moveJustEnded = false; }, 2000);
  });
  map.on('click', (e) => {
    // popup ကိုယ်တိုင် (bubble/× /link) ထဲ နှိပ်တာ — Leaflet က click propagation ရပ်ထားသော်လည်း
    // browser/version အလိုက် ပေါက်ကြားနိုင်သည် — popup ထဲက click က popup ကို မပိတ်စေရန်
    if (e.originalEvent && e.originalEvent.target && e.originalEvent.target.closest && e.originalEvent.target.closest('.leaflet-popup')) return;
    // ဤလေးမျိုးထဲမှ တစ်ခုခုနှင့် နီးစပ်သော click က popup ကို မပိတ်စေရန်:
    // (၁) drag ပြီးစဉ် 2000ms · (၂) popup ဖွင့်ပြီး 2000ms (autoPan ရွေ့ပြီးမှ နောက်ကျရောက်သော
    //     ghost click ကိုပါ အကျုံးဝင်စေရန်) · (၃) မြေပုံ ရွေ့စပြီး 2000ms · (၄) ရွေ့ပြီး ရပ်ချိန်
    //     (moveend) မှ 2000ms — ရွေ့/ချုံ့ချဲ့/ဆွဲပြီးနောက် browser က ပို့သော ghost click က
    //     popup ကို ချက်ချင်း ပြန်မပိတ်စေရန်။
    const justOpened = Date.now() - (map._popupOpenedAt || 0) < 2000;
    const movedRecently = Date.now() - (map._lastMove || 0) < 2000;
    if (!dragJustEnded && !popupJustOpened && !justOpened && !movedRecently && !moveJustEnded) map.closePopup();
  });
  return map;
}

// base layer သတ်မှတ်ချက် — MapDrawer / MapPage / SiteMap အကုန် ဤတစ်နေရာတည်းက သုံးသည်
export function createBaseLayers(map) {
  // osm ကို layerGroup ဖြင့် ထားသည် — fallback ပြောင်းတိုင်း group ထဲက tile layer သာ အစားထိုးလို့
  // ပြင်ပအသုံးပြုသူများ (tileRef, swapBaseLayer) ရဲ့ reference မပြောင်းတော့ပါ
  const street = L.layerGroup().addTo(map);

  let currentTile = null;
  let idx = 0;
  let errs = 0;
  let timer = null;

  const makeTile = (i) => L.tileLayer(STREET_PROVIDERS[i].url, STREET_PROVIDERS[i].options);

  const resetErrors = () => { errs = 0; clearTimeout(timer); };

  const activate = (i) => {
    if (currentTile) { currentTile.off('tileerror'); currentTile.off('tileload'); }
    idx = i;
    const prev = currentTile;
    currentTile = makeTile(i);
    currentTile.on('tileerror', onTileError);
    currentTile.on('tileload', resetErrors);
    // ပထမဆုံး layer အသစ်ကို ထည့်ပြီးမှ ဟောင်းကို ဖယ်သည် — provider ပြောင်းချိန်တွင်
    // မြေပုံပေါ်ရှိ tile များ ခဏ ဗလာ (blink) မဖြစ်စေရန် (အဟောင်း tile များက
    // အသစ် မကျရောက်မချင်း ဆက်မြင်နေရသည်)
    street.addLayer(currentTile);
    if (prev) street.removeLayer(prev);
  };

  // tile တစ်ခု အောင်မြင်စွာ ကျရောက်သည်နှင့် error counter ပြန်သုည — zoom ချိန်တွင် tile အသစ်
  // အများအပြား တစ်ပြိုင်နက် ဒေါင်းရသောကြောင့် network ခေတ္တရှုတ်ချဖြစ်လျှင် error ၁-၂ ခု
  // ပေါ်တတ်သည် — ထို့ကြောင့် provider ပြောင်းရန် ဆုံးဖြတ်ချက်ကို error များ စုနေပြီး
  // မည်သည့် tile မျှ မအောင်မြင်သည့် အခြေအနေ (ဆာဗာ လုံးဝ ရပ်သွားခြင်းကဲ့သို့) မှသာ ချသည်
  const onTileError = () => {
    errs += 1;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (errs >= 5 && idx < STREET_PROVIDERS.length - 1) {
        errs = 0;
        activate(idx + 1);
      } else {
        errs = 0; // transient — လက်ရှိ provider ပေါ်တွင် ဆက်နေသည်
      }
    }, 1500);
  };

  activate(0); // OSM — ဦးစားပေး · မကျလျှင် OSM-DE → OSM-JP (keyless mirror နှစ်ခု) သို့ အလိုအလျောက် ပြောင်း
  const sat = L.tileLayer(SAT_PROVIDERS[0].url, SAT_PROVIDERS[0].options);

  return { osm: street, sat, _streetCount: STREET_PROVIDERS.length };
}

// မြေပုံ/ဂြိုဟ်တု ပြောင်း — marker နှင့် ဆွဲထားသော ပုံများ (base layer မဟုတ်သော) မထိခိုက်
export function swapBaseLayer(map, base, toSat) {
  if (!map) return;
  const street = base?.osm;
  const sat = base?.sat;
  if (toSat && street && map.hasLayer(street)) {
    map.removeLayer(street);
    if (sat && !map.hasLayer(sat)) map.addLayer(sat);
  } else if (!toSat && sat && map.hasLayer(sat)) {
    map.removeLayer(sat);
    if (street && !map.hasLayer(street)) map.addLayer(street);
  }
}
