import L from 'leaflet';

// မြန်မာနိုင်ငံ နယ်နိမိတ် (south-west, north-east) — မြေပုံကို မြန်မာတစ်နိုင်ငံတည်း အာရုံထားရန်။
// maxBounds က မြန်မာပြည်ပြင်သို့ pan မရအောင် ချုပ်ပြီး · minZoom (7) က ဒေသတစ်ခုလုံး (ထိုင်း/တရုတ်/ဗီယက်နမ် စသည်)
// မြင်ရသည့် continental view သို့ ဇုမ်းချုံ့မရအောင် ကာကွယ်သည် — zoom 7 တွင် မြန်မာတစ်နိုင်ငံလုံး မျက်နှာပြင် နီးပါး ပြည့်လို့
// အိမ်နီးချင်းနိုင်ငံ နယ်စပ်များကို အနားစွန်းတွင်သာ အနည်းငယ် မြင်ရသည် (base tile က ၎င်းတို့ကို အမြဲ ပါထားသော်လည်း)။
export const MYANMAR_BOUNDS = [[9.5, 92.0], [28.5, 101.5]];
export const MYANMAR_MIN_ZOOM = 7;

// Street မြေပုံ providers — တစ်ခုခု (ဥပမာ OpenStreetMap tile server) မကျလျှင်
// အလိုအလျောက် နောက် provider သို့ ပြောင်းသည်။
// Standard OSM (အဖြူမြေ · pale green သစ်တော · အနီ/လိမ္မော် လမ်းမကြီးများ · မြန်မာစာ နေရာအမည်) ကို
// ဦးစားပေး သုံးသည် — CARTO (OSM ကို အခြေခံသည်) ကို fallback အဖြစ် ထားသည်။
const STREET_PROVIDERS = [
  {
    name: 'osm',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' },
  },
  {
    name: 'carto-voyager',
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    options: { maxZoom: 20, subdomains: 'abcd', attribution: '&copy; OpenStreetMap contributors &copy; CARTO' },
  },
  {
    name: 'osm-de',
    url: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
    options: { maxZoom: 20, attribution: '&copy; OpenStreetMap contributors' },
  },
];

const SAT_PROVIDERS = [
  {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: { maxZoom: 19, attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics' },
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
    // သာမန် wheel scroll က စာမျက်နှာ scroll ဖြစ်စေရန် scrollWheelZoom ကို ပိတ်ထားသည် —
    // zoom လိုလျှင် Ctrl/⌘ + Scroll (အောက်တွင် ကိုယ်တိုင် handler ချိတ်ထားသည်) သို့မဟုတ် +/- ခလုတ်
    scrollWheelZoom: false,
    closePopupOnClick: false,
    maxBounds: options.maxBounds !== undefined ? options.maxBounds : MYANMAR_BOUNDS,
    maxBoundsViscosity: options.maxBoundsViscosity !== undefined ? options.maxBoundsViscosity : 1.0,
    minZoom: options.minZoom !== undefined ? options.minZoom : MYANMAR_MIN_ZOOM,
  });
  // Ctrl/⌘ + Scroll — modifier key ကိုင်ပြီး scroll လုပ်မှသာ map zoom (cursor နေရာကို ဗဟိုပြု)
  // သာမန် scroll က map ကို မထိ — စာမျက်နှာ scroll သာ (scrollWheelZoom: false နှင့် တွဲထား)
  const ctrlWheelZoom = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault(); // browser ၏ page zoom (Ctrl+wheel) မဖြစ်စေရန်
    // map အနေအထား မပြည့်စုံချိန် (pane position မရှိသေး — container ဝှက်/အရွယ်မရှိ သို့မဟုတ်
    // map အသစ်ဖန်တီးနေ/ဖျက်နေချိန်) မှာ zoom မလုပ်ဘဲ ရပ်ထားသည် — error မတက်စေရန်
    if (!map._mapPane || !map._mapPane._leaflet_pos || typeof map.getZoom !== 'function') return;
    const nextZoom = map.getZoom() + (e.deltaY < 0 ? 1 : -1);
    try {
      const pt = L.DomEvent.getMousePosition(e, map.getContainer());
      const center = map.containerPointToLatLng(pt);
      // Leaflet က zoom ကို minZoom/maxZoom အတွင်း ကိုယ်တိုင် clamp လုပ်သည်
      map.setView(center, nextZoom, { animate: false });
    } catch (err) {
      // cursor ဗဟိုပြု မရလျှင် — မြေပုံဗဟိုတွင်ပဲ zoom စမ်းသည် (နောက်ဆုံး safeguard)
      try {
        map.setZoom(nextZoom, { animate: false });
      } catch (err2) {
        /* map မအဆင်သင့် — ဤ event ကို ကျော်လိုက်သည် */
      }
    }
  };
  const ctrlContainer = map.getContainer();
  ctrlContainer.addEventListener('wheel', ctrlWheelZoom, { passive: false });
  map.on('remove', () => ctrlContainer.removeEventListener('wheel', ctrlWheelZoom));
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

  const activate = (i) => {
    if (currentTile) currentTile.off('tileerror');
    idx = i;
    currentTile = makeTile(i);
    currentTile.on('tileerror', onTileError);
    street.clearLayers();
    street.addLayer(currentTile);
  };

  // ဆက်တိုက် tile ၃ ခု မကျလျှင် (network ခေတ္တရှုတ်ချဖြစ်ခြင်း မဟုတ်ဟု ယူဆ) — နောက် provider သို့ ပြောင်း
  const onTileError = () => {
    errs += 1;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (errs >= 3 && idx < STREET_PROVIDERS.length - 1) {
        errs = 0;
        activate(idx + 1);
      } else {
        errs = 0; // transient — လက်ရှိ provider ပေါ်တွင် ဆက်နေသည်
      }
    }, 1200);
  };

  activate(0); // CARTO Voyager — ပုံမှန်အားဖြင့် အလွယ်ဆုံး ရောက်ရှိနိုင်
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
