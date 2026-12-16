import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, downloadWithAuth, timeAgoShort, fmtDateTime, thumbUrl } from '../../api.js';
import Modal from '../../components/Modal.jsx';
import DeletePropertyModal from '../../components/DeletePropertyModal.jsx';
import Pagination from '../../components/Pagination.jsx';
import { useToast } from '../../components/Toast.jsx';
import { SkTableRows } from '../../components/Skeleton.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { TYPE_LABELS, STATUS_LABELS, PURPOSE_LABELS, STATUS_FILTER_OPTIONS, UNIT_LABELS, OPTION_DEFAULTS, mergeDropdowns, areaText, AreaMismatchBadge, priceText, labelOptions } from '../../components/Labels.jsx';
import { looksLikeLakh } from '../../lib/importHints.js';
import {
  IconSearch, IconPlus, IconDownload, IconUpload, IconCompare, IconEdit, IconTrash, IconHome, IconEye, IconDoc, IconMail,
} from '../../components/Icons.jsx';

import ImgFallback from '../../components/ImgFallback.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { priceLakhOptions } from '../../lib/priceRanges.js';
import { useColumnResize, ResizeHandle, ResizeCols } from '../../components/TableResize.jsx';
import TableMoreHint from '../../components/TableMoreHint.jsx';
import PdfPageOptions, { usePdfPrefs, pdfPrefsQuery } from '../../components/PdfPageOptions.jsx';
// ⚖️ Compare — “ကွက် (slot) ၄ ကွက်” မော်ဒယ် (ဒီဇိုင်း — docs/ADMIN-COMPARE-SWAP-UX.md · လမ်း ခ)
import { MAX_COMPARE } from '../../lib/compareLimit.js';
import { addSlot, canCompare, hasSlot, orderSlots, removeSlot, swapSlot } from '../../lib/compareSlots.js';

// ---------- Merge (ထပ်နေသော စာရင်းများ ပေါင်းစည်းခြင်း) — ကွက်တစ်ကွက်ချင်းစီ ဘယ်စာရင်းမှ ယူမည် ရွေးနိုင်သည် ----------
const MERGE_ROWS = [
  { key: 'title', label: 'ခေါင်းစဉ်', cols: ['title'] },
  { key: 'type', label: 'အမျိုးအစား', cols: ['type'] },
  { key: 'status', label: 'အခြေအနေ', cols: ['status'] },
  { key: 'purpose', label: 'ရည်ရွယ်ချက်', cols: ['purpose'] },
  { key: 'price', label: 'ဈေးနှုန်း', cols: ['price'] },
  { key: 'rent_price', label: 'ငှားဈေး', cols: ['rent_price'] },
  { key: 'currency', label: 'ငွေကြေး', cols: ['currency'] },
  { key: 'area', label: 'ဧရိယာ', cols: ['area_value', 'area_unit'] },
  { key: 'township', label: 'မြို့နယ်', cols: ['township'] },
  { key: 'region', label: 'တိုင်း/ပြည်နယ်', cols: ['region'] },
  { key: 'ward_village', label: 'ရပ်ကွက်/ကျေးရွာ', cols: ['ward_village'] },
  { key: 'street', label: 'လမ်း', cols: ['street'] },
  { key: 'lot_no', label: 'အိမ်/ကွင်း/အကွက်အမှတ်', cols: ['lot_no'] },
  { key: 'parcel_no', label: 'ဦးပိုင်/မြေကွက်အမှတ်', cols: ['parcel_no'] },
  { key: 'land_type', label: 'မြေအမျိုးအစား', cols: ['land_type'] },
  { key: 'doc_type', label: 'စာရွက်စာတမ်း', cols: ['doc_type'] },
  { key: 'owner', label: 'ပိုင်ရှင်', cols: ['owner_name', 'owner_phone'] },
  { key: 'agent', label: 'အကျိုးဆောင်', cols: ['agent_name', 'agent_phone', 'agent_phone2'] },
  { key: 'bedrooms', label: 'အိပ်ခန်း', cols: ['bedrooms'] },
  { key: 'bathrooms', label: 'ရေချိုးခန်း', cols: ['bathrooms'] },
  { key: 'floors', label: 'အထပ်', cols: ['floors'] },
  { key: 'facing', label: 'မျက်နှာမူ', cols: ['facing'] },
  { key: 'building_name', label: 'အဆောက်အဦး/အိမ်အမည်', cols: ['building_name'] },
  { key: 'description', label: 'ဖော်ပြချက်', cols: ['description'] },
  { key: 'entry_date', label: 'Data သွင်းသည့်နေ့', cols: ['entry_date'] },
];
const mergeRowValue = (r, p) => {
  const dash = '—';
  if (!p) return dash;
  if (r.key === 'area') return areaText(p);
  if (r.key === 'price') return p.price ? priceText(p) : dash;
  if (r.key === 'rent_price') return p.rent_price ? priceText({ ...p, price: null, rent_price: p.rent_price, purpose: 'rent' }) : dash;
  if (r.key === 'owner') return [p.owner_name, p.owner_phone].filter(Boolean).join(' · ') || dash;
  // အကျိုးဆောင် + ဖုန်း (၂ ခုရှိလျှင် နှစ်ခုလုံး — Social Post Import မှ ရရှိသည်)
  if (r.key === 'agent') return [p.agent_name, p.agent_phone, p.agent_phone2].filter(Boolean).join(' · ') || dash;
  if (r.key === 'type') return TYPE_LABELS[p.type] || p.type || dash;
  if (r.key === 'status') return STATUS_LABELS[p.status] || p.status || dash;
  if (r.key === 'purpose') return PURPOSE_LABELS[p.purpose] || p.purpose || dash;
  const v = p[r.key];
  if (v === null || v === undefined || v === '') return dash;
  if (r.key === 'entry_date') return String(v).slice(0, 10);
  return String(v);
};

// ---------- Excel Import — Column Mapping (App field ↔ Excel column) ----------
const MAPPABLE_FIELDS = [
  { key: 'title', label: 'ခေါင်းစဉ် (title)', required: true },
  { key: 'code', label: 'ကုဒ် (code)' },
  { key: 'type', label: 'အမျိုးအစား (type)' },
  { key: 'status', label: 'အခြေအနေ (status)' },
  { key: 'purpose', label: 'ရည်ရွယ်ချက် (purpose)' },
  { key: 'price', label: 'ဈေးနှုန်း — ကျပ် (price)' },
  { key: 'price_lakh', label: 'ဈေးနှုန်း — သိန်း (price_lakh)' },
  { key: 'rent_price', label: 'ငှားဈေး (rent_price)' },
  { key: 'currency', label: 'ငွေကြေး (currency)' },
  { key: 'area_value', label: 'ဧရိယာ (area_value)' },
  { key: 'area_unit', label: 'ယူနစ် (area_unit)' },
  { key: 'township', label: 'မြို့နယ် (township)' },
  { key: 'region', label: 'တိုင်း/ပြည်နယ် (region)' },
  { key: 'ward_village', label: 'ရပ်ကွက်/ကျေးရွာ (ward_village)' },
  { key: 'street', label: 'လမ်း (street)' },
  { key: 'address', label: 'လိပ်စာ (address)' },
  { key: 'bedrooms', label: 'အိပ်ခန်း (bedrooms)' },
  { key: 'bathrooms', label: 'ရေချိုးခန်း (bathrooms)' },
  { key: 'floors', label: 'အထပ် (floors)' },
  { key: 'facing', label: 'မျက်နှာမူ (facing)' },
  { key: 'owner_name', label: 'ပိုင်ရှင်အမည် (owner_name)' },
  { key: 'owner_phone', label: 'ပိုင်ရှင်ဖုန်း (owner_phone)' },
  { key: 'agent_name', label: 'အကျိုးဆောင်အမည် (agent_name)' },
  { key: 'agent_phone', label: 'အကျိုးဆောင်ဖုန်း (agent_phone)' },
  { key: 'agent_phone2', label: 'အကျိုးဆောင်ဖုန်း ၂ (agent_phone2)' },
  { key: 'building_name', label: 'အဆောက်အဦးအမည် (building_name)' },
  { key: 'lot_no', label: 'အကွက်အမှတ် (lot_no)' },
  { key: 'parcel_no', label: 'မြေကွက်အမှတ် (parcel_no)' },
  { key: 'land_type', label: 'မြေအမျိုးအစား (land_type)' },
  { key: 'doc_type', label: 'စာရွက်စာတမ်းအမျိုးအစား (doc_type)' },
  { key: 'owner_status', label: 'ပိုင်ရှင်အခြေအနေ (owner_status)' },
  { key: 'dim_length', label: 'အလျား ပေ (dim_length)' },
  { key: 'dim_width', label: 'အနံ ပေ (dim_width)' },
  { key: 'frontage_ft', label: 'မျက်နှာစာ ပေ (frontage_ft)' },
  { key: 'price_per_sqft', label: '1 sqft ဈေး — ကျပ်/သိန်း (price_per_sqft)' },
  { key: 'latitude', label: 'လတ္တီကျု (latitude)' },
  { key: 'longitude', label: 'လောင်ဂျီကျု (longitude)' },
  { key: 'tags', label: 'Tags (tags)' },
  { key: 'entry_date', label: 'Data သွင်းသည့်နေ့ (entry_date)' },
  { key: 'description', label: 'ဖော်ပြချက် (description)' },
  { key: 'project_status', label: 'Project အခြေအနေ (project_status)' },
  { key: 'payment_plan', label: 'အရစ်ကျ စနစ် (payment_plan)' },
];

