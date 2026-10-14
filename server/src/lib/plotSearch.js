// ============================================================
//  🔎 QGIS layer ဒေတာ ရှာဖွေရေး (pure · DB မလို)
// ------------------------------------------------------------
//  ဘာကြောင့် လိုသလဲ —
//  မြေပုံ ရှာစကွင်း (MapSearchBox) သည် Nominatim/OSM (နေရာအမည် · လမ်း · အိမ်အမှတ်) ကိုသာ
//  ရှာခဲ့သည်။ Admin တင်ထားသည့် QGIS layer ထဲက **အကွက် နံပါတ် (Plot_No)** (သို့) **ရပ်ကွက် (Ward)**
//  ကဲ့သို့ မြေပုံကိုယ်တိုင်၏ ဒေတာကို ရှာ၍ မရခဲ့ပါ။
//
//  Module ၏ တာဝန် —
//   ① `packLayer`  — layer တစ်ခု၏ feature အားလုံးကို ပေါ့ပါးသည့် အညွှန်း (searchable values +
//      ring + bbox) အဖြစ် ပြောင်းသည် (တစ်ကြိမ်သာ တွက်ပြီး cache လုပ်နိုင်ရန်)
//   ② `searchPlotLayers` — query တစ်ခုနှင့် ကိုက်ညီသည့် **တန်ဖိုးအုပ်စု** များကို ပြန်သည်။
//      ဥပမာ "59 Ward" ကို ရှာလျှင် ထိုရပ်ကွက်ရှိ အကွက် အားလုံး ပါသည့် အုပ်စု တစ်ခု
//      (`count` · ပေါင်းစပ် bbox · rings) ကို ပြန်သဖြင့် client က မြေပုံကို ထိုနေရာသို့
//      ချဲ့ပြီး အကွက်များကို ဘောင်ခတ် ပြနိုင်သည်။
//
//  ရှာသည့် အရာ — feature ၏ property **အားလုံး** (ဖျောက်ထားသည့် `fid` မှလွဲ၍)။
//  မြန်မာဂဏန်း ↔ အာရပ်ဂဏန်း၊ စာလုံးအကြီး/အသေး၊ ပိုလျှံ ကွက်လပ် — အားလုံး normalize လုပ်ပြီး
//  နှိုင်းယှဉ်သဖြင့် "၃၉၅" / "395" / "395  " အားလုံး တူညီသည့် ရလဒ် ရသည်။
// ============================================================
import { outerRings, pointInRing, ringCenter, toArabicDigits } from './qgisPlots.js';
import { PLOT_KEY_RE } from './qgisExport.js';

/** ရှာဖွေမှုတွင် မပါစေရမည့် ကော်လံ — QGIS ကိုယ်တိုင် ထည့်သည့် feature id (အဓိပ္ပာယ် မရှိ) */
export const SEARCH_SKIP_KEYS = new Set(['fid']);

/**
 * 🏘 ရပ်ကွက် ကော်လံ မှတ်အသား — feature ၏ ကိုယ်ပိုင် ကော်လံ အစစ် မဟုတ်ဘဲ
 * `attachAreas()` က ရပ်ကွက် (area) polygon အတွင်း ကျကြောင်း တွက်ပြီး ထည့်သည့် တန်ဖိုး။
 * (client က ဤ အမည်ကို ဘာသာပြန်၍ ပြသည် — စာရင်း တွင် အစစ် ကော်လံ များနှင့် မရોနေစေရ)
 */
export const AREA_FIELD = '@area';

/** ရပ်ကွက်/ဇုန် အမည် ဖော်ပြသည့် ကော်လံ ပုံစံ (area feature မှ အမည် ရွေးရန်) */
const AREA_NAME_KEY_RE = /ward|ရပ်ကွက်|quarter|zone|block/i;

/** ရလဒ် တစ်အုပ်စုအတွင်း ပြန်ပေးမည့် polygon အများဆုံး အရေအတွက် (payload မကြီးစေရ) */
export const MAX_RESULT_RINGS = 200;

/** တန်ဖိုး တစ်ခု၏ အရှည် ကန့်သတ် — ရှည်လွန်းသည့် စာသား (မှတ်ချက်/URL) သည် ရှာဖွေမှုတွင် အသုံးမဝင် */
const MAX_VALUE_LEN = 60;