// ---------- PDF Export — ကော်လံ ရွေးချယ်မှု (download/email မလုပ်မီ) ----------
const PDF_COLUMNS = [
  { key: 'code', label: 'ကုဒ်' },
  { key: 'title', label: 'ခေါင်းစဉ်' },
  { key: 'type', label: 'အမျိုးအစား' },
  { key: 'status', label: 'အခြေအနေ' },
  { key: 'purpose', label: 'ရည်ရွယ်ချက်' },
  { key: 'township', label: 'မြို့နယ်' },
  { key: 'region', label: 'တိုင်း/ဒေသ' },
  { key: 'ward', label: 'ရပ်ကွက်' },
  { key: 'area', label: 'ဧရိယာ' },
  { key: 'price', label: 'ဈေးနှုန်း' },
  { key: 'views', label: 'ကြည့်ရှုမှု' },
  { key: 'agent_name', label: 'အကျိုးဆောင်' },
  { key: 'agent_phone', label: 'အကျိုးဆောင် ဖုန်း' },
  { key: 'agent_phone2', label: 'အကျိုးဆောင် ဖုန်း ၂' },
  { key: 'owner_name', label: 'ပိုင်ရှင်' },
  { key: 'owner_phone', label: 'ပိုင်ရှင် ဖုန်း' },
  { key: 'transaction_count', label: 'အရောင်းအဝယ်' },
  { key: 'entry_date', label: 'Data သွင်းနေ့' },
  { key: 'updated_at', label: 'Last Update' },
];
const PDF_DEFAULT_COLS = ['code', 'title', 'type', 'status', 'township', 'area', 'price', 'agent_name', 'transaction_count', 'entry_date', 'updated_at'];
const toggleCol = (list, key) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);

// Auto-detect အတွက် နာမည်မျိုးစုံ (server မှ လက်ခံသည့် နာမည်များနှင့် ကိုက်ညီ)
const FIELD_ALIASES = {
  title: ['title', 'Title', 'ခေါင်းစဉ်'],
  code: ['code', 'ကုဒ်'],
  type: ['type', 'အမျိုးအစား'],
  status: ['status', 'အခြေအနေ'],
  purpose: ['purpose', 'ရည်ရွယ်ချက်'],
  price: ['price', 'ဈေးနှုန်း'],
  price_lakh: ['price_lakh', 'ဈေးနှုန်း(သိန်း)'],
  rent_price: ['rent_price', 'ငှားဈေး'],
  currency: ['currency', 'ငွေကြေး'],
  area_value: ['area_value', 'ဧရိယာ'],
  area_unit: ['area_unit', 'ယူနစ်'],
  township: ['township', 'မြို့နယ်'],
  region: ['region', 'Region', 'တိုင်း'],
  ward_village: ['ward_village', 'ရပ်ကွက်/ကျေးရွာ', 'ရပ်ကွက်', 'ကျေးရွာ'],
  street: ['street', 'လမ်း', 'လမ်းအမည်'],
  address: ['address', 'လိပ်စာ'],
  bedrooms: ['bedrooms', 'အိပ်ခန်း'],
  bathrooms: ['bathrooms', 'ရေချိုးခန်း'],
  floors: ['floors', 'အထပ်'],
  facing: ['facing', 'မျက်နှာမူ'],
  owner_name: ['owner_name', 'ပိုင်ရှင်အမည်'],
  owner_phone: ['owner_phone', 'ပိုင်ရှင်ဖုန်း'],
  agent_name: ['agent_name', 'အကျိုးဆောင်အမည်'],
  agent_phone: ['agent_phone', 'အကျိုးဆောင်ဖုန်း'],
  agent_phone2: ['agent_phone2', 'အကျိုးဆောင်ဖုန်း ၂', 'အကျိုးဆောင်ဖုန်း၂', 'ဖုန်း ၂'],
  building_name: ['building_name', 'အဆောက်အဦးအမည်'],
  lot_no: ['lot_no', 'အကွက်အမှတ်'],
  parcel_no: ['parcel_no', 'မြေကွက်အမှတ်'],
  land_type: ['land_type', 'မြေအမျိုးအစား'],
  doc_type: ['doc_type', 'စာရွက်စာတမ်းအမျိုးအစား'],
  owner_status: ['owner_status'],
  dim_length: ['dim_length', 'အလျား'],
  dim_width: ['dim_width', 'အနံ'],
  frontage_ft: ['frontage_ft', 'မျက်နှာစာ'],
  // 1sqft ဈေး — ဇယားများတွင် '1Sft Rate' / '1 sqft ဈေး' ဟူ၍လည် ရေးတတ်သည် (တန်ဖိုးက သိန်း/ကျပ် — server က ဆုံးဖြတ်သည်)
  price_per_sqft: ['price_per_sqft', '1Sft Rate', '1sft rate', '1 Sft Rate', '1 Sqft Rate', '1SftRate', '1 sqft ဈေး', '1sqft ဈေး', 'တစ်စတုရန်းပေ ဈေး'],
  latitude: ['latitude', 'Lat'],
  longitude: ['longitude', 'Lng', 'Lon'],
  tags: ['tags', 'Tags'],
  entry_date: ['entry_date', 'နေ့စွဲ', 'ရက်စွဲ', 'Dataသွင်းသည့်နေ့'],
  description: ['description', 'ဖော်ပြချက်'],
  project_status: ['project_status', 'Project အခြေအနေ'],
  payment_plan: ['payment_plan', 'အရစ်ကျ'],
};

// Excel headers ထဲမှ field အတွက် အကောင်းဆုံး ကိုက်ညီသော column ကို ရှာ
function autoDetect(headers, fieldKey) {
  const aliases = FIELD_ALIASES[fieldKey] || [];
  const norm = (h) => String(h).trim();
  for (const a of aliases) {
    const hit = headers.find((h) => norm(h) === a);
    if (hit) return hit;
  }
  for (const a of aliases) {
    const la = String(a).toLowerCase();
    const hit = headers.find((h) => norm(h).toLowerCase() === la);
    if (hit) return hit;
  }
  return '';
}

// ဈေးနှုန်း filter များ — သိန်းဖြင့် ရိုက်သွင်းသည် (ဇယားပြမှု နှင့် တူညီ) · server သို့ ကျပ် (×100000) အဖြစ် ပို့ရန်
const lakhToKyat = (v) => (v === '' || v === null || v === undefined ? '' : String(Math.round(Number(v) * 100000)));
const withPriceLakh = (f) => ({ ...f, min_price: lakhToKyat(f.min_price), max_price: lakhToKyat(f.max_price) });

// ⚖️ Compare — ကွက် အလွတ် (တခြား အသုံးပြုသူက ဖျက်လိုက် / id မမှန်)။
// ဇယား column အရေအတွက် မချိုးရ (R6) ဖြစ်လို့ ထို ကွက်ကို ဤကဲ့သို့ အစားထိုး ပြသည် —
// row getter များ '—' ရရန် တန်ဖိုးများကို ကြိုတင် သတ်မှတ်ထားသည်
const missingSlot = (id) => ({
  id, _missing: true, code: '—', title: '', photos: [], tags: [],
  transaction_count: '—', bedrooms: '—', bathrooms: '—',
});

export default function Properties() {
  const { toast } = useToast();
  const { t } = useLang();
  const { settings } = useSettings() || {};
  const dd = settings ? mergeDropdowns(settings.dropdown_options) : null;
  const OPTIONS = dd || OPTION_DEFAULTS;
  // "key:label" ပုံစံအတိုင်း အမျိုးအစားစာရင်း (Admin မှ ပြင်ဆင်နိုင်)
  const typeOptions = (OPTIONS.property_types || []).map((t) => {
    const i = t.indexOf(':');
    return i > 0 ? { key: t.slice(0, i).trim(), label: t.slice(i + 1).trim() || t } : { key: t, label: TYPE_LABELS[t] || t };
  });
  const [data, setData] = useState({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ q: '', type: '', status: '', land_type: '', doc_type: '', region: '', township: '', ward: '', agent: '', min_price: '', max_price: '', min_area: '', max_area: '', area_mismatch: '' });
  const [page, setPage] = useState(1);
  // ကော်လံအလိုက် စီခြင်း — ဈေးနှုန်း (price) · Last Update (updated_at) · ကြည့်ရှုမှု (views) — export အစီအစဉ်ကိုပါ သက်ရောက်သည်
  const [sort, setSort] = useState('created_at');
  const [dir, setDir] = useState('desc');
  const toggleSort = (col) => {
    if (sort === col) setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSort(col); setDir('asc'); }
    setPage(1);
  };
  // ကော်လံအကျယ် ချိန်ညှိခြင်း — ကော်လံခေါင်းစဉ်ရဲ့ ညာဘက်အစွန် မျဉ်းကို ဆွဲပြီး အကျယ် ချိန်နိုင်သည် (localStorage မှတ်မိသည်)
  const { colWidths, startResize, dragRef } = useColumnResize('umtk:prop-table-col-widths');
  const SortTh = ({ col, children, style }) => (
    <th style={style} className={`sortable ${sort === col ? 'active' : ''}`}
      onClick={() => { if (dragRef.current) return; toggleSort(col); }} title={t('စီရန် နှိပ်ပါ')}>
      <span>{children}</span>
      <span className="sort-ind">{sort === col ? (dir === 'asc' ? '▲' : '▼') : '⇅'}</span>
    </th>
  );
  // ရှာဖွေရေး — စာလုံးတစ်လုံးစီ API ခေါ်နေခြင်းကို ရှောင်ရန် 300ms debounce
  const [qInput, setQInput] = useState('');
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => (f.q === qInput ? f : { ...f, q: qInput }));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [qInput]);
  const [selected, setSelected] = useState([]);
  const [showCompare, setShowCompare] = useState(false);
  const [compareData, setCompareData] = useState(null);
  // လမ်း ခ — pickerSlot: undefined = ပိတ် · null = ကွက် အလွတ်သို့ ထည့် · id = ထို ကွက်ကို အစားထိုး
  const [pickerSlot, setPickerSlot] = useState(undefined);
  const [pickerQ, setPickerQ] = useState('');
  const [pickerItems, setPickerItems] = useState(null); // ရှာဖွေမှု ရလဒ် ('' ဖြစ်လျှင် null → လက်ရှိ စာမျက်နှာ စာရင်း)
  const [lastSwap, setLastSwap] = useState(null); // { before } — “ပြန်ထားရန်” (R8)
  const [announce, setAnnounce] = useState(''); // aria-live ကြေညာချက် (a11y)
  const [showMerge, setShowMerge] = useState(false);
  const [mergeData, setMergeData] = useState(null);
  const [mergePrimary, setMergePrimary] = useState(null);
  const [mergeChoice, setMergeChoice] = useState({});
  const [mergeBusy, setMergeBusy] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importStep, setImportStep] = useState(1); // 1 = ဖိုင်ရွေး · 2 = ကော်လံမြေပုံဆွဲ
  const [importPreview, setImportPreview] = useState(null);
  const [importMapping, setImportMapping] = useState({});
  const [importResult, setImportResult] = useState(null);
  const [importBusy, setImportBusy] = useState(false);
  const [locs, setLocs] = useState({ townships: [], regions: [], wards: [], townshipsByRegion: {}, wardsByTownship: {} });
  const [agents, setAgents] = useState([]);

  // ရှိပြီးသား မြို့နယ်/တိုင်း/ရပ်ကွက် — filter များတွင် ရွေးရန်
  useEffect(() => {
    (async () => {
      try {
        const locRes = await api.get('/api/properties/locations');
        setLocs({ townships: locRes.townships || [], regions: locRes.regions || [], wards: locRes.wards || [], townshipsByRegion: locRes.townshipsByRegion || {}, wardsByTownship: locRes.wardsByTownship || {} });
      } catch { /* datalist မရလျှင် ရိုးရိုးရိုက်လို့ရသည် */ }
    })();
  }, []);

  // အကျိုးဆောင်စာရင်း — filter ရွေးရန် (Administration → အကျိုးဆောင်များ)
  useEffect(() => {
    (async () => {
      try {
        const res = await api.get('/api/agents');
        setAgents((res.items || []).filter((a) => a.active));
      } catch { /* optional */ }
    })();
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, per_page: 15, sort, dir });
      for (const [k, v] of Object.entries(withPriceLakh(filters))) if (v) params.set(k, v);
      const res = await api.get(`/api/properties?${params}`);
      setData(res);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [page, filters, sort, dir, toast]);

  useEffect(() => { load(); }, [load]);

  const setF = (k, v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };
  // cascade — တိုင်းရွေးလျှင် ထိုတိုင်းတွင် မရှိသော မြို့နယ်/ရပ်ကွက်ဟောင်းကို ရှင်းသည်
  const onRegion = (v) => {
    setF('region', v);
    const ts = (v && locs.townshipsByRegion[v]) || [];
    if (filters.township && ts.length && !ts.includes(filters.township)) { setF('township', ''); setF('ward', ''); }
    else if (filters.ward && !(locs.wardsByTownship[filters.township] || []).includes(filters.ward)) setF('ward', '');
  };
  // cascade — ရွေးစာရင်းများ (တိုင်း → မြို့နယ် → ရပ်ကွက်)
  const townshipOpts = filters.region ? (locs.townshipsByRegion[filters.region] || []) : locs.townships;
  const wardOpts = filters.township ? (locs.wardsByTownship[filters.township] || []) : locs.wards;
  const resetFilters = () => { setQInput(''); setFilters({ q: '', type: '', status: '', land_type: '', doc_type: '', region: '', township: '', ward: '', agent: '', min_price: '', max_price: '', min_area: '', max_area: '', area_mismatch: '' }); setPage(1); };

  // စာရင်း row ရွေး/ဖယ် — ကွက် အလွတ် ရှိလျှင် ဖြည့်၊ ပြည့်နေလျှင် တိတ်ဆိတ် no-op မဖြစ်ရ (R5)
  const toggleSelect = (id) => {
    if (hasSlot(selected, id)) { setSelected((s) => removeSlot(s, id).list); return; }
    const res = addSlot(selected, id);
    if (res.error === 'full') {
      toast(`${MAX_COMPARE} ${t('ကွက် ပြည့်နေသည်')} — ${t('“⚖️ နှိုင်းယှဉ်ရန်” ဖွင့်ပြီး ⇄ ဖြင့် အစားထိုးနိုင်သည်')}`, 'warning');
      return;
    }
    setSelected(res.list);
  };

  const openPicker = (slotId) => { setPickerSlot(slotId); setPickerQ(''); setPickerItems(null); };
  const closePicker = () => { setPickerSlot(undefined); setPickerQ(''); };

  const closeCompare = () => {
    setShowCompare(false);
    setPickerSlot(undefined);
    setPickerQ('');
    setLastSwap(null);
  };

  const openCompare = () => {
    if (!canCompare(selected)) { toast(t('နှိုင်းယှဉ်ရန် အနည်းဆုံး ၂ ခု ရွေးပါ'), 'warning'); return; }
    closePicker();
    setLastSwap(null);
    setShowCompare(true);
  };

  // Compare modal — ရွေးထားသည့် ကွက် အစဉ် အတိုင်း column များ ဆွဲသည် (R6)။
  // modal ဖွင့်ထားစဉ် ကွက် လဲလိုက်တိုင်း (= selected ပြောင်းတိုင်း) အလိုအလျောက် ပြန် ဆွဲသည်
  useEffect(() => {
    if (!showCompare) return;
    let cancelled = false;
    (async () => {
      if (!selected.length) { setCompareData([]); return; }
      try {
        const res = await api.get(`/api/properties/compare?ids=${selected.join(',')}`);
        if (cancelled) return;
        const ordered = orderSlots(res.items, selected, missingSlot);
        setCompareData(ordered);
        if (ordered.some((p) => p._missing)) toast(t('ရွေးထားသော စာရင်း အချို့ မတွေ့ပါ'), 'warning');
      } catch (e) { if (!cancelled) toast(e.message, 'error'); }
    })();
    return () => { cancelled = true; };
  }, [showCompare, selected, toast, t]);

  // လမ်း ခ — picker ထဲ ရိုက်ရှာသည့် စာရင်း (300ms debounce · လက်ရှိ filter နှင့် မသက်ဆိုင်)
  useEffect(() => {
    if (pickerSlot === undefined) return;
    const q = pickerQ.trim();
    if (!q) { setPickerItems(null); return; }
    let cancelled = false;
    const tmr = setTimeout(async () => {
      try {
        const res = await api.get(`/api/properties?q=${encodeURIComponent(q)}&per_page=8`);
        if (!cancelled) setPickerItems(res.items || []);
      } catch { if (!cancelled) setPickerItems([]); }
    }, 300);
    return () => { cancelled = true; clearTimeout(tmr); };
  }, [pickerQ, pickerSlot]);

  // ကွက် တစ်ကွက်သို့ စာရင်း ထည့် (outId = null → ကွက် အလွတ်) / အစားထိုး (outId = ကွက် id)
  const applySwap = (incoming, outId) => {
    if (!incoming) return;
    const res = outId == null ? addSlot(selected, incoming.id) : swapSlot(selected, incoming.id, outId);
    if (res.error === 'duplicate') { toast(t('ဤစာရင်းသည် ရွေးပြီးသား ဖြစ်သည်'), 'warning'); return; }
    if (!res.changed) { toast(t('ကွက် အခြေအနေ ပြောင်းသွားသည် — ပြန်ကြိုးစားပါ'), 'warning'); return; }
    const outCode = outId == null ? '' : (((compareData || []).find((p) => String(p.id) === String(outId)) || {}).code || '—');
    setLastSwap({ before: selected });
    setSelected(res.list);
    setPickerSlot(undefined);
    setPickerQ('');
    if (outId == null) {
      toast(`${t('ကွက်အသစ်တွင် ထည့်ပြီး')} — ${incoming.code || incoming.id}`);
      setAnnounce(`${incoming.code} — ${t('ကွက်အသစ်တွင် ထည့်ပြီး')}`);
    } else {
      toast(`${t('အစားထိုးလိုက်ပြီ')} — ${outCode} → ${incoming.code || incoming.id}`);
      setAnnounce(`${outCode} ${t('အစားထိုးလိုက်ပြီ')} → ${incoming.code}`);
    }
  };

  const removeSlotAt = (id) => {
    setSelected((s) => removeSlot(s, id).list);
    setPickerSlot((cur) => (cur != null && String(cur) === String(id) ? undefined : cur));
  };

  // နောက်ဆုံး လဲမှုကို မူလ ကွက် နေရာ အတိအကျ ပြန်ထားရန် (R8)
  const undoSwap = () => {
    if (!lastSwap) return;
    setSelected(lastSwap.before);
    setLastSwap(null);
    toast(t('ပြန်ထားပြီးပါပြီ'));
    setAnnounce(t('ပြန်ထားပြီးပါပြီ'));
  };

  // ---------- Merge (ထပ်နေသော စာရင်းများ ပေါင်းစည်းခြင်း) ----------
  const openMerge = async () => {
    if (selected.length < 2) { toast(t('ပေါင်းစည်းရန် အနည်းဆုံး ၂ ခု ရွေးပါ'), 'warning'); return; }
    try {
      const res = await api.get(`/api/properties/compare?ids=${selected.join(',')}`);
      // ကွက် အစဉ် အတိုင်း စီ — Merge primary default = ကွက် ၁ (R7 · server အစဉ် မမှီခိုရ)၊
      // မတွေ့တော့သော စာရင်းကို ချန်လှပ်သည် (Merge ထဲ မပါရ)
      const items = orderSlots(res.items, selected, () => null).filter(Boolean);
      if (!items || items.length < 2) { toast(t('ရွေးထားသော စာရင်းများ မတွေ့ပါ'), 'error'); return; }
      const primaryId = items[0].id;
      const def = {};
      for (const r of MERGE_ROWS) {
        const primaryVal = mergeRowValue(r, items.find((p) => p.id === primaryId));
        const chosen = (primaryVal && primaryVal !== '—')
          ? primaryId
          : (items.find((p) => { const v = mergeRowValue(r, p); return v && v !== '—'; }) || items[0]).id;
        def[r.key] = chosen;
      }
      setMergeData(items);
      setMergePrimary(primaryId);
      setMergeChoice(def);
      setShowMerge(true);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const doMerge = async () => {
    if (!mergePrimary || !mergeData || mergeData.length < 2) return;
    setMergeBusy(true);
    try {
      const recOf = (id) => mergeData.find((p) => p.id === id);
      const fields = {};
      for (const r of MERGE_ROWS) {
        const src = recOf(mergeChoice[r.key] || mergePrimary);
        if (src) for (const c of r.cols) fields[c] = src[c];
      }
      const mergeIds = mergeData.map((p) => p.id).filter((id) => id !== mergePrimary);
      const res = await api.post('/api/properties/merge', { primary_id: mergePrimary, merge_ids: mergeIds, fields });
      const merged = (res.merged || []).length ? ` (${res.merged.join(', ')})` : '';
      toast(`ပေါင်းစည်းပြီးပါပြီ — ${res.property?.code} ထဲသို့${merged} ပေါင်းလိုက်ပါပြီ`);
      setShowMerge(false);
      setMergeData(null);
      setMergeChoice({});
      setMergePrimary(null);
      setSelected([]);
      load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setMergeBusy(false);
    }
  };

  const resetImport = () => {
    setShowImport(false); setImportFile(null); setImportStep(1); setImportPreview(null); setImportMapping({}); setImportResult(null);
  };

  // အဆင့် ၁ → ၂: ဖိုင်၏ headers + နမူနာဒေတာ ဖတ်ပြီး mapping ကို auto-detect
  const previewImport = async () => {
    if (!importFile) return;
    const form = new FormData();
    form.append('file', importFile);
    try {
      // preview သည် ဒေတာမပြောင်းလဲပါ — password အတည်ပြုချက် မလို
      const res = await api.upload('/api/properties/import/preview', form, { skipGuard: true });
      setImportPreview(res);
      const auto = {};
      for (const f of MAPPABLE_FIELDS) auto[f.key] = autoDetect(res.headers || [], f.key);
      setImportMapping(auto);
      setImportResult(null);
      setImportStep(2);
    } catch (e) { toast(e.message, 'error'); }
  };

  const doImport = async () => {
    if (!importFile) return;
    if (!importMapping.title) { toast('ခေါင်းစဉ် (title) အတွက် Excel ကော်လံ ရွေးပါ', 'warning'); return; }
    setImportBusy(true);
    setImportResult(null);
    try {
      const form = new FormData();
      form.append('file', importFile);
      form.append('mapping', JSON.stringify(importMapping));
      const res = await api.upload('/api/properties/import', form);
      setImportResult(res);
      const parts = [`${t('တင်သွင်းပြီး')} ${res.created || 0}`];
      if (res.duplicatesCount) parts.push(`${t('ထပ်နေ (ကျော်လိုက်)')} ${res.duplicatesCount}`);
      if (res.errors?.length) parts.push(`${t('အမှား')} ${res.errors.length}`);
      toast(parts.join(' · '), res.created ? 'success' : 'warning');
      if (res.created || res.duplicatesCount) load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setImportBusy(false);
    }
  };

  const setMappingField = (key, col) => setImportMapping((m) => ({ ...m, [key]: col }));

  // 🗑 ဖျက်ခြင်း — ၂ ဆင့် အတည်ပြုချက် modal ဖြင့်သာ (အရောင်းအဝယ် မှတ်တမ်း ရှိလျှင် ပိတ်)
  const [delTarget, setDelTarget] = useState(null);
  const del = (p) => setDelTarget(p);

  // အရောင်း ဖွင့်/ပိတ် — is_active ကို toggle (Website တွင် ပြမပြ)
  const toggleActive = async (p) => {
    try {
      const res = await api.patch(`/api/properties/${p.id}/active`, { is_active: !p.is_active });
      toast(res.property.is_active ? t('✅ အရောင်း ဖွင့်ပြီးပါပြီ — Website တွင် ပြမည်') : t('⛔ အရောင်း ပိတ်ပြီးပါပြီ — Website တွင် မပြတော့ပါ'));
      load();
    } catch (e) { toast(e.message, 'error'); }
  };

  const exportUrl = (() => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(withPriceLakh(filters))) if (v) p.set(k, v);
    p.set('sort', sort);
    p.set('dir', dir);
    return `/api/properties/export?${p}`;
  })();

  const [showEmail, setShowEmail] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [sending, setSending] = useState(false);

  // PDF export ကော်လံ ရွေးချယ်မှု — ဒေါင်းလုဒ်မလုပ်မီ ရွေးနိုင်သည်
  const [showColPicker, setShowColPicker] = useState(false);
  const [pdfCols, setPdfCols] = useState(PDF_DEFAULT_COLS);
  const [pdfBusy, setPdfBusy] = useState(false);
  // 📄 စာမျက်နှာ အရွယ်အစား/အပြင်အဆင် — ရွေးချယ်မှုကို localStorage တွင် မှတ်သည်
  const [pdfPage, setPdfPage] = usePdfPrefs();
  const doPdfExport = async () => {
    if (!pdfCols.length) { toast(t('အနည်းဆုံး ကော်လံ ၁ ခု ရွေးပါ'), 'warning'); return; }
    setPdfBusy(true);
    try {
      toast(t('PDF ထုတ်နေသည် — ပထမအကြိမ် တစ်မိနစ်ခန့် ကြာနိုင်သည်…'));
      const url = exportUrl.replace('/export', '/export/pdf') + '&cols=' + encodeURIComponent(pdfCols.join(',')) + '&' + pdfPrefsQuery(pdfPage);
      await downloadWithAuth(url, 'properties.pdf');
      toast(t('PDF ဒေါင်းလုဒ် စတင်ပါပြီ'));
      setShowColPicker(false);
    } catch (e) { toast(e.message || t('PDF ထုတ်မရပါ'), 'error'); }
    finally { setPdfBusy(false); }
  };

  // Filter ထားသည့် အတိုင်း အိမ်ခြံမြေ အစီရင်ခံစာ PDF ကို email သို့ ပို့ရန်
  const sendEmail = async () => {
    if (!emailTo.trim()) { toast(t('Email လိပ်စာ ထည့်ပါ'), 'warning'); return; }
    setSending(true);
    try {
      const res = await api.post('/api/properties/email', { recipient: emailTo.trim(), cols: pdfCols.join(','), sort, dir, format: pdfPage.format, landscape: pdfPage.landscape ? '1' : '', ...withPriceLakh(filters) });
      toast(res.message || t('Email ပို့ပြီးပါပြီ'));
      setEmailTo('');
      setShowEmail(false);
    } catch (e) { toast(e.message, 'error'); } finally { setSending(false); }
  };

  const activeFilterCount = Object.values(filters).filter(Boolean).length;

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{t('အိမ်ခြံမြေစာရင်း')}</h1>
          <div className="muted text-sm">{t('စုစုပေါင်း')} {data.total}</div>
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn btn-outline" onClick={() => setShowColPicker(true)} title={t('PDF တွင် ပါမည့် ကော်လံများ ရွေးရန်')}>
            <IconDoc /> {t('PDF ထုတ်ရန်')}
          </button>
          <button className="btn btn-outline" onClick={() => downloadWithAuth(exportUrl, 'properties.xlsx')}>
            <IconDownload /> {t('Excel ထုတ်ရန်')}
          </button>
          <button className="btn btn-outline" onClick={() => setShowEmail((v) => !v)} title={t('အစီရင်ခံစာ PDF ကို email သို့ ပို့ရန်')}>
            <IconMail /> {t('Email ပို့ရန်')}
          </button>
          <button className="btn btn-outline" onClick={() => setShowImport(true)}>
            <IconUpload /> {t('တင်သွင်းရန်')}
          </button>
          <button className="btn btn-outline" onClick={openCompare} disabled={selected.length < 2}>
            <IconCompare /> {t('နှိုင်းယှဉ်ရန်')} ({selected.length})
          </button>
          <button className="btn btn-outline" onClick={openMerge} disabled={selected.length < 2} title={t('ထပ်နေသော စာရင်းများကို တစ်ခုတည်း ပေါင်းစည်းရန်')}>
            🔀 {t('ပေါင်းစည်းရန်')} ({selected.length})
          </button>
          <Link to="/app/properties/new" className="btn btn-primary"><IconPlus /> {t('အသစ်ထည့်ရန်')}</Link>
        </div>
      </div>

      {showEmail && (
        <div className="filter-bar mb-4" style={{ border: '1px dashed var(--brand)', background: 'var(--surface-2)' }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <IconMail />
            <input className="input" style={{ maxWidth: 340 }} type="email" placeholder="recipient@example.com" value={emailTo}
              onChange={(e) => setEmailTo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendEmail()} />
            <button className="btn btn-brand" disabled={sending} onClick={sendEmail}>
              {sending ? t('ပို့နေသည်…') : t('📧 အိမ်ခြံမြေ အစီရင်ခံစာ PDF ပို့မည်')}
            </button>
            <span className="muted text-sm" style={{ alignSelf: 'center' }}>{t('လက်ရှိ filter စစ်ထားသည့် အတိုင်း ပို့မည် · ဆက်တင်မှ SMTP ဖွင့်ထားရန် လိုအပ်သည်')}</span>
          </div>
        </div>
      )}

      <div className="filter-bar mb-4">
        <div className="search-box" style={{ flex: '2 1 240px' }}>
          <IconSearch />
          <input className="input" placeholder={t('Key Search — ခေါင်းစဉ်၊ ကုဒ်၊ မြို့နယ်၊ လိပ်စာ၊ ပိုင်ရှင်…')}
            value={qInput} onChange={(e) => setQInput(e.target.value)} />
        </div>
        <SearchableSelect options={typeOptions.map((o) => ({ value: o.key, label: o.label }))} value={filters.type} onChange={(v) => setF('type', v)} emptyLabel={t('အမျိုးအစားအားလုံး')} placeholder={t('အမျိုးအစား')} />
        {/* 🌐 label သာ ဘာသာပြန် — value (available_sale …) က စစ်ထုတ်သည့် တန်ဖိုး */}
        <SearchableSelect options={STATUS_FILTER_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))} value={filters.status} onChange={(v) => setF('status', v)} emptyLabel={t('အခြေအနေအားလုံး')} placeholder={t('အခြေအနေ')} />
        {/* 🌐 labelOptions — value က မြန်မာမူရင်း (DB တန်ဖိုး) · label သာ ဘာသာပြန် */}
        <SearchableSelect options={labelOptions(OPTIONS.land_types)} value={filters.land_type} onChange={(v) => setF('land_type', v)} emptyLabel={t('မြေအမျိုးအစားအားလုံး')} placeholder={t('မြေအမျိုးအစား')} />
        <SearchableSelect options={labelOptions(OPTIONS.doc_types)} value={filters.doc_type} onChange={(v) => setF('doc_type', v)} emptyLabel={t('စာရွက်စာတမ်းအားလုံး (ဂရံ)')} placeholder={t('စာရွက်စာတမ်း')} />
        <SearchableSelect options={locs.regions} value={filters.region} onChange={onRegion} emptyLabel={t('တိုင်း/ဒေသအားလုံး')} placeholder={t('တိုင်း/ဒေသ')} />
        <SearchableSelect options={townshipOpts.map((x) => ({ value: x, label: x }))} value={filters.township} onChange={(v) => {
          setF('township', v);
          // cascade — မြို့နယ်ပြောင်းလျှင် ထိုမြို့နယ်တွင် မရှိသော ရပ်ကွက်ဟောင်းကို ရှင်းသည်
          const ws = locs.wardsByTownship[v] || [];
          if (filters.ward && ws.length && !ws.includes(filters.ward)) setF('ward', '');
        }} emptyLabel={t('မြို့နယ်အားလုံး')} placeholder={t('မြို့နယ်')} />
        <SearchableSelect options={wardOpts} value={filters.ward} onChange={(v) => setF('ward', v)} emptyLabel={t('ရပ်ကွက်အားလုံး')} placeholder={t('ရပ်ကွက်/ကျေးရွာ')} />
        {/* ဈေးနှုန်း (သိန်း) — iMyanmarHouse ပုံစံ dropdown step စာရင်း · value သည် filters.min_price/max_price (သိန်း) အတိုင်းသာ —
            withPriceLakh() က ကျပ်သို့ ပြောင်းပို့သည့်အပြင် မ ပြောင်း · step မပါသော legacy တန်ဖိုးကို option အဖြစ် ပေါင်းထည့်ပေးသည် (priceRanges.js) */}
        <SearchableSelect options={priceLakhOptions(filters.min_price, t('သိန်း'))} value={filters.min_price} onChange={(v) => setF('min_price', v)} emptyLabel={t('ဈေး အနည်းဆုံး (သိန်း)')} placeholder={t('ဈေး အနည်းဆုံး')} />
        <SearchableSelect options={priceLakhOptions(filters.max_price, t('သိန်း'), { andAbove: t('နှင့်အထက်') })} value={filters.max_price} onChange={(v) => setF('max_price', v)} emptyLabel={t('ဈေး အများဆုံး (သိန်း)')} placeholder={t('ဈေး အများဆုံး')} />

        <SearchableSelect options={agents.map((a) => ({ value: a.name, label: a.name }))} value={filters.agent} onChange={(v) => setF('agent', v)} emptyLabel={t('အကျိုးဆောင်အားလုံး')} placeholder={t('အကျိုးဆောင်')} />
        {/* ⚠️ ဧရိယာ မကိုက်ညီ (dim_length×dim_width ≠ area_value) စာရင်းများသာ စစ်ထုတ်ရန် — ဇယား/ကတ် တွင် ⚠️ badge ဖြင့် ပြသည် */}
        <label className="row" style={{ gap: 6, fontSize: 13, whiteSpace: 'nowrap', cursor: 'pointer' }}
          title={t('အလျားအနံ (dim_length×dim_width) နှင့် ဧရိယာ တန်ဖိုး မကိုက်ညီသော စာရင်းများသာ ပြမည်')}>
          <input type="checkbox" className="checkbox" checked={filters.area_mismatch === '1'}
            onChange={(e) => setF('area_mismatch', e.target.checked ? '1' : '')} />
          {t('⚠️ ဧရိယာ မကိုက်ညီ')}
        </label>
        <button className="btn btn-ghost btn-sm" onClick={resetFilters}>
          {activeFilterCount ? `${t('ရှင်းမည်')} (${activeFilterCount})` : t('ရှင်းမည်')}
        </button>
      </div>

      <div className="table-wrap">
        {/* Pager — ဇယား card ၏ ထိပ်တွင် (အောက်တွင်ထားလျှင် ဇယား၏ ကိုယ်ပိုင် scroll အပြင်
            ဆွဲမှ မြင်ရသည် — "နောက်စာမျက်နှာ ရှိသည်ကို မမြင်ရ" ဖြစ်နိုင်သည်) */}
        <Pagination page={page} perPage={15} total={data.total} onPage={setPage} />
        <div className="table-scroll">
          <table className="data-table prop-table">
            <ResizeCols n={13} colWidths={colWidths} />
            <thead>
              <tr>
                <th style={{ width: 40, minWidth: colWidths[0] }}>#<ResizeHandle idx={0} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[1] }}>{t('အိမ်ခြံမြေ')}<ResizeHandle idx={1} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[2] }}>{t('အမျိုးအစား')}<ResizeHandle idx={2} onResize={startResize} /></th>
                <th style={{ minWidth: colWidths[3] }}>{t('အခြေအနေ')}<ResizeHandle idx={3} onResize={startResize} /></th>
                <SortTh col="township" style={{ minWidth: colWidths[4] }}>{t('မြို့နယ်')}<ResizeHandle idx={4} onResize={startResize} /></SortTh>
                <SortTh col="ward_village" style={{ minWidth: colWidths[5] }}>{t('ရပ်ကွက်')}<ResizeHandle idx={5} onResize={startResize} /></SortTh>
                <SortTh col="area_value" style={{ minWidth: colWidths[6] }}>{t('ဧရိယာ')}<ResizeHandle idx={6} onResize={startResize} /></SortTh>
                <SortTh col="price" style={{ minWidth: colWidths[7] }}>{t('ဈေးနှုန်း')}<ResizeHandle idx={7} onResize={startResize} /></SortTh>
                <th style={{ minWidth: colWidths[8] }}>{t('အရောင်းအဝယ်')}<ResizeHandle idx={8} onResize={startResize} /></th>
                <SortTh col="updated_at" style={{ minWidth: colWidths[9] }}>Last Update<ResizeHandle idx={9} onResize={startResize} /></SortTh>
                <SortTh col="views" style={{ minWidth: colWidths[10] }}>{t('ကြည့်ရှုမှု')}<ResizeHandle idx={10} onResize={startResize} /></SortTh>
                <th style={{ width: 84, minWidth: colWidths[11] }}>{t('အရောင်း')}<ResizeHandle idx={11} onResize={startResize} /></th>
                <th style={{ width: 130, minWidth: colWidths[12] }}>{t('လုပ်ဆောင်ချက်')}<ResizeHandle idx={12} onResize={startResize} /></th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={13}><div style={{ padding: 6 }}><SkTableRows rows={6} cols={10} /></div></td></tr>}
              {!loading && !data.items.length && (
                <tr><td colSpan={13}><div className="empty"><IconHome /> <h3>{t('အိမ်ခြံမြေ မတွေ့ပါ')}</h3><p>{t('အသစ်တစ်ခု ထည့်ရန်')} "{t('အသစ်ထည့်ရန်')}" {t('ကို နှိပ်ပါ သို့မဟုတ် စစ်ထုတ်မှုများ ရှင်းပါ')}</p></div></td></tr>)}
              {!loading && data.items.map((p) => (
                <tr key={p.id} className="clickable" onClick={() => window.location.href = `/app/properties/${p.id}`}>
                  <td>
                    <input type="checkbox" className="checkbox" checked={selected.includes(p.id)}
                      aria-label={`${t('နှိုင်းယှဉ်ရန် ရွေးရန်')} ${p.code}`}
                      onClick={(e) => e.stopPropagation()} onChange={() => toggleSelect(p.id)} />
                  </td>
                  <td>
                    <div className="prop-title-cell">
                      <ImgFallback src={thumbUrl(p.photos?.[0])} alt="" className="thumb" fallbackClass="thumb thumb-placeholder" imgStyle={{ objectPosition: p.cover_pos || '50% 50%' }} />
                      <div className="col" style={{ gap: 1 }}>
                        <span className="bold">{p.title}</span>
                        <span className="text-xs mono muted">{p.code}</span>
                        {p.agent_name && (
                          <span className="text-xs" style={{ color: 'var(--text-3)' }}>👤 {t('အကျိုးဆောင်')}: {p.agent_name}</span>
                        )}
                      </div>
                    </div>
                  </td>
                  <td><span className={`badge badge-${p.type}`}>{TYPE_LABELS[p.type] || p.type}</span></td>
                  <td><span className={`badge badge-${p.status}`}>{p.status === 'available' ? (PURPOSE_LABELS[p.purpose] || STATUS_LABELS[p.status]) : STATUS_LABELS[p.status] || p.status}</span></td>
                  <td style={{ whiteSpace: 'nowrap' }}>{p.township || '—'}</td>
                  <td className="text-sm">{p.ward_village || '—'}</td>
                  <td className="text-sm">{areaText(p)}<AreaMismatchBadge p={p} /></td>
                  <td className="bold" style={{ whiteSpace: 'nowrap' }}>{priceText(p)}</td>
                  <td>
                    <span className={`badge ${p.transaction_count ? 'badge-completed' : 'badge-pending'}`}>
                      {p.transaction_count} {t('ကြိမ်')}
                    </span>
                  </td>
                  <td className="text-sm" title={`Last Update: ${fmtDateTime(p.updated_at)}`}>{timeAgoShort(p.updated_at)}</td>
                  <td className="text-sm">{Number(p.views) ? Number(p.views).toLocaleString() : 0}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <label className="switch" title={p.is_active ? t('အရောင်း ဖွင့်ထားသည် — Website တွင် ပြနေသည်') : t('အရောင်း ပိတ်ထားသည် — Website တွင် မပြတော့ပါ')}>
                      <input type="checkbox" checked={!!p.is_active} onChange={() => toggleActive(p)} />
                      <span className="slider" />
                    </label>
                    <span className="text-xs" style={{ color: p.is_active ? 'var(--success-readable)' : 'var(--text-3)' }}>{p.is_active ? t('ဖွင့်') : t('ပိတ်')}</span>
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="row" style={{ gap: 5 }}>
                      <Link className="icon-btn" aria-label={t('ကြည့်ရန်')} to={`/app/properties/${p.id}`} title={t('ကြည့်ရန်')}><IconEye /></Link>
                      <Link className="icon-btn" aria-label={t('ပြင်ရန်')} to={`/app/properties/${p.id}/edit`} title={t('ပြင်ရန်')}><IconEdit /></Link>
                      <button className="icon-btn danger" aria-label={t('ဖျက်ရန်')} title={t('ဖျက်ရန်')} onClick={() => del(p)}><IconTrash /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableMoreHint />
        </div>

        {/* Mobile cards */}
        <div className="table-cards">
          {data.items.map((p) => (
            <div key={p.id} className="table-card" onClick={() => window.location.href = `/app/properties/${p.id}`}>
              <div className="row-between" style={{ marginBottom: 6 }}>
                <span className="bold">{p.title}</span>
                <span className={`badge badge-${p.status}`}>{STATUS_LABELS[p.status]}</span>
              </div>
              <div className="tc-row"><span className="k">{t('ကုဒ်')}</span><span className="mono">{p.code}</span></div>
              <div className="tc-row"><span className="k">{t('အမျိုးအစား')}</span><span>{TYPE_LABELS[p.type]}</span></div>
              <div className="tc-row"><span className="k">{t('မြို့နယ်')}</span><span>{p.township || '—'}{p.ward_village ? ` · ${p.ward_village}` : ''}</span></div>
              <div className="tc-row"><span className="k">{t('ဧရိယာ')}</span><span>{areaText(p)}<AreaMismatchBadge p={p} /></span></div>
              <div className="tc-row"><span className="k">{t('ဈေး')}</span><span className="bold">{priceText(p)}</span></div>
              <div className="tc-row"><span className="k">{t('အရောင်း')}</span>
                <span onClick={(e) => e.stopPropagation()}>
                  <label className="switch">
                    <input type="checkbox" checked={!!p.is_active} onChange={() => toggleActive(p)} />
                    <span className="slider" />
                  </label>
                  <span className="text-xs" style={{ marginLeft: 6, color: p.is_active ? 'var(--success-readable)' : 'var(--text-3)' }}>{p.is_active ? t('ဖွင့်ထား') : t('ပိတ်ထား')}</span>
                </span>
              </div>
              {p.agent_name && <div className="tc-row"><span className="k">{t('အကျိုးဆောင်')}</span><span className="text-sm">{p.agent_name}</span></div>}
              <div className="tc-row"><span className="k">Last Update</span><span className="text-sm">{timeAgoShort(p.updated_at)}</span></div>
              <div className="tc-row"><span className="k">{t('ကြည့်ရှုမှု')}</span><span className="text-sm">{Number(p.views) ? Number(p.views).toLocaleString() : 0}</span></div>
            </div>
          ))}
        </div>
      </div>

      {/* Compare modal */}
      <Modal open={showColPicker} onClose={() => setShowColPicker(false)} title={t('PDF ကော်လံ ရွေးရန်')}>
        <p className="muted text-sm" style={{ marginBottom: 10 }}>{t('PDF ထဲတွင် ပါစေလိုသော ကော်လံများကို ရွေးပါ — ရွေးထားသည့် အစီအစဉ်အတိုင်း PDF ထွက်ပါမည် (Excel မပြောင်းပါ)။')}</p>
        <PdfPageOptions value={pdfPage} onChange={setPdfPage} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 6, maxHeight: 300, overflowY: 'auto', padding: 2 }}>
          {PDF_COLUMNS.map((c) => (
            <label key={c.key} className="row" style={{ gap: 6, fontSize: 13, cursor: 'pointer' }}>
              <input type="checkbox" className="checkbox" checked={pdfCols.includes(c.key)}
                onChange={() => setPdfCols((s) => toggleCol(s, c.key))} />
              {t(c.label)}
            </label>
          ))}
        </div>
        <div className="row-between" style={{ marginTop: 14 }}>
          <span className="text-sm muted">{pdfCols.length} {t('ခု ရွေးထားသည်')}</span>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn btn-outline" onClick={() => setPdfCols(PDF_DEFAULT_COLS)}>{t('မူလ ပြန်ထားရန်')}</button>
            <button className="btn btn-primary" disabled={pdfBusy || !pdfCols.length} onClick={doPdfExport}>
              {pdfBusy ? t('ထုတ်နေသည်…') : t('PDF ထုတ်မည်')}
            </button>
          </div>
        </div>
      </Modal>

      {/* Compare modal — ကွက် ၄ ကွက် · ⇄ ဖြင့် အစားထိုးနိုင် (ဒီဇိုင်း — docs/ADMIN-COMPARE-SWAP-UX.md · လမ်း ခ) */}
      <Modal open={showCompare} onClose={closeCompare} title={t('အိမ်ခြံမြေများ နှိုင်းယှဉ်ခြင်း')} size="xl">
        {compareData && (
          <div>
            {/* ကွက် strip — ကွက် အစဉ် = ဇယား column အစဉ် (R6) */}
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              {Array.from({ length: MAX_COMPARE }).map((_, i) => {
                const id = selected[i];
                if (id === undefined) {
                  return (
                    <button key={`slot-empty-${i}`} type="button" className="chip" onClick={() => openPicker(null)}
                      title={t('ကွက် အလွတ်သို့ ထည့်မည့် စာရင်း ရွေးပါ')}>
                      + {t('ကွက် အမှတ်')} {i + 1}
                    </button>
                  );
                }
                const rec = compareData.find((p) => String(p.id) === String(id));
                const active = pickerSlot != null && String(pickerSlot) === String(id);
                return (
                  <div key={`slot-${id}`} className="row"
                    style={{ gap: 6, alignItems: 'center', border: `1px solid ${active ? 'var(--brand)' : 'var(--border)'}`, borderRadius: 999, padding: '3px 6px 3px 10px', background: active ? 'color-mix(in srgb, var(--brand) 8%, transparent)' : 'transparent' }}>
                    <span className="text-xs muted">{t('ကွက် အမှတ်')} {i + 1}</span>
                    <span className="text-sm bold mono">{rec?.code || `#${id}`}</span>
                    {rec?._missing && <span className="text-xs" title={t('မတွေ့ပါ')}>⚠️</span>}
                    <button type="button" className="icon-btn" title={t('ဤကွက်ကို အစားထိုးရန်')} aria-label={t('ဤကွက်ကို အစားထိုးရန်')}
                      onClick={() => openPicker(id)}>⇄</button>
                    <button type="button" className="icon-btn danger" title={t('ဤကွက်မှ ဖယ်ရှားရန်')} aria-label={t('ဤကွက်မှ ဖယ်ရှားရန်')}
                      onClick={() => removeSlotAt(id)}>✕</button>
                  </div>
                );
              })}
              {lastSwap && (
                <button type="button" className="btn btn-ghost text-xs" onClick={undoSwap}>↩ {t('ပြန်ထားရန်')}</button>
              )}
            </div>

            {/* picker — ⇄ / + နှိပ်လိုက်သည့် ကွက်အတွက် စာရင်း ရွေးရန် */}
            {/* ⚠️ background ကို `var(--surface-2)` (theme-aware) ဖြင့် ထားရမည် — `color-mix(…, white)`
                သည် dark mode တွင် နောက်ခံ ဖြူ ဖြစ်သွားလို့ စာသား (light) ကို မမြင်ရ */}
            {pickerSlot !== undefined && (
              <div className="filter-bar" style={{ display: 'block', marginBottom: 12, border: '1px dashed var(--brand)', background: 'var(--surface-2)' }}>
                <div className="row-between" style={{ marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
                  <span className="bold text-sm">
                    {pickerSlot == null
                      ? t('ကွက် အလွတ်သို့ ထည့်မည့် စာရင်း ရွေးပါ')
                      : `${t('ကွက် အမှတ်')} ${selected.findIndex((x) => String(x) === String(pickerSlot)) + 1} — ${t('ဤကွက်သို့ ထည့်မည့် စာရင်း ရွေးပါ')}`}
                  </span>
                  <button type="button" className="btn btn-ghost text-xs" onClick={closePicker}>{t('ပိတ်မည်')}</button>
                </div>
                <input className="input" style={{ maxWidth: 380 }} value={pickerQ} onChange={(e) => setPickerQ(e.target.value)}
                  placeholder={t('ကုဒ် / ခေါင်းစဉ် / မြို့နယ် ရှာရန်…')} />
                {(() => {
                  const list = (pickerItems || data.items || []).filter((p) => !hasSlot(selected, p.id));
                  if (!list.length) return <div className="muted text-sm" style={{ marginTop: 10 }}>{t('ရွေးရန် စာရင်း မတွေ့ပါ')}</div>;
                  return (
                    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8, marginTop: 10, maxHeight: 200, overflowY: 'auto' }}>
                      {list.map((p) => (
                        <button key={p.id} type="button" className="card card-pad"
                          style={{ display: 'flex', gap: 8, alignItems: 'center', textAlign: 'left', cursor: 'pointer' }}
                          onClick={() => applySwap(p, pickerSlot == null ? null : pickerSlot)}>
                          <span style={{ fontSize: 20 }}>🏠</span>
                          <span style={{ minWidth: 0 }}>
                            <span className="bold text-sm" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</span>
                            <span className="muted text-xs mono">{p.code} · {p.township || p.region || ''}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  );
                })()}
                {!pickerQ.trim() && (
                  <div className="muted text-xs" style={{ marginTop: 6 }}>{t('လက်ရှိ စာမျက်နှာမှ စာရင်းများ — အခြား ရှာရန် အပေါ်တွင် ရိုက်ပါ')}</div>
                )}
              </div>
            )}

            <div className="table-scroll">
              <table className="compare-table">
                <thead>
                  <tr>
                    <th>{t('အချက်')}</th>
                    {compareData.map((p) => (
                      <th key={p.id}>
                        <div className="bold">{p._missing ? `⚠️ ${t('မတွေ့ပါ')}` : p.title}</div>
                        <div className="text-xs mono muted" style={{ marginTop: 2 }}>{p.code}</div>
                        <div className="row" style={{ gap: 4, marginTop: 6 }}>
                          <button type="button" className="btn btn-ghost text-xs" onClick={() => openPicker(p.id)}>⇄ {t('အစားထိုးရန်')}</button>
                          <button type="button" className="btn btn-ghost text-xs" onClick={() => removeSlotAt(p.id)}>✕ {t('ဖယ်ရှား')}</button>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr><td>{t('ဓာတ်ပုံ')}</td>
                    {compareData.map((p) => <td key={p.id}><ImgFallback src={thumbUrl(p.photos?.[0])} alt="" fallback="—" fallbackClass="thumb thumb-placeholder" imgStyle={{ objectPosition: p.cover_pos || '50% 50%' }} /></td>)}
                  </tr>
                  <tr><td>{t('ကုဒ်')}</td>{compareData.map((p) => <td key={p.id} className="mono">{p.code}</td>)}</tr>
                  <tr><td>{t('အမျိုးအစား')}</td>{compareData.map((p) => <td key={p.id}>{TYPE_LABELS[p.type] || p.type}</td>)}</tr>
                  <tr><td>{t('အခြေအနေ')}</td>{compareData.map((p) => <td key={p.id}>{STATUS_LABELS[p.status]}</td>)}</tr>
                  <tr><td>{t('ဈေးနှုန်း')}</td>{compareData.map((p) => <td key={p.id} className="bold">{priceText(p)}</td>)}</tr>
                  <tr><td>{t('ငှားဈေး')}</td>{compareData.map((p) => <td key={p.id}>{p.rent_price ? priceText({ ...p, price: null, rent_price: p.rent_price, purpose: 'rent' }) : '—'}</td>)}</tr>
                  <tr><td>{t('ဧရိယာ')}</td>{compareData.map((p) => <td key={p.id}>{areaText(p)}</td>)}</tr>
                  <tr><td>{t('မြေပုံတွက်ဧရိယာ')}</td>{compareData.map((p) => <td key={p.id}>{p.polygon_area_acres ? `${Number(p.polygon_area_acres).toLocaleString(undefined, { maximumFractionDigits: 3 })} ${t('ဧက')}` : '—'}</td>)}</tr>
                  <tr><td>{t('မြို့နယ် / ရပ်ကွက်')}</td>{compareData.map((p) => <td key={p.id}>{[p.township, p.ward_village].filter(Boolean).join(' · ') || '—'}</td>)}</tr>
                  <tr><td>{t('အိပ်ခန်း / ရေချိုးခန်း')}</td>{compareData.map((p) => <td key={p.id}>{p.bedrooms || 0} / {p.bathrooms || 0}</td>)}</tr>
                  <tr><td>{t('အထပ်')}</td>{compareData.map((p) => <td key={p.id}>{p.floors || '—'}</td>)}</tr>
                  <tr><td>{t('မျက်နှာမူ')}</td>{compareData.map((p) => <td key={p.id}>{p.facing || '—'}</td>)}</tr>
                  <tr><td>{t('ပိုင်ရှင်')}</td>{compareData.map((p) => <td key={p.id}>{p.owner_name || '—'}</td>)}</tr>
                  <tr><td>{t('အရောင်းအဝယ်အကြိမ်')}</td>{compareData.map((p) => <td key={p.id}>{p.transaction_count} {t('ကြိမ်')}</td>)}</tr>
                  <tr><td>Tags</td>{compareData.map((p) => <td key={p.id}>{(p.tags || []).join(', ') || '—'}</td>)}</tr>
                  <tr><td>{t('ဖော်ပြချက်')}</td>{compareData.map((p) => <td key={p.id} className="text-sm">{p.description || '—'}</td>)}</tr>
                </tbody>
              </table>
              <TableMoreHint />
            </div>

            {/* a11y — ကွက် အပြောင်းအလဲကို screen reader သို့ ကြေညာ (R8) */}
            <span aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{announce}</span>
          </div>
        )}
      </Modal>

      {/* Merge modal — ထပ်နေသော စာရင်းများကို တစ်ခုတည်း ပေါင်းစည်းရန် */}
      <Modal open={showMerge} onClose={() => !mergeBusy && setShowMerge(false)} title={t('🔀 ထပ်နေသော စာရင်းများ ပေါင်းစည်းရန်')} size="xl"
        footer={
          <div className="row">
            <button className="btn btn-ghost" disabled={mergeBusy} onClick={() => setShowMerge(false)}>{t('ပိတ်မည်')}</button>
            <button className="btn btn-primary" disabled={mergeBusy || !mergePrimary} onClick={doMerge}>
              {mergeBusy ? t('ပေါင်းစည်းနေသည်…') : t('ပေါင်းစည်းမည်')}
            </button>
          </div>
        }>
        {mergeData && (
          <div>
            <div className="hint mb-3">
              💡 <b>{t('အဓိကစာရင်း')}</b> ({t('ကျန်မည့်စာရင်း')}) {t('ကို အပေါ်ဆုံးတွင် ရွေးပါ — ကျန်စာရင်းများ၏ ချိတ်ဆက်မှတ်တမ်း')}
              ({t('ဓာတ်ပုံ/ဗီဒီယို')} · {t('ဈေးနှုန်းသမိုင်း')} · {t('ကြော်ငြာမှတ်တမ်း')} · {t('ရောင်း/ငှားမှတ်တမ်း')} · {t('မေးမြန်းချက်')} · Client)
              {t('အားလုံးကို အဓိကစာရင်းထဲသို့ အလိုအလျောက် ရွှေ့ပေးမည် — ဘာမှ မပျောက်ပါ။')}
              {t('အကွက်တစ်ခုချင်းစီအတွက်')} <b>{t('ဘယ်စာရင်းမှ တန်ဖိုးကို သုံးမည်')}</b> {t('ကို နှိပ်၍ ရွေးနိုင်သည်')} (✓ {t('မှတ်ထားသော အကွက်ကို သုံးမည်')})။
            </div>
            <div className="row" style={{ gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              {mergeData.map((p) => (
                <button key={p.id} type="button"
                  className={`pill ${mergePrimary === p.id ? 'active merge-pill-primary' : ''}`}
                  onClick={() => setMergePrimary(p.id)} title={t('ဤစာရင်းကို အဓိကထားမည် (ကျန်မည့်စာရင်း)')}>
                  {mergePrimary === p.id ? '⭐ ' : ''}{p.code} — {p.title}
                </button>
              ))}
            </div>
            <div className="table-scroll" style={{ maxHeight: 430 }}>
              <table className="compare-table">
                <thead>
                  <tr>
                    <th>{t('အချက်')}</th>
                    {mergeData.map((p) => (
                      <th key={p.id} className={mergePrimary === p.id ? 'merge-pill-primary' : ''}>
                        {p.code}
                        <div className="text-xs muted" style={{ fontWeight: 400 }}>{p.title}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {MERGE_ROWS.map((r) => (
                    <tr key={r.key}>
                      <td>{t(r.label)}</td>
                      {mergeData.map((p) => {
                        const chosen = (mergeChoice[r.key] || mergePrimary) === p.id;
                        return (
                          <td key={p.id} className={`merge-cell ${chosen ? 'chosen' : ''}`}
                            onClick={() => setMergeChoice((c) => ({ ...c, [r.key]: p.id }))}
                            title={t('ဤတန်ဖိုးကို သုံးရန် နှိပ်ပါ')}>
                            {chosen && <span className="merge-check">✓</span>}
                            {mergeRowValue(r, p)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <TableMoreHint />
            </div>
          </div>
        )}
      </Modal>

      {/* Import modal — အဆင့် ၁: ဖိုင်ရွေး · အဆင့် ၂: ကော်လံမြေပုံဆွဲ */}
      <Modal open={showImport} onClose={resetImport}
        title={t('Excel/CSV တင်သွင်းရန်')} size="lg" footer={
          <div className="row">
            {/* ✅ Finished — import ပြီးပါက ဒီခလုတ်သာ ပေါ်မည် · နှိပ်လျှင် box ပိတ် */}
            {importResult ? (
              <button className="btn btn-primary" onClick={resetImport}>✓ {t('ပြီးပါပြီ (Finished)')}</button>
            ) : (
              <>
                <button className="btn btn-ghost" disabled={importBusy} onClick={resetImport}>{t('ပိတ်မည်')}</button>
                {importStep === 2 && <button className="btn btn-outline" disabled={importBusy} onClick={() => setImportStep(1)}>{t('နောက်ပြန်')}</button>}
                {importStep === 1
                  ? <button className="btn btn-primary" disabled={!importFile || importBusy} onClick={previewImport}>{importBusy ? t('ဖတ်နေသည်…') : t('နောက်တစ်ဆင့် →')}</button>
                  : <button className="btn btn-primary" disabled={importBusy || !importMapping.title} onClick={doImport}>
                      {importBusy ? t('တင်သွင်းနေသည်…') : t('တင်သွင်းမည်')}
                    </button>}
              </>
            )}
          </div>
        }>
        <div className="stepper mb-3">
          <span className={`step ${importStep === 1 ? 'on' : ''}`}>{t('၁ · ဖိုင်ရွေးရန်')}</span>
          <span className="step-arrow">→</span>
          <span className={`step ${importStep === 2 ? 'on' : ''}`}>{t('၂ · ကော်လံ မြေပုံဆွဲ')}</span>
        </div>

        {importBusy && (
          <div className="import-progress" role="status">
            <span className="spinner" style={{ width: 22, height: 22 }} />
            <span>{t('ဒေတာ တင်သွင်းနေသည်… ခဏစောင့်ပါ (ဤအတောအတွင်း မပိတ်ပါနှင့်)')}</span>
          </div>
        )}

        {importStep === 1 && (
          <div>
            <p className="text-sm muted mb-3">
              Excel (.xlsx) သို့မဟုတ် CSV ဖိုင် ရွေးပါ။ ကော်လံအမည်များ မြန်မာ/အင်္ဂလိပ်/စိတ်ကြိုက်
              မည်သည့်ပုံစံဖြစ်စေ ရပါသည် — နောက်အဆင့်တွင် App ဒေတာနှင့် Excel ကော်လံတို့ကို
              ကိုယ်တိုင် ချိတ်ဆက် (မြေပုံဆွဲ) နိုင်ပါသည်။
            </p>
            <div className="hint mb-3">
              💡 <b>ဈေးနှုန်း သိန်းဖြင့် ထည့်ရန်:</b> <code>price_lakh</code> ကော်လံကို သုံးပါ — ဥပမာ သိန်း 1500 ဆိုလျှင် <code>price_lakh = 1500</code> (ကျပ် 150,000,000 အဖြစ် အလိုအလျောက် ပြောင်းပေးမည်၊ MMK အတွက်သာ)။
              <code>price</code> {t('နှင့်')} <code>price_lakh</code> နှစ်ခုလုံး ဖြည့်ထားလျှင် <code>price_lakh</code> ကို ဦးစားပေးပါမည်။
            </div>
            <div className="row mb-3">
              <button className="btn btn-outline btn-sm" onClick={() => downloadWithAuth('/api/properties/template', 'import_template.xlsx')}>
                <IconDownload /> {t('နမူနာ Template ရယူရန်')}
              </button>
            </div>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => setImportFile(e.target.files[0])} />
            {importFile && <div className="mt-2 text-sm bold">{importFile.name}</div>}
          </div>
        )}

        {importStep === 2 && importPreview && (() => {
          const mappedVals = new Set(Object.values(importMapping).filter(Boolean));
          const mappedCount = mappedVals.size;
          const freeColCount = Math.max(0, (importPreview.headers || []).length - mappedCount);
          const pct = MAPPABLE_FIELDS.length ? Math.round((mappedCount / MAPPABLE_FIELDS.length) * 100) : 0;
          return (
          <div>
            <div className="row-between mb-2" style={{ flexWrap: 'wrap', gap: 6 }}>
              <div className="text-sm muted">
                {t('ကော်လံ')} <b>{importPreview.headers?.length || 0}</b> · {t('ဒေတာစာကြောင်း')} <b>{importPreview.totalRows}</b>
              </div>
              <div className="text-xs muted">{t('အစိမ်းရောင် ✓ ဆိုသည်မှာ အလိုအလျောက် ကိုက်ညီပြီးသား — လိုအပ်လျှင် ပြန်ရွေးနိုင်သည်')}</div>
            </div>

            {importPreview.sample?.length > 0 && (
              <div className="import-sample table-scroll">
                <div className="bold text-sm mb-2">{t('နမူနာ ဒေတာ')} ({importPreview.sample.length}):</div>
                <table className="data-table">
                  <thead><tr>{(importPreview.headers || []).map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
                  <tbody>
                    {importPreview.sample.map((row, i) => (
                      <tr key={i}>{(importPreview.headers || []).map((h, j) => <td key={j}>{row[h] ?? ''}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
                <TableMoreHint />
              </div>
            )}

            {/* 💡 "ဈေးနှုန်း" ကော်လံက သိန်းဖြင့် ရေးထားပုံရလျှင် — မတင်သွင်းမီ ရှင်းလင်း ဖော်ပြသည်
                (server က MMK · 1 သိန်းအောက် ဈေးနှုန်းကို သိန်းအဖြစ် ယူ၍ ×100,000 ပြောင်းသည်) */}
            {!importMapping.price_lakh && looksLikeLakh(importPreview.sample, importMapping.price) && (
              <div className="hint mb-3" role="status">
                💡 {t('ဈေးနှုန်း ကော်လံထဲက တန်ဖိုးများသည် 1 သိန်း အောက် ဖြစ်နေသည် — သိန်းဖြင့် ရေးထားသည်ဟု ယူပြီး တင်သွင်းချိန် ကျပ် (×100,000) ပြောင်းပေးမည်')}
              </div>
            )}
            <div className="import-map-header">
              <div className="pct">
                <span className="bold text-sm">{t('ကော်လံမြေပုံဆွဲမှု')}</span>
                <span className="text-xs muted">
                  <b className="text-1">{mappedCount}</b>/{MAPPABLE_FIELDS.length} {t('အကွက် မြေပုံဆွဲပြီး')} · {t('ကျန် Excel ကော်လံ')} <b className="text-1">{freeColCount}</b>
                </span>
              </div>
              <div className="pct">
                <div className="progress-bar"><span style={{ width: `${pct}%` }} /></div>
                <span className="text-xs bold" style={{ color: 'var(--brand-700)' }}>{pct}%</span>
              </div>
            </div>

            <div className="import-map">
              {MAPPABLE_FIELDS.map((f) => {
                const used = new Set(Object.values(importMapping).filter(Boolean));
                used.delete(importMapping[f.key]); // ကိုယ့်အကွက်မှာ ရွေးထားတဲ့ဟာကို ကိုယ့်စာရင်းထဲ ထားခဲ့မယ်
                const freeHeaders = (importPreview.headers || []).filter((h) => !used.has(h));
                return (
                  <div key={f.key} className={`import-map-row${importMapping[f.key] ? ' mapped' : ''}`}>
                    <span className={`import-map-label${f.required ? ' required' : ''}`}>{t(f.label)}{f.required && ' *'}</span>
                    <SearchableSelect options={freeHeaders} value={importMapping[f.key] || ''}
                      onChange={(v) => setMappingField(f.key, v)} emptyLabel={t('(မြေပုံဆွဲမထားပါ)')} placeholder={t('ကော်လံ')} />
                    {importMapping[f.key]
                      ? <span className="mapped-mark" title={importMapping[f.key]}>✓</span>
                      : <span className="import-map-count" style={{ opacity: 0.45 }}>{t('မမြေပုံဆွဲရသေး')}</span>}
                  </div>
                );
              })}
            </div>
          </div>
          );
        })()}

        {importResult && (
          <div className="mt-4">
            {/* 📊 Result summary — Upload / Duplicate / Error ရေတွက်ချက် ၃ လုံး */}
            <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="badge badge-completed" style={{ fontSize: 13, padding: '6px 12px' }}>
                ✅ {t('အသစ် တင်သွင်းပြီး')}: <b>{importResult.created || 0}</b>
              </span>
              <span className="badge" style={{ fontSize: 13, padding: '6px 12px', background: '#fef3c7', color: '#92400e' }}>
                ⏭️ {t('ထပ်နေလို့ မတင်ရသေး')}: <b>{importResult.duplicatesCount ?? (importResult.duplicates || []).length}</b>
              </span>
              <span className={`badge ${(importResult.errors || []).length ? 'badge-cancelled' : ''}`} style={{ fontSize: 13, padding: '6px 12px', ...( !(importResult.errors || []).length && { background: 'var(--surface-2)', color: 'var(--text-2)' } ) }}>
                ❌ {t('အမှား')}: <b>{(importResult.errors || []).length}</b>
              </span>
            </div>
            {importResult.priceLakhRows > 0 && (
              <div className="text-sm mt-1" style={{ color: 'var(--text-2)' }}>
                💡 {t('ဈေးနှုန်းကို သိန်းအဖြစ် ဖတ်ပြီး ကျပ် ပြောင်းခဲ့သည် (×100,000)')} — <b>{importResult.priceLakhRows}</b>
              </div>
            )}
            {importResult.autoTitled > 0 && (
              <div className="text-sm mt-1" style={{ color: 'var(--brand-600)' }}>
                ℹ️ {t('ခေါင်းစဉ် ဗလာဖြစ်နေသော')} {importResult.autoTitled} {t('ခုကို ဒေတာအရ အလိုအလျောက် ဖန်တီးပေးပါသည်')}
              </div>
            )}
            {(importResult.duplicates || []).length > 0 && (
              <details className="mt-2">
                <summary className="bold text-sm text-2" style={{ cursor: 'pointer' }}>
                  ⏭️ {t('ထပ်နေသော စာရင်းများ')} ({importResult.duplicates.length}) {t('— ကြည့်ရန် နှိပ်ပါ')}
                </summary>
                <div className="mt-1" style={{ maxHeight: 140, overflowY: 'auto' }}>
                  {importResult.duplicates.slice(0, 30).map((d, i) => (
                    <div key={i} className="text-sm" style={{ color: 'var(--text-2)' }}>Row {d.row}: {d.code} — {d.title}</div>
                  ))}
                  {importResult.duplicates.length > 30 && (
                    <div className="text-xs muted mt-1">{t('… နှင့် အခြား')} {importResult.duplicates.length - 30}</div>
                  )}
                </div>
              </details>
            )}
            {(importResult.errors || []).length > 0 && (
              <details className="mt-2">
                <summary className="bold text-sm text-2" style={{ cursor: 'pointer', color: 'var(--danger-readable)' }}>
                  ❌ {t('အမှားများ')} ({importResult.errors.length}) {t('— ကြည့်ရန် နှိပ်ပါ')}
                </summary>
                <div className="mt-1" style={{ maxHeight: 140, overflowY: 'auto' }}>
                  {importResult.errors.slice(0, 30).map((e, i) => (
                    <div key={i} className="text-sm" style={{ color: 'var(--danger-readable)' }}>Row {e.row}: {e.message}</div>
                  ))}
                  {importResult.errors.length > 30 && (
                    <div className="text-xs muted mt-1">{t('… နှင့် အခြား')} {importResult.errors.length - 30}</div>
                  )}
                </div>
              </details>
            )}
          </div>
        )}
      </Modal>
      <DeletePropertyModal
        open={!!delTarget}
        onClose={() => setDelTarget(null)}
        onDeleted={() => load()}
        property={delTarget || {}}
        editHref={delTarget ? `/app/properties/${delTarget.id}/edit` : ''}
        requireCode
      />
    </div>
  );
}