/**
 * ရှာဖွေမှု နှိုင်းယှဉ်ရန် စာသား normalize —
 * မြန်မာဂဏန်း → အာရပ် · ပိုလျှံ ကွက်လပ် စု · အစ/အဆုံး ဖြတ် · စာလုံးအသေး။
 * @param {unknown} v
 * @returns {string}
 */
export function normalizeSearchText(v) {
  return toArabicDigits(String(v ?? ''))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * 🔎 **query** ထဲက တွဲရန် အမှတ်အသား — **မည်သည့်** အမှတ်အသား ဖြစ်ပါစေ အကွက်လပ် သို့ ပြောင်းသည်
 * (၂၀၂၆-၁၀-၀၇ အသုံးပြုသူ တောင်းဆိုချက် — “မည်သည့်နည်းနဲ့ Space ပါပါ ပြစေချင်”)။
 *
 *   ကော်မာ    `,` `，` `、` `。` `၊` `။`
 *   အခြား    `/` `／` `-` `–` `—` `_` `|` `\` `;` `；` `:` `：` `~`
 *   (space · tab များကို `normalizeSearchText` က ဆက်လက် စုသည်)
 *
 * ဥပမာ — `16,102` · `16/102` · `16-102` · `16:102` · `16 ; 102` · `၁၆။၁၀၂`
 * အားလုံး `16 102` ဖြစ်သွားသဖြင့် **ရပ်ကွက် + အကွက်** တွဲရှာမှု တစ်မျိုးတည်း ဖြစ်သည်။
 *
 * ⚠️ ဤသည် **query အတွက်သာ** — တန်ဖိုး (property value) များထဲက ကော်မာ/အမှတ်အသားများကို မထိ
 * (ဥပမာ "1,234" ဆိုသည့် တန်ဖိုးကို အတိအကျ ရှာနိုင်ရမည် — တိတိကျကျ မ ကိုက်လျှင်
 *  အောက်တွင် ရှင်းထားသည့် အနုညာတ fallback (`includes`) က ဖမ်းဆဲ ဖြစ်သည်)။
 */
export const QUERY_SEP_RE = /[,，、。;；:：\/／\\|_~\-–—၊။]+/g;

/**
 * 🔎 ရှာဖွေရန် query ကို normalize — `"16,102"` · `"16 , 102"` · `"16၊102"` · `"16 102"`
 * အားလုံး `"16 102"` ဖြစ်သွားသဖြင့် **ရပ်ကွက် + အကွက် နံပါတ်** တွဲရှာမှု တစ်မျိုးတည်း ဖြစ်သည်။
 * @param {unknown} q အသုံးပြုသူ ရိုက်သည့် စာသား
 * @returns {string} normalize ပြီး query (ဗလာ လျှင် '')
 */
export function normalizeQuery(q) {
  return normalizeSearchText(String(q ?? '').replace(QUERY_SEP_RE, ' '));
}

/**
 * 🗣 ရှာဖွေမှုတွင် **အဓိပ္ပာယ် မပါသည့်** စကားလုံးများ — ရပ်ကွက် · အကွက် · `ward` · `plot` …။
 * အသုံးပြုသူ သည် “ရပ်ကွက် ၁၆ အကွက် ၁၀၂” ကဲ့သို့ ကော်လံ အမည်ပါ ရိုက်တတ်သည် — ထို စကားလုံး
 * များကို တန်ဖိုး ထဲတွင် ရှာ၍ မ ရသဖြင့် ရလဒ် လုံးဝ မပေါ်ခြင်း ဖြစ်သည်။
 * (ဤ စာရင်းကို **ရလဒ် မရလျှင်** ဒုတိယ အလှည့်တွင်သာ သုံးသည် — ယခင် အပြုအမူ မ ပျောက်စေရ)
 */
export const SEARCH_NOISE_TOKENS = new Set([
  'ရပ်ကွက်', 'အကွက်', 'ကွက်', 'အမှတ်', 'နံပါတ်', 'ဇုန်', 'ဘလောက်',
  'ward', 'wards', 'plot', 'plots', 'lot', 'no', 'block', 'zone', 'quarter',
]);

/**
 * အဓိပ္ပာယ် မပါသည့် စကားလုံးများကို ဖယ်သည် — `["ရပ်ကွက်","16","အကွက်","102"]` → `["16","102"]`။
 * အားလုံး ဖယ်သွားလျှင် `[]` ပြန်သဖြင့် caller က fallback မ လုပ်ရ (ဗလာ query ဖြစ်မသွားစေရ)။
 * @param {string[]} tokens normalize ပြီး query ၏ token များ
 * @returns {string[]}
 */
export const stripNoiseTokens = (tokens) => (Array.isArray(tokens)
  ? tokens.filter((tk) => tk && !SEARCH_NOISE_TOKENS.has(tk))
  : []);

/** အကွက်/ရပ်ကွက် key ပုံစံ — `16` · `16A` · `102` (ကိန်းမှ စ၍ အက္ခရာ တစ်လုံး ဖြစ်နိုင်) */
const KEY_TOKEN_RE = /^[0-9]+[a-z]?$/;

/**
 * တန်ဖိုး တစ်ခု၏ **ထိပ်စွန်း key** — `"16a ward"` → `"16a"` · `"102"` → `"102"` · `"ward 16"` → null။
 * ရပ်ကွက် အမည်များတွင် ကိန်းနှင့် အက္ခရာ ကပ်နေသဖြင့် ("16A" · "16B") `includes()` ဖြင့်
 * ရှာလျှင် `16` သည် `16A`/`16B` ကိုပါ မိသွားသည် — ထို မိလွယ်မှုကို ဖြေရန် key ဖြင့် တိုက်စစ်သည်။
 * @param {string} norm normalize ပြီး တန်ဖိုး
 */
export const leadingKeyOf = (norm) => {
  const m = /^([0-9]+[a-z]?)(?![0-9a-z])/.exec(String(norm || ''));
  return m ? m[1] : null;
};

/**
 * token တစ်လုံး ↔ တန်ဖိုး တစ်ခု ကိုက်မှု အဆင့် (နည်း = ပိုတိကျ)။
 *   0 = အတိအကျ (`"102"` ← `102` · ရပ်ကွက် key `"16 ward"` ← `16` · `"16a ward"` ← `16a`)
 *   1 = စကားလုံး အစ (နောက်တွင် ကိန်း/အက္ခရာ မကပ် — `"16 ward"` ← `16`)
 *   2 = ပါဝင်သည် (ကိန်းမှ မ စသည့် စာသား — `"plot 16"` ← `16`)
 *   null = မ ကိုက်
 * ⚠️ ကိန်း token (`102`) သည် ကိန်းနှင့် စသည့် တန်ဖိုး (`1024`) ထဲတွင် **ပါဝင်ရုံဖြင့်** မ ကိုက်စေရ —
 * ထို့ကြောင့် **တွဲရှာမှု** တွင် "16,102" သည် 1024 ကို မ ဆွဲယူတော့ပါ (တစ်လုံးတည်း "102" ရှာမှုတွင်မူ
 * ယခင် အတိုင်း ပါဝင်မှု ခွင့်ပြုသည် — အသုံးပြုသူ ည့်သည့် ရလဒ် မ ပျောက်စေရ)။
 */
export function valueMatchScore(tk, norm) {
  const v = String(norm || '');
  if (v === tk) return 0;
  if (!KEY_TOKEN_RE.test(tk)) return v.includes(tk) ? 2 : null;
  if (leadingKeyOf(v) === tk) return 0;
  if (v.startsWith(tk) && !/[0-9a-z]/.test(v.charAt(tk.length))) return 1;
  if (!/^[0-9]/.test(v) && v.includes(tk)) return 2;
  return null;
}

/**
 * ring ([lng,lat] အစု) ၏ bbox — `[minLat, minLng, maxLat, maxLng]` (client ကို တိုက်ရိုက် ပို့သည့် ပုံစံ)
 * @param {Array<[number,number]>} ring
 */
export function ringBBox(ring) {
  let minLat = 90; let maxLat = -90; let minLng = 180; let maxLng = -180;
  for (const [lng, lat] of ring) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  return [minLat, minLng, maxLat, maxLng];
}

/** bbox နှစ်ခု ပေါင်းသည် (တစ်ခု မရှိလျှင် ကျန်တာ ပြန်) */
export function unionBBox(a, b) {
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/**
 * feature တစ်ခု၏ ရှာဖွေနိုင်သည့် တန်ဖိုးများ — `[field, value, norm]` စာရင်း။
 * `lot` သည် parser က **အကွက် ကော်လံ မိတ္တူ** အဖြစ် ထည့်သည် (`Plot_No` ရှိလျှင်) —
 * နှစ်ခုလုံး ရှာလျှင် ရလဒ် ထပ်နေမည် ဖြစ်သဖြင့် `lot` ကို ချန်သည်။
 * @param {object} props feature properties
 */
export function searchableProps(props) {
  const p = props && typeof props === 'object' ? props : {};
  // `lot` မိတ္တူ ဟုတ်/မဟုတ် — `lot` မှလွဲ၍ အခြား အကွက် ကော်လံ ရှိလျှင် `lot` ကို ချန်
  const hasPlotKey = Object.keys(p).some((k) => k !== 'lot' && PLOT_KEY_RE.test(String(k).trim()));
  const out = [];
  for (const k of Object.keys(p)) {
    if (SEARCH_SKIP_KEYS.has(k)) continue;
    if (k === 'lot' && hasPlotKey) continue;
    const v = p[k];
    if (v === null || v === undefined) continue;
    if (typeof v === 'object' || typeof v === 'boolean') continue;
    const s = String(v).replace(/\s+/g, ' ').trim();
    if (!s || s.length > MAX_VALUE_LEN) continue;
    out.push([k, s, normalizeSearchText(s)]);
  }
  return out;
}

/**
 * layer တစ်ခုကို ရှာဖွေနိုင်သည့် အညွှန်း အဖြစ် ပြောင်းသည် (geojson → ပေါ့ပါးသည့် items)။
 * @param {{ setId:string, label?:string, kind?:string, minZoom?:number|null, maxZoom?:number|null,
 *           style?:object, geojson?:object }} layer
 * @returns {{ setId:string, label:string, kind:string, minZoom:number|null, maxZoom:number|null,
 *            fill:string|null, selectColor:string|null, selectStyle:string|null,
 *            items:Array<{search:Array, ring:Array, bbox:number[]}> }|null}
 */
export function packLayer({ setId, label, kind, minZoom, maxZoom, style, geojson } = {}) {
  const id = String(setId || '').trim();
  if (!id) return null;
  const feats = geojson && Array.isArray(geojson.features) ? geojson.features : [];
  const items = [];
  for (const f of feats) {
    const ring = outerRings(f && f.geometry)[0];
    if (!ring || ring.length < 3) continue;
    const search = searchableProps(f.properties);
    if (!search.length) continue;
    items.push({ search, ring, bbox: ringBBox(ring) });
  }
  return {
    setId: id,
    label: String(label || id),
    kind: kind === 'area' ? 'area' : 'plot',
    minZoom: minZoom == null ? null : Number(minZoom),
    maxZoom: maxZoom == null ? null : Number(maxZoom),
    fill: (style && typeof style.fill === 'string' && style.fill.trim()) || null,
    // 🎨 ရွေးချယ်မှု အရောင် — Admin (QGIS import panel) က ချိန်ထားလျှင် client က
    // ထို အရောင်ဖြင့် အကွက်ကို ဘောင်ခတ်သည် (မရှိလျှင် client ၏ ပုံသေ)
    selectColor: (style && typeof style.selectColor === 'string' && style.selectColor.trim()) || null,
    // ✏️ ရွေးချယ်မှု **မျဉ်းပုံစံ** (Selection Type — Line Style) — မရှိလျှင် client က 'dash'
    selectStyle: (style && typeof style.selectStyle === 'string' && style.selectStyle.trim()) || null,
    items,
  };
}

/**
 * area layer (ရပ်ကွက်/ဇုန်) feature တစ်ခုမှ ၎င်း၏ **အမည်** — ကော်လံ အမည် က `ward|ရပ်ကွက်|zone…`
 * နှင့် ကိုက်သည့် တန်ဖိုးကို ဦးစား · မရှိလျှင် ပထမဆုံး တန်ဖိုး။
 * @param {{search:Array}} item packLayer() မှ item
 */
function areaNameOf(item) {
  const pref = item.search.find(([k]) => AREA_NAME_KEY_RE.test(String(k)));
  const v = pref ? pref[1] : (item.search[0] ? item.search[0][1] : '');
  return String(v || '').trim();
}

/**
 * 🏘 အကွက် item တစ်ခုချင်းစီအား **ရပ်ကွက် (area) အမည်** ချိတ်သည် — ring အလယ်ဗဟို
 * point-in-polygon ဖြင့် (QGIS ဒေတာ ထဲတွင် အကွက် feature ကိုယ်တိုင် ရပ်ကွက် ကော်လံ
 * မပါသည့် အတွက် — ဥပမာ "NorthDagon_1" layer ထဲက 103 က ဘယ် ရပ်ကွက် လဲ သိရန်)။
 *
 * ရလဒ် — ထို item ၏
 *   · `area`  = ရပ်ကွက် အမည် (ဥပမာ "16B Ward")
 *   · `search` တွင် `AREA_FIELD` entry အသစ် — ရပ်ကွက် အမည်ဖြင့်ပါ ရှာနိုင်ရန်
 *     ("16b 103" ကဲ့သို့ စကားလုံး ၂ လုံး ရိုက်လျှင် ထို ရပ်ကွက် ထဲက အကွက် ကိုသာ ရ)
 *
 * area layer မရှိလျှင် မည်သည့် အပြောင်းအလဲ မလုပ် (ယခင် အတိုင်း)။
 * @param {Array} layers packLayer() အစု (area layer ပါ ဝင်ရမည်)
 */
export function attachAreas(layers) {
  if (!Array.isArray(layers)) return layers;
  const areas = [];
  for (const l of layers) {
    if (!l || l.kind !== 'area' || !Array.isArray(l.items)) continue;
    for (const it of l.items) {
      if (!it.ring || it.ring.length < 3) continue;
      const name = areaNameOf(it);
      if (!name) continue;
      areas.push({ name, norm: normalizeSearchText(name), ring: it.ring });
    }
  }
  if (!areas.length) return layers;
  for (const l of layers) {
    if (!l || l.kind === 'area' || !Array.isArray(l.items)) continue;
    for (const it of l.items) {
      const c = it.ring && ringCenter(it.ring);
      if (!c) continue;
      const hit = areas.find((a) => pointInRing(c.lng, c.lat, a.ring));
      if (!hit) continue;
      it.area = hit.name;
      it.search.push([AREA_FIELD, hit.name, hit.norm]);
    }
  }
  return layers;
}

/**
 * ရှာဖွေမှု — layer များ၏ feature တန်ဖိုး အားလုံးထဲမှ query ပါသည့် တန်ဖိုးများကို
 * **တန်ဖိုးအလိုက် အုပ်စုဖွဲ့** ပြီး အဆင့်သတ်မှတ်ချက် အတိုင်း ပြန်သည်။
 * အဆင့် — ① အတိအကျ တူ ② query ဖြင့် စ ③ ပါဝင် · ထို့နောက် တန်ဖိုး တို/ရှည် ·
 * များစွာ ပါဝင်သည့် အုပ်စု (count ကြီး) ကို ဦးစား။
 * @param {Array} layers packLayer() ရလဒ် စာရင်း
 * @param {string} q
 * @param {{ limit?: number }} [opts]
 */
export function searchPlotLayers(layers, q, { limit = 8 } = {}) {
  // 🔎 အမှတ်အသား/ကော်မာ အားလုံး = အကွက်လပ် ("16,102" · "16/102" · "16-102" · "16 102" တူညီစွာ)
  const nq0 = normalizeQuery(q);
  if (!nq0 || !Array.isArray(layers)) return [];

  /**
   * query တစ်မျိုးအတွက် အုပ်စု (groups) များ စု၍ အဆင့်သတ်မှတ်ပြီး ပြန်သည်။
   * ခွဲထားသည့် အကြောင်း — query မျိုးစုံ (မူရင်း · အဓိပ္ပာယ်မပါ စကားလုံး ဖယ်ပြီး) ကို
   * တူညီသည့် ယုတ္တိဖြင့် စမ်းနိုင်ရန် (၂၀၂၆-၁၀-၀၇ ရှာနည်း အသစ်)။
   * @param {string} nq normalize ပြီး query (token များကို space ဖြင့် ခွဲထားသည်)
   */
  const collect = (nq) => {
    // 🏘 စကားလုံး ၂ လုံး နှင့် အထက် ("16b 103" · "16,103" · "59 ward 5") — token တိုင်း **တစ်ကွက် တည်း**
    // ၏ တန်ဖိုး တစ်ခုခုထဲ ပါရမည် (ကော်လံ မတူလည်း ရ — ရပ်ကွက် + အကွက်နံပါတ် တွဲရှာရန်)
    const tokens = nq.split(' ').filter(Boolean);
    const multi = tokens.length > 1;
    /** တန်ဖိုး တစ်ခုစီ ↔ token အားလုံး — အကောင်းဆုံး (အနည်းဆုံး) အဆင့် */
    const scoreOf = (norm) => {
      let best = null;
      for (const tk of tokens) {
        const s = multi ? valueMatchScore(tk, norm) : (norm.includes(tk) ? 2 : null);
        if (s === null) continue;
        if (best === null || s < best) best = s;
      }
      return best;
    };
    // 🔎 တွဲရှာမှု (token ၂ လုံး+) — **တိကျသည့် ကိုက်မှု** ရှိသည့် အကွက်များသာ ဦးစား တွက်သည်
    //    ("16,102" သည် 16A/16B Ward ထဲက 102 ကို မ ဆွဲယူတော့ဘဲ 16 Ward ထဲက 102 ကိုသာ ရသည်)။
    //    တိကျသည့် ကိုက်မှု တစ်ခုမှ မ ရှိလျှင် ယခင် အတိုင်း ပါဝင်မှု (includes) သို့ ဆင်း —
    //    အသုံးပြုသူ ရရှိမည့် ရလဒ် လုံးဝ မပျောက်စေရ (ရပ်ကွက် layer မရှိသည့် export များ အပါ)။
    const matchStrict = (it) => tokens.every((tk) => it.search.some(([, , v]) => valueMatchScore(tk, v) !== null));
    const matchLoose = (it) => tokens.every((tk) => it.search.some(([, , v]) => v.includes(tk)));
    const hasStrict = multi && layers.some((l) => l && Array.isArray(l.items) && l.items.some(matchStrict));
    const groups = new Map();
    for (const layer of layers) {
      if (!layer || !Array.isArray(layer.items)) continue;
      for (const it of layer.items) {
        if (multi && !(hasStrict ? matchStrict(it) : matchLoose(it))) continue;
        for (const [field, value, norm] of it.search) {
          const tokScore = scoreOf(norm);
          if (tokScore === null && !norm.includes(nq)) continue;
          // key — တူညီသည့် layer + ကော်လံ + တန်ဖိုး ကို တစ်အုပ်စု တည်း စု
          const key = `${layer.setId}\u0000${field}\u0000${norm}`;
          let g = groups.get(key);
          if (!g) {
            g = {
              kind: 'plot',
              setId: layer.setId,
              setLabel: layer.label,
              setKind: layer.kind,
              field,
              value,
              norm,
              count: 0,
              bbox: null,
              rings: [],
              ringWards: [],
              minZoom: layer.minZoom,
              maxZoom: layer.maxZoom,
              fill: layer.fill,
              selectColor: layer.selectColor,
              selectStyle: layer.selectStyle,
            };
            g.best = tokScore;
            groups.set(key, g);
          }
          if (tokScore !== null && (g.best === null || tokScore < g.best)) g.best = tokScore;
          g.count += 1;
          g.bbox = unionBBox(g.bbox, it.bbox);
          // rings နှင့် ringWards သည် index အလိုက် တွဲနေရမည် (client က ရပ်ကွက် အလိုက် ခွဲရန်)
          if (g.rings.length < MAX_RESULT_RINGS) {
            g.rings.push(it.ring);
            g.ringWards.push(it.area || null);
          }
        }
      }
    }
    // အဆင့် ① (ယခင် အတိုင်း) — query အပြည့်နှင့် အတိအကျ တူ > query ဖြင့် စ > ပါဝင်
    const rank = (g) => (g.norm === nq ? 0 : g.norm.startsWith(nq) ? 1 : 2);
    // အဆင့် ② (အသစ်) — အဆင့် ① တူလျှင် **token နှင့် ပိုတိကျစွာ ကိုက်သည့်** အုပ်စု ဦးစား
    //   ("16,102" တွင် Plot_No = "102" နှင့် ရပ်ကွက် "16 Ward" နှစ်ခုလုံး အတိအကျ ကိုက် (0) ဖြစ်သဖြင့်
    //    ထို အဆင့်တွင် တူ — ထို့နောက် တန်ဖိုး တို/ရှည် (value length) က ဆုံးဖြတ်သဖြင့် **အကွက် အုပ်စု**
    //    "102" က ရပ်ကွက် အုပ်စု "16 Ward" အပေါ် ရောက်သည် — အသုံးပြုသူ လိုချင်သည်လည်း အကွက်)
    //   ⚠️ ဤသည် အဆင့် ① ကို မ ကျော်လွန်ရ — "59 ward" ရှာလျှင် တန်ဖိုးတစ်ခုလုံး တူသည့်
    //   Ward အုပ်စု (count ကြီး) သည် Plot_No = "59" (အတိအကျ ကိုက်သော်လည်း query ၏ တစ်စိတ်တစ်ပိုင်းသာ)
    //   ထက် ဦးစားဆဲ ဖြစ်ရမည် (၂၀၂၆-၁၀-၀၇ မတိုင်မီ အပြုအမူ မ ပျောက်စေရ)။
    return [...groups.values()].sort(
      (a, b) => rank(a) - rank(b)
        || (a.best ?? 2) - (b.best ?? 2)
        || a.value.length - b.value.length
        || b.count - a.count
        || String(a.setId).localeCompare(String(b.setId)),
    );
  };

  let sorted = collect(nq0);
  // 🗣 ရှာနည်း ② — ရလဒ် လုံးဝ မ ရလျှင် **အဓိပ္ပာယ် မပါသည့် စကားလုံး** ("ရပ်ကွက်" · "အကွက်" ·
  //   `ward` · `plot` · `no`) ကို ဖယ်၍ ပြန်စမ်းသည် — "ရပ်ကွက် ၁၆ အကွက် ၁၀၂" ကဲ့သို့
  //   ကော်လံ အမည်ပါ ရိုက်တတ်သူများအတွက် (၂၀၂၆-၁၀-၀၇)။
  //   ⚠️ ဒုတိယ အလှည့်တွင်သာ — ပထမ အလှည့် ရလဒ် ရှိလျှင် ယခင် အပြုအမူ လုံးဝ မ ပြောင်း။
  if (!sorted.length) {
    const all = nq0.split(' ').filter(Boolean);
    const kept = stripNoiseTokens(all);
    if (kept.length && kept.length < all.length) sorted = collect(kept.join(' '));
  }
  return sorted.slice(0, Math.max(1, limit)).map((g) => ({
    kind: 'plot',
    setId: g.setId,
    setLabel: g.setLabel,
    setKind: g.setKind,
    field: g.field,
    value: g.value,
    count: g.count,
    minZoom: g.minZoom,
    maxZoom: g.maxZoom,
    fill: g.fill,
    selectColor: g.selectColor,
    selectStyle: g.selectStyle,
    bbox: g.bbox,
    center: { lat: (g.bbox[0] + g.bbox[2]) / 2, lng: (g.bbox[1] + g.bbox[3]) / 2 },
    rings: g.rings,
    // 🏘 rings နှင့် တွဲနေသည့် ရပ်ကွက် အမည် စာရင်း (မရှိလျှင် null) — client က chip များ ပြရန်
    ringWards: g.ringWards,
  }));
}

/** ring အလယ်ဗဟို (တစ်ကွက် တည်း ဖြစ်လျှင် တိုက်ရိုက် ရောက်ရန်) — qgisPlots မှ ပြန်ထုတ်သည် */
export { ringCenter };
